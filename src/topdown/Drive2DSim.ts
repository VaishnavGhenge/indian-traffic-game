import { insideGain } from './Circuit';
import { hairpinCurvature } from './RoadSections';
import { TD_HANDLING, TD_PLAYER_SPECS, TD_VEHICLE_SPECS, type TDPlayerRideId } from './TopDownTypes';
import { contact, type Body, type Kick } from './HighwayContact';
import { TopDownSim, type TDInput, type TDStepResult } from './TopDownSim';
import { courses, wet } from './Courses';
import type { Pose, RaceStatus } from './LanProtocol';

export interface NetworkPeerBody {
  number: number;
  ride: TDPlayerRideId;
  status: RaceStatus;
  pose?: Pose;
  vs?: number;
  vl?: number;
}

interface QueuedContact {
  kick: Kick;
  agent?: number;
  rival?: number;
}

interface PredictedContact extends QueuedContact {
  at: number;
}

/** Highway driving assistance for the overhead racer. Keep traffic, collisions,
 * reverse and handbrake physics in the base simulation. */
export class Drive2DSim extends TopDownSim {
  protected override overheadContacts = true;
  private rack = 0;
  private spinRate = 0;
  private pending: QueuedContact[] = [];
  private predicted: PredictedContact[] = [];
  private localHitCooldown = new Map<string, number>();
  private simClockMs = 0;
  // Fall back to local traffic response with older race servers.
  serverContacts = false;
  /** Live remote peer poses for 0ms client-side collision prediction in solid multiplayer rounds. */
  networkPeers: readonly NetworkPeerBody[] = [];
  /** Called right before a locally predicted multiplayer collision mutates player velocity,
   * so the caller can flush the overlapping pose to the authoritative server immediately. */
  onPreContact?: () => void;

  /** Keep the struck vehicle moving while pre-impact snapshots are in flight. */
  onPredictedShove?: (key: string, vs: number, vl: number) => void;

  queueContact(kick: Kick, rival?: number, agent?: number): void {
    this.pending.push({ kick, rival, agent });
  }

  roadBody(): Body {
    const p = this.player, c = Math.cos(p.heading), s = Math.sin(p.heading);
    return { s: p.s, lateral: p.lateral, vs: p.vLong * c - p.vLat * s, vl: p.vLong * s + p.vLat * c,
      halfL: p.halfL, halfW: p.halfW, heading: p.heading + p.spin, mass: this.spec.massKg };
  }

  private applyKick(k: Kick, result: TDStepResult, reconcileOnly = false) {
    const p = this.player;
    const [lo, hi] = this.playerLateralBounds(p.s, p.lateral, p.halfW);
    p.s = Math.max(2, p.s + k.ds);
    p.lateral = Math.min(hi, Math.max(lo, p.lateral + k.dl));
    if (!reconcileOnly) result.nearMiss = false;
    const dv = Math.hypot(k.dvs, k.dvl);
    if (dv < 0.01) return;
    const c = Math.cos(p.heading), s = Math.sin(p.heading);
    const forward = p.vLong + k.dvs * c + k.dvl * s;
    p.vLong = p.reverse ? Math.min(0, forward) : Math.max(0, forward);
    p.vLat = Math.max(-10, Math.min(10, p.vLat + k.dvl * c - k.dvs * s));
    p.speed = Math.abs(p.vLong);
    this.spinRate = Math.max(-10, Math.min(10, this.spinRate + k.yaw));
    if (reconcileOnly) return;
    // Bumper contact still exchanges momentum. Ignore parking-speed taps,
    // but let a severe impact break through a previous scrape's grace window.
    if (dv < 1.9 || (p.scrapeCooldown > 0 && dv < 9)) return;
    p.scrapeCooldown = dv > 4 ? .8 : 1.15;
    p.boostTimer = p.draftCharge = 0;
    p.cameraShake = Math.max(p.cameraShake, Math.min(1, 0.15 + dv * 0.065));
    this.emitSparks(p.s + k.armS, p.lateral + k.armL, Math.sign(k.dvl || -k.armL) || 1, Math.min(18, Math.round(4 + dv)));
    result.impact = dv > 3.5 ? 'crash' : 'scrape';
    result.damagePct = Math.round(Math.min(32, 1 + dv * 1.65));
  }

  private consumePrediction(rival?: number, agent?: number): PredictedContact | undefined {
    const now = this.simClockMs;
    for (let i = this.predicted.length - 1; i >= 0; i--) {
      const pred = this.predicted[i];
      if (now - pred.at > 420) {
        this.predicted.splice(i, 1);
        continue;
      }
      if (pred.rival === rival && (agent === undefined || pred.agent === agent)) {
        this.predicted.splice(i, 1);
        return pred;
      }
    }
    return undefined;
  }

  private recordPrediction(kick: Kick, rival?: number, agent?: number): void {
    const now = this.simClockMs;
    this.predicted.push({ at: now, rival, agent, kick });
    if (this.predicted.length > 8) this.predicted.shift();
  }

  override reset(...args: Parameters<TopDownSim['reset']>) {
    this.rack = 0;
    this.spinRate = 0;
    this.pending = [];
    this.predicted = [];
    this.localHitCooldown.clear();
    this.simClockMs = 0;
    super.reset(...args);
  }

  // Shorter sightlines in the overhead camera need stronger highway stops.
  // Ease the assist out at parking speeds, preserving grip and vehicle differences.
  protected override forwardBrake(decel: number, speed: number): number {
    const gain = 1 + Math.min(1.25, Math.max(0, speed) / 24);
    return super.forwardBrake(decel, speed) * gain;
  }

  override step(dt: number, input: TDInput, active: boolean, sharedTraffic = false) {
    const p = this.player;
    // Once grip breaks, momentum still carries the car along its trajectory.
    // Integrate body yaw independently until the tyres regain grip.
    const sliding = active && (Math.abs(this.spinRate) > 0.1 || Math.abs(p.spin) > 0.015);
    if (sliding) {
      const counter = (input.steerAxis ?? Number(input.right) - Number(input.left)) * this.spinRate < 0;
      const grip = Math.abs(this.spinRate) < 3.8;
      if (grip) this.spinRate -= p.spin * 23 * dt;
      this.spinRate *= Math.exp(-dt * ((grip ? 8 : 1.2) + (counter ? 1.25 : 0)));
      p.spin += this.spinRate * dt;
      p.spin = Math.atan2(Math.sin(p.spin), Math.cos(p.spin));
      p.vLong *= Math.exp(-dt * Math.abs(Math.sin(p.spin)) * 1.35);
      if (Math.abs(p.spin) > 0.45 || Math.abs(this.spinRate) > 3.8) {
        input = { ...input, throttle: false, left: false, right: false, steerAxis: 0 };
      }
    } else {
      p.spin = this.spinRate = 0;
    }
    if (active && !p.reverse && input.handbrake && p.vLong>8 && p.kind!=='pulsar') {
      const axis=input.steerAxis ?? Number(input.right)-Number(input.left);
      const rotation=this.spec.drivetrain==='rwd' ? 1.38 : this.spec.drivetrain==='awd' ? .85 : 1;
      this.spinRate += (axis * rotation * (wet(this.sky)?1.18:1) - this.spinRate)*Math.min(1,dt*9);
    }
    const assist = active && !sliding && !p.reverse && !input.handbrake;
    if (assist) {
      const axis = input.steerAxis ?? Number(input.right) - Number(input.left);
      const speed = Math.max(1, p.vLong);
      const wheelbase = this.spec.wheelbase;
      // Limit sideways travel at highway speed.
      const target = axis * Math.min(0.41, (p.kind === 'pulsar' ? 6.1 : 5.73) / speed);
      // A quicker initial turn makes short taps useful without increasing
      // sustained sideways speed. Unwind faster than we wind up. When reversing direction, use the
      // extra authority only until the nose crosses the road heading.
      const counter = axis * p.heading < 0;
      // Unload the previous turn when the rider changes sides. Otherwise
      // the stored lean continues steering the bike against the new input.
      if (p.kind === 'pulsar' && p.lean * axis < 0) {
        p.lean *= Math.exp(-10 * dt);
        if (p.leanRate * axis < 0) p.leanRate *= Math.exp(-20 * dt);
      }
      if (p.steerCmd * axis < 0) p.steerCmd = 0;
      const inertia = Math.min(1.28,Math.max(.82, this.spec.massKg / 1200));
      const response = (counter || !axis ? 52 : 36) / inertia * (wet(this.sky) ? .69 : 1) * (1 - .35 * this.damage);
      const wings = this.wings(speed);
      let yawLimit = wings * (wet(this.sky) ? .78 : 1) * (1 - .22 * this.damage) * Math.min(counter ? 2.5 : 1.8, (counter ? 40 : axis ? 23 : 39) / speed);
      // The rack can respond quickly on a straight, but the tyres must
      // sustain the corner. Front-drive acceleration spends front grip.
      const { x } = courses[this.course];
      const curvature = (x(p.s+4)-2*x(p.s)+x(p.s-4))/16 +
        hairpinCurvature(this.course,p.s) * (this.circuit ? insideGain(p.s, p.lateral) : 1);
      const drive = this.spec.drivetrain;
      const traction = input.brake ? .79 : !input.throttle ? 1 :
        drive === 'fwd' ? .91 : drive === 'awd' ? .99 : .95;
      const grip = wings*9.81*this.spec.tireGrip*traction*TD_HANDLING[this.handling].grip*
        (wet(this.sky) ? .72 : 1)*(1-.18*this.damage);
      const demand = speed*speed*Math.abs(curvature)/grip;
      if (demand > .72 && axis*curvature>0) {
        const blend = Math.min(1,(demand-.72)/.28);
        yawLimit += (Math.min(yawLimit,grip/speed)-yawLimit)*blend;
      }
      // Centre the wheels on release. Only assisted settings correct
      // heading relative to the road, otherwise a bend steers the car.
      const error = target - p.heading * (axis ? 1 : this.steeringReturn());
      const yaw = Math.max(-yawLimit, Math.min(yawLimit, error * (axis ? 8 : 19)));
      const angle = Math.atan((wheelbase * yaw) / speed);
      this.rack += (Math.max(-0.45, Math.min(0.45, angle)) - this.rack) * (1 - Math.exp(-response * dt));
      p.steeringAngle = this.rack;
      p.yawRate = (p.vLong * Math.tan(this.rack)) / wheelbase;
      p.vLat += (p.yawRate * wheelbase * 0.45 - p.vLat) * (1 - Math.exp(-16 * dt));
    } else {
      this.rack = 0;
    }
    // Cut throttle while braking, but keep both pedals at rest as a neutral
    // hold so an overlapping accelerator key cannot trigger reverse.
    const cutGas = input.brake && input.throttle && !p.reverse && p.vLong >= 0.4;
    const result = super.step(dt, cutGas ? { ...input, throttle: false } : input, active, sharedTraffic);
    if (assist && !p.reverse) p.steeringAngle = this.rack;
    if (active) {
      this.simClockMs += dt * 1000;
      const nowMs = this.simClockMs;
      // 1. Apply authoritative server contacts (reconcile gently if already predicted locally).
      for (const item of this.pending) {
        const pred = this.consumePrediction(item.rival, item.agent);
        // A server-first impact must not also trigger the local overlap solver.
        if (!pred && item.rival !== undefined) this.localHitCooldown.set('r'+item.rival, nowMs + 180);
        if (!pred && item.agent !== undefined) this.localHitCooldown.set('a'+item.agent, nowMs + 150);
        if (pred) {
          const k = item.kick;
          const pk = pred.kick;
          this.applyKick({
            ds: (k.ds - pk.ds) * 0.35,
            dl: (k.dl - pk.dl) * 0.35,
            dvs: (k.dvs - pk.dvs) * 0.5,
            dvl: (k.dvl - pk.dvl) * 0.5,
            yaw: (k.yaw - pk.yaw) * 0.4,
            armS: k.armS,
            armL: k.armL,
          }, result, true);
        } else {
          this.applyKick(item.kick, result, false);
        }
      }
      this.pending.length = 0;

      // 2. Local / predicted traffic contact (instant 0ms reaction in both solo and multiplayer).
      const predictMp = sharedTraffic && this.serverContacts;
      for (const a of this.agents) {
        if (Math.abs(a.s - p.s) > 10) continue;
        const key = `a${a.id}`;
        if (predictMp) {
          const until = this.localHitCooldown.get(key);
          if (until !== undefined && nowMs < until) continue;
        }
        const body = this.roadBody();
        const kick = this.trafficContact(body, a);
        if (kick) {
          if (predictMp) {
            this.onPreContact?.();
            this.localHitCooldown.set(key, nowMs + 160);
            this.recordPrediction(kick, undefined, a.id);
            this.onPredictedShove?.(key, a.wreck?.vs ?? a.direction * a.speed * Math.cos(a.heading),
              a.wreck?.vlat ?? a.direction * a.speed * Math.sin(a.heading));
          }
          this.applyKick(kick, result);
          if (predictMp) break;
        }
      }

      // 3. Predicted player-vs-player contact in solid multiplayer rounds (0ms visual & physics reaction).
      if (predictMp && this.solidRivals && this.networkPeers.length) {
        for (const peer of this.networkPeers) {
          if (peer.status !== 'racing' || !peer.pose) continue;
          if (Math.abs(peer.pose.s - p.s) > 10) continue;
          const key = `r${peer.number}`;
          const until = this.localHitCooldown.get(key);
          if (until !== undefined && nowMs < until) continue;
          const pSpec = TD_PLAYER_SPECS[peer.ride];
          const vSpec = TD_VEHICLE_SPECS[pSpec.kind];
          const pvs = peer.vs ?? peer.pose.speed * Math.cos(peer.pose.heading);
          const pvl = peer.vl ?? peer.pose.speed * Math.sin(peer.pose.heading);
          const hit = contact(this.roadBody(), {
            s: peer.pose.s,
            lateral: peer.pose.lateral,
            vs: pvs,
            vl: pvl,
            heading: peer.pose.heading,
            halfW: vSpec.width * 0.46,
            halfL: vSpec.length * 0.47,
            mass: pSpec.massKg,
          });
          if (!hit) continue;
          const [kick, shove] = hit;
          this.onPreContact?.();
          this.localHitCooldown.set(key, nowMs + 180);
          this.recordPrediction(kick, peer.number);
          this.applyKick(kick, result);
          // Visually separate the opponent right away until the server's post-crash tick arrives.
          peer.pose.s += shove.ds;
          peer.pose.lateral += shove.dl;
          this.onPredictedShove?.(key, pvs + shove.dvs, pvl + shove.dvl);
          break;
        }
      }
      if (this.localHitCooldown.size > 16) {
        for (const [k, until] of this.localHitCooldown) {
          if (nowMs >= until) this.localHitCooldown.delete(k);
        }
      }
    }
    return result;
  }
}

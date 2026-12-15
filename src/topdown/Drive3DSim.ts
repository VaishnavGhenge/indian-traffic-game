import { TopDownSim, type TDInput, type TDAgent } from './TopDownSim';
import { createRoadProps, stepRoadProps, strikeProp, touchesProp, type RoadProp } from './RoadProps';
import { TD_DIVIDER_X, TD_SERVICE_OUTER, TD_METRO_WORK_END, TD_METRO_WORK_START, TD_PERSONALITIES, TD_PLAYER_SPECS, TD_SERVICE_MERGES, TD_ROAD_LENGTH, TD_VEHICLE_MASS, TD_VEHICLE_SPECS } from './TopDownTypes';

function approach(value: number, target: number, rate: number, dt: number): number {
  return value + (target - value) * (1 - Math.exp(-rate * dt));
}

export class Drive3DSim extends TopDownSim {
  protected override freeCollisions = true;
  /** Work-zone cones and barriers that can be knocked over. */
  props: RoadProp[] = createRoadProps();
  /** Bumped whenever a prop moves, so the renderer only rewrites matrices when needed. */
  propsVersion = 0;
  private passed = new WeakSet<TDAgent>();
  wet = false;
  private rack = 0;
  private previous = new WeakMap<TDAgent, { speed: number; lateral: number }>();

  override reset(...args: Parameters<TopDownSim['reset']>) {
    super.reset(...args);
    this.passed = new WeakSet();
    this.player.halfW = TD_VEHICLE_SPECS[this.player.kind].width / 2;
    this.player.halfL = TD_VEHICLE_SPECS[this.player.kind].length / 2;
    this.rack = 0;
    this.props = createRoadProps();
    this.propsVersion++;
    for (const a of this.agents) {
      // The flat sprites have smaller hitboxes than the 3D models, especially buses.
      const spec = TD_VEHICLE_SPECS[a.kind];
      a.halfW = spec.width / 2;
      a.halfL = spec.length / 2;
      if (a.kind === 'pmpml_bus' || a.kind === 'shivneri_bus') a.halfL = Math.max(a.halfL, 5.6);
      if (a.wrongSide || a.lane === 4) continue;
      const pace = (a.baseSpeed * 3.6 - spec.minSpeedKmh) / (spec.maxSpeedKmh - spec.minSpeedKmh);
      const fast = a.lane === (a.direction === 1 ? 2 : 0);
      const cruise = a.kind === 'auto' ? 56 + 16 * pace
        : spec.isHeavy ? 73 + 24 * pace
        : spec.isTwoWheeler ? 78 + 38 * pace
        : fast ? 119 + 38 * pace : 94 + 38 * pace;
      // Retain any initial slowdown for a queue or service road.
      if (a.speed === a.baseSpeed) a.speed = cruise / 3.6;
      a.baseSpeed = cruise / 3.6;
    }
    this.separateTraffic();
  }

  // Turn the front axle first. Wheelbase and speed determine the resulting yaw.
  private steer(input: TDInput, dt: number): void {
    const p = this.player;
    const axis = input.steerAxis ?? Number(input.right) - Number(input.left);
    const wheelbase = TD_VEHICLE_SPECS[p.kind].wheelbase;
    const speed = Math.max(1, p.vLong);
    const limit = Math.min(0.38, (p.kind === 'pulsar' ? 6.4 : 5.9) / speed);
    const error = limit * axis - p.heading * (axis ? 1 : this.steeringReturn());
    const maxYaw = Math.min(1.1, (this.wet ? 10.8 : 14) / speed);
    const yaw = Math.max(-maxYaw, Math.min(maxYaw, error * (axis ? 6 : 9)));
    const angle = Math.atan(wheelbase * yaw / speed);
    this.rack = approach(this.rack, Math.max(-0.45, Math.min(0.45, angle)), this.wet ? 10 : 14, dt);
    p.steeringAngle = this.rack;
    p.yawRate = p.vLong * Math.tan(this.rack) / wheelbase;
    // Carry the turn through the tyre solver without building up lateral slide.
    p.vLat = approach(p.vLat, p.yawRate * wheelbase * 0.45, 16, dt);
  }

  // Preserve queues and work-zone stops, but let clear highway lanes build speed
  // even through the long congestion zone approaching Radha Chowk.
  private recoverCruise(dt: number): void {
    for (const a of this.agents) {
      if (a.wreck || a.direction !== 1 || a.lane > 2 || a.targetLane !== a.lane ||
          a.s > TD_ROAD_LENGTH - 45 || (a.s > TD_METRO_WORK_START - 150 && a.s < TD_METRO_WORK_END) ||
          TD_PERSONALITIES[a.kind].curbStopper) continue;
      const floor = Math.min(a.baseSpeed, (this.difficulty === 'heavy' ? 60 : 80) / 3.6 + a.lane * 3);
      if (a.speed >= floor) continue;
      const previous = this.previous.get(a)?.speed ?? a.speed;
      const free = Math.min(floor, previous + TD_PERSONALITIES[a.kind].accel * dt);
      if (free <= a.speed) continue;
      let target = free;
      const follow = (other: typeof this.player | TDAgent) => {
        if (other.s <= a.s || Math.abs(other.lateral - a.lateral) >= a.halfW + other.halfW + 0.25) return;
        const gap = other.s - a.s - a.halfL - other.halfL;
        const room = gap - 2 - free * TD_PERSONALITIES[a.kind].headway;
        target = Math.min(target, other.speed + room * 0.55);
      };
      follow(this.player);
      for (const other of this.agents) if (other.direction === 1) follow(other);
      if (target <= a.speed) continue;
      a.s += (target - a.speed) * dt;
      a.speed = target;
      a.braking = target < previous - 0.2;
    }
  }

  // During damage cooldown the shared simulation allows a slow sideways push.
  // Retain the contact face so a faster vehicle cannot drive through the other.
  private resolveContact(previousS: number, previousLat: number, allowSide: boolean): boolean {
    let changed = false;
    const p = this.player;
    for (const a of this.agents) {
      if (a.wreck) continue;
      const length = a.halfL + p.halfL;
      const width = a.halfW + p.halfW;
      if (Math.abs(a.s - p.s) >= length || Math.abs(a.lateral - p.lateral) >= width) continue;
      changed = true;
      if (a.wrongSide || (allowSide && Math.abs(previousLat - a.lateral) >= width - 0.08)) {
        p.lateral = a.lateral + (a.wrongSide ? 1 : Math.sign(previousLat - a.lateral)) * (width + 0.01);
        p.vLat = 0;
      } else if (a.s >= previousS && !a.wrongSide) {
        p.s = a.s - length - 0.02;
        p.speed = p.vLong = Math.min(p.vLong, a.speed);
      } else if (a.direction === 1) {
        a.s = p.s - length - 0.02;
        a.speed = Math.min(a.speed, p.speed);
        a.braking = true;
      }
    }
    return changed;
  }

  // Impatient Indian drivers dive into split-lines, undertake left, or cut across late for exits.
  private chooseShortcut(a: TDAgent): void {
    if (a.wreck || a.direction !== 1 || a.lane === 4 || a.pendingLane !== a.lane ||
        a.targetLane !== a.lane || a.cooldown > 0 || TD_VEHICLE_SPECS[a.kind].isHeavy) return;
    if (a.s > TD_METRO_WORK_START - 155 && a.s < TD_METRO_WORK_END + 35) return;
    const behind = this.player.s - a.s;
    const impatient = a.kind === 'auto' || a.kind === 'pulsar' || a.kind === 'i20' || a.kind === 'fortuner' || a.id % 2 === 0;
    const catching = behind > 8 && behind < 42 && a.baseSpeed > this.player.speed + 1.5 &&
      Math.abs(this.player.lateral - a.lateral) < 2.1;
    const lateExit = a.lane > 0 && a.lane <= 2 && a.id % 4 === 2 &&
      TD_SERVICE_MERGES.some(zone => zone.end - a.s > 20 && zone.end - a.s < 85);
    if (!lateExit && !(impatient && catching)) return;
    const isNimble = TD_VEHICLE_SPECS[a.kind].isTwoWheeler || a.kind === 'auto' || a.kind === 'swift' || a.kind === 'i20';
    // Dart onto a painted lane divider or undertake left!
    if (!lateExit && isNimble) {
      a.pendingLane = a.lane === 2 ? 6 : a.lane === 1 ? 5 : a.lane === 5 ? 0 : 5;
    } else {
      a.pendingLane = a.lane === 0 ? 1 : a.lane === 6 ? 1 : a.lane === 5 ? 0 : a.lane - 1;
    }
    a.signalTimer = .05;
    a.cooldown = 0.85;
  }

  private followOncoming(dt: number): void {
    const passed: TDAgent[] = [];
    // The simulator processes the opposing carriageway in ascending road distance.
    for (const a of this.agents) {
      if (a.direction !== -1 || a.wrongSide || a.wreck) continue;
      let target = a.baseSpeed;
      for (let i = passed.length - 1; i >= 0; i--) {
        const lead = passed[i];
        if (a.s - lead.s > 75) break;
        if (Math.abs(a.lateral - lead.lateral) >= a.halfW + lead.halfW + 0.35) continue;
        const gap = a.s - lead.s - a.halfL - lead.halfL;
        target = Math.min(target, lead.speed + (gap - 3 - a.speed * 0.75) * 0.65);
        break;
      }
      a.braking = target < a.speed - 0.5;
      a.speed = Math.max(0, Math.max(a.speed - 6 * dt, Math.min(target, a.speed + 3 * dt)));
      passed.push(a);
    }
  }

  // Re-check after a merge, respawn or wrap. Resolve leaders first so queues stay solid.
  private separateTraffic(): void {
    const cars = this.agents;
    cars.sort((a, b) => b.direction - a.direction || (b.s - a.s) * a.direction);
    for (let i = 1; i < cars.length; i++) {
      const a = cars[i];
      if (a.wreck) continue;
      // Wrong-way scooters share the service road with forward queues.
      // Filter into the closest open gap, or yield if both sides are closed.
      if (a.wrongSide) {
        const nearby = cars.filter(b => b.direction === 1 && !b.wreck &&
          Math.abs(a.s - b.s) < a.halfL + b.halfL + .1);
        const clear = (x: number) => nearby.every(b => Math.abs(x - b.lateral) >= a.halfW + b.halfW + .05);
        if (!clear(a.lateral)) {
          const gaps = nearby.flatMap(b => [b.lateral - a.halfW - b.halfW - .1, b.lateral + a.halfW + b.halfW + .1])
            .filter(x => x > TD_SERVICE_OUTER + a.halfW && x < TD_DIVIDER_X - a.halfW && clear(x));
          if (gaps.length) a.lateral = gaps.sort((x,y) => Math.abs(x-a.lateral) - Math.abs(y-a.lateral))[0];
          else a.s = Math.max(...nearby.map(b => b.s + b.halfL + a.halfL + .2));
        }
      }
      for (let j = i - 1; j >= 0; j--) {
        const lead = cars[j];
        if (lead.direction !== a.direction) break;
        if (lead.wreck) continue;
        const gap = (lead.s - a.s) * a.direction;
        if (gap > 18) break;
        const width = a.halfW + lead.halfW + a.halfL * Math.abs(Math.sin(a.heading))
          + lead.halfL * Math.abs(Math.sin(lead.heading));
        if (Math.abs(a.lateral - lead.lateral) >= width + 0.08) continue;
        const spacing = a.halfL + lead.halfL + 0.35;
        if (gap >= spacing) continue;
        // Reject a sideways incursion before applying any longitudinal correction.
        const prior = this.previous.get(a);
        if (prior && Math.abs(prior.lateral - lead.lateral) >= a.halfW + lead.halfW + 0.08 &&
            Math.abs(prior.lateral - a.lateral) < 0.5) {
          a.lateral = prior.lateral;
          a.heading = 0;
          continue;
        }
        a.s = lead.s - a.direction * spacing;
        a.speed = Math.min(a.speed, lead.speed);
        a.braking = true;
      }
    }
  }

  override step(dt: number, input: TDInput, active: boolean, sharedTraffic = false) {
    const p = this.player;
    // Reverse uses the base sim's kinematic steering; this forward-driving controller stands aside.
    const steering = active && !input.handbrake && !p.reverse;
    if (steering) this.steer(input, dt);
    else this.rack = 0;
    if (!sharedTraffic) this.followOncoming(dt);
    const before = p.s;
    const previousLat = p.lateral;
    if (!sharedTraffic) {
      for (const a of this.agents) {
        if (active) this.chooseShortcut(a);
        // Impatient drivers look for a gap again quickly, sometimes signalling
        // only as they move. The common lane-clearance checks still apply.
        if (a.direction === 1 && (a.kind === 'auto' || a.kind === 'pulsar' || a.id % 4 === 0)) {
          if (a.braking) a.cooldown = Math.min(a.cooldown, .45);
          if (a.pendingLane !== a.targetLane) a.signalTimer = Math.min(a.signalTimer, .09);
        }
        const prior = this.previous.get(a);
        if (prior) {
          prior.speed = a.speed;
          prior.lateral = a.lateral;
        } else this.previous.set(a, { speed: a.speed, lateral: a.lateral });
      }
    }
    // Wet braking loses traction. Apply the extra stopping distance before
    // the shared collision solver so it still checks the full movement.
    if (active && this.wet && input.brake && p.vLong > 1) {
      p.vLong += 2.25 * dt;
    }
    const result = super.step(dt, input, active, sharedTraffic);
    if (steering && !p.reverse) p.steeringAngle = this.rack;
    if (!sharedTraffic) {
      this.recoverCruise(dt);
      this.separateTraffic();
      // A side contact in a tight gap can put us against a second car.
      // Yield longitudinally when there is no room to finish the lane change.
      for (let pass = 0; active && pass < 3; pass++) {
        if (!this.resolveContact(before, previousLat, pass === 0)) break;
        this.separateTraffic();
      }
    }
    // Count actual forward crossings, excluding approaching vehicles and LAN traffic.
    const passes = active && !sharedTraffic ? this.agents.reduce((count, a) => {
      if (a.direction !== 1 || this.passed.has(a) || a.s >= p.s || a.s - a.speed * dt < before ||
          Math.abs(a.lateral - p.lateral) > 6.5) return count;
      this.passed.add(a);
      return count + 1;
    }, 0) : 0;
    const smashed = this.updateProps(dt, active, result);
    return { ...result, passes, smashed };
  }

  /**
   * Player, traffic and wrecks against the work-zone props. A barrier hit costs
   * the player speed and a little body damage; cones cost almost nothing.
   */
  private updateProps(dt: number, active: boolean, result: ReturnType<TopDownSim['step']>): { cones: number; barriers: number } {
    const smashed = { cones: 0, barriers: 0 };
    const p = this.player;
    const pm = TD_PLAYER_SPECS[p.rideId].massKg;
    for (const prop of this.props) {
      if (Math.abs(prop.s - p.s) > 260 && !prop.moving) continue;
      if (active && touchesProp(prop, p.s, p.lateral, p.halfL, p.halfW)) {
        const ch = Math.cos(p.heading);
        const sh = Math.sin(p.heading);
        const resting = !prop.moving;
        const dv = strikeProp(prop, p.lateral, p.vLong * ch - p.vLat * sh, p.vLong * sh + p.vLat * ch, pm);
        if (dv > 0) {
          p.vLong = p.vLong >= 0 ? Math.max(0, p.vLong - dv) : Math.min(0, p.vLong + dv);
          p.speed = Math.max(0, p.vLong);
          if (resting) smashed[prop.kind === 'cone' ? 'cones' : 'barriers']++;
          if (prop.kind === 'barrier' && dv > 0.4) {
            p.cameraShake = Math.max(p.cameraShake, Math.min(0.7, 0.15 + dv * 0.08));
            if (p.scrapeCooldown <= 0) {
              result.impact = result.impact === 'crash' || dv > 3.5 ? 'crash' : 'scrape';
              result.damagePct = Math.max(result.damagePct, Math.round(Math.min(14, 2 + dv * 2)));
              p.scrapeCooldown = 0.45;
            }
          }
        }
      }
      for (const a of this.agents) {
        if (Math.abs(a.s - prop.s) > a.halfL + 3 || !touchesProp(prop, a.s, a.lateral, a.halfL, a.halfW)) continue;
        const vs = a.wreck ? a.wreck.vs : a.direction * a.speed * Math.cos(a.heading);
        const vl = a.wreck ? a.wreck.vlat : a.direction * a.speed * Math.sin(a.heading);
        const dv = strikeProp(prop, a.lateral, vs, vl, TD_VEHICLE_MASS[a.kind]);
        if (a.wreck && dv > 0) {
          const k = Math.max(0, 1 - dv / Math.max(0.1, Math.hypot(vs, vl)));
          a.wreck.vs *= k;
          a.wreck.vlat *= k;
        }
      }
    }
    if (stepRoadProps(this.props, dt) || smashed.cones || smashed.barriers) this.propsVersion++;
    return smashed;
  }
}

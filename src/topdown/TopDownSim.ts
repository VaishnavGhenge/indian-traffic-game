import { corners, insideGain, lapGap, LAPS, offTrack, onTrack, raceLength, speedPlan, walls, wrap, type SpeedPlan } from './Circuit';
import { cornerSpeed, deckHeight, hairpinCurvature, incidents, insetAt, sections } from './RoadSections';
import { courses, wet, type Course, type Sky } from './Courses';
import { contact, type Body, type Kick } from './HighwayContact';
import {
  TD_DIFFICULTIES,
  TD_DIVIDER_X,
  TD_FORWARD_LANES,
  TD_MAIN_LEFT_EDGE,
  TD_MEDIAN_HALF,
  TD_METRO_WORK_END,
  TD_METRO_WORK_START,
  TD_MULA_END,
  TD_MULA_START,
  TD_ONCOMING_LANES,
  TD_PERSONALITIES,
  TD_PLAYER_SPECS,
  TD_ROAD_LENGTH,
  TD_SERVICE_CENTER,
  TD_SERVICE_MERGES,
  TD_SERVICE_OUTER,
  TD_SHOULDER_X,
  TD_SPLIT_01_X,
  TD_SPLIT_12_X,
  TD_VEHICLE_MASS,
  TD_VEHICLE_SPECS,
  TDDifficulty,
  TDPlayerRideId,
  TDVehicleKind,
  tdHasServiceRoad,
  tdIsInServiceMerge,
  TD_HANDLING,
  type TDHandling,
  type TDPlayerSpec,
} from './TopDownTypes';

export interface TDInput {
  throttle: boolean;
  brake: boolean;
  handbrake?: boolean;
  left: boolean;
  right: boolean;
  /** Optional analog steering (-1 left .. +1 right) for mobile gravity tilt / gamepad */
  steerAxis?: number;
  horn: boolean;
  dipper: boolean;
}

/** External obstacle (e.g. a remote LAN player) that AI traffic must follow and not merge into. */
export interface TDObstacle {
  horn?: boolean;
  dipper?: boolean;
  vl?: number;
  s: number;
  lateral: number;
  halfW: number;
  halfL: number;
  speed: number;
}

export interface TDPlayer {
  rideId: TDPlayerRideId;
  kind: TDVehicleKind;
  paint: string;
  s: number;
  lateral: number;
  speed: number; // m/s (forward magnitude)
  vLong: number; // body-frame forward velocity (m/s)
  vLat: number; // body-frame lateral slide velocity (m/s)
  spin: number; // body rotation relative to the direction of travel during a skid
  yawRate: number; // rad/s
  heading: number; // rad (+ = turning right)
  steeringAngle: number;
  steerCmd: number; // -1..1 progressive keyboard steering ramp
  lean: number; // motorcycle lean angle (rad)
  leanRate: number; // rad/s
  bodyRoll: number; // -1..1 visual suspension roll
  bodyPitch: number; // -1..1 visual dive (+) / squat (-)
  headYaw: number; // rider helmet look-into-turn angle
  gear: number;
  rpmNorm: number;
  shiftTimer: number;
  slipRatio: number; // 0..1 tire slip intensity
  absActive: boolean;
  halfW: number;
  halfL: number;
  topSpeedKmh: number;
  draftCharge: number;
  boostTimer: number;
  scrapeCooldown: number;
  /** True while touching a wall, so the contact bounce is applied once per hit instead of every sub-step */
  wallContact: boolean;
  cameraShake: number;
  braking: boolean;
  dipperOn: boolean;
  wheelPhase: number;
  /** Reverse gear engaged (hold brake at a standstill). vLong goes negative while true. */
  reverse: boolean;
  /** Seconds the brake has been held at a standstill, to engage reverse. */
  reverseHold: number;
}

export interface TDAgent {
  id: number;
  kind: TDVehicleKind;
  color: string;
  helmetColor: string;
  jacketColor: string;
  s: number;
  lateral: number;
  speed: number;
  baseSpeed: number;
  heading: number;
  steeringAngle: number;
  lane: number;
  targetLane: number;
  pendingLane: number;
  signalTimer: number;
  cooldown: number;
  direction: 1 | -1; // 1 = forward (Wakad->Radha), -1 = oncoming (or wrong-side scooter!)
  wrongSide: boolean;
  halfW: number;
  halfL: number;
  braking: boolean;
  blinker: -1 | 0 | 1;
  nearMissAwarded: boolean;
  passWhooshed: boolean;
  wheelPhase: number;
  lean: number;
  headYaw: number;
  hornTime?: number;
  hornCooldown?: number;
  blockedTime?: number;
  yieldTime?: number;
  wanderPhase?: number;
  straddleOffset?: number;
  /** Stationary service-road blocker (broken-down or parked vehicle). Never driven by the AI. */
  parked?: boolean;
  incident?: number;
  clearsAt?: number;
  frustration?: number;
  panic?: number;
  /** Belongs to the service road: recycling always puts it back there, even after it merged out. */
  svcHome?: boolean;
  /** Set while the vehicle is out of control after an impact. The AI is suspended. */
  wreck?: TDWreck;
}

export interface TDWreck {
  vs: number; // road-frame velocity along s (m/s)
  vlat: number; // road-frame lateral velocity (m/s)
  yawRate: number;
  y: number; // height above the road
  vy: number;
  roll: number; // rotation about the long axis (rad)
  rollRate: number;
  rest: number; // seconds spent stationary
}

export interface TDSkidMark {
  s1: number;
  lat1: number;
  s2: number;
  lat2: number;
  alpha: number;
}

export interface TDSpark {
  shard?: 'glass' | 'trim' | 'paint';
  s: number;
  lat: number;
  vs: number;
  vlat: number;
  life: number;
  maxLife: number;
}

export interface TDSparkEvent {
  s: number;
  lateral: number;
  side: number;
  count: number;
}

export interface TDStepResult {
  impact: 'none' | 'scrape' | 'crash';
  damagePct: number;
  nearMiss: boolean;
  isDrafting: boolean;
  passEvent: { heavy: boolean; pan: number; relSpeed: number } | null;
  tireScrub: number;
  /** Vehicles the player knocked out of control this step. */
  knocks: number;
}

// Channel indices for forward vehicles
// Mula bridge approach: divider opens at the merge, taper starts, taper complete, bridge deck.
/** Service traffic relative to the base table: spawned along the route, and held around the player. */
const SVC_SPAWN = 3;
const SVC_WINDOW = 7;
const RECYCLE_AHEAD = 340;
const RECYCLE_BEHIND = 160;
const ROAD_MESH_START = -50;
const BRIDGE_MERGE_OPEN = TD_MULA_START - 115;
const BRIDGE_FUNNEL_START = TD_MULA_START - 100;
const BRIDGE_FUNNEL_FULL = TD_MULA_START - 22;
const BRIDGE_FUNNEL_END = TD_MULA_START - 8;

const CH_L0 = 0;
const CH_L1 = 1;
const CH_L2 = 2; // Closed during Metro Line 3 works
const CH_SHOULDER = 3;
const CH_SERVICE = 4;
const CH_SPLIT_01 = 5;
const CH_SPLIT_12 = 6;

const CHANNEL_X = [
  TD_FORWARD_LANES[0],
  TD_FORWARD_LANES[1],
  TD_FORWARD_LANES[2],
  TD_SHOULDER_X,
  TD_SERVICE_CENTER,
  TD_SPLIT_01_X,
  TD_SPLIT_12_X,
];

const HELMET_COLORS = ['#111827', '#dc2626', '#f8fafc', '#1d4ed8', '#eab308'];
const JACKET_COLORS = ['#1e3a8a', '#334155', '#991b1b', '#0f766e', '#d97706', '#475569', '#166534'];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(a: number, b: number, lambda: number, dt: number): number {
  return a + (b - a) * (1 - Math.exp(-lambda * dt));
}

function smoothstep(x: number, e0: number, e1: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export class TopDownSim {
  player: TDPlayer;
  course: Course = 'city';
  sky: Sky = 'clear';
  loadout?: TDPlayerSpec;
  damage = 0;
  sprint = false;
  /** Laps of a circuit race. A sprint is one lap. */
  laps = LAPS;
  get circuit() { return this.course === 'circuit'; }
  get roadLength() {
    if (this.circuit) return raceLength(this.sprint ? 1 : this.laps);
    return this.sprint ? 2000 : courses[this.course].length;
  }
  /** No-traffic mode seals all slip ramps so drivers stay on the main highway. */
  get serviceRoadClosed() { return this.difficulty === 'none'; }
  get spec(): TDPlayerSpec {
    const spec = this.loadout ?? TD_PLAYER_SPECS[this.player.rideId];
    return this.circuit && spec.trackSpeed ? onTrack(spec) : spec;
  }
  agents: TDAgent[] = [];
  skids: TDSkidMark[] = [];
  sparks: TDSpark[] = [];
  sparkEventSeq = 0;
  lastSparkEvent: TDSparkEvent | null = null;
  difficulty: TDDifficulty = 'moderate';
  /** Remote players etc. AI traffic brakes for these and won't merge into them. */
  externalObstacles: TDObstacle[] = [];
  solidRivals = false;
  /**
   * Momentum-based crashes: hit vehicles are knocked out of control, and the
   * metro work zone has no invisible wall (the 3D sim supplies physical props).
   * The overhead game keeps the work zone and uses oriented contacts instead.
   */
  protected freeCollisions = false;
  protected overheadContacts = false;
  private localDriverActive = false;
  private firstNeighbor = 0;
  private pastNeighbor = 0;
  private nextId = 1;
  private trafficGap = 46;
  private recycleTimer = 0;
  private forwardDensity = 0;
  private serviceDensity = 0;
  // Server races need traffic along the whole route for separated packs.
  sharedHost = false;
  private trafficTime = 0;
  private nextClear = Infinity;
  private get specialRoad() { return this.overheadContacts || this.sharedHost; }
  private get serviceSpawn() { return this.freeCollisions ? 1 : this.sharedHost ? 4 : SVC_SPAWN; }
  private parkedAgents: TDAgent[] = [];
  private oncomingScratch: TDAgent[] = [];
  /** Full-width service-road jams: [first blocked s, merge-zone start before it]. */
  deadlocks: Array<[number, number]> = [];
  /** How much the car follows the road by itself. Hard leaves every bend to the driver. */
  handling: TDHandling = 'easy';
  recovery = 0;
  edgeTime = 0;
  speedZone: 'SERVICE' | 'SHOULDER' | 'OFF TRACK' | null = null;

  // On a straight, unwind a lane change promptly. As the road curves the
  // driver must supply the turn. Hard leaves heading entirely to the driver.
  protected steeringReturn() {
    const { settle } = TD_HANDLING[this.handling];
    if (!settle) return 0;
    const { x } = courses[this.course], { s } = this.player;
    const bend = 64 * Math.abs(hairpinCurvature(this.course, s)) + Math.abs(x(s + 8) - 2 * x(s) + x(s - 8));
    return 1 - (1 - settle) * smoothstep(bend, 0, .095);
  }

  /** Grip multiplier from the wings at this speed. */
  protected wings(speed: number) { return 1 + (this.spec.downforce ?? 0) * Math.min(1, (speed / 70) ** 2); }

  private planned?: { key: string; plan: SpeedPlan };
  /** The fastest speeds round the circuit for this car in this weather. */
  get speedPlan() {
    const { spec, handling } = this;
    const key = [spec.id, spec.maxSpeedKmh, spec.tireGrip, spec.brakeDecel, spec.engineAccel, handling, wet(this.sky)].join();
    if (this.planned?.key !== key) {
      this.planned = { key, plan: speedPlan(spec, handling, wet(this.sky), v => this.forwardBrake(spec.brakeDecel, v)) };
    }
    return this.planned.plan;
  }

  get bendNotice() {
    const { s, vLong, reverse } = this.player;
    if (reverse) return '';
    if (this.circuit) {
      const at = wrap(s), next = corners().find(c => c.end > at) ?? corners()[0];
      const apex = this.speedPlan.at(next.apex);
      if (lapGap(next.start, s) > Math.max(70, vLong * 2.6) || apex * 3.6 > this.spec.maxSpeedKmh * .93) return '';
      const label = `TURN ${next.number} · ${Math.round(apex * .36) * 10} km/h`;
      return next.dir > 0 ? label + ' ›' : '‹ ' + label;
    }
    const { x } = courses[this.course];
    if (this.specialRoad) {
      let next: TDAgent | undefined;
      for (const a of this.agents) {
        if (a.incident && a.s > s - 3 && a.s < s + 135 && (!next || a.s < next.s)) next = a;
      }
      if (next) return incidents[next.incident!] + (next.lateral < -7 ? ' · MOVE RIGHT ›' : ' · ‹ MOVE LEFT');
      for (const z of sections[this.course]) {
        if (s < z.start - 95 || s >= z.end) continue;
        if (z.kind === 'hairpin') {
          const speed = wet(this.sky) ? 55 : 70;
          return (vLong * 3.6 > speed + 5 ? 'BRAKE · ' : '') +
            (z.direction === -1 ? '‹ LEFT HAIRPIN' : 'RIGHT HAIRPIN ›') + ' · ' + speed + ' km/h';
        }
        if (s < z.start + 22) return z.kind === 'tunnel' ? 'TUNNEL · NARROW' : 'FLYOVER · NARROW';
      }
    }
    const reach = Math.max(24, Math.min(48, vLong * 1.4));
    const turn = (x(s + reach + 4) - x(s + reach - 4) - x(s + 4) + x(s - 4)) / 8;
    if (Math.abs(turn) < .135) return '';
    return turn > 0 ? 'RIGHT ››' : '‹‹ LEFT';
  }

  // Only active opponents count. A small launch gap or a crashed leader
  // must never grant extra power. Keep the final sprint unassisted.
  updateRecovery(opponents: readonly {status: string; pose?: {s: number}}[]) {
    let gap = 0;
    for (const other of opponents) {
      if (other.status === 'racing' && other.pose) gap = Math.max(gap, other.pose.s - this.player.s);
    }
    this.recovery = smoothstep(gap, 22, 155) * smoothstep(this.roadLength - this.player.s, 80, 240);
  }

  constructor(rideId: TDPlayerRideId = 'swift') {
    this.player = this.makePlayer(rideId);
  }

  private makePlayer(rideId: TDPlayerRideId): TDPlayer {
    const pSpec = TD_PLAYER_SPECS[rideId];
    const vSpec = TD_VEHICLE_SPECS[pSpec.kind];
    return {
      rideId,
      kind: pSpec.kind,
      paint: pSpec.paint,
      s: 16,
      lateral: TD_FORWARD_LANES[1],
      speed: 0,
      vLong: 0,
      vLat: 0,
      spin: 0,
      yawRate: 0,
      heading: 0,
      steeringAngle: 0,
      steerCmd: 0,
      lean: 0,
      leanRate: 0,
      bodyRoll: 0,
      bodyPitch: 0,
      headYaw: 0,
      gear: 1,
      rpmNorm: 0.18,
      shiftTimer: 0,
      slipRatio: 0,
      absActive: false,
      halfW: vSpec.width * 0.46,
      halfL: vSpec.length * 0.47,
      topSpeedKmh: 0,
      draftCharge: 0,
      boostTimer: 0,
      scrapeCooldown: 0,
      wallContact: false,
      cameraShake: 0,
      braking: false,
      dipperOn: false,
      wheelPhase: 0,
      reverse: false,
      reverseHold: 0,
    };
  }

  setPlayerRide(rideId: TDPlayerRideId): void {
    const keepS = this.player.s;
    const keepLat = this.player.lateral;
    this.player = this.makePlayer(rideId);
    this.player.s = keepS;
    this.player.lateral = keepLat;
  }

  reset(difficulty: TDDifficulty, rollingStart: boolean): void {
    if (this.circuit) difficulty = 'none';
    this.difficulty = difficulty;
    this.damage = 0;
    this.externalObstacles = [];
    this.player = this.makePlayer(this.player.rideId);
    if (this.loadout) {
      const { kind, paint } = this.loadout, dimensions = TD_VEHICLE_SPECS[kind];
      Object.assign(this.player, { kind, paint, halfL: dimensions.length * .47, halfW: dimensions.width * .46 });
    }
    const startSpeed = rollingStart ? 54 / 3.6 : 0;
    this.player.speed = startSpeed;
    this.player.vLong = startSpeed;
    this.player.reverse = false;
    this.player.reverseHold = 0;
    if (rollingStart) {
      const gears = this.spec.gearTopKmh;
      const kmh = startSpeed * 3.6;
      const gIdx = gears.findIndex((top) => kmh < top);
      this.player.gear = gIdx === -1 ? gears.length : gIdx + 1;
    }
    this.skids = [];
    this.sparks = [];
    this.lastSparkEvent = null;
    this.recovery = this.edgeTime = 0;
    this.speedZone = null;
    this.recycleTimer = 0;
    this.trafficTime = 0;
    this.nextClear = Infinity;
    this.spawnTraffic(difficulty);
    if (this.specialRoad && difficulty !== 'none') this.placeIncidents();
    if (!this.freeCollisions) this.spaceOncoming(0);
    let forward = 0;
    let serviceForward = 0;
    for (const a of this.agents) {
      if (a.direction !== 1 || a.parked) continue;
      if (a.svcHome) serviceForward++;
      else forward++;
    }
    this.forwardDensity = forward / this.roadLength;
    const serviceLength = Math.max(1, this.roadLength - (TD_MULA_END - TD_MULA_START + 24));
    // Recycling holds the stretch around the player denser than the route average,
    // so the service road looks packed without simulating it packed end to end.
    this.serviceDensity = serviceForward / serviceLength * (this.freeCollisions ? 1 : SVC_WINDOW / this.serviceSpawn);
  }

  /**
   * Keep traffic around the player. Cars that pull more than RECYCLE_AHEAD m ahead
   * (e.g. while the player is stopped) re-enter from behind and drive past again;
   * cars left far behind re-enter ahead. Both swaps happen outside the rendered
   * window (-55..275 m), so nothing pops in view.
   */
  private recycleTraffic(): void {
    const p = this.player;
    // Keep the stretch around the player at the race's normal traffic density:
    // only pull cars in while the window holds fewer than it would on average.
    const isRecyclable = (a: TDAgent) =>
      a.direction === 1 && !a.parked && !a.svcHome && a.lane !== CH_SERVICE && a.targetLane !== CH_SERVICE;
    // Service vehicles that merged out still count as service traffic, so the
    // service road refills instead of draining onto the highway over a race.
    const isServiceRecyclable = (a: TDAgent) =>
      a.direction === 1 && !a.parked && !!a.svcHome && !a.wreck;
    let inWindow = 0;
    let serviceInWindow = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const relS = a.s - p.s;
      if (relS >= -RECYCLE_BEHIND && relS <= RECYCLE_AHEAD) {
        if (isRecyclable(a)) inWindow++;
        // Only count what is physically on the service road; merged-out ones still recycle back.
        else if (isServiceRecyclable(a) && a.lateral < TD_DIVIDER_X) serviceInWindow++;
      }
    }
    const target = this.forwardDensity * (RECYCLE_AHEAD + RECYCLE_BEHIND);
    const serviceTarget = this.serviceDensity * (RECYCLE_AHEAD + RECYCLE_BEHIND);

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const relS = a.s - p.s;
      if (a.direction === 1) {
        if (isServiceRecyclable(a)) {
          if (relS > RECYCLE_AHEAD) {
            if (serviceInWindow >= serviceTarget) continue;
            const s = Math.max(p.s - (58 + Math.random() * 70), ROAD_MESH_START);
            if (p.s - s > 56 && this.respawnService(a, s)) serviceInWindow++;
          } else if (relS < -RECYCLE_BEHIND) {
            if (serviceInWindow >= serviceTarget) continue;
            const s = p.s + 285 + Math.random() * 55;
            if (s < this.roadLength - 70 && this.respawnService(a, s)) serviceInWindow++;
          }
          continue;
        }
        if (!isRecyclable(a)) continue;
        if (relS > RECYCLE_AHEAD) {
          if (inWindow >= target) continue;
          // Re-enter just out of sight behind (the road mesh starts at s = -60).
          const s = Math.max(p.s - (58 + Math.random() * 70), ROAD_MESH_START);
          const ok = p.s - s > 56
            ? this.respawnForward(a, s, true)
            : this.respawnForward(a, p.s + 285 + Math.random() * 45, false);
          if (ok) inWindow++;
        } else if (relS < -RECYCLE_BEHIND) {
          if (inWindow >= target) continue;
          const s = p.s + 285 + Math.random() * 45;
          if (s < this.roadLength - 70 && this.respawnForward(a, s, false)) inWindow++;
        }
      } else if (relS < -RECYCLE_BEHIND) {
        // Oncoming traffic / wrong-side scooters the player has passed come round again ahead.
        const s = p.s + 290 + Math.random() * 90;
        if (s > this.roadLength - 50) continue;
        if (a.wrongSide && !tdHasServiceRoad(s)) continue;
        if (!a.wrongSide && this.oncomingLaneBusy(a, s)) continue;
        a.s = s;
        a.wreck = undefined;
        a.passWhooshed = false;
        a.nearMissAwarded = !a.wrongSide;
      }
    }
  }

  // The server has no local driver. Refill upcoming service-road sections
  // for each pack, never moving a vehicle in any driver's broadcast window.
  private refillSharedService() {
    const drivers = this.externalObstacles;
    for (const driver of drivers) {
      const start = driver.s + 220;
      const end = Math.min(start + 134, this.roadLength - 70);
      if (end <= start) continue;
      let needed = Math.ceil((end - start) * this.serviceDensity);
      for (const a of this.agents) {
        if (a.svcHome && a.lateral < TD_DIVIDER_X && a.s >= start && a.s < end) needed--;
      }
      if (needed <= 0) continue;
      for (const a of this.agents) {
        if (!a.svcHome || a.wreck || a.parked || (a.s >= start && a.s < end)) continue;
        if (drivers.some(d => a.s > d.s - 155 && a.s < d.s + 220)) continue;
        if (a.s > driver.s - 155 && a.lateral < TD_DIVIDER_X && a.s < this.roadLength) continue;
        const s = start + Math.random() * (end - start);
        if (drivers.some(d => s > d.s - 155 && s < d.s + 220)) continue;
        if (this.respawnService(a, s)) break;
      }
    }
  }

  private oncomingLaneBusy(a: TDAgent, s: number): boolean {
    for (let i = 0; i < this.agents.length; i++) {
      const o = this.agents[i];
      if (o === a || o.direction !== -1 || o.wrongSide) continue;
      if (Math.abs(o.lateral - a.lateral) >= o.halfW + a.halfW + 0.45) continue;
      if (Math.abs(o.s - s) < 30 + o.halfL + a.halfL) return true;
    }
    return false;
  }

  private respawnForward(a: TDAgent, s: number, fromBehind: boolean): boolean {
    const spec = TD_VEHICLE_SPECS[a.kind];
    const pers = TD_PERSONALITIES[a.kind];
    const inWork = s > TD_METRO_WORK_START - 140 && s < TD_METRO_WORK_END + 14;
    const onBridge = s > TD_MULA_START - 40 && s < TD_MULA_END + 30;
    const isNimble = a.kind === 'auto' || a.kind === 'nano' || a.kind === 'swift' || a.kind === 'creta' || a.kind === 'i20';
    const channels = spec.isTwoWheeler
      ? [CH_SPLIT_01, CH_SPLIT_12, CH_SHOULDER, CH_L0, CH_L1, CH_L2].filter(
          (c) => !(c === CH_SHOULDER && onBridge) && !((c === CH_SPLIT_12 || c === CH_L2) && inWork)
        )
      : isNimble
        ? [CH_L0, CH_L1, CH_L2, CH_SPLIT_01, CH_SPLIT_12, ...(a.kind === 'auto' && !onBridge ? [CH_SHOULDER] : [])].filter(
            (c) => !((c === CH_L2 || c === CH_SPLIT_12) && inWork)
          )
        : [CH_L0, CH_L1, CH_L2].filter((c) => !(c === CH_L2 && inWork));
    // Shuffle so recycled traffic doesn't always pile into the same lane.
    for (let i = channels.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [channels[i], channels[j]] = [channels[j], channels[i]];
    }
    const minGap = spec.isTwoWheeler ? 11 : Math.max(16, this.trafficGap * (fromBehind ? 0.5 : 0.78));
    for (const ch of channels) {
      const rawBias = ((Math.random() - 0.5) * 1.4) * pers.laneStraddle;
      const minLat = (onBridge ? -12.4 : TD_MAIN_LEFT_EDGE) + a.halfW + 0.35;
      const maxLat = (inWork ? TD_FORWARD_LANES[2] - 2.15 : -TD_MEDIAN_HALF - 0.35) - a.halfW;
      const lat = clamp(CHANNEL_X[ch] + rawBias, minLat, maxLat);
      let clear = true;
      for (let i = 0; i < this.agents.length && clear; i++) {
        const o = this.agents[i];
        if (o === a || o.direction !== 1) continue;
        if (Math.abs(o.lateral - lat) < o.halfW + a.halfW + 0.35 && Math.abs(o.s - s) < minGap + o.halfL + a.halfL) {
          clear = false;
        }
      }
      if (!clear) continue;
      a.s = s;
      a.wreck = undefined;
      a.lane = ch;
      a.targetLane = ch;
      a.pendingLane = ch;
      a.lateral = lat;
      a.heading = 0;
      a.steeringAngle = 0;
      a.signalTimer = 0;
      a.blinker = 0;
      a.braking = false;
      a.hornTime = a.hornCooldown = a.blockedTime = a.yieldTime = 0;
      a.cooldown = 0.5 + Math.random() * 1.3;
      a.lean = 0;
      a.headYaw = 0;
      a.nearMissAwarded = false;
      a.passWhooshed = false;
      a.speed = fromBehind ? a.baseSpeed : Math.min(a.baseSpeed, this.congestionCapMs(s, ch, spec.isTwoWheeler));
      return true;
    }
    return false;
  }

  /** True from a deadlock's merge zone up to the far end of the jam. */
  private inDeadlockApproach(s: number): boolean {
    return this.deadlocks.some(([d, zs]) => s > zs && s < d + 34);
  }

  /** Lateral line that takes `a` past the nearest parked vehicle in its path, else `want`. */
  private clearOfParked(a: TDAgent, want: number, dir: 1 | -1): number {
    let lat = want;
    let nearest = Infinity;
    for (const o of this.parkedAgents) {
      const ahead = (o.s - a.s) * dir;
      // Short look-ahead: in a staggered pair, clear the near vehicle before lining up for the far one.
      if (ahead < -(o.halfL + a.halfL + 3) || ahead > 22 || ahead >= nearest) continue;
      const need = o.halfW + a.halfW + 0.75;
      if (Math.abs(want - o.lateral) >= need) continue;
      nearest = ahead;
      lat = o.lateral < TD_SERVICE_CENTER ? o.lateral + need : o.lateral - need;
    }
    return clamp(lat, TD_SERVICE_OUTER + a.halfW + 0.3, TD_DIVIDER_X - a.halfW - 0.3);
  }

  private respawnService(a: TDAgent, s: number): boolean {
    if (!tdHasServiceRoad(s) || (s > TD_MULA_START - 36 && s < TD_MULA_END + 24)) return false;
    if (this.inDeadlockApproach(s)) return false;
    const minLat = TD_SERVICE_OUTER + a.halfW + 0.5;
    const maxLat = TD_DIVIDER_X - 0.45 - a.halfW;
    const tracks = Math.random() < 0.5 ? [-17.7, -20.6] : [-20.6, -17.7];
    const minGap = TD_VEHICLE_SPECS[a.kind].isTwoWheeler ? 12 : 20;
    for (const track of tracks) {
      const lat = clamp(track + (Math.random() - 0.5) * 0.7, minLat, maxLat);
      let clear = true;
      for (let i = 0; i < this.agents.length && clear; i++) {
        const o = this.agents[i];
        if (o === a || o.lane !== CH_SERVICE) continue;
        if (Math.abs(o.lateral - lat) < o.halfW + a.halfW + 0.45 && Math.abs(o.s - s) < minGap + o.halfL + a.halfL) {
          clear = false;
        }
      }
      if (!clear) continue;
      a.s = s;
      a.wreck = undefined;
      a.lane = CH_SERVICE;
      a.targetLane = CH_SERVICE;
      a.pendingLane = CH_SERVICE;
      a.lateral = lat;
      a.heading = 0;
      a.steeringAngle = 0;
      a.signalTimer = 0;
      a.blinker = 0;
      a.braking = false;
      a.hornTime = a.hornCooldown = a.blockedTime = a.yieldTime = 0;
      a.cooldown = 0.8 + Math.random() * 1.5;
      a.lean = 0;
      a.headYaw = 0;
      a.nearMissAwarded = false;
      a.passWhooshed = false;
      a.speed = Math.min(a.baseSpeed, this.congestionCapMs(s, CH_SERVICE, TD_VEHICLE_SPECS[a.kind].isTwoWheeler));
      return true;
    }
    return false;
  }

  protected emitSparks(s: number, lateral: number, side: number, count: number): void {
    this.sparkEventSeq++;
    this.lastSparkEvent = { s, lateral, side, count };
    for (let i = 0; i < count; i++) {
      const shard = this.overheadContacts && count >= 8 && i % 2 === 0
        ? (['glass','trim','paint'] as const)[(i/2)%3] : undefined;
      this.sparks.push({
        shard,
        s: s + (Math.random() - 0.5) * 0.4,
        lat: lateral + (Math.random() - 0.5) * 0.2,
        vs: -4 - Math.random() * 8,
        vlat: side * (1.8 + Math.random() * 3.6) + (Math.random() - 0.5) * 2.2,
        life: 0,
        maxLife: shard ? .85 + i*.025 : .22 + Math.random() * .18,
      });
    }
    if (this.sparks.length > 48) this.sparks.splice(0, this.sparks.length - 48);
  }

  private spawnAgent(
    kind: TDVehicleKind,
    s: number,
    lane: number,
    lateral: number,
    direction: 1 | -1,
    wrongSide = false
  ): TDAgent {
    const spec = TD_VEHICLE_SPECS[kind];
    const color = spec.colors[Math.floor(Math.random() * spec.colors.length)];
    const baseKmh = spec.minSpeedKmh + Math.random() * (spec.maxSpeedKmh - spec.minSpeedKmh);
    const baseSpeed = baseKmh / 3.6;
    const cap = direction === 1 ? this.congestionCapMs(s, lane, spec.isTwoWheeler) : baseSpeed;
    return {
      id: this.nextId++,
      kind,
      color,
      helmetColor: HELMET_COLORS[Math.floor(Math.random() * HELMET_COLORS.length)],
      jacketColor: JACKET_COLORS[Math.floor(Math.random() * JACKET_COLORS.length)],
      s,
      lateral,
      speed: wrongSide ? (26 + Math.random() * 10) / 3.6 : Math.min(baseSpeed, cap),
      baseSpeed: wrongSide ? 32 / 3.6 : baseSpeed,
      heading: 0,
      steeringAngle: 0,
      lane,
      targetLane: lane,
      pendingLane: lane,
      signalTimer: 0,
      cooldown: 0.4 + Math.random() * 2.2,
      direction,
      wrongSide,
      halfW: spec.width * 0.47,
      halfL: spec.length * 0.48,
      braking: false,
      blinker: 0,
      nearMissAwarded: direction === -1 && !wrongSide,
      passWhooshed: false,
      wheelPhase: Math.random() * 6.28,
      lean: 0,
      headYaw: 0,
    };
  }

  // Place the entire scene before the start. The host simulates clearance,
  // so a trailing pack can encounter a reopened lane, never a new obstacle.
  private placeIncidents() {
    const sites = [320, 1110, 2120, 2930, 3750];
    const first = Math.floor(Math.random() * 3);
    for (const [index, base] of sites.entries()) {
      if (base > this.roadLength - 270) break;
      const type = 1 + (first + index) % 3;
      const lane = Math.random() < .5 ? 0 : 2;
      const at = base + Math.random() * 70;
      const lat = TD_FORWARD_LANES[lane];
      const clearsAt = at / 15 + 18 + Math.random() * 24;
      const scene: TDVehicleKind[] = type === 1 ? ['creta'] : type === 2 ? ['swift','nano'] : ['tata_truck','cement_mixer'];
      // Relocate traffic initially occupying the incident to the other side.
      for (const a of this.agents) {
        if (a.direction !== 1 || a.parked || Math.abs(a.lateral-lat)>2.7 || a.s<at-12 || a.s>at+23) continue;
        a.lane = a.pendingLane = a.targetLane = 1;
        a.lateral = TD_FORWARD_LANES[1];
      }
      scene.forEach((kind,i) => {
        const a = this.spawnAgent(kind, at + 10*i, lane, lat, 1);
        Object.assign(a, { incident:type, parked:true, clearsAt, speed:0, baseSpeed:0, braking:true,
          heading:type === 2 ? (i ? -.34 : .29) : 0 });
        this.agents.push(a);
      });
      this.nextClear = Math.min(this.nextClear, clearsAt);
    }
  }

  private spawnTraffic(difficulty: TDDifficulty): void {
    this.agents = [];
    this.parkedAgents = [];
    if (difficulty === 'none') {
      this.deadlocks = [];
      this.trafficGap = 999;
      return;
    }
    const density = this.freeCollisions ? 1 : { light: 1.08, moderate: 1.18, heavy: 1.12 }[difficulty];
    const scale = this.roadLength / TD_ROAD_LENGTH * density;
    const cfg = { ...TD_DIFFICULTIES[difficulty] };
    cfg.forwardCars = Math.round(cfg.forwardCars * scale);
    cfg.twoWheelers = Math.round(cfg.twoWheelers * scale);
    // The service road is the rat run: per track it carries more than a highway lane.
    cfg.serviceVehicles = Math.round(cfg.serviceVehicles * scale * this.serviceSpawn);
    cfg.oncomingVehicles = Math.round(cfg.oncomingVehicles * scale);

    // Authentic Indian NH-48 mix: slow trucks, buses & autos also occupy middle & fast lanes!
    const lanePools: Record<number, TDVehicleKind[]> = {
      0: ['tata_truck', 'pmpml_bus', 'auto', 'cement_mixer', 'nano', 'auto', 'swift', 'tata_truck', 'shivneri_bus'],
      1: ['swift', 'creta', 'auto', 'tata_truck', 'nano', 'pmpml_bus', 'shivneri_bus', 'swift', 'creta', 'i20'],
      2: ['fortuner', 'creta', 'swift', 'i20', 'tata_truck', 'auto', 'shivneri_bus', 'fortuner', 'creta', 'swift'],
    };

    // 1. Main highway 4-wheelers, buses, trucks & autos distributed evenly along the entire route.
    const startS = 65;
    const endS = this.roadLength - 70;
    const usableLen = Math.max(200, endS - startS);
    const carStep = usableLen / Math.max(1, cfg.forwardCars);
    this.trafficGap = Math.max(18, carStep * 3 * 0.72);
    for (let i = 0; i < cfg.forwardCars; i++) {
      const s = clamp(startS + (i + 0.5) * carStep + (Math.random() - 0.5) * carStep * 0.52, startS, endS);
      const inWork = s >= TD_METRO_WORK_START - 60 && s <= TD_METRO_WORK_END + 14;
      let lane = i % 3;
      if (lane === CH_L2 && inWork) lane = i % 2 === 0 ? CH_L0 : CH_L1;
      const pool = lanePools[lane];
      const kind = pool[(i + Math.floor(Math.random() * pool.length)) % pool.length];
      const spec = TD_VEHICLE_SPECS[kind];
      const pers = TD_PERSONALITIES[kind];
      const onBridge = s > TD_MULA_START - 35 && s < TD_MULA_END + 25;
      let ch = lane;
      if (!spec.isHeavy && !inWork && Math.random() < (kind === 'auto' || kind === 'nano' ? 0.45 : 0.25)) {
        ch = lane === CH_L0 ? CH_SPLIT_01 : lane === CH_L2 ? CH_SPLIT_12 : (Math.random() < 0.5 ? CH_SPLIT_01 : CH_SPLIT_12);
      }
      const hw = spec.width * 0.5;
      const minLat = (onBridge ? -12.4 : TD_MAIN_LEFT_EDGE) + hw + 0.35;
      const maxLat = (inWork ? TD_FORWARD_LANES[2] - 2.15 : -TD_MEDIAN_HALF - 0.35) - hw;
      const jitter = (Math.random() - 0.5) * 1.45 * pers.laneStraddle;
      const spawnLat = clamp(CHANNEL_X[ch] + jitter, minLat, maxLat);
      this.agents.push(this.spawnAgent(kind, s, ch, spawnLat, 1));
    }

    // 2. Pune Two-Wheeler Swarm (Pulsar, Splendor, Activa — evenly spaced along the route)
    const bikeKinds: TDVehicleKind[] = ['pulsar', 'splendor', 'activa'];
    const bikeChannels = [CH_SPLIT_01, CH_SPLIT_12, CH_SHOULDER, CH_SPLIT_01, CH_SPLIT_12, CH_SHOULDER, CH_L0, CH_L1];
    const bikeStep = Math.max(12, (this.roadLength - 130) / Math.max(1, cfg.twoWheelers));
    for (let i = 0; i < cfg.twoWheelers; i++) {
      const bikeS = clamp(55 + (i + 0.5) * bikeStep + (Math.random() - 0.5) * bikeStep * 0.5, 52, this.roadLength - 65);
      const kind = bikeKinds[i % bikeKinds.length];
      let ch = bikeChannels[i % bikeChannels.length];
      if (ch === CH_SHOULDER && bikeS > TD_MULA_START - 40 && bikeS < TD_MULA_END + 30) ch = CH_SPLIT_01;
      if (ch === CH_SPLIT_12 && bikeS > TD_METRO_WORK_START - 60 && bikeS < TD_METRO_WORK_END + 20) ch = CH_SPLIT_01;
      const jitter = (Math.random() - 0.5) * 0.85;
      this.agents.push(this.spawnAgent(kind, bikeS, ch, clamp(CHANNEL_X[ch] + jitter, TD_MAIN_LEFT_EDGE + 0.8, -TD_MEDIAN_HALF - 0.8), 1));
    }

    // 3. Left Service-Road Traffic distributed across the entire service road based on traffic density!
    const svcPools: Record<Exclude<TDDifficulty, 'none'>, TDVehicleKind[]> = {
      light: ['auto', 'activa', 'splendor', 'nano', 'swift', 'pulsar', 'auto', 'tata_truck'],
      moderate: ['auto', 'activa', 'splendor', 'pulsar', 'nano', 'swift', 'pmpml_bus', 'tata_truck', 'auto'],
      heavy: ['auto', 'pmpml_bus', 'tata_truck', 'cement_mixer', 'activa', 'splendor', 'nano', 'swift', 'auto', 'pulsar'],
    };
    const svcPool = svcPools[difficulty];
    // Collect valid service-road stretches (before and after River Bridge)
    const svcRanges: Array<[number, number]> = [
      [55, Math.min(this.roadLength - 70, TD_MULA_START - 34)],
      [TD_MULA_END + 26, this.roadLength - 70],
    ].filter(([a, b]) => b > a + 20) as Array<[number, number]>;
    const totalSvcLen = svcRanges.reduce((sum, [a, b]) => sum + (b - a), 0);
    // Parked and broken-down vehicles on the service road. They sit against one
    // kerb, some in staggered pairs, so the service road is no free bypass.
    const blockPool: TDVehicleKind[] = ['tata_truck', 'auto', 'pmpml_bus', 'cement_mixer', 'nano', 'swift', 'tata_truck', 'auto'];
    const perKm = { light: 2.8, moderate: 3.8, heavy: 4.8 }[difficulty];
    const siteCount = Math.max(2, Math.round(perKm * totalSvcLen / 1000));
    const sites: number[] = [];
    const park = (s: number, inner: boolean) => {
      const kind = blockPool[Math.floor(Math.random() * blockPool.length)];
      const hw = TD_VEHICLE_SPECS[kind].width * 0.5;
      const lat = inner ? TD_DIVIDER_X - hw - 0.45 : TD_SERVICE_OUTER + hw + 0.45;
      const a = this.spawnAgent(kind, s, CH_SERVICE, lat, 1);
      a.parked = true;
      a.speed = a.baseSpeed = 0;
      a.braking = true;
      this.agents.push(a);
      this.parkedAgents.push(a);
    };
    for (let tries = 0; sites.length < siteCount && tries < siteCount * 40; tries++) {
      const [rStart, rEnd] = svcRanges[Math.floor(Math.random() * svcRanges.length)];
      const s = rStart + Math.random() * (rEnd - rStart);
      // Clear of the grid, the slip ramps and the forced merge before the bridge.
      if (s < 150 || s > this.roadLength - 130 || (s > TD_MULA_START - 160 && s < TD_MULA_END + 60)) continue;
      if (tdIsInServiceMerge(s - 30) || tdIsInServiceMerge(s) || tdIsInServiceMerge(s + 62)) continue;
      if (sites.some((o) => Math.abs(o - s) < 80)) continue;
      sites.push(s);
      const inner = Math.random() < 0.5;
      park(s, inner);
      if (Math.random() < 0.45) park(s + 26 + Math.random() * 10, !inner);
    }

    // Deadlocks: a knot of stalled and wedged vehicles across the full service
    // road, just past a slip ramp. Whoever is on the service road must merge out
    // in the ramp or reverse back to it.
    this.deadlocks = [];
    if (!this.freeCollisions) {
      const chance = { light: .55, moderate: .75, heavy: .9 }[difficulty];
      const zones = TD_SERVICE_MERGES.filter((z) => z.end < this.roadLength - 400 &&
        !(z.end > TD_MULA_START - 200 && z.start < TD_MULA_END + 40) && z.start > 150);
      const picked = zones.filter(() => Math.random() < chance);
      if (!picked.length && zones.length) picked.push(zones[Math.floor(Math.random() * zones.length)]);
      const knot: Array<[TDVehicleKind, number, number, number]> = [
        // kind, ds, lateral, heading
        ['tata_truck', 0, -17.4, 0.32],
        ['auto', 2.5, -21.6, -0.5],
        ['swift', 7, -19.6, 0.9],
        ['pmpml_bus', 12, -21.0, -0.12],
        ['nano', 15, -17.0, -0.4],
        ['cement_mixer', 22, -18.4, 0.2],
      ];
      for (const z of picked) {
        const d = z.end + 14 + Math.random() * 30;
        if (!tdHasServiceRoad(d + 30)) continue;
        this.deadlocks.push([d, z.start]);
        // The slip road itself stays open for a highway exit. Queue along
        // its outer kerb instead of leaving an empty run up to the jam.
        for (let tail = d - 18; tail > z.start + 8; tail -= 19 + Math.random() * 11) {
          park(tail, false);
        }
        for (const [kind, ds, lat, heading] of knot) {
          const a = this.spawnAgent(kind, d + ds + TD_VEHICLE_SPECS[kind].length * 0.47, CH_SERVICE, lat + (Math.random() - .5) * .3, 1);
          a.parked = true;
          a.speed = a.baseSpeed = 0;
          a.braking = true;
          a.heading = heading + (Math.random() - .5) * .15;
          this.agents.push(a);
          this.parkedAgents.push(a);
        }
      }
    }
    const svcCount = Math.max(4, cfg.serviceVehicles);
    let spawnedSvc = 0;
    for (let r = 0; r < svcRanges.length; r++) {
      const [rStart, rEnd] = svcRanges[r];
      const rLen = rEnd - rStart;
      const count = r === svcRanges.length - 1
        ? Math.max(1, svcCount - spawnedSvc)
        : Math.max(1, Math.round((svcCount * rLen) / Math.max(1, totalSvcLen)));
      const step = rLen / count;
      for (let k = 0; k < count; k++) {
        const s = clamp(rStart + (k + 0.5) * step + (Math.random() - 0.5) * step * 0.48, rStart, rEnd);
        if (!tdHasServiceRoad(s) || this.inDeadlockApproach(s)) continue;
        const kind = svcPool[(spawnedSvc + Math.floor(Math.random() * svcPool.length)) % svcPool.length];
        const hw = TD_VEHICLE_SPECS[kind].width * 0.5;
        const minLat = TD_SERVICE_OUTER + hw + 0.5;
        const maxLat = TD_DIVIDER_X - 0.45 - hw;
        const track = (spawnedSvc % 2 === 0 ? -17.7 : -20.6) + (Math.random() - 0.5) * 0.7;
        let lat = clamp(track, minLat, maxLat);
        // Start beside a parked vehicle, never inside it.
        for (const o of this.parkedAgents) {
          const need = o.halfW + hw + 0.7;
          if (Math.abs(o.s - s) < 16 && Math.abs(o.lateral - lat) < need) lat = o.lateral < TD_SERVICE_CENTER ? o.lateral + need : o.lateral - need;
        }
        const svc = this.spawnAgent(kind, s, CH_SERVICE, lat, 1);
        svc.svcHome = true;
        this.agents.push(svc);
        spawnedSvc++;
      }
    }

    // Iconic Pune wrong-side Activa & Splendor riders distributed along the outer edge of the Left Service Road!
    const wsBase = difficulty === 'heavy' ? 8 : difficulty === 'moderate' ? 5 : 3;
    const wsCount = Math.max(2, Math.round(wsBase * (this.roadLength / TD_ROAD_LENGTH)));
    let spawnedWs = 0;
    for (let r = 0; r < svcRanges.length; r++) {
      const [rStart, rEnd] = svcRanges[r];
      const rLen = rEnd - rStart;
      const count = r === svcRanges.length - 1
        ? Math.max(1, wsCount - spawnedWs)
        : Math.max(1, Math.round((wsCount * rLen) / Math.max(1, totalSvcLen)));
      const step = rLen / count;
      for (let k = 0; k < count; k++) {
        const s = clamp(rStart + (k + 0.5) * step + (Math.random() - 0.5) * step * 0.35, rStart + 15, rEnd - 15);
        if (!tdHasServiceRoad(s)) continue;
        this.agents.push(this.spawnAgent(spawnedWs % 3 === 0 ? 'splendor' : 'activa', s, CH_SERVICE, TD_SERVICE_OUTER + 1.1, -1, true));
        spawnedWs++;
      }
    }

    // 4. Oncoming carriageway traffic evenly distributed across the route
    const oppPool: TDVehicleKind[] = ['tata_truck', 'pmpml_bus', 'shivneri_bus', 'cement_mixer', 'swift', 'creta', 'fortuner', 'auto', 'pulsar', 'activa'];
    const oppStep = Math.max(28, (this.roadLength - 130) / Math.max(1, cfg.oncomingVehicles));
    for (let i = 0; i < cfg.oncomingVehicles; i++) {
      const lane = i % 3;
      const s = clamp(70 + (i + 0.5) * oppStep + (Math.random() - 0.5) * oppStep * 0.45, 70, this.roadLength - 55);
      const kind = oppPool[Math.floor(Math.random() * oppPool.length)];
      const hw = TD_VEHICLE_SPECS[kind].width * 0.5;
      const oppJitter = (Math.random() - 0.5) * 1.4;
      const oppLat = clamp(TD_ONCOMING_LANES[lane] + oppJitter, TD_MEDIAN_HALF + hw + 0.4, 14.3 - hw);
      this.agents.push(this.spawnAgent(kind, s, lane, oppLat, -1));
    }
  }

  private congestionCapMs(s: number, channel: number, isBike: boolean): number {
    if (channel === CH_SERVICE) return (isBike ? 44 : 30) / 3.6;
    const cfg = TD_DIFFICULTIES[this.difficulty];
    const mula = Math.exp(-Math.pow((s - 495) / 115, 2));
    const metro = Math.exp(-Math.pow((s - 1345) / 110, 2));
    const radha = smoothstep(s, 2180, 2580) * (1 - smoothstep(s, 3080, 3230));
    const jam = Math.max(mula * 0.92, metro * 0.98, radha);
    if (jam < 0.08) return 999;

    // Two-wheelers filter between stuck cars much faster than cars!
    if (isBike && (channel === CH_SPLIT_01 || channel === CH_SPLIT_12 || channel === CH_SHOULDER)) {
      return (90 + (Math.max(46, cfg.jamMinKmh + 34) - 90) * jam) / 3.6;
    }
    const laneBonus = channel === CH_L0 ? 0 : channel === CH_L1 ? 6 : 12;
    const minKmh = cfg.jamMinKmh + laneBonus;
    return (104 + (minKmh - 104) * jam) / 3.6;
  }

  /** True when the left bound at s is the bridge-approach taper (a soft guide, not a wall). */
  private inBridgeFunnel(s: number): boolean {
    return !this.circuit && s >= BRIDGE_FUNNEL_START && s < BRIDGE_FUNNEL_END;
  }

  protected playerLateralBounds(s: number, curLat: number, halfW: number): [number, number] {
    if (this.circuit) {
      const [left, right] = walls(s);
      return [left + halfW + .35, right - halfW - .35];
    }
    const maxRight = -TD_MEDIAN_HALF - 0.15 - halfW;
    const highwayMin = TD_DIVIDER_X + 0.35 + halfW + (this.specialRoad ? insetAt(this.course,s) : 0);
    if (this.serviceRoadClosed) {
      return [highwayMin, maxRight];
    }
    // Mula bridge approach: the service road ends at the bridge, so the divider is open
    // and the left edge tapers smoothly onto the highway over ~80 m. It never jumps.
    if (s >= BRIDGE_MERGE_OPEN && s < BRIDGE_FUNNEL_END) {
      const funnel = smoothstep(s, BRIDGE_FUNNEL_START, BRIDGE_FUNNEL_FULL);
      return [TD_SERVICE_OUTER + halfW + (highwayMin - TD_SERVICE_OUTER - halfW) * funnel, maxRight];
    }
    const hasSvc = tdHasServiceRoad(s);
    if (tdIsInServiceMerge(s) && hasSvc) {
      return [TD_SERVICE_OUTER + halfW, maxRight];
    }
    if (curLat >= TD_DIVIDER_X || !hasSvc) {
      return [highwayMin, maxRight];
    }
    return [TD_SERVICE_OUTER + halfW, TD_DIVIDER_X - 0.35 - halfW];
  }

  protected forwardBrake(decel: number, speed: number): number {
    return decel * (speed > 2 ? 1 : 0.75);
  }

  step(dt: number, input: TDInput, active: boolean, sharedTraffic = false): TDStepResult {
    const p = this.player;
    const pSpec = this.spec;
    this.localDriverActive = active;
    if (!sharedTraffic && (active || this.sharedHost)) {
      this.trafficTime += dt;
      if (this.trafficTime >= this.nextClear) {
        this.nextClear = Infinity;
        this.agents = this.agents.filter(a => {
          if (!a.clearsAt) return true;
          if (a.clearsAt <= this.trafficTime) return false;
          this.nextClear = Math.min(this.nextClear, a.clearsAt);
          return true;
        });
      }
    }
    let impact: 'none' | 'scrape' | 'crash' = 'none';
    let damagePct = 0;
    let nearMiss = false;
    let isDrafting = false;
    let passEvent: { heavy: boolean; pan: number; relSpeed: number } | null = null;
    let tireScrub = 0;
    let knocks = 0;

    p.cameraShake = Math.max(0, p.cameraShake - dt * 2.1);
    if (p.scrapeCooldown > 0) p.scrapeCooldown -= dt;
    if (p.boostTimer > 0) p.boostTimer = Math.max(0, p.boostTimer - dt);

    const prevS = p.s;
    const prevLat = p.lateral;
    const prevYaw = p.heading + p.spin;

    // 1. Dynamic Adult-Grade Car & Motorcycle Physics (2 sub-steps for stability)
    if (active) {
      const isBike = pSpec.drivetrain === 'bike';
      const isBoost = p.boostTimer > 0;

      const { circuit } = this;
      const onService = !circuit && p.lateral < TD_DIVIDER_X && tdHasServiceRoad(p.s);
      const onBridge = !circuit && p.s >= TD_MULA_START && p.s <= TD_MULA_END;
      const onShoulder = circuit ? offTrack(p.lateral, p.halfW) > 0 : !onService && (p.lateral < -12.5 + (this.specialRoad ? insetAt(this.course,p.s) : 0) || p.lateral > -2.78);
      // Briefly crossing the paint is fine. Dipping a tyre back in every
      // few frames should not reset a sustained shoulder run.
      this.edgeTime = onShoulder ? Math.min(.8, this.edgeTime + dt) : Math.max(0, this.edgeTime - 2 * dt);
      this.speedZone = onService ? 'SERVICE' : onShoulder && this.edgeTime > .48 ? circuit ? 'OFF TRACK' : 'SHOULDER' : null;
      const recovery = onService || onShoulder || p.reverse ? 0 : this.recovery;
      const maxSpeed = (pSpec.maxSpeedKmh + Math.max(isBoost ? 18 : 0, recovery * 20)) / 3.6;
      // Crossing a shoulder to dodge a car is fine. Sustained edge running
      // loses drive progressively, without snapping speed or locking steering.
      const edgeLimit = onService ? 48 / 3.6 : this.speedZone ? (circuit ? 80 : 66) / 3.6 : Infinity;
      const surfaceGrip = this.wings(p.vLong) * (onService ? 0.86 : onShoulder ? (circuit ? 0.62 : 0.80) : onBridge ? 0.94 : 1.0)
        * (wet(this.sky) ? .72 : 1) * (1 - this.damage * .18) * TD_HANDLING[this.handling].grip;

      const steerInput =
        typeof input.steerAxis === 'number' && Math.abs(input.steerAxis) > 0.01
          ? clamp(input.steerAxis, -1, 1)
          : Number(input.right) - Number(input.left);
      const handbrake = !!input.handbrake && p.speed > 3;
      p.braking = (input.brake || handbrake) && p.speed > 1;
      p.dipperOn = input.dipper;

      // Reverse gear: hold brake at a standstill to engage, press throttle at a standstill to leave.
      if (!p.reverse) {
        if (input.brake && !input.throttle && Math.abs(p.vLong) < 0.4) {
          p.reverseHold += dt;
          if (p.reverseHold >= 0.35) {
            p.reverse = true;
            p.vLong = Math.min(0, p.vLong);
          }
        } else p.reverseHold = 0;
      } else if (input.throttle && !input.brake && p.vLong > -0.4) {
        p.reverse = false;
        p.reverseHold = 0;
        p.vLong = Math.max(0, p.vLong);
      }
      if (p.reverse) p.braking = input.throttle && p.vLong < -0.5;

      // Progressive, smooth steering ramp: crisp small lane corrections, fast release return
      const steerRampRate = steerInput !== 0 ? (isBike ? 6.2 : 5.4) : (isBike ? 14.0 : 15.5);
      p.steerCmd = damp(p.steerCmd, steerInput, steerRampRate, dt);
      if (steerInput === 0 && Math.abs(p.steerCmd) < 0.01) p.steerCmd = 0;

      if (p.shiftTimer > 0) p.shiftTimer = Math.max(0, p.shiftTimer - dt);

      const subSteps = 2;
      const subDt = dt / subSteps;
      let peakSlip = 0;
      let lastLongAccel = 0;
      let lastLatG = 0;

      let wallTouch = false;
      for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
        const kmh = Math.max(0, p.vLong) * 3.6;
        const gears = pSpec.gearTopKmh;
        let targetGear = gears.findIndex((top) => kmh < top) + 1;
        if (targetGear <= 0) targetGear = gears.length;
        // Hysteresis so we don't chatter between gears
        if (targetGear > p.gear) {
          p.gear = targetGear;
          p.shiftTimer = isBike ? 0.08 : 0.11;
        } else if (targetGear < p.gear) {
          const downThresh = gears[targetGear - 1] - 7;
          if (kmh < downThresh) p.gear = targetGear;
        }

        const prevTop = p.gear > 1 ? gears[p.gear - 2] : 0;
        const curTop = gears[p.gear - 1];
        const gearFrac = clamp((kmh - prevTop) / Math.max(12, curTop - prevTop), 0, 1);
        p.rpmNorm = damp(p.rpmNorm, clamp(0.2 + gearFrac * 0.76 + (input.throttle ? 0.04 : -0.04), 0.16, 0.99), 14, subDt);

        // Realistic gear-dependent torque curve: strong pull in 1st-3rd, tapering in top gears
        const gearMult = [1.0, 0.84, 0.72, 0.62, 0.54, 0.48][p.gear - 1] ?? 0.48;
        const torqueBand = 0.72 + 0.32 * Math.sin(clamp(gearFrac, 0, 1) * Math.PI * 0.88 + 0.2);
        const shiftCut = p.shiftTimer > 0 ? 0.25 : 1.0;
        const boostMult = (isBoost ? 1.38 : 1.0) * (1 + .34 * recovery);
        const speedRatio = clamp(p.vLong / maxSpeed, 0, 1.08);
        const topEndTaper = clamp(1 - Math.pow(speedRatio, 3.2), 0, 1);

        const aeroDrag = pSpec.aeroDrag * p.vLong * Math.abs(p.vLong);
        const rollingDrag = (onService ? 0.48 : onShoulder ? (circuit ? 2.4 : 0.55) : 0.26) + (input.throttle ? 0 : 0.55);

        let aLong = 0;
        if (p.reverse) {
          // Reverse: brake pedal drives backwards, throttle pedal brakes. Capped at parking pace.
          const revMax = (isBike ? 7 : 24) / 3.6;
          const revAccel = isBike ? 1.4 : 3.4;
          const drag = Math.sign(p.vLong) * (onService ? 0.48 : onShoulder ? 0.55 : 0.26) + aeroDrag;
          if (input.brake && !input.throttle) {
            aLong = -revAccel * surfaceGrip * clamp(1 + p.vLong / revMax, 0, 1) - drag;
          } else if (input.throttle) {
            aLong = p.vLong < 0 ? pSpec.brakeDecel * surfaceGrip : 0;
          } else {
            aLong = -drag;
          }
        } else if (input.brake) {
          // ABS-modulated realistic braking (~0.9-1.25G * surfaceGrip)
          const brakeForce = this.forwardBrake(pSpec.brakeDecel * surfaceGrip, p.vLong);
          aLong = -(brakeForce + aeroDrag + rollingDrag);
        } else if (handbrake && !isBike) {
          aLong = -(pSpec.brakeDecel * 0.52 * surfaceGrip + aeroDrag + rollingDrag);
        } else if (input.throttle) {
          const driveAccel = pSpec.engineAccel * (1 - this.damage * .3) * gearMult * torqueBand * shiftCut * boostMult * topEndTaper;
          // Traction limit on launch / slippery surface
          const tractionCap = pSpec.tireGrip * 9.81 * surfaceGrip * (pSpec.drivetrain === 'awd' ? 1.0 : 0.82);
          aLong = Math.min(driveAccel, tractionCap) - aeroDrag - rollingDrag * 0.4;
        } else {
          aLong = -(aeroDrag + rollingDrag);
        }

        if (!p.reverse && !input.brake && p.vLong >= edgeLimit) {
          aLong = Math.min(aLong, -Math.min(8, (p.vLong - edgeLimit) * 2));
        }

        if (this.specialRoad && !onService && !p.reverse && p.vLong > 1)
          aLong -= 9.81 * (deckHeight(this.course,p.s+1)-deckHeight(this.course,p.s-1))/2;

        // Integrate the change in road tangent in the player’s local frame.
        const { x } = courses[this.course];
        const gain = circuit ? insideGain(p.s, p.lateral) : 1;
        const kappa = gain * hairpinCurvature(this.course,p.s) + (x(p.s + 4) - 2 * x(p.s) + x(p.s - 4)) / 16;
        const follow = TD_HANDLING[this.handling].follow;
        const settle = this.steeringReturn();
        const aCentrifugal = -p.vLong * p.vLong * kappa * 0.52 * follow;
        const slopeX = (x(p.s + 1) - x(p.s - 1)) * 0.5;
        const roadTurn = p.reverse ? 0 : (1 - follow) * (kappa / (1 + slopeX * slopeX)) * Math.max(0, p.vLong);

        if (p.reverse) {
          // Low-speed kinematic steering. Steering right swings the tail right, like a real car.
          p.vLong = clamp(p.vLong + aLong * subDt, -(isBike ? 7 : 24) / 3.6, 0);
          const maxSteer = isBike ? 0.4 : 0.55;
          p.steeringAngle = damp(p.steeringAngle, p.steerCmd * maxSteer, 10, subDt);
          p.yawRate = (p.vLong * Math.tan(p.steeringAngle)) / pSpec.wheelbase;
          p.vLat = damp(p.vLat, 0, 14, subDt);
          p.lean = damp(p.lean, 0, 8, subDt);
          p.leanRate = 0;
          p.headYaw = damp(p.headYaw, 0, 8, subDt);
          p.heading = clamp(p.heading + p.yawRate * subDt, -0.48, 0.48);
          p.absActive = false;
          lastLatG = 0;
        } else if (isBike) {
          // === SMOOTH MOTORCYCLE LEAN-ANGLE DYNAMICS (Bajaj Pulsar 220) ===
          // With less road-following the rider has to carry the whole bend, so the
          // bike gets the lean a real one has instead of the easy-mode cap.
          const gyroScale = 1 / (1 + Math.pow(p.vLong / 30, 1.4) * 0.65 * (0.35 + 0.65 * follow));
          const maxLean = (0.56 + 0.22 * (1 - follow)) * surfaceGrip * (input.brake ? 0.65 : 1.0);
          let targetLean = p.steerCmd * maxLean * gyroScale;

          // Strong, natural self-righting straightener when no steering key is held
          if (steerInput === 0) {
            targetLean = clamp(-p.heading * 1.15 * settle, -0.34, 0.34);
          }

          const rollStiff = input.brake ? 20 : 24;
          const rollDamp = 10.5;
          const leanAcc = (targetLean - p.lean) * rollStiff - p.leanRate * rollDamp;
          p.leanRate += leanAcc * subDt;
          p.lean = clamp(p.lean + p.leanRate * subDt, -0.62, 0.62);
          p.steeringAngle = clamp(p.lean * 0.42, -0.32, 0.32);

          const longRatio = clamp(Math.abs(aLong) / (pSpec.tireGrip * 9.81 * surfaceGrip), 0, 0.85);
          const availLatG = pSpec.tireGrip * 9.81 * surfaceGrip * Math.sqrt(Math.max(0.25, 1 - longRatio * longRatio));
          const rawLatAccel = clamp(9.81 * Math.tan(p.lean) * 1.05, -availLatG, availLatG);

          const uSafe = Math.max(p.vLong, 4.2);
          const desiredYaw = p.vLong > 0.8 ? rawLatAccel / uSafe : 0;
          p.yawRate = damp(p.yawRate, desiredYaw, 14, subDt);

          const leanSlip = Math.abs(p.lean) * longRatio * 0.85;
          p.vLat = damp(p.vLat, -p.lean * leanSlip * 0.9 + aCentrifugal * 0.05, 12, subDt);
          p.vLong = clamp(p.vLong + aLong * subDt, 0, maxSpeed);

          const bendYaw = p.vLong > 4 ? (aCentrifugal / uSafe) * 0.22 : 0;
          p.heading = clamp(p.heading + (p.yawRate + bendYaw - roadTurn) * subDt, -0.46, 0.46);
          if (steerInput === 0) {
            p.heading = damp(p.heading, 0, 5.2 * settle, subDt);
          }

          p.headYaw = damp(p.headYaw, clamp(p.lean * 0.55, -0.35, 0.35), 10, subDt);
          p.absActive = input.brake && p.vLong > 14 && (Math.abs(p.lean) > 0.28 || surfaceGrip < 0.9);
          lastLatG = rawLatAccel / 9.81;
          peakSlip = Math.max(peakSlip, clamp(leanSlip + (p.absActive ? 0.55 : 0) + (handbrake ? 0.75 : 0), 0, 1));
        } else {
          // === STABLE, RESPONSIVE CAR HANDLING (Pacejka + Auto-Centering Assist) ===
          // Speed-sensitive steering rack for calm, accurate highway lane changes
          const speedSteerScale = 1 / (1 + Math.pow(p.vLong / 24, 1.45) * 1.15);
          const maxSteer = 0.34 * speedSteerScale;
          let delta = p.steerCmd * maxSteer;

          // Smooth self-straightening whenever no steering key is held (prevents diagonal drift)
          if (steerInput === 0 && !handbrake) {
            delta = clamp(-p.heading * 0.55 * settle, -maxSteer * 0.85, maxSteer * 0.85);
          }
          p.steeringAngle = damp(p.steeringAngle, delta, 15, subDt);

          const lf = pSpec.wheelbase * 0.47;
          const lr = pSpec.wheelbase * 0.53;
          const u = Math.max(p.vLong, 0.1);
          const uSafe = Math.max(u, 4.5);

          const wtTransfer = clamp((-aLong / 9.81) * 0.11, -0.15, 0.18);
          const fzFront = 0.52 + wtTransfer;
          const fzRear = 0.48 - wtTransfer;

          const maxFriction = pSpec.tireGrip * 9.81 * surfaceGrip;
          const longLoad = clamp(Math.abs(aLong) / Math.max(maxFriction, 1), 0, 0.88);
          const frontLongUse = input.brake ? longLoad * 0.72 : pSpec.drivetrain === 'fwd' ? longLoad * 0.48 : pSpec.drivetrain === 'awd' ? longLoad * 0.34 : 0;
          const rearLongUse = handbrake ? 0.88 : input.brake ? longLoad * 0.45 : pSpec.drivetrain === 'rwd' ? longLoad * 0.54 : pSpec.drivetrain === 'awd' ? longLoad * 0.34 : 0;

          const muFront = pSpec.tireGrip * surfaceGrip * Math.sqrt(Math.max(0.28, 1 - frontLongUse * frontLongUse));
          const muRear = pSpec.tireGrip * surfaceGrip * Math.sqrt(Math.max(0.22, 1 - rearLongUse * rearLongUse)) * (handbrake ? 0.52 : 1.0);

          const alphaF = Math.atan2(p.vLat + lf * p.yawRate, uSafe) - p.steeringAngle;
          const alphaR = Math.atan2(p.vLat - lr * p.yawRate, uSafe);

          const fyFront = -muFront * 9.81 * fzFront * Math.tanh(pSpec.frontStiffness * alphaF);
          const fyRear = -muRear * 9.81 * fzRear * Math.tanh(pSpec.rearStiffness * alphaR);

          const aLatBody = fyFront + fyRear - p.vLong * p.yawRate + aCentrifugal * Math.cos(p.heading);
          const invIz = 1 / (0.28 * pSpec.wheelbase * pSpec.wheelbase);
          const yawAcc = (lf * fyFront - lr * fyRear) * invIz - p.yawRate * (handbrake ? 1.1 : 2.8);

          const scrubDrag = Math.abs(p.vLat) * 0.22;
          p.vLong = clamp(p.vLong + (aLong + p.vLat * p.yawRate - scrubDrag) * subDt, 0, maxSpeed);
          p.vLat += aLatBody * subDt;
          p.yawRate += yawAcc * subDt;

          if (p.vLong < 2.5) {
            p.vLat = damp(p.vLat, 0, 16, subDt);
            p.yawRate = damp(p.yawRate, 0, 16, subDt);
          } else {
            p.vLat = clamp(p.vLat, -10, 10);
            p.yawRate = clamp(p.yawRate, -1.9, 1.9);
            if (steerInput === 0 && !handbrake) {
              p.vLat = damp(p.vLat, 0, 4.8, subDt);
              p.yawRate = damp(p.yawRate, 0, 5.5, subDt);
            }
          }

          p.heading = clamp(p.heading + (p.yawRate - roadTurn) * subDt, -0.48, 0.48);
          if (steerInput === 0 && !handbrake) {
            p.heading = damp(p.heading, 0, 4.6 * settle, subDt);
          }

          p.absActive = input.brake && p.vLong > 14 && (Math.abs(alphaF) > 0.16 || surfaceGrip < 0.9);
          lastLatG = (fyFront + fyRear) / 9.81;
          const slipAngleMag = Math.max(Math.abs(alphaF), Math.abs(alphaR));
          peakSlip = Math.max(peakSlip, clamp((slipAngleMag - 0.12) * 3.4 + (handbrake ? 0.65 : 0) + (p.absActive ? 0.45 : 0), 0, 1));
        }

        lastLongAccel = aLong;
        // Project body velocity (vLong, vLat) into highway (s, lateral)
        const cosH = Math.cos(p.heading);
        const sinH = Math.sin(p.heading);
        const ds = (p.vLong * cosH - p.vLat * sinH) * gain * subDt;
        const dLat = (p.vLong * sinH + p.vLat * cosH) * subDt;

        p.s = Math.max(2, p.s + (p.reverse ? ds : Math.max(0, ds)));
        const desiredLat = p.lateral + dLat;
        const [minLat, maxLat] = this.playerLateralBounds(p.s, p.lateral, p.halfW);
        p.lateral = clamp(desiredLat, minLat, maxLat);
        if (p.lateral !== desiredLat) {
          const hitRight = desiredLat > maxLat;
          if (!hitRight && this.inBridgeFunnel(p.s) && minLat > TD_SERVICE_OUTER + p.halfW + 0.05) {
            // Bridge taper: guide the car onto the highway like a lane merge. No damage,
            // no bounce, just turn it parallel to the taper and bleed a little speed.
            const taperSlope = 0.12;
            if (p.heading < taperSlope) p.heading = damp(p.heading, taperSlope, 9, subDt);
            if (p.vLat < 0) p.vLat = 0;
            if (p.yawRate < 0) p.yawRate = damp(p.yawRate, 0, 12, subDt);
            p.vLong *= Math.exp(-0.25 * subDt);
          } else {
            const into = hitRight ? 1 : -1;
            if (!p.wallContact) {
              // First touch: one small bounce off the wall.
              p.heading *= -0.12;
              p.vLat *= -0.18;
              p.yawRate *= -0.15;
              p.vLong *= 0.95;
            } else {
              // Sliding along the wall: kill motion into the wall, time-scaled friction.
              if (Math.sign(p.heading) === into) p.heading = damp(p.heading, 0, 14, subDt);
              if (Math.sign(p.vLat) === into) p.vLat = 0;
              p.vLong *= Math.exp(-0.9 * subDt);
            }
            wallTouch = true;
            // Roadside guardrail/divider contact: small body % cost + minimal sparks
            if (p.scrapeCooldown <= 0 && p.vLong > 5) {
              impact = impact === 'crash' ? 'crash' : 'scrape';
              damagePct = Math.max(damagePct, Math.round(clamp(2 + (p.vLong * 3.6) * 0.025, 3, 6)));
              p.cameraShake = 0.28;
              p.scrapeCooldown = 0.9;
              this.emitSparks(p.s, p.lateral + (hitRight ? p.halfW : -p.halfW), hitRight ? -1 : 1, 7);
            }
          }
        }
      }

      p.wallContact = wallTouch;
      p.speed = Math.max(0, p.vLong);
      if (p.reverse) {
        p.gear = 1;
        p.rpmNorm = damp(p.rpmNorm, clamp(0.2 + (-p.vLong / (24 / 3.6)) * 0.55, 0.16, 0.8), 10, dt);
      }
      p.slipRatio = damp(p.slipRatio, peakSlip, 12, dt);
      p.bodyRoll = damp(p.bodyRoll, clamp(-lastLatG * 0.5 * pSpec.rollFactor, -1, 1), 10, dt);
      p.bodyPitch = damp(p.bodyPitch, clamp(-lastLongAccel / 11, -0.8, 1.0), 9, dt);

      // Metro Line 3 barricade closure in Lane 2 (right fast lane)
      if (!this.circuit && !this.freeCollisions && p.s + p.halfL > TD_METRO_WORK_START && p.s - p.halfL < TD_METRO_WORK_END) {
        const taper = clamp((p.s + p.halfL - TD_METRO_WORK_START) / 26, 0, 1);
        const barEdge = -TD_MEDIAN_HALF - 0.35 + taper * (TD_FORWARD_LANES[2] - 1.75 + TD_MEDIAN_HALF + 0.35);
        if (p.lateral + p.halfW > barEdge) {
          p.lateral = barEdge - p.halfW - 0.05;
          if (p.heading > 0) p.heading *= -0.15;
          p.vLat = Math.min(0, p.vLat);
          if (p.scrapeCooldown <= 0) {
            impact = 'scrape';
            damagePct = Math.max(damagePct, 4);
            p.vLong *= 0.88;
            p.speed = p.vLong;
            p.cameraShake = 0.32;
            p.scrapeCooldown = 0.75;
            this.emitSparks(p.s + p.halfL * 0.3, barEdge, -1, 8);
          }
        }
      }

      p.topSpeedKmh = Math.max(p.topSpeedKmh, p.speed * 3.6);
      p.wheelPhase += (p.vLong * dt) / 0.34;

      tireScrub = p.speed > 5 ? Math.max(p.slipRatio, Math.min(1, Math.abs(p.spin) * 1.6)) : 0;
      if (tireScrub > 0.32 && Math.hypot(p.s - prevS, p.lateral - prevLat) > 0.08) {
        const tracks = isBike ? [0] : [-1, 1];
        for (const side of tracks) {
          const back = p.halfL * 0.62, track = side * p.halfW * 0.72;
          const yaw = p.heading + p.spin;
          this.skids.push({
            s1: prevS - back * Math.cos(prevYaw) - track * Math.sin(prevYaw),
            lat1: prevLat - back * Math.sin(prevYaw) + track * Math.cos(prevYaw),
            s2: p.s - back * Math.cos(yaw) - track * Math.sin(yaw),
            lat2: p.lateral - back * Math.sin(yaw) + track * Math.cos(yaw),
            alpha: clamp(0.18 + tireScrub * 0.42, 0.18, 0.62),
          });
        }
        if (this.skids.length > 320) this.skids.splice(0, this.skids.length - 320);
      }
    } else {
      p.vLong = Math.max(0, p.vLong - 12 * dt);
      p.speed = p.vLong;
      p.vLat = damp(p.vLat, 0, 12, dt);
      p.yawRate = damp(p.yawRate, 0, 12, dt);
      p.steeringAngle = damp(p.steeringAngle, 0, 10, dt);
      p.steerCmd = damp(p.steerCmd, 0, 10, dt);
      p.lean = damp(p.lean, 0, 10, dt);
      p.leanRate = 0;
      p.bodyRoll = damp(p.bodyRoll, 0, 10, dt);
      p.bodyPitch = damp(p.bodyPitch, 0, 10, dt);
      p.heading = damp(p.heading, 0, 10, dt);
      p.slipRatio = damp(p.slipRatio, 0, 12, dt);
      p.s += p.speed * dt;
      p.wheelPhase += (p.speed * dt) / 0.34;
    }

    // Fade tire skids gently & advance minimal sparks
    for (let i = this.skids.length - 1; i >= 0; i--) {
      this.skids[i].alpha -= dt * 0.035;
      if (this.skids[i].alpha <= 0.02) this.skids.splice(i, 1);
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.s += sp.vs * dt;
      sp.lat += sp.vlat * dt;
      sp.vs *= Math.exp(-3.5 * dt);
      sp.vlat *= Math.exp(-3.0 * dt);
    }

    if (!sharedTraffic && (active || this.externalObstacles.length)) {
      this.recycleTimer -= dt;
      if (this.recycleTimer <= 0) {
        this.recycleTimer = 0.25;
        if (active) this.recycleTraffic();
        else this.refillSharedService();
      }
    }

    // 2. Step all AI Traffic Agents (leader-first on each direction)
    if (!sharedTraffic) this.agents.sort((a, b) => b.direction - a.direction || (b.s - a.s) * a.direction);

    // Traffic is already sorted front to back. The longest look-ahead is
    // 95 m. Leave a margin for vehicles that moved earlier in this step.
    this.firstNeighbor = 0;
    this.pastNeighbor = this.freeCollisions ? this.agents.length : 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const spec = TD_VEHICLE_SPECS[a.kind];
      if (!sharedTraffic && !this.freeCollisions && a.direction === 1) {
        while (this.firstNeighbor < i && this.agents[this.firstNeighbor].s > a.s + 115) this.firstNeighbor++;
        while (this.pastNeighbor < this.agents.length && this.agents[this.pastNeighbor].direction === 1 &&
          this.agents[this.pastNeighbor].s >= a.s - 115) this.pastNeighbor++;
      }
      if (!sharedTraffic) {
        let farFromPlayers = false;
        if (!a.wreck && !a.parked) {
          if (active && !this.sharedHost) {
            farFromPlayers = Math.abs(a.s - p.s) > 340;
            for (let k = 0; farFromPlayers && k < this.externalObstacles.length; k++) {
              farFromPlayers = Math.abs(a.s - this.externalObstacles[k].s) > 340;
            }
          } else if (this.sharedHost && !active && this.externalObstacles.length > 0) {
            farFromPlayers = true;
            for (let k = 0; k < this.externalObstacles.length; k++) {
              if (Math.abs(a.s - this.externalObstacles[k].s) <= 320) {
                farFromPlayers = false;
                break;
              }
            }
          }
        }
        if (farFromPlayers) {
          a.s += a.direction * a.speed * dt;
          if (a.direction === 1) {
            if (a.s > this.roadLength + 50) a.s = -30;
          } else if (a.s < -40) {
            a.s = this.roadLength - 50;
            a.passWhooshed = false;
            a.nearMissAwarded = !a.wrongSide;
          }
          continue;
        }
        const pers = TD_PERSONALITIES[a.kind];
        if (a.wreck) {
          this.stepWreck(a, dt);
        } else if (a.parked) {
          a.speed = 0;
          a.braking = true;
        } else if (a.direction === 1) {
          // Give followers time to read an ordinary pass. Urgent zipper merges
          // and yielding to the horn keep their shorter reaction times.
          const impatient = (a.frustration ?? 0) > 1.8;
          const leadTime = impatient ? .28 : this.freeCollisions ? pers.signalSec :
            Math.max(pers.signalSec, .48 + (a.id * 37 % 17) * .013 + (wet(this.sky) ? .18 : 0));
          const approachingWork = a.s + a.halfL > TD_METRO_WORK_START - 140 && a.s - a.halfL < TD_METRO_WORK_END;
          const onBridge = a.s + a.halfL > TD_MULA_START - 45 && a.s - a.halfL < TD_MULA_END + 25;
          const needsWorkEscape = approachingWork && (a.lane === CH_L2 || a.targetLane === CH_L2 || a.lane === CH_SPLIT_12 || a.targetLane === CH_SPLIT_12);
          const jam = a.lane === CH_SERVICE ? this.deadlocks.find(([d, zs]) => a.s > zs && a.s < d) : undefined;
          const needsBridgeSvcEscape = a.lane === CH_SERVICE &&
            ((a.s > TD_MULA_START - 115 && a.s < TD_MULA_START - 14) || (!!jam && a.s < jam[0] - 14));
          const hurdleEscape = needsWorkEscape || needsBridgeSvcEscape;

          a.cooldown -= dt;
          if (a.hornTime) a.hornTime = Math.max(0, a.hornTime - dt);
          if (a.hornCooldown) a.hornCooldown = Math.max(0, a.hornCooldown - dt);
          if (a.yieldTime) a.yieldTime = Math.max(0, a.yieldTime - dt);
          // Only yield to a driver actually following this lane. A fast
          // approach buys reaction time, but a driver alongside owns their gap.
          const wantsRoom = (driver: TDObstacle, horn = driver.horn, dipper = driver.dipper) => {
            const gap = a.s - driver.s - a.halfL - driver.halfL;
            if (gap <= 0 || gap > 65 || Math.abs(a.lateral - driver.lateral) > a.halfW + driver.halfW + 0.4) return false;
            const closing = driver.speed - a.speed;
            const urgent = !this.freeCollisions && closing > 7 && gap < closing * 2.8;
            const signal = (horn && gap < 42) || dipper;
            // Remember even a quick tap while a safe opening develops.
            if (!this.freeCollisions && horn && gap < 42) {
              a.yieldTime = .8;
              return true;
            }
            const chance = pers.yieldToHorn * (signal ? 1 : 0.56) + (dipper ? 0.16 : 0);
            return (signal || (urgent && a.cooldown <= 0)) && ((a.id * 17) % 100) / 100 < chance;
          };
          const request = (active && wantsRoom(p, input.horn, input.dipper)) ||
            this.externalObstacles.some(o => wantsRoom(o)) || !!a.yieldTime;

          // Pune bus-stop / slip-ramp curb-stop zone for PMPML buses & auto rickshaws
          const nearBusStop =
            !!pers.curbStopper &&
            !onBridge &&
            ((a.s > 235 && a.s < 310) || (a.s > 1090 && a.s < 1165) || (a.s > 2110 && a.s < 2195));

          // Decision logic
          if (a.lane === CH_SERVICE) {
            const canMerge = TD_SERVICE_MERGES.some((z) => a.s >= z.start + 4 && a.s <= z.end - (needsBridgeSvcEscape ? 8 : 48));
            const wantsHighway = needsBridgeSvcEscape || a.id % 5 === 0;
            if (canMerge && wantsHighway && a.pendingLane === CH_SERVICE && a.targetLane === CH_SERVICE && (needsBridgeSvcEscape || a.cooldown <= 0)) {
              a.pendingLane = spec.isTwoWheeler && !needsBridgeSvcEscape && Math.random() < 0.4 ? CH_SPLIT_01 : CH_L0;
              a.signalTimer = needsBridgeSvcEscape ? 0.1 : Math.min(pers.signalSec, 0.45);
              a.cooldown = 1.2;
            }
            if (!canMerge && !needsBridgeSvcEscape && a.pendingLane !== CH_SERVICE && a.targetLane === CH_SERVICE) {
              a.pendingLane = CH_SERVICE;
            }
          } else if (needsWorkEscape && a.pendingLane === a.targetLane) {
            a.pendingLane = spec.isTwoWheeler && this.isChannelClear(a, CH_SPLIT_01, true) ? CH_SPLIT_01 : CH_L1;
            a.signalTimer = a.speed < 2.5 ? 0.08 : 0.25;
          } else if (onBridge && a.lane === CH_SHOULDER && a.pendingLane === CH_SHOULDER) {
            a.pendingLane = CH_L0;
            a.signalTimer = 0.2;
          } else if (a.pendingLane === a.targetLane && a.lane === a.targetLane && (request || a.cooldown <= 0)) {
            const slowerLane = a.lane === CH_L2 ? CH_L1 : a.lane === CH_L1 ? CH_L0 :
              a.lane === CH_SPLIT_12 ? CH_L1 : a.lane === CH_SPLIT_01 ? CH_L0 :
              a.lane === CH_L0 && (spec.isTwoWheeler || a.kind === 'auto') && !onBridge ? CH_SHOULDER : undefined;
            if (request) {
              // Prefer the slow side. A deliberate honk also allows moving
              // right if the first gap is busy, except into the roadworks.
              const other = a.lane === CH_L0 ? CH_L1 : a.lane === CH_SHOULDER ? CH_L0 :
                a.lane === CH_SPLIT_01 ? CH_L1 : a.lane === CH_L1 || a.lane === CH_SPLIT_12 ? CH_L2 : undefined;
              const safe = (lane: number) => this.isChannelClear(a, lane, false) &&
                (this.freeCollisions || this.scanAhead(a, CHANNEL_X[lane]).clearDist > 3);
              const exit = slowerLane !== undefined && safe(slowerLane) ? slowerLane :
                a.yieldTime && other !== undefined && !(approachingWork && other === CH_L2) && safe(other) ? other : undefined;
              if (exit !== undefined) {
                a.pendingLane = exit;
                a.signalTimer = Math.min(pers.signalSec, 0.32);
                a.cooldown = pers.laneCooldown;
                a.yieldTime = 0;
              } else {
                a.cooldown = .4;
              }
            } else if (spec.isTwoWheeler) {
              // Personality-tuned two-wheeler gap-hunting (Pulsar splits aggressively; Activa/Splendor stay calmer)
              const gap = this.pickBikeOvertake(a, onBridge, approachingWork);
              if (gap !== undefined) {
                a.pendingLane = gap;
                a.signalTimer = leadTime;
                a.cooldown = pers.laneCooldown * (0.75 + Math.random() * 0.65);
              } else {
                a.cooldown = Math.max(0.3, pers.laneCooldown * 0.45) + Math.random() * 0.35;
              }
            } else if (nearBusStop && a.lane > CH_L0 && this.isChannelClear(a, a.lane - 1, false)) {
              // PMPML bus / auto cuts left toward bus-stop / slip-ramp bay
              a.pendingLane = a.lane - 1;
              a.signalTimer = leadTime * 0.75;
              a.cooldown = pers.laneCooldown;
            } else {
              // Proactive Pune lane choice (Fortuner/i20 hunt fast lane & undertake; Autos dart; Trucks elephant-race)
              const nextCh = this.pickCarLane(a, onBridge, approachingWork);
              if (nextCh !== undefined) {
                a.pendingLane = nextCh;
                a.signalTimer = leadTime;
                a.cooldown = pers.laneCooldown * (0.8 + Math.random() * 0.7);
              } else {
                a.cooldown = Math.max(0.75, pers.laneCooldown * 0.45);
              }
            }
          }

          // A delayed driver tries the free side instead of repeatedly
          // waiting for their preferred lane. Always recheck before moving.
          if (impatient && !hurdleEscape && a.lane <= 2 && a.pendingLane === a.lane && a.targetLane === a.lane) {
            for (const lane of [a.lane+1,a.lane-1]) {
              if (lane<0 || lane>2 || (lane===2 && approachingWork)) continue;
              if (!this.isChannelClear(a,lane,false) || this.scanAhead(a,CHANNEL_X[lane]).clearDist < 14) continue;
              a.pendingLane = lane;
              a.signalTimer = .28;
              a.frustration = 0;
              break;
            }
          }
          // Execute blinker -> targetLane
          if (a.pendingLane !== a.targetLane) {
            a.signalTimer -= dt;
            if (a.signalTimer <= 0) {
              if (this.isChannelClear(a, a.pendingLane, hurdleEscape)) {
                a.targetLane = a.pendingLane;
              } else if (!hurdleEscape) {
                a.pendingLane = a.targetLane;
              }
            }
          }

          // Longitudinal advance with zipper-merge yielding, bus-stop slowdowns & congestion waves
          const pullingOutWork = approachingWork && a.targetLane !== a.lane && a.targetLane < CH_L2;
          const blockedWork = approachingWork && !pullingOutWork && a.lateral + a.halfW > TD_FORWARD_LANES[2] - 1.85;
          const blockedBridgeSvc = a.lane === CH_SERVICE && a.targetLane === CH_SERVICE && a.s < TD_MULA_START;
          const jamStop = a.lane === CH_SERVICE && a.targetLane === CH_SERVICE && jam ? jam[0] - 6 : Infinity;
          const stopS = Math.min(jamStop, blockedWork ? TD_METRO_WORK_START - 4 : blockedBridgeSvc ? TD_MULA_START - 20 : this.freeCollisions ? this.roadLength + 90 : Infinity);
          const curbCapMs = nearBusStop && a.lane <= CH_L0 ? (a.kind === 'pmpml_bus' ? 6.2 : 8.0) : Infinity;
          this.advanceAgent(a, dt, stopS - a.halfL, active, curbCapMs, i);

          // Real Bicycle-Model Steering + authentic Indian off-center lane-line straddling & organic highway drift
          const prevALat = a.lateral;
          const straddleBias = (((a.id * 37) % 200) / 100) - 1; // Continuous [-1, +1] informal lane bias
          const onHighway = a.lane !== CH_SERVICE && a.targetLane !== CH_SERVICE;
          const straddle =
            onHighway && a.lane === a.targetLane && !approachingWork
              ? straddleBias * pers.laneStraddle
              : 0;
          const wander =
            onHighway && a.lane === a.targetLane && pers.laneWander > 0 && !approachingWork
              ? (Math.sin(a.s * 0.032 + a.id * 1.9) * 0.72 + Math.cos(a.s * 0.068 + a.id * 3.1) * 0.28) * pers.laneWander
              : 0;
          let targetLat = CHANNEL_X[a.targetLane] + clamp(straddle + wander, -1.25, 1.25);
          if (onHighway) {
            const inset = this.specialRoad ? insetAt(this.course,a.s+5) : 0;
            targetLat += inset * clamp((-targetLat-TD_MEDIAN_HALF)/11.1,0,1);
            const minLat = (onBridge ? -12.4 : TD_MAIN_LEFT_EDGE + inset) + a.halfW + 0.28;
            const maxLat = (approachingWork ? TD_FORWARD_LANES[2] - 2.1 : -TD_MEDIAN_HALF - 0.28) - a.halfW;
            targetLat = clamp(targetLat, minLat, maxLat);
          } else if (a.lane === CH_SERVICE && a.targetLane === CH_SERVICE) {
            targetLat = this.clearOfParked(a, targetLat, 1);
            // A vehicle that stopped behind a blocker cannot steer, so let it edge out.
            if (a.speed < 0.6 && this.parkedAgents.some((o) => o.s > a.s && o.s - a.s < 30 &&
              Math.abs(o.lateral - a.lateral) < o.halfW + a.halfW + 0.3)) {
              a.lateral += clamp(targetLat - a.lateral, -1.4 * dt, 1.4 * dt);
            }
          }
          this.steerAgent(a, targetLat, dt, active);
          const aLatVel = (a.lateral - prevALat) / Math.max(dt, 0.001);

          // Keep the turn signal active through the entire manoeuvre.
          const actTarget = a.pendingLane !== a.lane ? a.pendingLane : a.targetLane;
          const usesBlinker = !this.freeCollisions || ((a.id * 29 + a.targetLane * 7) % 100) / 100 < pers.blinkerChance;
          a.blinker = actTarget === a.lane || !usesBlinker ? 0 : CHANNEL_X[actTarget] > CHANNEL_X[a.lane] ? 1 : -1;
          if (spec.isTwoWheeler) {
            a.lean = damp(a.lean, clamp(-aLatVel * 0.12, -0.35, 0.35), 12, dt);
            const lookDx = CHANNEL_X[actTarget] - a.lateral;
            a.headYaw = Math.abs(lookDx) > 0.3 ? -Math.sign(lookDx) * 0.38 : clamp(-aLatVel * 0.08, -0.22, 0.22);
          }
          a.wheelPhase += (a.speed * dt) / 0.34;
        } else {
          // Oncoming carriageway OR wrong-side service-road Activa scooter!
          a.s -= a.speed * dt;
          if (a.wrongSide && this.deadlocks.some(([d]) => a.s > d && a.s < d + 40)) {
            // Riding the wrong way into a jam: wait unseen, then reappear far up the road.
            if (Math.abs(a.s - p.s) > 260) { a.s = this.roadLength - 50; a.passWhooshed = false; }
            else a.s += a.speed * dt;
          }
          if (a.wrongSide) a.lateral = damp(a.lateral, this.clearOfParked(a, TD_SERVICE_OUTER + 1.1, -1), 2.6, dt);
          // Wrong-side scooters can't ride across the river: the service road stops at the bridge.
          if (a.wrongSide && !tdHasServiceRoad(a.s) && a.s > TD_MULA_START - 12) {
            a.s = TD_MULA_START - 13;
          }
          if (a.s < -40) {
            a.s = this.roadLength - 50;
            a.passWhooshed = false;
            a.nearMissAwarded = !a.wrongSide;
          }
          a.wheelPhase += (a.speed * dt) / 0.34;
        }
      }

      // 3. Player Interactions: Slipstream, Pass Whoosh, Near-Miss, Forgiving Scrape / Crash
      if (active && Math.abs(a.s - p.s) < 28) {
        const dS = a.s - p.s;
        const dLat = a.lateral - p.lateral;

        // Pass whoosh
        if (!a.passWhooshed && dS < 0 && dS > -8 && Math.abs(dLat) < 6.5 && (a.direction === -1 || p.speed > a.speed + 4)) {
          a.passWhooshed = true;
          passEvent = {
            heavy: spec.isHeavy,
            pan: clamp(dLat / 5.5, -0.85, 0.85),
            relSpeed: a.direction === -1 ? 0.95 : (p.speed - a.speed) / 22,
          };
        }

        // Slipstream drafting behind forward vehicles
        if (a.direction === 1 && dS > a.halfL + 2.2 && dS < a.halfL + 22 && Math.abs(dLat) < 1.35 && p.speed > 20) {
          isDrafting = true;
        }

        // Collision / Near-Miss check (forward + wrong-side service-road scooters!)
        if (a.direction === 1 || a.wrongSide) {
          const hitL = p.halfL + a.halfL;
          const hitW = p.halfW + a.halfW;
          const adS = Math.abs(dS);
          const adLat = Math.abs(dLat);

          // The overhead racer resolves oriented contacts separately, on the server in multiplayer.
          if (this.overheadContacts && adS < hitL && adLat < hitW) continue;
          if (adS < hitL && adLat < hitW && this.freeCollisions && !sharedTraffic) {
            const hit = this.collidePlayer(a);
            if (hit.knocked) knocks++;
            if (hit.dv > 0.6 && p.scrapeCooldown <= 0) {
              impact = hit.dv > 3.5 || impact === 'crash' ? 'crash' : 'scrape';
              damagePct = Math.max(damagePct, Math.round(clamp(2 + hit.dv * 2.3, 3, 40)));
              p.scrapeCooldown = 0.45;
              p.boostTimer = 0;
              p.draftCharge = 0;
            }
          } else if (adS < hitL && adLat < hitW) {
            if (p.scrapeCooldown > 0) {
              // Grace period after a hit: no damage, but stay solid. Push apart sideways
              // and don't let the player drive through the vehicle ahead.
              const push = p.lateral < a.lateral ? -1 : 1;
              const [minL, maxL] = this.playerLateralBounds(p.s, p.lateral, p.halfW);
              p.lateral = clamp(p.lateral + push * Math.min(hitW - adLat, 4 * dt), minL, maxL);
              if (dS > 0 && adLat < hitW - 0.25 && p.vLong > a.speed) {
                p.vLong = damp(p.vLong, a.speed, 10, dt);
                p.speed = Math.max(0, p.vLong);
              }
            } else {
              const penW = hitW - adLat;
              const relClose = a.wrongSide ? p.speed + a.speed : Math.max(0, p.speed - a.speed);
              const push = p.lateral < a.lateral ? -1 : 1;
              const [minL, maxL] = this.playerLateralBounds(p.s, p.lateral, p.halfW);
              const contactS = p.s + clamp(dS * 0.5, -p.halfL, p.halfL);
              const contactLat = p.lateral + (push < 0 ? p.halfW : -p.halfW);

              if (!a.wrongSide && (penW < 0.72 || relClose < 15)) {
                // Light side-swipe / rub: small body % cost + minimal sparks
                impact = impact === 'crash' ? 'crash' : 'scrape';
                damagePct = Math.max(damagePct, Math.round(clamp(3 + relClose * 0.2, 4, 8)));
                p.lateral = clamp(p.lateral + push * 0.6, minL, maxL);
                p.heading = clamp(p.heading + push * 0.07, -0.45, 0.45);
                p.vLong *= 0.86;
                p.speed = p.vLong;
                p.vLat += push * 1.4;
                p.yawRate += push * 0.25;
                p.cameraShake = 0.32;
                p.scrapeCooldown = 0.8;
                p.boostTimer = 0;
                p.draftCharge = 0;
                this.emitSparks(contactS, contactLat, push, 8);
              } else {
                // Heavier car crash: costs body % (never instant wreck on 1 hit) + minimal sparks + clean separation
                impact = 'crash';
                damagePct = Math.max(damagePct, Math.round(clamp(9 + relClose * 0.3, 10, 18)));
                p.lateral = clamp(p.lateral + push * 0.85, minL, maxL);
                p.heading = clamp(p.heading + push * 0.09, -0.45, 0.45);
                p.cameraShake = 0.52;
                p.vLong = Math.max(a.wrongSide ? 8 : a.speed * 0.75, p.vLong * 0.55);
                p.speed = p.vLong;
                p.vLat = push * 1.6;
                p.yawRate = push * 0.25;
                p.scrapeCooldown = 0.95;
                p.boostTimer = 0;
                p.draftCharge = 0;
                this.emitSparks(contactS, contactLat, push, 11);
              }
            }
          } else if (!a.nearMissAwarded && p.speed > 76 / 3.6 && adS < hitL + 0.8 && adLat >= hitW && adLat < hitW + 1.45) {
            a.nearMissAwarded = true;
            nearMiss = true;
          }
        }
      }
    }

    // The 3D free-collision solver handles its own traffic. On network clients
    // constrain interpolated positions only, leaving speed to the server.
    if (!this.freeCollisions) this.spaceOncoming(sharedTraffic ? 0 : dt);
    return { impact, damagePct, nearMiss, isDrafting, passEvent, tireScrub, knocks };
  }

  // Oncoming vehicles travel toward decreasing s. Sort again after wrapping
  // so a queue reappearing at Radha Chowk is resolved from the front.
  private spaceOncoming(dt: number): void {
    const cars = this.oncomingScratch;
    cars.length = 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.direction === -1 && !a.wrongSide && !a.wreck) cars.push(a);
    }
    if (cars.length < 2) return;
    cars.sort((a, b) => a.s - b.s);
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i];
      const body = TD_VEHICLE_SPECS[a.kind];
      let target = a.baseSpeed;
      let limit = Infinity;
      // An earlier correction may have moved a leader back in the queue.
      // Check nearby leaders, including vehicles straddling adjacent lanes.
      for (let j = i - 1; j >= 0; j--) {
        const lead = cars[j];
        if (a.s - lead.s > 110) break;
        const other = TD_VEHICLE_SPECS[lead.kind];
        if (Math.abs(a.lateral - lead.lateral) >= (body.width + other.width) / 2 + 0.15) continue;
        const rear = lead.s + (body.length + other.length) / 2;
        const gap = a.s - rear;
        target = Math.min(target, lead.speed + (gap - 3 - a.speed * 0.75) * 0.65);
        if (gap < 0.45) {
          a.s = rear + 0.45;
          limit = Math.min(limit, lead.speed);
        }
      }
      if (!dt) continue;
      a.braking = target < a.speed - 0.5 || limit < a.speed;
      a.speed = Math.min(limit, Math.max(0, a.speed - 6 * dt, Math.min(target, a.speed + 3 * dt)));
    }
  }

  /** Same response for a solo car and a server-tracked driver. Reuse the
   * wreck simulation so knocked traffic can spin, hit other cars and recover. */
  trafficContact(driver: Body, a: TDAgent): Kick | undefined {
    if ((a.direction < 0 && !a.wrongSide) || Math.abs(driver.s - a.s) > driver.halfL + a.halfL + 1) return;
    const [vs, vl] = this.agentVel(a);
    const hit = contact(driver, { s: a.s, lateral: a.lateral, halfL: a.halfL, halfW: a.halfW,
      heading: a.heading, mass: TD_VEHICLE_MASS[a.kind], vs, vl });
    if (!hit) return;
    const [kick, shove] = hit;
    a.s += shove.ds;
    a.lateral += shove.dl;
    a.nearMissAwarded = true;
    const dv = Math.hypot(shove.dvs, shove.dvl);
    if (dv > 0 && this.knockThreshold(a, dv)) {
      this.knock(a, vs + shove.dvs, vl + shove.dvl, shove.yaw, dv, Math.abs(shove.dvl));
    } else if (dv > 0) {
      a.speed = Math.max(0, a.speed + shove.dvs * a.direction);
      a.heading += clamp(shove.yaw * 0.06, -0.12, 0.12);
    }
    return kick;
  }

  // ---- Free collisions -------------------------------------------------------

  /** Road-frame velocity (along s, lateral) of a traffic vehicle. */
  private agentVel(a: TDAgent): [number, number] {
    if (a.wreck) return [a.wreck.vs, a.wreck.vlat];
    return [a.direction * a.speed * Math.cos(a.heading), a.direction * a.speed * Math.sin(a.heading)];
  }

  /** Below these speed changes a driver keeps control and is only shoved. */
  private knockThreshold(a: TDAgent, dv: number): boolean {
    const spec = TD_VEHICLE_SPECS[a.kind];
    if (a.wreck) return true;
    if (spec.isTwoWheeler) return dv > 1.2;
    if (spec.isHeavy) return dv > 3;
    return dv > 2.4;
  }

  /** Put a vehicle out of control with the given road-frame velocity. Returns true on a fresh knock. */
  private knock(a: TDAgent, vs: number, vlat: number, yawKick: number, dv: number, dvLat: number): boolean {
    const fresh = !a.wreck;
    const w = a.wreck ??= { vs: 0, vlat: 0, yawRate: 0, y: 0, vy: 0, roll: 0, rollRate: 0, rest: 0 };
    const spec = TD_VEHICLE_SPECS[a.kind];
    w.vs = vs;
    w.vlat = vlat;
    w.rest = 0;
    w.yawRate = clamp(w.yawRate + yawKick + (Math.random() - 0.5) * dv * 0.08, -7, 7);
    // Vehicles trip over towards the side they are pushed.
    const side = Math.sign(vlat) || (Math.random() < 0.5 ? -1 : 1);
    if (spec.isTwoWheeler) {
      w.rollRate += side * (2.6 + dv * 0.25);
      w.vy = Math.max(w.vy, Math.min(3.2, dv * 0.18));
    } else if (!spec.isHeavy) {
      // Cars trip and roll from a sideways shove; a rear-end hit only spins them.
      // Tall, narrow autos go over far more easily than a sedan.
      const tipDv = a.kind === 'auto' ? 3.5 : a.kind === 'nano' ? 6 : a.kind === 'fortuner' || a.kind === 'creta' ? 7.5 : 9;
      if (dvLat > tipDv) {
        w.vy = Math.max(w.vy, Math.min(5.5, 1.2 + (dvLat - tipDv) * 0.35));
        w.rollRate += side * (dvLat - tipDv * 0.6) * 0.75;
      } else if (dv > 14) {
        w.vy = Math.max(w.vy, Math.min(2, (dv - 14) * 0.15));
      }
    }
    a.blinker = 0;
    a.braking = true;
    a.steeringAngle = 0;
    a.lean = 0;
    a.speed = Math.max(0, vs * a.direction);
    return fresh;
  }

  /**
   * Player against a traffic vehicle: split the overlap by inverse mass, then
   * exchange an impulse (restitution 0.2) along the shallower overlap axis.
   * Returns the player's speed change in m/s.
   */
  private collidePlayer(a: TDAgent): { dv: number; knocked: boolean } {
    const p = this.player;
    const pm = TD_PLAYER_SPECS[p.rideId].massKg;
    const am = TD_VEHICLE_MASS[a.kind];
    const ch = Math.cos(p.heading);
    const sh = Math.sin(p.heading);
    const pvs = p.vLong * ch - p.vLat * sh;
    const pvl = p.vLong * sh + p.vLat * ch;
    const [avs, avl] = this.agentVel(a);
    const dS = a.s - p.s;
    const dLat = a.lateral - p.lateral;
    const penS = p.halfL + a.halfL - Math.abs(dS);
    const penW = p.halfW + a.halfW - Math.abs(dLat);
    const alongS = penS < penW;
    const nS = alongS ? Math.sign(dS) || 1 : 0;
    const nL = alongS ? 0 : Math.sign(dLat) || 1;
    const ip = 1 / pm;
    const ia = 1 / am;
    const push = (alongS ? penS : penW) + 0.02;
    const share = ip / (ip + ia);
    const [minL, maxL] = this.playerLateralBounds(p.s, p.lateral, p.halfW);
    p.s -= nS * push * share;
    p.lateral = clamp(p.lateral - nL * push * share, minL, maxL);
    a.s += nS * push * (1 - share);
    a.lateral += nL * push * (1 - share);

    const closing = (pvs - avs) * nS + (pvl - avl) * nL;
    if (closing <= 0) return { dv: 0, knocked: false };
    const j = 1.2 * closing / (ip + ia);
    const dvP = j * ip;
    const dvA = j * ia;
    const nvs = pvs - dvP * nS;
    const nvl = pvl - dvP * nL;
    p.vLong = p.reverse ? Math.min(0, nvs * ch + nvl * sh) : Math.max(0, nvs * ch + nvl * sh);
    p.vLat = clamp(-nvs * sh + nvl * ch, -8, 8);
    p.speed = Math.max(0, p.vLong);

    // Off-centre hits spin the struck vehicle: torque = r x F at the contact point.
    const fs = j * nS;
    const fl = j * nL;
    const rS = clamp(-dS / 2, -a.halfL, a.halfL);
    const rL = clamp(-dLat / 2, -a.halfW, a.halfW);
    const inertiaA = am * (4 * a.halfL * a.halfL + 4 * a.halfW * a.halfW) / 12;
    const yawA = (rS * fl - rL * fs) / inertiaA;
    const rpS = clamp(dS / 2, -p.halfL, p.halfL);
    const rpL = clamp(dLat / 2, -p.halfW, p.halfW);
    const inertiaP = pm * (4 * p.halfL * p.halfL + 4 * p.halfW * p.halfW) / 12;
    const yawP = (rpS * -fl - rpL * -fs) / inertiaP;
    p.heading = clamp(p.heading + clamp(yawP, -3, 3) * 0.12, -0.45, 0.45);
    p.cameraShake = Math.max(p.cameraShake, Math.min(0.95, 0.12 + dvP * 0.06));
    if (dvP > 0.5 || dvA > 1.5) {
      this.emitSparks(p.s + rpS, p.lateral + rpL, nL ? -nL : dLat > 0 ? -1 : 1,
        Math.round(clamp(4 + dvP * 1.5, 4, 14)));
    }

    if (this.knockThreshold(a, dvA)) {
      return { dv: dvP, knocked: this.knock(a, avs + dvA * nS, avl + dvA * nL, yawA, dvA, Math.abs(dvA * nL)) };
    }
    // A firm shove: the driver keeps control but is pushed along.
    if (nS) a.speed = Math.max(0, a.speed + dvA * nS * a.direction);
    a.braking = true;
    return { dv: dvP, knocked: false };
  }

  /** A knocked vehicle `a` sliding into another vehicle `o`: same impulse model, so pileups chain. */
  private collideAgents(a: TDAgent, o: TDAgent): void {
    const dS = o.s - a.s;
    const dLat = o.lateral - a.lateral;
    const penS = a.halfL + o.halfL - Math.abs(dS);
    const penW = a.halfW + o.halfW - Math.abs(dLat);
    if (penS <= 0 || penW <= 0) return;
    const alongS = penS < penW;
    const nS = alongS ? Math.sign(dS) || 1 : 0;
    const nL = alongS ? 0 : Math.sign(dLat) || 1;
    const ma = TD_VEHICLE_MASS[a.kind];
    const mo = TD_VEHICLE_MASS[o.kind];
    const ia = 1 / ma;
    const io = 1 / mo;
    const push = (alongS ? penS : penW) + 0.02;
    const share = ia / (ia + io);
    a.s -= nS * push * share;
    a.lateral -= nL * push * share;
    o.s += nS * push * (1 - share);
    o.lateral += nL * push * (1 - share);

    const [avs, avl] = this.agentVel(a);
    const [ovs, ovl] = this.agentVel(o);
    const closing = (avs - ovs) * nS + (avl - ovl) * nL;
    if (closing <= 0.3) return;
    const j = 1.2 * closing / (ia + io);
    const w = a.wreck!;
    w.vs -= j * ia * nS;
    w.vlat -= j * ia * nL;
    const fs = j * nS;
    const fl = j * nL;
    const inertiaO = mo * (4 * o.halfL * o.halfL + 4 * o.halfW * o.halfW) / 12;
    const yawO = (clamp(-dS / 2, -o.halfL, o.halfL) * fl - clamp(-dLat / 2, -o.halfW, o.halfW) * fs) / inertiaO;
    const inertiaA = ma * (4 * a.halfL * a.halfL + 4 * a.halfW * a.halfW) / 12;
    w.yawRate = clamp(w.yawRate +
      (clamp(dS / 2, -a.halfL, a.halfL) * -fl - clamp(dLat / 2, -a.halfW, a.halfW) * -fs) / inertiaA, -7, 7);
    const dvO = j * io;
    if (this.knockThreshold(o, dvO)) this.knock(o, ovs + dvO * nS, ovl + dvO * nL, yawO, dvO, Math.abs(dvO * nL));
    else if (nS) {
      o.speed = Math.max(0, o.speed + dvO * nS * o.direction);
      o.braking = true;
    }
  }

  /** Integrate a knocked vehicle: slide, spin, hop, tip over, hit walls and traffic, then recover. */
  private stepWreck(a: TDAgent, dt: number): void {
    const w = a.wreck!;
    const spec = TD_VEHICLE_SPECS[a.kind];
    if (w.y > 0 || w.vy > 0) {
      w.vy -= 9.81 * dt;
      w.y += w.vy * dt;
      if (w.y <= 0) {
        w.y = 0;
        w.vy = w.vy < -2.5 ? -w.vy * 0.28 : 0;
        w.yawRate *= 0.75;
        w.rollRate *= 0.55;
      }
    }
    const grounded = w.y <= 0;
    const quarter = Math.PI / 2;
    const righting = w.rest >= 4.5;
    if (grounded && !righting) {
      // Tyres skid at about 0.55 g; a vehicle on its side or roof scrapes harder.
      const onSide = Math.abs(Math.sin(w.roll)) > 0.5 || Math.cos(w.roll) < 0;
      const v = Math.hypot(w.vs, w.vlat);
      if (v > 0) {
        const k = Math.max(0, v - (onSide ? 7 : 5.5) * dt) / v;
        w.vs *= k;
        w.vlat *= k;
      }
      w.yawRate *= Math.exp(-(onSide ? 3 : 1.8) * dt);
      // Settle onto the nearest stable face: wheels, side or roof. Bikes lie on a side.
      const target = spec.isTwoWheeler
        ? Math.abs(w.roll) < 0.35 && Math.abs(w.rollRate) < 1 ? 0 : (Math.sign(w.roll) || 1) * quarter * 0.94
        : Math.round(w.roll / quarter) * quarter;
      if (Math.abs(w.rollRate) < 2.2) {
        w.rollRate *= Math.exp(-6 * dt);
        w.roll = damp(w.roll, target, 5, dt);
      } else {
        w.rollRate *= Math.exp(-1.5 * dt);
      }
    }
    a.s += w.vs * dt;
    a.lateral += w.vlat * dt;
    a.heading += w.yawRate * dt;
    w.roll += w.rollRate * dt;

    // Guardrails, median and the service-road divider.
    const effW = Math.abs(Math.sin(a.heading)) * a.halfL + Math.abs(Math.cos(a.heading)) * a.halfW;
    let [minL, maxL] = this.playerLateralBounds(a.s, a.lateral, effW);
    if (minL > maxL) minL = maxL = (minL + maxL) / 2;
    if (a.lateral < minL || a.lateral > maxL) {
      const into = a.lateral < minL ? -1 : 1;
      a.lateral = clamp(a.lateral, minL, maxL);
      if (Math.sign(w.vlat) === into) {
        w.vlat *= -0.25;
        w.vs *= 0.85;
        w.yawRate += into * 0.6 * (Math.sign(w.vs) || 1);
        if (Math.abs(w.vs) > 6) this.emitSparks(a.s, a.lateral + into * effW, -into, 6);
      }
    }

    for (let i = 0; i < this.agents.length; i++) {
      const o = this.agents[i];
      if (o === a || (o.direction !== 1 && !o.wrongSide)) continue;
      if (Math.abs(o.s - a.s) < o.halfL + a.halfL && Math.abs(o.lateral - a.lateral) < o.halfW + a.halfW) {
        this.collideAgents(a, o);
      }
    }

    a.speed = Math.max(0, w.vs * a.direction);
    a.braking = true;
    a.wheelPhase += (Math.abs(w.vs) * dt) / 0.34;

    const still = grounded && Math.hypot(w.vs, w.vlat) < 0.25 && Math.abs(w.yawRate) < 0.15;
    w.rest = still ? w.rest + dt : 0;
    if (w.rest < 4.5) return;
    // Back on the wheels, pointed down the road, then rejoin traffic.
    w.vs = w.vlat = w.yawRate = w.rollRate = 0;
    a.heading = damp(Math.atan2(Math.sin(a.heading), Math.cos(a.heading)), 0, 2.2, dt);
    w.roll = damp(Math.atan2(Math.sin(w.roll), Math.cos(w.roll)), 0, 2.2, dt);
    if (Math.abs(a.heading) > 0.03 || Math.abs(w.roll) > 0.03) return;
    a.wreck = undefined;
    a.heading = 0;
    a.speed = 0;
    a.cooldown = 1.5;
    if (a.direction !== 1 || a.parked) return;
    const channels = a.lateral < TD_DIVIDER_X ? [CH_SERVICE]
      : spec.isTwoWheeler ? [CH_L0, CH_L1, CH_L2, CH_SHOULDER, CH_SPLIT_01, CH_SPLIT_12]
      : [CH_L0, CH_L1, CH_L2];
    let best = channels[0];
    for (const c of channels) if (Math.abs(CHANNEL_X[c] - a.lateral) < Math.abs(CHANNEL_X[best] - a.lateral)) best = c;
    a.lane = a.targetLane = a.pendingLane = best;
  }

  private advanceAgent(a: TDAgent, dt: number, stopS: number, includePlayer: boolean, curbCapMs = Infinity, agentIdx = this.agents.length): void {
    const spec = TD_VEHICLE_SPECS[a.kind];
    const pers = TD_PERSONALITIES[a.kind];
    const jamCap = this.congestionCapMs(a.s, a.targetLane, spec.isTwoWheeler);
    const curveCap = cornerSpeed(this.course, a.s, wet(this.sky));
    const desired = Math.min(a.baseSpeed, jamCap, curbCapMs, curveCap);
    let targetSpeed = Math.min(desired, Math.sqrt(6 * Math.max(0, stopS - a.s)));
    let limit = stopS;

    const headway = pers.headway * (wet(this.sky) ? 1.45 : 1);
    let leader: TDAgent | undefined;
    let leaderSpeed = Infinity;
    const follow = (s: number, lat: number, hw: number, hl: number, spd: number, agent?: TDAgent) => {
      const ds = s - a.s;
      if (ds <= 0 || ds > 95) return;
      if (Math.abs(lat - a.lateral) >= hw + a.halfW + 0.24) return;
      const gap = ds - hl - a.halfL - 0.5;
      if (a.s + gap < limit) {
        leader = agent;
        leaderSpeed = spd;
        limit = a.s + gap;
      }
      const extra = gap - 1.3 - a.speed * headway;
      const fSpd = extra >= 0 ? Math.sqrt(spd * spd + 6 * extra) : Math.max(0, spd + extra * 0.35);
      targetSpeed = Math.min(targetSpeed, fSpd);
    };

    const endNeighbor = this.freeCollisions ? this.pastNeighbor : Math.min(this.pastNeighbor, agentIdx);
    for (let i = this.firstNeighbor; i < endNeighbor; i++) {
      const o = this.agents[i];
      if (o === a || o.direction !== 1) continue;
      follow(o.s, o.lateral, o.halfW, o.halfL, o.speed, o);

      // Zipper-merge yielding: flow-lane cars brake for hurdle/service-road mergers poking in -> real congestion waves!
      if (!spec.isTwoWheeler) {
        const ds = o.s - a.s;
        const mergingIn = (o.pendingLane === a.lane || o.targetLane === a.lane) && o.lane !== a.lane;
        const atBottle = (o.s > TD_METRO_WORK_START - 120 && o.s < TD_METRO_WORK_END) || o.lane === CH_SERVICE;
        // A bus already alongside a waiting merger must clear the opening.
        // Otherwise it stops inside the gap the merger needs and both wait forever.
        const canYield = this.freeCollisions ? ds > 3 : ds > o.halfL + a.halfL + 1.1;
        if (mergingIn && atBottle && canYield && ds < 34) {
          const yGap = ds - o.halfL - a.halfL - 2.0;
          const ySpd = yGap > 0 ? Math.sqrt(Math.max(0, o.speed * o.speed + 4.5 * yGap)) : Math.max(0, o.speed * 0.72);
          targetSpeed = Math.min(targetSpeed, ySpd);
        }
      }
    }
    if (includePlayer) {
      follow(this.player.s, this.player.lateral, this.player.halfW, this.player.halfL, this.player.speed);
    }
    for (let i = 0; i < this.externalObstacles.length; i++) {
      const o = this.externalObstacles[i];
      follow(o.s, o.lateral, o.halfW, o.halfL, o.speed);
    }

    // Only the nearest obstruction gets a warning. A cut-in is urgent,
    // while a driver stuck behind slow traffic waits before sounding off.
    if (!this.freeCollisions) {
      const gap = limit - a.s + .5;
      const closing = a.speed - leaderSpeed;
      const urgent = closing > 4 && gap < Math.min(20, closing * 1.6);
      const blocked = gap < 9 && desired > leaderSpeed + 3 && a.pendingLane === a.lane;
      const impatient = (a.id % 5) < 2 && !spec.isHeavy;
      a.frustration = Math.max(0, Math.min(4, (a.frustration ?? 0) + dt * (blocked ? (impatient ? 2 : .74) : -1)));
      if (urgent && !a.braking) a.panic = .45;
      if (a.panic) {
        a.panic = Math.max(0, a.panic - dt);
        targetSpeed = Math.min(targetSpeed, leaderSpeed);
      }
      a.blockedTime = blocked ? (a.blockedTime ?? 0) + dt : 0;
      if (!a.hornCooldown && gap > 0 && (urgent || a.blockedTime > .85 + (a.id % 6) * .19)) {
        a.hornTime = spec.isHeavy ? .52 : .24;
        a.hornCooldown = 6 + a.id % 7;
        a.blockedTime = 0;
        if (leader && !leader.wreck) leader.yieldTime = .8;
      }
    }

    const prev = a.speed;
    const next = Math.min(targetSpeed, prev + pers.accel * dt);
    const smooth = next < prev ? Math.max(next, prev - pers.brake * (a.panic ? 1.48 : 1) * dt) : next;
    const travel = Math.min(smooth * dt, Math.max(0, limit - a.s));
    a.s += travel;
    a.speed = dt > 0 ? travel / dt : 0;
    const braking = targetSpeed < prev - 0.25 || a.speed < prev - 0.25;
    // Reconsider a pass as a queue forms, before losing the rolling
    // distance needed to turn. Only interrupt the cooldown on brake onset.
    if (!this.freeCollisions && braking && !a.braking && a.lane === a.targetLane &&
        a.pendingLane === a.lane && limit - a.s < 40) a.cooldown = 0;
    if (a.hornTime && leader?.yieldTime) a.cooldown = Math.max(a.cooldown, .45);
    a.braking = braking;
  }

  private steerAgent(a: TDAgent, targetLat: number, dt: number, includePlayer: boolean): void {
    const spec = TD_VEHICLE_SPECS[a.kind];
    const pers = TD_PERSONALITIES[a.kind];
    const latErr = targetLat - a.lateral;
    const speed = a.speed;
    const look = clamp(speed * 0.76, 3.6, 20);
    const maxH = (spec.isTwoWheeler ? 30 : 24) * (Math.PI / 180) * (1 - clamp(speed / 34, 0, 0.58));
    const desiredH = Math.abs(latErr) < 0.04 ? 0 : clamp(Math.atan2(latErr, look), -maxH, maxH);
    const maxLat = pers.maxLat;
    const grip = Math.atan((maxLat * spec.wheelbase) / Math.max(speed * speed, 1));
    const steerLim = Math.min(0.55, grip);
    const desiredSteer = clamp((desiredH - a.heading) * 2.7, -steerLim, steerLim);
    a.steeringAngle = damp(a.steeringAngle, desiredSteer, 11, dt);

    // Riders can paddle out of a queue even when the front wheel has no
    // room to roll. Only assist a committed pass, never idle lane wander.
    const filtering = !this.freeCollisions && spec.isTwoWheeler && speed < 2 &&
      a.targetLane !== a.lane && a.lane !== CH_SERVICE && a.targetLane !== CH_SERVICE;
    if (speed <= 0.02 && !filtering) return;
    const yawRate = (speed * Math.tan(a.steeringAngle)) / spec.wheelbase;
    const nextH = clamp(a.heading + yawRate * dt, -maxH, maxH);
    const midH = (a.heading + nextH) * 0.5;
    let dLat = speed * dt * Math.sin(midH);
    if (filtering) {
      const step = clamp(latErr * 2, -0.75, 0.75);
      dLat += (step * dt - dLat) * (1 - speed / 2);
    }
    if (Math.abs(latErr) <= Math.abs(dLat) && Math.sign(dLat) === Math.sign(latErr)) {
      dLat = latErr;
    }

    const nextLat = a.lateral + dLat;
    const blocker = this.lateralBlocker(a, nextLat, dt, includePlayer);
    if (blocker === 0) {
      a.lateral = nextLat;
      a.heading = Math.abs(targetLat - a.lateral) < 0.04 ? damp(nextH, 0, 12, dt) : nextH;
    } else {
      a.heading = damp(a.heading, 0, 10, dt);
      // A player (or remote player) is alongside: abort the lane change and fall back
      // into the original lane instead of pressing sideways into them.
      if (blocker === 2 && a.targetLane !== a.lane) {
        a.targetLane = a.lane;
        a.pendingLane = a.lane;
        a.cooldown = Math.max(a.cooldown, 1.5);
      }
    }
    if (Math.abs(targetLat - a.lateral) < 0.09 && Math.abs(a.heading) < 0.04) {
      a.lane = a.targetLane;
    }
  }

  /** 0 = free to move sideways, 1 = blocked by traffic, 2 = blocked by a player */
  private lateralBlocker(a: TDAgent, nextLat: number, dt: number, includePlayer: boolean): 0 | 1 | 2 {
    const blocks = (lat: number, s: number, halfW: number, halfL: number, speed: number, margin: number) => {
      const before = Math.abs(a.lateral - lat);
      const after = Math.abs(nextLat - lat);
      if (after >= before || after >= a.halfW + halfW + margin) return false;
      return Math.abs(a.s - s) <= a.halfL + halfL + 0.6 + (a.speed + speed) * dt;
    };
    for (let i = this.firstNeighbor; i < this.pastNeighbor; i++) {
      const o = this.agents[i];
      if (o === a || o.direction !== 1) continue;
      if (blocks(o.lateral, o.s, o.halfW, o.halfL, o.speed, 0.22)) return 1;
    }
    // Players get a wider berth (0.5 m) and a longer look-ahead window so traffic
    // never closes a gap the player is already driving in.
    const p = this.player;
    if (includePlayer && blocks(p.lateral, p.s, p.halfW, p.halfL + 1.5, p.speed, 0.5)) return 2;
    for (let i = 0; i < this.externalObstacles.length; i++) {
      const o = this.externalObstacles[i];
      if (blocks(o.lateral, o.s, o.halfW, o.halfL + 1.5, o.speed, 0.5)) return 2;
    }
    return 0;
  }

  private isChannelClear(a: TDAgent, ch: number, tightZipper: boolean): boolean {
    const target = CHANNEL_X[ch];
    const isBike = TD_VEHICLE_SPECS[a.kind].isTwoWheeler;
    const isAgile = isBike || a.kind === 'auto' || a.kind === 'i20' || a.kind === 'fortuner';
    const extra = tightZipper ? (isBike ? 0.55 : 1.05) : isBike ? 0.75 : isAgile ? 1.45 : 2.1;
    const lookT = tightZipper ? 0.45 : isAgile ? 0.72 : 0.95;
    const blocks = (s: number, lat: number, tLat: number, hw: number, hl: number, spd: number) => {
      const w = a.halfW + hw + 0.24;
      const left = Math.min(a.lateral, target) - w;
      const right = Math.max(a.lateral, target) + w;
      if (Math.min(lat, tLat) > right || Math.max(lat, tLat) < left) return false;
      const gap = s - a.s;
      const proj = gap + (spd - a.speed) * lookT;
      // At a crawl the following brake already limits forward travel.
      // A close leader should not veto a move directly away from it.
      if (!this.freeCollisions && a.speed < 3 && gap >= a.halfL + hl &&
          Math.abs(target - lat) >= w && Math.abs(target - tLat) >= w &&
          (target - lat) * (a.lateral - lat) >= 0 &&
          (target - tLat) * (a.lateral - tLat) >= 0) return false;
      const minG = a.halfL + hl + extra;
      return Math.min(gap, proj) < minG && Math.max(gap, proj) > -minG;
    };
    for (let i = this.firstNeighbor; i < this.pastNeighbor; i++) {
      const o = this.agents[i];
      if (o === a || o.direction !== 1) continue;
      // A stationary neighbour straddling the line does not occupy the
      // whole strip back to its lane centre. Respect actual merge plans.
      const parked = !this.freeCollisions && o.speed < 0.5 && o.targetLane === o.lane;
      // A faster follower braking in our current lane should not prevent
      // us from clearing it. Keep reservations for any pass already underway.
      const following = !this.freeCollisions && o.lane === a.lane && o.pendingLane === o.lane &&
        o.targetLane === o.lane && a.s - o.s > a.halfL + o.halfL + .6 &&
        Math.abs(o.lateral - target) > a.halfW + o.halfW + .45;
      if (!following && blocks(o.s, o.lateral, parked ? o.lateral : CHANNEL_X[o.targetLane], o.halfW, o.halfL, o.speed)) return false;
      if (!this.freeCollisions && !tightZipper) {
        // Two cars reaching for the same gap must not both commit.
        const reserved = o.pendingLane !== o.targetLane && (o.s > a.s || (o.s === a.s && o.id < a.id));
        if (reserved && blocks(o.s,o.lateral,CHANNEL_X[o.pendingLane],o.halfW,o.halfL,o.speed)) return false;
        const rearGap = a.s - o.s - a.halfL - o.halfL;
        if (rearGap >= 0 && Math.abs(o.lateral-target) < a.halfW+o.halfW+.35 &&
            rearGap < 1.8 + Math.max(0,o.speed-a.speed)*(wet(this.sky) ? 2.15 : 1.6)) return false;
      }
    }
    const p = this.player;
    if (this.freeCollisions) return !blocks(p.s, p.lateral, p.lateral, p.halfW, p.halfL, p.speed);
    const unsafeMerge = (o: TDObstacle, vl: number) => {
      const ahead = o.s - a.s;
      const projected = o.lateral + clamp(vl * 0.65, -3.7, 3.7);
      const clearance = a.halfW + o.halfW + 0.45;
      const entering = Math.min(o.lateral, projected) < target + clearance &&
        Math.max(o.lateral, projected) > target - clearance;
      // Allow a car to move out of a faster driver's path. Check a longer
      // closing window when merging into the overtaker's lane.
      if (!entering && ahead < 0 && Math.abs(o.lateral - target) > Math.abs(o.lateral - a.lateral)) {
        // A car beside us on the opposite side of the move is already
        // clear. Only protect a follower still overlapping our path.
        return Math.abs(o.lateral - a.lateral) < clearance && -ahead < a.halfL + o.halfL + 0.6;
      }
      if (entering && ahead < 0 && -ahead < a.halfL + o.halfL + 2 + Math.max(0, o.speed - a.speed) * 1.65) return true;
      return blocks(o.s, o.lateral, projected, o.halfW, o.halfL, o.speed);
    };
    if (this.localDriverActive && unsafeMerge(p, p.vLong * Math.sin(p.heading) + p.vLat * Math.cos(p.heading))) return false;
    if (this.externalObstacles.some(o => unsafeMerge(o, o.vl ?? 0))) return false;
    return true;
  }

  private scanAhead(a: TDAgent, lat: number): { clearDist: number; blockerSpeed: number; adjacentCars: number } {
    // Leave steering tolerance at a proposed destination. A line that only
    // just clears the following brake at its exact centre is not a usable pass.
    const margin = this.freeCollisions ? 0.2 : lat === a.lateral ? 0.24 :
      TD_VEHICLE_SPECS[a.kind].isTwoWheeler ? 0.34 : 0.5;
    let clearDist = 64;
    let blockerSpeed = a.baseSpeed;
    let adjacentCars = 0;
    const check = (s: number, olat: number, hw: number, hl: number, spd: number) => {
      const ds = s - a.s;
      if (ds < -5 || ds > 64) return;
      const lg = Math.abs(olat - lat);
      if (ds > -4 && ds < 32 && lg >= a.halfW + hw + 0.14 && lg < 2.55) adjacentCars++;
      if (ds <= 0) return;
      if (lg < a.halfW + hw + margin) {
        const d = Math.max(0, ds - a.halfL - hl);
        if (d < clearDist) {
          clearDist = d;
          blockerSpeed = spd;
        }
      }
    };
    for (let i = this.firstNeighbor; i < this.pastNeighbor; i++) {
      const o = this.agents[i];
      if (o !== a && o.direction === 1) check(o.s, o.lateral, o.halfW, o.halfL, o.speed);
    }
    if (this.localDriverActive || this.freeCollisions) check(this.player.s, this.player.lateral, this.player.halfW, this.player.halfL, this.player.speed);
    for (const o of this.externalObstacles) check(o.s, o.lateral, o.halfW, o.halfL, o.speed);
    return { clearDist, blockerSpeed, adjacentCars };
  }

  /** Authentic Indian NH-48 free-form lane selection: lane-line straddling, undertaking left, shoulder darts & spontaneous weaving */
  private pickCarLane(a: TDAgent, onBridge: boolean, approachingWork: boolean): number | undefined {
    const pers = TD_PERSONALITIES[a.kind];
    if (a.lane === CH_SHOULDER && onBridge) {
      return this.isChannelClear(a, CH_L0, true) ? CH_L0 : undefined;
    }

    const cur = this.scanAhead(a, a.lateral);
    const blocked = a.braking || (cur.clearDist < 48 && cur.blockerSpeed < a.baseSpeed - pers.overtakeTriggerMs);

    // Build realistic Indian candidate slots (autos & compact cars actively straddle white lines!)
    const isCompact = a.kind === 'auto' || a.kind === 'nano' || a.kind === 'swift' || a.kind === 'creta' || a.kind === 'i20';
    let cands: number[];
    if (a.kind === 'auto') {
      cands = [CH_SHOULDER, CH_L0, CH_SPLIT_01, CH_L1, CH_SPLIT_12, CH_L2];
    } else if (isCompact) {
      cands = a.kind === 'i20' || a.kind === 'swift'
        ? [CH_SHOULDER, CH_L0, CH_SPLIT_01, CH_L1, CH_SPLIT_12, CH_L2]
        : [CH_L0, CH_SPLIT_01, CH_L1, CH_SPLIT_12, CH_L2];
    } else if (a.kind === 'fortuner' || a.kind === 'shivneri_bus') {
      cands = [CH_L2, CH_SPLIT_12, CH_L1, CH_L0];
    } else if (a.kind === 'tata_truck' || a.kind === 'pmpml_bus') {
      // Trucks & PMPML buses happily drift into middle & fast lanes too
      cands = [CH_L0, CH_L1, CH_L2];
    } else {
      // Concrete mixer sticks to L0/L1
      cands = [CH_L0, CH_L1];
    }

    // Even when NOT blocked, Indian drivers spontaneously drift across lines to hunt faster gaps or weave!
    if (!blocked) {
      const driftRoll = ((a.id * 53 + Math.floor(a.s * 0.08)) % 100) / 100;
      const restless = a.kind === 'auto' || a.kind === 'i20' || a.kind === 'fortuner' || a.kind === 'creta' || a.kind === 'swift';
      if (restless && driftRoll < 0.34) {
        const nearby = cands.filter(
          (c) => c !== a.lane && Math.abs(CHANNEL_X[c] - a.lateral) <= 4.1
            && !(approachingWork && (c === CH_L2 || c === CH_SPLIT_12))
            && !(c === CH_SHOULDER && onBridge)
        );
        for (const c of nearby) {
          if (this.isChannelClear(a, c, false) && this.scanAhead(a, CHANNEL_X[c]).clearDist > cur.clearDist + 3) {
            return c;
          }
        }
      }
      // Fast SUVs/coaches naturally push toward right fast lanes if open
      if ((a.kind === 'fortuner' || a.kind === 'i20' || a.kind === 'shivneri_bus') && a.lane < CH_L2 && !approachingWork) {
        const step = a.lane === CH_L0 ? CH_SPLIT_01 : a.lane === CH_SPLIT_01 ? CH_L1 : a.lane === CH_L1 ? CH_L2 : CH_L2;
        if (step !== a.lane && this.isChannelClear(a, step, false) && this.scanAhead(a, CHANNEL_X[step]).clearDist > 34) {
          return step;
        }
      }
      return undefined;
    }

    // Blocked: pick ANY nearby lateral slot (including undertaking on the left, shoulder, or straddling a white line!)
    let best: number | undefined;
    let bestGain = 2.0;
    for (const c of cands) {
      if (c === a.lane || c < 0 || c === CH_SERVICE) continue;
      if (approachingWork && (c === CH_L2 || c === CH_SPLIT_12)) continue;
      if (c === CH_SHOULDER && onBridge) continue;
      if (Math.abs(CHANNEL_X[c] - a.lateral) > (a.kind === 'auto' || a.kind === 'i20' ? 4.8 : 4.2)) continue;
      if (!this.isChannelClear(a, c, false)) continue;
      const scan = this.scanAhead(a, CHANNEL_X[c]);
      const splitBonus = (c === CH_SPLIT_01 || c === CH_SPLIT_12) && isCompact ? 3.5 : 0;
      // Don't commit to a pass that ends behind another slower vehicle
      // before this driver can complete a lane change.
      if (!this.freeCollisions && scan.clearDist < 64 &&
          scan.clearDist < 3 + Math.max(0, a.speed - scan.blockerSpeed) * (pers.signalSec + 1.8)) continue;
      // Vary the preferred side by driver and stretch of road, only among
      // safe alternatives. Busy lanes cost more for larger vehicles.
      const preference = ((a.id * 37 + Math.floor(a.s / 170) * 19) % 23 - 11) / 11;
      const bias = this.freeCollisions ? 0 : Math.sign(CHANNEL_X[c]-a.lateral)*preference*4
        - Math.min(3,scan.adjacentCars)*(isCompact ? .8 : 2);
      const gain = bias + (scan.clearDist - cur.clearDist) + (scan.blockerSpeed - cur.blockerSpeed) * 3.8 + splitBonus - Math.abs(CHANNEL_X[c] - a.lateral) * 0.9;
      if (gain > bestGain) {
        bestGain = gain;
        best = c;
      }
    }
    return best;
  }

  private pickBikeOvertake(a: TDAgent, onBridge: boolean, approachingWork: boolean): number | undefined {
    const pers = TD_PERSONALITIES[a.kind];
    const splitAgg = pers.splitAggression ?? 0.8;
    const cur = this.scanAhead(a, a.lateral);
    const blocked = cur.clearDist < 48 && cur.blockerSpeed < a.baseSpeed - pers.overtakeTriggerMs;

    const cands = a.kind === 'activa'
      ? [CH_SHOULDER, CH_L0, CH_SPLIT_01, CH_L1, CH_SPLIT_12]
      : [CH_SHOULDER, CH_L0, CH_SPLIT_01, CH_L1, CH_SPLIT_12, CH_L2];

    // Indian bikes & scooters NEVER dutifully return to lane centers — they happily cruise on split lines
    // and weave spontaneously between open pockets!
    if (!blocked) {
      const whim = ((a.id * 41 + Math.floor(a.s * 0.11)) % 100) / 100;
      if (whim < 0.35) {
        const splits = [CH_SPLIT_01, CH_SPLIT_12, CH_SHOULDER].filter(
          (c) => c !== a.lane
            && !(c === CH_SHOULDER && onBridge)
            && !(approachingWork && c === CH_SPLIT_12)
            && Math.abs(CHANNEL_X[c] - a.lateral) <= 4.4
        );
        for (const ch of splits) {
          if (this.isChannelClear(a, ch, false) && this.scanAhead(a, CHANNEL_X[ch]).clearDist > 26) return ch;
        }
      }
      return undefined;
    }

    let best: number | undefined;
    let bestScore = 2.0;
    for (const ch of cands) {
      if (ch === a.lane) continue;
      if (ch === CH_SHOULDER && onBridge) continue;
      if (approachingWork && (ch === CH_L2 || ch === CH_SPLIT_12)) continue;
      if (Math.abs(CHANNEL_X[ch] - a.lateral) > 5.2) continue;
      if (!this.isChannelClear(a, ch, false)) continue;
      const c = this.scanAhead(a, CHANNEL_X[ch]);
      if (c.clearDist < cur.clearDist + 2 && c.blockerSpeed <= cur.blockerSpeed + 0.8) continue;
      const gapBonus = (ch === CH_SPLIT_01 || ch === CH_SPLIT_12) ? (6 + (c.adjacentCars > 0 ? 14 : 0)) * splitAgg : 0;
      const score = (c.clearDist - cur.clearDist) + (Math.min(a.baseSpeed, c.blockerSpeed) - cur.blockerSpeed) * 4.2 + gapBonus - Math.abs(CHANNEL_X[ch] - a.lateral) * 1.4;
      if (score > bestScore) {
        bestScore = score;
        best = ch;
      }
    }
    return best;
  }
}

import {
  BLOCK, KERB, LANES, ROAD_HALF, STOP, blockOf, hasSignal, lotAt, signalFor, surfaceAt,
} from './CityMap';
import {
  TD_PLAYER_SPECS, TD_VEHICLE_MASS, TD_VEHICLE_SPECS, TDPlayerRideId, TDVehicleKind,
} from '../topdown/TopDownTypes';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
const G = 9.81;

export interface OWInput {
  throttle: boolean;
  brake: boolean;
  handbrake: boolean;
  left: boolean;
  right: boolean;
}

export interface OWPlayer {
  ride: TDPlayerRideId;
  x: number; z: number; y: number;
  /** Heading: forward = (cos h, sin h) in x/z. Increasing h turns right. */
  h: number;
  u: number; // forward body speed
  v: number; // rightward body slip speed
  r: number; // yaw rate
  steer: number; // road-wheel angle
  steerCmd: number;
  lean: number;
  gear: number;
  rpmNorm: number;
  shiftTimer: number;
  reverse: boolean;
  reverseHold: number;
  slip: number;
  braking: boolean;
  halfL: number;
  halfW: number;
  odometer: number;
  cooldown: number;
  shake: number;
}

export interface OWWreck { vx: number; vz: number; r: number; rest: number }

export interface OWCar {
  id: number;
  kind: TDVehicleKind;
  color: number;
  x: number; z: number; h: number;
  speed: number;
  halfL: number; halfW: number; mass: number;
  braking: boolean;
  steer: number;
  /** Straight run: travelling along dir from node toward node + dir. */
  dirX: number; dirZ: number;
  nodeI: number; nodeJ: number; // junction the car is driving toward
  along: number; // signed coordinate along the road axis
  lane: number; // current lane offset to the left of travel
  laneTarget: number;
  /** Turn through a junction as a quadratic Bezier, null on straights. */
  turn: null | { p0x: number; p0z: number; cx: number; cz: number; p1x: number; p1z: number; t: number; len: number; nextDx: number; nextDz: number; lane: number };
  nextDx: number; nextDz: number; nextLane: number;
  stuck: number;
  wreck?: OWWreck;
  blinker: -1 | 0 | 1;
}

export interface OWEvents {
  impact: number; // impact speed m/s, 0 if none
  impactPan: number;
  knocks: number;
  redLight: boolean;
  wall: boolean;
}

const KINDS: Array<[TDVehicleKind, number]> = [
  ['swift', 20], ['nano', 8], ['creta', 11], ['fortuner', 7], ['i20', 5], ['auto', 17],
  ['pulsar', 6], ['activa', 10], ['splendor', 5], ['pmpml_bus', 5], ['tata_truck', 4], ['cement_mixer', 2],
];
const KIND_TOTAL = KINDS.reduce((sum, [, w]) => sum + w, 0);
const PAINTS = [0xeef2f5, 0xb8c1ca, 0x3f4752, 0x183459, 0x8f1d24, 0xa8521b, 0x161b22, 0x174a35];

function pickKind(): TDVehicleKind {
  let r = Math.random() * KIND_TOTAL;
  for (const [kind, w] of KINDS) if ((r -= w) <= 0) return kind;
  return 'swift';
}

const leftX = (dx: number, dz: number) => dz;
const leftZ = (dx: number, _dz: number) => -dx;

export class OpenWorldSim {
  player: OWPlayer;
  cars: OWCar[] = [];
  time = 0;
  trafficTarget = 70;
  /** Junction the player last crossed on red, so one jump counts once. */
  private insideNode = '';
  private nextId = 1;

  constructor(ride: TDPlayerRideId = 'swift') {
    this.player = this.makePlayer(ride);
  }

  private makePlayer(ride: TDPlayerRideId): OWPlayer {
    const spec = TD_VEHICLE_SPECS[TD_PLAYER_SPECS[ride].kind];
    return {
      ride, x: -LANES[0], z: BLOCK * 0.6, y: 0, h: -Math.PI / 2,
      u: 0, v: 0, r: 0, steer: 0, steerCmd: 0, lean: 0,
      gear: 1, rpmNorm: 0.2, shiftTimer: 0, reverse: false, reverseHold: 0, slip: 0, braking: false,
      halfL: spec.length / 2, halfW: spec.width / 2, odometer: 0, cooldown: 0, shake: 0,
    };
  }

  reset(ride: TDPlayerRideId): void {
    this.player = this.makePlayer(ride);
    this.cars = [];
    this.time = 0;
    this.fillTraffic(true);
  }

  /** Put the player back on the nearest road lane, upright and stopped. */
  recover(): void {
    const p = this.player;
    const gx = Math.round(p.x / BLOCK) * BLOCK;
    const gz = Math.round(p.z / BLOCK) * BLOCK;
    const alongZ = Math.abs(p.x - gx) < Math.abs(p.z - gz);
    const fx = Math.cos(p.h);
    const fz = Math.sin(p.h);
    if (alongZ) {
      const dz = fz >= 0 ? 1 : -1;
      p.x = gx + leftX(0, dz) * LANES[0];
      p.h = dz > 0 ? Math.PI / 2 : -Math.PI / 2;
      const nearJ = Math.round(p.z / BLOCK) * BLOCK;
      if (Math.abs(p.z - nearJ) < STOP + 2) p.z = nearJ + dz * (STOP + 3);
    } else {
      const dx = fx >= 0 ? 1 : -1;
      p.z = gz + leftZ(dx, 0) * LANES[0];
      p.h = dx > 0 ? 0 : Math.PI;
      const nearI = Math.round(p.x / BLOCK) * BLOCK;
      if (Math.abs(p.x - nearI) < STOP + 2) p.x = nearI + dx * (STOP + 3);
    }
    p.u = p.v = p.r = 0;
    p.reverse = false;
    for (const c of this.cars) {
      if (Math.hypot(c.x - p.x, c.z - p.z) < 8) c.x = c.z = 1e6; // cleared below
    }
    this.cars = this.cars.filter(c => c.x < 1e5);
  }

  step(dt: number, input: OWInput, active: boolean): OWEvents {
    const ev: OWEvents = { impact: 0, impactPan: 0, knocks: 0, redLight: false, wall: false };
    this.time += dt;
    const p = this.player;
    p.shake = Math.max(0, p.shake - dt * 2.2);
    if (p.cooldown > 0) p.cooldown -= dt;
    if (active) this.stepPlayer(dt, input, ev);
    else {
      p.u = damp(p.u, 0, 3, dt);
      p.v = damp(p.v, 0, 6, dt);
      p.r = damp(p.r, 0, 6, dt);
    }
    this.integratePlayer(dt);
    this.collidePlayerWorld(ev);
    this.checkRedLight(ev);
    this.fillTraffic(false);
    for (const c of this.cars) {
      if (c.wreck) this.stepWreck(c, dt);
      else this.driveCar(c, dt);
    }
    this.collideCars(ev);
    return ev;
  }

  // ---------- Player ----------

  private stepPlayer(dt: number, input: OWInput, ev: OWEvents): void {
    void ev;
    const p = this.player;
    const spec = TD_PLAYER_SPECS[p.ride];
    const bike = spec.drivetrain === 'bike';
    const surface = surfaceAt(p.x, p.z);
    const grip = surface === 'road' ? 1 : surface === 'walk' ? 0.9 : 0.78;
    const handbrake = input.handbrake && Math.abs(p.u) > 2;
    const steerIn = Number(input.right) - Number(input.left);

    // Reverse gear: hold brake at a standstill; throttle at a standstill drives forward again.
    if (!p.reverse) {
      if (input.brake && !input.throttle && Math.abs(p.u) < 0.4) {
        p.reverseHold += dt;
        if (p.reverseHold > 0.35) { p.reverse = true; p.u = Math.min(0, p.u); }
      } else p.reverseHold = 0;
    } else if (input.throttle && !input.brake && p.u > -0.4) {
      p.reverse = false;
      p.reverseHold = 0;
      p.u = Math.max(0, p.u);
    }

    p.steerCmd = damp(p.steerCmd, steerIn, steerIn ? (bike ? 6 : 5.5) : 12, dt);
    if (p.shiftTimer > 0) p.shiftTimer -= dt;
    const maxSpeed = spec.maxSpeedKmh / 3.6;
    const sub = 2;
    const h = dt / sub;
    let slip = 0;
    for (let k = 0; k < sub; k++) {
      const kmh = Math.abs(p.u) * 3.6;
      const gears = spec.gearTopKmh;
      let gear = gears.findIndex(top => kmh < top) + 1;
      if (gear <= 0) gear = gears.length;
      if (gear > p.gear) { p.gear = gear; p.shiftTimer = bike ? 0.08 : 0.11; }
      else if (gear < p.gear && kmh < gears[gear - 1] - 7) p.gear = gear;
      const prevTop = p.gear > 1 ? gears[p.gear - 2] : 0;
      const frac = clamp((kmh - prevTop) / Math.max(12, gears[p.gear - 1] - prevTop), 0, 1);
      p.rpmNorm = damp(p.rpmNorm, p.reverse ? 0.2 + clamp(-p.u / 6.7, 0, 1) * 0.55
        : clamp(0.2 + frac * 0.76 + (input.throttle ? 0.04 : -0.04), 0.16, 0.99), 14, h);

      const rolling = (surface === 'road' ? 0.26 : surface === 'walk' ? 0.4 : 0.9);
      const aero = spec.aeroDrag * p.u * Math.abs(p.u);
      let a = 0;
      if (p.reverse) {
        const revMax = (bike ? 7 : 24) / 3.6;
        const drag = Math.sign(p.u) * rolling + aero;
        if (input.brake && !input.throttle) a = -(bike ? 1.4 : 3.4) * grip * clamp(1 + p.u / revMax, 0, 1) - drag;
        else if (input.throttle) a = p.u < 0 ? spec.brakeDecel * grip : 0;
        else a = -drag;
      } else if (input.brake) {
        a = -(spec.brakeDecel * grip + aero + rolling);
      } else if (handbrake && !bike) {
        a = -(spec.brakeDecel * 0.45 * grip + aero + rolling);
      } else if (input.throttle) {
        const gearMult = [1.0, 0.84, 0.72, 0.62, 0.54, 0.48][p.gear - 1] ?? 0.48;
        const taper = clamp(1 - Math.pow(clamp(p.u / maxSpeed, 0, 1.08), 3.2), 0, 1);
        const drive = spec.engineAccel * gearMult * (0.72 + 0.32 * Math.sin(frac * Math.PI * 0.88 + 0.2)) *
          (p.shiftTimer > 0 ? 0.25 : 1) * taper;
        a = Math.min(drive, spec.tireGrip * G * grip * 0.9) - aero - rolling * 0.4;
      } else {
        a = -(aero + rolling + 0.55);
      }

      const L = spec.wheelbase;
      const lf = L * 0.47;
      const lr = L * 0.53;
      const speed = Math.abs(p.u);
      const maxSteer = (bike ? 0.5 : 0.6) / (1 + Math.pow(speed / 18, 1.5) * 1.1);
      p.steer = damp(p.steer, p.steerCmd * maxSteer, 14, h);

      if (p.reverse) {
        p.u = clamp(p.u + a * h, -(bike ? 7 : 24) / 3.6, 0);
      } else {
        p.u = clamp(p.u + (a + p.v * p.r) * h, 0, maxSpeed);
      }

      // Kinematic yaw at parking speeds, tyre-force model above it, blended between.
      const kin = (p.u * Math.tan(p.steer)) / L;
      const blend = p.reverse ? 0 : clamp((speed - 2) / 4, 0, 1);
      if (blend > 0) {
        const uS = Math.max(speed, 3);
        const longUse = clamp(Math.abs(a) / (spec.tireGrip * G), 0, 0.9);
        const muF = spec.tireGrip * grip * Math.sqrt(Math.max(0.3, 1 - (input.brake ? longUse * 0.72 : longUse * 0.4) ** 2));
        const muR = spec.tireGrip * grip * Math.sqrt(Math.max(0.2, 1 - (input.brake ? longUse * 0.45 : longUse * 0.5) ** 2)) *
          (handbrake ? 0.42 : 1);
        const wt = clamp((-a / G) * 0.11, -0.15, 0.18);
        const aF = Math.atan2(p.v + lf * p.r, uS) - p.steer;
        const aR = Math.atan2(p.v - lr * p.r, uS);
        const fyF = -muF * G * (0.52 + wt) * Math.tanh(spec.frontStiffness * aF);
        const fyR = -muR * G * (0.48 - wt) * Math.tanh(spec.rearStiffness * aR);
        const iz = 0.28 * L * L;
        const vDot = fyF + fyR - p.u * p.r;
        const rDot = (lf * fyF - lr * fyR) / iz - p.r * (handbrake ? 0.6 : 1.6);
        const rDyn = clamp(p.r + rDot * h, -2.4, 2.4);
        p.r = rDyn * blend + kin * (1 - blend);
        p.v = clamp(p.v + vDot * h, -12, 12) * blend;
        // Gentle stability assist: bleed slide when no steering and no handbrake.
        if (!steerIn && !handbrake) { p.v = damp(p.v, 0, 1.6, h); p.r = damp(p.r, 0, 2.2, h); }
        p.u = Math.max(p.reverse ? -99 : 0, p.u - Math.abs(p.v) * 0.18 * h);
        slip = Math.max(slip, clamp((Math.max(Math.abs(aF), Math.abs(aR)) - 0.1) * 3.2 + (handbrake ? 0.6 : 0), 0, 1));
      } else {
        p.r = kin;
        p.v = damp(p.v, 0, 14, h);
      }
      if (bike) p.v *= 0.6;
    }
    p.slip = damp(p.slip, slip, 12, dt);
    p.braking = !p.reverse ? (input.brake || handbrake) && p.u > 1 : input.throttle && p.u < -0.5;
    p.lean = bike ? damp(p.lean, clamp(Math.atan((p.u * p.r) / G), -0.7, 0.7), 10, dt) : 0;
  }

  private integratePlayer(dt: number): void {
    const p = this.player;
    const c = Math.cos(p.h);
    const s = Math.sin(p.h);
    const vx = p.u * c - p.v * s;
    const vz = p.u * s + p.v * c;
    p.x += vx * dt;
    p.z += vz * dt;
    p.h += p.r * dt;
    if (p.h > Math.PI) p.h -= 2 * Math.PI;
    if (p.h < -Math.PI) p.h += 2 * Math.PI;
    p.odometer += Math.hypot(vx, vz) * dt;
    const onKerb = surfaceAt(p.x, p.z) !== 'road';
    p.y = damp(p.y, onKerb ? KERB : 0, 18, dt);
  }

  /** World velocity of the player. */
  private playerVel(): [number, number] {
    const p = this.player;
    const c = Math.cos(p.h);
    const s = Math.sin(p.h);
    return [p.u * c - p.v * s, p.u * s + p.v * c];
  }

  private setPlayerVel(vx: number, vz: number): void {
    const p = this.player;
    const c = Math.cos(p.h);
    const s = Math.sin(p.h);
    const u = vx * c + vz * s;
    p.u = p.reverse ? Math.min(0, u) : Math.max(0, u);
    p.v = clamp(-vx * s + vz * c, -12, 12);
  }

  /** Buildings and tree trunks are solid. Car footprint = 3 circles along its length. */
  private collidePlayerWorld(ev: OWEvents): void {
    const p = this.player;
    const fx = Math.cos(p.h);
    const fz = Math.sin(p.h);
    const rad = p.halfW + 0.05;
    const span = Math.max(0, p.halfL - rad);
    const lot = lotAt(blockOf(p.x), blockOf(p.z));
    for (const k of [-1, 0, 1]) {
      const cx = p.x + fx * span * k;
      const cz = p.z + fz * span * k;
      let nx = 0;
      let nz = 0;
      let pen = 0;
      for (const b of lot.buildings) {
        const qx = clamp(cx, b.x - b.w / 2, b.x + b.w / 2);
        const qz = clamp(cz, b.z - b.d / 2, b.z + b.d / 2);
        let dx = cx - qx;
        let dz = cz - qz;
        let d = Math.hypot(dx, dz);
        if (d >= rad) continue;
        if (d < 1e-4) {
          // Centre inside the box: push out along the shallowest face.
          const ox = b.w / 2 - Math.abs(cx - b.x);
          const oz = b.d / 2 - Math.abs(cz - b.z);
          if (ox < oz) { dx = Math.sign(cx - b.x) || 1; dz = 0; d = -ox; }
          else { dx = 0; dz = Math.sign(cz - b.z) || 1; d = -oz; }
        } else { dx /= d; dz /= d; }
        if (rad - d > pen) { pen = rad - d; nx = dx; nz = dz; }
      }
      for (const t of lot.trees) {
        const dx = cx - t.x;
        const dz = cz - t.z;
        const d = Math.hypot(dx, dz);
        const rr = rad + 0.35 * t.scale;
        if (d >= rr || d < 1e-4) continue;
        if (rr - d > pen) { pen = rr - d; nx = dx / d; nz = dz / d; }
      }
      if (pen <= 0) continue;
      p.x += nx * pen;
      p.z += nz * pen;
      const [vx, vz] = this.playerVel();
      const vn = vx * nx + vz * nz;
      if (vn < 0) {
        const e = 0.18;
        let nvx = vx - (1 + e) * vn * nx;
        let nvz = vz - (1 + e) * vn * nz;
        nvx *= 0.88;
        nvz *= 0.88;
        this.setPlayerVel(nvx, nvz);
        // Off-centre contact spins the car (glancing blows at the nose or tail).
        const rx = cx - p.x;
        const rz = cz - p.z;
        p.r = clamp(p.r + (rx * nz - rz * nx) * -vn * 0.06, -3, 3);
        if (-vn > ev.impact) {
          ev.impact = -vn;
          ev.wall = true;
          ev.impactPan = clamp(-(nx * -Math.sin(p.h) + nz * Math.cos(p.h)), -1, 1);
        }
        if (-vn > 2) p.shake = Math.min(1, p.shake + -vn * 0.05);
      }
    }
  }

  private checkRedLight(ev: OWEvents): void {
    // Judged on the frame the car enters the junction box, like a real signal camera.
    const p = this.player;
    const i = Math.round(p.x / BLOCK);
    const j = Math.round(p.z / BLOCK);
    const dx = p.x - i * BLOCK;
    const dz = p.z - j * BLOCK;
    if (Math.abs(dx) > ROAD_HALF || Math.abs(dz) > ROAD_HALF) { this.insideNode = ''; return; }
    const key = i + ',' + j;
    if (key === this.insideNode) return;
    this.insideNode = key;
    const alongX = Math.abs(Math.cos(p.h)) > Math.abs(Math.sin(p.h));
    if (p.u > 4 && hasSignal(i, j) && signalFor(i, j, alongX, this.time) === 'red') ev.redLight = true;
  }

  // ---------- Traffic ----------

  private fillTraffic(initial: boolean): void {
    const p = this.player;
    this.cars = this.cars.filter(c => {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > 330) return false;
      if (c.wreck && c.wreck.rest > 9 && d > 45) return false;
      if (c.stuck > 25 && d > 70) return false;
      return true;
    });
    let tries = initial ? 400 : 6;
    while (this.cars.length < this.trafficTarget && tries-- > 0) this.spawnCar(initial ? 25 : 140, 300);
  }

  private spawnCar(minD: number, maxD: number): void {
    const p = this.player;
    const ang = Math.random() * Math.PI * 2;
    const dist = minD + Math.random() * (maxD - minD);
    const tx = p.x + Math.cos(ang) * dist;
    const tz = p.z + Math.sin(ang) * dist;
    const alongX = Math.random() < 0.5;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const dirX = alongX ? dir : 0;
    const dirZ = alongX ? 0 : dir;
    const lineI = Math.round(tx / BLOCK);
    const lineJ = Math.round(tz / BLOCK);
    const lane = Math.random() < 0.6 ? LANES[0] : LANES[1];
    let x: number;
    let z: number;
    let along: number;
    if (alongX) {
      along = tx;
      const rel = along - Math.round(along / BLOCK) * BLOCK;
      if (Math.abs(rel) < STOP + 2) return;
      x = along;
      z = lineJ * BLOCK + leftZ(dirX, 0) * lane;
    } else {
      along = tz;
      const rel = along - Math.round(along / BLOCK) * BLOCK;
      if (Math.abs(rel) < STOP + 2) return;
      z = along;
      x = lineI * BLOCK + leftX(0, dirZ) * lane;
    }
    if (Math.hypot(x - p.x, z - p.z) < minD) return;
    for (const c of this.cars) if (Math.hypot(c.x - x, c.z - z) < 12) return;
    const kind = pickKind();
    const spec = TD_VEHICLE_SPECS[kind];
    const nodeAlong = dir > 0 ? Math.ceil(along / BLOCK) : Math.floor(along / BLOCK);
    const car: OWCar = {
      id: this.nextId++, kind,
      color: kind === 'auto' ? 0x1f7a3a : PAINTS[Math.floor(Math.random() * PAINTS.length)],
      x, z, h: Math.atan2(dirZ, dirX), speed: 6 + Math.random() * 4,
      halfL: spec.length / 2, halfW: spec.width / 2, mass: TD_VEHICLE_MASS[kind],
      braking: false, steer: 0,
      dirX, dirZ,
      nodeI: alongX ? nodeAlong : lineI,
      nodeJ: alongX ? lineJ : nodeAlong,
      along, lane, laneTarget: lane, turn: null,
      nextDx: dirX, nextDz: dirZ, nextLane: lane,
      stuck: 0, blinker: 0,
    };
    this.planTurn(car);
    this.cars.push(car);
  }

  /** Choose what to do at the next junction: mostly straight, sometimes left or right. */
  private planTurn(c: OWCar): void {
    const r = Math.random();
    // Left of (dx,dz) is (dz,-dx); right is (-dz,dx).
    if (r < 0.58) { c.nextDx = c.dirX; c.nextDz = c.dirZ; c.nextLane = c.lane; c.blinker = 0; }
    else if (r < 0.8) { c.nextDx = c.dirZ; c.nextDz = -c.dirX; c.nextLane = LANES[0]; c.blinker = -1; }
    else { c.nextDx = -c.dirZ; c.nextDz = c.dirX; c.nextLane = LANES[1]; c.blinker = 1; }
    // Turning right from the median lane, left from the kerb lane.
    if (c.blinker === 1) c.laneTarget = LANES[1];
    else if (c.blinker === -1) c.laneTarget = LANES[0];
  }

  private cruise(c: OWCar): number {
    const spec = TD_VEHICLE_SPECS[c.kind];
    const base = spec.isHeavy ? 10.5 : c.kind === 'auto' ? 10 : spec.isTwoWheeler ? 13 : 13.5;
    return base * (0.85 + (c.id % 7) * 0.05) * (c.lane === LANES[1] ? 1.12 : 1);
  }

  private driveCar(c: OWCar, dt: number): void {
    const spec = TD_VEHICLE_SPECS[c.kind];
    let target = this.cruise(c);
    const fx = Math.cos(c.h);
    const fz = Math.sin(c.h);

    if (!c.turn) {
      // Distance from the car to its stop line.
      const nodeAlong = c.dirX ? c.nodeI * BLOCK : c.nodeJ * BLOCK;
      const dir = c.dirX || c.dirZ;
      const toStop = (nodeAlong - c.along) * dir - STOP;
      const turnSpeed = c.blinker === 0 ? target : c.blinker === -1 ? 5.5 : 6.5;
      target = Math.min(target, Math.sqrt(turnSpeed * turnSpeed + 2 * 2.6 * Math.max(0, toStop)));
      // Signals: red or late amber means stop at the line. Free left turn is allowed on red.
      const light = signalFor(c.nodeI, c.nodeJ, c.dirX !== 0, this.time);
      const mustStop = c.blinker !== -1 && (light === 'red' || (light === 'amber' && toStop > c.speed * 1.2));
      if (mustStop && toStop > -0.5) target = Math.min(target, Math.max(0, (toStop - 0.5) * 0.9));
      // Unsignalled junction: slow and check for crossing traffic.
      if (!hasSignal(c.nodeI, c.nodeJ) && toStop < 14 && toStop > -1) {
        target = Math.min(target, 7);
        if (this.crossTrafficNear(c)) target = Math.min(target, Math.max(0, toStop - 0.5));
      }
      // Move toward the planned lane.
      c.lane = damp(c.lane, c.laneTarget, 1.3, dt);
      if (toStop <= 0) this.enterTurn(c);
    }

    // Car-following against everything in front: traffic, wrecks and the player.
    const lead = this.gapAhead(c, fx, fz);
    if (lead.gap < 60) {
      const want = lead.speed + (lead.gap - 3 - c.speed * 0.7) * 0.7;
      target = Math.min(target, Math.max(0, want));
      // Blocked by something stopped: try the other lane on a straight.
      if (!c.turn && lead.speed < 1 && lead.gap < 14 && c.speed < 1.5) {
        c.stuck += dt;
        if (c.stuck > 2.5 && c.blinker === 0) {
          const other = c.laneTarget === LANES[0] ? LANES[1] : LANES[0];
          if (this.laneClear(c, other)) { c.laneTarget = other; c.stuck = 0; }
        }
      }
    }
    if (c.speed > 1) c.stuck = Math.max(0, c.stuck - dt);
    else c.stuck += dt * 0.5;

    const accel = spec.isHeavy ? 1.4 : spec.isTwoWheeler ? 2.8 : 2.2;
    const brake = 6.5;
    c.braking = target < c.speed - 0.4;
    c.speed = target > c.speed ? Math.min(target, c.speed + accel * dt) : Math.max(target, c.speed - brake * dt);

    if (c.turn) this.followTurn(c, dt);
    else {
      c.along += (c.dirX || c.dirZ) * c.speed * dt;
      const lineX = c.dirX ? 0 : c.nodeI * BLOCK;
      const lineZ = c.dirX ? c.nodeJ * BLOCK : 0;
      const lx = leftX(c.dirX, c.dirZ);
      const lz = leftZ(c.dirX, c.dirZ);
      const nx = c.dirX ? c.along : lineX + lx * c.lane;
      const nz = c.dirX ? lineZ + lz * c.lane : c.along;
      const movedLat = Math.hypot(nx - c.x, nz - c.z);
      const desiredH = Math.atan2(c.dirZ, c.dirX);
      // Small heading cue while drifting lanes.
      const latRate = (c.lane - c.laneTarget) !== 0 ? (c.laneTarget - c.lane) * 1.3 : 0;
      c.x = nx;
      c.z = nz;
      c.h = desiredH + Math.atan2(-latRate, Math.max(2, c.speed)) * 0.9;
      c.steer = damp(c.steer, 0, 6, dt);
      void movedLat;
    }
  }

  private laneClear(c: OWCar, lane: number): boolean {
    const lx = leftX(c.dirX, c.dirZ);
    const lz = leftZ(c.dirX, c.dirZ);
    const px = c.x + lx * (lane - c.lane);
    const pz = c.z + lz * (lane - c.lane);
    for (const o of this.cars) {
      if (o === c) continue;
      if (Math.hypot(o.x - px, o.z - pz) < c.halfL + o.halfL + 4) return false;
    }
    const p = this.player;
    return Math.hypot(p.x - px, p.z - pz) > c.halfL + p.halfL + 4;
  }

  private crossTrafficNear(c: OWCar): boolean {
    const cx = c.nodeI * BLOCK;
    const cz = c.nodeJ * BLOCK;
    const check = (x: number, z: number, vx: number, vz: number) => {
      // Something on the crossing road within 22 m of the junction and heading into it.
      const dx = x - cx;
      const dz = z - cz;
      const crossing = c.dirX ? Math.abs(dx) < ROAD_HALF + 1 && Math.abs(dz) < 22 && dz * vz < 0
        : Math.abs(dz) < ROAD_HALF + 1 && Math.abs(dx) < 22 && dx * vx < 0;
      return crossing && Math.hypot(vx, vz) > 1;
    };
    for (const o of this.cars) {
      if (o === c || o.wreck) continue;
      if (check(o.x, o.z, Math.cos(o.h) * o.speed, Math.sin(o.h) * o.speed)) return c.id > o.id;
    }
    const [pvx, pvz] = this.playerVel();
    return check(this.player.x, this.player.z, pvx, pvz);
  }

  private gapAhead(c: OWCar, fx: number, fz: number): { gap: number; speed: number } {
    let gap = 99;
    let speed = 0;
    const rx = -fz;
    const rz = fx;
    const test = (x: number, z: number, hl: number, hw: number, h: number, sp: number) => {
      const dx = x - c.x;
      const dz = z - c.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > 60) return;
      const side = Math.abs(dx * rx + dz * rz);
      // Look slightly wider while turning so cars do not cut into each other.
      if (side > c.halfW + hw + (c.turn ? 1.4 : 0.7)) return;
      const along = Math.abs(Math.cos(h - c.h)) * hl + Math.abs(Math.sin(h - c.h)) * hw;
      const g = ahead - c.halfL - along;
      if (g < gap) { gap = g; speed = Math.max(0, sp * Math.cos(h - c.h)); }
    };
    for (const o of this.cars) {
      if (o === c) continue;
      if (Math.abs(o.x - c.x) > 62 || Math.abs(o.z - c.z) > 62) continue;
      const sp = o.wreck ? 0 : o.speed;
      test(o.x, o.z, o.halfL, o.halfW, o.h, sp);
    }
    const p = this.player;
    test(p.x, p.z, p.halfL, p.halfW, p.h, Math.max(0, p.u));
    return { gap, speed };
  }

  private enterTurn(c: OWCar): void {
    const nx = c.nodeI * BLOCK;
    const nz = c.nodeJ * BLOCK;
    const l1x = leftX(c.dirX, c.dirZ);
    const l1z = leftZ(c.dirX, c.dirZ);
    const l2x = leftX(c.nextDx, c.nextDz);
    const l2z = leftZ(c.nextDx, c.nextDz);
    const p0x = c.x;
    const p0z = c.z;
    const p1x = nx + c.nextDx * STOP + l2x * c.nextLane;
    const p1z = nz + c.nextDz * STOP + l2z * c.nextLane;
    let cx: number;
    let cz: number;
    if (c.nextDx === c.dirX && c.nextDz === c.dirZ) {
      cx = (p0x + p1x) / 2;
      cz = (p0z + p1z) / 2;
    } else {
      cx = nx + l1x * c.lane + l2x * c.nextLane;
      cz = nz + l1z * c.lane + l2z * c.nextLane;
    }
    const len = Math.hypot(cx - p0x, cz - p0z) + Math.hypot(p1x - cx, p1z - cz);
    c.turn = { p0x, p0z, cx, cz, p1x, p1z, t: 0, len: Math.max(1, len * 0.92), nextDx: c.nextDx, nextDz: c.nextDz, lane: c.nextLane };
  }

  private followTurn(c: OWCar, dt: number): void {
    const t = c.turn!;
    t.t = Math.min(1, t.t + (c.speed * dt) / t.len);
    const u = t.t;
    const a = (1 - u) * (1 - u);
    const b = 2 * (1 - u) * u;
    const d = u * u;
    const x = a * t.p0x + b * t.cx + d * t.p1x;
    const z = a * t.p0z + b * t.cz + d * t.p1z;
    const tx = 2 * (1 - u) * (t.cx - t.p0x) + 2 * u * (t.p1x - t.cx);
    const tz = 2 * (1 - u) * (t.cz - t.p0z) + 2 * u * (t.p1z - t.cz);
    const newH = Math.atan2(tz, tx);
    let dh = newH - c.h;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    c.steer = damp(c.steer, clamp(dh / Math.max(dt, 1e-3) * 0.12, -0.5, 0.5), 8, dt);
    c.x = x;
    c.z = z;
    c.h = newH;
    if (t.t >= 1) {
      c.dirX = t.nextDx;
      c.dirZ = t.nextDz;
      c.lane = c.laneTarget = t.lane;
      c.nodeI += c.dirX;
      c.nodeJ += c.dirZ;
      c.along = c.dirX ? c.x : c.z;
      c.turn = null;
      c.blinker = 0;
      this.planTurn(c);
    }
  }

  // ---------- Crashes ----------

  private knock(c: OWCar, vx: number, vz: number, spin: number): void {
    if (!c.wreck) c.wreck = { vx: 0, vz: 0, r: 0, rest: 0 };
    c.wreck.vx = vx;
    c.wreck.vz = vz;
    c.wreck.r = clamp(c.wreck.r + spin, -5, 5);
    c.wreck.rest = 0;
    c.turn = null;
    c.braking = true;
    c.blinker = 0;
  }

  private carVel(c: OWCar): [number, number] {
    if (c.wreck) return [c.wreck.vx, c.wreck.vz];
    return [Math.cos(c.h) * c.speed, Math.sin(c.h) * c.speed];
  }

  private stepWreck(c: OWCar, dt: number): void {
    const w = c.wreck!;
    const v = Math.hypot(w.vx, w.vz);
    const fric = 6 * dt;
    if (v > fric) { w.vx -= (w.vx / v) * fric; w.vz -= (w.vz / v) * fric; }
    else { w.vx = w.vz = 0; }
    w.r = damp(w.r, 0, 2.4, dt);
    c.x += w.vx * dt;
    c.z += w.vz * dt;
    c.h += w.r * dt;
    c.speed = Math.hypot(w.vx, w.vz);
    // Wrecks stop against buildings too.
    const lot = lotAt(blockOf(c.x), blockOf(c.z));
    for (const b of lot.buildings) {
      const qx = clamp(c.x, b.x - b.w / 2, b.x + b.w / 2);
      const qz = clamp(c.z, b.z - b.d / 2, b.z + b.d / 2);
      const d = Math.hypot(c.x - qx, c.z - qz);
      if (d < c.halfW && d > 1e-4) {
        const nx = (c.x - qx) / d;
        const nz = (c.z - qz) / d;
        c.x += nx * (c.halfW - d);
        c.z += nz * (c.halfW - d);
        const vn = w.vx * nx + w.vz * nz;
        if (vn < 0) { w.vx -= 1.3 * vn * nx; w.vz -= 1.3 * vn * nz; }
      }
    }
    if (c.speed < 0.2 && Math.abs(w.r) < 0.1) w.rest += dt;
  }

  /** Oriented-box overlap on the x/z plane. Returns penetration depth and normal (from a to b). */
  private obb(ax: number, az: number, ah: number, aL: number, aW: number,
    bx: number, bz: number, bh: number, bL: number, bW: number): null | { depth: number; nx: number; nz: number } {
    const axes = [ah, ah + Math.PI / 2, bh, bh + Math.PI / 2];
    let best = Infinity;
    let nx = 0;
    let nz = 0;
    const dx = bx - ax;
    const dz = bz - az;
    for (const ang of axes) {
      const ux = Math.cos(ang);
      const uz = Math.sin(ang);
      const ra = aL * Math.abs(Math.cos(ah - ang)) + aW * Math.abs(Math.sin(ah - ang));
      const rb = bL * Math.abs(Math.cos(bh - ang)) + bW * Math.abs(Math.sin(bh - ang));
      const dist = dx * ux + dz * uz;
      const overlap = ra + rb - Math.abs(dist);
      if (overlap <= 0) return null;
      if (overlap < best) {
        best = overlap;
        const s = dist >= 0 ? 1 : -1;
        nx = ux * s;
        nz = uz * s;
      }
    }
    return { depth: best, nx, nz };
  }

  private collideCars(ev: OWEvents): void {
    const p = this.player;
    const pm = TD_PLAYER_SPECS[p.ride].massKg;
    for (const c of this.cars) {
      if (Math.abs(c.x - p.x) > 20 || Math.abs(c.z - p.z) > 20) continue;
      const hit = this.obb(p.x, p.z, p.h, p.halfL, p.halfW, c.x, c.z, c.h, c.halfL, c.halfW);
      if (!hit) continue;
      const ip = 1 / pm;
      const ic = 1 / c.mass;
      const share = ip / (ip + ic);
      p.x -= hit.nx * hit.depth * share;
      p.z -= hit.nz * hit.depth * share;
      c.x += hit.nx * hit.depth * (1 - share);
      c.z += hit.nz * hit.depth * (1 - share);
      const [pvx, pvz] = this.playerVel();
      const [cvx, cvz] = this.carVel(c);
      const closing = (pvx - cvx) * hit.nx + (pvz - cvz) * hit.nz;
      if (closing <= 0) continue;
      const j = 1.2 * closing / (ip + ic);
      this.setPlayerVel(pvx - j * ip * hit.nx, pvz - j * ip * hit.nz);
      const ncx = cvx + j * ic * hit.nx;
      const ncz = cvz + j * ic * hit.nz;
      const dv = j * ic;
      // Torque from where the hit lands on the struck vehicle.
      const rx = (p.x - c.x) * 0.5;
      const rz = (p.z - c.z) * 0.5;
      const inertia = c.mass * (4 * c.halfL * c.halfL + 4 * c.halfW * c.halfW) / 12;
      const spin = (rx * hit.nz * j - rz * hit.nx * j) / inertia;
      const spec = TD_VEHICLE_SPECS[c.kind];
      const threshold = spec.isTwoWheeler ? 1.2 : spec.isHeavy ? 3 : 2.4;
      if (c.wreck || dv > threshold) {
        if (!c.wreck) ev.knocks++;
        this.knock(c, ncx, ncz, spin);
      } else {
        c.speed = Math.max(0, ncx * Math.cos(c.h) + ncz * Math.sin(c.h));
      }
      // Player yaw kick and feedback.
      p.r = clamp(p.r - spin * (c.mass / pm) * 0.25, -3, 3);
      if (closing > ev.impact) {
        ev.impact = closing;
        ev.impactPan = clamp(hit.nx * -Math.sin(p.h) + hit.nz * Math.cos(p.h), -1, 1);
      }
      p.shake = Math.min(1, p.shake + closing * 0.04);
    }
    // Traffic against traffic: separate overlaps; anything hit by a wreck gets knocked.
    for (let a = 0; a < this.cars.length; a++) {
      const A = this.cars[a];
      for (let b = a + 1; b < this.cars.length; b++) {
        const B = this.cars[b];
        if (Math.abs(A.x - B.x) > 16 || Math.abs(A.z - B.z) > 16) continue;
        if (!A.wreck && !B.wreck) {
          // Live traffic only overlaps in a junction squeeze: nudge apart without knocking.
          const hit = this.obb(A.x, A.z, A.h, A.halfL, A.halfW, B.x, B.z, B.h, B.halfL, B.halfW);
          if (hit && hit.depth > 0.05) {
            const lower = A.id > B.id ? A : B;
            lower.speed = Math.min(lower.speed, 0.5);
          }
          continue;
        }
        const hit = this.obb(A.x, A.z, A.h, A.halfL, A.halfW, B.x, B.z, B.h, B.halfL, B.halfW);
        if (!hit) continue;
        const ia = 1 / A.mass;
        const ib = 1 / B.mass;
        const share = ia / (ia + ib);
        A.x -= hit.nx * hit.depth * share;
        A.z -= hit.nz * hit.depth * share;
        B.x += hit.nx * hit.depth * (1 - share);
        B.z += hit.nz * hit.depth * (1 - share);
        const [avx, avz] = this.carVel(A);
        const [bvx, bvz] = this.carVel(B);
        const closing = (avx - bvx) * hit.nx + (avz - bvz) * hit.nz;
        if (closing <= 0.3) continue;
        const j = 1.2 * closing / (ia + ib);
        this.knock(A, avx - j * ia * hit.nx, avz - j * ia * hit.nz, (Math.random() - 0.5) * closing * 0.2);
        this.knock(B, bvx + j * ib * hit.nx, bvz + j * ib * hit.nz, (Math.random() - 0.5) * closing * 0.2);
      }
    }
  }

  /** Nearest junction signal state for the HUD, if the player is approaching one. */
  upcomingSignal(): { signal: 'green' | 'amber' | 'red'; dist: number } | null {
    const p = this.player;
    const fx = Math.cos(p.h);
    const fz = Math.sin(p.h);
    const alongX = Math.abs(fx) > Math.abs(fz);
    const i = alongX ? (fx > 0 ? Math.ceil((p.x + STOP) / BLOCK) : Math.floor((p.x - STOP) / BLOCK)) : Math.round(p.x / BLOCK);
    const j = alongX ? Math.round(p.z / BLOCK) : (fz > 0 ? Math.ceil((p.z + STOP) / BLOCK) : Math.floor((p.z - STOP) / BLOCK));
    if (!hasSignal(i, j)) return null;
    const dist = Math.hypot(i * BLOCK - p.x, j * BLOCK - p.z) - STOP;
    if (dist > 70 || dist < -2) return null;
    return { signal: signalFor(i, j, alongX, this.time), dist: Math.max(0, dist) };
  }
}

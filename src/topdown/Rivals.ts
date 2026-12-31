import { PHOTO_LIMIT_MS } from './Highlights';
import { cornerSpeed } from './RoadSections';
import { wet } from './Courses';
import type { Drive2DSim } from './Drive2DSim';
import { contact, type Body, type Kick } from './HighwayContact';
import type { Racer, Pose } from './LanProtocol';
import { TD_FORWARD_LANES as lanes, TD_METRO_WORK_END, TD_METRO_WORK_START, TD_PLAYER_SPECS, TD_VEHICLE_SPECS, type TDPlayerRideId } from './TopDownTypes';

const grid: readonly Driver[] = [
  { name: 'Mira', ride: 'i20', pace: 41, gap: .56, patience: .62, lane: 2 },
  { name: 'Dev', ride: 'fortuner', pace: 35, gap: 1.01, patience: 1.3, lane: 0 },
  { name: 'Adi', ride: 'swift', pace: 37, gap: .79, patience: .85, lane: 1 },
];
export interface Driver { name: string; ride: TDPlayerRideId; pace: number; gap: number; patience: number; lane: number }
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export class Rivals {
  readonly cars;
  constructor(field = grid, start = (driver: Driver, i: number) => ({ s: i === 2 ? 9 : 16, lateral: lanes[driver.lane], speed: 15 })) {
    this.cars = field.map((driver, i) => this.enter(driver, i, start(driver, i)));
  }
  private enter(driver: Driver, i: number, start: { s: number; lateral: number; speed: number }) {
    const spec = TD_PLAYER_SPECS[driver.ride], size = TD_VEHICLE_SPECS[spec.kind];
    const pose: Pose = { ...start, heading: 0, steeringAngle: 0, wheelPhase: 0, braking: false };
    const racer: Racer = { name: driver.name, ride: driver.ride, number: i + 1, status: 'racing', host: false, ready: true, pose };
    const body: Body = { ...pose, vs: pose.speed, vl: 0, mass: spec.massKg, halfW: size.width * .46, halfL: size.length * .47 };
    return { driver, body, racer, pose, target: driver.lane, delay: 0, stun: 0 };
  }
  /** Cars in the race, the player's included. */
  get size() { return this.cars.length + 1; }
  get positionOrder() { return [...this.cars].sort((a,b) => (a.racer.timeMs ?? Infinity) - (b.racer.timeMs ?? Infinity) || b.body.s - a.body.s); }
  place(s: number) { return 1 + this.cars.filter(c => c.racer.timeMs !== undefined || c.body.s > s).length; }

  finishOrder(sim: Drive2DSim, elapsed: number, crossing: number): Racer[] {
    // Let a close second cross after the player leaves the road. No extra
    // racing time, rewards or inputs are applied to the player's run.
    for (let i = 1; i <= Math.ceil(PHOTO_LIMIT_MS * .06); i++) {
      if (this.cars.some(c => c.racer.timeMs !== undefined)) break;
      if (!this.cars.some(c => sim.roadLength - c.body.s < 15)) break;
      this.step(sim, 1/60, elapsed + i/60, true);
    }
    const you: Racer = { number: this.size, name: 'You', ride: sim.spec.id, kind: sim.player.kind,
      host: false, ready: true, status: 'finished', timeMs: Math.round(crossing * 1000), pose: { ...sim.player } };
    return [...this.positionOrder.map(c => c.racer), you]
      .sort((a,b) => (a.timeMs ?? Infinity) - (b.timeMs ?? Infinity))
      .map((r, i) => ({ ...r, place: i + 1 }));
  }

  step(sim: Drive2DSim, dt: number, elapsed: number, playerDone = false) {
    const player = sim.roadBody();
    const active = this.cars.filter(c => c.racer.status === 'racing');
    const grip = wet(sim.sky) ? .75 : 1;
    const pace = { none: 1, light: .91, moderate: 1, heavy: 1.06 }[sim.difficulty];
    for (const car of active) {
      const { body: b, driver, pose } = car;
      const ahead = [100,100,100], speed = [45,45,45], safe = [true,true,true];
      const scan = (s: number, lateral: number, halfL: number, halfW: number, vs: number) => {
        const d = s - b.s;
        if (d < -46 || d > 105) return;
        for (let i = 0; i < 3; i++) {
          if (Math.abs(lanes[i] - lateral) > halfW + b.halfW + .34) continue;
          const gap = Math.abs(d) - halfL - b.halfL;
          if (gap < 2 + Math.max(0, d < 0 ? vs - b.vs : b.vs - vs) * 1.25) safe[i] = false;
          if (d > 0 && gap < ahead[i]) { ahead[i] = gap; speed[i] = vs; }
        }
      };
      for (const a of sim.agents) if (a.direction === 1) scan(a.s, a.lateral, a.halfL, a.halfW, a.speed);
      for (const o of [player, ...active.map(c => c.body)]) if (o !== b && !(playerDone && o === player)) scan(o.s, o.lateral, o.halfL, o.halfW, o.vs);
      if (b.s > TD_METRO_WORK_START - 145 && b.s < TD_METRO_WORK_END + 8) {
        safe[2] = false;
        ahead[2] = Math.min(ahead[2], Math.max(0, TD_METRO_WORK_START - b.s - 6));
        speed[2] = 0;
      }
      const current = lanes.reduce((best, x, i) => Math.abs(b.lateral - x) < Math.abs(b.lateral - lanes[best]) ? i : best, 0);
      car.delay -= dt;
      car.stun = Math.max(0, car.stun - dt);
      if (car.delay <= 0 && car.target === current) {
        const value = (i: number) => Math.min(65, ahead[i]) + speed[i] * 1.1 - Math.abs(driver.lane - i) * 3;
        for (const i of [current - 1, current + 1]) {
          if (safe[i] && value(i) > value(car.target) + 6) car.target = i;
        }
        car.delay = driver.patience / pace;
      }
      const limit = (i: number) => Math.max(0, speed[i] + (ahead[i] - 2 - b.vs * driver.gap / grip) * .9);
      const target = Math.min(cornerSpeed(sim.course, b.s, wet(sim.sky)), driver.pace * pace * Math.sqrt(grip), limit(current), limit(car.target));
      pose.braking = target < b.vs - 1;
      b.vs = Math.max(0, b.vs + clamp(target - b.vs, -13 * grip * dt, car.stun ? 0 : 5.5 * dt));
      const steering = clamp((lanes[car.target] - b.lateral) * 3, -5, 5);
      b.vl += clamp((car.stun ? 0 : steering) - b.vl, -10 * dt * grip, 10 * dt * grip);
      b.s += b.vs * dt;
      b.lateral = clamp(b.lateral + b.vl * dt, lanes[0] - .9, lanes[2] + .4);
      b.heading = clamp(Math.atan2(b.vl, Math.max(4,b.vs)), -.44, .44);
      if (b.s >= sim.roadLength) {
        car.racer.status = 'finished';
        const over = (b.s - sim.roadLength) / Math.max(.01, b.vs);
        car.racer.timeMs = Math.round(1000 * (elapsed - Math.min(dt, over)));
        Object.assign(pose, { s: sim.roadLength, lateral: b.lateral, speed: b.vs });
        continue;
      }
      for (const a of sim.agents) {
        const hit = sim.trafficContact(b, a);
        if (hit) this.shove(car, hit);
      }
      const hit = !playerDone && contact(player, b);
      if (hit) { sim.queueContact(hit[0]); this.shove(car, hit[1]); }
      for (const other of active) {
        if (other.racer.number >= car.racer.number || other.racer.status !== 'racing') continue;
        const pair = contact(b, other.body);
        if (pair) { this.shove(car, pair[0]); this.shove(other, pair[1]); }
      }
      Object.assign(pose, { s: b.s, lateral: b.lateral, speed: b.vs, heading: b.heading, wheelPhase: pose.wheelPhase + dt * b.vs / .34 });
    }
    sim.externalObstacles = active.filter(c => c.racer.status === 'racing').map(({body}) => ({ ...body, speed: body.vs }));
  }

  protected shove(car: Rivals['cars'][number], hit: Kick) {
    const b = car.body;
    b.s += hit.ds;
    b.lateral += hit.dl;
    b.vs = Math.max(0, b.vs + hit.dvs);
    b.vl = clamp(b.vl + hit.dvl, -8, 8);
    if (Math.hypot(hit.dvs, hit.dvl) > 3) car.stun = .65;
  }
}

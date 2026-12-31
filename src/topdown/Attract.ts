import { Drive2DSim } from './Drive2DSim';
import { CircuitRivals, PLAYER_SLOT, racingInput } from './CircuitRivals';
import { gridPosition } from './RaceGrid';
import { Rivals } from './Rivals';
import type { Course, Sky } from './Courses';
import type { Racer } from './LanProtocol';
import type { TDInput } from './TopDownSim';
import { TD_FORWARD_LANES, TD_METRO_WORK_END, TD_METRO_WORK_START, TD_SHOULDER_X, type TDPlayerRideId } from './TopDownTypes';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
// The shoulder is slot 0. Use it only to get round a queue.
const lanes = [TD_SHOULDER_X, ...TD_FORWARD_LANES];
const home = 2;
const idle: TDInput = { throttle: false, brake: false, left: false, right: false, horn: false, dipper: false };

/** A race that drives itself behind the setup screen. Three rivals and an
 * autopilot leave the grid, run the route through live traffic and restart. */
export class AttractRun {
  sim!: Drive2DSim;
  private rivals!: Rivals;
  elapsed = 0;
  private lane = home;
  private laneDelay = 0;
  private stuck = 0;
  /** Seconds left in the fade that hides a restart. Negative when idle. */
  fade = -1;

  constructor(public course: Course, public sky: Sky, public ride: TDPlayerRideId) {
    this.restart();
  }

  restart(): void {
    const sim = new Drive2DSim(this.ride);
    sim.course = this.course;
    sim.sky = this.sky;
    sim.setPlayerRide(this.ride);
    sim.reset('moderate', !sim.circuit);
    if (sim.circuit) Object.assign(sim.player, gridPosition(PLAYER_SLOT));
    this.sim = sim;
    this.rivals = sim.circuit ? new CircuitRivals(sim) : new Rivals();
    sim.solidRivals = true;
    this.elapsed = 0;
    this.lane = home;
    this.laneDelay = 1.5;
    this.stuck = 0;
  }

  /** Switch route, weather or car behind a fade. */
  retarget(course: Course, sky: Sky, ride: TDPlayerRideId): void {
    if (course === this.course && sky === this.sky && ride === this.ride) return;
    Object.assign(this, { course, sky, ride });
    if (this.fade < 0) this.fade = 0.7;
  }

  get racers(): Racer[] {
    return this.rivals.cars.filter(c => c.racer.status === 'racing').map(c => c.racer);
  }

  step(dt: number): void {
    const sim = this.sim;
    this.rivals.step(sim, dt, this.elapsed + dt);
    if (!sim.circuit) sim.updateRecovery(this.rivals.cars.map(car => car.racer));
    sim.step(dt, sim.circuit ? racingInput(sim) : this.drive(dt), true, false);
    this.elapsed += dt;
    const p = sim.player;
    this.stuck = p.speed < 1.5 && this.elapsed > 4 ? this.stuck + dt : 0;
    if (this.fade < 0 && (p.s > sim.roadLength - 60 || this.stuck > 2.5)) this.fade = 0.7;
    if (this.fade >= 0) {
      const before = this.fade;
      this.fade -= dt;
      // Swap the race at the darkest point, then fade back in.
      if (before > 0.35 && this.fade <= 0.35) this.restart();
      if (this.fade < 0) this.fade = -1;
    }
  }

  /** 0 when clear, 1 at the darkest point of a restart. */
  get dim(): number {
    return this.fade < 0 ? 0 : 1 - Math.abs(this.fade - 0.35) / 0.35;
  }

  private drive(dt: number): TDInput {
    const sim = this.sim, p = sim.player, body = sim.roadBody();
    const ahead = lanes.map(() => 120), speed = lanes.map(() => 40), safe = lanes.map(() => true);
    // Crawling in a queue, accept a tighter gap to filter into a moving lane.
    const margin = body.vs < 4 ? 1 : 3;
    const scan = (s: number, lateral: number, halfL: number, halfW: number, vs: number) => {
      const d = s - p.s;
      if (d < -30 || d > 110) return;
      for (let i = 0; i < lanes.length; i++) {
        if (Math.abs(lanes[i] - lateral) > halfW + p.halfW + .4) continue;
        const gap = Math.abs(d) - halfL - p.halfL;
        if (gap < margin + Math.max(0, d < 0 ? vs - body.vs : body.vs - vs) * 1.3) safe[i] = false;
        if (d > 0 && gap < ahead[i]) { ahead[i] = gap; speed[i] = vs; }
      }
    };
    for (const a of sim.agents) if (a.direction === 1) scan(a.s, a.lateral, a.halfL, a.halfW, a.speed);
    for (const o of sim.externalObstacles) scan(o.s, o.lateral, o.halfL, o.halfW, o.speed);
    if (this.course === 'city' && p.s > TD_METRO_WORK_START - 150 && p.s < TD_METRO_WORK_END + 8) {
      safe[3] = false;
      ahead[3] = Math.min(ahead[3], Math.max(0, TD_METRO_WORK_START - p.s - 6));
      speed[3] = 0;
    }
    const current = lanes.reduce((best, x, i) => Math.abs(p.lateral - x) < Math.abs(p.lateral - lanes[best]) ? i : best, 0);
    this.laneDelay -= dt;
    if (this.laneDelay <= 0 && this.lane === current) {
      const value = (i: number) => Math.min(70, ahead[i]) + speed[i] * 1.1 - Math.abs(home - i) * 2 - (i === 0 ? 14 : 0);
      for (const i of [current - 1, current + 1]) {
        if (i >= 0 && i < lanes.length && safe[i] && value(i) > value(this.lane) + 6) this.lane = i;
      }
      this.laneDelay = .9;
    }
    const limit = (i: number) => Math.max(0, speed[i] + (ahead[i] - 4 - body.vs * .7) * .8);
    const target = Math.min(this.lane === 0 ? 17 : 34, limit(current), limit(this.lane));
    const steer = clamp((lanes[this.lane] - p.lateral) * .45 - body.vl * .25, -1, 1);
    return {
      ...idle,
      throttle: body.vs < target - .5,
      brake: body.vs > target + 3,
      steerAxis: steer,
    };
  }
}

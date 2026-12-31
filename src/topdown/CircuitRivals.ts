import { CENTRE, drive, HALF_WIDTH, insideGain, KERB, LAP, lapGap, LINE_AT, onTrack, racingLine, speedPlan, trackCurvature, type SpeedPlan } from './Circuit';
import { wet } from './Courses';
import type { Drive2DSim } from './Drive2DSim';
import { contact, type Body } from './HighwayContact';
import { gridPosition } from './RaceGrid';
import { Rivals, type Driver } from './Rivals';
import { TD_PLAYER_SPECS, type TDHandling, type TDPlayerRideId, type TDPlayerSpec } from './TopDownTypes';
import type { TDInput } from './TopDownSim';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const NAMES = ['Mira', 'Dev', 'Adi', 'Zoya', 'Kabir', 'Isha', 'Rohan'];
/** The player lines up sixth of eight. */
export const PLAYER_SLOT = 5;
const CLASSES: TDPlayerRideId[][] = [
  ['f1'], ['ferrari', 'porsche', 'lambo', 'gtr', 'm5'], ['i20', 'swift', 'creta', 'fortuner'],
];
/** Lap time of the quickest rival and the gap between one rival and the next, as shares of the ideal lap in the player's car. */
const FIELD: Record<TDHandling, [number, number]> = { easy: [1.09, .014], medium: [1.045, .011], hard: [1.01, .008] };
const EDGE = HALF_WIDTH + KERB;

const planFor = (sim: Drive2DSim, spec: TDPlayerSpec) =>
  speedPlan(spec, 'easy', wet(sim.sky), () => spec.brakeDecel);

/** Seven drivers racing round the circuit on the racing line, moving off it to pass. */
export class CircuitRivals extends Rivals {
  private readonly plans = new Map<string, SpeedPlan>();
  /** Best lap of each driver in ms, by racer number. */
  readonly best = new Map<number, number>();
  private readonly lapStart = new Map<number, number>();
  private readonly side = new Map<number, number>();

  constructor(sim: Drive2DSim) {
    const pool = CLASSES.find(c => c.includes(sim.spec.id)) ?? CLASSES[2];
    const slots = NAMES.map((_, i) => i < PLAYER_SLOT ? i : i + 1);
    super(NAMES.map((name, i): Driver => ({ name, ride: pool[i % pool.length], pace: 1, gap: .5, patience: 1, lane: i % 3 })),
      (_, i) => ({ ...gridPosition(slots[i]), speed: 0 }));
    const [first, gap] = FIELD[sim.handling], ideal = sim.speedPlan.lapTime;
    this.cars.forEach((car, i) => {
      const { ride } = car.driver;
      if (!this.plans.has(ride)) this.plans.set(ride, planFor(sim, ride === sim.spec.id ? sim.spec : onTrack(TD_PLAYER_SPECS[ride])));
      // Cars of different speeds race on equal terms: each driver's pace is set by lap time.
      car.driver.pace = Math.min(1.06, this.plans.get(ride)!.lapTime / (ideal * (first + gap * i)));
    });
  }

  /** On the grid the cars of a row are level, so the grid order decides. */
  override place(s: number) {
    return 1 + this.cars.filter((c, i) => c.racer.timeMs !== undefined || c.body.s > s || (c.body.s === s && i < PLAYER_SLOT)).length;
  }

  override step(sim: Drive2DSim, dt: number, elapsed: number, playerDone = false) {
    const player = sim.roadBody();
    const active = this.cars.filter(c => c.racer.status === 'racing');
    /** The body as seen from s: a car laps behind but alongside on the road counts as alongside. */
    const seen = (b: Body, s: number): Body => ({ ...b, s: s + lapGap(b.s, s) });
    const grip = wet(sim.sky) ? .75 : 1;
    for (const car of active) {
      const { body: b, driver, pose, racer } = car;
      const spec = onTrack(TD_PLAYER_SPECS[driver.ride]), plan = this.plans.get(driver.ride)!;
      car.stun = Math.max(0, car.stun - dt);
      const line = racingLine(b.s), room = EDGE - b.halfW;
      let want = 0, limit = Infinity;
      for (const o of [...(playerDone ? [] : [player]), ...active.map(c => c.body)]) {
        if (o === b) continue;
        const d = lapGap(o.s, b.s), gap = Math.abs(d) - o.halfL - b.halfL, clear = o.halfW + b.halfW + .55;
        if (gap > 45 || d < -12) continue;
        const across = o.lateral - b.lateral;
        if (d > 0 && gap > 0) {
          const closing = b.vs - o.vs;
          if (Math.abs(across) < clear) limit = Math.min(limit, Math.max(0, o.vs + (gap - 1.2 - b.vs * .05) * 1.5));
          // Pull out early enough to clear the car ahead, on the side with more track.
          if (gap < 7 + Math.max(0, closing) * 1.6 && Math.abs(o.lateral - line) < clear + .3) {
            const left = o.lateral - clear - .35, right = o.lateral + clear + .35;
            const free = (x: number) => Math.abs(x - CENTRE) <= room;
            const target = free(left) && (!free(right) || Math.abs(left - b.lateral) < Math.abs(right - b.lateral)) ? left : free(right) ? right : b.lateral;
            if (Math.abs(target - line) > Math.abs(want)) want = target - line;
          }
        } else if (gap <= .8 && Math.abs(across) < clear + .5) {
          // Side by side: leave a car's width.
          want = o.lateral - Math.sign(across || 1) * (clear + .5) - line;
        }
      }
      const k = this.side.get(racer.number) ?? 0;
      const off = k + clamp(want - k, -(want ? 5 : 1.6) * dt, (want ? 5 : 1.6) * dt);
      this.side.set(racer.number, off);
      const target = clamp(line + off, CENTRE - room, CENTRE + room);
      const gain = insideGain(b.s, b.lateral);
      const ideal = plan.at(b.s + b.vs * .06) * driver.pace * (1 - Math.min(.1, Math.abs(off) * .018));
      const aim = Math.min(ideal, limit);
      pose.braking = aim < b.vs - .8;
      b.vs = Math.max(0, b.vs + clamp(aim - b.vs, -spec.brakeDecel * (1 + (spec.downforce ?? 0) * Math.min(1, b.vs * b.vs / 4900)) * grip * dt, car.stun ? 0 : drive(spec, b.vs) * dt));
      const drift = (racingLine(b.s + 2) - racingLine(b.s - 2)) / 4 * b.vs * gain;
      const slide = clamp((target - b.lateral) * 2.4, -5, 5) * Math.min(1, b.vs / 6) + drift;
      b.vl += clamp((car.stun ? b.vl * .9 : slide) - b.vl, -22 * dt, 22 * dt);
      b.s += b.vs * gain * dt;
      b.lateral = clamp(b.lateral + b.vl * dt, CENTRE - EDGE - 3, CENTRE + EDGE + 3);
      b.heading = clamp(Math.atan2(b.vl, Math.max(5, b.vs)), -.44, .44);
      this.time(racer.number, b.s, b.vs, elapsed);
      if (b.s >= sim.roadLength) {
        racer.status = 'finished';
        racer.timeMs = Math.round(1000 * (elapsed - Math.min(dt, (b.s - sim.roadLength) / Math.max(.01, b.vs))));
        Object.assign(pose, { s: sim.roadLength, lateral: b.lateral, speed: b.vs });
        continue;
      }
      const hit = !playerDone && contact(player, seen(b, player.s));
      if (hit) { sim.queueContact(hit[0]); this.shove(car, hit[1]); }
      for (const other of active) {
        if (other.racer.number >= racer.number || other.racer.status !== 'racing') continue;
        const pair = contact(b, seen(other.body, b.s));
        if (pair) { this.shove(car, pair[0]); this.shove(other, pair[1]); }
      }
      Object.assign(pose, { s: b.s, lateral: b.lateral, speed: b.vs, heading: b.heading, wheelPhase: pose.wheelPhase + dt * b.vs / .34,
        steeringAngle: clamp(trackCurvature(b.s) * gain * spec.wheelbase * 1.4 + b.heading * .25, -.4, .4) });
    }
    sim.externalObstacles = active.filter(c => c.racer.status === 'racing').map(({ body }) => ({ ...seen(body, player.s), speed: body.vs }));
  }

  private time(number: number, s: number, speed: number, elapsed: number) {
    const done = Math.floor((s - LINE_AT) / LAP), key = number * 100 + done;
    if (done < 1 || this.lapStart.has(key)) return;
    const at = elapsed - (s - LINE_AT - done * LAP) / Math.max(1, speed);
    this.lapStart.set(key, at);
    const ms = Math.round((at - (this.lapStart.get(key - 1) ?? 0)) * 1000);
    if (ms < (this.best.get(number) ?? Infinity)) this.best.set(number, ms);
  }
}

/** Drives the player's car round the racing line: the race behind the menu, and the tests. */
export function racingInput(sim: Drive2DSim, pace = .95): TDInput {
  const p = sim.player, body = sim.roadBody(), v = body.vs;
  let line = racingLine(p.s + 4 + v * .22), limit = Infinity;
  for (const o of sim.externalObstacles) {
    const d = lapGap(o.s, p.s), gap = d - o.halfL - p.halfL, clear = o.halfW + p.halfW + .7;
    if (d <= 0 || gap > 8 + Math.max(0, v - o.speed) * 1.5) continue;
    if (Math.abs(o.lateral - line) < clear) line = o.lateral + (o.lateral > CENTRE ? -clear : clear);
    if (Math.abs(o.lateral - p.lateral) < clear) limit = Math.min(limit, o.speed + (gap - 2) * .8);
  }
  const target = Math.min(limit, sim.speedPlan.at(p.s + v * .12) * pace);
  return {
    throttle: v < target, brake: v > target + 1.5, left: false, right: false, horn: false, dipper: false,
    steerAxis: clamp((line - p.lateral) * .32 - body.vl * .1 + trackCurvature(p.s + v * .15) * 14, -1, 1),
  };
}

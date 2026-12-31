import * as data from './circuitData';
import { TD_HANDLING, TD_MEDIAN_HALF, TD_LANE_WIDTH, type TDHandling, type TDPlayerSpec } from './TopDownTypes';

/**
 * The race circuit: a closed lap. Distance `s` keeps counting up over the laps,
 * so race order and progress work as they do on the open roads, and everything
 * about the track repeats every LAP metres. `lateral` uses the same numbers as
 * the highway's three lanes; the middle of the track is CENTRE.
 */
export const LAP = data.LAP_LENGTH;
/** The start/finish line sits a little past the grid. */
export const LINE_AT = data.LINE_AT;
export const LAPS = 3;
export const LAP_CHOICES = [1, 3, 5, 10] as const;
export const CENTRE = -(TD_MEDIAN_HALF + 1.5 * TD_LANE_WIDTH);
export const HALF_WIDTH = data.HALF_WIDTH;
/** Painted kerb outside the white line: still full grip. */
export const KERB = 1.1;
export const raceLength = (laps: number) => laps * LAP + LINE_AT;
/** Laps completed at s, 0 on the first one. */
export const lapAt = (s: number) => Math.max(0, Math.floor((s - LINE_AT) / LAP));
/** Distance past the line on the current lap. */
export const lapDistance = (s: number) => wrap(s - LINE_AT);
export const wrap = (s: number) => ((s % LAP) + LAP) % LAP;
/** Shortest signed distance along the lap from b to a, for cars that are laps apart. */
export const lapGap = (a: number, b: number) => { const d = wrap(a - b); return d > LAP / 2 ? d - LAP : d; };

const N = data.x.length;
const at = (v: readonly number[], i: number) => v[((i % N) + N) % N];
/** Linear lookup; good enough for widths, heights and offsets sampled every 5 m. */
function read(v: readonly number[], s: number) {
  const t = wrap(s) / data.STEP, i = Math.floor(t), f = t - i;
  return at(v, i) + (at(v, i + 1) - at(v, i)) * f;
}
/** Uniform cubic B-spline basis: position plus two continuous derivatives. */
function spline(v: readonly number[], i: number, f: number) {
  const a = at(v, i - 1), b = at(v, i), c = at(v, i + 1), d = at(v, i + 2), g = 1 - f;
  return [
    (g * g * g * a + (3 * f * f * f - 6 * f * f + 4) * b + (-3 * f * f * f + 3 * f * f + 3 * f + 1) * c + f * f * f * d) / 6,
    (-g * g * a + (3 * f * f - 4 * f) * b + (-3 * f * f + 2 * f + 1) * c + f * f * d) / (2 * data.STEP),
    (g * a + (3 * f - 2) * b + (1 - 3 * f) * c + f * d) / (data.STEP * data.STEP),
  ];
}

/** Position, heading and curvature of the middle of the track. Heading 0 is -Z, right is positive. */
export function trackAt(s: number) {
  const t = wrap(s) / data.STEP, i = Math.floor(t), f = t - i;
  const [x, dx, ddx] = spline(data.x, i, f), [z, dz, ddz] = spline(data.z, i, f), [y] = spline(data.y, i, f);
  return { x, y, z, psi: Math.atan2(dx, -dz), kappa: (dx * ddz - dz * ddx) / Math.hypot(dx, dz) ** 3 };
}

// Curvature is read many times per physics step.
const FINE = Math.round(LAP);
let bends: Float32Array | undefined;
/** Curvature of the middle of the track: positive turns right. */
export function trackCurvature(s: number) {
  bends ??= Float32Array.from({ length: FINE }, (_, i) => trackAt(i * LAP / FINE).kappa);
  const t = wrap(s) * FINE / LAP, i = Math.floor(t) % FINE, f = t - Math.floor(t);
  return bends[i] + (bends[(i + 1) % FINE] - bends[i]) * f;
}

/** Progress along the lap per metre driven at this lateral position: the inside of a bend is shorter. */
export const insideGain = (s: number, lateral: number) => 1 / Math.max(.35, 1 - trackCurvature(s) * (lateral - CENTRE));

/** Lateral positions of the walls. */
export const walls = (s: number): [number, number] => [CENTRE - read(data.wallLeft, s), CENTRE + read(data.wallRight, s)];
export const racingLine = (s: number) => CENTRE + read(data.line, s);
/** Metres beyond the kerb, 0 on the track. */
export const offTrack = (lateral: number, halfW: number) => Math.max(0, Math.abs(lateral - CENTRE) + halfW * .5 - HALF_WIDTH - KERB);

/** Corners in lap order: where each starts, its apex and its direction. */
export interface Corner { number: number; start: number; apex: number; end: number; dir: 1 | -1; radius: number }
let turns: Corner[] | undefined;
export function corners() {
  if (turns) return turns;
  turns = [];
  let open: Corner | undefined, peak = 0;
  for (let i = 0; i <= N; i++) {
    const s = i * data.STEP, k = i < N ? trackCurvature(s) : 0;
    if (Math.abs(k) > 1 / 190 && (!open || Math.sign(k) === open.dir)) {
      if (!open) { open = { number: 0, start: s, apex: s, end: s, dir: k > 0 ? 1 : -1, radius: 0 }; peak = 0; }
      open.end = s;
      if (Math.abs(k) > peak) { peak = Math.abs(k); open.apex = s; open.radius = 1 / peak; }
      continue;
    }
    if (open) {
      const last = turns[turns.length - 1];
      // Kinks shorter than a car's swerve are not corners; two arcs the same way are one.
      if (open.end - open.start > 15) {
        if (last && last.dir === open.dir && open.start - last.end < 45) {
          last.end = open.end;
          if (open.radius < last.radius) { last.radius = open.radius; last.apex = open.apex; }
        } else turns.push(open);
      }
      open = undefined;
    }
  }
  turns.forEach((c, i) => { c.number = i + 1; });
  return turns;
}

const geared = new WeakMap<TDPlayerSpec, TDPlayerSpec>();
/** The car as it is set up for the circuit: full power, longer gears, higher top speed. */
export function onTrack(spec: TDPlayerSpec): TDPlayerSpec {
  const k = spec.trackSpeed ?? 1;
  let out = geared.get(spec);
  if (!out) geared.set(spec, out = { ...spec, maxSpeedKmh: spec.maxSpeedKmh * k, engineAccel: spec.engineAccel * k * k, gearTopKmh: spec.gearTopKmh.map(v => v * k), trackSpeed: undefined });
  return out;
}

/** Fastest speed at each sample of the racing line for one car, in m/s. */
export interface SpeedPlan { at(s: number): number; lapTime: number }

/** Rough acceleration at full throttle: what the tyres can put down, then what the engine has left. */
export const drive = (spec: TDPlayerSpec, v: number) => {
  const x = Math.min(1, v / (spec.maxSpeedKmh / 3.6));
  return Math.min(spec.tireGrip * 8 * (1 + (spec.downforce ?? 0) * Math.min(1, v * v / 4900)),
    spec.engineAccel * Math.max(.05, 1 - x ** 2.6) * (.95 - .45 * x));
};

const lineSpeeds = (() => {
  let k: number[] | undefined;
  return () => k ??= Array.from({ length: N }, (_, i) => {
    const p = (j: number) => {
      const o = at(data.line, j), { x, z, psi } = trackAt(j * data.STEP);
      return [x + Math.cos(psi) * o, z + Math.sin(psi) * o];
    };
    const [a, b, c] = [p(i - 2), p(i), p(i + 2)];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    return Math.abs(2 * cross / (Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]) * Math.hypot(c[0] - a[0], c[1] - a[1])));
  });
})();

/**
 * Corner grip sets the ceiling, then braking distances are worked backwards and
 * engine power forwards, twice round so the lap joins up.
 */
export function speedPlan(spec: TDPlayerSpec, handling: TDHandling, wet: boolean, brake: (speed: number) => number): SpeedPlan {
  const grip = 9.81 * spec.tireGrip * TD_HANDLING[handling].grip * (wet ? .72 : 1) * .86;
  const top = spec.maxSpeedKmh / 3.6 * .985, d = data.STEP;
  const v = lineSpeeds().map(k => {
    // Wings add grip with speed, so solve v^2 k = grip (1 + d v^2 / 70^2).
    const lift = grip * (spec.downforce ?? 0) / 4900;
    return Math.min(top, k > lift + 1e-5 ? Math.sqrt(grip / (k - lift)) : top);
  });
  for (let i = 2 * N; i > 0; i--) {
    const next = v[i % N], here = (i - 1) % N;
    const wings = 1 + (spec.downforce ?? 0) * Math.min(1, next * next / 4900);
    v[here] = Math.min(v[here], Math.sqrt(next * next + 2 * d * brake(next) * wings * .74 * (wet ? .72 : 1)));
  }
  for (let i = 0; i < 2 * N; i++) {
    const here = v[i % N], next = (i + 1) % N;
    const push = drive(spec, here);
    v[next] = Math.min(v[next], Math.sqrt(here * here + 2 * d * push));
  }
  return { at: s => read(v, s), lapTime: v.reduce((t, x) => t + d / x, 0) };
}

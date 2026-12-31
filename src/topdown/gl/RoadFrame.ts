import { CENTRE, HALF_WIDTH, LAP, trackAt, walls, wrap } from '../Circuit';
import { courses, type Course } from '../Courses';
import { deckHeight, firstHairpin, insetAt, lastHairpin, sections, turnProfile } from '../RoadSections';
import {
  TD_DIVIDER_X, TD_MAIN_LEFT_EDGE, TD_MEDIAN_HALF, TD_MULA_END, TD_MULA_START, TD_SERVICE_OUTER,
} from '../TopDownTypes';

/**
 * The road as a real curve in 3D.
 *
 * The simulation works in road coordinates: `s` metres along the route and
 * `lateral` metres to the right of the centreline. The Canvas renderer bent
 * those coordinates with small-angle offsets around the camera, which cannot
 * represent a 162° hairpin. Here the heading is integrated once per course, so
 * every system (road mesh, terrain, vehicles, cameras) shares one exact
 * mapping from (s, lateral, height) to world space.
 *
 * World axes: +X east (right at the start), +Y up, forward at the start is -Z.
 */
export const STEP = 0.5;
export const S_MIN = -160;
export const TAIL = 760;

export interface Frame { x: number; z: number; psi: number; e: number }

const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export class RoadFrame {
  readonly course: Course;
  readonly length: number;
  readonly sMax: number;
  private readonly xs: Float64Array;
  private readonly zs: Float64Array;
  private readonly psis: Float64Array;
  private readonly es: Float64Array;
  /** A closed lap: distance wraps and everything repeats. */
  readonly loop: boolean;
  private readonly step: number = STEP;

  constructor(course: Course) {
    this.course = course;
    this.length = courses[course].length;
    this.loop = course === 'circuit';
    if (this.loop) {
      const n = Math.round(LAP / STEP);
      this.sMax = LAP;
      this.step = LAP / n;
      this.xs = new Float64Array(n + 1); this.zs = new Float64Array(n + 1);
      this.psis = new Float64Array(n + 1); this.es = new Float64Array(n + 1);
      let psi = trackAt(0).psi;
      for (let i = 0; i <= n; i++) {
        const t = trackAt(i * this.step);
        psi += Math.atan2(Math.sin(t.psi - psi), Math.cos(t.psi - psi));
        // Lateral 0 is the highway's median, so the reference line runs beside the track.
        this.xs[i] = t.x - Math.cos(psi) * CENTRE;
        this.zs[i] = t.z - Math.sin(psi) * CENTRE;
        this.psis[i] = psi;
        this.es[i] = t.y;
      }
      return;
    }
    this.sMax = this.length + TAIL;
    const route = courses[course];
    const n = Math.ceil((this.sMax - S_MIN) / STEP) + 1;
    this.xs = new Float64Array(n);
    this.zs = new Float64Array(n);
    this.psis = new Float64Array(n);
    this.es = new Float64Array(n);
    let x = route.x(S_MIN), z = -S_MIN;
    const headingAt = (s: number) => {
      const d = (route.x(s + .25) - route.x(s - .25)) / .5;
      return { psi: Math.atan(d) + (course === 'hills' ? turnProfile(s).heading : 0), len: Math.hypot(1, d) };
    };
    for (let i = 0; i < n; i++) {
      const s = S_MIN + i * STEP;
      const a = headingAt(s);
      this.xs[i] = x; this.zs[i] = z; this.psis[i] = a.psi;
      // Midpoint integration keeps the hairpin arcs closed to a few centimetres.
      const m = headingAt(s + STEP / 2);
      x += Math.sin(m.psi) * m.len * STEP;
      z -= Math.cos(m.psi) * m.len * STEP;
    }
    // Ground level of the road. Only the mountain pass climbs; the rest of the
    // world is flat so flyovers and the bridge keep their designed clearances.
    if (course === 'hills') {
      const raw = new Float64Array(n);
      for (let i = 0; i < n; i++) raw[i] = hillsMacro(this.xs[i], this.zs[i]);
      // A ±40 m moving average turns the hillside into a drivable grade.
      const w = Math.round(40 / STEP);
      let acc = 0;
      const pre = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) { acc += raw[i]; pre[i + 1] = acc; }
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - w), b = Math.min(n, i + w + 1);
        this.es[i] = (pre[b] - pre[a]) / (b - a);
      }
      // Past the finish the road levels out instead of following the hill down.
      const fin = Math.round((this.length - S_MIN) / STEP);
      for (let i = fin + 1; i < n; i++) this.es[i] = this.es[fin];
    }
  }

  private index(s: number): [number, number] {
    if (this.loop) {
      const t = Math.min(this.xs.length - 1.000001, wrap(s) / this.step), i = Math.floor(t);
      return [i, t - i];
    }
    const t = Math.max(0, Math.min(this.xs.length - 1.000001, (s - S_MIN) / STEP));
    const i = Math.floor(t);
    return [i, t - i];
  }

  frame(s: number, out: Frame = { x: 0, z: 0, psi: 0, e: 0 }): Frame {
    const [i, f] = this.index(s);
    out.x = this.xs[i] + (this.xs[i + 1] - this.xs[i]) * f;
    out.z = this.zs[i] + (this.zs[i + 1] - this.zs[i]) * f;
    out.psi = this.psis[i] + (this.psis[i + 1] - this.psis[i]) * f;
    out.e = this.es[i] + (this.es[i + 1] - this.es[i]) * f;
    return out;
  }

  heading(s: number) { const [i, f] = this.index(s); return this.psis[i] + (this.psis[i + 1] - this.psis[i]) * f; }
  ground(s: number) { const [i, f] = this.index(s); return this.es[i] + (this.es[i + 1] - this.es[i]) * f; }

  /** Flyover deck height above ground (main carriageways only). */
  deck(s: number) { return this.course === 'hills' || this.loop ? 0 : deckHeight(this.course, s); }

  /** Is this lateral position on the elevated main carriageways? */
  onDeck(lateral: number) { return lateral > TD_DIVIDER_X && lateral < -TD_DIVIDER_X; }

  /** Height of the drivable surface under (s, lateral). */
  surface(s: number, lateral: number) {
    return this.ground(s) + (this.onDeck(lateral) ? this.deck(s) : 0);
  }

  /** World position of a road-space point. `h` is height above the drivable surface. */
  point(s: number, lateral: number, h = 0, out: number[] = [0, 0, 0], deck = this.onDeck(lateral)): number[] {
    const [i, f] = this.index(s);
    const psi = this.psis[i] + (this.psis[i + 1] - this.psis[i]) * f;
    const x = this.xs[i] + (this.xs[i + 1] - this.xs[i]) * f;
    const z = this.zs[i] + (this.zs[i + 1] - this.zs[i]) * f;
    const e = this.es[i] + (this.es[i + 1] - this.es[i]) * f;
    out[0] = x + Math.cos(psi) * lateral;
    out[1] = e + (deck ? this.deck(s) : 0) + h;
    out[2] = z + Math.sin(psi) * lateral;
    return out;
  }

  /** Left edge of the main forward carriageway (lanes narrow before portals and decks). */
  mainLeft(s: number) { return this.loop ? CENTRE - HALF_WIDTH : TD_MAIN_LEFT_EDGE + insetAt(this.course, s); }

  onPass(s: number) { return this.course === 'hills' && s >= firstHairpin - 45 && s <= lastHairpin + 15; }

  /** True where the oncoming carriageway exists (the mountain pass is one-way). */
  twoWay(s: number) { return !this.loop && !this.onPass(s); }

  hasService(s: number) { return !this.loop && (s < TD_MULA_START - 12 || s > TD_MULA_END + 12); }

  onBridge(s: number) { return !this.loop && s > TD_MULA_START - 4 && s < TD_MULA_END + 4; }

  tunnelAt(s: number) {
    return sections[this.course].find(z => z.kind === 'tunnel' && s >= z.start && s <= z.end);
  }

  /** Lateral extent of paved road at s, used to flatten the terrain. */
  corridor(s: number): [number, number] {
    if (this.loop) return walls(s);
    const svc = this.hasService(s);
    const left = svc ? TD_SERVICE_OUTER - .6 : TD_MAIN_LEFT_EDGE - .8;
    const right = !this.twoWay(s) ? -.6 : svc ? -TD_SERVICE_OUTER + .6 : -TD_MAIN_LEFT_EDGE + .8;
    return [left, right];
  }
}

/** Large-scale hillside the pass climbs. The switchbacks zigzag east, so the
 * ground rises with x (about 20 m per leg, roughly a 10% grade on each arc)
 * and the finish stays at the top. West of the first leg the valley drops away.
 * The lower course (x below 100, south of the pass) stays level. */
export function hillsMacro(x: number, z: number) {
  const rise = Math.max(0, x - 100) * .125;
  const valley = -Math.min(62, Math.max(0, 60 - x) * .42) * smooth((-z - 1720) / 80);
  return rise + valley;
}

export const MEDIAN = TD_MEDIAN_HALF;

import * as THREE from 'three';
import type { TDVehicleKind } from '../TopDownTypes';
import { TD_VEHICLE_SPECS } from '../TopDownTypes';

/** Per-vertex material slot. The renderer's shader picks the colour per slot. */
export const SLOT = { fixed: 0, paint: 1, helmet: 2, jacket: 3, brake: 4, blinkL: 5, blinkR: 6, head: 7 } as const;

export interface WheelSpot { x: number; y: number; z: number; radius: number; width: number; steer: boolean }
export interface VehicleModel { geometry: THREE.BufferGeometry; wheels: WheelSpot[] }

// Conventions: metres, y up, the vehicle's front points to -Z, its right side is +X,
// and the origin sits on the ground under the centre of the footprint.

type V3 = THREE.Vector3;
type P2 = [z: number, y: number];
/** A hex string paints a fixed-colour part; a number selects a SLOT (vertex colour white). */
type Mat = string | number;
type Width = number | ((y: number) => number);

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Half-width that varies linearly with height (tumblehome). Keeps prism caps planar. */
const taper = (y0: number, w0: number, y1: number, w1: number) => (y: number) => lerp(w0, w1, (y - y0) / (y1 - y0));
const blink = (side: number) => side < 0 ? SLOT.blinkL : SLOT.blinkR;

const GLASS = '#1f3546';
const GLASS_DARK = '#14232f';
const TRIM = '#1c222b';
const ARCH = '#0b0e12';
const PLATE = '#f4f2e6';
const PLATE_COMMERCIAL = '#f6cf3f';
const CHROME = '#aab8c5';
const FRAME = '#141922';
const JEANS = '#1b2535';
const BOOT = '#11151c';
const GLOVE = '#10171f';
const SKIN = '#8d5a3b';

const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();

/** Accumulates flat-shaded triangles with colour and slot attributes. */
class Kit {
  private pos: number[] = [];
  private col: number[] = [];
  private slt: number[] = [];
  private colors = new Map<string, THREE.Color>();
  private white = new THREE.Color(1, 1, 1);

  private paint(m: Mat): [THREE.Color, number] {
    if (typeof m === 'number') return [this.white, m];
    let c = this.colors.get(m);
    if (!c) { c = new THREE.Color(m); this.colors.set(m, c); }
    return [c, SLOT.fixed];
  }

  /** One triangle. With `out`, the winding is fixed so the face normal points along it. */
  tri(a: V3, b: V3, c: V3, m: Mat, out?: V3): void {
    const n = _e1.subVectors(b, a).cross(_e2.subVectors(c, a));
    if (n.lengthSq() < 1e-14) return;
    if (out && n.dot(out) < 0) [b, c] = [c, b];
    const [colour, slot] = this.paint(m);
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(colour.r, colour.g, colour.b);
      this.slt.push(slot);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, m: Mat, out?: V3): void {
    this.tri(a, b, c, m, out);
    this.tri(a, c, d, m, out);
  }

  /** Append a three.js primitive (its winding is kept; matrices must not mirror). */
  geo(g: THREE.BufferGeometry, m: Mat, matrix?: THREE.Matrix4): void {
    const flat = g.index ? g.toNonIndexed() : g.clone();
    if (matrix) flat.applyMatrix4(matrix);
    const p = flat.getAttribute('position');
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i + 2 < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      this.tri(a, b, c, m);
    }
    g.dispose();
    flat.dispose();
  }

  /** Axis-aligned box from coordinate ranges (order of each pair does not matter). */
  slab(m: Mat, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
    const sx = Math.abs(x1 - x0), sy = Math.abs(y1 - y0), sz = Math.abs(z1 - z0);
    if (sx < 1e-6 || sy < 1e-6 || sz < 1e-6) return;
    const matrix = new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.geo(new THREE.BoxGeometry(sx, sy, sz), m, matrix);
  }

  /** Box of cross-section w (towards world X where possible) by d, running from a to b. */
  beam(m: Mat, a: V3, b: V3, w: number, d = w): void {
    const len = a.distanceTo(b);
    if (len < 1e-6) return;
    this.geo(new THREE.BoxGeometry(w, len, d), m, align(a, b));
  }

  /** Cylinder or frustum from a (radius r0) to b (radius r1); `open` drops both end caps. */
  limb(m: Mat, a: V3, b: V3, r0: number, r1 = r0, seg = 6, open = false): void {
    const len = a.distanceTo(b);
    if (len < 1e-6) return;
    this.geo(new THREE.CylinderGeometry(r1, r0, len, seg, 1, open), m, align(a, b));
  }

  /** Tapered box from a to b: w0 across (towards world X where possible) by d0 at a, w1 by d1 at b. */
  block(m: Mat, a: V3, b: V3, w0: number, d0: number, w1 = w0, d1 = d0): void {
    const y = b.clone().sub(a).normalize();
    const x = Math.abs(y.x) > .9 ? v(0, 0, 1) : v(1, 0, 0);
    x.addScaledVector(y, -x.dot(y)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    const ring = (c: V3, w: number, d: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]]
      .map(([i, j]) => c.clone().addScaledVector(x, i * w / 2).addScaledVector(z, j * d / 2));
    const A = ring(a, w0, d0), B = ring(b, w1, d1);
    const mid = a.clone().add(b).multiplyScalar(.5);
    const face = (p: V3[]) => {
      const c = p.reduce((s, q) => s.add(q), v(0, 0, 0)).multiplyScalar(1 / 4);
      this.quad(p[0], p[1], p[2], p[3], m, c.sub(mid));
    };
    face(A);
    face(B);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; face([A[i], A[j], B[j], B[i]]); }
  }

  ball(m: Mat, c: V3, r: number, ws: number, hs: number): void {
    this.geo(new THREE.SphereGeometry(r, ws, hs), m, new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
  }

  /** Flat disc centred at c facing along `normal`. */
  disc(m: Mat, c: V3, normal: V3, r: number, seg: number): void {
    const q = new THREE.Quaternion().setFromUnitVectors(v(0, 0, 1), normal.clone().normalize());
    this.geo(new THREE.CircleGeometry(r, seg), m, new THREE.Matrix4().compose(c, q, v(1, 1, 1)));
  }

  /**
   * Extrude a side-profile polygon (z, y) across the width, symmetric about x = cx.
   * Half-width may vary linearly with y. Caps and sides are wound outward.
   */
  prism(m: Mat, pts: P2[], hw: Width, cx = 0): void {
    const f = typeof hw === 'number' ? () => hw : hw;
    const p = pts.slice();
    let area = 0;
    for (let i = 0; i < p.length; i++) {
      const [z0, y0] = p[i], [z1, y1] = p[(i + 1) % p.length];
      area += z0 * y1 - z1 * y0;
    }
    if (area < 0) p.reverse();
    const n = p.length;
    const R = p.map(([z, y]) => v(cx + f(y), y, z));
    const Lf = p.map(([z, y]) => v(cx - f(y), y, z));
    const faces = THREE.ShapeUtils.triangulateShape(p.map(([z, y]) => new THREE.Vector2(z, y)), []);
    const px = v(1, 0, 0), nx = v(-1, 0, 0);
    for (const [a, b, c] of faces) {
      this.tri(R[a], R[b], R[c], m, px);
      this.tri(Lf[a], Lf[b], Lf[c], m, nx);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dz = p[j][0] - p[i][0], dy = p[j][1] - p[i][1];
      this.quad(Lf[i], Lf[j], R[j], R[i], m, v(0, -dz, dy));
    }
  }

  /** Ring segment (e.g. a mudguard) around (zc, yc) between radii r0 and r1, angles in degrees. */
  arc(m: Mat, zc: number, yc: number, r0: number, r1: number, a0: number, a1: number, n: number, hw: number, cx = 0): void {
    const pts: P2[] = [];
    const at = (r: number, deg: number): P2 => [zc + r * Math.cos(deg * Math.PI / 180), yc + r * Math.sin(deg * Math.PI / 180)];
    for (let i = 0; i <= n; i++) pts.push(at(r1, lerp(a0, a1, i / n)));
    for (let i = n; i >= 0; i--) pts.push(at(r0, lerp(a0, a1, i / n)));
    this.prism(m, pts, hw, cx);
  }

  /** Sub-rectangle of a planar quad (bilinear u along c00 to c10, v along c00 to c01), lifted by `off`. */
  panel(m: Mat, c00: V3, c10: V3, c11: V3, c01: V3, u0: number, u1: number, v0: number, v1: number, off: number, out: V3): void {
    const n = _e1.subVectors(c10, c00).cross(_e2.subVectors(c01, c00)).normalize();
    if (n.dot(out) < 0) n.negate();
    const lift = n.clone().multiplyScalar(off);
    const P = (u: number, w: number) => {
      const lo = c00.clone().lerp(c10, u), hi = c01.clone().lerp(c11, u);
      return lo.lerp(hi, w).add(lift);
    };
    this.quad(P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), m, out);
  }

  /** Flat quad in the plane z, facing dir (-1 = forward, +1 = rearward). */
  fz(m: Mat, z: number, dir: number, x0: number, x1: number, y0: number, y1: number): void {
    this.quad(v(x0, y0, z), v(x1, y0, z), v(x1, y1, z), v(x0, y1, z), m, v(0, 0, dir));
  }

  /** Flat quad in the plane y, facing up. */
  fy(m: Mat, y: number, x0: number, x1: number, z0: number, z1: number): void {
    this.quad(v(x0, y, z0), v(x1, y, z0), v(x1, y, z1), v(x0, y, z1), m, v(0, 1, 0));
  }

  /** Band on the side s (+1 right) of a prism whose half-width is hw(y), lifted by `off`. */
  side(m: Mat, s: number, z0: number, z1: number, y0: number, y1: number, hw: Width, off: number): void {
    const f = typeof hw === 'number' ? () => hw : hw;
    const x0 = s * (f(y0) + off), x1 = s * (f(y1) + off);
    this.quad(v(x0, y0, z0), v(x0, y0, z1), v(x1, y1, z1), v(x1, y1, z0), m, v(s, 0, 0));
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('slot', new THREE.Float32BufferAttribute(this.slt, 1));
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Matrix mapping a primitive's local Y axis (centred, unit = its own height) onto segment a to b. */
function align(a: V3, b: V3): THREE.Matrix4 {
  const y = b.clone().sub(a).normalize();
  const x = Math.abs(y.x) > .9 ? v(0, 0, 1) : v(1, 0, 0);
  x.addScaledVector(y, -x.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const mid = a.clone().add(b).multiplyScalar(.5);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(mid);
}

/** Middle joint (knee, elbow) of a two-bone limb from a to c with bone lengths l1, l2, bending towards `pole`. */
function joint(a: V3, c: V3, l1: number, l2: number, pole: V3): V3 {
  const dir = c.clone().sub(a);
  const d = Math.min(dir.length(), l1 + l2 - 1e-3);
  dir.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return a.clone().addScaledVector(dir, along).addScaledVector(side, h);
}

/**
 * Wheel arch cut into the bottom edge of a side profile, walked from the rear (+z) to the front (-z).
 * yc is the wheel centre height, base the body's bottom edge.
 */
function arch(zc: number, yc: number, ra: number, base: number, n = 6): P2[] {
  const pts: P2[] = [];
  const t0 = base > yc ? Math.asin(Math.min(1, (base - yc) / ra)) : 0;
  if (base < yc) pts.push([zc + ra, base]);
  for (let i = 0; i <= n; i++) {
    const t = lerp(t0, Math.PI - t0, i / n);
    pts.push([zc + ra * Math.cos(t), yc + ra * Math.sin(t)]);
  }
  if (base < yc) pts.push([zc - ra, base]);
  return pts;
}

/** Dark block between a pair of wheels so nothing shows through the arches. */
function archFill(k: Kit, zc: number, r: number, ra: number, base: number, inner: number): void {
  k.slab(ARCH, -inner, inner, base, r + ra - .02, zc - ra + .02, zc + ra - .02);
}

// ---------------------------------------------------------------------------------------------
// Cars

interface CarDef {
  belt: number; clear: number; r: number; tw: number; nose: number;
  /** Windscreen base, roof front, roof rear and rear-glass base, as z positions. */
  ws0: number; ws1: number; roof1: number; rear0: number;
  windows: 2 | 3;
  /** Roof sits this far below spec height to leave room for rails or a wing. */
  roofDrop?: number;
}

const CARS: Partial<Record<TDVehicleKind, CarDef>> = {
  swift: { belt: .86, clear: .2, r: .29, tw: .19, nose: .16, ws0: -.62, ws1: .02, roof1: 1.45, rear0: 1.86, windows: 2 },
  fortuner: { belt: 1.1, clear: .3, r: .38, tw: .25, nose: .1, ws0: -.95, ws1: -.36, roof1: 2.2, rear0: 2.33, windows: 3, roofDrop: .05 },
  creta: { belt: .96, clear: .24, r: .33, tw: .22, nose: .12, ws0: -.76, ws1: -.14, roof1: 1.92, rear0: 2.07, windows: 3, roofDrop: .045 },
  i20: { belt: .82, clear: .17, r: .31, tw: .22, nose: .16, ws0: -.56, ws1: .08, roof1: 1.5, rear0: 1.94, windows: 2, roofDrop: .06 },
  nano: { belt: .86, clear: .2, r: .26, tw: .17, nose: .2, ws0: -1.05, ws1: -.47, roof1: 1.26, rear0: 1.5, windows: 2 },
  m5: { belt: .92, clear: .16, r: .35, tw: .27, nose: .16, ws0: -.95, ws1: -.2, roof1: 1.15, rear0: 1.85, windows: 2 },
  porsche: { belt: .82, clear: .13, r: .35, tw: .29, nose: .16, ws0: -.95, ws1: -.2, roof1: .75, rear0: 1.9, windows: 2 },
  gtr: { belt: .88, clear: .14, r: .35, tw: .27, nose: .16, ws0: -.75, ws1: -.05, roof1: .8, rear0: 1.7, windows: 2 },
  ferrari: { belt: .76, clear: .12, r: .34, tw: .28, nose: .18, ws0: -1.05, ws1: -.2, roof1: .5, rear0: 1.8, windows: 2 },
  lambo: { belt: .74, clear: .11, r: .34, tw: .3, nose: .2, ws0: -1.4, ws1: -.25, roof1: .4, rear0: 1.9, windows: 2 },
  f1: { belt: .6, clear: .08, r: .36, tw: .36, nose: .18, ws0: -.3, ws1: .1, roof1: .5, rear0: 1.6, windows: 2 },
};

function buildCar(kind: TDVehicleKind): VehicleModel {
  const spec = TD_VEHICLE_SPECS[kind], d = CARS[kind]!;
  const k = new Kit();
  const L = spec.length, W = spec.width, H = spec.height, hl = L / 2;
  const roof = H - (d.roofDrop ?? 0);
  const hw0 = W / 2 - .03, hw1 = W / 2 - .07;
  const bodyHw = taper(d.clear, hw0, d.belt, hw1);
  const zF = -spec.wheelbase / 2, zR = spec.wheelbase / 2, ra = d.r + .05;

  // Lower body: nose, bonnet, deck and both wheel arches in one side profile.
  k.prism(SLOT.paint, [
    [-hl + .1, d.clear], [-hl, d.clear + .1], [-hl, d.belt - d.nose - .05], [-hl + .12, d.belt - d.nose],
    [d.ws0, d.belt], [hl - .06, d.belt], [hl, d.belt - .06], [hl, d.clear + .1], [hl - .1, d.clear],
    ...arch(zR, d.r, ra, d.clear), ...arch(zF, d.r, ra, d.clear),
  ], bodyHw);

  // Greenhouse, narrowing towards the roof.
  const cb = hw1 - .05, ct = cb * .84;
  const cabHw = taper(d.belt, cb, roof, ct);
  k.prism(SLOT.paint, [[d.ws0, d.belt], [d.ws1, roof], [d.roof1, roof], [d.rear0, d.belt]], cabHw);
  const C = (s: number, z: number, y: number) => v(s * cabHw(y), y, z);
  k.panel(GLASS, C(-1, d.ws0, d.belt), C(1, d.ws0, d.belt), C(1, d.ws1, roof), C(-1, d.ws1, roof), .04, .96, .07, .93, .01, v(0, .5, -1));
  k.panel(GLASS, C(-1, d.rear0, d.belt), C(1, d.rear0, d.belt), C(1, d.roof1, roof), C(-1, d.roof1, roof), .08, .92, .14, .9, .01, v(0, .4, 1));
  const spans: [number, number][] = d.windows === 2 ? [[.05, .48], [.53, .95]] : [[.04, .3], [.34, .64], [.68, .95]];
  for (const s of [-1, 1]) {
    for (const [u0, u1] of spans) {
      k.panel(GLASS, C(s, d.rear0, d.belt), C(s, d.ws0, d.belt), C(s, d.ws1, roof), C(s, d.roof1, roof), u0, u1, .1, .9, .01, v(s, 0, 0));
    }
  }
  const roofQuad = [C(-1, d.ws1, roof), C(1, d.ws1, roof), C(1, d.roof1, roof), C(-1, d.roof1, roof)] as const;
  if (kind === 'creta') k.panel('#181c22', ...roofQuad, .02, .98, .02, .98, .005, v(0, 1, 0));
  if (kind === 'fortuner' || kind === 'creta') {
    for (const s of [-1, 1]) k.slab('#c3ccd5', s * (ct - .12), s * (ct - .06), roof, H, d.ws1 + .12, d.roof1 - .06);
  }
  if (kind === 'i20') {
    // WRC wing on struts, red centre stripe over bonnet and roof.
    k.slab(SLOT.paint, -(ct + .02), ct + .02, H - .045, H, d.roof1 - .06, d.roof1 + .2);
    for (const s of [-1, 1]) k.slab(TRIM, s * (ct - .2), s * (ct - .26), roof - .02, H - .04, d.roof1 + .02, d.roof1 + .1);
    k.panel('#dc2626', v(-.13, d.belt - d.nose, -hl + .12), v(.13, d.belt - d.nose, -hl + .12), v(.13, d.belt, d.ws0), v(-.13, d.belt, d.ws0), 0, 1, 0, 1, .006, v(0, 1, -.3));
    k.panel('#dc2626', ...roofQuad, .4, .6, .02, .9, .006, v(0, 1, 0));
  }

  // Bumpers, grille and number plates.
  k.slab(TRIM, -(hw0 + .01), hw0 + .01, d.clear + .02, d.clear + .2, -hl - .03, -hl + .16);
  k.slab(TRIM, -(hw0 + .01), hw0 + .01, d.clear + .02, d.clear + .2, hl - .16, hl + .03);
  const lampY0 = d.belt - d.nose - .2, lampY1 = d.belt - d.nose - .07;
  const hwL = bodyHw(lampY0);
  k.fz('#12171f', -hl - .008, -1, -(hwL - .44), hwL - .44, d.clear + .22, lampY1);
  if (kind === 'fortuner') for (const y of [.62, .7, .78]) k.fz('#9aa6b2', -hl - .012, -1, -(hwL - .46), hwL - .46, y, y + .03);
  k.fz(PLATE, -hl - .035, -1, -.25, .25, d.clear + .05, d.clear + .17);
  k.fz(PLATE, hl + .008, 1, -.25, .25, d.clear + .23, d.clear + .35);

  // Lamps, each proud of the body by at least 1 cm.
  const tY0 = d.belt - .26, tY1 = d.belt - .1, hwT = bodyHw(tY0 - .09);
  for (const s of [-1, 1]) {
    k.slab(SLOT.head, s * (hwL - .42), s * (hwL - .12), lampY0, lampY1, -hl - .015, -hl + .05);
    k.slab(blink(s), s * (hwL - .12), s * (hwL + .012), lampY0, lampY1, -hl - .015, -hl + .12);
    k.slab(SLOT.brake, s * (hwT - .34), s * (hwT + .012), tY0, tY1, hl - .12, hl + .015);
    k.slab(blink(s), s * (hwT - .34), s * (hwT + .012), tY0 - .09, tY0 - .005, hl - .08, hl + .015);
    // Wing mirror.
    k.slab(SLOT.paint, s * (cb - .04), s * (W / 2 + .02), d.belt + .06, d.belt + .17, d.ws0 + .12, d.ws0 + .26);
  }
  // High-mount stop lamp at the top of the rear glass.
  const yS = roof - .07, zS = lerp(d.rear0, d.roof1, (yS - d.belt) / (roof - d.belt));
  k.slab(SLOT.brake, -.16, .16, yS - .025, yS + .025, zS - .05, zS + .05);

  const xw = hw0 - .02 - d.tw / 2;
  for (const zc of [zF, zR]) archFill(k, zc, d.r, ra, d.clear, xw - d.tw / 2 - .01);
  const wheels: WheelSpot[] = [];
  for (const zc of [zF, zR]) for (const s of [-1, 1]) {
    wheels.push({ x: s * xw, y: d.r, z: zc, radius: d.r, width: d.tw, steer: zc < 0 });
  }
  return { geometry: k.build(), wheels };
}

// ---------------------------------------------------------------------------------------------
// Two-wheelers

/**
 * Seated rider, sized as a 1.7 m adult. Side-specific points are given for the right side (+X)
 * and mirrored. `hip` is the centre between the hip joints, `lean` the torso angle forward of
 * vertical in degrees, `foot` the ball of the right foot on the peg or floorboard.
 */
interface RiderPose { hip: V3; lean: number; grip: V3; foot: V3 }

function rider(k: Kit, p: RiderPose): void {
  const mx = (q: V3, s: number) => v(q.x * s, q.y, q.z);
  const lean = THREE.MathUtils.degToRad(p.lean);
  const up = v(0, Math.cos(lean), -Math.sin(lean));
  const neck = v(0, Math.cos(lean * .4), -Math.sin(lean * .4));
  const sh = p.hip.clone().addScaledVector(up, .5);
  const head = sh.clone().addScaledVector(neck, .19);
  const hr = .135;
  // Seat of the trousers, torso (waist to shoulders, widening), neck and helmet.
  k.block(JEANS, p.hip.clone().add(v(0, -.09, .03)), p.hip.clone().add(v(0, .07, .01)), .34, .27);
  k.block(SLOT.jacket, p.hip.clone().addScaledVector(up, -.02), sh.clone().addScaledVector(up, .07), .33, .2, .42, .23);
  k.block(SKIN, sh, head, .1, .1, .09, .09);
  k.ball(SLOT.helmet, head, hr, 8, 6);
  k.slab(GLASS_DARK, -.72 * hr, .72 * hr, head.y - .35 * hr, head.y + .3 * hr, head.z - 1.05 * hr, head.z - .4 * hr);
  for (const s of [-1, 1]) {
    // Arms: shoulder to grip, elbows bent down and slightly out.
    const shoulder = sh.clone().add(v(s * .19, -.05, .02)), grip = mx(p.grip, s);
    const elbow = joint(shoulder, grip, .29, .3, v(s * .55, -.75, .3));
    // Keep elbows inside the handlebar width so the rider stays within the vehicle footprint.
    elbow.x = s * Math.min(Math.abs(elbow.x), Math.abs(grip.x) + .01);
    k.limb(SLOT.jacket, shoulder, elbow, .058, .05, 5);
    k.limb(SLOT.jacket, elbow, grip, .05, .042, 5, true);
    k.slab(GLOVE, grip.x - .035, grip.x + .035, grip.y - .045, grip.y + .04, grip.z - .05, grip.z + .05);
    // Legs: hip to ankle, knees forward and a little out around the tank.
    const hip = v(s * .1, p.hip.y, p.hip.z), foot = mx(p.foot, s);
    const ankle = foot.clone().add(v(0, .085, .06));
    const knee = joint(hip, ankle, .44, .43, v(s * .12, .45, -1));
    k.limb(JEANS, hip, knee, .085, .068, 5);
    k.limb(JEANS, knee, ankle, .062, .05, 5, true);
    k.slab(BOOT, foot.x - .05, foot.x + .05, foot.y, foot.y + .1, foot.z - .13, foot.z + .09);
  }
}

/** Handlebar with grips and mirrors, centred at (barY, barZ). */
function handlebar(k: Kit, W: number, barY: number, barZ: number): void {
  const end = W / 2 - .01;
  k.beam('#252e3a', v(-end + .1, barY, barZ), v(end - .1, barY, barZ), .03);
  for (const s of [-1, 1]) {
    k.slab('#15181d', s * (end - .11), s * end, barY - .024, barY + .024, barZ - .024, barZ + .024);
    k.beam(FRAME, v(s * .19, barY, barZ), v(s * (W / 2 - .1), barY + .2, barZ + .02), .018);
    k.slab(FRAME, s * (W / 2 - .15), s * (W / 2 - .05), barY + .19, barY + .25, barZ, barZ + .03);
  }
}

function buildTwoWheeler(kind: TDVehicleKind): VehicleModel {
  const spec = TD_VEHICLE_SPECS[kind];
  const k = new Kit();
  const sport = kind === 'pulsar', scooter = kind === 'activa';
  const half = spec.wheelbase / 2, W = spec.width;
  const r = scooter ? .245 : sport ? .31 : .3;
  const twF = scooter ? .11 : .1, twR = scooter ? .12 : sport ? .15 : .11;
  const zF = -half, zR = half;
  const barZ = scooter ? -.42 : sport ? zF + .34 : zF + .33;
  const barY = scooter ? .99 : sport ? .98 : 1.02;
  const gripX = W / 2 - .07;
  handlebar(k, W, barY, barZ);

  if (scooter) {
    // Front fork, mudguard and leg shield (apron), wider at knee height.
    for (const s of [-1, 1]) k.limb('#2a313b', v(s * .055, r, zF), v(s * .05, .6, zF + .14), .022, .022, 5);
    k.arc(SLOT.paint, zF, r, r + .02, r + .06, 25, 160, 4, .065);
    const apronHw = taper(.26, .15, 1.02, .26);
    k.prism(SLOT.paint, [[-.34, .26], [-.42, .26], [-.42, .5], [-.56, .6], [-.78, .62], [-.74, .8],
      [-.62, 1.0], [-.5, 1.02], [-.43, .92], [-.36, .55]], apronHw);
    k.beam(CHROME, v(0, .64, -.785), v(0, .9, -.705), .06, .02);
    // Flat floorboard with a ribbed mat, painted skirt below.
    k.slab(SLOT.paint, -.18, .18, .17, .27, -.42, .1);
    k.slab('#1f242c', -.17, .17, .27, .3, -.37, .04);
    for (const z of [-.3, -.2, -.1, 0]) k.slab('#2f3640', -.15, .15, .3, .31, z, z + .04);
    // Rounded rear body over the engine, seat on top.
    k.prism(SLOT.paint, [[-.02, .27], [0, .55], [.06, .71], [.3, .74], [.78, .75], [.89, .72], [.94, .64],
      [.91, .55], [.8, .5], [.6, .48], [.42, .47], [.36, .27]], taper(.27, .15, .75, .21));
    k.side('#d1d5db', -1, .2, .7, .56, .6, taper(.27, .15, .75, .21), .004);
    k.side('#d1d5db', 1, .2, .7, .56, .6, taper(.27, .15, .75, .21), .004);
    k.prism('#11161e', [[.0, .72], [.03, .77], [.3, .78], [.7, .8], [.82, .78], [.8, .73]], .16);
    // Handlebar cowl with headlamp and speedo.
    k.prism(SLOT.paint, [[-.36, .93], [-.52, .94], [-.57, 1.01], [-.5, 1.08], [-.36, 1.06]], .2);
    k.slab('#1b2530', -.09, .09, 1.06, 1.085, -.48, -.38);
    k.slab(SLOT.head, -.08, .08, .96, 1.03, -.59, -.54);
    // CVT and engine on the left, silencer on the right.
    k.slab('#3b434e', -.2, -.08, .14, .4, .1, .68);
    k.limb('#2a313b', v(.13, .25, .3), v(.15, .31, .86), .052, .052, 6);
    k.limb(CHROME, v(.15, .31, .84), v(.152, .315, .9), .03, .03, 5);
    // Rear lamps, plate and indicators.
    k.slab(SLOT.brake, -.1, .1, .62, .7, .9, .955);
    k.slab(PLATE, -.09, .09, .43, .51, .88, .91);
    for (const s of [-1, 1]) {
      k.slab(blink(s), s * .12, s * .18, .74, .8, -.77, -.72);
      k.slab(blink(s), s * .12, s * .18, .64, .7, .85, .93);
    }
    rider(k, { hip: v(0, .85, .17), lean: 16, grip: v(gripX, barY, barZ), foot: v(.13, .31, -.2) });
  } else {
    const tankHw = taper(.72, .1, sport ? 1.04 : .98, sport ? .17 : .155);
    // Telescopic fork with covers, front mudguard.
    for (const s of [-1, 1]) {
      k.beam(CHROME, v(s * .07, r, zF), v(s * .075, .9, zF + .24), .04);
      k.beam('#1c222b', v(s * .074, .7, zF + .16), v(s * .076, .93, zF + .25), .065);
    }
    k.arc(SLOT.paint, zF, r, r + .03, r + .065, 35, 165, 4, .055);
    if (sport) {
      // Bikini fairing, tinted visor, twin headlamps and a front disc.
      k.prism(SLOT.paint, [[zF + .24, .78], [zF + .02, .8], [zF - .06, .92], [zF, 1.06], [zF + .2, 1.05], [zF + .26, .92]],
        taper(.78, .1, 1.06, .16));
      k.beam('#253d52', v(0, 1.04, zF + .03), v(0, 1.16, zF + .13), .2, .015);
      for (const s of [-1, 1]) k.slab(SLOT.head, s * .015, s * .085, .87, .94, zF - .05, zF + .01);
      k.disc('#9ca3af', v(-(twF / 2 + .012), r, zF), v(-1, 0, 0), .15, 10);
    } else {
      // Round headlamp in a nacelle.
      k.limb('#1c222b', v(0, .9, zF + .2), v(0, .9, zF + .05), .11, .12, 8);
      k.disc(SLOT.head, v(0, .9, zF + .045), v(0, 0, -1), .095, 8);
    }
    // Fuel tank with a decal stripe; shrouds on the sport bike.
    k.prism(SLOT.paint, sport
      ? [[-.44, .88], [-.4, 1.02], [-.18, 1.04], [.04, .94], [.08, .82], [-.08, .72], [-.36, .74]]
      : [[-.42, .88], [-.37, .96], [-.14, .98], [.04, .9], [.06, .8], [-.06, .72], [-.34, .74]], tankHw);
    for (const s of [-1, 1]) k.side(sport ? '#e4e4e7' : '#cbd5e1', s, -.3, -.06, .85, .88, tankHw, .004);
    if (sport) k.prism(SLOT.paint, [[-.47, .9], [-.45, .62], [-.28, .56], [-.12, .72], [-.22, .86]], .175);
    // Frame, engine with cylinder, swingarm and chain case.
    k.beam(FRAME, v(0, .86, zF + .3), v(0, .4, -.3), .06);
    k.slab(sport ? '#2b3038' : '#59626d', -.12, .12, .27, .54, -.32, .1);
    k.block(sport ? '#59626d' : '#7b8591', v(0, .46, -.24), v(0, .7, -.36), .17, .17);
    k.block('#3b434e', v(0, .7, -.36), v(0, .76, -.39), .15, .15);
    for (const s of [-1, 1]) k.beam(FRAME, v(s * .09, r, zR), v(s * .09, .42, .1), .04, .06);
    k.beam('#1c222b', v(-.125, .42, .08), v(-.125, r, zR + .04), .03, .1);
    // Footpegs.
    const peg = sport ? v(.19, .37, .12) : v(.2, .33, .04);
    k.beam('#1c222b', v(-.25, peg.y - .02, peg.z), v(.25, peg.y - .02, peg.z), .03);
    // Seat, side panels and tail.
    if (sport) {
      k.prism('#11161e', [[.04, .8], [.08, .86], [.4, .85], [.44, .8]], .14);
      k.prism('#11161e', [[.42, .85], [.46, .9], [.66, .92], [.7, .87]], .12);
      k.prism(SLOT.paint, [[-.02, .66], [.02, .82], [.42, .82], [.95, .9], [1.0, .86], [.62, .74], [.25, .62]],
        taper(.62, .07, .9, .13));
      k.arc(FRAME, zR, r, r + .02, r + .05, 60, 120, 2, .08);
      k.limb('#1c222b', v(.14, .3, -.05), v(.18, .56, zR + .08), .05, .05, 6);
      k.limb(CHROME, v(.18, .56, zR + .02), v(.185, .58, zR + .13), .042, .042, 6);
      k.slab(SLOT.brake, -.08, .08, .84, .91, .97, 1.03);
      k.beam(FRAME, v(0, .78, .88), v(0, .6, 1.0), .04);
      k.slab(PLATE, -.09, .09, .5, .6, 1.0, 1.02);
      for (const s of [-1, 1]) k.slab(blink(s), s * .12, s * .17, .79, .84, .9, .96);
    } else {
      k.prism('#11161e', [[0, .78], [.04, .83], [.6, .85], [.72, .82], [.7, .77]], .13);
      k.prism(SLOT.paint, [[.02, .5], [.04, .78], [.44, .78], [.34, .56]], .12);
      for (const s of [-1, 1]) k.side('#cbd5e1', s, .08, .34, .64, .67, .12, .004);
      k.prism(SLOT.paint, [[.4, .66], [.46, .78], [.84, .8], [.94, .76], [.62, .68]], .1);
      k.arc(FRAME, zR, r, r + .02, r + .06, 10, 120, 4, .07);
      for (const s of [-1, 1]) {
        k.beam(CHROME, v(s * .1, r + .05, zR - .06), v(s * .1, .78, .46), .03);
        k.beam(CHROME, v(s * .13, .83, .5), v(s * .1, .84, .84), .022);
      }
      k.beam(CHROME, v(-.1, .84, .84), v(.1, .84, .84), .022);
      k.beam(CHROME, v(.06, .44, -.34), v(.13, .25, -.1), .05);
      k.limb(CHROME, v(.13, .25, -.12), v(.15, .37, zR + .14), .05, .05, 6);
      k.slab(SLOT.brake, -.07, .07, .74, .8, .88, .96);
      k.slab(PLATE, -.09, .09, .56, .66, .93, .96);
      for (const s of [-1, 1]) k.slab(blink(s), s * .12, s * .17, .72, .77, .84, .9);
    }
    for (const s of [-1, 1]) k.slab(blink(s), s * .1, s * .15, .84, .88, zF + .02, zF + .08);
    rider(k, sport
      ? { hip: v(0, .89, .23), lean: 30, grip: v(gripX, barY, barZ), foot: peg }
      : { hip: v(0, .9, .2), lean: 20, grip: v(gripX, barY, barZ), foot: peg });
  }

  const wheels: WheelSpot[] = [
    { x: 0, y: r, z: zF, radius: r, width: twF, steer: true },
    { x: 0, y: r, z: zR, radius: r, width: twR, steer: false },
  ];
  return { geometry: k.build(), wheels };
}

// ---------------------------------------------------------------------------------------------
// Auto-rickshaw

function buildAuto(): VehicleModel {
  const spec = TD_VEHICLE_SPECS.auto;
  const k = new Kit();
  const hl = spec.length / 2, hw = spec.width / 2, H = spec.height, r = .22, ra = .27;
  const zF = -spec.wheelbase / 2, zR = spec.wheelbase / 2;
  const canopy = '#15161a';
  const twR = .145, xR = hw - .02 - twR / 2;

  // Narrow front cowl over the single front wheel.
  k.prism(SLOT.paint, [[-hl + .03, .5], [-hl, .58], [-hl, .86], [-1.22, 1.0], [-.76, 1.03], [-.74, .5]], taper(.5, .3, 1.03, .36));
  k.beam(TRIM, v(0, r, zF), v(0, .56, zF + .05), .1, .05);
  k.arc(SLOT.paint, zF, r, r + .02, r + .06, 25, 155, 4, .075);
  // Floor between cowl and passenger tub.
  k.slab(SLOT.paint, -.42, .42, .26, .44, -.78, .32);
  k.fy('#1b1f26', .445, -.38, .38, -.74, .3);
  // Passenger tub over the rear axle.
  k.prism(SLOT.paint, [[.3, .26], [.3, .74], [1.0, .74], [1.04, .98], [hl, .98], [hl, .34], [hl - .05, .26], ...arch(zR, r, ra, .26, 4)], hw - .02);
  archFill(k, zR, r, ra, .26, xR - twR / 2 - .01);
  // Black canopy: roof and back in one shell, plus rear side curtains.
  k.prism(canopy, [
    [-.86, 1.58], [-.8, 1.68], [-.7, H], [1.15, H], [1.3, 1.64], [hl, 1.45], [hl, .98],
    [1.27, .98], [1.27, 1.43], [1.24, 1.58], [1.13, 1.66], [-.68, 1.66], [-.76, 1.62], [-.8, 1.58],
  ], hw);
  for (const s of [-1, 1]) k.slab(canopy, s * (hw - .05), s * hw, .98, 1.66, .8, 1.27);
  k.fz(GLASS, hl + .008, 1, -.3, .3, 1.1, 1.4);
  k.beam(GLASS, v(0, 1.0, -.77), v(0, 1.61, -.83), 1.04, .03);
  for (const s of [-1, 1]) {
    k.beam(canopy, v(s * .54, .98, -.76), v(s * .54, 1.66, -.82), .05);
    k.slab(FRAME, s * .55, s * .65, 1.1, 1.18, -.81, -.76);
  }
  // Driver on a centre seat, steering by handlebar.
  k.slab('#1c1f26', -.22, .22, .56, .66, -.35, -.08);
  k.slab('#1c1f26', -.22, .22, .66, 1.0, -.1, -.02);
  k.beam(TRIM, v(-.32, .96, -.64), v(.32, .96, -.64), .03);
  k.beam(TRIM, v(0, .96, -.64), v(0, .72, -.72), .04);
  k.beam(SLOT.jacket, v(0, .68, -.2), v(0, 1.12, -.28), .34, .2);
  k.ball(SKIN, v(0, 1.29, -.32), .095, 6, 5);
  k.ball('#1a1410', v(0, 1.32, -.3), .095, 6, 5);
  for (const s of [-1, 1]) {
    const elbow = v(s * .22, .93, -.44), grip = v(s * .28, .96, -.64);
    k.beam(SLOT.jacket, v(s * .17, 1.08, -.29), elbow, .09);
    k.beam(SKIN, elbow, grip, .07);
    const knee = v(s * .13, .74, -.5), foot = v(s * .12, .45, -.6);
    k.beam('#2b2f3a', v(s * .1, .68, -.2), knee, .12);
    k.beam('#2b2f3a', knee, foot, .1);
  }
  // Rear bench and backrest.
  k.slab('#1c1f26', -.58, .58, .74, .84, .45, 1.05);
  k.slab('#1c1f26', -.58, .58, .84, 1.28, 1.02, 1.16);

  // Lamps and plates.
  k.limb(SLOT.head, v(0, .78, -hl + .02), v(0, .78, -hl - .03), .085, .085, 10);
  k.fz(PLATE_COMMERCIAL, -hl - .008, -1, -.15, .15, .6, .68);
  k.fz('#12171f', hl + .006, 1, -(hw - .02), hw - .02, .3, .4);
  k.fz(PLATE_COMMERCIAL, hl + .008, 1, -.18, .18, .45, .6);
  for (const s of [-1, 1]) {
    k.slab(blink(s), s * .2, s * .3, .76, .82, -hl - .015, -hl + .04);
    k.slab(SLOT.brake, s * .44, s * .6, .54, .66, hl - .04, hl + .015);
    k.slab(blink(s), s * .44, s * .6, .45, .53, hl - .04, hl + .015);
  }

  const wheels: WheelSpot[] = [
    { x: 0, y: r, z: zF, radius: r, width: .13, steer: true },
    { x: -xR, y: r, z: zR, radius: r, width: twR, steer: false },
    { x: xR, y: r, z: zR, radius: r, width: twR, steer: false },
  ];
  return { geometry: k.build(), wheels };
}

// ---------------------------------------------------------------------------------------------
// Buses

function buildBus(kind: TDVehicleKind): VehicleModel {
  const volvo = kind === 'shivneri_bus';
  const spec = TD_VEHICLE_SPECS[kind];
  const k = new Kit();
  const L = spec.length, W = spec.width, H = spec.height, hl = L / 2;
  const clear = .42, r = .5, ra = .58;
  const top = volvo ? H - .2 : H;
  const hwB = W / 2 - .02, hwT = W / 2 - .08;
  const hw = taper(clear, hwB, top, hwT);
  const zF = -hl + (volvo ? 2.5 : 2.2), zR = zF + spec.wheelbase;
  const twF = .32, twR = .58, xF = hwB - .03 - twF / 2, xR = hwB - .03 - twR / 2;
  const slope = 1.25;

  const front: P2[] = volvo
    ? [[-hl + .06, clear], [-hl, clear + .08], [-hl, slope], [-hl + .38, top - .12], [-hl + .62, top]]
    : [[-hl + .06, clear], [-hl, clear + .08], [-hl, top - .22], [-hl + .2, top]];
  k.prism(SLOT.paint, [
    ...front, [hl - .16, top], [hl, top - .18], [hl, clear + .08], [hl - .06, clear],
    ...arch(zR, r, ra, clear), ...arch(zF, r, ra, clear),
  ], hw);
  archFill(k, zF, r, ra, clear, xF - twF / 2 - .01);
  archFill(k, zR, r, ra, clear, xR - twR / 2 - .01);

  // Window band with painted pillars, livery and doors on the kerb (left) side.
  const g0 = volvo ? 1.6 : 1.72, g1 = volvo ? top - .22 : 2.72;
  const zg0 = -hl + (volvo ? .5 : .35), zg1 = hl - .45;
  const bandZ0 = -hl + (volvo ? .1 : .02);
  for (const s of [-1, 1]) {
    k.side(volvo ? GLASS_DARK : GLASS, s, zg0, zg1, g0, g1, hw, .012);
    const step = volvo ? 1.9 : 1.45;
    for (let z = zg0 + step; z < zg1 - .3; z += step) {
      k.side(volvo ? '#0b1118' : SLOT.paint, s, z, z + (volvo ? .07 : .12), g0, g1, hw, .02);
    }
    if (volvo) k.side('#0a6aa8', s, bandZ0, hl - .02, 1.12, 1.45, hw, .012);
    k.side('#f2bd3a', s, bandZ0, hl - .02, volvo ? 1.45 : 1.4, volvo ? 1.52 : 1.52, hw, .015);
  }
  const doors: [number, number][] = volvo ? [[-hl + .75, -hl + 1.6]] : [[-hl + .5, -hl + 1.35], [.2, 1.1]];
  for (const [d0, d1] of doors) {
    k.side('#101820', -1, d0, d1, clear + .08, g1 + .03, hw, .025);
    k.side('#3a5365', -1, d0 + .06, d1 - .06, g0, g1 - .06, hw, .03);
    k.side('#101820', -1, (d0 + d1) / 2 - .02, (d0 + d1) / 2 + .02, clear + .1, g1, hw, .035);
  }

  // Front: glass, destination board, lamps, bumper.
  if (volvo) {
    const c00 = v(-hw(slope), slope, -hl), c10 = v(hw(slope), slope, -hl);
    const c11 = v(hw(top - .12), top - .12, -hl + .38), c01 = v(-hw(top - .12), top - .12, -hl + .38);
    k.panel(GLASS_DARK, c00, c10, c11, c01, .03, .97, .06, .84, .01, v(0, .6, -1));
    k.panel('#0b1220', c00, c10, c11, c01, .2, .8, .87, .98, .01, v(0, .6, -1));
    k.panel('#ffc44d', c00, c10, c11, c01, .32, .68, .9, .95, .015, v(0, .6, -1));
    k.fz('#0a6aa8', -hl - .008, -1, -hw(1.12), hw(1.12), 1.04, 1.2);
    k.slab('#dce5ee', -.85, .85, top - .02, H, -1.8, 2.6);
    for (const s of [-1, 1]) {
      k.beam(TRIM, v(s * (hwT - .1), top - .1, -hl + .75), v(s * (hwB - .02), 2.62, -hl + .07), .05);
      k.slab(TRIM, s * (hwB - .06), s * (W / 2 + .02), 2.2, 2.62, -hl + .03, -hl + .1);
    }
  } else {
    k.fz(GLASS, -hl - .01, -1, -1.1, 1.1, 1.45, 2.62);
    k.fz(SLOT.paint, -hl - .015, -1, -.03, .03, 1.45, 2.62);
    k.fz('#0b1220', -hl - .01, -1, -.85, .85, 2.68, 2.9);
    k.fz('#ffc44d', -hl - .015, -1, -.5, .5, 2.75, 2.83);
    for (const s of [-1, 1]) {
      k.beam(TRIM, v(s * (hwB - .05), 2.3, -hl + .1), v(s * (hwB + .02), 2.3, -hl - .18), .04);
      k.slab(TRIM, s * (hwB - .03), s * (hwB + .04), 1.95, 2.35, -hl - .22, -hl - .16);
    }
  }
  k.fz('#12171f', -hl - .01, -1, -.52, .52, .74, 1.02);
  k.slab(TRIM, -(hwB + .01), hwB + .01, clear, clear + .26, -hl - .04, -hl + .2);
  k.fz(PLATE_COMMERCIAL, -hl - .045, -1, -.3, .3, clear + .05, clear + .2);
  const hY0 = volvo ? .86 : .78, hY1 = volvo ? .98 : .94;
  for (const s of [-1, 1]) {
    k.slab(SLOT.head, s * .68, s * 1.0, hY0, hY1, -hl - .015, -hl + .04);
    k.slab(blink(s), s * 1.0, s * (hw(hY0) + .012), hY0, hY1, -hl - .015, -hl + .1);
  }

  // Rear: window, tall lamp clusters, bumper, plate.
  k.fz(volvo ? GLASS_DARK : GLASS, hl + .01, 1, -1.0, 1.0, volvo ? 2.3 : 2.1, volvo ? 2.95 : 2.8);
  if (volvo) k.fz('#0a6aa8', hl + .008, 1, -hw(1.12), hw(1.12), 1.12, 1.45);
  else for (let i = 0; i < 5; i++) k.fz('#2a313b', hl + .008, 1, -.6, .6, 1.05 + i * .09, 1.1 + i * .09);
  k.slab(TRIM, -(hwB + .01), hwB + .01, clear, clear + .26, hl - .2, hl + .04);
  k.fz(PLATE_COMMERCIAL, hl + .008, 1, -.3, .3, .76, .92);
  for (const s of [-1, 1]) {
    k.slab(SLOT.brake, s * .96, s * (hw(.72) + .012), .72, 1.12, hl - .04, hl + .015);
    k.slab(blink(s), s * .96, s * (hw(1.14) + .012), 1.14, 1.3, hl - .04, hl + .015);
  }

  const wheels: WheelSpot[] = [];
  for (const s of [-1, 1]) wheels.push({ x: s * xF, y: r, z: zF, radius: r, width: twF, steer: true });
  for (const s of [-1, 1]) wheels.push({ x: s * xR, y: r, z: zR, radius: r, width: twR, steer: false });
  return { geometry: k.build(), wheels };
}

// ---------------------------------------------------------------------------------------------
// Trucks

/** Semi-forward cab shared by the cargo truck and the mixer. */
function heavyCab(k: Kit, m: Mat, accent: Mat, z0: number, z1: number, roofY: number,
  zc: number, r: number, ra: number, hwC: number, W: number): void {
  const base = .55;
  k.prism(m, [[z0, base], [z0, 1.5], [z0 + .26, 2.45], [z0 + .42, roofY], [z1, roofY], [z1, base], ...arch(zc, r, ra, base)], hwC);
  const c00 = v(-hwC, 1.5, z0), c10 = v(hwC, 1.5, z0), c11 = v(hwC, 2.45, z0 + .26), c01 = v(-hwC, 2.45, z0 + .26);
  k.panel(GLASS, c00, c10, c11, c01, .04, .96, .07, .93, .01, v(0, .3, -1));
  k.panel(m, c00, c10, c11, c01, .49, .51, .07, .93, .016, v(0, .3, -1));
  k.slab(accent, -(hwC + .01), hwC + .01, 2.42, 2.5, z0 + .2, z0 + .5);
  k.fz(accent, z0 - .008, -1, -hwC, hwC, 1.4, 1.48);
  k.fz('#12171f', z0 - .01, -1, -.55, .55, .85, 1.36);
  for (let i = 0; i < 4; i++) k.fz('#59626d', z0 - .015, -1, -.52, .52, .9 + i * .12, .93 + i * .12);
  k.slab('#d9dee3', -(hwC + .02), hwC + .02, .42, .72, z0 - .05, z0 + .2);
  k.fz(PLATE_COMMERCIAL, z0 - .056, -1, -.3, .3, .47, .64);
  for (const s of [-1, 1]) {
    k.side(GLASS, s, z0 + .5, z1 - .3, 1.6, 2.4, hwC, .01);
    k.slab(SLOT.head, s * (hwC - .42), s * (hwC - .12), .92, 1.08, z0 - .015, z0 + .05);
    k.slab(blink(s), s * (hwC - .12), s * (hwC + .012), .92, 1.08, z0 - .015, z0 + .1);
    k.beam(TRIM, v(s * (hwC - .02), 2.15, z0 + .35), v(s * (W / 2 - .02), 2.15, z0 + .08), .04);
    k.slab(TRIM, s * (W / 2 - .06), s * (W / 2 + .02), 1.75, 2.2, z0 + .05, z0 + .12);
  }
}

/** Rear crossmember with lamps, striped under-run guard, plate and mud flaps. */
function heavyRear(k: Kit, hl: number, hw: number, flapZ: number, flapX0: number): void {
  k.slab('#232a33', -(hw - .03), hw - .03, .82, 1.1, hl - .2, hl - .04);
  k.fz(PLATE_COMMERCIAL, hl - .032, 1, -.25, .25, .86, 1.04);
  k.slab('#e9b21e', -1.05, 1.05, .5, .72, hl - .14, hl - .06);
  for (let i = 0; i < 5; i++) {
    const x = -.95 + i * .42;
    k.fz('#1b1f26', hl - .052, 1, x, x + .18, .52, .7);
  }
  for (const s of [-1, 1]) {
    k.slab(SLOT.brake, s * .72, s * 1.0, .87, 1.05, hl - .06, hl - .025);
    k.slab(blink(s), s * 1.0, s * (hw - .04), .87, 1.05, hl - .06, hl - .025);
    k.slab('#111418', s * flapX0, s * (hw - .05), .22, .95, flapZ, flapZ + .04);
  }
}

function buildTruck(): VehicleModel {
  const spec = TD_VEHICLE_SPECS.tata_truck;
  const k = new Kit();
  const hl = spec.length / 2, W = spec.width, hw = W / 2, H = spec.height;
  const r = .52, ra = .6, zF = -hl + 1.25, zR = zF + spec.wheelbase;
  const twF = .3, twR = .56, xF = hw - .05 - twF / 2, xR = hw - .05 - twR / 2;
  const z1 = -1.55, c0 = -1.45, floor = 1.1, deck = 1.22, rail = H - .1;

  heavyCab(k, '#d97706', '#f2b52a', -hl, z1, 2.65, zF, r, ra, hw - .07, W);
  archFill(k, zF, r, ra, .55, xF - twF / 2 - .01);
  // Crown over the cab, part of the cargo body.
  k.prism(SLOT.paint, [[-2.75, 2.66], [-2.55, H], [c0, H], [c0, 2.66]], hw - .03);
  const k00 = v(-(hw - .03), 2.66, -2.75), k10 = v(hw - .03, 2.66, -2.75), k11 = v(hw - .03, H, -2.55), k01 = v(-(hw - .03), H, -2.55);
  k.panel('#f2b52a', k00, k10, k11, k01, .03, .97, .08, .92, .01, v(0, .4, -1));
  k.panel('#c0392b', k00, k10, k11, k01, .2, .8, .3, .7, .016, v(0, .4, -1));

  // Chassis and side gear.
  k.slab('#232a33', -.45, .45, .6, floor, -hl + .15, hl - .15);
  k.slab('#59626d', -1.12, -.62, .58, 1.0, -1.35, -.55);
  k.slab('#2a313b', .62, 1.08, .6, .95, -1.2, -.7);

  // Open cargo body: floor, four walls, ribs and yellow top rails.
  k.slab('#6d5c3d', -hw, hw, floor, deck, c0, hl);
  for (const s of [-1, 1]) {
    k.slab(SLOT.paint, s * (hw - .06), s * hw, deck, rail, c0, hl);
    for (let z = c0 + .45; z < hl - .3; z += .95) k.slab(SLOT.paint, s * hw, s * (hw + .025), deck, rail, z, z + .08);
    k.slab('#f2b52a', s * (hw - .065), s * (hw + .005), rail, H, c0 - .005, hl + .005);
  }
  k.slab(SLOT.paint, -(hw - .06), hw - .06, deck, rail, c0, c0 + .06);
  k.slab(SLOT.paint, -(hw - .06), hw - .06, deck, rail, hl - .06, hl);
  k.slab('#f2b52a', -(hw - .06), hw - .06, rail, H, c0 - .005, c0 + .065);
  k.slab('#f2b52a', -(hw - .06), hw - .06, rail, H, hl - .065, hl + .005);
  // Sacks in the bed.
  k.slab('#a08055', -.9, .3, deck, 1.7, .2, 2.2);
  k.slab('#8f7048', .1, 1.0, deck, 1.55, -1.0, .8);
  // Tailgate art: planks, "HORN OK PLEASE" panel, red skirt.
  const zt = hl + .006, xt = hw - .1;
  k.fz('#6d5c3d', zt, 1, -xt, xt, 2.6, rail - .04);
  for (const y of [2.78, 2.94]) k.fz('#4a3d28', zt + .004, 1, -xt, xt, y, y + .025);
  k.fz('#145657', zt, 1, -xt, xt, 1.55, 2.5);
  k.fz('#ffac42', zt + .004, 1, -xt, xt, 2.42, 2.5);
  k.fz('#ffac42', zt + .004, 1, -xt, xt, 1.55, 1.63);
  for (const [x0, x1] of [[-.85, -.35], [-.2, .15], [.3, .85]]) k.fz('#fff7d2', zt + .008, 1, x0, x1, 1.94, 2.1);
  k.fz('#c0392b', zt, 1, -xt, xt, 1.26, 1.5);
  heavyRear(k, hl, hw, zR + r + .1, .6);

  const wheels: WheelSpot[] = [];
  for (const s of [-1, 1]) wheels.push({ x: s * xF, y: r, z: zF, radius: r, width: twF, steer: true });
  for (const s of [-1, 1]) wheels.push({ x: s * xR, y: r, z: zR, radius: r, width: twR, steer: false });
  return { geometry: k.build(), wheels };
}

function buildMixer(): VehicleModel {
  const spec = TD_VEHICLE_SPECS.cement_mixer;
  const k = new Kit();
  const hl = spec.length / 2, W = spec.width, hw = W / 2;
  const r = .52, ra = .6, zF = -hl + 1.25, zR1 = .95, zR2 = 2.3;
  const twF = .3, twR = .56, xF = hw - .05 - twF / 2, xR = hw - .05 - twR / 2;
  const STEEL = '#2d3540', DRUM_STRIPE = '#f8fafc';

  // White cab with paint-coloured accents, as on most RMC fleet mixers.
  const cabZ1 = -2.15, cabHw = hw - .07;
  heavyCab(k, '#eef1f4', SLOT.paint, -hl, cabZ1, 2.8, zF, r, ra, cabHw, W);
  archFill(k, zF, r, ra, .55, xF - twF / 2 - .01);
  for (const s of [-1, 1]) k.side(SLOT.paint, s, -hl + .1, cabZ1, 1.28, 1.4, cabHw, .012);

  // Chassis rails, mixer subframe and side gear between the axles.
  for (const s of [-1, 1]) {
    k.slab('#1b2028', s * .3, s * .46, .62, .95, -hl + .2, hl - .1);
    k.slab(STEEL, s * .34, s * .56, .95, 1.08, -1.95, 3.85);
    for (const y of [.5, .78]) k.slab('#b8c0c8', s * (hw - .13), s * (hw - .09), y, y + .07, cabZ1 + .1, zR1 - .7);
  }
  k.limb('#9aa3ad', v(-.92, .78, -1.85), v(-.92, .78, -.85), .24, .24, 8);
  k.slab('#2a313b', .6, 1.02, .52, .92, -1.7, -1.05);

  // Water tank across the frame behind the cab.
  k.limb('#d9dee3', v(-.86, 1.5, -1.86), v(.86, 1.5, -1.86), .27, .27, 10);
  for (const s of [-1, 1]) k.slab(STEEL, s * .3, s * .5, 1.08, 1.3, -2.0, -1.72);

  // Drum: egg-shaped lathe on an axis tilted 13 degrees, opening raised at the rear.
  const F = v(0, 1.97, -1.2), tilt = THREE.MathUtils.degToRad(13), span = 4.55;
  const ax = v(0, Math.sin(tilt), Math.cos(tilt));
  const R = F.clone().addScaledVector(ax, span / Math.cos(tilt));
  const len = F.distanceTo(R);
  const C = (t: number) => F.clone().addScaledVector(ax, t * len);
  const prof: [number, number][] = [[0, .5], [.05, .8], [.13, .98], [.24, 1.06], [.36, 1.05], [.48, .98],
    [.6, .87], [.72, .73], [.83, .6], [.92, .46], [1, .48]];
  const seg = 12, ex = v(1, 0, 0), ey = new THREE.Vector3().crossVectors(ax, ex);
  const ring = prof.map(([t, rr]) => Array.from({ length: seg }, (_, j) => {
    const a = (j / seg) * Math.PI * 2;
    return C(t).addScaledVector(ex, rr * Math.cos(a)).addScaledVector(ey, rr * Math.sin(a));
  }));
  const radial = (p: V3) => { const q = p.clone().sub(F); return q.addScaledVector(ax, -q.dot(ax)); };
  const centroid = (a: V3, b: V3, c: V3) => a.clone().add(b).add(c).multiplyScalar(1 / 3);
  // Quads split along the (i, j) to (i+1, j+1) diagonal, so a stripe of whole triangles between
  // two diagonals forms a clean helix: two white bands wind round the drum.
  const stripe = (n: number, i: number) => i > 0 && i < prof.length - 2 && ((n % 6) + 6) % 6 < 2;
  for (let i = 0; i + 1 < prof.length; i++) {
    for (let j = 0; j < seg; j++) {
      const j1 = (j + 1) % seg;
      const p00 = ring[i][j], p10 = ring[i + 1][j], p11 = ring[i + 1][j1], p01 = ring[i][j1];
      k.tri(p00, p10, p11, stripe(j - i - 1, i) ? DRUM_STRIPE : SLOT.paint, radial(centroid(p00, p10, p11)));
      k.tri(p00, p11, p01, stripe(j - i, i) ? DRUM_STRIPE : SLOT.paint, radial(centroid(p00, p11, p01)));
    }
  }
  const nose = C(0).addScaledVector(ax, -.16), mouth = C(1).addScaledVector(ax, -.12);
  for (let j = 0; j < seg; j++) {
    const j1 = (j + 1) % seg, last = ring[prof.length - 1];
    k.tri(ring[0][j], ring[0][j1], nose, SLOT.paint, ax.clone().negate());
    k.tri(last[j], last[j1], mouth, '#1b1f26', ax);
  }
  // Track ring and the rear rollers it runs on.
  const tTrack = .78, rTrack = .67;
  k.limb('#39424d', C(tTrack - .015), C(tTrack + .015), rTrack + .022, rTrack + .018, 12);
  for (const s of [-1, 1]) {
    const roll = C(tTrack).addScaledVector(ex, s * (rTrack + .08) * .76).addScaledVector(ey, -(rTrack + .08) * .65);
    k.limb('#1b1f26', roll.clone().addScaledVector(ax, -.09), roll.clone().addScaledVector(ax, .09), .1, .1, 8);
    // Rear support legs from the subframe up to each roller.
    k.beam(STEEL, v(s * .48, 1.06, roll.z - .55), roll, .12);
    k.beam(STEEL, v(s * .48, 1.06, roll.z + .55), roll, .12);
  }
  // Front pedestal with the drum's drive gearbox on top.
  k.prism(STEEL, [[-1.62, 1.05], [-.85, 1.05], [-1.12, 1.68], [-1.5, 1.68]], taper(1.05, .55, 1.68, .32));
  k.limb('#39424d', C(0).addScaledVector(ax, -.12), C(0).addScaledVector(ax, -.45), .3, .26, 8);

  // Rear frame carrying the hopper, feed hopper above the opening, discharge chute below it.
  const top = 3.06;
  for (const s of [-1, 1]) k.beam(STEEL, v(s * .5, 1.06, 3.8), v(s * .4, top, 3.48), .1);
  k.beam(STEEL, v(-.46, top, 3.48), v(.46, top, 3.48), .1);
  k.block('#4a5560', v(0, top - .1, 3.5), v(0, 3.46, 3.56), .38, .34, .86, .7);
  k.slab('#1b1f26', -.37, .37, 3.46, 3.465, 3.27, 3.85);
  k.block('#5b6672', v(0, 2.74, 3.52), v(0, 2.22, 3.96), .42, .05);
  for (const s of [-1, 1]) k.block('#4a5560', v(s * .21, 2.74, 3.53), v(s * .21, 2.22, 3.97), .03, .14);
  // Folded extension chute stowed on the right side of the rear frame.
  k.block('#5b6672', v(.68, 1.3, 3.55), v(.7, 2.35, 3.38), .05, .36);

  // Ladder up the rear left to a small platform beside the hopper.
  const lad0 = v(-.78, .72, 3.98), lad1 = v(-.7, 3.02, 3.66);
  for (const dx of [-.17, .17]) k.beam('#9aa3ad', lad0.clone().add(v(dx, 0, 0)), lad1.clone().add(v(dx, 0, 0)), .04);
  for (let i = 1; i < 8; i++) {
    const p = lad0.clone().lerp(lad1, i / 8);
    k.beam('#9aa3ad', p.clone().add(v(-.17, 0, 0)), p.clone().add(v(.17, 0, 0)), .03);
  }
  k.slab('#4a5560', -1.0, -.45, top - .04, top, 3.25, 3.7);
  k.beam('#9aa3ad', v(-.98, top, 3.28), v(-.98, 3.42, 3.3), .035);
  k.beam('#9aa3ad', v(-.98, 3.42, 3.3), v(-.98, 3.42, 3.68), .035);

  // Mudguards over the rear tandem.
  for (const s of [-1, 1]) {
    k.prism('#15181d', [[zR1 - .74, .86], [zR1 - .6, 1.2], [zR2 + .6, 1.2], [zR2 + .74, .86], [zR2 + .68, .84],
      [zR2 + .55, 1.14], [zR1 - .55, 1.14], [zR1 - .68, .84]], .31, s * xR);
  }
  heavyRear(k, hl, hw, zR2 + r + .1, .6);

  const wheels: WheelSpot[] = [];
  for (const s of [-1, 1]) wheels.push({ x: s * xF, y: r, z: zF, radius: r, width: twF, steer: true });
  for (const zc of [zR1, zR2]) for (const s of [-1, 1]) wheels.push({ x: s * xR, y: r, z: zc, radius: r, width: twR, steer: false });
  return { geometry: k.build(), wheels };
}

// ---------------------------------------------------------------------------------------------

const models = new Map<TDVehicleKind, VehicleModel>();

export function buildVehicleModel(kind: TDVehicleKind): VehicleModel {
  let model = models.get(kind);
  if (model) return model;
  const spec = TD_VEHICLE_SPECS[kind];
  if (spec.isTwoWheeler) model = buildTwoWheeler(kind);
  else if (kind === 'auto') model = buildAuto();
  else if (kind === 'pmpml_bus' || kind === 'shivneri_bus') model = buildBus(kind);
  else if (kind === 'tata_truck') model = buildTruck();
  else if (kind === 'cement_mixer') model = buildMixer();
  else model = buildCar(kind);
  models.set(kind, model);
  return model;
}

let wheelGeometry: THREE.BufferGeometry | null = null;

/** Unit wheel: radius 1, width 1, axle along X, centred at origin. Tyre + rim/hub via vertex colours. */
export function buildWheelGeometry(): THREE.BufferGeometry {
  if (wheelGeometry) return wheelGeometry;
  const k = new Kit();
  const toX = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  // Tyre, then a lighter rim and dark hub that stand slightly proud of each sidewall.
  k.geo(new THREE.CylinderGeometry(1, 1, 1, 16, 1), '#14171c', toX);
  k.geo(new THREE.CylinderGeometry(.6, .6, 1.06, 16, 1), '#8d969f', toX);
  k.geo(new THREE.CylinderGeometry(.2, .2, 1.1, 8, 1), '#4b5560', toX);
  wheelGeometry = k.build();
  return wheelGeometry;
}

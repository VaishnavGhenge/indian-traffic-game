import * as THREE from 'three/webgpu';
import { courses, type Course } from '../Courses';
import { sections, type Section } from '../RoadSections';
import {
  TD_DIVIDER_X, TD_FORWARD_LANES, TD_MAIN_LEFT_EDGE, TD_MEDIAN_HALF, TD_METRO_WORK_END, TD_METRO_WORK_START,
  TD_MULA_END, TD_MULA_START, TD_SERVICE_MERGES, TD_SERVICE_OUTER, TD_SPEED_CAM_S,
} from '../TopDownTypes';
import { Buckets, Geom } from './Geom';
import { labelMaterial, propGlow, type PropAsset, type PropName, type PropPart } from './PropAssets';
import { hillsMacro, RoadFrame, S_MIN } from './RoadFrame';
import { StaticBatch, type Piece } from './StaticBatch';
import * as Tex from './Textures';
import type { WorldMaterials } from './WorldMaterials';

export { createWorldMaterials, type WorldMaterials } from './WorldMaterials';

const CHUNK = 200;
/** Prop instances are culled per 80 m of road. */
const PROP_CHUNK = 80;
/** Lamp heads in the street lamp's own space (its extras.lights), used until the model loads. */
const LAMP_LIGHTS = [[0, 9.315, -2.24], [0, 9.315, 2.24]] as const;
const KM_CAP = new THREE.Color('#f2b705');
const MIRROR_X = new THREE.Matrix4().makeScale(-1, 1, 1);
/** Props past these distances are not drawn: small ones, and buildings, billboards and gantries. */
const PROP_REACH = 300;
const BIG_PROP_REACH = 600;
const BIG_PROPS = new Set<PropName>(['building_a', 'building_b', 'building_c', 'billboard', 'gantry_sign']);
/** Further than this from the eye a prop cannot shade the sun's shadow square (see Environment). */
const SHADOW_REACH = 130;
const JERSEY_TILE = 3;
const RAIL_TILE = 4;
/** Distance between the gantry's column centres. */
const GANTRY_SPAN = 15.2;
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const v3 = (p: ArrayLike<number>) => new THREE.Vector3(p[0], p[1], p[2]);
const chunkOf = (s: number) => Math.floor((s - S_MIN) / CHUNK);
export const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
/** Opaque scenery draws after the vehicles (order 0) and roughly front to back, so hidden ground is never shaded. */
const DRAW_ORDER: Record<string, number> = { track: .2, gravel: .3, solid: .1, kerb: .1, tunnelInner: .1, road: .2, tunnelRoad: .2, service: .2, verge: .3, facade: .3, facadeBrick: .3 };
const TERRAIN_ORDER = .4;
const TUNNEL_H = 5.4;
const MOUND_H = 7.8;
const PARAPET_H = .95;

export function hash(n: number) {
  n = Math.imul(n ^ 61, 0x27d4eb2d) ^ (n >>> 15);
  n = Math.imul(n, 0x165667b1);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

/** Smooth value noise for rolling terrain. */
function noise2(x: number, z: number) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const h = (a: number, b: number) => hash(a * 374761 + b * 668265263);
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = h(xi, zi), b = h(xi + 1, zi), c = h(xi, zi + 1), d = h(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, z: number) {
  return noise2(x, z) * .55 + noise2(x * 2.1 + 17, z * 2.1 - 9) * .3 + noise2(x * 4.3 - 5, z * 4.3 + 3) * .15;
}

interface Nearest { s: number; lat: number; d: number }

/**
 * Static scenery for one course, built once and reused for every race on it.
 * Everything is placed through RoadFrame.point(), so the road, kerbs, walls,
 * decks and terrain share one coordinate system and cannot drift apart.
 */
export class World {
  readonly group = new THREE.Group();
  readonly frame: RoadFrame;
  /** Divider walls across service merges: shown only when the service road is closed. */
  protected mergeWalls = new THREE.Group();
  protected finish = new THREE.Group();
  protected finishLength = -1;
  readonly lampHeads: THREE.Vector3[] = [];
  readonly lampPools: { s: number; lat: number }[] = [];
  readonly tunnelLights: THREE.Mesh[] = [];
  protected speedCamLamp?: THREE.Mesh;
  protected disposables: { dispose(): void }[] = [];
  /** Where each glTF prop goes; filled while building, instanced by useProps(). */
  protected placements = new Map<PropName, Placed[]>();
  /** Procedural stand-ins, removed when the prop's model arrives. */
  protected fallbacks = new Map<PropName, THREE.Object3D[]>();
  protected singles: Single[] = [];
  protected buildingSpots: BuildingSpot[] = [];
  protected propBatches: PropBatch[] = [];
  protected statics: StaticBatch[] = [];
  protected propsUsed = false;
  protected assets?: ReadonlyMap<PropName, PropAsset>;
  protected p = [0, 0, 0];
  protected q = [0, 0, 0];

  constructor(readonly course: Course, protected readonly mats: WorldMaterials, protected readonly aniso: number) {
    this.frame = new RoadFrame(course);
    this.build();
    this.group.add(this.mergeWalls, this.finish);
    this.setShadows();
    this.settle();
  }

  protected build() {
    const course = this.course;
    const b = new Buckets();
    this.buildRoad(b);
    this.buildMedian(b);
    this.buildService(b);
    this.buildDividers(b);
    this.buildBridge(b);
    for (const z of sections[course]) {
      if (z.kind === 'flyover') this.buildFlyover(b, z);
      if (z.kind === 'tunnel') this.buildTunnel(b, z);
      if (z.kind === 'hairpin') this.buildHairpin(b, z);
    }
    this.buildPassRails(b);
    this.buildHazards(b);
    if (course === 'city') this.buildMetro(b);
    this.buildBuildings(b);
    this.emit(b);
    this.buildTerrain();
    this.buildWater();
    this.buildProps();
    this.buildSigns();
  }

  /** Nothing here moves: compute world matrices once, and spare the renderer walking the scenery every frame. */
  protected settle() {
    THREE.Object3D.prototype.updateMatrixWorld.call(this.group, true);
    this.group.updateMatrixWorld = () => {};
  }

  protected addStatic(pieces: Piece[], material: THREE.Material, renderOrder = 0) {
    const batch = new StaticBatch(pieces, material);
    batch.mesh.renderOrder = renderOrder;
    this.disposables.push(batch.mesh.geometry);
    this.statics.push(batch);
    this.group.add(batch.mesh);
    return batch.mesh;
  }

  /**
   * Who takes part in the sun shadow pass. Ground surfaces only receive; walls,
   * decks, buildings and props also cast. Decals, glows and water do neither.
   */
  protected setShadows() {
    const m = this.mats;
    const c = this.course;
    const ground = new Set<THREE.Material>([m.road, m.service, m.kerb, m.verge, m.track, m.gravel, m.terrain(c, true), m.terrain(c, false)]);
    // The bore casts so the sun cannot reach the road under it.
    const casters = new Set<THREE.Material>([m.solid, m.facade, m.facadeBrick, m.tunnelInner]);
    this.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const mat = Array.isArray(o.material) ? o.material[0] : o.material;
      if (ground.has(mat)) o.receiveShadow = true;
      else if (casters.has(mat) || o instanceof THREE.InstancedMesh) o.castShadow = o.receiveShadow = true;
    });
  }

  // ---------------------------------------------------------------- helpers

  protected pt(s: number, lat: number, h = 0, deck?: boolean) {
    return this.frame.point(s, lat, h, [0, 0, 0], deck);
  }

  /** Paved strip between two lateral edges, textured across u and along v. */
  protected ribbon(g: Geom, s0: number, s1: number, left: (s: number) => number, right: (s: number) => number,
    opts: { lift?: number; deck?: boolean; color?: THREE.ColorRepresentation; u?: [number, number]; vScale?: number; step?: number } = {}) {
    const step = opts.step ?? 2;
    const lift = opts.lift ?? 0;
    const [u0, u1] = opts.u ?? [0, 1];
    const vs = opts.vScale ?? Tex.ROAD_V;
    const color = opts.color ?? '#ffffff';
    const n = Math.max(1, Math.ceil((s1 - s0) / step));
    for (let i = 0; i < n; i++) {
      const a = s0 + (s1 - s0) * i / n, c = s0 + (s1 - s0) * (i + 1) / n;
      const la = left(a), ra = right(a), lc = left(c), rc = right(c);
      g.quad(this.pt(a, la, lift, opts.deck), this.pt(a, ra, lift, opts.deck), this.pt(c, rc, lift, opts.deck), this.pt(c, lc, lift, opts.deck),
        color, [u0, a / vs], [u1, a / vs], [u1, c / vs], [u0, c / vs]);
    }
  }

  /** Vertical strip along the road at lateral(s), from h0 to h1 above the surface. */
  protected wall(g: Geom, s0: number, s1: number, lat: (s: number) => number, h0: number, h1: number,
    color: THREE.ColorRepresentation | ((s: number) => THREE.ColorRepresentation), deck?: boolean, step = 2) {
    const n = Math.max(1, Math.ceil((s1 - s0) / step));
    for (let i = 0; i < n; i++) {
      const a = s0 + (s1 - s0) * i / n, c = s0 + (s1 - s0) * (i + 1) / n;
      const col = typeof color === 'function' ? color((a + c) / 2) : color;
      g.quad(this.pt(a, lat(a), h0, deck), this.pt(c, lat(c), h0, deck), this.pt(c, lat(c), h1, deck), this.pt(a, lat(a), h1, deck), col);
    }
  }

  /** Solid rail with a top and two faces, e.g. kerbs, parapets, divider walls. */
  protected rail(g: Geom, s0: number, s1: number, lat: (s: number) => number, width: number, h0: number, h1: number,
    color: THREE.ColorRepresentation | ((s: number) => THREE.ColorRepresentation), top: THREE.ColorRepresentation, deck?: boolean, step = 2) {
    const l = (s: number) => lat(s) - width / 2, r = (s: number) => lat(s) + width / 2;
    this.wall(g, s0, s1, l, h0, h1, color, deck, step);
    this.wall(g, s0, s1, r, h0, h1, color, deck, step);
    this.ribbon(g, s0, s1, l, r, { lift: h1, deck, color: top, step });
  }

  /** Split [a, b] into per-chunk pieces so each mesh stays small enough to cull. */
  protected *spans(a: number, b: number): Generator<[number, number, number]> {
    let s = a;
    while (s < b) {
      const c = chunkOf(s + 1e-6);
      const end = Math.min(b, S_MIN + (c + 1) * CHUNK);
      yield [c, s, end];
      s = end;
    }
  }

  /** Ranges where a predicate holds, sampled every metre. */
  protected ranges(a: number, b: number, test: (s: number) => boolean): [number, number][] {
    const out: [number, number][] = [];
    let start: number | null = null;
    for (let s = a; s <= b; s += 1) {
      const ok = test(s);
      if (ok && start === null) start = s;
      if ((!ok || s + 1 > b) && start !== null) { out.push([start, ok ? s : s - 1]); start = null; }
    }
    return out.filter(([x, y]) => y > x);
  }

  // ---------------------------------------------------------------- road

  protected buildRoad(b: Buckets) {
    const f = this.frame, end = f.sMax;
    // Inside a bore the asphalt is unlit; its vertex colour sets how bright the tunnel lamps make it.
    for (const lit of [true, false]) {
      const bucket = lit ? 'road' : 'tunnelRoad', color = lit ? '#ffffff' : '#c9d0d8';
      for (const [x, y] of this.ranges(S_MIN, end, s => !f.tunnelAt(s) === lit)) {
        for (const [c, a, z] of this.spans(x, y)) {
          this.ribbon(b.get(c, bucket), a, z, s => f.mainLeft(s), () => -TD_MEDIAN_HALF, { u: [0, 1], color });
        }
      }
      for (const [x, y] of this.ranges(S_MIN, end, s => f.twoWay(s) && !f.tunnelAt(s) === lit)) {
        for (const [c, a, z] of this.spans(x, y)) {
          this.ribbon(b.get(c, bucket), a, z, () => TD_MEDIAN_HALF, s => -f.mainLeft(s), { u: [1, 0], color });
        }
      }
    }
    // One-way pass: the shoulder to the outer edge replaces the median.
    for (const [x, y] of this.ranges(S_MIN, end, s => !f.twoWay(s))) {
      for (const [c, a, z] of this.spans(x, y)) {
        this.ribbon(b.get(c, 'solid'), a, z, () => -TD_MEDIAN_HALF, () => -.6, { color: '#5d5e61' });
      }
    }
    // Gutter between the main kerb and the divider, at ground level.
    for (const [x, y] of this.ranges(S_MIN, end, s => f.hasService(s))) {
      for (const [c, a, z] of this.spans(x, y)) {
        this.ribbon(b.get(c, 'solid'), a, z, () => TD_DIVIDER_X, s => f.mainLeft(s), { color: '#55575a', deck: false });
      }
    }
    for (const [x, y] of this.ranges(S_MIN, end, s => f.hasService(s) && f.twoWay(s))) {
      for (const [c, a, z] of this.spans(x, y)) {
        this.ribbon(b.get(c, 'solid'), a, z, s => -f.mainLeft(s), () => -TD_DIVIDER_X, { color: '#55575a', deck: false });
      }
    }
  }

  protected buildMedian(b: Buckets) {
    const f = this.frame;
    for (const [x, y] of this.ranges(S_MIN, f.sMax, s => f.twoWay(s) && !f.tunnelAt(s))) {
      for (const [c, a, z] of this.spans(x, y)) {
        // Painted kerbs (texture v repeats every 6 m: 3 m white, 3 m black).
        for (const side of [-1, 1]) {
          const lat = side * TD_MEDIAN_HALF;
          const g = b.get(c, 'kerb');
          const n = Math.ceil((z - a) / 2);
          for (let i = 0; i < n; i++) {
            const s0 = a + (z - a) * i / n, s1 = a + (z - a) * (i + 1) / n;
            g.quad(this.pt(s0, lat, 0), this.pt(s1, lat, 0), this.pt(s1, lat, .24), this.pt(s0, lat, .24), '#ffffff',
              [0, s0 / 6], [0, s1 / 6], [1, s1 / 6], [1, s0 / 6]);
          }
        }
        this.ribbon(b.get(c, 'solid'), a, z, () => -TD_MEDIAN_HALF, () => -TD_MEDIAN_HALF + .35, { lift: .24, color: '#8a7f6d' });
        this.ribbon(b.get(c, 'solid'), a, z, () => TD_MEDIAN_HALF - .35, () => TD_MEDIAN_HALF, { lift: .24, color: '#8a7f6d' });
        this.ribbon(b.get(c, 'verge'), a, z, () => -TD_MEDIAN_HALF + .35, () => TD_MEDIAN_HALF - .35, { lift: .3, color: '#4d6a3a' });
        for (const side of [-1, 1]) this.wall(b.get(c, 'solid'), a, z, () => side * (TD_MEDIAN_HALF - .35), .24, .3, '#6b5f4c');
      }
    }
  }

  protected buildService(b: Buckets) {
    const f = this.frame;
    for (const [x, y] of this.ranges(S_MIN, f.sMax, s => f.hasService(s))) {
      for (const [c, a, z] of this.spans(x, y)) {
        this.ribbon(b.get(c, 'service'), a, z, () => TD_SERVICE_OUTER, () => TD_DIVIDER_X, { deck: false });
        this.rail(b.get(c, 'solid'), a, z, () => TD_SERVICE_OUTER - .3, .6, 0, .2, '#bdb7aa', '#d6d2c7', false);
      }
    }
    for (const [x, y] of this.ranges(S_MIN, f.sMax, s => f.hasService(s) && f.twoWay(s))) {
      for (const [c, a, z] of this.spans(x, y)) {
        this.ribbon(b.get(c, 'service'), a, z, () => -TD_DIVIDER_X, () => -TD_SERVICE_OUTER, { deck: false, u: [1, 0] });
        this.rail(b.get(c, 'solid'), a, z, () => -TD_SERVICE_OUTER + .3, .6, 0, .2, '#bdb7aa', '#d6d2c7', false);
      }
    }
  }

  protected buildDividers(b: Buckets) {
    const f = this.frame;
    const merge = (s: number) => TD_SERVICE_MERGES.some(m => s >= m.start && s <= m.end);
    const wallOk = (s: number) => f.hasService(s) && !f.tunnelAt(s);
    // Jersey barriers between the carriageways and the service roads.
    for (const [x, y] of this.ranges(S_MIN, f.sMax, s => wallOk(s) && !merge(s))) {
      for (const [c, a, z] of this.spans(x, y)) this.rail(b.get(c, 'solid@jersey_barrier'), a, z, () => TD_DIVIDER_X, .64, 0, .9, '#cfccc2', '#e2dfd5', false);
      this.tile('jersey_barrier', JERSEY_TILE, x, y, () => TD_DIVIDER_X, 1, { deck: false });
    }
    for (const [x, y] of this.ranges(S_MIN, f.sMax, s => wallOk(s) && f.twoWay(s))) {
      for (const [c, a, z] of this.spans(x, y)) this.rail(b.get(c, 'solid@jersey_barrier'), a, z, () => -TD_DIVIDER_X, .64, 0, .9, '#cfccc2', '#e2dfd5', false);
      this.tile('jersey_barrier', JERSEY_TILE, x, y, () => -TD_DIVIDER_X, -1, { deck: false });
    }
    // Merge gaps: an apron normally, a wall when the service road is closed.
    const wallGeom = new Geom();
    for (const m of TD_SERVICE_MERGES) {
      if (m.start > f.sMax) continue;
      for (const [x, y] of this.ranges(m.start, Math.min(m.end, f.sMax), wallOk)) {
        this.rail(wallGeom, x, y, () => TD_DIVIDER_X, .64, 0, .9, '#cfccc2', '#e2dfd5', false);
        this.tile('jersey_barrier', JERSEY_TILE, x, y, () => TD_DIVIDER_X, 1, { deck: false, parent: this.mergeWalls });
      }
    }
    if (!wallGeom.empty) {
      const mesh = this.mesh(wallGeom, this.mats.solid);
      this.mergeWalls.add(mesh);
      this.addFallback('jersey_barrier', mesh);
    }
  }

  setServiceClosed(closed: boolean) { this.mergeWalls.visible = closed; }

  // ---------------------------------------------------------------- structures

  protected buildBridge(b: Buckets) {
    const f = this.frame;
    const a = TD_MULA_START - 4, z = TD_MULA_END + 4;
    const outer = (s: number) => f.mainLeft(s) - .7;
    for (const [c, s0, s1] of this.spans(a, z)) {
      const g = b.get(c, 'solid');
      for (const side of [-1, 1]) {
        const lat = (s: number) => side * -outer(s);
        // Parapet and the deck edge below it.
        this.rail(g, s0, s1, s => side * -(f.mainLeft(s) - .35), .7, 0, 1.1, '#cbc5b8', '#ddd8cc');
        this.wall(g, s0, s1, lat, -1.6, 0, '#a9a397');
      }
      this.ribbon(g, s0, s1, s => outer(s), s => -outer(s), { lift: -1.6, color: '#8e897f' });
    }
    // Piers into the river bed.
    const g = b.get(chunkOf(TD_MULA_START + 100), 'solid');
    for (let s = TD_MULA_START + 28; s < TD_MULA_END - 20; s += 36) {
      for (const lat of [-9, 9]) {
        const p = this.pt(s, lat, -1.6);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], -9, p[2]),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(s)), new THREE.Vector3(5, p[1] + 9, 2.2));
        g.box(m, '#9b968b');
      }
    }
  }

  protected buildFlyover(b: Buckets, z: Section) {
    const f = this.frame;
    const outer = (s: number) => f.mainLeft(s) - .45;
    const s0 = z.start, s1 = z.end;
    const stripe = (s: number) => Math.floor(s / 5) % 2 ? '#fbc341' : '#2b3742';
    for (const [c, a, e] of this.spans(s0, s1)) {
      const g = b.get(c, 'solid');
      for (const side of [-1, 1]) {
        const lat = (s: number) => side * -outer(s);
        this.rail(g, a, e, s => side * -(f.mainLeft(s) - .22), .44, 0, PARAPET_H, stripe, '#d2d8dc', true);
        // Fascia from the parapet foot down to the deck soffit, or to the ground on low ramps.
        const n = Math.ceil((e - a) / 2);
        for (let i = 0; i < n; i++) {
          const sa = a + (e - a) * i / n, sb = a + (e - a) * (i + 1) / n;
          const da = f.deck(sa), db = f.deck(sb);
          const low = (d: number) => d < 2.2 ? -d : -1.1;
          const pa = this.pt(sa, lat(sa), 0, true), pb = this.pt(sb, lat(sb), 0, true);
          g.quad([pa[0], pa[1] + low(da), pa[2]], [pb[0], pb[1] + low(db), pb[2]], pb, pa, '#a7a297');
        }
      }
      // Soffit under the deck.
      this.ribbon(g, a, e, s => outer(s), s => -outer(s), { lift: -1.1, deck: true, color: '#77746c' });
    }
    // Twin-column piers wherever the deck is high enough to see under.
    const g = b.get(chunkOf((s0 + s1) / 2), 'solid');
    for (let s = s0 + 12; s < s1 - 6; s += 24) {
      if (f.deck(s) < 2.2) continue;
      for (const lat of [-8.2, 8.2]) {
        const top = this.pt(s, lat, -1.1, true), base = this.pt(s, lat, 0, false);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(base[0], base[1], base[2]),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(s)),
          new THREE.Vector3(1.4, top[1] - base[1], 1.4));
        g.box(m, '#b3ada1');
        const cap = new THREE.Matrix4().compose(new THREE.Vector3(top[0], top[1] - .9, top[2]),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(s)), new THREE.Vector3(6.5, .9, 1.8));
        g.box(cap, '#a39d91');
      }
    }
  }

  protected buildTunnel(b: Buckets, z: Section) {
    const f = this.frame;
    const s0 = z.start, s1 = z.end;
    const boxL = TD_DIVIDER_X, boxR = -TD_DIVIDER_X;
    const top = this.course === 'hills' ? MOUND_H + 2 : MOUND_H;
    const two = f.twoWay((s0 + s1) / 2);
    const right = two ? boxR : -TD_MEDIAN_HALF + .4;
    for (const [c, a, e] of this.spans(s0, s1)) {
      const g = b.get(c, 'solid');
      // The bore is lit by its own lamps, so it is unlit and these are the colours on screen.
      const bore = b.get(c, 'tunnelInner');
      const stripe = (s: number) => Math.floor(s / 5) % 2 ? '#5e6976' : '#56616e';
      // Bore walls with a reflector band, and the ceiling.
      for (const side of two ? [-1, 1] : [-1]) {
        const outer = (s: number) => side * -f.mainLeft(s);
        const inner = () => side * TD_MEDIAN_HALF;
        this.wall(bore, a, e, outer, 0, TUNNEL_H, stripe);
        this.wall(bore, a, e, inner, 0, TUNNEL_H, '#4d5865');
        this.wall(bore, a, e, outer, .68, .78, s => Math.floor(s / 5) % 2 ? '#f5c249' : '#64748b');
        this.wall(bore, a, e, inner, .68, .78, s => Math.floor(s / 5) % 2 ? '#7dd3fc' : '#475569');
        this.ribbon(bore, a, e, s => Math.min(outer(s), inner()), s => Math.max(outer(s), inner()), { lift: TUNNEL_H, color: '#2b3441' });
      }
      // Fill between the bores and above them up to the mound.
      this.ribbon(b.get(c, 'verge'), a, e, () => boxL, () => right, { lift: top, color: this.course === 'city' ? '#7f9a5c' : '#6b7e50' });
      this.wall(g, a, e, () => boxL, 0, top, '#8d8a82');
      this.wall(g, a, e, () => right, 0, top, '#8d8a82');
      // Ceiling luminaires every 10 m.
      const lights = new Geom();
      for (let s = Math.ceil(a / 10) * 10; s < e; s += 10) {
        for (const lat of two ? [-10.6, -4.4, 4.4, 10.6] : [-10.6, -4.4]) {
          lights.quad(this.pt(s, lat - .9, TUNNEL_H - .04), this.pt(s, lat + .9, TUNNEL_H - .04),
            this.pt(s + 1.6, lat + .9, TUNNEL_H - .04), this.pt(s + 1.6, lat - .9, TUNNEL_H - .04), '#fff1c4');
        }
      }
      if (!lights.empty) {
        const m = this.mesh(lights, this.mats.glow);
        this.group.add(m);
      }
    }
    // Portal headwalls with an opening per bore and a lintel above.
    for (const [ps, dir] of [[s0, 1], [s1, -1]] as const) {
      const g = b.get(chunkOf(ps), 'solid');
      const face = (l0: number, l1: number, h0: number, h1: number, col: string) =>
        g.quad(this.pt(ps, l0, h0), this.pt(ps, l1, h0), this.pt(ps, l1, h1), this.pt(ps, l0, h1), col);
      const ml = f.mainLeft(ps);
      // Pillars, then the lintel above the bores. No two faces overlap, so none can z-fight.
      face(boxL, ml, 0, top, '#4d555c');
      face(-TD_MEDIAN_HALF, two ? TD_MEDIAN_HALF : right, 0, TUNNEL_H, '#4d555c');
      if (two) face(-ml, right, 0, top, '#4d555c');
      face(ml, two ? -ml : right, TUNNEL_H, top, '#3a444d');
      // Yellow clearance band, 3 cm proud of the face.
      const band = (l0: number, l1: number) => g.quad(this.pt(ps - dir * .03, l0, TUNNEL_H - .16), this.pt(ps - dir * .03, l1, TUNNEL_H - .16),
        this.pt(ps - dir * .03, l1, TUNNEL_H), this.pt(ps - dir * .03, l0, TUNNEL_H), '#e8b942');
      band(ml, -TD_MEDIAN_HALF);
      if (two) band(TD_MEDIAN_HALF, -ml);
      // Coping that overhangs the face slightly.
      const o = dir * -.6;
      g.quad(this.pt(ps + o, boxL, top), this.pt(ps + o, right, top), this.pt(ps, right, top), this.pt(ps, boxL, top), '#7f8384');
      if (dir === 1) this.portalSign(ps, ml, -TD_MEDIAN_HALF, top);
    }
  }

  protected portalSign(s: number, l: number, r: number, top: number) {
    const tex = Tex.labelTexture('↓   TUNNEL   ↓', { w: 512, h: 64, bg: '#1c2630', fg: '#ffe87b', aniso: this.aniso });
    this.disposables.push(tex);
    const width = Math.abs(r - l) * .8;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.2), new THREE.MeshLambertMaterial({ map: tex }));
    const p = this.pt(s - .08, (l + r) / 2, (TUNNEL_H + top) / 2);
    plane.position.set(p[0], p[1], p[2]);
    plane.rotation.y = -this.frame.heading(s);
    this.group.add(plane);
  }

  protected buildHairpin(b: Buckets, z: Section) {
    // Chevron boards on the outside of the turn, pointing the way it bends, and a curve warning before it.
    // The models point right; direction -1 bends left.
    const f = this.frame;
    const mirror = z.direction === -1;
    const warn = z.start - 80;
    this.place('curve_sign', { s: warn, m: this.facing(warn, TD_SERVICE_OUTER - 1.4, Math.PI), mirror });
    for (let s = z.start - 30; s < z.end; s += 10) {
      const lat = z.direction === -1 ? -1.0 : TD_SERVICE_OUTER - .9;
      this.place('chevron_sign', { s, m: this.facing(s, lat, Math.PI), mirror });
      const g = b.get(chunkOf(s), 'solid@chevron_sign');
      const base = this.pt(s, lat, 0, false);
      const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(s));
      g.box(new THREE.Matrix4().compose(v3(base), rot, new THREE.Vector3(.14, 1.3, .14)), '#3a454d');
      g.box(new THREE.Matrix4().compose(new THREE.Vector3(base[0], base[1] + 1.25, base[2]), rot, new THREE.Vector3(1.3, 1.2, .08)), '#202a32');
      const face = new THREE.Matrix4().compose(new THREE.Vector3(base[0], base[1] + 1.3, base[2]), rot, new THREE.Vector3(1.15, 1.1, .1));
      g.box(face, '#f0b835');
    }
  }

  /** Guardrails on the pass wherever the ground falls away from the road edge. */
  protected buildPassRails(b: Buckets) {
    if (this.course !== 'hills') return;
    const f = this.frame;
    for (const side of [-1, 1]) {
      const lat = (s: number) => side > 0 ? -.75 : TD_SERVICE_OUTER - .75;
      const drops = (s: number) => {
        if (!f.onPass(s) && !(s > 1500 && s < 2700)) return false;
        const p = this.pt(s, lat(s) + side * 8, 0);
        return this.rawGround(p[0], p[2], s, lat(s) + side * 8) < f.ground(s) - 1.5;
      };
      for (const [x, y] of this.ranges(1500, Math.min(2700, f.sMax), drops)) {
        // The rail faces the road: on the right edge the road lies to its left.
        this.tile('guard_rail', RAIL_TILE, x, y, lat, -side, { deck: false });
        for (const [c, a, e] of this.spans(x, y)) {
          const g = b.get(c, 'solid@guard_rail');
          this.wall(g, a, e, lat, .55, .9, '#c7ccc7', false);
          this.wall(g, a, e, lat, .7, .76, '#6d787d', false);
          for (let s = Math.ceil(a / 4) * 4; s < e; s += 4) {
            const p = this.pt(s, lat(s) - side * .12, 0, false);
            g.box(new THREE.Matrix4().compose(v3(p), new THREE.Quaternion(), new THREE.Vector3(.14, .92, .14)), '#333d44');
          }
        }
      }
    }
  }

  protected buildHazards(b: Buckets) {
    const f = this.frame;
    if (f.sMax < TD_METRO_WORK_START) return;
    // Metro works: cones along the taper and barricade blocks in the closed lane.
    const lane2Left = TD_FORWARD_LANES[2] - 1.78;
    for (let s = TD_METRO_WORK_START; s <= TD_METRO_WORK_END; s += 8) {
      const taper = Math.min(1, (s - TD_METRO_WORK_START) / 26);
      const lat = -TD_MEDIAN_HALF - .35 + taper * (lane2Left + TD_MEDIAN_HALF + .35);
      this.cone(b.get(chunkOf(s), 'solid'), s, lat);
    }
    for (const s of [TD_METRO_WORK_START + 30, TD_METRO_WORK_START + 75, TD_METRO_WORK_START + 125]) {
      const g = b.get(chunkOf(s), 'solid');
      const p = this.pt(s, TD_FORWARD_LANES[2], 0);
      const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(s));
      g.box(new THREE.Matrix4().compose(v3(p), rot, new THREE.Vector3(2.8, .75, .6)), '#1d4ed8');
      g.box(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1] + .75, p[2]), rot, new THREE.Vector3(2.8, .25, .6)), '#ec4899');
    }
    // Work-zone hatching and the speed camera strip.
    const hatch = new Geom();
    this.ribbon(hatch, TD_METRO_WORK_START + 22, TD_METRO_WORK_END, () => lane2Left, () => -TD_MEDIAN_HALF - .2, { lift: .02, color: '#4a6fd0' });
    this.ribbon(hatch, TD_SPEED_CAM_S - .5, TD_SPEED_CAM_S + .5, () => TD_FORWARD_LANES[0] - 1.8, () => -TD_MEDIAN_HALF - .2, { lift: .02, color: '#f1f5f9' });
    const hatchMat = this.mats.decal.clone();
    hatchMat.vertexColors = true;
    hatchMat.opacity = .16;
    this.disposables.push(hatchMat);
    this.group.add(this.mesh(hatch, hatchMat));
    if (f.sMax > TD_SPEED_CAM_S) {
      const g = b.get(chunkOf(TD_SPEED_CAM_S), 'solid');
      const p = this.pt(TD_SPEED_CAM_S + 3, TD_MAIN_LEFT_EDGE - .2, 0, false);
      const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(TD_SPEED_CAM_S));
      g.box(new THREE.Matrix4().compose(v3(p), rot, new THREE.Vector3(.18, 5.6, .18)), '#59636b');
      g.box(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1] + 5.2, p[2]), rot, new THREE.Vector3(.7, .5, .9)), '#e2e8f0');
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(.16, 8, 6), new THREE.MeshBasicMaterial({ color: '#ef4444' }));
      lamp.position.set(p[0], p[1] + 5.45, p[2]);
      this.speedCamLamp = lamp;
      this.group.add(lamp);
    }
  }

  protected cone(g: Geom, s: number, lat: number) {
    const p = this.pt(s, lat, 0);
    const base = v3(p);
    const pts = 6, r0 = .22, h = .72;
    for (let i = 0; i < pts; i++) {
      const a0 = i / pts * Math.PI * 2, a1 = (i + 1) / pts * Math.PI * 2;
      const ring = (a: number, r: number, y: number) => [base.x + Math.cos(a) * r, base.y + y, base.z + Math.sin(a) * r];
      g.quad(ring(a0, r0, 0), ring(a1, r0, 0), ring(a1, r0 * .55, h * .45), ring(a0, r0 * .55, h * .45), '#f97316');
      g.quad(ring(a0, r0 * .55, h * .45), ring(a1, r0 * .55, h * .45), ring(a1, r0 * .3, h * .7), ring(a0, r0 * .3, h * .7), '#f8fafc');
      g.tri(ring(a0, r0 * .3, h * .7), ring(a1, r0 * .3, h * .7), [base.x, base.y + h, base.z], '#f97316');
    }
  }

  protected buildMetro(b: Buckets) {
    // Pune Metro Line 3 viaduct running beside the highway.
    const f = this.frame;
    const lat = -TD_MAIN_LEFT_EDGE + 12.5;
    const deckY = 11;
    const a = 980, e = Math.min(2240, f.sMax);
    for (const [c, s0, s1] of this.spans(a, e)) {
      const g = b.get(c, 'solid');
      this.ribbon(g, s0, s1, () => lat - 4, () => lat + 4, { lift: deckY, deck: false, color: '#c8c3ba', step: 4 });
      this.ribbon(g, s0, s1, () => lat - 4, () => lat + 4, { lift: deckY - 1.4, deck: false, color: '#8f8a80', step: 4 });
      this.wall(g, s0, s1, () => lat - 4, deckY - 1.4, deckY + .9, s => '#d8d2c6', false, 4);
      this.wall(g, s0, s1, () => lat - 4.02, deckY - .2, deckY + .25, '#ec4899', false, 4);
      this.wall(g, s0, s1, () => lat + 4, deckY - 1.4, deckY + .9, '#d8d2c6', false, 4);
    }
    for (let s = a + 15; s < e; s += 30) {
      const g = b.get(chunkOf(s), 'solid');
      const p = this.pt(s, lat, 0, false);
      const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(s));
      g.box(new THREE.Matrix4().compose(v3(p), rot, new THREE.Vector3(1.8, deckY - 1.4, 1.8)), '#bdb6aa');
    }
    if (e > 1500) {
      for (const [c, s0, s1] of this.spans(1492, 1548)) {
        this.ribbon(b.get(c, 'solid'), s0, s1, () => lat - 6, () => lat + 6, { lift: deckY + 4.2, deck: false, color: '#1e3a5f', step: 4 });
      }
    }
  }

  /**
   * Towers stay procedural (plaster or brick facades); everything up to about
   * 15 m uses the Blender buildings, placed after the terrain exists (see placeBuildings).
   */
  protected buildBuildings(b: Buckets) {
    if (this.course === 'hills') return;
    const f = this.frame;
    const city = this.course === 'city';
    const palette = city ? ['#e6dccb', '#d8c7ae', '#cbb89e', '#efe5d2', '#c2b3a0', '#dccfbc'] : ['#efe6d4', '#e8d9bf', '#d7e2e4', '#f2ead9'];
    for (let s = 20; s < f.sMax - 20; s += city ? 32 : 70) {
      if (s > TD_MULA_START - 40 && s < TD_MULA_END + 40) continue;
      if (f.tunnelAt(s) || f.tunnelAt(s - 30) || f.tunnelAt(s + 30)) continue;
      for (const side of [-1, 1]) {
        if (!city && side < 0) continue;
        const r = hash(Math.round(s) * 7 + side * 13 + 5);
        if (r < (city ? .22 : .45)) continue;
        if (city && side > 0 && s > 950 && s < 2270 && r < .5) continue;
        const depth = 12 + hash(Math.round(s) * 3 + side) * 14;
        const width = 14 + hash(Math.round(s) * 5 + side * 3) * 10;
        const height = city ? 10 + Math.pow(hash(Math.round(s) * 11 + side), 1.6) * 38 : 6 + hash(Math.round(s) + side) * 8;
        const lat = side * (44 + depth / 2 + hash(Math.round(s) * 17 + side) * 26);
        const color = palette[Math.floor(hash(Math.round(s) * 19 + side) * palette.length)];
        if (height <= 15) {
          const k = hash(Math.round(s) * 23 + side);
          const name: PropName = !city && k < .2 ? 'dhaba' : k < .45 ? 'building_a' : k < .75 ? 'building_b' : 'building_c';
          this.buildingSpots.push({ s, lat: side * (44 + 6 + hash(Math.round(s) * 17 + side) * 26), side, name, color, box: { depth, width, height } });
          continue;
        }
        const p = this.pt(s, lat, 0, false);
        const ground = f.ground(s);
        const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -f.heading(s));
        const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], ground - 1, p[2]), rot, new THREE.Vector3(depth, height + 1, width));
        const brick = city && hash(Math.round(s) * 29 + side) < .3;
        b.get(chunkOf(s), brick ? 'facadeBrick' : 'facade').box(m, brick ? '#ffffff' : color, [depth / 12, (height + 1) / 14, width / 12]);
      }
    }
  }

  // ---------------------------------------------------------------- terrain

  /** Height of untouched land at a world point, before the road is cut in. */
  rawGround(x: number, z: number, s: number, lat: number) {
    let h = 0;
    const far = smooth((Math.abs(lat) - 45) / 80);
    if (this.course === 'hills') {
      h = hillsMacro(x, z) + far * (fbm(x / 140, z / 140) - .35) * 34;
      // Ridge the first tunnel runs through.
      const ridge = smooth((s - 770) / 50) * smooth((1050 - s) / 50);
      h += ridge * 26 * smooth((Math.abs(lat) - 24) / 22);
    } else if (this.course === 'coast') {
      h = far * (fbm(x / 180, z / 180) - .3) * 10;
      if (lat < -34) h = Math.min(h, -Math.min(4.5, (-34 - lat) * .2));
      const head = smooth((s - 2500) / 60) * smooth((2820 - s) / 60);
      h += head * 22 * smooth((lat - 26) / 20);
    } else {
      h = far * (fbm(x / 200, z / 200) - .3) * 9;
    }
    // River channel crossing the road.
    const river = smooth((s - (TD_MULA_START + 4)) / 16) * smooth(((TD_MULA_END - 4) - s) / 16);
    h = h * (1 - river) - river * 7;
    return h;
  }

  protected buildTerrain() {
    const f = this.frame;
    // Road samples every 2 m in a 25 m spatial hash.
    const samples: { s: number; x: number; z: number; c: number; sn: number }[] = [];
    for (let s = f.loop ? 0 : S_MIN; s <= f.sMax; s += 2) {
      const fr = f.frame(s);
      samples.push({ s, x: fr.x, z: fr.z, c: Math.cos(fr.psi), sn: Math.sin(fr.psi) });
    }
    const CELL = 25;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of samples) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
    }
    const gx0 = Math.floor(minX / CELL), gz0 = Math.floor(minZ / CELL);
    const gw = Math.floor(maxX / CELL) - gx0 + 1;
    const gh = Math.floor(maxZ / CELL) - gz0 + 1;
    const grid: (number[] | undefined)[] = new Array(gw * gh);
    samples.forEach((p, i) => {
      const idx = (Math.floor(p.x / CELL) - gx0) + (Math.floor(p.z / CELL) - gz0) * gw;
      (grid[idx] ??= []).push(i);
    });
    const REACH = 420;
    const nearest = (x: number, z: number, maxRing: number): Nearest | null => {
      const cx = Math.floor(x / CELL) - gx0, cz = Math.floor(z / CELL) - gz0;
      let best = -1, bd = Infinity;
      for (let ring = 0; ring <= maxRing; ring++) {
        for (let i = -ring; i <= ring; i++) {
          const nx = cx + i;
          if (nx < 0 || nx >= gw) continue;
          const absI = Math.abs(i);
          for (let j = -ring; j <= ring; j++) {
            if (absI !== ring && Math.abs(j) !== ring) continue;
            const nz = cz + j;
            if (nz < 0 || nz >= gh) continue;
            const list = grid[nx + nz * gw];
            if (!list) continue;
            for (let m = 0; m < list.length; m++) {
              const k = list[m];
              const p = samples[k];
              const dx = p.x - x, dz = p.z - z;
              const d = dx * dx + dz * dz;
              if (d < bd) { bd = d; best = k; }
            }
          }
        }
        // Anything in a later ring is at least (ring) cells away.
        const bound = ring * CELL;
        if (best >= 0 && bd < bound * bound) break;
      }
      if (best < 0) return null;
      const p = samples[best];
      const dx = x - p.x, dz = z - p.z;
      // Tangent is (sin ψ, -cos ψ), right normal is (cos ψ, sin ψ).
      const along = p.sn * dx - p.c * dz;
      const lat = p.c * dx + p.sn * dz;
      return { s: p.s + Math.max(-1.5, Math.min(1.5, along)), lat, d: Math.sqrt(bd) };
    };
    // Two resolutions: 5 m cells near the road where it is cut in, 15 m beyond.
    // The coarse layer is depth-biased back so the fine one wins where they overlap.
    const NEAR = 60;
    const sample = (x: number, z: number, known?: Nearest | null) => {
      const n = known !== undefined ? known : nearest(x, z, maxRing);
      if (!n || n.d > REACH) return null;
      let h = this.rawGround(x, z, n.s, n.lat);
      const [l, r] = f.corridor(n.s);
      const edge = n.lat < l ? l - n.lat : n.lat > r ? n.lat - r : 0;
      // Cut the road corridor in: flat just below the pavement, blending out over 30 m.
      if (!f.onBridge(n.s)) {
        const out = Math.max(0, edge - 3);
        const w = 1 - smooth(out / (f.loop ? 14 : 30));
        h += (f.ground(n.s) - .35 - h) * w;
      }
      return { h, edge, n };
    };
    const maxRing = Math.ceil(REACH / CELL) + 1;
    const base = this.course === 'hills' ? ['#4c7a2f', '#6a913a', '#7a6848'] : this.course === 'circuit' ? ['#6d9440', '#8c9a50', '#5f8a3a'] : this.course === 'coast' ? ['#7fa24a', '#a3a865', '#e6cf96'] : ['#7c9645', '#9a8a58', '#6c9142'];
    const col = new THREE.Color(), tint = new THREE.Color();
    const fine = { step: 5, keep: (e: number[]) => e.every(v => v < NEAR) };
    const coarse = { step: 15, keep: (e: number[]) => e.every(v => v < Infinity) && !e.every(v => v < NEAR - 12) };
    type Grid = { st: number; x0: number; z0: number; nx: number; nz: number; heights: Float32Array; inside: Uint8Array };
    const grids: Grid[] = [];
    for (const level of [fine, coarse]) {
      const st = level.step;
      const x0 = Math.floor((minX - REACH) / st) * st, z0 = Math.floor((minZ - REACH) / st) * st;
      const nx = Math.ceil((maxX + REACH - x0) / st) + 1, nz = Math.ceil((maxZ + REACH - z0) / st) + 1;
      const heights = new Float32Array(nx * nz);
      const edges = new Float32Array(nx * nz).fill(Infinity);
      const inside = new Uint8Array(nx * nz);
      const colors = new Float32Array(nx * nz * 3);
      // Splat weights per vertex: x rock, y soil (see WorldMaterials' terrain).
      const splats = new Float32Array(nx * nz * 2);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = x0 + i * st, z = z0 + j * st;
        const k = j * nx + i;
        // The fine grid only needs points near the road; skip the rest cheaply.
        let r;
        if (level === fine) {
          const probe = nearest(x, z, 4);
          if (!probe || probe.d > NEAR + 40) continue;
          r = sample(x, z, probe);
        } else {
          r = sample(x, z);
        }
        if (!r) continue;
        inside[k] = 1;
        heights[k] = r.h;
        edges[k] = r.edge;
        const mix = fbm(x / 60, z / 60);
        col.set(base[0]).lerp(tint.set(base[1]), mix);
        if (this.course === 'coast' && r.h < .4 && r.n.lat < -30) col.lerp(tint.set(base[2]), smooth((.4 - r.h) / 1.5));
        if (this.course !== 'coast') col.lerp(tint.set(base[2]), smooth((mix - .6) / .2) * .6);
        if (r.h < -2.5) col.lerp(tint.set('#6e6450'), .6);
        colors[k * 3] = col.r; colors[k * 3 + 1] = col.g; colors[k * 3 + 2] = col.b;
        // Worn soil along the road edge and in patches: dirt inland, laterite on the coast.
        const shoulder = smooth((9 - r.edge) / 6) * .8;
        const patch = smooth((fbm(x / 45 + 7, z / 45 - 3) - (this.course === 'coast' ? .54 : .58)) / .12) * (this.course === 'coast' ? .8 : .65);
        splats[k * 2 + 1] = Math.max(shoulder, patch) * (r.h < -2.5 ? .3 : 1);
      }
      // Rock on steep slopes.
      for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        if (!inside[k] || !inside[k - 1] || !inside[k + 1] || !inside[k - nx] || !inside[k + nx]) continue;
        const sx = (heights[k + 1] - heights[k - 1]) / (2 * st), sz = (heights[k + nx] - heights[k - nx]) / (2 * st);
        const steep = smooth((Math.hypot(sx, sz) - .55) / .5);
        if (steep > 0) {
          col.setRGB(colors[k * 3], colors[k * 3 + 1], colors[k * 3 + 2]).lerp(tint.set(this.course === 'coast' ? '#9c8466' : '#5d5650'), steep);
          colors[k * 3] = col.r; colors[k * 3 + 1] = col.g; colors[k * 3 + 2] = col.b;
          splats[k * 2] = steep;
        }
      }
      const material = this.mats.terrain(this.course, level === fine);
      const T = level === fine ? 50 : 20;
      const pieces: Piece[] = [];
      for (let tj = 0; tj < nz - 1; tj += T) for (let ti = 0; ti < nx - 1; ti += T) {
        const pos: number[] = [], cols: number[] = [], spl: number[] = [], idx: number[] = [];
        const map = new Map<number, number>();
        const vert = (i: number, j: number) => {
          const k = j * nx + i;
          let v = map.get(k);
          if (v === undefined) {
            v = pos.length / 3;
            map.set(k, v);
            const x = x0 + i * st, z = z0 + j * st;
            pos.push(x, heights[k], z);
            cols.push(colors[k * 3], colors[k * 3 + 1], colors[k * 3 + 2]);
            spl.push(splats[k * 2], splats[k * 2 + 1]);
          }
          return v;
        };
        for (let j = tj; j < Math.min(tj + T, nz - 1); j++) for (let i = ti; i < Math.min(ti + T, nx - 1); i++) {
          const a = j * nx + i, b2 = a + 1, c = a + nx, d = c + 1;
          if (!inside[a] || !inside[b2] || !inside[c] || !inside[d]) continue;
          if (!level.keep([edges[a], edges[b2], edges[c], edges[d]])) continue;
          const va = vert(i, j), vb = vert(i + 1, j), vc = vert(i, j + 1), vd = vert(i + 1, j + 1);
          idx.push(va, vc, vb, vb, vc, vd);
        }
        if (!idx.length) continue;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
        g.setAttribute('splat', new THREE.Float32BufferAttribute(spl, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const mid = g.boundingSphere!.center;
        pieces.push({ geometry: g, order: nearest(mid.x, mid.z, maxRing)?.s ?? 0 });
      }
      this.addStatic(pieces, material, TERRAIN_ORDER + (level === fine ? 0 : .1));
      grids.push({ st, x0, z0, nx, nz, heights, inside });
    }
    // Fine grid first, coarse grid where the fine one has no data.
    this.terrainSampler = (x: number, z: number) => {
      for (const { st, x0, z0, nx, nz, heights, inside } of grids) {
        const fi = (x - x0) / st, fj = (z - z0) / st;
        const i = Math.floor(fi), j = Math.floor(fj);
        if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) continue;
        const k = j * nx + i;
        if (!inside[k] || !inside[k + 1] || !inside[k + nx] || !inside[k + nx + 1]) continue;
        const u = fi - i, v = fj - j;
        const h0 = heights[k] + (heights[k + 1] - heights[k]) * u;
        const h1 = heights[k + nx] + (heights[k + nx + 1] - heights[k + nx]) * u;
        return h0 + (h1 - h0) * v;
      }
      return null;
    };
    this.nearestRoad = (x, z) => nearest(x, z, 3);
  }

  terrainSampler: (x: number, z: number) => number | null = () => null;

  nearestRoad: (x: number, z: number) => Nearest | null = () => null;

  protected buildWater() {
    const f = this.frame;
    const g = new Geom();
    // River: a wide strip across the road under the bridge.
    const a = TD_MULA_START - 6, e = TD_MULA_END + 6;
    const n = 24;
    for (let i = 0; i < n; i++) {
      const s0 = a + (e - a) * i / n, s1 = a + (e - a) * (i + 1) / n;
      const p = (s: number, lat: number) => { const q = f.point(s, lat, 0, [0, 0, 0], false); q[1] = -4.6; return q; };
      g.quad(p(s0, -440), p(s0, 440), p(s1, 440), p(s1, -440), '#ffffff');
    }
    // The sea beside Harbour Road.
    if (this.course === 'coast') {
      for (let s = S_MIN; s < f.sMax; s += 8) {
        const p = (ss: number, lat: number) => { const q = f.point(ss, lat, 0, [0, 0, 0], false); q[1] = -1.4; return q; };
        g.quad(p(s, -900), p(s, -44), p(s + 8, -44), p(s + 8, -900), '#ffffff');
      }
    }
    const mesh = this.mesh(g, this.mats.water);
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }

  // ---------------------------------------------------------------- props

  /** A matrix at (s, lat) on the ground, yawed `yaw` from facing down the road (local -Z forward). */
  protected facing(s: number, lat: number, yaw: number, scale = 1, h?: number) {
    const f = this.frame;
    const p = f.point(s, lat, 0, this.p, false);
    const y = h ?? (this.terrainSampler(p[0], p[2]) ?? p[1]);
    _q.setFromAxisAngle(_up, -f.heading(s) + yaw);
    return new THREE.Matrix4().compose(_v.set(p[0], y, p[2]), _q, _s.set(scale, scale, scale));
  }

  protected place(name: PropName, item: Placed) {
    if (item.mirror) item.m.multiply(MIRROR_X);
    (this.placements.get(name) ?? this.placements.set(name, []).get(name)!).push(item);
  }

  protected addFallback(name: PropName, obj: THREE.Object3D) {
    (this.fallbacks.get(name) ?? this.fallbacks.set(name, []).get(name)!).push(obj);
  }

  /**
   * Tiles a segment `tile` metres long end to end along lateral line `lat` from
   * s0 to s1. The line is measured as a polyline, divided into whole tiles, and
   * each copy spans one chord, stretched by the last fraction of a metre so the
   * run ends exactly where the line does: copies meet at their end faces on
   * curves too. `roadSide` is +1 when the road lies at higher lateral than the
   * line; the tile's front (-Z) is turned towards it.
   */
  protected tile(name: PropName, tile: number, s0: number, s1: number, lat: (s: number) => number, roadSide: number,
    opts: { deck?: boolean; parent?: THREE.Group } = {}) {
    const f = this.frame;
    const pts: THREE.Vector3[] = [], ss: number[] = [], acc: number[] = [0];
    const n = Math.max(2, Math.ceil((s1 - s0) / .5) + 1);
    for (let i = 0; i < n; i++) {
      const s = s0 + (s1 - s0) * i / (n - 1);
      pts.push(v3(f.point(s, lat(s), 0, this.p, opts.deck)));
      ss.push(s);
      if (i) acc.push(acc[i - 1] + pts[i].distanceTo(pts[i - 1]));
    }
    const total = acc[n - 1];
    const count = Math.max(1, Math.round(total / tile));
    const at = (d: number): [THREE.Vector3, number] => {
      let i = 1;
      while (i < n - 1 && acc[i] < d) i++;
      const t = (d - acc[i - 1]) / Math.max(1e-9, acc[i] - acc[i - 1]);
      return [pts[i - 1].clone().lerp(pts[i], t), ss[i - 1] + (ss[i] - ss[i - 1]) * t];
    };
    let [a] = at(0);
    for (let k = 1; k <= count; k++) {
      const [b, sb] = at(total * k / count);
      const x = b.clone().sub(a);
      const len = x.length();
      x.normalize();
      const y = _up.clone().addScaledVector(x, -x.y).normalize();
      const z = new THREE.Vector3().crossVectors(x, y);
      const psi = f.heading(sb);
      // -Z must point to the road; otherwise run the tile the other way.
      if (-(z.x * Math.cos(psi) + z.z * Math.sin(psi)) * roadSide < 0) { x.negate(); z.negate(); }
      const m = new THREE.Matrix4().makeBasis(x.multiplyScalar(len / tile), y, z).setPosition(a.clone().add(b).multiplyScalar(.5));
      this.place(name, { s: sb, m, parent: opts.parent });
      a = b;
    }
  }

  protected buildProps() {
    const f = this.frame;
    const route = courses[this.course];
    const city = this.course === 'city', coast = this.course === 'coast', hills = this.course === 'hills';
    // Hills keep procedural conifers for most trees: no glTF conifer exists.
    const conifer = treeGeometry(1), broadleaf = treeGeometry(0), palm = palmGeometry();
    this.disposables.push(conifer, broadleaf, palm);
    const conifers: Placed[] = [];
    const fbTrees = new Map<PropName, Placed[]>();
    const count = hills ? 5200 : coast ? 1800 : 1600;
    const span = f.sMax - S_MIN;
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    let placed = 0;
    for (let i = 0; i < count * 4 && placed < count; i++) {
      const s = S_MIN + hash(i * 3 + 1) * span;
      const side = hash(i * 3 + 2) < .5 ? -1 : 1;
      const dist = 6 + Math.pow(hash(i * 3 + 3), 1.4) * (hills ? 230 : 170);
      const [l, r] = f.corridor(s);
      const lat = side < 0 ? l - dist : r + dist;
      if (coast && lat < -36) continue;
      if (city && Math.abs(lat) > 34 && Math.abs(lat) < 120 && hash(i * 7) < .65) continue;
      const p = f.point(s, lat, 0, this.p, false);
      const near = this.nearestRoad(p[0], p[2]);
      if (!near) continue;
      const [nl, nr] = f.corridor(near.s);
      if (near.lat > nl - 4 && near.lat < nr + 4) continue;
      if (f.tunnelAt(near.s) && Math.abs(near.lat) < 24) continue;
      const h = this.terrainSampler(p[0], p[2]);
      if (h === null || h < -1) continue;
      // Skip steep rock faces.
      const h2 = this.terrainSampler(p[0] + 3, p[2]), h3 = this.terrainSampler(p[0], p[2] + 3);
      if (h2 === null || h3 === null || Math.hypot(h2 - h, h3 - h) / 3 > .9) continue;
      const palmy = coast && Math.abs(lat) < 60 && hash(i * 11) < .5;
      const k = hash(i * 13);
      // Species: palms by the sea, conifers and neem on the hills, neem, gulmohar and banyan elsewhere.
      const name: PropName | 'conifer' = palmy ? 'coconut_palm'
        : hills ? (k < .7 ? 'conifer' : k < .95 ? 'neem_tree' : 'banyan_tree')
        : k < .45 ? 'neem_tree' : k < .8 ? 'gulmohar_tree' : 'banyan_tree';
      // Banyans spread 17 m: keep them clear of the road.
      if (name === 'banyan_tree' && near.lat > nl - 12 && near.lat < nr + 12) continue;
      q.setFromAxisAngle(up, hash(i * 19) * Math.PI * 2);
      const tint = new THREE.Color().setHSL(.22 + hash(i * 29) * .1, .5 + hash(i * 31) * .25, .58 + hash(i * 37) * .25);
      if (name === 'conifer') {
        const scale = 1.1 * (.7 + hash(i * 17) * .7);
        conifers.push({ s: near.s, m: new THREE.Matrix4().compose(new THREE.Vector3(p[0], h - .2, p[2]), q, new THREE.Vector3(scale, scale * (.85 + hash(i * 23) * .4), scale)), c: tint });
      } else {
        const scale = .8 + hash(i * 17) * .4;
        const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], h - .1, p[2]), q, new THREE.Vector3(scale, scale * (.9 + hash(i * 23) * .2), scale));
        // Foliage tint: a little hue and brightness drift around white (the leaf texture carries the colour).
        const leaf = new THREE.Color().setHSL(.2 + hash(i * 29) * .12, .35 + hash(i * 31) * .3, .72 + hash(i * 37) * .2);
        leaf.multiplyScalar(1 / Math.max(leaf.r, leaf.g, leaf.b));
        this.place(name, { s: near.s, m, c: leaf });
        (fbTrees.get(name) ?? fbTrees.set(name, []).get(name)!).push({ s: near.s, m, c: tint });
      }
      placed++;
    }
    // Coast promenade palms along the left service road.
    if (coast) {
      for (let s = 0; s < f.sMax; s += 14) {
        if (!f.hasService(s)) continue;
        const m = this.facing(s, TD_SERVICE_OUTER - 3, hash(s) * 6.28, 1, f.point(s, TD_SERVICE_OUTER - 3, 0, this.p, false)[1]);
        m.scale(new THREE.Vector3(1, 1 + hash(s * 3) * .15, 1));
        this.place('coconut_palm', { s, m });
        (fbTrees.get('coconut_palm') ?? fbTrees.set('coconut_palm', []).get('coconut_palm')!).push({ s, m, c: new THREE.Color(1, 1, 1) });
      }
    }
    const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.disposables.push(treeMat);
    if (conifers.length) {
      conifer.computeBoundingBox();
      const parts = [{ geometry: conifer, material: treeMat }];
      const batch = new PropBatch(conifers, { name: 'conifer', lods: [parts, parts], box: conifer.boundingBox! }, part => part.material, Infinity, true);
      this.group.add(...batch.near, ...batch.far);
      this.propBatches.push(batch);
    }
    for (const [name, list] of fbTrees) {
      for (const mesh of this.instanced(name === 'coconut_palm' ? palm : broadleaf, treeMat, list)) this.addFallback(name, mesh);
    }

    // Median shrubs every 4 m, scaled to fit the 2.5 m of planting between the kerbs.
    const shrub = shrubGeometry();
    this.disposables.push(shrub);
    const shrubs: Placed[] = [];
    for (let s = S_MIN; s < f.sMax; s += 4) {
      if (!f.twoWay(s) || f.tunnelAt(s)) continue;
      const p = f.point(s + hash(s * 5) * 1.5, (hash(s * 7) - .5) * .5, .3, this.p);
      q.setFromAxisAngle(up, hash(s) * 6.28);
      const k = .55 + hash(s * 11) * .2;
      const leaf = new THREE.Color().setHSL(.22 + hash(s * 13) * .08, .4, .8);
      leaf.multiplyScalar(1 / Math.max(leaf.r, leaf.g, leaf.b));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(k, k, k));
      this.place('shrub_clump', { s, m, c: leaf });
      shrubs.push({ s, m: m.clone().scale(new THREE.Vector3(1.6, 1.6, 1.6)) });
    }
    for (const mesh of this.instanced(shrub, treeMat, shrubs)) this.addFallback('shrub_clump', mesh);

    // Street lamps on the median every 34 m: 9.4 m poles whose twin arms reach 2.24 m over each carriageway.
    const lamp = lampGeometry();
    this.disposables.push(lamp);
    const lamps: Placed[] = [];
    for (let s = Math.ceil(S_MIN / 34) * 34; s < f.sMax; s += 34) {
      if (!f.twoWay(s) || f.tunnelAt(s) || f.tunnelAt(s - 4) || f.tunnelAt(s + 4) || f.onPass(s + 12)) continue;
      const p = f.point(s, 0, .3, this.p);
      // Arms run along the lamp's Z axis: turn it a quarter so they reach across the road.
      q.setFromAxisAngle(up, -f.heading(s) + Math.PI / 2);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(1, 1, 1));
      lamps.push({ s, m });
      this.place('street_lamp', { s, m });
    }
    for (const mesh of this.instanced(lamp, treeMat, lamps)) this.addFallback('street_lamp', mesh);
    this.setLampHeads(LAMP_LIGHTS);

    // Kilometre stones on the left verge.
    for (let km = 1; km * 1000 < f.length; km++) {
      const s = km * 1000;
      if (f.tunnelAt(s) || f.onBridge(s)) continue;
      const lat = f.hasService(s) ? TD_SERVICE_OUTER - .9 : f.mainLeft(s) - 1.2;
      // National highway stones carry a yellow cap.
      this.singles.push({ name: 'km_stone', parent: this.group, m: this.facing(s, lat, Math.PI), c: KM_CAP,
        label: () => Tex.kmStoneTexture(route.code, km, this.aniso) });
    }
    // A few billboards set back from the road, angled towards oncoming drivers.
    const boards = city ? [[420, -1], [2720, -1], [3150, -1]] : coast ? [[650, 1], [1900, 1], [3600, 1]] : [[300, -1]];
    for (const [s, side] of boards) {
      if (s > f.sMax - 40 || f.tunnelAt(s) || f.tunnelAt(s + 20) || f.onBridge(s)) continue;
      const lat = side * (city ? 47 : 31);
      this.place('billboard', { s, m: this.facing(s, lat, Math.PI - side * .45) });
    }
    // Roadside dhabas on the open stretches of the hill course.
    if (hills) {
      for (const s of [260, 640, 1180]) {
        if (s > f.sMax || f.tunnelAt(s) || f.onBridge(s)) continue;
        this.buildingSpots.push({ s, lat: TD_SERVICE_OUTER - 7, side: -1, name: 'dhaba', color: '#e9d8b8', box: { depth: 7, width: 7.4, height: 3.2 } });
      }
    }
    this.placeBuildings();
  }

  /** Lamp heads and the pools of light they throw, from the lamp's light positions. */
  protected setLampHeads(lights: readonly (readonly [number, number, number])[]) {
    this.lampHeads.length = 0;
    this.lampPools.length = 0;
    for (const { s, m } of this.placements.get('street_lamp') ?? []) {
      for (const l of lights) {
        this.lampHeads.push(new THREE.Vector3(l[0], l[1], l[2]).applyMatrix4(m));
        // A 9 m lamp lights a pool centred a little beyond its head.
        this.lampPools.push({ s, lat: Math.sign(l[2]) * (Math.abs(l[2]) + 1.8) });
      }
    }
  }

  /** Buildings on the terrain, fronts (-Z) to the road, with their procedural boxes as fallbacks. */
  protected placeBuildings() {
    const f = this.frame;
    const fallback = new Map<PropName, Geom>();
    for (const spot of this.buildingSpots) {
      const p = f.point(spot.s, spot.lat, 0, this.p, false);
      // Rest on the lowest corner of the footprint, so no corner floats.
      let y = Infinity;
      for (const [a, l] of [[-5, -6], [5, -6], [-5, 6], [5, 6]]) {
        const c = f.point(spot.s + a, spot.lat + l, 0, this.q, false);
        y = Math.min(y, this.terrainSampler(c[0], c[2]) ?? c[1]);
      }
      if (!Number.isFinite(y)) y = p[1];
      const m = this.facing(spot.s, spot.lat, spot.side > 0 ? Math.PI / 2 : -Math.PI / 2, 1, y);
      this.place(spot.name, { s: spot.s, m, c: new THREE.Color(spot.color) });
      const g = fallback.get(spot.name) ?? fallback.set(spot.name, new Geom()).get(spot.name)!;
      const { depth, width, height } = spot.box;
      _q.setFromAxisAngle(_up, -f.heading(spot.s));
      g.box(new THREE.Matrix4().compose(_v.set(p[0], y - 1, p[2]), _q, _s.set(depth, height + 1, width)), spot.color,
        [depth / 12, (height + 1) / 14, width / 12]);
    }
    for (const [name, g] of fallback) {
      const mesh = this.mesh(g, this.mats.facade);
      this.group.add(mesh);
      this.addFallback(name, mesh);
    }
  }

  /** Procedural stand-ins: one InstancedMesh per stretch of road, so the frustum test can drop the ones off screen. */
  protected instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: Placed[]) {
    const chunks = new Map<number, Placed[]>();
    for (const it of items) {
      const k = Math.floor(it.s / PROP_CHUNK);
      (chunks.get(k) ?? chunks.set(k, []).get(k)!).push(it);
    }
    const out: THREE.InstancedMesh[] = [];
    for (const list of chunks.values()) {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => { mesh.setMatrixAt(i, it.m); if (it.c) mesh.setColorAt(i, it.c); });
      mesh.computeBoundingSphere();
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      out.push(mesh);
    }
    return out;
  }

  /** Names of props placed in this world, for tests. */
  get propNames() { return [...new Set([...this.placements.keys(), ...this.singles.map(x => x.name)])].sort(); }

  /**
   * Replaces the procedural stand-ins with the glTF props that have loaded.
   * Each prop keeps a near and a far InstancedMesh per part; cull() fills them
   * per instance by distance. Props whose asset is missing keep
   * their procedural version.
   */
  useProps(assets: ReadonlyMap<PropName, PropAsset>, billboard?: THREE.Texture) {
    if (this.propsUsed) return;
    this.propsUsed = true;
    for (const [name, items] of this.placements) {
      const asset = assets.get(name);
      if (!asset) continue;
      for (const obj of this.fallbacks.get(name) ?? []) obj.removeFromParent();
      const groups = new Map<string, Placed[]>();
      for (const it of items) {
        const key = (it.mirror ? 1 : 0) + '|' + (it.parent === this.mergeWalls ? 1 : 0);
        (groups.get(key) ?? groups.set(key, []).get(key)!).push(it);
      }
      for (const list of groups.values()) {
        const parent = list[0].parent ?? this.group;
        const mats = (part: PropPart) => {
          let m: THREE.Material = part.sign && billboard ? this.labelled(part.material, billboard) : part.material;
          if (list[0].mirror) m = this.mirrored(m);
          return m;
        };
        const batch = new PropBatch(list, asset, mats, BIG_PROPS.has(name) ? BIG_PROP_REACH : PROP_REACH);
        parent.add(...batch.near, ...batch.far);
        this.propBatches.push(batch);
      }
    }
    for (const single of this.singles) this.buildSingle(single, assets.get(single.name));
    const lamp = assets.get('street_lamp');
    if (lamp?.extras.lights?.length) this.setLampHeads(lamp.extras.lights);
    this.assets = assets;
    this.settle();
  }

  protected labelCache = new Map<string, THREE.Material>();
  protected labelled(base: THREE.MeshStandardNodeMaterial, label: THREE.Texture) {
    const key = base.uuid + label.uuid;
    let m = this.labelCache.get(key);
    if (!m) { m = labelMaterial(base, label); this.labelCache.set(key, m); this.disposables.push(m); }
    return m as THREE.MeshStandardNodeMaterial;
  }

  /** Mirrored instances turn their faces inside out: draw the other side. */
  protected mirrorCache = new Map<THREE.Material, THREE.Material>();
  protected mirrored(m: THREE.Material) {
    let out = this.mirrorCache.get(m);
    if (!out) {
      out = m.clone();
      out.side = m.side === THREE.DoubleSide ? THREE.DoubleSide : m.side === THREE.BackSide ? THREE.FrontSide : THREE.BackSide;
      this.mirrorCache.set(m, out);
      this.disposables.push(out);
    }
    return out;
  }

  /** A one-off labelled prop (gantry, km stone): its glTF parts with its own label, or its fallback. */
  protected buildSingle(single: Single, asset?: PropAsset) {
    if (!asset || single.built) return;
    single.built = true;
    single.fallback?.removeFromParent();
    const label = single.label();
    this.disposables.push(label);
    const batch = new PropBatch([{ s: 0, m: single.m, c: single.c }], asset,
      part => part.sign ? this.labelled(part.material, label) : part.material, BIG_PROPS.has(single.name) ? BIG_PROP_REACH : PROP_REACH);
    single.parent.add(...batch.near, ...batch.far);
    this.propBatches.push(batch);
  }

  /** Picks what to draw this frame: ranges of the scenery, and near or far models of the props. */
  cull(eye: THREE.Vector3, lodDistance: number, frustum: THREE.Frustum, shadowCenter: THREE.Vector3, shadowReach: number) {
    for (const b of this.statics) b.cull(frustum, shadowCenter, shadowReach);
    for (const b of this.propBatches) b.update(eye, lodDistance, frustum, shadowCenter, shadowReach);
  }

  protected buildSigns() {
    const f = this.frame, route = courses[this.course];
    const boards: { s: number; label: string; bg?: string }[] = [
      { s: 115, label: `${route.code}  |  ${route.name.toUpperCase()} ${((f.length - 115) / 1000).toFixed(1)} KM` },
      { s: 910, label: route.work.toUpperCase() + ' AHEAD' },
      { s: 2080, label: `${route.landmark.toUpperCase()}  |  ${route.name.toUpperCase()} ${((f.length - 2080) / 1000).toFixed(1)} KM` },
    ].filter(g => g.s < f.length && !f.tunnelAt(g.s) && !f.tunnelAt(g.s + 8) && !f.onPass(g.s));
    for (const g of boards) this.gantry(this.group, g.s, g.label, g.bg);
    const stencils = [
      { s: 55, lat: TD_FORWARD_LANES[1], text: route.code + ' · START' },
      { s: 575, lat: TD_FORWARD_LANES[1], text: 'RIVER BRIDGE' },
      { s: 1245, lat: TD_FORWARD_LANES[2], text: '◀ ' + route.work.toUpperCase(), color: '#fde047' },
      { s: 2295, lat: TD_FORWARD_LANES[1], text: 'SPEED CAM · 100', color: '#fde047' },
    ];
    for (const st of stencils) if (st.s < f.length) this.stencil(this.group, st.s, st.lat, st.text, st.color);
  }

  /**
   * Overhead route board. The glTF gantry spans 15.2 m between its columns: its
   * left column stands in line with the divider barrier and its right one on the
   * median, so the board covers all three lanes and the shoulder.
   */
  protected gantry(parent: THREE.Object3D, s: number, label: string, bg = '#0c6639') {
    const f = this.frame;
    const labelTex = () => Tex.labelTexture(label, {
      w: 1024, h: 205, bg, border: '#f8fafc', font: '800 64px system-ui, sans-serif', aniso: this.aniso,
    });
    const centre = TD_DIVIDER_X + GANTRY_SPAN / 2;
    const m = new THREE.Matrix4().compose(v3(f.point(s, centre, 0, this.p)),
      new THREE.Quaternion().setFromAxisAngle(_up, -f.heading(s) + Math.PI), new THREE.Vector3(1, 1, 1));
    const fallback = new THREE.Group();
    const l = TD_DIVIDER_X, r = TD_DIVIDER_X + GANTRY_SPAN;
    const g = new Geom();
    const rot = new THREE.Quaternion().setFromAxisAngle(_up, -f.heading(s));
    for (const lat of [l, r]) {
      const p = f.point(s, lat, 0, this.p);
      g.box(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), rot, new THREE.Vector3(.3, 7.4, .3)), '#657280');
    }
    const mid = f.point(s, (l + r) / 2, 6.9, this.p);
    g.box(new THREE.Matrix4().compose(new THREE.Vector3(mid[0], mid[1], mid[2]), rot, new THREE.Vector3(r - l, .3, .3)), '#657280');
    fallback.add(this.mesh(g, this.mats.solid));
    const tex = labelTex();
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    this.disposables.push(tex, mat);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(12, 2.4), mat);
    const p = f.point(s + .25, (l + r) / 2, 5.6, this.p);
    board.position.set(p[0], p[1], p[2]);
    board.rotation.y = -f.heading(s);
    fallback.add(board);
    const single: Single = { name: 'gantry_sign', parent, m, label: labelTex, fallback };
    parent.add(fallback);
    if (this.assets) this.buildSingle(single, this.assets.get('gantry_sign'));
    else this.singles.push(single);
  }

  protected stencil(parent: THREE.Object3D, s: number, lat: number, text: string, color = 'rgba(241,245,249,.8)') {
    const tex = Tex.labelTexture(text, { w: 512, h: 96, fg: color, aniso: this.aniso });
    const mat = this.mats.decal.clone();
    mat.map = tex;
    mat.opacity = .75;
    this.disposables.push(tex, mat);
    const w = Math.min(7, text.length * .55);
    // Stretched along the road so it reads correctly at a grazing angle.
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, 4.2), mat);
    const p = this.frame.point(s, lat, .02, this.p);
    plane.position.set(p[0], p[1], p[2]);
    // Lay the plane flat (text top pointing down the road), then yaw with the road.
    plane.rotation.set(-Math.PI / 2, -this.frame.heading(s), 0, 'YXZ');
    plane.renderOrder = 2;
    parent.add(plane);
  }

  /** Finish line and its gantry move with the race length (sprints end at 2 km). */
  setFinish(length: number) {
    if (length === this.finishLength) return;
    this.finishLength = length;
    this.propBatches = this.propBatches.filter(b => {
      if (b.near[0]?.parent !== this.finish) return true;
      b.dispose();
      return false;
    });
    for (const child of [...this.finish.children]) {
      this.finish.remove(child);
      child.traverse(o => { if (o instanceof THREE.Mesh && !o.userData.shared) { o.geometry.dispose(); } });
    }
    this.singles = this.singles.filter(x => x.parent !== this.finish);
    const f = this.frame;
    const route = courses[this.course];
    const checker = Tex.checkerTexture();
    const mat = this.mats.decal.clone();
    mat.map = checker;
    mat.opacity = 1;
    this.disposables.push(checker, mat);
    const l = f.mainLeft(length), r = -TD_MEDIAN_HALF;
    checker.repeat.set((r - l) / 3.2, 1);
    const g = new Geom();
    g.quad(f.point(length - .4, l, .02), f.point(length - .4, r, .02), f.point(length + .4, r, .02), f.point(length + .4, l, .02),
      '#ffffff', [0, 0], [(r - l) / 3.2, 0], [(r - l) / 3.2, 1], [0, 1]);
    const line = this.mesh(g, mat);
    line.renderOrder = 2;
    this.finish.add(line);
    if (!f.tunnelAt(length)) this.gantry(this.finish, length, route.name.toUpperCase() + '  |  FINISH', '#0b663a');
    this.stencil(this.finish, length - 8, TD_FORWARD_LANES[1], route.name.toUpperCase() + ' · FINISH');
    this.settle();
  }

  /** Per-frame animation of the few dynamic world parts. */
  update(nowMs: number, night: boolean) {
    if (this.speedCamLamp) {
      (this.speedCamLamp.material as THREE.MeshBasicMaterial).color.set(Math.floor(nowMs / 450) % 2 ? '#7f1d1d' : '#ef4444');
    }
    this.mats.facade.emissive.setScalar(night ? .9 : 0);
    this.mats.facadeBrick.emissive.setScalar(night ? .9 : 0);
    propGlow.value = night ? 1 : 0;
  }

  protected mesh(g: Geom, mat: THREE.Material) {
    const geo = g.build();
    this.disposables.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.matrixAutoUpdate = false;
    return m;
  }

  /** Bucket names are a material, optionally `@prop` for a prop's procedural stand-in. */
  protected emit(b: Buckets) {
    const mats: Record<string, THREE.Material> = {
      road: this.mats.road, tunnelRoad: this.mats.tunnelRoad, tunnelInner: this.mats.tunnelInner, service: this.mats.service,
      track: this.mats.track, gravel: this.mats.gravel,
      kerb: this.mats.kerb, solid: this.mats.solid, facade: this.mats.facade, facadeBrick: this.mats.facadeBrick, verge: this.mats.verge,
    };
    const pieces = new Map<string, Piece[]>();
    for (const [chunk, name, g] of b.entries()) {
      if (g.empty) continue;
      (pieces.get(name) ?? pieces.set(name, []).get(name)!).push({ geometry: g.build(), order: chunk });
    }
    for (const [name, list] of pieces) {
      const [mat, prop] = name.split('@');
      const mesh = this.addStatic(list, mats[mat], DRAW_ORDER[mat]);
      if (prop) this.addFallback(prop as PropName, mesh);
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    for (const list of this.fallbacks.values()) for (const o of list) o.traverse(m => { if (m instanceof THREE.Mesh) m.geometry.dispose(); });
    for (const b of this.propBatches) b.dispose();
    // Prop geometry belongs to the shared assets.
    this.group.traverse(o => { if (o instanceof THREE.Mesh && o.geometry && !o.userData.shared) o.geometry.dispose(); });
  }
}

// ------------------------------------------------------------------ prop meshes

function colored(geo: THREE.BufferGeometry, color: string) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

function merge(parts: THREE.BufferGeometry[]) {
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nor.set(p.attributes.normal.array as Float32Array, o * 3);
    col.set(p.attributes.color.array as Float32Array, o * 3);
    o += p.attributes.position.count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export type Placed = { s: number; m: THREE.Matrix4; c?: THREE.Color; mirror?: boolean; parent?: THREE.Group };
interface Single { name: PropName; parent: THREE.Object3D; m: THREE.Matrix4; c?: THREE.Color; label: () => THREE.Texture; fallback?: THREE.Object3D; built?: boolean }
interface BuildingSpot { s: number; lat: number; side: number; name: PropName; color: string; box: { depth: number; width: number; height: number } }

/** What PropBatch needs of a PropAsset. */
interface PropModel<P> { name: string; lods: [P[], P[]]; box: THREE.Box3 }
interface PropSpan { start: number; end: number; sphere: THREE.Sphere; state: number }
const SEEN = 1, SHADES = 2, SORTED = 4;

/**
 * Every instance of one prop on the course: a near and a far InstancedMesh per
 * part, each pair of levels sharing its matrix and tint buffers. Instances are
 * culled in stretches of road and re-sorted between the levels whenever a
 * stretch comes or goes, or the eye has moved a few metres. The far buffers
 * list the props that can shade the sun's shadow square first, so the shadow
 * pass draws only those.
 */
export class PropBatch<P extends { geometry: THREE.BufferGeometry } = PropPart> {
  readonly near: THREE.InstancedMesh[] = [];
  readonly far: THREE.InstancedMesh[] = [];
  /** Far instances the shadow pass draws. */
  shadowCount = 0;
  private readonly items: Placed[];
  private readonly spans: PropSpan[] = [];
  private readonly levels: { matrix: THREE.InstancedBufferAttribute; tint: THREE.InstancedBufferAttribute; meshes: THREE.InstancedMesh[] }[] = [];
  private readonly pos: Float32Array;
  private readonly level: Int8Array;
  private eye = new THREE.Vector3(Infinity, 0, 0);
  private shadowEye = new THREE.Vector3(Infinity, 0, 0);
  private shadowReach = -1;
  private wrappers: THREE.BufferGeometry[] = [];

  /**
   * `maxDistance`: instances further from the eye than this are not drawn.
   * `instanceTint` colours a plain three material through the mesh; the props' own read a `tint` attribute.
   */
  constructor(items: Placed[], model: PropModel<P>, material: (part: P) => THREE.Material,
    private readonly maxDistance = Infinity, instanceTint = false) {
    const n = items.length;
    const chunk = (it: Placed) => Math.floor(it.s / PROP_CHUNK);
    this.items = [...items].sort((a, b) => chunk(a) - chunk(b));
    this.pos = new Float32Array(n * 3);
    this.level = new Int8Array(n);
    const reach = model.box.getBoundingSphere(new THREE.Sphere()).radius * 1.3 + model.box.max.y * .5;
    for (let start = 0, end; start < n; start = end) {
      const pts: THREE.Vector3[] = [];
      for (end = start; end < n && chunk(this.items[end]) === chunk(this.items[start]); end++) {
        const e = this.items[end].m.elements;
        this.pos[end * 3] = e[12]; this.pos[end * 3 + 1] = e[13]; this.pos[end * 3 + 2] = e[14];
        pts.push(new THREE.Vector3(e[12], e[13], e[14]));
      }
      const sphere = new THREE.Sphere().setFromPoints(pts);
      sphere.radius += reach;
      this.spans.push({ start, end, sphere, state: 0 });
    }
    for (const [level, parts] of model.lods.entries()) {
      const matrix = new THREE.InstancedBufferAttribute(new Float32Array(n * 16), 16);
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      const meshes = level ? this.far : this.near;
      for (const part of parts) {
        const g = new THREE.BufferGeometry();
        for (const [name, a] of Object.entries(part.geometry.attributes)) g.setAttribute(name, a);
        g.setIndex(part.geometry.index);
        if (!instanceTint) g.setAttribute('tint', tint);
        this.wrappers.push(g);
        const mesh = new THREE.InstancedMesh(g, material(part), 0);
        mesh.name = `${model.name}:${level}`;
        mesh.instanceMatrix = matrix;
        if (instanceTint) mesh.instanceColor = tint;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.shared = true;
        mesh.visible = false;
        if (level) {
          let all = 0;
          mesh.onBeforeShadow = () => { all = mesh.count; mesh.count = this.shadowCount; };
          mesh.onAfterShadow = () => { mesh.count = all; };
        }
        meshes.push(mesh);
      }
      this.levels.push({ matrix, tint, meshes });
    }
  }

  update(eye: THREE.Vector3, lodDistance: number, frustum?: THREE.Frustum, shadowCenter = eye, shadowReach = SHADOW_REACH) {
    let changed = false, sorted = false;
    for (const span of this.spans) {
      const { center, radius } = span.sphere;
      const d = eye.distanceTo(center);
      let state = 0;
      if (d - radius <= this.maxDistance) {
        if (!frustum || frustum.intersectsSphere(span.sphere)) state |= SEEN;
        if (shadowReach > 0 && shadowCenter.distanceTo(center) - radius <= shadowReach) state |= SHADES;
        if (state && (state & SHADES || d - radius <= lodDistance || d + radius >= this.maxDistance)) state |= SORTED;
      }
      if (state & SORTED) sorted = true;
      if (state !== span.state) { span.state = state; changed = true; }
    }
    if (!changed && !(sorted && (this.shadowReach !== shadowReach ||
      this.eye.distanceToSquared(eye) >= 16 || this.shadowEye.distanceToSquared(shadowCenter) >= 16))) return;
    this.shadowReach = shadowReach;
    this.eye.copy(eye);
    this.shadowEye.copy(shadowCenter);
    this.sort(eye, lodDistance ** 2, shadowCenter, Math.max(0, shadowReach) ** 2);
  }

  private sort(eye: THREE.Vector3, near2: number, shadow: THREE.Vector3, shadow2: number) {
    const max2 = this.maxDistance ** 2, p = this.pos, level = this.level;
    for (const { start, end, state } of this.spans) {
      if (!(state & SORTED)) { level.fill(state ? 2 : -1, start, end); continue; }
      for (let i = start; i < end; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
        const d2 = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2;
        const shades = (x - shadow.x) ** 2 + (y - shadow.y) ** 2 + (z - shadow.z) ** 2 < shadow2;
        level[i] = d2 >= max2 || !(shades || state & SEEN) ? -1 : d2 < near2 ? 0 : shades ? 1 : 2;
      }
    }
    this.write(0, this.pack(0, 0, 0));
    this.shadowCount = this.pack(1, 1, 0);
    this.write(1, this.pack(1, 2, this.shadowCount));
    for (const m of this.far) m.castShadow = this.shadowCount > 0;
  }

  /** Appends the instances marked `mark` to a level's buffers from slot k on; returns the next free slot. */
  private pack(to: number, mark: number, k: number) {
    const { matrix, tint } = this.levels[to];
    for (const { start, end, state } of this.spans) {
      if (!state) continue;
      for (let i = start; i < end; i++) {
        if (this.level[i] !== mark) continue;
        const { m, c } = this.items[i];
        m.toArray(matrix.array, k * 16);
        tint.array[k * 3] = c ? c.r : 1; tint.array[k * 3 + 1] = c ? c.g : 1; tint.array[k * 3 + 2] = c ? c.b : 1;
        k++;
      }
    }
    return k;
  }

  private write(level: number, n: number) {
    const { matrix, tint, meshes } = this.levels[level];
    if (n) {
      matrix.clearUpdateRanges(); matrix.addUpdateRange(0, n * 16); matrix.needsUpdate = true;
      tint.clearUpdateRanges(); tint.addUpdateRange(0, n * 3); tint.needsUpdate = true;
    }
    for (const m of meshes) { m.count = n; m.visible = n > 0; }
  }

  dispose() {
    for (const g of this.wrappers) g.dispose();
  }
}

function treeGeometry(kind: number) {
  const trunk = colored(new THREE.CylinderGeometry(.18, .28, 2.6, 5, 1, true).translate(0, 1.3, 0), '#6b4f36');
  if (kind === 0) {
    const a = colored(new THREE.IcosahedronGeometry(2.2, 0).scale(1, .85, 1).translate(0, 3.6, 0), '#5f8a3e');
    const b = colored(new THREE.IcosahedronGeometry(1.5, 0).translate(.7, 4.6, .3), '#6f9a46');
    return merge([trunk, a, b]);
  }
  const a = colored(new THREE.ConeGeometry(2, 3.6, 6).translate(0, 3.4, 0), '#3f6b38');
  const b = colored(new THREE.ConeGeometry(1.5, 2.8, 6).translate(0, 5.2, 0), '#4b7a40');
  return merge([trunk, a, b]);
}

function palmGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(colored(new THREE.CylinderGeometry(.14, .24, 6.4, 5, 1, true).translate(0, 3.2, 0).applyMatrix4(new THREE.Matrix4().makeRotationZ(.12)), '#7a5a3a'));
  // Flat fronds, two triangles each; the tree material is double-sided.
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.PlaneGeometry(.6, 3).rotateX(-Math.PI / 2).translate(0, 0, 1.5);
    leaf.applyMatrix4(new THREE.Matrix4().makeRotationX(.45));
    leaf.applyMatrix4(new THREE.Matrix4().makeRotationY(i / 7 * Math.PI * 2));
    leaf.translate(.75, 6.3, 0);
    parts.push(colored(leaf, i % 2 ? '#4f8a3c' : '#5e9a45'));
  }
  return merge(parts);
}

function shrubGeometry() {
  return merge([colored(new THREE.IcosahedronGeometry(.55, 0).scale(1, .7, 1).translate(0, .35, 0), '#3f6a35')]);
}

/** Stand-in matching the glTF lamp: 9.4 m pole, twin arms along Z with heads 2.24 m out. */
function lampGeometry() {
  const parts = [colored(new THREE.CylinderGeometry(.09, .14, 9.4, 6).translate(0, 4.7, 0), '#263241')];
  parts.push(colored(new THREE.BoxGeometry(.12, .11, 4.9).translate(0, 9.4, 0), '#263241'));
  for (const side of [-1, 1]) parts.push(colored(new THREE.BoxGeometry(.36, .16, .8).translate(0, 9.35, side * 2.24), '#c4cbd0'));
  return merge(parts);
}

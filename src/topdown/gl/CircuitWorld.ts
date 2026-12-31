import * as THREE from 'three/webgpu';
import { CENTRE, corners, HALF_WIDTH, KERB, LAP, lapGap, LINE_AT, racingLine, trackCurvature, walls, type Corner } from '../Circuit';
import { gridPosition, ROOM_CAPACITY } from '../RaceGrid';
import { Buckets, Geom } from './Geom';
import type { PropName } from './PropAssets';
import { StaticBatch, type Piece } from './StaticBatch';
import * as Tex from './Textures';
import { fbm, hash, smooth, World } from './World';

/** Rows of road geometry round the lap, about 2.5 m apart, and how many make one cullable piece. */
const ROWS = Math.round(LAP / 2.5);
const PER_PIECE = 64;
/** Draw ranges restart this often, so a view across the infield does not draw the whole lap. */
const SECTORS = 4;
const EDGE = HALF_WIDTH + KERB;
const ACROSS = 8;
const WALL_H = .95;
const rowS = (i: number) => i * LAP / ROWS;
const up = new THREE.Vector3(0, 1, 0);
const inside = (s: number, a: number, b: number) => { const d = lapGap(s, (a + b) / 2); return Math.abs(d) <= (b - a) / 2; };

/** Five pairs of red lamps on the start gantry. */
export type StartLights = 0 | 1 | 2 | 3 | 4 | 5;

/** The race circuit: tarmac, kerbs, run-off, barriers, stands and the pit building. */
export class CircuitWorld extends World {
  // Set in build(), which the base constructor calls before subclass fields would be initialised.
  declare private lamps: THREE.MeshBasicMaterial[];
  declare private field: { x0: number; z0: number; nx: number; nz: number; h: Float32Array };

  protected build() {
    this.buildTerrain();
    const b = new Buckets();
    this.buildTrack(b);
    this.buildBarriers(b);
    this.buildPits(b);
    this.buildStands(b);
    this.buildGantries(b);
    this.buildMarkings();
    this.buildScenery(b);
    this.emit(b);
  }

  setFinish() {}
  setServiceClosed() {}
  /** The masts stand where buildScenery put them; no lamp model replaces them. */
  protected setLampHeads() {}

  /** How many of the five start lights are on. */
  setStartLights(on: number) {
    this.lamps.forEach((m, i) => m.color.set(i < on ? '#ff2314' : '#2a0d0c'));
  }

  protected addStatic(pieces: Piece[], material: THREE.Material, renderOrder = 0) {
    const sorted = [...pieces].sort((a, b) => a.order - b.order), size = Math.ceil(sorted.length / SECTORS);
    let mesh!: THREE.Mesh;
    for (let i = 0; i < sorted.length; i += size) {
      const batch = new StaticBatch(sorted.slice(i, i + size), material);
      mesh = batch.mesh;
      mesh.renderOrder = renderOrder;
      this.disposables.push(mesh.geometry);
      this.statics.push(batch);
      this.group.add(mesh);
    }
    return mesh;
  }

  /** Land height: a blend of the track's own heights nearby, so legs at different levels meet in a slope. */
  rawGround(x: number, z: number, _s: number, lat: number) {
    this.field ??= this.heightField();
    const { x0, z0, nx, nz, h } = this.field;
    const u = Math.max(0, Math.min(nx - 1.001, (x - x0) / 20)), v = Math.max(0, Math.min(nz - 1.001, (z - z0) / 20));
    const i = Math.floor(u), j = Math.floor(v), k = j * nx + i, f = u - i, g = v - j;
    const base = (h[k] * (1 - f) + h[k + 1] * f) * (1 - g) + (h[k + nx] * (1 - f) + h[k + nx + 1] * f) * g;
    return base - .35 + smooth((Math.abs(lat) - 60) / 120) * (fbm(x / 190, z / 190) - .4) * 14;
  }

  private heightField() {
    const pts: number[][] = [];
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let s = 0; s < LAP; s += 12) {
      const [x, y, z] = this.pt(s, CENTRE);
      pts.push([x, y, z]);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    x0 -= 460; z0 -= 460;
    const nx = Math.ceil((x1 + 460 - x0) / 20) + 1, nz = Math.ceil((z1 + 460 - z0) / 20) + 1;
    const h = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let sum = 0, weight = 0;
      for (const [x, y, z] of pts) {
        const d2 = (x - x0 - i * 20) ** 2 + (z - z0 - j * 20) ** 2 + 30, w = 1 / (d2 * d2);
        sum += w * y; weight += w;
      }
      h[j * nx + i] = sum / weight;
    }
    return { x0, z0, nx, nz, h };
  }

  /** Quad with a colour per corner. */
  private shaded(g: Geom, p: number[][], c: THREE.Color[], uv: [number, number][]) {
    g.quad(p[0], p[1], p[2], p[3], c[0], uv[0], uv[1], uv[2], uv[3]);
    const at = g.col.length - 18;
    if (at < 0) return;
    [0, 1, 2, 0, 2, 3].forEach((k, i) => { g.col[at + i * 3] = c[k].r; g.col[at + i * 3 + 1] = c[k].g; g.col[at + i * 3 + 2] = c[k].b; });
  }

  private rows(fn: (piece: number, a: number, c: number, i: number) => void, from = 0, to = LAP) {
    const first = Math.round(from / LAP * ROWS), last = Math.round(to / LAP * ROWS);
    for (let i = first; i < last; i++) fn(Math.floor((((i % ROWS) + ROWS) % ROWS) / PER_PIECE), rowS(i), rowS(i + 1), i);
  }

  /** Where each side of the track carries a kerb: the inside of each corner and the outside before and after it. */
  private kerbed(side: 1 | -1, s: number) {
    return corners().some(c => c.dir === side
      ? inside(s, c.start + 2, c.end + 6)
      : inside(s, c.end - 6, c.end + 34) || (c.radius < 90 && inside(s, c.start - 26, c.start + 8)));
  }

  /** The outside of a corner, from turn-in to well after the exit: gravel and tyre walls. */
  private runWide(side: 1 | -1, s: number, before = 8, after = 46) {
    return corners().some(c => c.dir !== side && c.radius < 130 && inside(s, c.start - before, c.end + after));
  }

  private buildTrack(b: Buckets) {
    const vs = LAP / Math.round(LAP / Tex.ROAD_V);
    const rubber = (s: number, lat: number) => {
      const d = (lat - racingLine(s)) / 1.5, busy = Math.min(1, .45 + Math.abs(trackCurvature(s)) * 30);
      return new THREE.Color().setScalar(1.08 - .42 * busy * Math.exp(-d * d));
    };
    const grass = ['#8c9a5c', '#7f8f52'].map(c => new THREE.Color(c));
    const stones = new THREE.Color('#c8b48c'), white = new THREE.Color('#efeee8'), red = new THREE.Color('#c3271d');
    this.rows((piece, a, c, i) => {
      const track = b.get(piece, 'track');
      for (let k = 0; k < ACROSS; k++) {
        const u0 = k / ACROSS, u1 = (k + 1) / ACROSS;
        const l0 = CENTRE + (u0 * 2 - 1) * HALF_WIDTH, l1 = CENTRE + (u1 * 2 - 1) * HALF_WIDTH;
        this.shaded(track, [this.pt(a, l0), this.pt(a, l1), this.pt(c, l1), this.pt(c, l0)],
          [rubber(a, l0), rubber(a, l1), rubber(c, l1), rubber(c, l0)], [[u0, a / vs], [u1, a / vs], [u1, c / vs], [u0, c / vs]]);
      }
      const w0 = walls(a), w1 = walls(c);
      for (const side of [-1, 1] as const) {
        const e = side < 0 ? 0 : 1;
        // Left to right keeps every face pointing up.
        const strip = (g: Geom, n0: number, n1: number, f0: number, f1: number, h0: number, h1: number, col: THREE.Color, u = .5) => {
          const p = [this.pt(a, n0, h0), this.pt(a, f0, h1), this.pt(c, f1, h1), this.pt(c, n1, h0)];
          if (side < 0) { [p[0], p[1]] = [p[1], p[0]]; [p[2], p[3]] = [p[3], p[2]]; }
          this.shaded(g, p, [col, col, col, col], [[u, a / vs], [u, a / vs], [u, c / vs], [u, c / vs]]);
        };
        const line = CENTRE + side * HALF_WIDTH, edge = CENTRE + side * EDGE;
        if (this.kerbed(side, a)) strip(b.get(piece, 'solid'), line, line, edge, edge, .005, .07, i % 2 ? white : red);
        else strip(track, line, line, edge, edge, 0, 0, white);
        const mid = (w: number) => side < 0 ? Math.max(w, edge - 2.2) : Math.min(w, edge + 2.2);
        const green = grass[Math.floor(i / 5) % 2];
        strip(b.get(piece, 'verge'), edge, edge, mid(w0[e]), mid(w1[e]), -.01, -.02, green);
        const trap = this.runWide(side, a);
        strip(b.get(piece, trap ? 'gravel' : 'verge'), mid(w0[e]), mid(w1[e]), w0[e], w1[e], -.02, -.03, trap ? stones : green);
      }
    });
  }

  private buildBarriers(b: Buckets) {
    const boards = new Map<number, Geom>(), wire = new Map<number, Geom>();
    const of = (m: Map<number, Geom>, k: number) => m.get(k) ?? m.set(k, new Geom()).get(k)!;
    const straight = (s: number) => [-20, 0, 20].every(d => Math.abs(trackCurvature(s + d)) < 1 / 500);
    for (const side of [-1, 1] as const) {
      const e = side < 0 ? 0 : 1, at = (s: number, out = 0) => walls(s)[e] + side * out;
      this.rows((piece, a, c, i) => {
        const g = b.get(piece, 'solid');
        const face = (out: number, h0: number, h1: number, col: string) =>
          g.quad(this.pt(a, at(a, out), h0), this.pt(c, at(c, out), h0), this.pt(c, at(c, out), h1), this.pt(a, at(a, out), h1), col);
        const top = (o0: number, o1: number, h: number, col: string) =>
          g.quad(this.pt(a, at(a, o0), h), this.pt(a, at(a, o1), h), this.pt(c, at(c, o1), h), this.pt(c, at(c, o0), h), col);
        if (this.runWide(side, a, 4, 40)) {
          // Bundled tyres behind painted conveyor belting.
          const col = ['#c3271d', '#efeee8'][Math.floor(i / 2) % 2];
          face(-.25, -.1, .16, '#1b1c1e'); face(-.25, .16, .92, col); face(-.25, .92, 1.08, '#1b1c1e');
          top(-.25, .55, 1.08, '#202225');
        } else {
          const paint = Math.floor(i / 24) % 2 ? '#1f4fa3' : '#b3261e';
          face(0, -.4, .62, '#d8d7d1'); face(0, .62, .78, paint); face(0, .78, WALL_H, '#d8d7d1');
          top(0, .35, WALL_H, '#e6e5df');
        }
        face(.55, -.6, WALL_H, '#a9a8a2');
        if (straight(a) && i % 4 === 0) {
          const s1 = rowS(i + 3.6), row = Math.floor(i / 16) + (side > 0 ? 3 : 0);
          if (Math.floor(i / 4) % 8 < 5) {
            const v1 = 1 - (row % (Tex.BOARD_ROWS - 1)) / Tex.BOARD_ROWS, v0 = v1 - 1 / Tex.BOARD_ROWS;
            // Read left to right by somebody facing the wall.
            const [l, r] = side < 0 ? [a, s1] : [s1, a];
            of(boards, piece).quad(this.pt(l, at(l, -.03), .02), this.pt(r, at(r, -.03), .02), this.pt(r, at(r, -.03), .9), this.pt(l, at(l, -.03), .9),
              '#ffffff', [0, v0], [1, v0], [1, v1], [0, v1]);
          }
        }
        // Debris fence along the main straight, where the crowd is closest.
        if (inside(a, -260, 190)) {
          const base = this.pt(a, at(a, .3), WALL_H), p1 = this.pt(c, at(c, .3), WALL_H);
          of(wire, piece).quad(base, p1, [p1[0], p1[1] + 2.4, p1[2]], [base[0], base[1] + 2.4, base[2]], '#ffffff', [0, 0], [8, 0], [8, 8], [0, 8]);
          if (i % 2 === 0) this.post(g, base, .09, 2.5, '#8d959b');
        }
      });
    }
    // Braking distances before the corners at the end of a straight.
    for (const c of this.heavy()) {
      [150, 100, 50].forEach((m, i) => {
        const s = c.start - m + 12, side = c.dir > 0 ? -1 : 1, lat = walls(s)[side < 0 ? 0 : 1] + side * .9;
        const [x0, x1] = [i / 4, (i + 1) / 4], v1 = 1 / Tex.BOARD_ROWS;
        const l = this.pt(s, lat - .8, 1.15), r = this.pt(s, lat + .8, 1.15);
        of(boards, Math.floor(((s + LAP) % LAP) / LAP * ROWS / PER_PIECE)).quad(l, r, [r[0], r[1] + 1.2, r[2]], [l[0], l[1] + 1.2, l[2]], '#ffffff', [x0, 0], [x1, 0], [x1, v1], [x0, v1]);
        this.post(b.get(0, 'solid'), this.pt(s + .1, lat, -.3), .12, 1.6, '#59636b');
      });
    }
    this.boardMaterial = new THREE.MeshStandardMaterial({ map: Tex.boardsTexture(this.aniso), roughness: .6, side: THREE.DoubleSide });
    const fence = new THREE.MeshLambertMaterial({ map: Tex.fenceTexture(this.aniso), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.disposables.push(this.boardMaterial, this.boardMaterial.map!, fence, fence.map!);
    const list = (m: Map<number, Geom>) => [...m].map(([order, g]) => ({ order, geometry: g.build() }));
    this.addStatic(list(boards), this.boardMaterial, .15);
    this.addStatic(list(wire), fence, 2);
  }
  declare private boardMaterial: THREE.MeshStandardMaterial;

  private post(g: Geom, base: number[], size: number, height: number, color: string, heading = 0) {
    g.box(new THREE.Matrix4().compose(new THREE.Vector3(base[0], base[1], base[2]), new THREE.Quaternion().setFromAxisAngle(up, -heading),
      new THREE.Vector3(size, height, size)), color);
  }

  /** Corners reached at the end of a long straight. */
  private heavy(): Corner[] {
    const all = corners();
    return all.filter((c, i) => c.radius < 80 && lapGap(c.start, all[(i + all.length - 1) % all.length].end) > 170);
  }

  /** Is this strip of land beside the track free of every other part of it? */
  private clear(s0: number, s1: number, lat0: number, lat1: number, margin = 6) {
    for (let s = s0; s <= s1; s += 8) for (const lat of [lat0, (lat0 + lat1) / 2, lat1]) {
      const p = this.pt(s, lat), near = this.nearestRoad(p[0], p[2]);
      if (!near) continue;
      const [l, r] = walls(near.s);
      if (near.lat > l - margin && near.lat < r + margin) return false;
      if (Math.abs(lapGap(near.s, s)) > 60) return false;
    }
    return true;
  }

  /** A box standing on the land, aligned with the track; `lat` is its near face, `side` points away from the track. */
  private block(g: Geom, s0: number, s1: number, lat: number, depth: number, h0: number, h1: number, side: number, color: string) {
    const mid = (s0 + s1) / 2, p = this.pt(mid, lat + side * depth / 2, h0);
    g.box(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Quaternion().setFromAxisAngle(up, -this.frame.heading(mid)),
      new THREE.Vector3(depth, h1 - h0, s1 - s0)), color);
  }

  private buildPits(b: Buckets) {
    const from = -190, to = 110, wall = Math.max(...[-190, -120, -50, 20, 110].map(s => walls(s)[1]));
    const lane = wall + 1.2, front = wall + 15;
    if (!this.clear(from, to, lane, front + 14, 0)) return;
    this.rows((piece, a, c) => {
      b.get(piece, 'track').quad(this.pt(a, walls(a)[1] + .55, -.06), this.pt(a, front, -.06), this.pt(c, front, -.06), this.pt(c, walls(c)[1] + .55, -.06), '#d2d2d2',
        [.5, a / 10], [.5, a / 10], [.5, c / 10], [.5, c / 10]);
    }, from, to);
    const BAY = 7.5;
    for (let s = from, i = 0; s < to; s += BAY, i++) {
      const g = b.get(Math.floor(((s + LAP) % LAP) / LAP * ROWS / PER_PIECE), 'solid'), e = s + BAY;
      this.block(g, s, e, front, 14, -1.5, 4.3, 1, '#e9e8e3');
      this.block(g, s + .7, e - .7, front - .06, .1, 0, 3.4, 1, i % 3 === 2 ? '#5d6770' : '#20252b');
      this.block(g, s + .7, e - .7, front - .12, .1, 3.5, 4.1, 1, ['#b3261e', '#1f4fa3', '#f2b705', '#0b663a', '#ff7a1a'][Math.floor(i / 2) % 5]);
      this.block(g, s, e, front + 1.4, 11, 4.3, 7.6, 1, '#2d3b47');
      this.block(g, s, s + .35, front + 1.3, .3, 4.3, 7.6, 1, '#e9e8e3');
      this.block(g, s, e, front - 1.6, 16.5, 7.6, 8.1, 1, '#f3f2ee');
    }
    const tower = b.get(0, 'solid');
    this.block(tower, 18, 28, front + 3, 9, 8.1, 15, 1, '#dcdbd5');
    this.block(tower, 17, 29, front + 2, 11, 15, 18.4, 1, '#273541');
    this.block(tower, 16.4, 29.6, front + 1.4, 12.2, 18.4, 19, 1, '#f3f2ee');
  }

  private buildStands(b: Buckets) {
    const spots: [number, number, 1 | -1][] = [[-230, 150, -1]];
    for (const c of this.heavy()) spots.push([c.start - 70, c.start + 10, c.dir > 0 ? -1 : 1], [c.end + 4, c.end + 70, c.dir > 0 ? -1 : 1]);
    const crowd = new Map<number, Geom>();
    for (const [from, to, side] of spots) {
      const e = side < 0 ? 0 : 1, rows = from < 0 ? 13 : 9;
      const lat = (s: number, out: number) => walls(s)[e] + side * (7 + out);
      if (!this.clear(from, to, lat((from + to) / 2, 0), lat((from + to) / 2, rows * .95 + 2))) continue;
      this.rows((piece, a, c, i) => {
        const g = b.get(piece, 'solid');
        const people = crowd.get(piece) ?? crowd.set(piece, new Geom()).get(piece)!;
        const face = (to_: Geom, out: number, h0: number, h1: number, col: string, u?: [number, number]) => to_.quad(
          this.pt(a, lat(a, out), h0), this.pt(c, lat(c, out), h0), this.pt(c, lat(c, out), h1), this.pt(a, lat(a, out), h1), col,
          u ? [u[0], 0] : undefined, u ? [u[1], 0] : undefined, u ? [u[1], 1] : undefined, u ? [u[0], 1] : undefined);
        const flat = (o0: number, o1: number, h0: number, h1: number, col: string) => g.quad(
          this.pt(a, lat(a, o0), h0), this.pt(a, lat(a, o1), h1), this.pt(c, lat(c, o1), h1), this.pt(c, lat(c, o0), h0), col);
        const aisle = i % 8 === 0;
        face(g, 0, -1.5, 1.3, '#cfcdc5');
        for (let r = 0; r < rows; r++) {
          const h = 1.3 + r * .55, o = r * .95;
          flat(o, o + .95, h, h, '#8f8e88');
          face(g, o + .95, h, h + .55, '#7c7b76');
          if (!aisle) face(people, o + .6, h, h + 1.02, '#ffffff', [a / 12 + r * .37, c / 12 + r * .37]);
        }
        const back = rows * .95, top = 1.3 + rows * .55;
        face(g, back, -1.5, top + 4.4, '#b9b7ae');
        flat(-1.5, back + .4, top + 3.2, top + 4.6, '#eceae4');
        if (i % 6 === 0) this.post(g, this.pt(a, lat(a, back - .4), top), .3, 4.2, '#7a838a');
      }, from, to);
    }
    const mat = new THREE.MeshLambertMaterial({ map: Tex.crowdTexture(this.aniso), side: THREE.DoubleSide });
    this.disposables.push(mat, mat.map!);
    this.addStatic([...crowd].map(([order, g]) => ({ order, geometry: g.build() })), mat, .15);
  }

  /** Beam across the track at height 6 to 7.4 m carrying a sponsor's name on both sides. */
  private arch(b: Buckets, boards: Geom, s: number, row: number) {
    const g = b.get(Math.floor(((s + LAP) % LAP) / LAP * ROWS / PER_PIECE), 'solid'), [l, r] = walls(s);
    const a = l - 1.2, z = r + 1.2, h = this.frame.heading(s);
    for (const lat of [a, z]) this.post(g, this.pt(s, lat, -1), .7, 8.2, '#e6e5df', h);
    const p = this.pt(s, (a + z) / 2, 5.9);
    g.box(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Quaternion().setFromAxisAngle(up, -h), new THREE.Vector3(z - a, 1.6, .8)), '#e6e5df');
    const v1 = 1 - row / Tex.BOARD_ROWS, v0 = v1 - 1 / Tex.BOARD_ROWS, mid = (a + z) / 2, half = Math.min(7, (z - a) / 2 - .5);
    for (const d of [-1, 1]) {
      const y = s + d * .45, [x0, x1] = d < 0 ? [mid - half, mid + half] : [mid + half, mid - half];
      boards.quad(this.pt(y, x0, 6), this.pt(y, x1, 6), this.pt(y, x1, 7.4), this.pt(y, x0, 7.4), '#ffffff', [0, v0], [1, v0], [1, v1], [0, v1]);
    }
  }

  private buildGantries(b: Buckets) {
    const boards = new Geom(), start = LINE_AT + 9;
    this.arch(b, boards, start, 3);
    const longest = corners().reduce((best, c, i, all) => {
      const from = all[(i + all.length - 1) % all.length].end, length = lapGap(c.start, from);
      return length > best.length ? { from, length } : best;
    }, { from: 0, length: 0 });
    this.arch(b, boards, longest.from + longest.length * .35, 1);
    this.arch(b, boards, longest.from + longest.length * .7, 0);
    const mesh = this.mesh(boards, this.boardMaterial);
    this.group.add(mesh);
    // Start lights hang under the beam, facing the grid.
    this.lamps = [];
    const g = b.get(0, 'solid'), h = this.frame.heading(start);
    const lens = new THREE.CircleGeometry(.24, 16);
    this.disposables.push(lens);
    for (let i = 0; i < 5; i++) {
      const lat = CENTRE + (i - 2) * 1.25, p = this.pt(start - .1, lat, 4.35);
      g.box(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Quaternion().setFromAxisAngle(up, -h), new THREE.Vector3(.72, 1.5, .3)), '#101214');
      const material = new THREE.MeshBasicMaterial({ color: '#2a0d0c' });
      this.lamps.push(material);
      this.disposables.push(material);
      for (const y of [4.75, 5.45]) {
        const lamp = new THREE.Mesh(lens, material);
        lamp.position.fromArray(this.pt(start - .28, lat, y));
        lamp.rotation.y = -h;
        this.group.add(lamp);
      }
    }
  }

  /** Start line, grid boxes. */
  private buildMarkings() {
    const g = new Geom();
    const rect = (s0: number, s1: number, l0: number, l1: number, color: string) =>
      g.quad(this.pt(s0, l0, .012), this.pt(s0, l1, .012), this.pt(s1, l1, .012), this.pt(s1, l0, .012), color);
    const cell = HALF_WIDTH * 2 / 26;
    for (let i = 0; i < 26; i++) for (let j = 0; j < 2; j++) {
      rect(LINE_AT + j * .5 - .5, LINE_AT + j * .5, CENTRE - HALF_WIDTH + i * cell, CENTRE - HALF_WIDTH + (i + 1) * cell, (i + j) % 2 ? '#f4f4ef' : '#15171a');
    }
    for (let slot = 0; slot < ROOM_CAPACITY; slot++) {
      const { s, lateral } = gridPosition(slot);
      const nose = s + 2.95;
      rect(nose, nose + .14, lateral - 1.25, lateral + 1.25, '#f0efe9');
      for (const d of [-1, 1]) rect(nose - 1.1, nose, lateral + d * 1.25 - .06, lateral + d * 1.25 + .06, '#f0efe9');
    }
    const mat = this.mats.decal.clone();
    mat.vertexColors = true;
    this.disposables.push(mat);
    const mesh = this.mesh(g, mat);
    mesh.renderOrder = 2;
    this.group.add(mesh);
  }

  private buildScenery(b: Buckets) {
    const f = this.frame, q = new THREE.Quaternion();
    for (let i = 0, placed = 0; i < 9000 && placed < 2200; i++) {
      const s = hash(i * 3 + 1) * LAP, side = hash(i * 3 + 2) < .5 ? -1 : 1, [l, r] = walls(s);
      const dist = 26 + Math.pow(hash(i * 3 + 3), 1.3) * 190, lat = side < 0 ? l - dist : r + dist;
      const p = f.point(s, lat, 0, this.p), near = this.nearestRoad(p[0], p[2]);
      if (near) {
        const [nl, nr] = walls(near.s);
        if (near.lat > nl - 24 && near.lat < nr + 24) continue;
        // Keep the paddock behind the pits open.
        if (inside(near.s, -240, 160) && near.lat > 0 && near.lat < 75) continue;
      }
      const h = this.terrainSampler(p[0], p[2]);
      // Clumps with open grass between them.
      if (h === null || fbm(p[0] / 55, p[2] / 55) < .43) continue;
      const k = hash(i * 13), name: PropName = k < .55 ? 'neem_tree' : k < .8 ? 'gulmohar_tree' : 'banyan_tree';
      const scale = .8 + hash(i * 17) * .4;
      q.setFromAxisAngle(up, hash(i * 19) * Math.PI * 2);
      const c = new THREE.Color().setHSL(.2 + hash(i * 29) * .12, .35 + hash(i * 31) * .3, .72 + hash(i * 37) * .2);
      c.multiplyScalar(1 / Math.max(c.r, c.g, c.b));
      this.place(name, { s: near?.s ?? s, m: new THREE.Matrix4().compose(new THREE.Vector3(p[0], h - .1, p[2]), q, new THREE.Vector3(scale, scale, scale)), c });
      placed++;
    }
    // Floodlight masts behind the barriers; at night they light the tarmac edge to edge.
    this.lampHeads.length = this.lampPools.length = 0;
    for (let i = 0, n = Math.round(LAP / 44); i < n; i++) {
      const s = i * LAP / n, side = i % 2 ? 1 : -1, lat = walls(s)[side < 0 ? 0 : 1] + side * 3;
      if (!this.clear(s, s, lat, lat, 1)) continue;
      const g = b.get(Math.floor(s / LAP * ROWS / PER_PIECE), 'solid'), h = f.heading(s);
      this.post(g, this.pt(s, lat, -1.5), .28, 14.5, '#87909a', h);
      const head = this.pt(s, lat - side * .4, 12.6);
      g.box(new THREE.Matrix4().compose(new THREE.Vector3(head[0], head[1], head[2]), new THREE.Quaternion().setFromAxisAngle(up, -h), new THREE.Vector3(.3, 1.1, 2.4)), '#dfe5ea');
      this.lampHeads.push(new THREE.Vector3(head[0], head[1] + .5, head[2]));
    }
    for (let i = 0, n = Math.round(LAP / 9); i < n; i++) for (const d of [-3.2, 3.2]) this.lampPools.push({ s: i * LAP / n, lat: CENTRE + d });
  }
}

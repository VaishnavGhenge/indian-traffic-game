// Deterministic, endless city grid for the open-world mode.
// World axes: x east, z south, y up. Road centre lines run along x = i*BLOCK and z = j*BLOCK.
// India keeps left, so each direction's lanes sit to the left of its travel direction.

export const BLOCK = 100;
export const ROAD_HALF = 8;
export const WALK = 3.5;
/** Kerb height of the footpath and lots, metres. */
export const KERB = 0.15;
/** Lane centre offsets to the left of travel: [kerb-side slow lane, median-side fast lane]. */
export const LANES = [5.8, 2.0] as const;
/** Distance from a junction centre to the stop line. */
export const STOP = ROAD_HALF + 5;
/** Interior lot edge, measured from a road centre line. */
export const LOT_INSET = ROAD_HALF + WALK;

export type LotKind = 'towers' | 'market' | 'park' | 'ground';
export type FacadeStyle = 0 | 1 | 2; // residential, IT glass, shops

export interface Building {
  x: number; z: number; // centre
  w: number; d: number; h: number; // x size, z size, height
  style: FacadeStyle;
  tint: number;
}

export interface Tree { x: number; z: number; scale: number; variant: 0 | 1 }

export interface Lot {
  i: number; j: number;
  kind: LotKind;
  buildings: Building[];
  trees: Tree[];
}

export function hash(i: number, j: number, salt = 0): number {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(salt | 0, 2147483587);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function rng(i: number, j: number, salt: number) {
  let n = 0;
  return () => hash(i, j, salt * 977 + n++);
}

const lots = new Map<string, Lot>();

export function lotKind(i: number, j: number): LotKind {
  // Keep the start junction surrounded by buildings so the first view looks like a city.
  if (Math.abs(i) + Math.abs(j) <= 1) return i === 0 && j === 0 ? 'market' : 'towers';
  const r = hash(i, j, 1);
  return r < 0.5 ? 'towers' : r < 0.7 ? 'market' : r < 0.87 ? 'park' : 'ground';
}

const RES_TINTS = [0xf2eadf, 0xe8dfd1, 0xd8d3cb, 0xead8c8, 0xd6dce2, 0xf0d9b5];
const IT_TINTS = [0xcbe0f2, 0xb8d4e8, 0xdbe9f4, 0xa8c6dd];
const SHOP_TINTS = [0xffffff, 0xf3e7d3, 0xe7efe0, 0xf6dede];

/** Contents of block (i, j), which spans x in [i*BLOCK, (i+1)*BLOCK] and z in [j*BLOCK, (j+1)*BLOCK]. */
export function lotAt(i: number, j: number): Lot {
  const key = i + ',' + j;
  const cached = lots.get(key);
  if (cached) return cached;
  const kind = lotKind(i, j);
  const rand = rng(i, j, 7);
  const x0 = i * BLOCK + LOT_INSET;
  const z0 = j * BLOCK + LOT_INSET;
  const size = BLOCK - 2 * LOT_INSET;
  const buildings: Building[] = [];
  const trees: Tree[] = [];
  const tree = (x: number, z: number) =>
    trees.push({ x, z, scale: 0.75 + rand() * 0.6, variant: rand() < 0.5 ? 0 : 1 });

  if (kind === 'towers') {
    // 2 x 2 plots, each with one tower set back from the footpath.
    const plot = size / 2;
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      if (rand() < 0.12) { tree(x0 + plot * (a + 0.5), z0 + plot * (b + 0.5)); continue; }
      const it = rand() < 0.3;
      const w = 16 + rand() * (plot - 22);
      const d = 16 + rand() * (plot - 22);
      buildings.push({
        x: x0 + plot * (a + 0.5) + (rand() - 0.5) * (plot - w - 4),
        z: z0 + plot * (b + 0.5) + (rand() - 0.5) * (plot - d - 4),
        w, d,
        h: (it ? 26 : 14) + rand() * (it ? 42 : 34),
        style: it ? 1 : 0,
        tint: (it ? IT_TINTS : RES_TINTS)[Math.floor(rand() * (it ? IT_TINTS.length : RES_TINTS.length))],
      });
    }
  } else if (kind === 'market') {
    // Low shop rows facing each road, a courtyard in the middle.
    const depth = 12;
    const count = 4;
    const len = size / count;
    for (let k = 0; k < count; k++) {
      const h = 6.5 + rand() * 6;
      const tint = SHOP_TINTS[Math.floor(rand() * SHOP_TINTS.length)];
      const along = len * (k + 0.5);
      const shrink = len - 1.2;
      if (rand() > 0.08) buildings.push({ x: x0 + along, z: z0 + depth / 2, w: shrink, d: depth, h, style: 2, tint });
      if (rand() > 0.08) buildings.push({ x: x0 + along, z: z0 + size - depth / 2, w: shrink, d: depth, h: h + rand() * 3, style: 2, tint });
      if (k > 0 && k < count - 1) {
        if (rand() > 0.1) buildings.push({ x: x0 + depth / 2, z: z0 + along, w: depth, d: shrink, h, style: 2, tint });
        if (rand() > 0.1) buildings.push({ x: x0 + size - depth / 2, z: z0 + along, w: depth, d: shrink, h, style: 2, tint });
      }
    }
    tree(x0 + size / 2, z0 + size / 2);
  } else if (kind === 'park') {
    for (let n = 0; n < 16; n++) tree(x0 + 4 + rand() * (size - 8), z0 + 4 + rand() * (size - 8));
  } else {
    // Open ground (maidan): trees only along the edges, room to drift.
    for (let n = 0; n < 10; n++) {
      const t = 3 + rand() * (size - 6);
      const edge = Math.floor(rand() * 4);
      const e = 2.5;
      if (edge === 0) tree(x0 + t, z0 + e);
      else if (edge === 1) tree(x0 + t, z0 + size - e);
      else if (edge === 2) tree(x0 + e, z0 + t);
      else tree(x0 + size - e, z0 + t);
    }
  }
  // Roadside trees on the footpath of the block's west and north edges.
  for (let k = 0; k < 3; k++) {
    if (rand() < 0.55) tree(i * BLOCK + ROAD_HALF + 1.6, j * BLOCK + 24 + k * 26 + rand() * 6);
    if (rand() < 0.55) tree(i * BLOCK + 24 + k * 26 + rand() * 6, j * BLOCK + ROAD_HALF + 1.6);
  }
  const lot: Lot = { i, j, kind, buildings, trees };
  if (lots.size > 4000) lots.clear();
  lots.set(key, lot);
  return lot;
}

export const blockOf = (v: number) => Math.floor(v / BLOCK);

/** Distance from the nearest road centre line along each axis. */
export function surfaceAt(x: number, z: number): 'road' | 'walk' | 'lot' {
  const dx = Math.abs(x - Math.round(x / BLOCK) * BLOCK);
  const dz = Math.abs(z - Math.round(z / BLOCK) * BLOCK);
  const d = Math.min(dx, dz);
  return d <= ROAD_HALF ? 'road' : d <= LOT_INSET ? 'walk' : 'lot';
}

const AREAS = [
  'Baner', 'Aundh', 'Wakad', 'Hinjewadi', 'Pashan', 'Balewadi', 'Kothrud', 'Shivajinagar',
  'Pimple Saudagar', 'Sus', 'Bavdhan', 'Deccan', 'Karve Nagar', 'Viman Nagar', 'Kharadi', 'Hadapsar',
];

export function areaName(x: number, z: number): string {
  const i = Math.floor(x / (BLOCK * 4));
  const j = Math.floor(z / (BLOCK * 4));
  return AREAS[Math.floor(hash(i, j, 3) * AREAS.length)];
}

/** Signal phase for the junction at grid node (i, j). */
export type Signal = 'green' | 'amber' | 'red';
export const SIGNAL_CYCLE = 26;

export function signalFor(i: number, j: number, alongX: boolean, time: number): Signal {
  // Small junctions every other node have no signal: everyone just negotiates.
  if (!hasSignal(i, j)) return 'green';
  const t = (time + hash(i, j, 5) * SIGNAL_CYCLE) % SIGNAL_CYCLE;
  const phase = alongX ? t : (t + SIGNAL_CYCLE / 2) % SIGNAL_CYCLE;
  return phase < 10 ? 'green' : phase < 12.5 ? 'amber' : 'red';
}

export function hasSignal(i: number, j: number): boolean {
  return (i + j) % 2 === 0 || hash(i, j, 9) < 0.35;
}

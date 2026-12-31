// Reads TD_VEHICLE_SPECS from the game source so the art pipeline and its test
// use the same dimensions as the simulation, without compiling TypeScript.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

export function vehicleSpecs() {
  const src = readFileSync(join(ROOT, 'src/topdown/TopDownTypes.ts'), 'utf8');
  const start = src.indexOf('export const TD_VEHICLE_SPECS');
  const body = src.slice(start, src.indexOf('\n};', start));
  const specs = {};
  const re = /kind: '([a-z0-9_]+)'([\s\S]*?)\n  \},/g;
  let m;
  while ((m = re.exec(body))) {
    const text = m[2];
    const num = (k) => Number((text.match(new RegExp(`${k}: ([\\d.]+)`)) ?? [])[1]);
    const bool = (k) => (text.match(new RegExp(`${k}: (true|false)`)) ?? [])[1] === 'true';
    const colors = [...((text.match(/colors: \[([^\]]*)\]/) ?? [])[1] ?? '').matchAll(/'(#[0-9a-fA-F]{6})'/g)].map((c) => c[1]);
    specs[m[1]] = {
      kind: m[1], length: num('length'), width: num('width'), height: num('height'),
      wheelbase: num('wheelbase'), isTwoWheeler: bool('isTwoWheeler'), isHeavy: bool('isHeavy'), colors,
    };
  }
  if (!Object.keys(specs).length) throw new Error('could not parse TD_VEHICLE_SPECS');
  return specs;
}

// Kinds that have a Blender script (art/blender/vehicles/<kind>.py).
export function modelledKinds() {
  return readdirSync(join(ROOT, 'art/blender/vehicles'))
    .filter((f) => f.endsWith('.py') && !f.startsWith('_'))
    .map((f) => f.slice(0, -3))
    .sort();
}

// Material names from art/blender/lib/materials.py (SLOTS and FIXED).
export function materialNames() {
  const src = readFileSync(join(ROOT, 'art/blender/lib/materials.py'), 'utf8');
  const block = (name) => {
    const s = src.indexOf(`${name} = {`);
    const e = src.indexOf('\n}', s);
    return [...src.slice(s, e).matchAll(/"([a-zA-Z0-9_]+)": dict\(/g)].map((x) => x[1]);
  };
  return { slots: block('SLOTS'), fixed: block('FIXED') };
}

/** Cars converted from downloaded models, by kind: see art/sources.json. */
export const IMPORTED = new Set(JSON.parse(readFileSync(join(ROOT, 'art/sources.json'), 'utf8')).map((m) => m.kind));

export const BUDGET = { imported: 60000, car: 12000, twoWheeler: 10000, auto: 10000, heavy: 20000 };

export function budgetFor(spec) {
  if (IMPORTED.has(spec.kind)) return BUDGET.imported;
  if (spec.isTwoWheeler) return BUDGET.twoWheeler;
  if (spec.isHeavy) return BUDGET.heavy;
  if (spec.kind === 'auto') return BUDGET.auto;
  return BUDGET.car;
}

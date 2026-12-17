// Contract check for the Blender-built roadside props (art/blender/lib/props.py
// documents the contract). Reads only the GLB JSON chunk, so no decoder is needed.
// Run with `node tests/art-props.mjs`.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspect, materialBox, readGlb } from '../art/glb-inspect.mjs';
import { ROOT, materialNames } from '../art/specs.mjs';

const MAX_KB = 512;
const QUANT = 0.002; // meshopt position quantisation
const CLASS_BUDGET = { tree: 3000, small: 1000, structure: 3500, building: 5000 };
const CARD_SLOTS = ['slot_foliage', 'slot_bloom'];

// class and plausible overall height in metres
const PROPS = {
  neem_tree: ['tree', 6, 12],
  banyan_tree: ['tree', 8, 15],
  gulmohar_tree: ['tree', 6, 11],
  coconut_palm: ['tree', 9, 16],
  shrub_clump: ['small', 0.8, 2.5],
  street_lamp: ['small', 8, 11],
  guard_rail: ['small', 0.6, 1.2],
  jersey_barrier: ['small', 0.7, 1.2],
  km_stone: ['small', 0.6, 1.2],
  chevron_sign: ['small', 1.2, 3],
  curve_sign: ['small', 1.8, 3.5],
  gantry_sign: ['structure', 6, 10],
  billboard: ['structure', 9, 16],
  building_a: ['building', 5, 15],
  building_b: ['building', 5, 15],
  building_c: ['building', 5, 15],
  dhaba: ['building', 2.5, 4.5],
};

const pyBlock = (file, name) => {
  const src = readFileSync(join(ROOT, file), 'utf8');
  const s = src.indexOf(`${name} = {`);
  assert.ok(s >= 0, `${file}: ${name} not found`);
  const e = src.indexOf('\n}', s);
  return [...src.slice(s, e).matchAll(/"([a-zA-Z0-9_]+)": dict\(/g)].map((x) => x[1]);
};
const tintSrc = readFileSync(join(ROOT, 'art/blender/lib/props.py'), 'utf8').match(/TINT_SLOTS = \(([^)]*)\)/)[1];
const TINT_SLOTS = [...tintSrc.matchAll(/"([a-z_]+)"/g)].map((x) => x[1]);
const shared = materialNames();
const known = new Set([
  ...shared.slots, ...shared.fixed,
  ...pyBlock('art/blender/lib/prop_materials.py', 'PROP_SLOTS'),
  ...pyBlock('art/blender/lib/prop_materials.py', 'PROP_FIXED'),
]);

const scripts = readdirSync(join(ROOT, 'art/blender/props'))
  .filter((f) => f.endsWith('.py') && !f.startsWith('_'))
  .map((f) => f.slice(0, -3));
for (const s of scripts) assert.ok(PROPS[s], `${s}: script has no entry in tests/art-props.mjs`);

const rows = [];
const near = (a, b, tol) => Math.abs(a - b) <= tol;

for (const [name, [cls, hMin, hMax]] of Object.entries(PROPS)) {
  const file = join(ROOT, 'public/models/props', `${name}.glb`);
  assert.ok(existsSync(file), `${name}: missing ${file} (run node art/build-props.mjs ${name})`);
  const { json, size: bytes } = readGlb(file);
  const nodes = inspect(json);
  const by = (n) => nodes.find((x) => x.name === n);

  // root, extras and LOD nodes
  const root = by(name);
  assert.ok(root, `${name}: root node named "${name}"`);
  const ex = root.extras;
  assert.equal(ex.prop, name, `${name}: extras.prop`);
  const lod0 = by('LOD0');
  const lod1 = by('LOD1');
  assert.ok(lod0?.triangles > 0, `${name}: LOD0 mesh`);
  assert.ok(lod1?.triangles > 0, `${name}: LOD1 mesh`);
  const children = (root.node.children ?? []).map((i) => json.nodes[i].name);
  assert.deepEqual(children.sort(), ['LOD0', 'LOD1'], `${name}: root has exactly LOD0 and LOD1 as children`);
  assert.equal(ex.triangles?.LOD0, lod0.triangles, `${name}: extras.triangles.LOD0`);
  assert.equal(ex.triangles?.LOD1, lod1.triangles, `${name}: extras.triangles.LOD1`);

  // budgets
  assert.ok(ex.budget <= CLASS_BUDGET[cls], `${name}: budget ${ex.budget} above the ${cls} cap ${CLASS_BUDGET[cls]}`);
  assert.ok(lod0.triangles <= ex.budget, `${name}: LOD0 ${lod0.triangles} triangles > budget ${ex.budget}`);
  const ratio = lod1.triangles / lod0.triangles;
  assert.ok(ratio >= 0.1 && ratio <= 0.6, `${name}: LOD1 is ${(ratio * 100).toFixed(1)}% of LOD0 (want 10-60%)`);

  // materials
  const used0 = new Set(lod0.materials);
  const used = new Set([...lod0.materials, ...lod1.materials]);
  for (const m of used) assert.ok(known.has(m), `${name}: unknown material "${m}"`);
  for (const m of json.materials) {
    assert.notEqual(m.alphaMode, 'BLEND', `${name}: ${m.name} uses BLEND`);
    if (CARD_SLOTS.includes(m.name)) {
      assert.equal(m.alphaMode, 'MASK', `${name}: ${m.name} alphaMode`);
      assert.equal(m.alphaCutoff, 0.5, `${name}: ${m.name} alphaCutoff`);
      assert.equal(m.doubleSided, true, `${name}: ${m.name} doubleSided`);
    } else {
      assert.ok((m.alphaMode ?? 'OPAQUE') === 'OPAQUE', `${name}: ${m.name} should be opaque`);
    }
  }
  assert.deepEqual([...(ex.tint ?? [])].sort(), TINT_SLOTS.filter((m) => used0.has(m)).sort(), `${name}: extras.tint`);
  if (cls === 'tree') assert.ok(used0.has('slot_foliage'), `${name}: tree without slot_foliage cards`);

  // COLOR_0 (baked AO) on every primitive
  for (const n of [lod0, lod1]) {
    for (const p of n.primitives) assert.ok('COLOR_0' in p.attributes, `${name}: ${n.name} primitive without COLOR_0`);
  }

  // placement: on the ground
  const b = lod0.worldBox;
  const size = [0, 1, 2].map((i) => b.max[i] - b.min[i]);
  assert.ok(b.min[1] >= -0.05 - QUANT && b.min[1] <= 0.05, `${name}: min y ${b.min[1].toFixed(3)} (want within 0.05 of the ground)`);
  assert.ok(size[1] >= hMin && size[1] <= hMax, `${name}: height ${size[1].toFixed(2)} outside ${hMin}-${hMax} m`);
  // the origin is the base (trunk, pole, plinth centre), so cantilevered parts may
  // shift the bounds; it must still sit well inside the footprint
  for (const i of [0, 2]) {
    const c = (b.min[i] + b.max[i]) / 2;
    assert.ok(Math.abs(c) <= 0.05 + size[i] * 0.3, `${name}: origin not inside the footprint on ${'xyz'[i]} (bounds centre ${c.toFixed(2)})`);
  }
  // LOD1 stays inside LOD0 (cards may grow a little with the sparser set)
  const tol = cls === 'tree' || used0.has('slot_foliage') ? 0.12 : 0.03;
  for (let i = 0; i < 3; i++) {
    const slack = tol * (tol > 0.05 ? size[i] : 1);
    assert.ok(lod1.worldBox.min[i] >= b.min[i] - slack && lod1.worldBox.max[i] <= b.max[i] + slack,
      `${name}: LOD1 sticks out of LOD0 on axis ${'xyz'[i]}`);
  }

  // tiling props span exactly one tile along X
  if (ex.tile !== undefined) {
    assert.ok(ex.tile > 0, `${name}: extras.tile`);
    assert.ok(near(size[0], ex.tile, 0.1), `${name}: X extent ${size[0].toFixed(3)} vs tile ${ex.tile}`);
  }
  if (['guard_rail', 'jersey_barrier'].includes(name)) assert.ok(ex.tile, `${name}: tiling prop without extras.tile`);

  // sign faces
  if (ex.sign) {
    assert.equal(ex.sign.material, 'slot_sign', `${name}: extras.sign.material`);
    assert.ok(used0.has('slot_sign'), `${name}: extras.sign but no slot_sign in LOD0`);
    const s = materialBox(json, lod0, 'slot_sign');
    const sw = Math.max(s.max[0] - s.min[0], s.max[2] - s.min[2]);
    // shop rows carry one board per shop side by side: they span the board widths plus the gaps
    const widths = ex.sign.widths ?? [ex.sign.width];
    assert.equal(widths.length, ex.sign.count ?? 1, `${name}: extras.sign.count`);
    assert.equal(Math.max(...widths), ex.sign.width, `${name}: extras.sign.width is the widest board`);
    const total = widths.reduce((a, w) => a + w, 0);
    assert.ok(sw >= total - 0.05 && sw <= total + 0.4 * (widths.length - 1) + 0.05,
      `${name}: sign(s) span ${sw.toFixed(2)} m, board widths add up to ${total.toFixed(2)}`);
    assert.ok(near(s.max[1] - s.min[1], ex.sign.height, 0.05), `${name}: sign height vs extras ${ex.sign.height}`);
  }

  // lamp: emissive head faces at the top, light positions inside them
  if (name === 'street_lamp') {
    assert.ok(used0.has('slot_head') && new Set(lod1.materials).has('slot_head'), `${name}: slot_head in both LODs`);
    const h = materialBox(json, lod0, 'slot_head');
    assert.ok(h.min[1] > b.max[1] * 0.85, `${name}: slot_head near the top`);
    assert.ok(Array.isArray(ex.lights) && ex.lights.length === 2, `${name}: two extras.lights`);
    for (const l of ex.lights) {
      for (let i = 0; i < 3; i++) {
        assert.ok(l[i] >= h.min[i] - 0.3 && l[i] <= h.max[i] + 0.3, `${name}: light ${l} away from the lamp heads`);
      }
    }
  }

  assert.ok((json.extensionsUsed ?? []).includes('EXT_meshopt_compression'), `${name}: meshopt compressed`);
  assert.ok(bytes / 1024 <= MAX_KB, `${name}: ${Math.round(bytes / 1024)} KB > ${MAX_KB} KB`);

  rows.push({ prop: name, LOD0: lod0.triangles, LOD1: lod1.triangles, budget: ex.budget,
    "W x H x D m": `${size[0].toFixed(1)} x ${size[1].toFixed(1)} x ${size[2].toFixed(1)}`, KB: Math.round(bytes / 1024) });
}

console.table(rows);
console.log(`art-props: ${rows.length} prop(s) meet the contract`);

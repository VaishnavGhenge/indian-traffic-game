// Contract check for the Blender-built vehicle models (art/blender/lib/__init__.py
// documents the contract). Reads only the GLB JSON chunk, so no decoder is needed.
// Run with `node tests/art-models.mjs`.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { inspect, materialBox, readGlb, unionBoxes } from '../art/glb-inspect.mjs';
import { IMPORTED, ROOT, budgetFor, materialNames, modelledKinds, vehicleSpecs } from '../art/specs.mjs';

const REQUIRED = ['swift', 'tata_truck'];
const LAMP_SLOTS = ['slot_paint', 'slot_brake', 'slot_head', 'slot_blinkL', 'slot_blinkR'];
const RIDER_SLOTS = ['slot_helmet', 'slot_jacket'];
const MAX_KB = 1536;
/** Imported cars carry their textures and interiors. */
const MAX_IMPORTED_KB = 4096;
/** The body comes from a race livery's texture instead of slot_paint. */
const LIVERIED = new Set(['i20', 'f1']);
/** A slot can keep its own texture or tint: slot_head@atlas. */
const slotOf = (name) => name.split('@')[0];

const specs = vehicleSpecs();
const { slots, fixed } = materialNames();
const known = new Set([...slots, ...fixed]);
const kinds = [...new Set([...REQUIRED, ...modelledKinds()])].sort();
const rows = [];

const near = (a, b, tol) => Math.abs(a - b) <= tol;

for (const kind of kinds) {
  const file = join(ROOT, 'public/models/vehicles', `${kind}.glb`);
  assert.ok(existsSync(file), `${kind}: missing ${file} (run node art/build.mjs ${kind})`);
  const spec = specs[kind];
  assert.ok(spec, `${kind}: not in TD_VEHICLE_SPECS`);
  const { json, size: bytes } = readGlb(file);
  const nodes = inspect(json);
  const by = (name) => nodes.find((n) => n.name === name);

  // root and extras
  const root = by(kind);
  assert.ok(root, `${kind}: root node named "${kind}"`);
  assert.equal(root.extras.kind, kind, `${kind}: root extras.kind`);
  const lod0 = by('LOD0');
  const lod1 = by('LOD1');
  assert.ok(lod0?.triangles > 0, `${kind}: LOD0 mesh`);
  assert.ok(lod1?.triangles > 0, `${kind}: LOD1 mesh`);
  const children = (root.node.children ?? []).map((i) => json.nodes[i].name);
  for (const n of ['LOD0', 'LOD1']) assert.ok(children.includes(n), `${kind}: ${n} is a child of the root`);

  // wheels
  const wheels = nodes.filter((n) => n.name.startsWith('wheel_'));
  const minWheels = spec.isTwoWheeler ? 2 : kind === 'auto' ? 3 : 4;
  assert.ok(wheels.length >= minWheels, `${kind}: at least ${minWheels} wheel nodes, got ${wheels.length}`);
  for (const w of wheels) {
    assert.match(w.name, /^wheel_[A-Z0-9]+$/, `${kind}: wheel name ${w.name}`);
    assert.ok(children.includes(w.name), `${kind}: ${w.name} is a child of the root`);
    assert.equal(typeof w.extras.steer, 'boolean', `${kind}: ${w.name} extras.steer`);
    assert.ok(w.extras.radius > 0.1 && w.extras.radius < 0.7, `${kind}: ${w.name} extras.radius`);
    const r = w.node.rotation ?? [0, 0, 0, 1];
    assert.ok(near(r[0], 0, 1e-6) && near(r[1], 0, 1e-6) && near(r[2], 0, 1e-6), `${kind}: ${w.name} rotation identity`);
    // node origin is the axle: the wheel is centred on it in Y and Z (glTF axes)
    const b = w.localBox;
    const t = w.node.translation ?? [0, 0, 0];
    assert.ok(near((b.min[1] + b.max[1]) / 2, t[1], 0.01), `${kind}: ${w.name} centred on its node in Y`);
    assert.ok(near((b.min[2] + b.max[2]) / 2, t[2], 0.01), `${kind}: ${w.name} centred on its node in Z`);
    const radius = Math.max(b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2;
    assert.ok(near(radius, w.extras.radius, w.extras.radius * 0.03), `${kind}: ${w.name} radius ${radius.toFixed(3)} vs extras ${w.extras.radius}`);
    assert.ok(near(t[1], w.extras.radius, 0.03), `${kind}: ${w.name} axle height matches its radius`);
  }
  const steer = wheels.filter((w) => w.extras.steer);
  assert.ok(steer.length >= 1, `${kind}: at least one steering wheel`);
  for (const w of steer) assert.ok(w.worldBox.min[2] < 0, `${kind}: steering wheel ${w.name} is at the front (-Z)`);

  // materials
  const used = new Set(nodes.flatMap((n) => n.materials ?? []));
  const imported = IMPORTED.has(kind);
  for (const m of used) assert.ok(known.has(slotOf(m)) || (imported && /^(src|atlas)_/.test(m)), `${kind}: unknown material "${m}" (add it to materials.py)`);
  // A Formula 1 car has a rain light and nothing else.
  const needSlots = kind === 'f1' ? ['slot_brake'] : spec.isTwoWheeler ? [...LAMP_SLOTS, ...RIDER_SLOTS]
    : LAMP_SLOTS.filter((s) => s !== 'slot_paint' || !LIVERIED.has(kind));
  const lod0Mats = new Set(lod0.materials.map(slotOf));
  for (const m of needSlots) assert.ok(lod0Mats.has(m), `${kind}: LOD0 uses ${m}`);
  for (const m of json.materials) if (m.name?.startsWith('slot_')) assert.ok(slots.includes(slotOf(m.name)), `${kind}: slot ${m.name}`);

  // orientation: headlamps at the front (-Z), brake lamps at the back (+Z), blinkers on their sides
  const slotBox = (slot) => unionBoxes(lod0.materials.filter((m) => slotOf(m) === slot).map((m) => materialBox(json, lod0, m)));
  const brake = slotBox('slot_brake');
  assert.ok((brake.min[2] + brake.max[2]) / 2 > 0, `${kind}: brake lamps at +Z`);
  if (kind !== 'f1') {
    const head = slotBox('slot_head');
    assert.ok((head.min[2] + head.max[2]) / 2 < 0, `${kind}: headlamps face -Z`);
    assert.ok(slotBox('slot_blinkL').max[0] < 0.05, `${kind}: left blinkers on -X`);
    assert.ok(slotBox('slot_blinkR').min[0] > -0.05, `${kind}: right blinkers on +X`);
  }

  // COLOR_0 (baked AO) on every body and wheel primitive
  for (const n of [lod0, lod1, ...wheels]) {
    for (const p of n.primitives) assert.ok('COLOR_0' in p.attributes, `${kind}: ${n.name} primitive without COLOR_0`);
  }

  // size vs spec, origin on the ground under the footprint centre
  const box = unionBoxes([lod0.worldBox, ...wheels.map((w) => w.worldBox)]);
  const size = [0, 1, 2].map((i) => box.max[i] - box.min[i]);
  const [w, h, l] = size;
  assert.ok(near(l, spec.length, spec.length * 0.05), `${kind}: length ${l.toFixed(3)} vs spec ${spec.length}`);
  // Published widths leave out the mirrors, which the imported cars have.
  assert.ok(w >= spec.width * 0.95 && w <= spec.width * (imported ? 1.18 : 1.05), `${kind}: width ${w.toFixed(3)} vs spec ${spec.width}`);
  if (spec.isTwoWheeler) {
    assert.ok(h >= spec.height * 0.95 && h <= 1.75, `${kind}: height ${h.toFixed(3)} (rider up to 1.75)`);
  } else {
    assert.ok(near(h, spec.height, spec.height * 0.05), `${kind}: height ${h.toFixed(3)} vs spec ${spec.height}`);
  }
  assert.ok(near(box.min[1], 0, 0.02), `${kind}: sits on y=0 (min y ${box.min[1].toFixed(3)})`);
  assert.ok(near((box.min[0] + box.max[0]) / 2, 0, 0.02), `${kind}: centred in X`);
  assert.ok(near((box.min[2] + box.max[2]) / 2, 0, spec.length * 0.02), `${kind}: centred in Z`);

  // triangle budgets
  const budget = budgetFor(spec);
  assert.ok(lod0.triangles <= budget, `${kind}: LOD0 ${lod0.triangles} triangles > budget ${budget}`);
  const ratio = lod1.triangles / lod0.triangles;
  if (imported) {
    const lod2 = by('LOD2');
    assert.ok(lod2?.triangles > 0 && lod2.triangles <= 5000, `${kind}: LOD2 ${lod2?.triangles} triangles`);
    assert.equal(nodes.filter((n) => n.name.startsWith('midwheel_')).length, wheels.length, `${kind}: a light wheel for every wheel`);
  }
  assert.ok(ratio >= 0.15 && ratio <= 0.35, `${kind}: LOD1 is ${(ratio * 100).toFixed(1)}% of LOD0 (want about 20-25%)`);
  // collapse decimation can fling vertices off thin parts
  for (let i = 0; i < 3; i++) {
    assert.ok(lod1.worldBox.min[i] >= lod0.worldBox.min[i] - 0.03 && lod1.worldBox.max[i] <= lod0.worldBox.max[i] + 0.03,
      `${kind}: LOD1 sticks out of LOD0 on axis ${'xyz'[i]}`);
  }
  const wheelTris = wheels.reduce((s, n) => s + n.triangles, 0);
  const tri = root.extras.triangles ?? {};
  assert.equal(tri.LOD0, lod0.triangles, `${kind}: extras.triangles.LOD0`);
  assert.equal(tri.LOD1, lod1.triangles, `${kind}: extras.triangles.LOD1`);
  assert.equal(tri.wheels, wheelTris, `${kind}: extras.triangles.wheels`);

  assert.ok((json.extensionsUsed ?? []).includes('EXT_meshopt_compression'), `${kind}: meshopt compressed`);
  const maxKb = imported ? MAX_IMPORTED_KB : MAX_KB;
  assert.ok(bytes / 1024 <= maxKb, `${kind}: ${Math.round(bytes / 1024)} KB > ${maxKb} KB`);

  rows.push({ kind, LOD0: lod0.triangles, LOD1: lod1.triangles, wheels: wheelTris, budget,
    size: `${l.toFixed(2)} x ${w.toFixed(2)} x ${h.toFixed(2)}`, KB: Math.round(bytes / 1024) });
}

console.table(rows);
console.log(`art-models: ${rows.length} vehicle(s) meet the contract`);

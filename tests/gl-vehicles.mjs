// Geometry checks for the WebGL vehicle models: size vs spec, triangle budget,
// attributes, slots and wheel placement. Run with `node tests/gl-vehicles.mjs`.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'gl-vehicles-'));
const outfile = join(dir, 'models.mjs');
try {
  await build({
    stdin: {
      contents: `export * from './src/topdown/gl/VehicleModels.ts';
        export { TD_VEHICLE_SPECS } from './src/topdown/TopDownTypes.ts';`,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error',
  });
  const { buildVehicleModel, buildWheelGeometry, SLOT, TD_VEHICLE_SPECS } = await import(pathToFileURL(outfile).href);
  const slots = new Set(Object.values(SLOT));
  const tol = .05;
  const rows = [];

  const checkAttributes = (g, label) => {
    assert.equal(g.index, null, `${label}: geometry must be non-indexed`);
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
    const col = g.getAttribute('color'), slot = g.getAttribute('slot');
    for (const [name, a, size] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['slot', slot, 1]]) {
      assert.ok(a, `${label}: missing ${name}`);
      assert.equal(a.itemSize, size, `${label}: ${name} itemSize`);
      assert.equal(a.count, pos.count, `${label}: ${name} count`);
      for (const x of a.array) assert.ok(Number.isFinite(x), `${label}: ${name} has NaN/Infinity`);
    }
    assert.equal(pos.count % 3, 0, `${label}: vertex count not a multiple of 3`);
    const used = new Set();
    for (let i = 0; i < slot.count; i++) {
      const s = slot.getX(i);
      assert.ok(slots.has(s), `${label}: invalid slot ${s}`);
      used.add(s);
      if (s !== SLOT.fixed) {
        assert.ok(col.getX(i) === 1 && col.getY(i) === 1 && col.getZ(i) === 1, `${label}: slot ${s} vertex colour must be white`);
      }
    }
    return used;
  };

  for (const [kind, spec] of Object.entries(TD_VEHICLE_SPECS)) {
    const model = buildVehicleModel(kind);
    assert.equal(buildVehicleModel(kind), model, `${kind}: result should be cached`);
    const g = model.geometry;
    const used = checkAttributes(g, kind);
    const tris = g.getAttribute('position').count / 3;
    const budget = spec.isTwoWheeler ? 900 : spec.isHeavy ? 1400 : 700;
    assert.ok(tris <= budget, `${kind}: ${tris} triangles over budget ${budget}`);

    // Bounding box of body plus wheels.
    g.computeBoundingBox();
    const min = g.boundingBox.min.clone(), max = g.boundingBox.max.clone();
    const wantWheels = spec.isTwoWheeler ? 2 : kind === 'auto' ? 3 : kind === 'cement_mixer' ? 6 : 4;
    assert.equal(model.wheels.length, wantWheels, `${kind}: wheel count`);
    for (const w of model.wheels) {
      assert.ok(Math.abs(w.y - w.radius) <= .001, `${kind}: wheel at y ${w.y} does not touch ground (r ${w.radius})`);
      assert.ok(w.radius > 0 && w.width > 0, `${kind}: wheel size`);
      assert.equal(w.steer, w.z < 0, `${kind}: front wheels (z < 0) steer, rear wheels do not`);
      min.x = Math.min(min.x, w.x - w.width / 2); max.x = Math.max(max.x, w.x + w.width / 2);
      min.y = Math.min(min.y, w.y - w.radius); max.y = Math.max(max.y, w.y + w.radius);
      min.z = Math.min(min.z, w.z - w.radius); max.z = Math.max(max.z, w.z + w.radius);
    }
    if (kind === 'auto') assert.equal(model.wheels.filter(w => w.x === 0 && w.steer).length, 1, 'auto: one centred front wheel');
    assert.ok(Math.abs(min.y) <= .001, `${kind}: lowest point ${min.y.toFixed(3)} should be on the ground`);
    const size = { length: max.z - min.z, width: max.x - min.x, height: max.y };
    for (const [axis, got] of Object.entries(size)) {
      const want = spec[axis];
      if (axis === 'height' && spec.isTwoWheeler) {
        // Two-wheeler specs give the machine's height, but the model carries an upright seated
        // rider (about a 1.7 m adult) whose helmet sits well above it. Allow the rider on top,
        // up to 1.75 m, while still requiring at least the spec height.
        assert.ok(got >= want * (1 - tol) && got <= 1.75, `${kind}: height ${got.toFixed(3)} outside spec ${want} to 1.75 m with rider`);
        continue;
      }
      assert.ok(Math.abs(got - want) <= want * tol, `${kind}: ${axis} ${got.toFixed(3)} vs spec ${want} (±${tol * 100}%)`);
    }
    // Centred footprint: front and rear extents roughly symmetric about the origin.
    assert.ok(Math.abs(max.z + min.z) <= spec.length * tol, `${kind}: footprint not centred on z`);
    assert.ok(Math.abs(max.x + min.x) <= spec.width * tol, `${kind}: footprint not centred on x`);
    // Front is -Z: headlamps sit in front, tail lamps behind.
    const pos = g.getAttribute('position'), slot = g.getAttribute('slot');
    let headZ = 0, headN = 0, brakeZ = 0, brakeN = 0;
    const blinkX = { [SLOT.blinkL]: [], [SLOT.blinkR]: [] };
    for (let i = 0; i < slot.count; i++) {
      const s = slot.getX(i);
      if (s === SLOT.head) { headZ += pos.getZ(i); headN++; }
      if (s === SLOT.brake) { brakeZ += pos.getZ(i); brakeN++; }
      if (s === SLOT.blinkL || s === SLOT.blinkR) blinkX[s].push(pos.getX(i));
    }
    assert.ok(headN && brakeN, `${kind}: needs head and brake lamps`);
    assert.ok(headZ / headN < 0 && brakeZ / brakeN > 0, `${kind}: head lamps must face -Z, brake lamps +Z`);
    if (!spec.isTwoWheeler) {
      for (const s of [SLOT.blinkL, SLOT.blinkR]) assert.ok(used.has(s), `${kind}: missing indicator slot ${s}`);
    }
    if (blinkX[SLOT.blinkL].length) assert.ok(Math.max(...blinkX[SLOT.blinkL]) < 0, `${kind}: left indicators must be on -X`);
    if (blinkX[SLOT.blinkR].length) assert.ok(Math.min(...blinkX[SLOT.blinkR]) > 0, `${kind}: right indicators must be on +X`);
    assert.ok(used.has(SLOT.paint), `${kind}: no paint slot`);
    if (spec.isTwoWheeler) {
      assert.ok(used.has(SLOT.helmet) && used.has(SLOT.jacket), `${kind}: rider needs helmet and jacket`);
    }
    // Normals: unit length on every non-degenerate face.
    const nor = g.getAttribute('normal');
    for (let i = 0; i < nor.count; i++) {
      const l = Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i));
      assert.ok(Math.abs(l - 1) < 1e-3, `${kind}: zero or non-unit normal at vertex ${i}`);
    }
    rows.push({ kind, tris, budget, length: size.length.toFixed(2), width: size.width.toFixed(2), height: size.height.toFixed(2), spec: `${spec.length} x ${spec.width} x ${spec.height}` });
  }

  const wheel = buildWheelGeometry();
  checkAttributes(wheel, 'wheel');
  wheel.computeBoundingBox();
  const wb = wheel.boundingBox;
  assert.ok(Math.abs(wb.max.y - 1) < 1e-3 && Math.abs(wb.min.y + 1) < 1e-3, 'wheel: radius 1 in y');
  assert.ok(Math.abs(wb.max.z - 1) < 1e-3 && Math.abs(wb.min.z + 1) < 1e-3, 'wheel: radius 1 in z');
  assert.ok(wb.max.x >= .5 && wb.max.x <= .6 && Math.abs(wb.min.x + wb.max.x) < 1e-6, 'wheel: width about 1 along x');
  for (const s of wheel.getAttribute('slot').array) assert.equal(s, 0, 'wheel: all slots fixed');

  console.table(rows);
  console.log(`gl-vehicles: ${rows.length} kinds OK, wheel ${wheel.getAttribute('position').count / 3} triangles`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Geometry checks for the WebGL vehicle models: size vs spec, triangle budget,
// attributes, slots and wheel placement of the procedural models, then (in a
// browser, through the real loader) every glTF model in public/models/vehicles:
// bounds vs spec, slot materials, wheels, LODs and the LOD switch.
// Run with `node tests/gl-vehicles.mjs`.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { IMPORTED } from '../art/specs.mjs';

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

// ---------------------------------------------------------------- glTF models

const tol = .05;
const files = readdirSync(join(root, 'public/models/vehicles')).filter(f => f.endsWith('.glb')).map(f => f.slice(0, -4));
const server = await createServer({ root, server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  // Only the modules under test: no game.
  await page.route('**/main2d.ts*', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'export {}' }));
  await page.goto(server.resolvedUrls.local[0]);
  const report = await page.evaluate(async () => {
    const A = await import('/src/topdown/gl/VehicleAssets.ts');
    const V = await import('/src/topdown/gl/Vehicles.ts');
    const { TD_VEHICLE_SPECS } = await import('/src/topdown/TopDownTypes.ts');
    const { SLOT } = await import('/src/topdown/gl/VehicleModels.ts');
    const decode = w => {
      const c = Math.round(w);
      return { clear: Math.floor(c / 65536), rig: Math.floor((c % 65536) / 4096), slot: Math.floor((c % 4096) / 256) };
    };
    const tris = parts => parts.reduce((n, p) => n + p.geometry.index.count / 3, 0);
    const frame = { point: (s, lat, h, out = [0, 0, 0]) => { out[0] = lat; out[1] = h; out[2] = -s; return out; }, heading: () => 0, surface: () => 0 };
    const out = {};
    for (const [kind, url] of Object.entries(A.vehicleModelUrls())) {
      const asset = await A.loadVehicleAsset(url);
      const box = A.assetBounds(asset);
      const slots = {}, rigs = new Set();
      let clearVerts = 0;
      for (const part of asset.parts) {
        const pos = part.geometry.getAttribute('position'), sc = part.geometry.getAttribute('slotColor');
        for (let i = 0; i < sc.count; i++) {
          const d = decode(sc.getW(i));
          const z = pos.getZ(i), x = pos.getX(i);
          const e = slots[d.slot] ??= { n: 0, z: 0, minX: Infinity, maxX: -Infinity };
          e.n++; e.z += z; e.minX = Math.min(e.minX, x); e.maxX = Math.max(e.maxX, x);
          if (d.rig) rigs.add(d.rig);
          if (d.clear) clearVerts++;
        }
      }
      // LOD switch: one vehicle 10 m from the eye, then 500 m away.
      const layer = new V.VehicleLayer();
      layer.useAsset(kind, asset);
      const drawn = s => {
        layer.eye.set(0, 2, 0);
        layer.lodDistance = 60;
        layer.begin(0);
        layer.add(frame, { kind, color: '#c02020', s, lateral: 0, heading: 0, direction: 1, braking: false, blinker: 0, lean: 0,
          wheelPhase: 0, steer: 0, helmet: '#fff', jacket: '#fff', alpha: 1, shade: 1 }, 0);
        layer.end();
        const visible = layer.group.children.filter(m => m.isInstancedMesh && m.visible && m.count > 0);
        return {
          near: visible.some(m => asset.parts.some(p => p.geometry.index === m.geometry.index)),
          far: visible.some(m => asset.far.some(p => p.geometry.index === m.geometry.index)),
          proceduralWheels: visible.some(m => !m.geometry.index && m.geometry.getAttribute('color')),
        };
      };
      const spec = TD_VEHICLE_SPECS[kind];
      out[kind] = {
        size: { length: box.max.z - box.min.z, width: box.max.x - box.min.x, height: asset.height, minY: box.min.y, cx: (box.max.x + box.min.x) / 2, cz: (box.max.z + box.min.z) / 2 },
        spec: { length: spec.length, width: spec.width, height: spec.height, two: spec.isTwoWheeler },
        slots: Object.fromEntries(Object.entries(slots).map(([k, e]) => [k, { n: e.n, z: e.z / e.n, minX: e.minX, maxX: e.maxX }])),
        slotIds: SLOT,
        wheels: asset.wheels,
        rigModes: asset.rig.axis.map(a => a.w),
        rigsUsed: [...rigs].sort((a, b) => a - b),
        clearVerts,
        nearTris: tris(asset.parts), farTris: tris(asset.far),
        nearDraw: drawn(10), farDraw: drawn(500),
      };
    }
    return out;
  });
  const want = { two: 2, auto: 3, cement_mixer: 6 };
  const rows = [];
  assert.deepEqual(Object.keys(report).sort(), files.sort(), 'every .glb in public/models/vehicles should load');
  for (const [kind, r] of Object.entries(report)) {
    const { size, spec, slots, slotIds: S } = r;
    assert.ok(Math.abs(size.length - spec.length) <= spec.length * tol, `${kind} glTF: length ${size.length.toFixed(3)} vs spec ${spec.length}`);
    // Published widths leave out the mirrors, which the imported cars have.
    assert.ok(size.width >= spec.width * (1 - tol) && size.width <= spec.width * (IMPORTED.has(kind) ? 1.18 : 1 + tol), `${kind} glTF: width ${size.width.toFixed(3)} vs spec ${spec.width}`);
    if (spec.two) assert.ok(size.height >= spec.height * (1 - tol) && size.height <= 1.75, `${kind} glTF: height ${size.height.toFixed(3)} outside spec to 1.75 m with rider`);
    else assert.ok(Math.abs(size.height - spec.height) <= spec.height * tol, `${kind} glTF: height ${size.height.toFixed(3)} vs spec ${spec.height}`);
    assert.ok(Math.abs(size.minY) < .03, `${kind} glTF: lowest point ${size.minY.toFixed(3)} should be on the ground`);
    assert.ok(Math.abs(size.cx) <= spec.width * tol && Math.abs(size.cz) <= spec.length * tol, `${kind} glTF: footprint not centred`);
    // Slot materials found and mapped, lamps facing the right way.
    const f1 = kind === 'f1'; // A rain light is its only lamp, and it has no glass.
    assert.ok(slots[S.paint]?.n > 0 || f1 || kind === 'i20', `${kind} glTF: no slot_paint`);
    assert.ok(f1 || slots[S.head]?.n > 0 && slots[S.head].z < 0, `${kind} glTF: slot_head missing or not at the front`);
    assert.ok(slots[S.brake]?.n > 0 && slots[S.brake].z > 0, `${kind} glTF: slot_brake missing or not at the back`);
    if (!spec.two && !f1) {
      assert.ok(slots[S.blinkL]?.n > 0 && slots[S.blinkL].maxX < 0, `${kind} glTF: slot_blinkL missing or not on the left (-X)`);
      assert.ok(slots[S.blinkR]?.n > 0 && slots[S.blinkR].minX > 0, `${kind} glTF: slot_blinkR missing or not on the right (+X)`);
    }
    if (spec.two) assert.ok(slots[S.helmet]?.n > 0 && slots[S.jacket]?.n > 0, `${kind} glTF: rider needs slot_helmet and slot_jacket`);
    assert.ok(r.clearVerts > 0 || spec.two || f1, `${kind} glTF: no glass found`);
    // Wheels from the file: count, steering at the front, resting on the ground, rigged in the near model.
    const n = spec.two ? want.two : want[kind] ?? 4;
    assert.equal(r.wheels.length, n, `${kind} glTF: wheel count`);
    for (const w of r.wheels) {
      assert.ok(Math.abs(w.y - w.radius) < .03, `${kind} glTF: wheel at y ${w.y.toFixed(3)} with radius ${w.radius} not on the ground`);
      if (w.steer) assert.ok(w.z < 0, `${kind} glTF: steering wheel behind the centre`);
    }
    assert.ok(r.wheels.some(w => w.steer), `${kind} glTF: no steering wheel`);
    const rigged = r.rigModes.map((m, i) => [m, i]).filter(([m]) => m > 0);
    assert.equal(rigged.filter(([m]) => m === 1 || m === 2).length, n, `${kind} glTF: rig entries for wheels`);
    for (const [, i] of rigged) assert.ok(r.rigsUsed.includes(i), `${kind} glTF: rig entry ${i} has no vertices`);
    const spinners = rigged.filter(([m]) => m === 3).length;
    if (kind === 'cement_mixer') assert.equal(spinners, 1, 'cement_mixer glTF: drum is not rigged to spin');
    // LODs: far is a fraction of near, and the switch picks the right one.
    assert.ok(r.farTris < r.nearTris * .5, `${kind} glTF: far model ${r.farTris} triangles vs near ${r.nearTris}`);
    assert.deepEqual(r.nearDraw, { near: true, far: false, proceduralWheels: false }, `${kind} glTF: 10 m away should draw the near model only`);
    assert.deepEqual(r.farDraw, { near: false, far: true, proceduralWheels: false }, `${kind} glTF: 500 m away should draw the far model only`);
    rows.push({ kind, near: r.nearTris, far: r.farTris, wheels: r.wheels.length, spinners,
      size: `${size.length.toFixed(2)} x ${size.width.toFixed(2)} x ${size.height.toFixed(2)}`, spec: `${spec.length} x ${spec.width} x ${spec.height}` });
  }
  assert.deepEqual(errors, []);
  console.table(rows);
  console.log(`gl-vehicles: ${Object.keys(report).length} glTF models OK`);
} finally {
  await browser?.close();
  await server.close();
}

// Browser checks, through the real loaders, for the roadside art: every prop in
// public/models/props loads into near and far parts that stand on the ground,
// PropChunk switches between those parts by distance, every texture set in
// public/textures resolves at its textures.json size, and both HDRI skies decode.
// Run with `node tests/gl-props.mjs`.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = readdirSync(join(root, 'public/models/props')).filter(f => f.endsWith('.glb')).map(f => f.slice(0, -4));
const textures = JSON.parse(readFileSync(join(root, 'public/textures/textures.json'), 'utf8'));
const server = await createServer({ root, server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('requestfailed', r => errors.push(`${r.url()}: ${r.failure()?.errorText}`));
  // Only the modules under test: no game.
  await page.route('**/main2d.ts*', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'export {}' }));
  await page.goto(server.resolvedUrls.local[0]);
  const report = await page.evaluate(async () => {
    const { Surfaces, SURFACES } = await import('/src/topdown/gl/Surfaces.ts');
    const { loadPropAsset, propModelUrls } = await import('/src/topdown/gl/PropAssets.ts');
    const { PropChunk } = await import('/src/topdown/gl/World.ts');
    const { loadSkies } = await import('/src/topdown/gl/Sky.ts');

    const surfaces = new Surfaces(1);
    await surfaces.load();
    const sets = Object.fromEntries(SURFACES.map(n => {
      const s = surfaces.sets[n];
      return [n, {
        state: s.state, size: s.size, perMetre: s.perMetre.value, ready: s.ready.value,
        widths: [s.albedo, s.normal, s.orm].map(t => t.image?.width ?? 0),
        mean: s.mean.value.toArray(),
      }];
    }));

    const props = {};
    for (const [name, url] of Object.entries(propModelUrls())) {
      const asset = await loadPropAsset(name, url, surfaces, 1);
      const parts = asset.lods.flat().map(p => ({
        indexed: !!p.geometry.index,
        attrs: Object.keys(p.geometry.attributes).sort(),
        finite: Object.values(p.geometry.attributes).every(a => a.array.every(Number.isFinite)),
        material: !!p.material,
        sign: !!p.sign,
      }));
      // Bare 'three' imports do not resolve in page.evaluate: take the classes from loaded objects.
      const Vector3 = asset.box.min.constructor;
      const probe = new PropChunk([{ s: 0, m: { elements: new Array(16).fill(0) } }], asset, p => p.material);
      const Matrix4 = probe.near[0].matrix.constructor;
      // One instance at the origin, drawn up to 400 m; LOD switch at 60 m. The eye walks out and back.
      const chunk = new PropChunk([{ s: 0, m: new Matrix4() }], asset, p => p.material, 400);
      const shown = list => list.filter(m => m.visible && m.count > 0);
      const at = d => {
        chunk.update(new Vector3(d, 1.5, 0), 60);
        const far = shown(chunk.far);
        return { near: shown(chunk.near).length, far: far.length, casting: far.filter(m => m.castShadow).length };
      };
      const box = asset.box;
      props[name] = {
        parts, nearParts: asset.lods[0].length, farParts: asset.lods[1].length,
        sameLods: asset.lods[0] === asset.lods[1],
        triangles: asset.triangles,
        min: box.min.toArray(), max: box.max.toArray(),
        extras: asset.extras,
        lod: [at(10), at(100), at(300), at(500), at(10)],
      };
    }

    const skies = await loadSkies();
    const sky = Object.fromEntries(Object.entries(skies).map(([k, s]) => [k, {
      env: [s.env.image.width, s.env.image.height], norm: s.norm, sun: s.sunAzimuth,
      rgb: s.rgb.image?.width ?? 0, m: s.m.image?.width ?? 0,
    }]));
    return { sets, props, sky };
  });

  // Texture sets: every one loaded, at the real size from textures.json.
  const setRows = [];
  assert.deepEqual(Object.keys(report.sets).sort(), Object.keys(textures).sort(), 'Surfaces should cover every set in textures.json');
  for (const [name, s] of Object.entries(report.sets)) {
    assert.equal(s.state, 'done', `${name}: texture set did not load`);
    assert.equal(s.ready, 1, `${name}: set not marked ready`);
    assert.ok(s.widths.every(w => w > 0), `${name}: a map has no image`);
    assert.equal(s.size, textures[name].sizeMetres[0], `${name}: tile size`);
    assert.ok(Math.abs(s.perMetre - 1 / s.size) < 1e-6, `${name}: repeats per metre`);
    assert.ok(s.mean.every(c => c > .005 && c < 1), `${name}: mean colour ${s.mean}`);
    setRows.push({ set: name, metres: s.size, pixels: s.widths.join('/'), mean: s.mean.map(c => c.toFixed(3)).join(' ') });
  }

  // Props: every file loads, near and far parts, on the ground, LOD switch.
  const rows = [];
  assert.deepEqual(Object.keys(report.props).sort(), files.sort(), 'every .glb in public/models/props should load');
  for (const [name, r] of Object.entries(report.props)) {
    assert.ok(r.nearParts > 0 && r.farParts > 0, `${name}: needs near and far parts`);
    assert.ok(!r.sameLods, `${name}: no LOD1 in the file`);
    assert.ok(r.triangles[1] < r.triangles[0], `${name}: far ${r.triangles[1]} triangles vs near ${r.triangles[0]}`);
    for (const p of r.parts) {
      assert.ok(p.indexed && p.material && p.finite, `${name}: part not indexed, without material, or with NaN`);
      for (const a of ['color', 'flags', 'normal', 'position', 'rm', 'uv']) assert.ok(p.attrs.includes(a), `${name}: part lacks ${a}`);
    }
    // Trunks and posts may be sunk a little so they never float on uneven ground.
    assert.ok(r.min[1] > -.35 && r.min[1] < .03, `${name}: lowest point ${r.min[1].toFixed(3)} should be on or just below the ground`);
    const [close, mid, far, gone, back] = r.lod;
    assert.deepEqual(close, { near: r.nearParts, far: 0, casting: 0 }, `${name}: 10 m away should draw every near part and no far part`);
    assert.deepEqual(mid, { near: 0, far: r.farParts, casting: r.farParts }, `${name}: 100 m away should draw the far parts, casting shadows`);
    assert.deepEqual(far, { near: 0, far: r.farParts, casting: 0 }, `${name}: 300 m away should draw the far parts without shadows`);
    assert.deepEqual(gone, { near: 0, far: 0, casting: 0 }, `${name}: past its draw distance nothing should be drawn`);
    assert.deepEqual(back, close, `${name}: coming back should switch to the near parts again`);
    rows.push({ prop: name, near: r.triangles[0], far: r.triangles[1], parts: `${r.nearParts}/${r.farParts}`,
      minY: r.min[1].toFixed(2), size: [0, 1, 2].map(i => (r.max[i] - r.min[i]).toFixed(2)).join(' x ') });
  }
  // The placements depend on these.
  const lamp = report.props.street_lamp;
  const lampH = lamp.max[1] - lamp.min[1];
  // art/blender/props/street_lamp.py: a 9 m pole with the arms rising about .5 m more.
  assert.ok(lampH > 9.2 && lampH < 9.9, `street_lamp: height ${lampH.toFixed(2)} m`);
  assert.ok(lamp.extras.lights?.every(l => l[1] > 9), 'street_lamp: lights should sit above 9 m');
  assert.ok(lamp.extras.lights?.length === 2, 'street_lamp: extras.lights should name both heads');
  const gantry = report.props.gantry_sign;
  const span = Math.max(gantry.max[0] - gantry.min[0], gantry.max[2] - gantry.min[2]);
  // Columns 15.2 m apart (art/blender/props/gantry_sign.py); their footings add about a metre overall.
  assert.ok(span > 15.2 && span < 16.6, `gantry_sign: overall span ${span.toFixed(2)} m`);
  for (const n of ['gantry_sign', 'km_stone', 'billboard']) {
    assert.ok(report.props[n].parts.some(p => p.sign), `${n}: no slot_sign part for its label`);
  }
  for (const n of ['guard_rail', 'jersey_barrier']) assert.ok(report.props[n].extras.tile > 0, `${n}: extras.tile missing`);

  // Skies.
  for (const [k, s] of Object.entries(report.sky)) {
    assert.deepEqual(s.env, [1024, 512], `${k} sky: decoded size`);
    assert.ok(Number.isFinite(s.norm) && s.norm > 0, `${k} sky: normalisation ${s.norm}`);
    assert.ok(Number.isFinite(s.sun), `${k} sky: sun azimuth`);
    assert.ok(s.rgb > 0 && s.m > 0, `${k} sky: encoded maps missing`);
  }

  assert.deepEqual(errors, []);
  console.table(setRows);
  console.table(rows);
  console.log(`gl-props: ${rows.length} props, ${setRows.length} texture sets, ${Object.keys(report.sky).length} skies OK`);
} finally {
  await browser?.close();
  await server.close();
}

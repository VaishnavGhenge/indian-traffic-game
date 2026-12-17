// Renders fixed scenes with the 3D renderer and compares them with golden
// screenshots in tests/golden/gl. Traffic, time and weather are pinned so the
// frames are deterministic. SwiftShader has no WebGPU adapter, so this runs
// WebGPURenderer's WebGL 2 backend.
//
//   node tests/gl-scenes.mjs                 compare against goldens
//   UPDATE_GOLDEN=1 node tests/gl-scenes.mjs write new goldens
//   CAPTURE_DIR=/some/dir node tests/gl-scenes.mjs   also save every frame there
//   CAPTURE_ONLY=1 skips the comparison (previewing changes)
//   ONLY=regex limits the run to matching scene names
import assert from 'node:assert/strict';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const GOLDEN = new URL('./golden/gl/', import.meta.url).pathname;
const update = !!process.env.UPDATE_GOLDEN;
const capture = process.env.CAPTURE_DIR;
const only = process.env.ONLY;
const captureOnly = !!process.env.CAPTURE_ONLY;

/** [name, course, s, lateral, camera, sky, width, height] */
export const scenes = [
  ['city-start', 'city', 60, -7.15, 'chase', 'clear', 1280, 720],
  ['city-bridge', 'city', 610, -7.15, 'chase', 'clear', 1280, 720],
  ['city-bridge-fpv', 'city', 600, -7.15, 'fpv', 'clear', 1280, 720],
  ['city-flyover-deck', 'city', 1660, -7.15, 'chase', 'clear', 1280, 720],
  ['city-flyover-fpv', 'city', 1530, -7.15, 'fpv', 'clear', 1280, 720],
  ['city-under-flyover', 'city', 1700, -19.2, 'chase', 'clear', 1280, 720],
  ['city-metro', 'city', 1380, -10.85, 'chase', 'clear', 1280, 720],
  ['city-tunnel-approach-fpv', 'city', 2405, -7.15, 'fpv', 'clear', 1280, 720],
  ['city-tunnel-inside-fpv', 'city', 2540, -7.15, 'fpv', 'clear', 1280, 720],
  ['city-tunnel-inside', 'city', 2540, -7.15, 'chase', 'clear', 1280, 720],
  ['city-tunnel-service', 'city', 2520, -19.2, 'chase', 'clear', 1280, 720],
  ['city-night-fpv', 'city', 900, -7.15, 'fpv', 'night', 1280, 720],
  ['city-portrait', 'city', 300, -7.15, 'chase', 'clear', 390, 844],
  ['hills-bridge', 'hills', 590, -7.15, 'chase', 'clear', 1280, 720],
  ['hills-tunnel-approach', 'hills', 780, -7.15, 'chase', 'clear', 1280, 720],
  ['hills-hairpin-1', 'hills', 1760, -7.15, 'chase', 'clear', 1280, 720],
  ['hills-hairpin-1-fpv', 'hills', 1720, -7.15, 'fpv', 'clear', 1280, 720],
  ['hills-hairpin-2', 'hills', 2040, -7.15, 'chase', 'rain', 1280, 720],
  ['hills-hairpin-3-storm', 'hills', 2300, -7.15, 'chase', 'storm', 1280, 720],
  ['hills-summit-fpv', 'hills', 2470, -7.15, 'fpv', 'clear', 1280, 720],
  ['coast-start', 'coast', 200, -7.15, 'chase', 'clear', 1280, 720],
  ['coast-flyover', 'coast', 900, -7.15, 'chase', 'clear', 1280, 720],
  ['coast-tunnel-rain', 'coast', 2510, -7.15, 'chase', 'rain', 1280, 720],
  ['coast-flyover-night-fpv', 'coast', 3300, -7.15, 'fpv', 'night', 1280, 720],
  ['coast-mobile-landscape', 'coast', 1500, -7.15, 'chase', 'clear', 667, 320],
].filter(s => !only || new RegExp(only).test(s[0]));

const patch = `
  window.glStats = () => overhead.stats?.();
  window.glScene = (course, s, lateral, camera, sky) => {
    sim.course = course;
    sim.sky = sky;
    sim.reset('moderate', true);
    // Pin traffic: a fixed mix around the camera, no randomness.
    const kinds = ['swift','tata_truck','creta','pulsar','pmpml_bus','auto','activa','fortuner','cement_mixer','nano','shivneri_bus','splendor','i20'];
    const lanes = [-10.85, -7.15, -3.45, 3.45, 7.15, -19.2];
    const pool = sim.agents.slice(0, 14);
    pool.forEach((a, i) => {
      const lat = lanes[i % lanes.length];
      Object.assign(a, { kind: kinds[i % kinds.length], s: s + 14 + i * 11, lateral: lat, heading: 0, steeringAngle: 0,
        direction: lat > 0 ? -1 : 1, braking: i % 3 === 0, blinker: i % 4 === 1 ? -1 : 0, wreck: undefined, incident: 0,
        color: ['#a82028','#224578','#dce3ea','#c2410c','#16a34a'][i % 5], lean: 0, wheelPhase: i });
      a.halfL = 1; a.halfW = .5;
    });
    sim.agents = pool;
    sim.skids = []; sim.sparks = [];
    Object.assign(sim.player, { s, lateral, speed: 20, vLong: 20, heading: 0, spin: 0, cameraShake: 0, boostTimer: 0, draftCharge: 0, lean: 0, bodyRoll: 0, bodyPitch: 0 });
    overhead.setCamera(camera);
    overhead.steadyCamera = true;
    overhead.resize();
    overhead.opening = 0;
    overhead.showMirror = false;
    for (let i = 0; i < 3; i++) overhead.render(sim, .016, 2000, [], false);
    return overhead.kind ?? 'canvas';
  };
  startRun();
  requestAnimationFrame(() => window.requestAnimationFrame = () => 0);
`;

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  if (update) mkdirSync(GOLDEN, { recursive: true });
  if (capture) mkdirSync(capture, { recursive: true });
  const errors = [];
  const failures = [];
  const backends = new Set();
  for (const [name, course, s, lateral, camera, sky, width, height] of scenes) {
    // A fresh browser per scene: the software GPU process does not hand memory
    // back between pages and crashes a few scenes into a long session.
    browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(name + ': ' + m.text()); });
    await page.route('**/main2d.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + patch });
    });
    await page.goto(server.resolvedUrls.local[0]);
    // The GPU renderer starts asynchronously. Poll on a timer: the patch stops requestAnimationFrame.
    await page.waitForFunction(() => typeof window.glScene === 'function' && window.glStats()?.backend !== 'starting', null, { polling: 100 });
    const kind = await page.evaluate(args => window.glScene(...args), [course, s, lateral, camera, sky]);
    assert.equal(kind, 'webgl', 'the WebGL renderer should be active');
    // Panoramas, vehicle models, ground textures, HDRI skies and props load asynchronously: render again once they are in.
    await page.waitForTimeout(400);
    await page.waitForFunction(() => window.glStats().models?.state === 'done' && window.glStats().assets?.state === 'done', null,
      { polling: 100, timeout: 120000 });
    const art = await page.evaluate(() => window.glStats().assets);
    assert.equal(art.sky, 'done', `${name}: HDRI skies did not load`);
    assert.deepEqual([art.propsFailed, art.texturesFailed], [[], []], `${name}: environment art failed to load`);
    await page.evaluate(args => window.glScene(...args), [course, s, lateral, camera, sky]);
    const png = await page.locator('#game-canvas').screenshot({ type: 'png' });
    const stats = await page.evaluate(() => window.glStats());
    backends.add(stats.backend);
    if (process.env.STATS) console.log(name, JSON.stringify(stats));
    if (capture) writeFileSync(join(capture, name + '.png'), png);
    // Goldens are stored at half size to keep the repository small.
    const half = Buffer.from(await page.evaluate(async src => {
      const i = new Image(); i.src = src; await i.decode();
      const c = document.createElement('canvas'); c.width = Math.round(i.width / 2); c.height = Math.round(i.height / 2);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height);
      return c.toDataURL('image/png').split(',')[1];
    }, 'data:image/png;base64,' + png.toString('base64')), 'base64');
    const golden = join(GOLDEN, name + '.png');
    if (update) writeFileSync(golden, half);
    else if (captureOnly) { /* preview only */ }
    else if (!existsSync(golden)) failures.push(name + ': no golden (run with UPDATE_GOLDEN=1)');
    else {
      const diff = await page.evaluate(async ([a, b]) => {
        const load = src => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });
        const [x, y] = await Promise.all([load(a), load(b)]);
        if (x.width !== y.width || x.height !== y.height) return { size: true };
        const c = document.createElement('canvas'); c.width = x.width; c.height = x.height;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(x, 0, 0); const da = g.getImageData(0, 0, c.width, c.height).data;
        g.clearRect(0, 0, c.width, c.height); g.drawImage(y, 0, 0); const db = g.getImageData(0, 0, c.width, c.height).data;
        let bad = 0;
        for (let i = 0; i < da.length; i += 4) {
          const d = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
          if (d > 60) bad++;
        }
        return { ratio: bad / (da.length / 4) };
      }, ['data:image/png;base64,' + half.toString('base64'), 'data:image/png;base64,' + readFileSync(golden).toString('base64')]);
      if (diff.size) failures.push(name + ': size changed');
      else if (diff.ratio > .02) failures.push(`${name}: ${(diff.ratio * 100).toFixed(2)}% of pixels changed`);
    }
    await browser.close();
    browser = undefined;
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failures, []);
  console.log(`${scenes.length} scenes (${[...backends].join(', ')}) ${update ? 'written' : captureOnly ? 'captured' : 'match their goldens'}`);
} finally {
  await browser?.close();
  await server.close();
}

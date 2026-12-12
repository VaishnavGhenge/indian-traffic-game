// Run with node tests/fleet3d.mjs. Uses the installed Chrome and local GLBs.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 568, height: 320 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/main3d.ts*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) + '\nwindow.driveTest = {renderer, sim, signals, stop: () => paused = true};',
    });
  });
  await page.goto(new URL('3d.html', server.resolvedUrls.local[0]).href);
  await page.click('#start-btn', { timeout: 60000 });
  await page.tap('[data-signal="-1"]');
  assert.equal(await page.getAttribute('[data-signal="-1"]', 'aria-pressed'), 'true');
  await page.keyboard.press('e');
  await page.keyboard.press('l');
  const report = await page.evaluate(async () => {
    const { renderer, signals, sim, stop } = window.driveTest;
    stop();
    if (renderer.headlights !== false) throw Error('Headlights did not switch off');
    if (!document.querySelector('[data-signal="1"][aria-pressed=true]'))
      throw Error('Signal did not switch sides');
    sim.player.lateral += 3.5;
    signals.step(0.1, 0);
    if (document.querySelector('#signals [aria-pressed=true]')) throw Error('Indicator failed to cancel');
    const { mounts } = await import('/src/vehicles/VehicleLights.ts');
    const counts = {};
    for (const key of Object.keys(mounts)) {
      if (!renderer.vehicles.hasTemplate(key)) throw Error('Missing ' + key);
      const car = renderer.vehicles.createFromTemplate(key, 'swift_hatch', 0x3377aa, true);
      counts[key] = car.wheels.length;
      renderer.placeOnRoad(car, 20, -7, 0, 1);
      renderer.placeOnRoad(car, 20.2, -7, 0, 1, 0, 0, 0.2);
      if (car.frontWheels.some((hub) => hub.rotation.y !== -0.2)) throw Error(key + ' steering');
      for (const wheel of car.wheels) {
        let vertices = 0;
        wheel.traverse((mesh) => {
          vertices += mesh.geometry?.attributes.position.count ?? 0;
        });
        if (!vertices || wheel.rotation.x >= 0) throw Error(key + ' empty or stationary wheel');
      }
      renderer.placeOnRoad(car, 20, -7, 0, 1);
      if (car.wheels.some((w) => Math.abs(w.rotation.x) > 0.001)) throw Error(key + ' reverse');
      const rig = car.bodyGroup.getObjectByName('vehicle-lights');
      car.setLights(true, false, true, true, 1);
      const on = (name) => rig.children.some((x) => x.name === name && x.visible);
      if (!on('front') || !on('tail') || !on('right') || on('left') || (mounts[key][2] && !on('reverse')))
        throw Error(key + ' lamps');
      car.setLights(false, false, false, false, 0);
      if (rig.children.some((x) => x.visible)) throw Error(key + ' lamp reset');
    }
    const { localVehicles } = await import('/src/vehicles/LocalVehicles.ts');
    for (const name of localVehicles) {
      if (performance.getEntriesByType('resource').some((r) => r.name.endsWith('/' + name + '.glb')))
        throw Error('Unexpected download ' + name);
    }
    for (const [level, weather, s] of [
      ['low', 'day', 81],
      ['medium', 'sunset', 211],
      ['high', 'rain', 1480],
      ['ultra', 'day', 3109],
      ['low', 'day', 211],
    ]) {
      renderer.setQuality(level);
      renderer.setWeather(weather);
      sim.player.s = s;
      renderer.camInitialized = false;
      renderer.render(sim, 0.016, 1000);
      const gl = renderer.renderer.getContext();
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw Error('WebGL failure at ' + s);
      const panels = [...renderer.reflections.panels];
      const local = level === 'high' || level === 'ultra';
      if (!panels.length || panels.some((mat) => !!mat.envMap !== local))
        throw Error('Incorrect car reflections on ' + level);
      if (s === 211) {
        const crowd = renderer.world.district.crowd;
        if (!crowd?.used) throw Error('Missing nearby pedestrians');
        for (const { root } of crowd.pool.slice(0, crowd.used)) {
          const head = root.getObjectByName('Head');
          if (!head?.matrixWorld.elements.every(Number.isFinite)) throw Error('Invalid pedestrian rig');
        }
      }
      const blocks = renderer.world.district.blocks;
      for (const { group, walkers } of blocks) {
        if (group.visible && walkers.visible && !walkers.instanceMatrix.array.every(Number.isFinite))
          throw Error('Invalid pedestrian pose');
      }
    }
    return counts;
  });
  assert.deepEqual(report, {
    'suzuki-swift': 4,
    'tata-nano': 4,
    'toyota-fortuner': 4,
    'hyundai-creta': 4,
    'hyundai-i20': 4,
    'bajaj-pulsar': 2,
    'indian-scooter': 2,
    'auto-rickshaw': 3,
    'tata-truck': 4,
    'tata-truck-wb': 8,
    'tata-signa': 10,
    'cement-mixer': 6,
    'city-bus': 4,
    cybertruck: 4,
  });
  assert.deepEqual(errors, []);
  console.log('14 vehicle templates passed wheel, reverse and lighting checks');
} finally {
  await browser?.close();
  await server.close();
}

import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(vite.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });

  // 1. Pre-race selection + reload persistence
  await page.click('#open-settings');
  await page.click('#camera-buttons [data-camera=fpv]');
  assert.equal(await page.getAttribute('#camera-buttons [data-camera=fpv]', 'aria-pressed'), 'true');
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await page.getAttribute('#camera-buttons [data-camera=fpv]', 'aria-pressed'), 'true');

  // 2. Car FPV in rain + race rivals
  await page.selectOption('#course', 'city');
  await page.selectOption('#sky', 'rain');
  await page.selectOption('#event-mode', 'race');
  await page.click('#choose-vehicle');
  await page.click('[data-car=i20]');
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not(.hidden)');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(900);
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(220);
  if (process.env.CAPTURE_FPV) await page.screenshot({ path: '/tmp/rush-play/fpv-car.png' });
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');

  // 3. Live mid-race switch via C key and HUD button
  assert.equal(await page.getAttribute('#cam-toggle', 'aria-pressed'), 'true');
  await page.keyboard.press('KeyC');
  assert.equal(await page.getAttribute('#cam-toggle', 'aria-pressed'), 'false');
  assert.equal(await page.innerText('#cam-toggle'), '1ST');
  await page.click('#cam-toggle');
  assert.equal(await page.getAttribute('#cam-toggle', 'aria-pressed'), 'true');
  assert.equal(await page.innerText('#cam-toggle'), '3RD');

  // 4. Bike FPV on Coast
  await page.click('#pause-race');
  assert.ok(await page.isChecked('#pause-fpv'));
  await page.click('#race-menu');
  await page.waitForSelector('#start-screen:not(.hidden)');
  await page.selectOption('#course', 'coast');
  await page.selectOption('#sky', 'clear');
  await page.click('#choose-vehicle');
  await page.click('[data-car=pulsar]');
  await page.click('#start-btn');
  await page.waitForSelector('#hud:not(.hidden)');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(900);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(220);
  if (process.env.CAPTURE_FPV) await page.screenshot({ path: '/tmp/rush-play/fpv-bike.png' });
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');

  // 5. Mobile touch layout check for #cam-toggle
  const mobile = await browser.newPage({
    viewport: { width: 568, height: 320 },
    isMobile: true,
    hasTouch: true,
  });
  mobile.on('pageerror', e => errors.push(e.message));
  await mobile.goto(vite.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await mobile.click('#open-settings');
  await mobile.tap('#camera-buttons [data-camera=fpv]');
  await mobile.click('#drive-settings form button');
  await mobile.tap('#start-btn');
  await mobile.waitForSelector('#hud:not(.hidden)');
  await mobile.waitForTimeout(300);
  const mobLayout = await mobile.evaluate(() => {
    const cam = document.getElementById('cam-toggle').getBoundingClientRect();
    const pause = document.getElementById('pause-race').getBoundingClientRect();
    const touch = document.getElementById('touch-controls').getBoundingClientRect();
    return {
      camH: cam.height,
      clearOfPause: cam.top >= pause.bottom - 1,
      clearOfTouch: cam.bottom <= touch.top + 2,
      inBounds: cam.right <= innerWidth && cam.left >= 0,
    };
  });
  assert.ok(mobLayout.camH >= 44 && mobLayout.clearOfPause && mobLayout.clearOfTouch && mobLayout.inBounds,
    JSON.stringify(mobLayout));
  await mobile.tap('#cam-toggle');
  assert.equal(await mobile.getAttribute('#cam-toggle', 'aria-pressed'), 'false');

  assert.deepEqual(errors, []);
  console.log('First-person view pre-race, mid-race, pause, bike, car and mobile checks passed');
} finally {
  await browser?.close();
  await vite.close();
}

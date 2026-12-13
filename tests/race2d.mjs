import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome' });
  const p = await browser.newPage({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await p.tap('#start-btn');
  await p.tap('#touch-auto');
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  async function points(...actions) {
    return p.evaluate(
      (list) =>
        list.map((key, i) => {
          const el = document.querySelector('[data-drive=' + key + ']');
          const r = el.getBoundingClientRect();
          const x = r.x + r.width / 2,
            y = r.y + r.height / 2;
          if (!el.contains(document.elementFromPoint(x, y)) || r.width < 44 || r.height < 44)
            throw Error('Unreachable ' + key);
          return { x, y, id: i + 1 };
        }),
      actions,
    );
  }
  for (const [width, height] of [
    [568, 320],
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(150);
    await touch('touchStart', await points('left', 'throttle'));
    await p.waitForSelector('[data-drive=left].active');
    assert.equal(await p.locator('[data-drive=throttle].active').count(), 1);
    await touch('touchCancel');
    await p.waitForSelector('[data-drive].active', { state: 'detached' });
    await p.tap('#pause-race');
    await p.waitForSelector('#race-pause[open]');
    const clock = await p.innerText('#hud-clock');
    await p.waitForTimeout(220);
    assert.equal(await p.innerText('#hud-clock'), clock);
    await p.tap('#race-resume');
    await p.waitForFunction((c) => document.getElementById('hud-clock').innerText !== c, clock);
    console.log(width, height, 'steering, throttle, cancel, pause and resume passed');
  }
  await p.keyboard.press('Escape');
  await p.click('#race-retry');
  await touch('touchStart', await points('brake'));
  await p.waitForFunction(() => document.getElementById('hud-gear').textContent === 'R', null, {
    timeout: 8000,
  });
  await touch('touchEnd');
  await p.keyboard.press('p');
  await p.click('#race-menu');
  assert.ok(await p.isVisible('#start-screen'));
  assert.deepEqual(errors, []);
  console.log('Reverse, restart and return to menu passed');
} finally {
  await browser?.close();
  await server.close();
}

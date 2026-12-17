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
  await p.route('**/main2d.ts*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()) + `
        window.readControls = getActiveInput;
        window.testEffects = (speed=42) => {
          sim.agents = [];
          sim.player.speed = sim.player.vLong = speed;
          sim.player.slipRatio = .85;
          sim.player.boostTimer = speed ? 1 : 0;
          overhead.resize();
          // Advance beyond the smoke emitter interval even when the previous
          // viewport was sampled in the same browser frame.
          const now = Math.max(overhead.lastSmoke, performance.now()) + 50;
          overhead.render(sim, 1 / 60, now, [], true);
          return [overhead.zoom, overhead.smoke.length, overhead.lookAhead];
        };
        window.soloRewards = () => {
          const original = sim.step;
          const before = timeLeft;
          sim.step = () => ({nearMiss:true, impact:'none', tireScrub:0});
          advanceRace(0, performance.now(), getActiveInput());
          const near = toastBanner.textContent;
          sim.player.s = TD_SPEED_CAM_S;
          sim.step = () => ({impact:'none', tireScrub:0});
          advanceRace(0, performance.now(), getActiveInput());
          sim.step = original;
          return [near, toastBanner.textContent, timeLeft-before];
        };
      `,
    });
  });
  await p.goto(server.resolvedUrls.local[0] + '?renderer=canvas', { waitUntil: 'domcontentloaded' });
  await p.tap('#start-btn');
  await p.tap('[data-drive=horn]');
  assert.ok(await p.evaluate(()=>window.readControls().horn));
  await p.waitForFunction(()=>!window.readControls().horn);
  await p.keyboard.press('h');
  assert.ok(await p.evaluate(()=>window.readControls().horn));
  await p.waitForFunction(()=>!window.readControls().horn);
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
    const switched = await points('right', 'brake');
    await touch('touchMove', switched);
    await p.waitForSelector('[data-drive=right].active');
    assert.equal(await p.locator('[data-drive=brake].active').count(), 1);
    assert.equal(await p.locator('[data-drive=throttle].active, [data-drive=left].active').count(), 0);
    const state = await p.evaluate(() => window.readControls());
    assert.ok(state.brake && state.right && !state.throttle && !state.left);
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
  await p.tap('#touch-auto');
  await p.waitForFunction(() => window.__GAME2D_PERF__().speedKmh >= 20);
  const before = await p.evaluate(() => window.__GAME2D_PERF__().speedKmh);
  await touch('touchStart', await points('brake'));
  await touch('touchMove', [{ x: 420, y: 140, id: 1 }]);
  await p.waitForFunction((speed) => window.__GAME2D_PERF__().speedKmh < speed - 5, before, { timeout: 2000 });
  assert.ok(await p.evaluate(() => window.readControls().brake && !window.readControls().throttle));
  await touch('touchEnd');
  await p.waitForFunction(() => !window.readControls().brake && window.readControls().throttle);
  await p.tap('#touch-auto');
  await p.keyboard.down('a');
  await p.keyboard.down('d');
  assert.ok(await p.evaluate(() => window.readControls().right && !window.readControls().left));
  await p.keyboard.up('d');
  assert.ok(await p.evaluate(() => window.readControls().left && !window.readControls().right));
  await p.keyboard.up('a');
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
  await p.tap('#start-btn');
  assert.deepEqual(await p.evaluate(() => window.soloRewards()),
    ['NEAR MISS ×2 · +1.5s', 'CLEAN SPEED PASS · +2.0s  +500', 3.5]);
  console.log('Solo time bonuses passed');
  for (const [width, height] of [[568, 320], [320, 568]]) {
    await p.setViewportSize({ width, height });
    await p.emulateMedia({ reducedMotion: 'reduce' });
    const still = await p.evaluate(() => window.testEffects());
    assert.equal(still[1], 0);
    assert.equal(still[2], 0);
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    const moving = await p.evaluate(() => window.testEffects());
    assert.ok(moving[0] < still[0] && moving[1] > 0 && moving[2] > 0);
    console.log(width, height, 'boost zoom, tyre smoke and reduced motion passed');
  }
  await p.setViewportSize({width:568,height:320});
  await p.tap('#pause-race');
  await p.tap('#race-pause .steady-toggle');
  assert.ok(await p.isChecked('.board-footer [data-steady-camera]'));
  assert.ok(await p.locator('#race-pause').evaluate(d=>d.scrollHeight<=d.clientHeight));
  const steady = await p.evaluate(()=>[window.testEffects(0), window.testEffects(42)]);
  assert.deepEqual(steady[0],steady[1]);
  assert.deepEqual(steady[0].slice(1),[0,0]);
  await p.reload({waitUntil:'domcontentloaded'});
  assert.ok(await p.isChecked('.board-footer [data-steady-camera]'));
  await p.click('#open-settings');
  await p.tap('.board-footer .steady-toggle');
  assert.ok(!await p.isChecked('#race-pause [data-steady-camera]'));
  console.log('Steady camera framing, compact pause layout and saved preference passed');
  const desktop = await browser.newPage({hasTouch:false});
  desktop.on('pageerror',e=>errors.push(e.message));
  await desktop.route('**/main2d.ts*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:await response.text()+`
      window.queueDriver = behind => {
        const p=sim.player;
        Object.assign(p,{speed:12,vLong:12,s:160,lateral:gridPosition(1).lateral});
        const a=sim.spawnAgent('swift',behind?146:178,1,p.lateral,1);
        Object.assign(a,{id:5,speed:behind?24:12,baseSpeed:behind?24:12,cooldown:4});
        sim.agents=[a];
        window.yielding = () => a.pendingLane===0;
        window.heardHorn = () => sound.highway.nextHorn>0;
      };
    `});
  });
  await desktop.goto(server.resolvedUrls.local[0] + '?renderer=canvas');
  await desktop.click('#start-btn');
  await desktop.evaluate(()=>{
    window.queueDriver(false);
    // Press and release within a single frame.
    for(const event of ['keydown','keyup']) window.dispatchEvent(new KeyboardEvent(event,{code:'KeyH'}));
  });
  await desktop.waitForFunction(()=>window.yielding(),null,{timeout:1200});
  await desktop.evaluate(()=>window.queueDriver(true));
  await desktop.waitForFunction(()=>window.heardHorn(),null,{timeout:1200});
  console.log('Desktop short horn and AI warning reached the game audio');
  assert.deepEqual(errors, []);
  console.log('Reverse, restart and return to menu passed');
} finally {
  await browser?.close();
  await server.close();
}

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { setTimeout as wait } from 'node:timers/promises';

const live = process.env.GAME_URL;
const origin = live || 'http://127.0.0.1:5287';
const race = 'http://127.0.0.1:5288';
let web, backend, browser;
try {
  if (!live) {
    backend = spawn(process.execPath, ['server/cloud/race.cjs'], {
      env: { ...process.env, GAME_ORIGIN: origin, PORT: '5288' },
      stdio: 'inherit',
    });
    process.env.VITE_RACE_ORIGIN = race;
    web = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 5287, strictPort: true, hmr: false, watch: null } });
    await web.listen();
    for (let i = 0; i < 50; i++) {
      if (backend.exitCode !== null) throw Error('Race server exited before startup');
      if (await fetch(race + '/health').then(r => r.ok).catch(() => false)) break;
      await wait(100);
    }
    const forbidden = await fetch(race + '/__lan', { method: 'POST', headers: { Origin: 'https://invalid.example' } });
    assert.equal(forbidden.status, 403);
  }
  browser = await chromium.launch({ channel: 'chrome' });
  const pages = await Promise.all([browser.newPage(), browser.newPage()]);
  const [host, guest] = pages;
  const local2d = !live;
  if (local2d) await host.addInitScript(() => {
    // Throttle only the host's animation loop. The race server runs at normal speed.
    window.requestAnimationFrame = callback => setTimeout(() => callback(performance.now()), 100);
    window.cancelAnimationFrame = clearTimeout;
  });
  const ticks = new Set();
  const arrivals = new Map(pages.map(page => [page, []]));
  const impacts = new Map();
  const errors = [];
  for (const page of pages) {
    if (local2d) await page.route('**/main2d.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + `
        window.raceTest = {
          lineUp: (distance, speed) => Object.assign(sim.player, {
            lateral: gridPosition(1).lateral, s: distance, speed, vLong: speed, vLat: 0, heading: 0,
          }),
          damage: () => 100 - integrity,
          changeStats: () => { integrity = 24; score = 850; nearMisses = 3; },
          stats: () => [integrity + '%', Math.round(score).toLocaleString(), String(nearMisses)],
          started: () => state === 'playing' && elapsed > 0.2,
          done: () => raceOver(session.room),
          camera: () => [overhead.camS, sim.player.s, peers[0]?.pose?.s],
          crash: () => endRun('crashed'),
          rewards: () => {
            const original = sim.step;
            const start = [score, timeLeft];
            sim.step = () => ({nearMiss:true, impact:'none', tireScrub:0});
            advanceRace(0, performance.now(), getActiveInput());
            const near = toastBanner.textContent;
            const s = sim.player.s;
            sim.player.s = TD_SPEED_CAM_S;
            sim.step = () => ({impact:'none', tireScrub:0});
            advanceRace(0, performance.now(), getActiveInput());
            sim.player.s = s;
            sim.step = original;
            return [near, toastBanner.textContent, score-start[0], timeLeft-start[1]];
          },
          // Drive a controlled trajectory while the actual server validates finish time and place.
          driveToFinish: () => {
            sim.step = (dt, input, active) => {
              if (active) sim.player.s = Math.min(sim.roadLength, sim.player.s + 72 * dt);
              return {impact:'none', tireScrub:0};
            };
          },
        };
      ` });
    });
    page.on('pageerror', e => errors.push(e.message));
    page.on('websocket', socket => {
      if (!socket.url().endsWith('/__lan_ws')) return;
      if (!live) assert.equal(socket.url(), race.replace('http:', 'ws:') + '/__lan_ws');
      socket.on('framereceived', ({ payload }) => {
        const msg = JSON.parse(String(payload));
        if (msg.t === 'tick' && (!local2d || msg.r === 2) && Number.isFinite(msg.p[0]?.[11])) arrivals.get(page).push(performance.now());
        if (msg.t === 'contact' && msg.rival && Math.abs(msg.kick.dvs) > 1) impacts.set(page, msg.kick);
        if (msg.t === 'tick' && (!local2d || msg.r === 2) && msg.a.length && msg.p.some(peer => peer[3] > 1)) ticks.add(page);
      });
    });
  }
  await host.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await host.click('#tab-lan');
  await host.click('#lan-host');
  await host.waitForSelector('#lan-address');
  const invite = await host.innerText('#lan-address');
  assert.equal(new URL(invite).origin, origin);
  await guest.goto(invite, { waitUntil: 'domcontentloaded' });
  if (local2d) assert(await guest.isHidden('#handling-buttons'));
  await guest.click('#lan-join button');
  if (local2d) {
    await guest.waitForSelector('#lan-ready');
    assert.ok(await guest.isDisabled('#player-contact'));
    assert.ok(await guest.isDisabled('#course'));
    assert.ok(await guest.isDisabled('#sky'));
    await host.selectOption('#course', 'hills');
    await guest.waitForFunction(() => document.querySelector('#course').value === 'hills');
    await host.selectOption('#sky', 'storm');
    await guest.waitForFunction(() => document.querySelector('#sky').value === 'storm');
    assert.equal(await guest.innerText('.board-km strong'), '2.6');
    console.log('Host route and night rain synced to guest');
    for (const page of pages) await page.click('#open-settings');
    for (const id of ['handling', 'difficulty']) {
      assert(await guest.isHidden('#' + id + '-buttons'));
      assert(await guest.locator('#' + id + '-buttons button').evaluateAll(nodes => nodes.every(n => n.disabled)));
      assert.match(await guest.innerText('#' + id + '-summary'), /Set by host/);
    }
    await guest.dispatchEvent('[data-handling=hard]', 'click');
    await guest.dispatchEvent('[data-difficulty=heavy]', 'click');
    assert.equal(await guest.innerText('#handling-summary'), 'Easy · Set by host');
    assert.equal(await guest.innerText('#difficulty-summary'), 'Moderate · Set by host');
    await host.click('[data-handling=hard]');
    await host.click('[data-difficulty=heavy]');
    await guest.waitForFunction(() => document.querySelector('#handling-summary').textContent.startsWith('Hard') &&
      document.querySelector('#difficulty-summary').textContent.startsWith('Rush hour'));
    const choices = await guest.evaluate(() => JSON.parse(localStorage.getItem('rush-last-choices-v1') || '{}'));
    assert.equal(choices.handling, undefined);
    assert.equal(choices.difficulty, undefined);
    await host.click('[data-handling=easy]');
    await host.click('[data-difficulty=moderate]');
    await guest.waitForFunction(() => document.querySelector('#handling-summary').textContent.startsWith('Easy') &&
      document.querySelector('#difficulty-summary').textContent.startsWith('Moderate'));
    console.log('Host-only driving difficulty and traffic synced to read-only guest values');
    await host.uncheck('#player-contact');
    await guest.waitForSelector('#player-contact:not(:checked)');
    assert.equal(await guest.innerText('#contact-state'), 'Ghosts');
    for (const page of pages) await page.click('#drive-settings form button');
    await guest.click('#lan-ready');
    await host.click('#lan-start');
    await Promise.all(pages.map(page => page.waitForFunction(() => window.raceTest.started())));
    await guest.evaluate(() => window.raceTest.lineUp(27, 0));
    // Wait for the lead car to reach its test position on the following screen.
    // Teleporting both at once can cause a collision with the old grid pose.
    await host.waitForFunction(() => window.raceTest.camera()[2] > 26);
    await host.evaluate(() => window.raceTest.lineUp(16, 16));
    await host.waitForFunction(() => window.__GAME2D_PERF__().s > 33);
    assert.equal(impacts.size, 0);
    for (const page of pages) {
      assert.equal(await page.evaluate(() => window.raceTest.damage()), 0);
      await page.evaluate(() => window.raceTest.crash());
    }
    for (const page of pages) {
      await page.waitForFunction(() => window.raceTest.done());
      if (!await page.isVisible('#lobby-btn')) await page.click('#spectate-results');
      await page.click('#lobby-btn');
    }
    for (const page of pages) await page.click('#open-settings');
    await host.check('#player-contact');
    await guest.waitForSelector('#player-contact:checked');
    for (const page of pages) await page.click('#drive-settings form button');
    console.log('Ghost round, host control and lobby reset passed');
  } else {
    await guest.click('#lan-ready');
  }
  await host.click('#lan-start');
  if (local2d) await Promise.all(pages.map(page => page.waitForFunction(() => window.raceTest.started())));
  // The live server acknowledges Start asynchronously. Lobby key presses are ignored.
  if (live) await Promise.all(pages.map(page =>
    page.waitForFunction(() => document.querySelector('#race-ping')?.offsetWidth &&
      document.querySelector('#hud-clock').textContent !== '00:00.0')));
  await Promise.all(pages.map(page => page.keyboard.down('w')));
  for (let i = 0; i < 150 && ticks.size < 2; i++) await wait(100);
  assert.deepEqual(errors, []);
  assert.equal(ticks.size, 2, 'Both drivers should receive moving rivals and shared traffic');
  console.log('Invite, ready, start, peer movement and traffic passed', origin);
  if (live) await wait(2500);
  for (const page of pages) {
    const times = arrivals.get(page);
    assert(times.length >= 2, 'Expected repeated peer poses with server sample age');
    const gaps = times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
    console.log('Peer update gaps in ms', {samples:gaps.length, median:Math.round(gaps[Math.floor(gaps.length/2)]),
      p95:Math.round(gaps[Math.floor(gaps.length*.95)]), max:Math.round(gaps.at(-1))});
    await page.waitForFunction(() => /^\d+ ms$/.test(document.querySelector('#race-ping')?.textContent), null, {timeout:5000});
    assert(await page.isVisible('#race-ping'));
    console.log('Race server ping', await page.innerText('#race-ping'));
  }
  if (local2d) {
    assert.equal(await guest.locator('[data-solo-only]:visible').count(), 0);
    assert.ok(await guest.isVisible('.camera-hint'));
    assert.deepEqual(await guest.evaluate(() => window.raceTest.rewards()),
      ['NEAR MISS ×2 · +300 pts', 'CLEAN SPEED PASS · +500 pts', 800, 0]);
    await Promise.all(pages.map(page => page.keyboard.up('w')));
    await guest.evaluate(() => window.raceTest.lineUp(27, 0));
    // Wait for the lead car to reach its test position on the following screen.
    // Teleporting both at once can cause a collision with the old grid pose.
    await host.waitForFunction(() => window.raceTest.camera()[2] > 26);
    await host.evaluate(() => window.raceTest.lineUp(16, 16));
    await Promise.all(pages.map(page => page.waitForFunction(() => window.raceTest.damage() > 0, null, { timeout: 5000 })));
    assert.equal(impacts.size, 2);
    const kicks = pages.map(p=>impacts.get(p).dvs);
    assert.ok(kicks[0] < -5 && kicks[1] > 5, 'longitudinal impulses: ' + kicks);
    assert.ok(Math.abs(impacts.get(host).dvs + impacts.get(guest).dvs) < .01);
    console.log('Server sent opposite impulses and both drivers took damage');
    await guest.evaluate(() => window.raceTest.crash());
    const started = Date.now();
    await host.evaluate(() => window.raceTest.driveToFinish());
    await guest.waitForFunction(() => {
      const [camera, own, peer] = window.raceTest.camera();
      return camera === peer && peer > own + 40;
    });
    const stats = guest.locator('#spectate-stats');
    await stats.waitFor();
    assert.equal(await guest.innerText('#watch-name'), 'Driver 1');
    const expected = await host.evaluate(() => window.raceTest.stats());
    assert.deepEqual(await stats.locator('#watch-health, #watch-points, #watch-misses').allInnerTexts(), expected);
    await guest.click('[data-racer="2"]');
    assert.equal(await stats.isVisible(), false);
    await guest.waitForFunction(() => {
      const [camera, own] = window.raceTest.camera();
      return camera === own;
    });
    await guest.keyboard.press('ArrowRight');
    await guest.waitForFunction(() => {
      const [camera, , peer] = window.raceTest.camera();
      return camera === peer;
    });
    await stats.waitFor();
    assert.equal(await guest.innerText('#watch-health'), expected[0]);
    await host.evaluate(() => window.raceTest.changeStats());
    await guest.waitForSelector('#watch-health.critical');
    assert.deepEqual(await stats.locator('#watch-health, #watch-points, #watch-misses').allInnerTexts(), ['24%', '850', '3']);
    await guest.click('#spectate-results');
    assert.equal(await stats.isVisible(), false);
    await guest.click('#spectate-results');
    await stats.waitFor();
    console.log('Multiplayer controls, points, spectator camera and driver stats passed');
    await host.waitForSelector('.lan-result-row.winner', { timeout: 65000 });
    const duration = (Date.now() - started) / 1000;
    assert.ok(duration > 33 && duration < 41, `10 FPS finish took ${duration}s`);
    console.log('10 FPS finish passed in', duration, 'seconds');
    await guest.click('#spectate-results');
    await guest.waitForSelector('.lan-result-row.winner');
    const winner = await guest.innerText('#lan-winner');
    assert.match(winner, /Winner: Driver 1/);
    await host.click('#menu-btn');
    await guest.waitForSelector('[data-racer="1"]', { state: 'detached' });
    assert.equal(await guest.innerText('#lan-winner'), winner);
    assert.equal(await guest.locator('.lan-result-row.winner').count(), 1);
    assert.deepEqual(errors, []);
    console.log('Winner and finish time retained after host leaves');
  }
  await Promise.all(pages.map(page => page.goto('about:blank')));
} finally {
  await browser?.close();
  await web?.close();
  backend?.kill();
}

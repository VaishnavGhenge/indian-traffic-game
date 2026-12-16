import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import WebSocket from 'ws';

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await vite.listen();
  const baseUrl = vite.resolvedUrls.local[0];
  const wsOrigin = baseUrl.replace(/^http/, 'ws').replace(/\/$/, '');

  // 1. Unit checks: photo-finish timing, Series scoring, overtaking rewards, commentary
  const { crossingTime, orderFinishers, Series } = await vite.ssrLoadModule('/server/RaceTiming.ts');
  const { RaceDirector, preciseTime, finishMargin } = await vite.ssrLoadModule('/src/topdown/RaceDirector.ts');

  assert.equal(crossingTime(1990, 2010, 2000, 1000, 1100), 1050);
  assert.equal(crossingTime(1990, 2010, 2000, 1000, 1400), 1400);
  const racers = [
    { number: 1, name: 'Host', ride: 'swift', host: true, ready: true, status: 'finished', timeMs: 42180, place: 1, entrant: 1 },
    { number: 2, name: 'Guest', ride: 'swift', host: false, ready: true, status: 'finished', timeMs: 42095, place: 2, entrant: 2 },
  ];
  orderFinishers(racers);
  assert.equal(racers[1].place, 1);
  assert.equal(racers[0].place, 2);
  assert.equal(preciseTime(42095), '0:42.095');
  assert.match(finishMargin(racers), /Photo finish 0\.085s/);

  const series = new Series();
  series.start();
  series.score(racers);
  assert.equal(series.heat, 1);
  assert.equal(series.completed, false);
  assert.equal(series.standings[0].name, 'Guest');
  assert.equal(series.standings[0].points, 25);
  assert.equal(series.standings[1].points, 18);
  series.start();
  series.score([
    { ...racers[0], place: 1, timeMs: 41000 },
    { ...racers[1], place: 2, timeMs: 41500 },
  ]);
  series.start();
  series.score([
    { ...racers[0], place: 1, timeMs: 40500 },
    { ...racers[1], place: 2, timeMs: 41200 },
  ]);
  assert.equal(series.completed, true);
  assert.equal(series.standings[0].name, 'Host');
  assert.equal(series.standings[0].points, 68);
  assert.equal(series.standings[0].wins, 2);
  series.start();
  assert.equal(series.heat, 1);
  assert.equal(series.standings.length, 0);

  const dir = new RaceDirector();
  const player = { s: 100, lateral: -7.15, vLong: 30, reverse: false, halfW: 0.85, halfL: 2.0, boostTimer: 0 };
  const traffic = [{ id: 7, s: 106, lateral: -10.0, speed: 15, direction: 1, halfW: 0.85, halfL: 2.0 }];
  assert.equal(dir.reward(player, traffic, 3.0, false, false), false);
  player.s = 112;
  assert.equal(dir.reward(player, traffic, 3.5, false, false), true);
  assert.ok(player.boostTimer >= 0.8);
  assert.equal(dir.reward(player, traffic, 3.6, false, false), false);
  player.s = 700;
  const secAlert = dir.alert(player, 15.2, 2000, [{ number: 2, name: 'Rival', status: 'racing', pose: { s: 650, speed: 28 } }], {
    number: 1,
    racers: [{ number: 1, sectors: [15200] }, { number: 2, sectors: [16100] }],
  });
  assert.match(secAlert, /SECTOR 1.*FASTEST SO FAR/);
  console.log('Photo finish timing, Series scoring, overtaking boost and commentary unit checks passed');

  // 2. Server-side custom room rules, guest rejection & 3-heat championship progression over real WS
  const postLan = (body) => fetch(baseUrl + '__lan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(r => r.json());

  const hostSess = await postLan({ action: 'create', overhead: true, name: 'Aarav', ride: 'swift', difficulty: 'moderate' });
  const guestSess = await postLan({ action: 'join', overhead: true, code: hostSess.room.code, name: 'Meera', ride: 'swift' });

  const openWs = (token) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsOrigin}/__lan_ws`);
    const rooms = [];
    ws.on('open', () => ws.send(JSON.stringify({ t: 'auth', token })));
    ws.on('message', raw => {
      const msg = JSON.parse(String(raw));
      if (msg.t === 'room') {
        rooms.push(msg.room);
        if (rooms.length === 1) resolve({ ws, rooms });
      }
    });
    ws.on('error', reject);
  });

  const waitRoom = (rooms, pred, label = '') => new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      const latest = rooms[rooms.length - 1];
      if (latest && pred(latest)) return resolve(latest);
      if (Date.now() - start > 6000) return reject(new Error(`Timed out waiting for ${label}: ${JSON.stringify(latest)}`));
      setTimeout(check, 25);
    };
    check();
  });

  const hWs = await openWs(hostSess.token);
  const gWs = await openWs(guestSess.token);

  // Host enables sprint, disables catch-up, enables 3-race championship
  hWs.ws.send(JSON.stringify({ t: 'cfg', sprint: true, catchUp: false, championship: true }));
  await waitRoom(gWs.rooms, r => r.sprint === true && r.catchUp === false && r.championship === true, 'host rules');

  // Guest attempts to override host rules directly via WS — must be rejected
  gWs.ws.send(JSON.stringify({ t: 'cfg', sprint: false, catchUp: true, championship: false, ready: true }));
  const afterGuestCfg = await waitRoom(hWs.rooms, r => r.racers.find(x => x.number === 2)?.ready === true, 'guest ready');
  assert.equal(afterGuestCfg.sprint, true);
  assert.equal(afterGuestCfg.catchUp, false);
  assert.equal(afterGuestCfg.championship, true);

  // Run 3 quick championship heats
  for (let heat = 1; heat <= 3; heat++) {
    if (heat > 1) {
      gWs.ws.send(JSON.stringify({ t: 'cfg', ready: true }));
      await waitRoom(hWs.rooms, r => r.racers.find(x => x.number === 2)?.ready === true, `heat ${heat} ready`);
    }
    hWs.ws.send(JSON.stringify({ t: 'start' }));
    const started = await waitRoom(hWs.rooms, r => r.round === heat && r.startsIn !== null, `heat ${heat} start`);
    assert.equal(started.series.heat, heat);
    await new Promise(r => setTimeout(r, started.startsIn * 1000 + 200));
    hWs.ws.send(JSON.stringify({ t: 'pose', r: heat, p: [100, -7.15, 25, 0, 0, 0, 0, 0], st: 'crashed' }));
    gWs.ws.send(JSON.stringify({ t: 'pose', r: heat, p: [100, -7.15, 25, 0, 0, 0, 0, 0], st: 'crashed' }));
    const ended = await waitRoom(hWs.rooms, r => r.round === heat && r.startsIn === null, `heat ${heat} end`);
    assert.equal(ended.series.heat, heat);
    assert.equal(ended.series.completed, heat === 3);
    assert.equal(ended.series.standings.length, 2);
  }
  hWs.ws.close();
  gWs.ws.close();
  console.log('Server-side custom rules, guest rejection, and 3-heat championship lifecycle passed');

  // 3. Browser UI check: guest read-only rules, 2 km sprint label, rear-view mirror in 3P & FPV
  browser = await chromium.launch({ channel: 'chrome' });
  const errors = [];
  const openPlayer = async (name) => {
    const ctx = await browser.newContext(name === 'Meera'
      ? { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }
      : { viewport: { width: 1280, height: 740 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    await page.route('**/main2d.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, body: await response.text() + `
        window.compTest = {
          started: () => state === 'playing' && elapsed > 0.2,
          lineUp: (s, lat) => Object.assign(sim.player, { s, lateral: lat, speed: 24, vLong: 24, vLat: 0, heading: 0 }),
          roadLength: () => sim.roadLength,
          mirrorOn: () => overhead.showMirror,
        };
      ` });
    });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.click('#tab-lan');
    await page.fill('#lan-name', name);
    return { ctx, page };
  };

  const host = await openPlayer('Aarav');
  const guest = await openPlayer('Meera');

  await host.page.click('#lan-host');
  await host.page.waitForSelector('#lan-room:not(.hidden)');
  const code = (await host.page.innerText('#lan-room-code')).trim();

  await host.page.click('#open-settings');
  await host.page.check('#room-sprint');
  await host.page.uncheck('#room-recovery');
  await host.page.check('#room-series');
  await host.page.click('#drive-settings form button');

  await guest.page.fill('#lan-code', code);
  await guest.page.click('#lan-join button[type=submit]');
  await guest.page.waitForSelector('#lan-room:not(.hidden)');

  assert.equal(await guest.page.isChecked('#room-sprint'), true);
  assert.equal(await guest.page.isChecked('#room-recovery'), false);
  assert.equal(await guest.page.isChecked('#room-series'), true);
  assert.equal(await guest.page.isDisabled('#room-sprint'), true);
  assert.equal(await guest.page.isDisabled('#room-recovery'), true);
  assert.equal(await guest.page.isDisabled('#room-series'), true);
  assert.match(await guest.page.innerText('#series-board'), /Set by host · 2 km sprint/);
  assert.match(await host.page.innerText('.board-km strong'), /^2\.0$/);

  await guest.page.click('#lan-ready');
  await host.page.waitForFunction(() => !document.getElementById('lan-start').disabled);
  await host.page.click('#lan-start');
  await Promise.all([
    host.page.waitForFunction(() => window.compTest.started()),
    guest.page.waitForFunction(() => window.compTest.started()),
  ]);
  assert.equal(await host.page.evaluate(() => window.compTest.roadLength()), 2000);
  assert.equal(await host.page.evaluate(() => window.compTest.mirrorOn()), true);

  for (const page of [host.page, guest.page]) {
    await page.waitForFunction(() => document.querySelector('#race-ping').dataset.quality === 'good');
    const ping = await page.locator('#race-ping').boundingBox();
    const clock = await page.locator('#hud-clock').boundingBox();
    const score = await page.locator('.score-chip').boundingBox();
    assert(ping.x >= clock.x + clock.width && ping.x + ping.width <= score.x);
    assert(ping.y < clock.y + clock.height && ping.y + ping.height > clock.y);
    if (process.env.CAPTURE_UI) await page.screenshot({path:'/tmp/ping-' + page.viewportSize().width + '.png'});
  }
  await guest.page.setViewportSize({width:568,height:320});
  await guest.page.waitForTimeout(250);
  if (process.env.CAPTURE_UI) await guest.page.screenshot({path:'/tmp/ping-568.png'});
  await guest.page.click('#display-gear');
  assert.match(await guest.page.innerText('#display-status'), /online race continues/i);
  assert(await guest.page.isVisible('#preview-frame #game-canvas'));
  await guest.page.uncheck('[data-display=ping]');
  assert(await guest.page.isHidden('#race-ping'));
  await guest.page.check('[data-display=ping]');
  assert(await guest.page.isVisible('#race-ping'));
  const clock = await guest.page.innerText('#hud-clock');
  await guest.page.waitForFunction(t => document.querySelector('#hud-clock').innerText !== t, clock);
  await guest.page.click('#display-settings form button');
  assert(await guest.page.isVisible('#display-gear'));
  assert(await guest.page.isVisible('#game-canvas'));

  if (process.env.CAPTURE_COMP) {
    await host.page.evaluate(() => window.compTest.lineUp(140, -7.15));
    await guest.page.evaluate(() => window.compTest.lineUp(124, -7.15));
    await host.page.waitForTimeout(300);
    await host.page.screenshot({ path: '/tmp/rush-pass/mirror-3p.png' });
    await host.page.keyboard.press('KeyC');
    await host.page.waitForTimeout(250);
    await host.page.screenshot({ path: '/tmp/rush-pass/mirror-fpv.png' });
  }

  assert.deepEqual(errors, []);
  console.log('Browser custom rules, guest lock, 2 km sprint and rear-view mirror checks passed');
  await host.ctx.close();
  await guest.ctx.close();
} finally {
  await browser?.close();
  await vite.close();
}

// Rival and traffic smoothness with delayed, jittery delivery in both directions.
// NET='{"base":60,"jitter":40,"stall":220}' overrides the simulated network (ms).
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const net = JSON.parse(process.env.NET || '{"base":40,"jitter":20,"stall":0}');
const vite = await createServer({ server: {host:'127.0.0.1', port:0, hmr:false, watch:null}, define:{'import.meta.env.VITE_RACE_ORIGIN':'""'} });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch(process.env.PW_EXE ? {executablePath: process.env.PW_EXE} : {channel:'chrome'});
  const [driver, observer] = await Promise.all([browser.newPage(),browser.newPage()]);
  const errors = [];
  for (const page of [driver,observer]) {
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(net => {
      let seed = 12345;
      const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      let nextStall = performance.now() + 4000;
      const delay = () => {
        let d = net.base + (rnd()*2-1)*net.jitter;
        if (net.stall && performance.now() > nextStall) { nextStall = performance.now() + 3000; d += net.stall; }
        return Math.max(0, d);
      };
      if (!net.base && !net.stall) return;
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(...a) { super(...a); this._in = 0; this._out = 0; }
        addEventListener(type, fn, opts) {
          if (type !== 'message') return super.addEventListener(type, fn, opts);
          super.addEventListener('message', ev => {
            const due = Math.max(this._in, performance.now() + delay()); this._in = due;
            setTimeout(() => fn(ev), due - performance.now());
          });
        }
        send(data) {
          const due = Math.max(this._out, performance.now() + delay()); this._out = due;
          setTimeout(() => { if (this.readyState === 1) super.send(data); }, due - performance.now());
        }
      };
    }, net);
    await page.route('**/main2d.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({response, body: await response.text() + `
        window.abTest = {
          started: () => state === 'playing' && elapsed > .2,
          drive() {
            let t = 0; const base = sim.player.lateral; let prevLat = base;
            sim.step = (dt, input, active) => {
              const p = sim.player;
              if (active && dt > 0) {
                t += dt;
                const v = 28 + 8*Math.sin(.9*t);
                const lat = base + 1.5*Math.sin(.7*t);
                p.s += v*dt; p.vLong = v; p.vLat = (lat-prevLat)/dt; p.lateral = lat; prevLat = lat;
                p.speed = v; p.heading = Math.atan2(p.vLat, v);
              }
              return {impact:'none', tireScrub:0};
            };
          },
          record: (ms, self) => new Promise(resolve => {
            const frames = []; const t0 = performance.now();
            function read(now) {
              const epoch = performance.timeOrigin + now;
              if (self) frames.push([epoch, sim.player.s, sim.player.lateral]);
              else {
                const pose = peers[0]?.pose;
                const agents = [];
                for (const a of sim.agents) if (Math.abs(a.s - sim.player.s) < 120 && a.speed > 2) agents.push([a.id, a.s, a.lateral]);
                if (pose) frames.push([epoch, pose.s, pose.lateral, agents]);
              }
              if (now - t0 >= ms) resolve(frames); else requestAnimationFrame(read);
            }
            requestAnimationFrame(read);
          }),
        };
      `});
    });
    await page.goto(vite.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
    await page.click('#tab-lan');
  }
  await driver.click('#lan-host');
  await driver.waitForSelector('#lan-room:not(.hidden)');
  await observer.fill('#lan-code',(await driver.innerText('#lan-room-code')).trim());
  await observer.click('#lan-join button');
  await observer.click('#lan-ready');
  await driver.click('#lan-start');
  await Promise.all([driver,observer].map(p=>p.waitForFunction(()=>window.abTest.started())));
  await driver.evaluate(()=>window.abTest.drive());
  await new Promise(r=>setTimeout(r,2500));
  const [truth, seen] = await Promise.all([driver.evaluate(()=>window.abTest.record(12000,true)), observer.evaluate(()=>window.abTest.record(12000,false))]);
  // Truth lookup by epoch.
  const at = (epoch, k) => {
    let i = truth.findIndex(f => f[0] >= epoch);
    if (i <= 0) return undefined;
    const a = truth[i-1], b = truth[i], u = (epoch-a[0])/(b[0]-a[0]);
    return a[k] + (b[k]-a[k])*u;
  };
  const q = (arr, p) => { const s=[...arr].sort((a,b)=>a-b); return s[Math.min(s.length-1, Math.floor(s.length*p))]; };
  const errS = [], errL = [], velDev = [], latStep = []; let back = 0;
  for (let i = 1; i < seen.length; i++) {
    const [e, s, l] = seen[i], [pe, ps, pl] = seen[i-1];
    const ts = at(e,1), tl = at(e,2), tps = at(pe,1), tpl = at(pe,2);
    if (ts === undefined || tps === undefined) continue;
    errS.push(ts - s); errL.push(Math.abs(tl - l));
    const dt = (e-pe)/1000; if (dt <= 0) continue;
    const v = (s-ps)/dt, tv = (ts-tps)/dt;
    velDev.push(Math.abs(v-tv));
    latStep.push(Math.abs((l-pl) - (tl-tpl)));
    if (s < ps - .001) back++;
  }
  // Traffic: frame-to-frame velocity change per agent.
  const traf = []; let tback = 0; const prev = new Map();
  for (let i = 1; i < seen.length; i++) {
    const dt = (seen[i][0]-seen[i-1][0])/1000; if (dt <= 0 || dt > .05) { prev.clear(); continue; }
    const before = new Map(seen[i-1][3].map(a => [a[0], a]));
    for (const a of seen[i][3]) {
      const b = before.get(a[0]); if (!b) continue;
      const v = (a[1]-b[1])/dt; const pv = prev.get(a[0]);
      if (pv !== undefined) { traf.push(Math.abs(v-pv)); if (Math.sign(v) !== Math.sign(pv) && Math.abs(v)>1 && Math.abs(pv)>1) tback++; }
      prev.set(a[0], v);
    }
  }
  const r = x => Math.round(x*100)/100;
  const absS = errS.map(Math.abs);
  console.log(JSON.stringify({ net, frames: seen.length,
    rivalBehind_m: { mean: r(errS.reduce((a,b)=>a+b,0)/errS.length), p50abs: r(q(absS,.5)), p95abs: r(q(absS,.95)), max: r(q(absS,1)) },
    rivalLatErr_m: { p50: r(q(errL,.5)), p95: r(q(errL,.95)) },
    rivalSpeedJitter_mps: { p50: r(q(velDev,.5)), p95: r(q(velDev,.95)), max: r(q(velDev,1)) }, rivalBackwardFrames: back,
    trafficSpeedJitter_mps: { n: traf.length, p50: r(q(traf,.5)), p95: r(q(traf,.95)), p99: r(q(traf,.99)) }, trafficReversals: tback }));
  assert.deepEqual(errors, []);
  if (!process.env.NET) {
    // Dating samples by arrival gave a median near 4.5 m/s here and left the rival 1.6 to 3 m behind.
    assert(q(velDev,.5) < 1.5, 'rival speed should not wobble with arrival jitter');
    assert(q(absS,.5) < 1.2, 'rival should be drawn near its true position');
    assert.equal(back, 0, 'a forward-driving rival must not step backwards');
    assert.equal(tback, 0, 'traffic must not reverse');
  }
} finally {
  await browser?.close();
  await vite.close();
}

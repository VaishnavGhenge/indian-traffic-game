// Exercise a stalled sender while the receiver and authoritative race keep ticking.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const vite = await createServer({ server: {host:'127.0.0.1', port:0, hmr:false, watch:null}, define:{'import.meta.env.VITE_RACE_ORIGIN':'""'} });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({channel:'chrome'});
  const [driver, observer] = await Promise.all([browser.newPage(),browser.newPage()]);
  const errors = [];
  for (const page of [driver,observer]) {
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/main2d.ts*', async route => {
      const response = await route.fetch();
      await route.fulfill({response, body: await response.text() + `
        window.lagTest = {
          started: () => state === 'playing' && elapsed > .2,
          stall() {
            const send = lanSocket.send.bind(lanSocket);
            lanSocket.send = msg => msg.t === 'pose' || send(msg);
            const lateral = sim.player.lateral;
            send({t:'pose',r:raceRound,st:'racing',p:[30,lateral,24,0,0,0,0,0],motion:[24,0]});
          },
          sample: () => new Promise((resolve,reject) => {
            const timeout = setTimeout(()=>reject(Error('No moving rival received')),4000);
            const frames = [];
            function read(now) {
              const s = peers[0].pose.s;
              if (peerTargets.get(peers[0].number)?.vs === 24 || frames.length) frames.push({now,s,solid:sim.networkPeers.length});
              if (frames.length && now - frames[0].now >= 900) { clearTimeout(timeout); resolve(frames); }
              else requestAnimationFrame(read);
            }
            requestAnimationFrame(read);
          }),
          impact(traffic) {
            const now = performance.now();
            shoves.clear();
            const peer = peers[0];
            const lateral = -7.15;
            const pose = [peer.number,103.4,lateral,0,0,0,0,0,0,0,0];
            const meta = [[9999,'swift','#fff','#fff','#fff',1,0,.82,1.82]];
            const dyn = [[9999,103.4,lateral,0,0,0,2]];
            sim.reset('light', false);
            sim.onPreContact = undefined;
            sim.serverContacts = sim.solidRivals = true;
            lanAgents.clear();
            peerTargets.clear();
            peer.pose = undefined;
            Object.assign(sim.player,{s:100,lateral,vLong:26,speed:26});
            const tick = () => applyLanTick(raceRound,traffic?[]:[pose],traffic?meta:[],traffic?dyn:[]);
            tick();
            stepLanInterpolation(0,now);
            const target = traffic ? sim.agents[0] : peer.pose;
            const hit = sim.step(1/60,{left:false,right:false,brake:false,throttle:false,horn:false,dipper:false},true,true);
            const initial = target.s;
            // A pre-impact snapshot is still in flight when the local car hits.
            tick();
            for(let i=1;i<=4;i++) stepLanInterpolation(1/60,now+i*1000/60);
            const travel = target.s-initial;
            const zero = {ds:0,dl:0,dvs:0,dvl:0,yaw:0,armS:0,armL:0};
            handleLanMessage({t:'contact',r:raceRound,id:lastContact+1,kick:zero,
              ...(traffic?{agent:9999}:{rival:peer.number})});
            return {impact:hit.impact,travel,pending:shoves.size};
          }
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
  await Promise.all([driver,observer].map(p=>p.waitForFunction(()=>window.lagTest.started())));
  const samples = observer.evaluate(()=>window.lagTest.sample());
  await driver.evaluate(()=>window.lagTest.stall());
  const frames = await samples;
  const at = ms => frames.find(f=>f.now-frames[0].now>=ms).s;
  const travel = at(500) - at(250);
  const peer = await observer.evaluate(()=>window.lagTest.impact(false));
  const traffic = await observer.evaluate(()=>window.lagTest.impact(true));
  console.log('Travel during ms 250–500 of sender stall (m)',travel.toFixed(2),
    'first 67 ms after collision (m)',{peer,traffic});
  assert.deepEqual(errors,[]);
  assert(travel > 2 && travel < 7);
  assert.equal(frames.at(-1).solid,0,'no predicted damage from a stale driver');
  assert(at(850)<43,'a lost connection must not move a car indefinitely');
  for (const hit of [peer,traffic]) {
    assert.equal(hit.impact,'crash');
    assert(hit.travel > .35);
    assert.equal(hit.pending,0,'server contact ends local prediction');
  }
} finally {
  await browser?.close();
  await vite.close();
}

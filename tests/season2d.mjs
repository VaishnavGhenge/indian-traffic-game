import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const dir = process.env.RACE_DATA_DIR = mkdtempSync(join(tmpdir(),'rush-test-'));
const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr:false, watch:null }, define:{'import.meta.env.VITE_RACE_ORIGIN':'""'} });
let browser;
try {
  const {completeEvent,newProgress} = await vite.ssrLoadModule('/src/topdown/Championship.ts');
  const progress = newProgress();
  for (let i=0;i<6;i++) completeEvent(progress,true,['You','Dev','Mira','Adi'],true,true,6);
  assert.deepEqual(progress.titles,[0,1]);
  assert.equal(progress.earned.length,6);
  assert.equal(completeEvent(progress,false,[],true,true,6).bonus,0);
  await vite.listen();
  const url = vite.resolvedUrls.local[0];
  browser = await chromium.launch({channel:'chrome'});
  const errors=[];
  async function open() {
    const p = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
    p.setDefaultTimeout(7000);
    await p.route('**/main2d.ts*', async route=>{
      const response=await route.fetch();
      await route.fulfill({response,body:await response.text()+`
        window.season = {
          finish(){sim.player.s=sim.roadLength;endRun('finished')},
          crash(){sim.step=()=>({impact:'crash',damagePct:100,tireScrub:0})},
          drive(speed){sim.step=(dt,input,active)=>{
            if(active) sim.player.s=Math.min(sim.roadLength,sim.player.s+speed*dt);
            return {impact:'none',tireScrub:0};
          }},
          data(){return career.data},
          done(){return session.room.racers.every(r=>r.status==='finished')},
        }`});
    });
    await p.goto(url,{waitUntil:'domcontentloaded'});
    return p;
  }
  const host=await open();
  await host.click('#tour');
  await host.click('#start-leg');
  await host.waitForTimeout(600);
  await host.evaluate(()=>window.season.crash());
  await host.waitForSelector('#replay-btn');
  const data=await host.evaluate(()=>window.season.data());
  assert.equal(data.progress.leg,0);
  assert.match(await host.innerText('#replay-btn'),/Crash/);
  await host.click('#replay-btn');
  await host.waitForSelector('#exit-replay');
  await host.waitForTimeout(300);
  await host.keyboard.press('Escape');
  await host.waitForSelector('#end-screen');
  assert.deepEqual(await host.evaluate(()=>window.season.data()),data);
  await host.reload({waitUntil:'domcontentloaded'});
  await host.click('#tour');
  await host.click('#start-leg');
  await host.waitForTimeout(400);
  await host.evaluate(()=>window.season.finish());
  await host.click('#replay-btn');
  await host.waitForSelector('#exit-replay');
  await host.waitForSelector('#end-screen');
  await host.reload({waitUntil:'domcontentloaded'});
  await host.click('#tour');
  assert.match(await host.innerText('#career-body'),/Round 2\/3/i);
  await host.click('#career-dialog form button');
  console.log('Cups, awards, saved progress and side-effect-free crash and finish replays passed');
  const guest=await open();
  for(const p of [host,guest]) {
    await p.selectOption('#course','hills');
    await p.click('#tab-lan');
  }
  await host.click('#lan-host');
  await host.waitForSelector('#lan-room');
  await guest.click('#browse-rooms');
  await guest.getByText(/No open rooms/).waitFor();

  await host.click('#lan-leave');
  await host.fill('#lan-name','Nina');
  await host.click('#browse-rooms');
  await host.click('#panel-actions .panel-primary');
  await host.waitForSelector('#lan-room');
  assert.ok(await host.isDisabled('#course'));
  assert.ok(await host.isDisabled('#player-contact'));
  await guest.getByRole('button',{name:'Refresh'}).click();
  await guest.click('#career-body .career-row button');
  await guest.waitForSelector('#lan-ready');
  await guest.click('#lan-leave');
  await guest.click('#quick-match');
  await guest.waitForSelector('#lan-ready');
  assert.equal(await guest.innerText('#lan-room-code'),await host.innerText('#lan-room-code'));
  await guest.click('#lan-ready');
  await host.click('#lan-start');
  await host.waitForSelector('#hud');
  console.log('Private rooms excluded, public browsing, joining, quick match and grid settings passed');
  await host.evaluate(()=>window.season.drive(44));
  await guest.evaluate(()=>window.season.drive(66));
  await host.waitForFunction(()=>window.season.done(),null,{timeout:170000});
  await host.click('#menu-btn');
  await host.click('#global-times');
  await host.waitForSelector('#career-body .career-row');
  assert.equal(await host.locator('#career-body .career-row').count(),1);
  assert.match(await host.innerText('#career-body'),/Nina/);
  const {Rankings}=await vite.ssrLoadModule('/server/Rankings.ts');
  const saved = new Rankings(dir);
  assert.ok(['light','moderate','heavy'].some(d=>saved.get('hills/clear/'+d)[0]?.name==='Nina'));
  assert.deepEqual(errors,[]);
  console.log('Server-clock public time saved to disk and displayed, implausible run excluded');
} finally {
  await browser?.close();
  await vite.close();
  rmSync(dir,{recursive:true,force:true});
}

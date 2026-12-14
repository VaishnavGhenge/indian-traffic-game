import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const vite = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const { Career } = await vite.ssrLoadModule('/src/topdown/Career.ts');
  const { Rivals } = await vite.ssrLoadModule('/src/topdown/Rivals.ts');
  const gas = { throttle: true, brake: false, left: false, right: false, horn: false, dipper: false };
  function run(sky, damage, brake, car) {
    const sim = new Drive2DSim();
    sim.sky = sky;
    sim.loadout = car;
    sim.reset('light', true);
    sim.damage = damage;
    sim.agents = [];
    sim.player.speed = sim.player.vLong = 25;
    for (let i = 0; i < 300; i++) {
      sim.step(1/60, brake ? {...gas, brake: true, throttle: false} : gas, true, true);
      if (brake && sim.player.speed === 0) break;
    }
    return sim.player.s - 16;
  }
  const dry = run('clear', 0, true);
  assert.ok(run('rain', 0, true) > dry * 1.2);
  assert.ok(run('storm', 0, true) > dry * 1.2);
  assert.ok(run('clear', .8, false) < run('clear', 0, false));
  const profile = new Career();
  assert.ok(!profile.buy('comet'));
  profile.data.credits = 5000;
  for (const part of ['engine','tyres','brakes']) {
    for (let n = 0; n < 3; n++) assert.ok(profile.buy('swift',part));
    assert.ok(!profile.buy('swift',part));
  }
  assert.ok(run('clear',0,true,profile.build('swift')) < dry);
  assert.ok(run('clear',0,false,profile.build('swift')) > run('clear',0,false));
  const sim = new Drive2DSim();
  sim.reset('light',true);
  sim.agents = [];
  const rivals = new Rivals();
  for(let i=1; i<=3300; i++) rivals.step(sim,1/30,i/30);
  assert.ok(rivals.cars.every(c => c.racer.status === 'finished'));
  assert.equal(rivals.positionOrder[0].driver.name, 'Mira');
  assert.equal(rivals.place(1000),4);
  console.log('Wet braking, damage, garage limits, upgrades and AI finish order passed');
  await vite.listen();
  browser = await chromium.launch({channel:'chrome'});
  const p = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];
  p.on('pageerror', e => errors.push(e.message));
  p.setDefaultTimeout(5000);
  await p.route('**/main2d.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({response,body:await response.text()+`
      window.testCareer = {
        finish: () => { sim.player.s = sim.roadLength; endRun('finished'); },
        inspect: () => [sim.spec.name,sim.roadLength,sim.sky,rivals?.cars.length,career.data.credits],
        damage: () => {sim.damage = .8; integrity=20; updateIntegrity()},
        ghost: () => career.ghost(eventKey,.15)?.pose?.s,
      };`});
  });
  await p.goto(vite.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
  await p.selectOption('#course','hills');
  await p.selectOption('#sky','storm');
  await p.selectOption('#event-mode','race');
  await p.waitForTimeout(650);
  if (process.env.CAPTURE_RACE) await p.screenshot({path:'/tmp/race-board.png'});
  await p.tap('#start-btn');
  await p.waitForTimeout(500);
  assert.deepEqual(await p.evaluate(()=>window.testCareer.inspect()),['Swift',2600,'storm',3,0]);
  await p.evaluate(()=>window.testCareer.damage());
  if (process.env.CAPTURE_RACE) await p.screenshot({path:'/tmp/race-storm.png'});
  await p.evaluate(()=>window.testCareer.finish());
  assert.match(await p.innerText('#solo-summary'),/Personal best/);
  await p.tap('#restart-btn');
  assert.ok(await p.evaluate(()=>window.testCareer.ghost()>16));
  await p.waitForTimeout(700);
  await p.evaluate(()=>window.testCareer.finish());
  await p.tap('#menu-btn');
  await p.tap('#records');
  assert.equal(await p.locator('.career-row').count(),2);
  await p.tap('#career-dialog form button');
  await p.tap('#garage');
  await p.locator('.career-row').filter({hasText:'Nano Comet'}).locator('button').tap();
  await p.locator('.career-row').filter({hasText:'Engine'}).locator('button').tap();
  assert.match(await p.innerText('#career-body'),/Engine · 1\/3/);
  if (process.env.CAPTURE_RACE) await p.screenshot({path:'/tmp/race-garage.png'});
  await p.tap('#career-dialog form button');
  await p.tap('#start-btn');
  assert.equal((await p.evaluate(()=>window.testCareer.inspect()))[0],'Nano Comet');
  await p.reload({waitUntil:'domcontentloaded'});
  assert.equal(await p.inputValue('#course'),'hills');
  assert.equal(await p.inputValue('#sky'),'storm');
  assert.equal(await p.inputValue('#event-mode'),'race');
  assert.ok(await p.isEnabled('#ghost'));
  await p.selectOption('#event-mode','solo');
  assert.ok(await p.isDisabled('#ghost'));
  await p.selectOption('#event-mode','race');
  assert.ok(await p.isEnabled('#ghost'));
  await p.tap('#garage');
  assert.equal(await p.locator('.career-row').filter({hasText:'Nano Comet'}).locator('button').innerText(),'Selected');
  assert.match(await p.innerText('#career-body'),/Engine · 1\/3/);
  assert.deepEqual(errors,[]);
  console.log('Mobile event settings, results, ghost, records, unlock and persistent upgrades passed');
} finally {
  await browser?.close();
  await vite.close();
}

import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  define: { 'import.meta.env.VITE_RACE_ORIGIN': '""' } });
let browser;
try {
  await vite.listen();
  const url = vite.resolvedUrls.local[0];
  browser = await chromium.launch({channel:'chrome'});
  const {newProgress, completeEvent} = await vite.ssrLoadModule('/src/topdown/Championship.ts');
  const progress = newProgress();
  for (let i=0; i<2; i++) completeEvent(progress,true,['You','Mira','Adi','Dev'],true,false,0);
  const {result} = completeEvent(progress,true,['You','Mira','Adi','Dev'],true,false,0);
  assert.equal(result.final,true);
  assert.equal(result.points.You,30);
  assert.equal(progress.points.You,0);
  const errors = [];
  const page = await browser.newPage({ isMobile:true, hasTouch:true });
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.route('**/main2d.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + `
      window.fixture = {
        pack() {
          minimap.update(Array.from({length:8}, (_,i) => ({
            id:String(i), name:'Driver '+i, label:'D'+i, s:200-i*5, color:'#8ee', isSelf:i===7
          })));
        },
        results() {
          const racers = Array.from({length:8}, (_,i) => ({
            number:i+1, entrant:i+11, name:i===1?'Meera':'Driver '+(i+1),
            status:'finished', place:i+1, timeMs:50000+i*600, ride:'swift'
          }));
          const standings = racers.map((r,i) => ({
            ...r, points:68-5*i, wins:i===0?2:i===1?1:0
          }));
          racers[1].place=1;
          racers[0].place=2;
          racers[0].timeMs=50600;
          racers[1].timeMs=50000;
          shot.className='';
          state='finished';
          hud.classList.add('hidden');
          endScreen.classList.remove('hidden');
          lanResults.classList.remove('hidden');
          lobbyBtn.classList.remove('hidden');
          replayBtn.classList.remove('hidden');
          menuBtn.textContent='Leave room';
          restartBtn.textContent='New championship';
          renderLanResults({racers,number:2,round:raceRound,series:{heat:3,completed:true,standings}});
        }
      }` });
  });
  const hit = selector => page.locator(selector).evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.bottom <= innerHeight && r.top >= 0 && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  for (const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1366,768]]) {
    await page.setViewportSize({width,height});
    await page.goto(url+'?room=abcde',{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#lan-join.invited');
    await page.waitForTimeout(600);
    assert.equal(await page.inputValue('#lan-code'),'ABCDE');
    assert(await hit('#lan-join button'), 'Join obscured at '+width);
    assert(await page.isHidden('#quick-match'));
    await page.click('#tab-solo');
    assert(await page.isVisible('#course'));
    await page.selectOption('#event-mode','race');
    await page.click('#start-btn');
    await page.waitForSelector('.minimap-gap-row.is-self');
    const layout = await page.evaluate(() => {
      window.fixture.pack();
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const tower = rect('.minimap-gaps'), map = rect('#race-minimap'), controls = rect('#touch-controls');
      return {count:document.querySelectorAll('.minimap-gap-row').length,left:tower.right, right:map.left, bottom:Math.max(tower.bottom,map.bottom), controls:controls.top};
    });
    assert(layout.left < layout.right && layout.bottom <= layout.controls, width+' '+JSON.stringify(layout));
    assert.equal(layout.count,8);
    await page.evaluate(() => window.fixture.results());
    await page.waitForTimeout(850);
    assert.match(await page.innerText('#lan-winner'),/Meera/);
    assert.match(await page.innerText('#cup-results caption'),/Champion · Driver 1/i);
    assert.equal(await page.locator('#cup-results tbody tr').count(),8);
    assert.equal(await page.innerText('#cup-results .is-self td:last-child'),'63');
    assert(await hit('#lobby-btn'), 'Lobby obscured at '+width);
    if (process.env.CAPTURE_UI) await page.screenshot({path:'/tmp/results'+width+'.png'});
    console.log(width,height,'invite, timing tower, map, results passed');
  }
  const host = await browser.newPage();
  await host.goto(url,{waitUntil:'domcontentloaded'});
  await host.click('#tab-lan');
  await host.click('#lan-host');
  await host.waitForSelector('#lan-address');
  const code = await host.innerText('#lan-room-code');
  await page.setViewportSize({width:320,height:568});
  await page.goto(url+'?room='+code,{waitUntil:'domcontentloaded'});
  await page.fill('#lan-name','Mira');
  await page.press('#lan-name','Enter');
  await page.waitForSelector('#lan-ready');
  await page.waitForTimeout(600);
  assert(await hit('#lan-ready'));
  assert(await hit('#lan-room #choose-vehicle'));
  await page.click('#choose-vehicle');
  await page.click('[data-car=creta]');
  assert.equal(await page.innerText('#ride-choice'),'Creta');
  await page.click('#lan-ready');
  await host.waitForSelector('#lan-start:enabled');
  await page.click('#lan-leave');
  await page.click('#tab-solo');
  assert(await page.isVisible('#choose-vehicle'));
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await vite.close();
}

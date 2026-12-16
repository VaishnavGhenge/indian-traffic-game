import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';
import {readFile} from 'node:fs/promises';

const vite = await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try {
  await vite.listen();
  const {photoFinish,photoTime} = await vite.ssrLoadModule('/src/topdown/Highlights.ts');
  const racers = [{place:1,timeMs:50000},{place:2,timeMs:50250}];
  assert.equal(photoFinish(racers).gap,250);
  racers[1].timeMs++;
  assert.equal(photoFinish(racers),undefined);
  assert.equal(photoTime(1600,85),0);
  assert.equal(photoTime(3280,85),85);
  assert.equal(photoTime(4500,85),undefined);
  browser = await chromium.launch({channel:'chrome'});
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(13000);
  await page.route('**/main2d.ts*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:await response.text()+`
      window.closeRace = () => {
        sim.agents=[];
        const rival = rivals.cars[0];
        Object.assign(rival.body,{s:sim.roadLength-3,vs:30});
        Object.assign(sim.player,{s:sim.roadLength,speed:32,vLong:32});
        endRun('finished');
      };
      window.highlight = () => {
        replay.mark('Double squeeze',4,elapsed);
        setTimeout(()=>endRun('crashed'),350);
      };
    `});
  });
  const url=vite.resolvedUrls.local[0];
  await page.goto(url);
  await page.selectOption('#event-mode','race');
  await page.click('#start-btn');
  await page.waitForTimeout(800);
  await page.evaluate(()=>window.closeRace());
  assert.match(await page.innerText('#photo-btn'),/9\d ms|100 ms/);
  await page.click('#photo-btn');
  await page.waitForTimeout(1800);
  if(process.env.CAPTURE_UI) await page.screenshot({path:'/tmp/photo.png'});
  await page.keyboard.press('Escape');
  await page.click('#highlight-btn');
  await page.waitForSelector('#exit-replay');
  await page.click('#exit-replay');
  assert.match(await page.innerText('#clip-status'),/cancelled/);
  async function exportClip(){
    await page.click('#highlight-btn');
    await page.waitForFunction(()=>document.querySelector('#clip-status').textContent.includes('Clip ready'));
    const save = await page.isVisible('#download-btn') ? '#download-btn' : '#highlight-btn';
    const [download]=await Promise.all([page.waitForEvent('download'),page.click(save)]);
    const bytes=await readFile(await download.path());
    assert(bytes.length>3000);
    assert.match(download.suggestedFilename(),/\.(webm|mp4)$/);
    const size=await page.evaluate(async base64=>{
      const v=document.createElement('video');
      v.src='data:video/'+(base64.startsWith('GkX')?'webm':'mp4')+';base64,'+base64;
      v.muted=true;
      await v.play();
      return [v.videoWidth,v.videoHeight];
    },bytes.toString('base64'));
    assert(size.every(x=>x>0&&x<=1280));
    console.log('Downloaded playable video',size,bytes.length);
  }
  await exportClip();
  await page.reload();
  await page.setViewportSize({width:844,height:390});
  await page.click('#start-btn');
  await page.waitForTimeout(900);
  await page.evaluate(()=>window.highlight());
  await page.waitForSelector('#highlight-btn');
  assert.match(await page.innerText('#clip-status'),/Double squeeze/);
  await exportClip();
  assert.deepEqual(errors,[]);
} finally {await browser?.close();await vite.close();}

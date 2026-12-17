import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({server:{host:'127.0.0.1', port:0, hmr:false}});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:'chrome'});
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/main2d.ts*',async route=>{
    const response = await route.fetch();
    await route.fulfill({response,body:await response.text()+`
      window.terrain = (course, s, fp, sky) => {
        sim.course=course;
        sim.sky=sky;
        sim.reset('light',true);
        sim.agents=[];
        Object.assign(sim.player,{s,lateral:-7.15,speed:17,vLong:17});
        overhead.setCamera(fp?'fpv':'chase');
        overhead.resize();
        overhead.opening=0;
        overhead.render(sim,.016,2000,[],true);
        return {inside:overhead.inside, heading:overhead.turn.heading, warning:sim.bendNotice};
      };
      startRun();
      requestAnimationFrame(()=>window.requestAnimationFrame=()=>0);
    `});
  });
  await page.goto(server.resolvedUrls.local[0] + '?renderer=canvas');
  await page.waitForTimeout(400);
  for(const [width,height] of [[390,844],[667,320],[1280,720]]) {
    await page.setViewportSize({width,height});
    for (const fp of [false,true]) {
      const render = async(course,s,sky='clear')=>{
        const result = await page.evaluate(args=>window.terrain(...args),[course,s,fp,sky]);
        if(process.env.CAPTURE_UI) await page.locator('#game-canvas').screenshot({path:`/tmp/terrain-${course}-${s}-${width}-${fp}.jpg`});
        return result;
      };
      for(const [route,entry,exit] of [['hills',810,1010],['city',2450,2660],['coast',2540,2780]]) {
        assert.equal((await render(route,entry-30)).inside,false);
        assert.equal((await render(route,entry+55)).inside,true);
        assert.equal((await render(route,exit-20)).inside,true);
        assert.equal((await render(route,exit+5,'storm')).inside,false);
      }
      assert.match((await render('hills',1740)).warning,/RIGHT HAIRPIN.*70/);
      assert.match((await render('hills',2010)).warning,/LEFT HAIRPIN.*70/);
      assert.match((await render('hills',2300,'storm')).warning,/RIGHT HAIRPIN.*55/);
      assert(Math.abs((await render('hills',2460)).heading-.9*Math.PI)<.001);
    }
    console.log(width,height,'both views, three tunnel transitions and signed switchbacks passed');
  }
  assert.deepEqual(errors,[]);
} finally {await browser?.close();await server.close();}

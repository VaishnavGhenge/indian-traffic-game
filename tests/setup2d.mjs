import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:'chrome'});
  const p = await browser.newPage();
  p.setDefaultTimeout(4000);
  const errors=[];
  p.on('pageerror', e=>errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
  await p.evaluate(()=>document.fonts.ready);
  // The default board must fit at normal browser zoom. On very short
  // phones, allow scrolling the options while keeping launch accessible.
  for (const [width,height] of [[1500,822],[1440,900],[1366,768],[1280,720],[1024,600],
    [900,540],[800,600],[820,1024],[390,844],[360,740],[320,568],[844,390],[568,320]]) {
    await p.setViewportSize({width,height});
    const layout = await p.evaluate(() => {
      const panels = ['#start-screen','.setup-scroll'].map(s=>document.querySelector(s));
      const obscured = ['#start-btn','#tab-solo','#tab-lan','.view-switch-link','#course','#sky',
        '#event-mode','#choose-vehicle','#open-settings'].filter(s=>{
        const el = document.querySelector(s), r = el.getBoundingClientRect();
        return !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      });
      return {obscured, scroll:Math.max(...panels.map(el=>el.scrollHeight-el.clientHeight)),
        overflow:Math.max(...panels.map(el=>el.scrollWidth-el.clientWidth))};
    });
    const context = width+'x'+height+' '+JSON.stringify(layout);
    assert(layout.overflow<=1 && !layout.obscured.includes('#start-btn'),context);
    if (height>=540 && width>=560 || height>=740) {
      assert(layout.scroll<=1 && !layout.obscured.length,context);
    }
  }
  console.log('Setup fit and unobstructed launch at 13 viewport sizes passed');
  await p.setViewportSize({width:1280,height:720});
  const enhanced = await p.evaluate(()=>CSS.supports('appearance:base-select'));
  if (enhanced) {
    await p.click('#course');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    assert.equal(await p.inputValue('#course'),'hills');
    assert.equal(await p.innerText('.board-km strong'),'2.6');
    await p.click('#course');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Escape');
    assert.equal(await p.inputValue('#course'),'hills');
    console.log('Keyboard selection and cancel passed');
  }
  await p.focus('#tab-solo');
  await p.keyboard.press('ArrowRight');
  assert.ok(await p.isVisible('#lan-setup'));
  let offline = true;
  await p.route('**/__lan', route => route.fulfill(offline
    ? {status:503,json:{error:'Temporarily offline'}}
    : {json:{rooms:[]}}));
  await p.click('#browse-rooms');
  await p.getByText('Temporarily offline').waitFor();
  offline = false;
  await p.getByRole('button',{name:'Try again'}).click();
  await p.getByText('No open rooms').waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(()=>document.activeElement.id),'browse-rooms');
  await p.focus('#tab-lan');
  await p.keyboard.press('ArrowLeft');
  assert.ok(await p.isVisible('#start-btn'));
  await p.selectOption('#course','coast');
  await p.selectOption('#sky','storm');
  await p.selectOption('#event-mode','race');
  assert.equal(await p.innerText('.board-km strong'),'4.2');
  assert.ok(await p.isVisible('.weather:has(option[value=storm]:checked) .sky-swatch'));
  assert.match(await p.innerText('#start-btn'),/Race 3 rivals/i);
  for (const [width,height] of [[1366,768],[900,800],[390,844],[320,568],[568,320],[844,390]]) {
    await p.setViewportSize({width,height});
    await p.waitForTimeout(100);
    for(const id of ['#course','#sky','#event-mode','#start-btn']) {
      const result = await p.locator(id).evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return {fit:el.scrollWidth<=el.clientWidth+1, within:rect.left>=0&&rect.right<=innerWidth, height:rect.height};
      });
      assert.ok(result.within && result.fit && result.height>=44, width+' '+id+' '+JSON.stringify(result));
    }
    await p.click('#tab-lan');
    await p.click('#browse-rooms');
    await p.waitForSelector('#panel-actions .panel-primary');
    assert.ok(await p.locator('#career-dialog').evaluate(dialog =>
      [...dialog.querySelectorAll('button')].every(button=>{
        const r=button.getBoundingClientRect();
        return r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
          r.height>=44 && button.scrollWidth<=button.clientWidth;
      })), 'Dialog controls at '+width+'x'+height);
    await p.click('#career-dialog form button');
    await p.click('#tab-solo');
    await p.click('#choose-vehicle');
    await p.click('[data-car=pulsar]');
    assert(await p.isHidden('#vehicle-picker'));
    assert.match(await p.innerText('#ride-choice'),/Pulsar/i);
    assert.match(await p.innerText('#spec-name'),/Pulsar/i);
    await p.click('#open-settings');
    await p.click('[data-difficulty=heavy]');
    await p.click('#drive-settings form button');
    assert.match(await p.innerText('#view-choice'),/Rush hour/);
    await p.click('#start-btn',{trial:true});
    assert.ok(await p.evaluate(()=>document.getElementById('start-screen').scrollWidth<=innerWidth));
    console.log(width,height,'selectors, vehicle, density and launch passed');
  }
  await p.reload({waitUntil:'domcontentloaded'});
  assert.equal(await p.inputValue('#course'),'coast');
  assert.equal(await p.inputValue('#sky'),'storm');
  assert.equal(await p.inputValue('#event-mode'),'race');
  assert.match(await p.innerText('#spec-name'),/Pulsar/i);
  assert.equal(await p.getAttribute('[data-car=pulsar]','aria-pressed'),'true');
  assert.equal(await p.getAttribute('[data-difficulty=heavy]','aria-pressed'),'true');
  assert.equal(await p.innerText('.board-km strong'),'4.2');
  assert.match(await p.innerText('#start-btn'),/Race 3 rivals/i);
  await p.selectOption('#sky','night');
  await p.reload({waitUntil:'domcontentloaded'});
  assert.equal(await p.inputValue('#course'),'coast');
  assert.equal(await p.inputValue('#sky'),'night');
  assert.equal(await p.getAttribute('[data-car=pulsar]','aria-pressed'),'true');
  console.log('Saved last choices across reload passed');
  await p.click('#start-btn');
  await p.waitForSelector('#hud');
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}

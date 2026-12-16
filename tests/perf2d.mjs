// Local benchmark. Compare runs on the same hardware and Chrome version.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
const vite = await createServer({ server:{host:'127.0.0.1',port:0} });
let browser;
try {
  await vite.listen();
  const {Drive2DSim} = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const {Rivals} = await vite.ssrLoadModule('/src/topdown/Rivals.ts');
  const gas = {throttle:true,brake:false,left:false,right:false,horn:false,dipper:false};
  const random = Math.random;
  for(const difficulty of ['light','moderate','heavy']){
    let seed = 782;
    Math.random=()=> (seed=seed*16807%2147483647)/2147483647;
    const sim=new Drive2DSim();
    sim.course='coast';sim.sky='storm';sim.reset(difficulty,true);
    const ai=new Rivals(), samples=[];
    let hits=0, damage=0;
    for(let i=0;i<1800;i++){
      const t=performance.now();
      ai.step(sim,1/60,i/60);
      const result=sim.step(1/60,gas,true);
      if(result.damagePct){hits++;damage+=result.damagePct}
      if(i>=300)samples.push(performance.now()-t);
    }
    Math.random=random;
    samples.sort((a,b)=>a-b);
    console.log(difficulty,sim.agents.length,'vehicles, physics p95 ms',samples[1425].toFixed(3),'30s straight drive',Math.round(sim.player.s),'m',hits,'hits',damage,'damage');
  }
  browser=await chromium.launch({channel:'chrome'});
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
  const errors=[];
  p.on('pageerror', e=>errors.push(e.message));
  await p.goto(vite.resolvedUrls.local[0],{waitUntil:'domcontentloaded'});
  await p.selectOption('#course','coast');
  await p.selectOption('#sky','storm');
  await p.selectOption('#event-mode','race');
  await p.click('#open-settings');
  await p.click('[data-difficulty=heavy]');
  await p.click('#drive-settings form button');
  await p.click('#start-btn');
  await p.waitForTimeout(1200);
  const metrics=await p.evaluate(async()=>{
    const frames=[];
    let last=await new Promise(requestAnimationFrame);
    const start=last;
    while(last-start<4000){
      const now=await new Promise(requestAnimationFrame);
      frames.push(now-last);last=now;
    }
    const canvas=document.querySelector('canvas');
    return {fps:Math.round(1000*frames.length/(last-start)),p95:frames.sort((a,b)=>a-b)[Math.floor(frames.length*.95)],pixels:canvas.width*canvas.height,game:window.__GAME2D_PERF__()};
  });
  console.log(metrics);
  assert.deepEqual(errors,[]);
  assert.ok(metrics.game.s>25);
}finally{await browser?.close();await vite.close()}

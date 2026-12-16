import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server:{host:'127.0.0.1',port:0,hmr:false} });
let browser;
try {
  await server.listen();
  const {Drive2DSim} = await server.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const {TD_FORWARD_LANES: lanes} = await server.ssrLoadModule('/src/topdown/TopDownTypes.ts');
  const sim = new Drive2DSim();
  sim.reset('heavy',false);
  const base = sim.agents.find(a=>a.direction===1);
  assert.ok(base);
  const car = (id,lane,s,speed)=>({...base,kind:'swift',halfW:.82,halfL:1.82,id,lane,pendingLane:lane,targetLane:lane,s,speed,baseSpeed:speed,
    cooldown:5,lateral:lanes[lane],heading:0});
  const a=car(34,0,200,15), b=car(35,2,200,15);
  for(const driver of [a,b]) Object.assign(driver,{pendingLane:1,signalTimer:.5});
  sim.agents=[a,b];
  sim.step(.025,{},false);
  assert.equal(a.blinker,1);
  assert.equal(b.blinker,-1);
  for(let i=0;i<21;i++)sim.step(.025,{},false);
  assert.equal([a,b].filter(c=>c.targetLane===1).length,1,'two drivers reserved the same gap');
  const c=car(41,0,200,12), d=car(55,1,179,26);
  Object.assign(c,{pendingLane:1,signalTimer:.01});
  sim.agents=[c,d];
  sim.step(.025,{},false);
  assert.equal(c.targetLane,0,'cut off approaching traffic');
  sim.emitSparks(200,-7,1,16);
  assert.ok(sim.sparks.some(p=>p.shard==='glass'));
  for(let i=0;i<100;i++)sim.step(.02,{},false);
  assert.equal(sim.sparks.length,0);
  console.log('Signals, simultaneous lane changes, approaching traffic and debris lifetime passed');
  browser=await chromium.launch({channel:'chrome'});
  const p=await browser.newPage({viewport:{width:940,height:550}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/main2d.ts*',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:await response.text()+`
      window.poseCheck = (course,s,damage,sky)=>{
        sim.course=course; sim.sky=sky; sim.reset('heavy',true);
        sim.damage=damage;
        sim.player.s=s;
        sim.agents=sim.agents.filter(a=>Math.abs(a.s-s)>10);
        refreshEvent();
        sim.player.speed=30;
        if(damage)sim.emitSparks(s+1,sim.player.lateral+.8,1,16);
        overhead.resize();
        overhead.render(sim,.016,2000,[],true);
        const project=(distance,lat)=>overhead.toScreen(courses[course].x(s+distance)+lat,s+distance);
        const [x,y]=project(0,sim.player.lateral);
        const widths=[0,10,40,95].map(d=>project(d,0)[0]-project(d,-3.7)[0]);
        const ys=[0,10,40,95].map(d=>project(d,-7)[1]);
        return {x,y,widths,ys,zoom:overhead.zoom};
      };
      enableTouchUI(); startRun(); requestAnimationFrame(()=>window.requestAnimationFrame=()=>0);
    `});
  });
  await p.goto(server.resolvedUrls.local[0] + '?renderer=canvas',{waitUntil:'domcontentloaded'});
  await p.waitForTimeout(1800);
  for(const [width,height] of [[940,550],[320,568],[568,320],[390,844]]) {
    await p.setViewportSize({width,height});
    for(const [route,s,damage,sky] of [['city',286,0,'clear'],['hills',1240,0,'clear'],['coast',138,.7,'storm'],['coast',225,0,'clear']]){
      const r=await p.evaluate(args=>window.poseCheck(...args),[route,s,damage,sky]);
      assert.ok(Math.abs(r.widths[0]-3.7*r.zoom)<.01);
      assert.ok(r.x>0&&r.x<width&&r.y>0&&r.y<height);
      if(height>width)assert.ok(r.y+1.5*r.zoom<height-112,'player overlaps touch controls');
      for(const list of [r.widths,r.ys]) assert.ok(list.slice(1).every((v,i)=>v<list[i]));
      if(process.env.CAPTURE_RACE && width===940) await p.screenshot({path:'/tmp/rush-'+route+'-'+sky+'.png'});
    }
    console.log(width,height,'near-plane scale and perspective passed');
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}

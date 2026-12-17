import assert from 'node:assert/strict';
import { createServer } from 'vite';
const vite = await createServer({ configFile:false, server:{middlewareMode:true,hmr:false,ws:false}, optimizeDeps:{noDiscovery:true} });
try {
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const { TopDownSim } = await vite.ssrLoadModule('/src/topdown/TopDownSim.ts');
  const { turnProfile, hairpinCurvature, deckHeight, insetAt, mapOffset, cornerSpeed } = await vite.ssrLoadModule('/src/topdown/RoadSections.ts');
  let turn = 0;
  for (let s=1660;s<1900;s+=.5) {
    turn += hairpinCurvature('hills',s+.25)*.5;
    assert(Math.abs(turnProfile(s+.5).heading-turn)<.005);
  }
  assert(Math.abs(turn/Math.PI*180-162)<.01);
  for (const [start,sign] of [[1950,-1],[2220,1]]) {
    const initial=turn;
    for (let s=start;s<start+120;s+=.5) {
      turn+=hairpinCurvature('hills',s+.25)*.5;
      assert(Math.abs(turnProfile(s+.5).heading-turn)<.005);
      const derivative=(turnProfile(s+.1).offset-turnProfile(s-.1).offset)/.2;
      assert(Math.abs(derivative-turnProfile(s).heading)<.001);
    }
    assert(Math.abs((turn-initial)/Math.PI*180-sign*162)<.01);
    assert.equal(Math.sign(mapOffset(start+60)),-sign);
    assert.equal(cornerSpeed('hills',start+60,true),12);
    assert.equal(cornerSpeed('city',start+60,true),Infinity);
  }
  assert(deckHeight('city',1710)>5 && insetAt('coast',3300)>1);
  const input = { throttle:true, left:false, right:true, brake:false, dipper:false, horn:false };
  function corner(ride,kmh,sky='clear',drift=false) {
    const sim = new Drive2DSim(ride);
    sim.course='hills';sim.sky=sky;sim.handling='hard';
    sim.reset('light',true);sim.agents=[];
    Object.assign(sim.player,{s:1750,lateral:-7.15,vLong:kmh/3.6,speed:kmh/3.6});
    for(let i=0;i<32;i++) sim.step(1/60,{...input,handbrake:drift},true,true);
    return sim.player;
  }
  const slow = corner('swift',65), fast = corner('swift',130);
  assert(slow.heading>fast.heading && fast.heading<0);
  assert(corner('swift',95,'rain').heading<corner('swift',95).heading);
  assert(corner('i20',105).heading>corner('fortuner',105).heading);
  assert(Math.abs(corner('fortuner',90,'clear',true).spin)>.05);
  console.log('Switchback, elevation, corner speed, wet grip, vehicle differences and drift passed');
  for (const course of ['city','coast','hills']) {
    for (const Sim of [TopDownSim,Drive2DSim]) {
      const sim = new Sim();
      sim.course=course;sim.sharedHost=Sim===TopDownSim;sim.reset('light',true);
      const scene=sim.agents.filter(a=>a.incident);
      assert.equal(new Set(scene.map(a=>a.incident)).size,3);
      assert(scene.every(a=>a.parked && a.speed===0 && a.s<sim.roadLength-100));
      sim.player.s=scene[0].s-65;
      assert.match(sim.bendNotice,/MOVE/);
      sim.trafficTime=Math.max(...scene.map(a=>a.clearsAt));
      sim.step(.025,input,Sim===Drive2DSim);
      assert(!sim.agents.some(a=>a.incident));
    }
  }
  console.log('Incidents, warnings and clearance passed on every route in solo and server simulation');
} finally { await vite.close(); }

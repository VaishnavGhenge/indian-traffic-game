import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},optimizeDeps:{noDiscovery:true}});
try {
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const { TopDownSim } = await vite.ssrLoadModule('/src/topdown/TopDownSim.ts');
  const { cornerSpeed, hairpinCurvature } = await vite.ssrLoadModule('/src/topdown/RoadSections.ts');
  const { courses } = await vite.ssrLoadModule('/src/topdown/Courses.ts');
  const gas = {throttle:true, brake:false, left:false, right:false, horn:false, dipper:false};
  function drive(course='city', handling='easy', lateral=-7.15, speed=80, s=100) {
    const sim = new Drive2DSim('swift');
    sim.course = course;
    sim.handling = handling;
    sim.reset('light',true);
    sim.agents = [];
    Object.assign(sim.player,{s,lateral,speed:speed/3.6,vLong:speed/3.6});
    return sim;
  }
  // The circuit has no lanes to hold: tests/circuit.mjs laps it.
  for (const [course,{x,length}] of Object.entries(courses).filter(([id]) => id !== 'circuit')) {
    for (const mode of ['easy','medium','hard']) {
      const free = drive(course,mode);
      let drift=0;
      for(let i=0;i<240;i++) {
        free.step(1/60,gas,true,true);
        drift=Math.max(drift, Math.abs(free.player.lateral+7.15));
      }
      const sim = drive(course,mode);
      const p = sim.player;
      let error=0;
      for(let i=0;i<60*250 && p.s<length;i++) {
        const s=p.s+6;
        const bend=(x(s+4)-2*x(s)+x(s-4))/16 + hairpinCurvature(course,s);
        // The sim already follows part of each bend, so the feed-forward is light;
        // a heavier one oversteers on the 35 m hairpins.
        const steerAxis=Math.max(-1,Math.min(1,-.35*(p.lateral+7.15)-5*p.heading+12*bend));
        // Cruise at 20 m/s and brake to the posted corner speed, as rivals do.
        const target=Math.min(20,cornerSpeed(course,p.s+25,false));
        sim.step(1/60,{...gas,throttle:p.vLong<target,brake:p.vLong>target+.5,steerAxis},true,true);
        error=Math.max(error,Math.abs(p.lateral+7.15));
      }
      assert(drift > 1.85, 'unsteered car stayed in lane');
      assert(error < 1 && p.s >= length, 'could not drive the route in the middle lane');
      console.log(course,mode,'hands off',drift.toFixed(2),'steered',error.toFixed(2),'distance',Math.round(p.s));
    }
  }
  // The multiplayer server steps without a local player. Reproduce a
  // depleted section ahead of a leader and a second pack 500 m behind.
  const oldRandom = Math.random;
  let seed = 319;
  Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  try {
    for (const density of ['light','moderate','heavy']) {
      const sim = new TopDownSim();
      sim.sharedHost = true;
      sim.reset(density,false);
      assert(sim.deadlocks.length);
      for (const [jam,start] of sim.deadlocks) {
        assert(sim.agents.some(a => a.parked && a.s>start && a.s<jam));
      }
      const service = sim.agents.filter(a=>a.svcHome);
      const forward = sim.agents.filter(a=>a.direction===1 && !a.svcHome && !a.parked);
      assert(service.length/2 > forward.length/3);
      assert(forward.some(a=>a.lane===3));
      sim.externalObstacles = [900,1400].map(s=>({s,speed:20,lateral:-7,halfL:2,halfW:.9}));
      const target = a => a.s>=1620 && a.s<1754;
      for (const a of service.filter(target)) a.s=25;
      const visible = service.filter(a => Math.abs(a.s-900)<120);
      assert(visible.length);
      const previous = visible.map(a=>a.s);
      sim.step(.025,gas,false);
      assert(service.some(target),'server failed to replenish service traffic ahead');
      assert(visible.every((a,i)=>Math.abs(previous[i]-a.s)<1),'visible traffic teleported');
    }
  } finally {
    Math.random = oldRandom;
  }
  const tick = (sim, seconds) => {
    for (let i=0; i<60*seconds; i++) sim.step(1/60,gas,true,true);
    return sim.player.vLong*3.6;
  };
  for (const [lat,zone,limit] of [[-13.4,'SHOULDER',66],[-2.72,'SHOULDER',66],[-18,'SERVICE',48],[-3.45,null,0]]) {
    const sim=drive('city','easy',lat,95,5);
    const speed=tick(sim,2.8);
    console.log(lat,sim.speedZone,speed.toFixed(1));
    assert.equal(sim.speedZone,zone);
    assert(limit ? speed < limit+2 : speed > 95);
  }
  const behind = drive('city','easy',-7.15,90,545);
  const leader = drive('city','easy',-7.15,90,545);
  const foe = (s,status='racing') => [{status,pose:{s}}];
  for(const status of ['finished','dnf','crashed']) {
    behind.updateRecovery(foe(900,status));
    assert.equal(behind.recovery,0);
  }
  behind.updateRecovery(foe(560));
  assert.equal(behind.recovery,0);
  behind.updateRecovery(foe(710));
  assert.equal(behind.recovery,1);
  const fast=tick(behind,5), normal=tick(leader,5);
  console.log('Catch-up speed',fast.toFixed(1),'vs',normal.toFixed(1));
  assert(fast>normal+5);
  behind.player.s=behind.roadLength-75;
  behind.updateRecovery(foe(behind.roadLength-1));
  assert.equal(behind.recovery,0);
} finally {
  await vite.close();
}

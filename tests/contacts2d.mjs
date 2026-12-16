import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true } });
try {
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const { contact } = await vite.ssrLoadModule('/src/topdown/HighwayContact.ts');
  const { TD_FORWARD_LANES: lanes } = await vite.ssrLoadModule('/src/topdown/TopDownTypes.ts');
  const off = { throttle: false, brake: false, left: false, right: false, horn: false, dipper: false };
  const sim = new Drive2DSim();
  sim.reset('light', false);
  const body = { ...sim.roadBody(), vs: 30 };
  const heavy = { ...body, mass: 2130, vs: 10, s: body.s + 3.5 };
  const [back, front] = contact(body, heavy);
  assert.ok(back.dvs < 0 && front.dvs > 0 && -back.dvs > front.dvs);
  assert.ok(Math.abs(back.dvs * body.mass + front.dvs * heavy.mass) < 1e-7);
  assert.equal(Math.abs(back.yaw), 0);
  assert.equal(contact(body, { ...heavy, lateral: body.lateral + 2 }), undefined);
  assert.equal(Math.abs(contact(body, { ...heavy, vs: 35 })[0].dvs), 0);
  assert.ok(contact(body, { ...heavy, heading: .55, s: body.s, lateral: body.lateral + 2 }));
  console.log('Mass, momentum, rotation and separation passed');

  for (const hz of [20, 60, 120]) {
    sim.reset('light', false);
    sim.agents = [];
    const p = sim.player;
    p.speed = p.vLong = 38;
    const [kick] = contact(sim.roadBody(), { ...heavy, vs: 1, lateral: p.lateral + 1.1 });
    sim.queueContact(kick);
    const impact = sim.step(1 / hz, off, true, true);
    assert.equal(impact.impact, 'crash');
    assert.ok(impact.damagePct > 0 && p.speed < 30 && sim.sparks.length);
    let peak = 0, scrub = 0;
    for (let i = 0; i < hz * 4; i++) {
      const result = sim.step(1 / hz, off, true, true);
      peak = Math.max(peak, Math.abs(p.spin));
      scrub = Math.max(scrub, result.tireScrub);
    }
    assert.ok(peak > 2.8 && Math.abs(p.spin) < .02, 'spin and recovery ' + [hz, peak, p.spin]);
    assert.ok(scrub > .5 && sim.skids.length > 0);
    sim.queueContact(kick);
    sim.reset('light', false);
    assert.equal(sim.step(1 / hz, off, true, true).impact, 'none');
    console.log(hz, 'Hz spin, tyre scrub, recovery and reset passed');
  }

  function setup() {
    sim.reset('light', false);
    const a = sim.agents.find(a => a.direction === 1);
    Object.assign(a, { kind: 'swift', id: 1, lane: 1, targetLane: 1, pendingLane: 1, s: 150,
      lateral: lanes[1], speed: 14, baseSpeed: 18, halfW: .82, halfL: 1.82, heading: 0, cooldown: 0 });
    sim.agents = [a];
    Object.assign(sim.player, { s: 120, speed: 30, vLong: 30, lateral: lanes[1] });
    sim.externalObstacles = [];
    return a;
  }
  let a = setup();
  sim.step(1 / 60, off, true);
  assert.equal(a.pendingLane, 0, 'yield before fast approach');
  a = setup();
  a.cooldown = 2;
  sim.step(1 / 60, { ...off, horn: true }, true);
  assert.equal(a.pendingLane, 0, 'horn prompts yield');
  a = setup();
  const driver = { s: 120, lateral: lanes[1], speed: 16, halfL: 2, halfW: .85, horn: true };
  sim.externalObstacles = [driver];
  sim.step(.025, off, false);
  assert.equal(a.pendingLane, 0, 'network horn prompts yield');
  sim.externalObstacles.push({ ...driver, s: 130, speed: 34, lateral: lanes[0], horn: false });
  for (let i = 0; i < 12; i++) sim.step(.025, off, false);
  assert.equal(a.targetLane, 1, 'abort merge in front of fast overtaker');
  // Even a low-yield personality should react to a direct honk. If the
  // left lane is occupied, the right lane must still be checked.
  a = setup();
  a.id = 5;
  a.cooldown = 3;
  const alongside = { ...driver, s: 150, speed: 14, lateral: lanes[0], horn: false };
  sim.externalObstacles = [alongside, {...alongside,lateral:lanes[2]}];
  sim.step(1/60, {...off,horn:true}, true);
  assert.equal(a.pendingLane,1,'boxed-in driver stays put');
  sim.externalObstacles.pop();
  sim.step(1/60, off, true);
  assert.equal(a.pendingLane,2,'short horn remembered when right opens');
  assert.equal(a.blinker,1);
  for(let i=0;i<24;i++) sim.step(1/60,off,true);
  assert.ok(a.lateral>lanes[1],'yield should move the car');

  for (const target of ['player','remote','traffic','adjacent']) {
    a = setup();
    Object.assign(a,{speed:25,baseSpeed:27,cooldown:2});
    const ahead = {...driver, horn:false, s:164, speed:12, lateral:lanes[1]};
    if (target==='player') Object.assign(sim.player,ahead,{vLong:12});
    if (target==='remote') sim.externalObstacles=[ahead];
    const lead = {...a,...ahead,id:5,baseSpeed:12};
    if (target==='traffic' || target==='adjacent') {
      if (target==='adjacent') Object.assign(lead,{lane:2,pendingLane:2,targetLane:2,lateral:lanes[2]});
      sim.agents.push(lead);
    }
    sim.step(.025,off,target==='player');
    assert.equal(!!a.hornTime,target!=='adjacent',target+' honk targeting');
    if(target==='traffic') {
      sim.step(.025,off,false);
      assert.equal(lead.pendingLane,0,'traffic yields to another driver');
    }
    for(let i=0;i<20;i++) sim.step(.025,off,target==='player');
    assert.ok(!a.hornTime,'short burst with cooldown');
  }
  console.log('Blocked yield, alternate lane, player and traffic honks passed');
  a = setup();
  sim.player.s = 146.2;
  sim.player.speed = sim.player.vLong = 36;
  const crash = sim.step(1 / 60, off, true);
  assert.equal(crash.impact, 'crash');
  assert.ok(a.wreck && a.wreck.vs > 14 && sim.player.vLong < 30);
  console.log('Solo traffic impact, approach, horn, shared traffic and merge safety passed');

  // A server-first hit can arrive while the last traffic snapshot still overlaps.
  // The contact must apply once and only cool down the identified car.
  for (const sameCar of [true,false]) {
    const vehicle = setup();
    sim.serverContacts = true;
    Object.assign(sim.player,{s:146.4,speed:36,vLong:36});
    let predictions = 0;
    sim.onPreContact = () => predictions++;
    const kick = {ds:0,dl:0,dvs:-4,dvl:0,armS:0,armL:0,yaw:0};
    sim.queueContact(kick,undefined,sameCar ? vehicle.id : vehicle.id+1);
    const hit = sim.step(1/60,off,true,true);
    assert.equal(hit.impact,'crash');
    assert.equal(predictions,sameCar ? 0 : 1);
    if (!sameCar) {
      // An unrelated car's confirmation cannot consume this prediction.
      sim.queueContact({...kick,dvs:-10},undefined,vehicle.id+2);
      assert.equal(sim.step(1/60,off,true,true).impact,'crash');
    }
  }
  sim.serverContacts = false;
  sim.onPreContact = undefined;
  console.log('Server-first traffic impact and separate vehicle confirmations passed');

  // A long vehicle overlapping the entry gap must move before the auto can merge.
  const bus = setup();
  Object.assign(bus, { kind: 'shivneri_bus', halfL: 5.55, halfW: 1.16, lane: 0, targetLane: 0,
    pendingLane: 0, s: 531.9, lateral: lanes[0], speed: 0, cooldown: 5 });
  const auto = { ...bus, id: 134, kind: 'auto', halfL: 1.25, halfW: .61, lane: 4, targetLane: 4,
    pendingLane: 0, signalTimer: 0, s: 538.7, lateral: -19.2 };
  sim.agents.push(auto);
  for (let i = 0; i < 400; i++) sim.step(.025, off, false);
  assert.ok(bus.s > 550 && auto.targetLane === 0 && auto.s > 540, 'bridge entry jam');
  console.log('Bridge merge cleared');

} finally {
  await vite.close();
}

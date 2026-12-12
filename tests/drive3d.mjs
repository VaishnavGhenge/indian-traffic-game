// Run from the project root with node tests/drive3d.mjs.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
const random = Math.random;
try {
  const { Drive3DSim } = await vite.ssrLoadModule('/src/topdown/Drive3DSim.ts');
  const { rollTyres } = await vite.ssrLoadModule('/src/vehicles/VehicleLibrary.ts');
  const { TD_VEHICLE_SPECS } = await vite.ssrLoadModule('/src/topdown/TopDownTypes.ts');
  const gas = { throttle: true, brake: false, left: false, right: false, horn: false, dipper: false };

  for (const hz of [30, 60, 120]) {
    const wheel = { rotation: { x: 0 }, userData: { rollingRadius: 0.33 } };
    for (let i = 0; i < hz; i++) rollTyres({ wheels: [wheel] }, 27 / hz);
    assert.ok(Math.abs(wheel.rotation.x - (-27 / 0.33) % (2 * Math.PI)) < 1e-9);
    const sim = new Drive3DSim();
    sim.reset('light', true);
    sim.agents = [];
    const p = sim.player;
    p.speed = p.vLong = 25;
    const start = p.lateral;
    for (let i = 0; i < hz * 2; i++) {
      sim.step(1 / hz, { ...gas, right: i < hz * 0.8 }, true, true);
      if (i === 0) assert.ok(p.steeringAngle > 0 && p.heading > 0 && p.heading < 0.02);
    }
    assert.ok(Math.abs(p.heading) < 0.01);
    assert.ok(Math.abs(p.lateral - start - 3.7) < 0.5);
  }

  const brakingDistance = wet => {
    const sim = new Drive3DSim();
    sim.reset('light', true);
    sim.wet = wet;
    sim.agents = [];
    sim.player.speed = sim.player.vLong = 25;
    const start = sim.player.s;
    for (let i = 0; i < 300 && sim.player.speed > 0; i++) {
      sim.step(1/60, { ...gas, throttle: false, brake: true }, true, true);
    }
    assert.equal(sim.player.speed, 0);
    return sim.player.s - start;
  };
  assert.ok(brakingDistance(true) > brakingDistance(false) * 1.15);

  for (const difficulty of ['light', 'moderate', 'heavy']) {
    let seed = 723;
    Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const sim = new Drive3DSim();
    sim.reset(difficulty, true);
    assert.ok(sim.agents.some(a => a.direction === 1 && a.speed * 3.6 > 115));
    // Drive through each traffic zone without the UI's time or damage cutoffs.
    // This blind weave now causes real crashes, so allow for knocked-out traffic in the way.
    for (let i = 0; i < 9000 && sim.player.s < 3200; i++) {
      const phase = i % 300;
      sim.step(1 / 30, { ...gas, left: phase < 25, right: phase >= 150 && phase < 175 }, true);
      const vehicles = [sim.player, ...sim.agents];
      for (let j = 1; j < vehicles.length; j++) {
        const a = vehicles[j];
        for (let k = 0; k < j; k++) {
          const b = vehicles[k];
          // Knocked vehicles are loose bodies resolved by impulses; only controlled traffic must never overlap.
          if (a.wreck || b.wreck) continue;
          if (Math.abs(a.s - b.s) >= a.halfL + b.halfL) continue;
          assert.ok(Math.abs(a.lateral - b.lateral) >= a.halfW + b.halfW,
            `${difficulty} frame ${i}: ${a.kind} overlaps ${b.kind} at ${a.s}m`);
        }
      }
    }
    assert.ok(sim.player.s >= 3200, difficulty);
    console.log(difficulty, 'clear to finish');
  }

  // Free collisions: an isolated hit on one vehicle, with no other traffic.
  const crash = (kind, closingKmh) => {
    const sim = new Drive3DSim('swift');
    sim.reset('light', true);
    const p = sim.player;
    const victim = sim.agents.find(a => a.direction === 1);
    victim.kind = kind;
    victim.halfW = TD_VEHICLE_SPECS[kind].width / 2;
    victim.halfL = TD_VEHICLE_SPECS[kind].length / 2;
    sim.agents = [victim];
    p.s = 200;
    p.lateral = victim.lateral = -7.15;
    p.heading = victim.heading = 0;
    victim.s = p.s + p.halfL + victim.halfL + 0.3;
    victim.speed = victim.baseSpeed = 50 / 3.6;
    p.speed = p.vLong = victim.speed + closingKmh / 3.6;
    p.vLat = 0;
    const before = p.speed;
    let knocks = 0;
    let damage = 0;
    for (let i = 0; i < 6; i++) {
      const r = sim.step(1 / 60, { ...gas, throttle: false }, true);
      knocks += r.knocks;
      damage = Math.max(damage, r.damagePct);
    }
    return { sim, victim, lost: before - p.speed, knocks, damage };
  };

  const bike = crash('pulsar', 60);
  assert.equal(bike.knocks, 1, 'a bike hit at +60 km/h is knocked down');
  assert.ok(bike.victim.wreck && bike.victim.wreck.vs > 50 / 3.6 + 10, 'the bike is thrown forward');
  assert.ok(bike.lost < 5, `the car barely slows (${bike.lost.toFixed(1)} m/s)`);

  const bus = crash('shivneri_bus', 60);
  assert.equal(bus.knocks, 0, 'a 13.5 t coach shrugs off a hatchback');
  assert.ok(!bus.victim.wreck);
  assert.ok(bus.lost > 15, `the car stops hard against the coach (${bus.lost.toFixed(1)} m/s)`);
  assert.ok(bus.damage >= 30, `and takes heavy damage (${bus.damage}%)`);

  const tap = crash('creta', 8);
  assert.equal(tap.knocks, 0, 'an 8 km/h nudge is only a shove');

  // A knocked car comes to rest, rights itself and rejoins traffic.
  const car = crash('swift', 70);
  assert.equal(car.knocks, 1);
  car.sim.player.s = -500;
  for (let i = 0; i < 60 * 20 && car.victim.wreck; i++) car.sim.step(1 / 60, { ...gas, throttle: false }, false);
  assert.ok(!car.victim.wreck, 'the wreck recovers within 20 s');
  assert.equal(car.victim.heading, 0);

  // Work-zone props: cones cost nothing, barriers cost speed and a little body.
  {
    const sim = new Drive3DSim('swift');
    sim.reset('light', true);
    sim.agents = [];
    const p = sim.player;
    const cone = sim.props.find(x => x.kind === 'cone' && x.s > 1350);
    p.s = cone.s - p.halfL - cone.halfL - 0.4;
    p.lateral = cone.lat;
    p.heading = 0;
    p.speed = p.vLong = 100 / 3.6;
    const before = p.speed;
    let smashed = 0;
    for (let i = 0; i < 6; i++) smashed += sim.step(1 / 60, { ...gas, throttle: false }, true).smashed.cones;
    assert.equal(smashed, 1);
    assert.ok(cone.moving && cone.y > 0, 'the cone is thrown into the air');
    assert.ok(before - p.speed < 0.5, 'a cone barely slows a car');

    const barrier = sim.props.find(x => x.kind === 'barrier');
    const closedLaneLat = barrier.lat;
    p.s = barrier.s - p.halfL - barrier.halfL - 0.4;
    p.lateral = closedLaneLat;
    p.speed = p.vLong = 100 / 3.6;
    let damage = 0;
    let barriers = 0;
    for (let i = 0; i < 6; i++) {
      const r = sim.step(1 / 60, { ...gas, throttle: false }, true);
      barriers += r.smashed.barriers;
      damage = Math.max(damage, r.damagePct);
    }
    assert.equal(barriers, 1);
    assert.ok(100 / 3.6 - p.speed > 2 && damage > 0 && damage < 15, `barrier: lost ${(100 / 3.6 - p.speed).toFixed(1)} m/s, ${damage}%`);
    // The closed lane is no longer an invisible wall.
    for (let i = 0; i < 60; i++) sim.step(1 / 60, gas, true);
    assert.ok(Math.abs(p.lateral - closedLaneLat) < 0.3, 'the car carries on down the closed lane');
    for (let i = 0; i < 600; i++) sim.step(1 / 60, gas, false);
    assert.ok(sim.props.every(x => !x.moving), 'thrown props come to rest');
  }
  console.log('free collisions ok');

  // Reverse: hold brake at a standstill to engage R, steer to swing the tail, throttle to leave R.
  for (const ride of ['swift', 'pulsar']) {
    const sim = new Drive3DSim(ride);
    sim.reset('light', false);
    sim.agents = [];
    const p = sim.player;
    p.s = 300;
    const brake = { ...gas, throttle: false, brake: true };
    for (let i = 0; i < 10; i++) sim.step(1 / 60, brake, true);
    assert.ok(!p.reverse, 'a tap of the brake does not engage reverse');
    for (let i = 0; i < 240; i++) sim.step(1 / 60, brake, true);
    assert.ok(p.reverse && p.vLong < 0 && p.s < 300, `${ride} backs up (s ${p.s.toFixed(1)})`);
    const cap = ride === 'swift' ? 24 : 7;
    assert.ok(-p.vLong * 3.6 <= cap + 0.01 && -p.vLong * 3.6 > cap * 0.6, `${ride} reverse speed ${(-p.vLong * 3.6).toFixed(1)} km/h`);
    assert.equal(p.speed, 0, 'forward speed stays zero for traffic and scoring');
    if (ride === 'swift') {
      for (let i = 0; i < 30; i++) sim.step(1 / 60, { ...brake, right: true }, true);
      assert.ok(p.heading < -0.02, 'steering right in reverse swings the nose left');
    }
    for (let i = 0; i < 120 && p.reverse; i++) sim.step(1 / 60, gas, true);
    assert.ok(!p.reverse, 'throttle stops the car and leaves reverse');
    for (let i = 0; i < 60; i++) sim.step(1 / 60, gas, true);
    assert.ok(p.vLong > 3, 'and then it drives forward again');
  }
  console.log('reverse ok');
} finally {
  Math.random = random;
  await vite.close();
}

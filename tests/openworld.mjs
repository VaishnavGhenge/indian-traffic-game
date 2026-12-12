// Run from the project root with node tests/openworld.mjs.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { OpenWorldSim } = await vite.ssrLoadModule('/src/openworld/OpenWorldSim.ts');
  const { BLOCK, lotAt, signalFor } = await vite.ssrLoadModule('/src/openworld/CityMap.ts');
  const idle = { throttle: false, brake: false, handbrake: false, left: false, right: false };
  const gas = { ...idle, throttle: true };

  // Signals never show green both ways.
  for (let t = 0; t < 60; t += 0.25) {
    assert.ok(!(signalFor(2, 4, true, t) === 'green' && signalFor(2, 4, false, t) === 'green'));
  }

  // The city is deterministic.
  assert.deepEqual(lotAt(7, -3), lotAt(7, -3));

  // Traffic runs for two minutes: no NaN, cars turn at junctions, few stay stuck.
  const sim = new OpenWorldSim('swift');
  sim.reset('swift');
  assert.ok(sim.cars.length > 50, `spawned ${sim.cars.length}`);
  const startDir = new Map(sim.cars.map(c => [c.id, `${c.dirX},${c.dirZ}`]));
  let turned = 0;
  for (let i = 0; i < 60 * 120; i++) {
    sim.step(1 / 60, idle, true);
    for (const c of sim.cars) {
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z) && Number.isFinite(c.h), `car ${c.id} ${c.kind} NaN`);
      if (startDir.has(c.id) && startDir.get(c.id) !== `${c.dirX},${c.dirZ}`) { turned++; startDir.delete(c.id); }
    }
  }
  const moving = sim.cars.filter(c => !c.wreck && c.speed > 1).length;
  const wrecks = sim.cars.filter(c => c.wreck).length;
  console.log(`traffic: ${sim.cars.length} cars, ${moving} moving, ${turned} turned, ${wrecks} wrecks`);
  assert.ok(turned > 20, 'cars turn at junctions');
  assert.ok(wrecks < 6, 'traffic does not crash into itself on its own');

  // Player drives up the road, stays finite and reaches city speed.
  const drive = new OpenWorldSim('swift');
  drive.reset('swift');
  drive.cars = [];
  drive.trafficTarget = 0;
  const p = drive.player;
  for (let i = 0; i < 60 * 6; i++) drive.step(1 / 60, gas, true);
  assert.ok(p.u > 20 && p.z < 0, `accelerates north (u ${p.u.toFixed(1)}, z ${p.z.toFixed(1)})`);
  assert.ok(Math.abs(p.x - -5.8) < 1, 'holds its lane with no steering');

  // Turn right at speed and come out heading east without spinning.
  for (let i = 0; i < 60 * 1.2; i++) drive.step(1 / 60, { ...gas, right: true }, true);
  for (let i = 0; i < 60 * 2; i++) drive.step(1 / 60, gas, true);
  assert.ok(Math.abs(drive.player.r) < 1, 'yaw settles after the turn');

  // Drive straight into a building: stops and reports an impact.
  const wall = new OpenWorldSim('swift');
  wall.reset('swift');
  wall.cars = [];
  wall.trafficTarget = 0;
  const lot = lotAt(0, 0);
  const b = lot.buildings[0];
  const wp = wall.player;
  wp.x = b.x; wp.z = b.z + b.d / 2 + 12; wp.h = -Math.PI / 2; wp.u = 20;
  let impact = 0;
  for (let i = 0; i < 90; i++) impact = Math.max(impact, wall.step(1 / 60, gas, true).impact);
  assert.ok(impact > 10, `wall impact ${impact.toFixed(1)}`);
  assert.ok(wp.z > b.z + b.d / 2, 'the car stays outside the building');

  // Reverse: hold brake at a standstill.
  wp.u = 0; wp.x = -5.8; wp.z = 40; wp.h = -Math.PI / 2;
  for (let i = 0; i < 120; i++) wall.step(1 / 60, { ...idle, brake: true }, true);
  assert.ok(wp.reverse && wp.u < -1 && wp.z > 40, 'reverses');

  // Ram a scooter: it gets knocked.
  const ram = new OpenWorldSim('fortuner');
  ram.reset('fortuner');
  ram.trafficTarget = 0;
  ram.cars = ram.cars.slice(0, 0);
  ram.trafficTarget = 1;
  ram.step(1 / 60, idle, true);
  const victim = ram.cars[0];
  const rp = ram.player;
  victim.kind = 'activa'; victim.halfL = 0.93; victim.halfW = 0.36; victim.mass = 190;
  victim.x = rp.x + Math.cos(rp.h) * 8; victim.z = rp.z + Math.sin(rp.h) * 8; victim.h = rp.h; victim.speed = 0;
  victim.turn = null;
  // Same lane as the player, heading north toward junction (0, -1).
  victim.dirX = 0; victim.dirZ = -1; victim.nodeI = 0; victim.nodeJ = Math.floor(victim.z / 100);
  victim.along = victim.z; victim.lane = victim.laneTarget = 5.8; victim.blinker = 0;
  rp.u = 15;
  let knocks = 0;
  for (let i = 0; i < 60; i++) knocks += ram.step(1 / 60, gas, true).knocks;
  assert.ok(knocks >= 1 && victim.wreck, 'the scooter is knocked down');
  console.log('open world ok');
} finally {
  await vite.close();
}

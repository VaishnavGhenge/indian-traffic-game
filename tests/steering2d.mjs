import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const { Drive3DSim } = await vite.ssrLoadModule('/src/topdown/Drive3DSim.ts');
  const { TD_PLAYER_SPECS, TD_LANE_WIDTH } = await vite.ssrLoadModule('/src/topdown/TopDownTypes.ts');
  const gas = { throttle: true, brake: false, horn: false, dipper: false, left: false, right: false };
  function run(Sim, ride, hz, speed, hold, side, analog = false) {
    const sim = new Sim(ride);
    sim.reset('light', true);
    sim.agents = [];
    const p = sim.player;
    p.speed = p.vLong = speed / 3.6;
    const start = p.lateral;
    for (let i = 0; i < 2 * hz; i++) {
      const axis = i < Math.round(hz * hold) ? side : 0;
      const input = analog ? { ...gas, steerAxis: axis } : { ...gas, right: axis > 0, left: axis < 0 };
      sim.step(1 / hz, input, true, true);
    }
    assert.ok(Math.abs(p.heading) < 0.01, 'continued turning after release');
    return (p.lateral - start) * Math.sign(side);
  }
  for (const ride of Object.keys(TD_PLAYER_SPECS)) {
    for (const hz of [30, 60, 120]) {
      for (const speed of [54, 100, 140]) {
        for (const side of [-1, 1]) {
          const change = run(Drive2DSim, ride, hz, speed, 0.8, side);
          const reference = run(Drive3DSim, ride, hz, speed, 0.8, side);
          assert.ok(Math.abs(change - reference) < 0.1, ride + ' steering differs from 3D');
          assert.ok(Math.abs(change - TD_LANE_WIDTH) < 0.75, ride + ' lane change ' + change);
          const tap = run(Drive2DSim, ride, hz, speed, 0.15, side);
          assert.ok(tap > 0.08 && tap < 0.55, ride + ' correction ' + tap);
          const tilt = run(Drive2DSim, ride, hz, speed, 0.8, side * 0.4, true);
          assert.ok(tap < tilt && tilt < change, ride + ' analog steering');
        }
      }
    }
    console.log(ride, 'tap, lane change, release and tilt passed');
  }
} finally {
  await vite.close();
}

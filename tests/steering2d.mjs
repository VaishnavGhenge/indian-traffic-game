import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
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
  function checkCorrection(ride, hz, speed, side, braking) {
    const sim = new Drive2DSim(ride);
    sim.reset('light', true);
    sim.agents = [];
    const p = sim.player;
    p.speed = p.vLong = speed / 3.6;
    const turn = Math.round(hz * 0.55);
    let switchAt = 0;
    let peak = 0;
    let delay = 0;
    for (let i = 0; i < 2 * hz; i++) {
      const axis = i < turn ? side : i < 2 * turn ? -side : 0;
      const brake = braking && i >= turn && i < turn + 0.4 * hz;
      const result = sim.step(
        1 / hz,
        {
          ...gas,
          left: axis < 0,
          right: axis > 0,
          throttle: !brake,
          brake,
        },
        true,
        true,
      );
      assert.equal(result.impact, 'none');
      if (i === turn - 1) switchAt = p.lateral;
      const drift = (p.lateral - switchAt) * side;
      if (i >= turn && drift > peak) {
        peak = drift;
        delay = (i + 1 - turn) / hz;
      }
    }
    const label = [ride, hz, speed, side, braking].join('/');
    assert.ok(peak < 0.95, label + ' overshoot ' + peak);
    assert.ok(delay < 0.3, label + ' correction delay ' + delay);
    assert.ok((p.lateral - switchAt) * side < 0, label + ' failed to turn back');
    assert.ok(Math.abs(p.heading) < 0.01, label + ' did not straighten');
  }
  function checkStop(ride, hz, speed, throttle) {
    const sim = new Drive2DSim(ride);
    sim.reset('light', true);
    sim.agents = [];
    const p = sim.player;
    p.speed = p.vLong = speed / 3.6;
    const start = p.s;
    const pedals = { ...gas, brake: true, throttle };
    for (let i = 0; i < 3 * hz && p.speed > 0; i++) {
      const previous = p.speed;
      sim.step(1 / hz, pedals, true, true);
      assert.ok(p.speed < previous, ride + ' brake did not slow immediately');
    }
    assert.equal(p.speed, 0);
    const distance = p.s - start;
    const bounds = ride === 'f1' ? { 54: [4, 6], 100: [11, 16], 140: [18, 28] }[speed] : { 54: [5, 9], 100: [15, 24], 140: [27, 41] }[speed];
    assert.ok(distance > bounds[0] && distance < bounds[1], ride + ' stopping distance ' + distance);
    for (let i = 0; i < hz * (throttle ? 1 : 0.2); i++) sim.step(1 / hz, pedals, true, true);
    assert.equal(p.reverse, false);
    sim.step(1 / hz, gas, true, true);
    assert.ok(p.speed > 0);
    return distance;
  }
  for (const ride of Object.keys(TD_PLAYER_SPECS)) {
    for (const hz of [30, 60, 120]) {
      for (const speed of [54, 100, 140]) {
        const stop = checkStop(ride, hz, speed, false);
        assert.ok(Math.abs(stop - checkStop(ride, hz, speed, true)) < 0.01);
        for (const side of [-1, 1]) {
          checkCorrection(ride, hz, speed, side, true);
          checkCorrection(ride, hz, speed, side, false);
          // A Formula 1 car answers the wheel more sharply than anything with number plates.
          const direct = ride === 'f1' ? .45 : 0;
          const change = run(Drive2DSim, ride, hz, speed, 0.8, side);
          // A 0.72 s hold should already carry the car about one lane across.
          const quick = run(Drive2DSim, ride, hz, speed, 0.72, side);
          assert.ok(Math.abs(quick - TD_LANE_WIDTH) < .45 + direct, ride + ' slow steering response ' + quick);
          assert.ok(Math.abs(change - TD_LANE_WIDTH) < 0.75 + direct, ride + ' lane change ' + change);
          const tap = run(Drive2DSim, ride, hz, speed, 0.15, side);
          assert.ok(tap > 0.20 && tap < 0.55 + direct * .2, ride + ' correction ' + tap);
          const tilt = run(Drive2DSim, ride, hz, speed, 0.8, side * 0.4, true);
          assert.ok(tap < tilt && tilt < change, ride + ' analog steering');
        }
      }
    }
    console.log(ride, 'tap, lane change, countersteering, braking, release and tilt passed');
  }
} finally {
  await vite.close();
}

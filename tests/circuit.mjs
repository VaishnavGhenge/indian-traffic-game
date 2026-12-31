import assert from 'node:assert/strict';
import { createServer } from 'vite';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, logLevel: 'error' });
try {
  const load = name => vite.ssrLoadModule('/src/topdown/' + name + '.ts');
  const C = await load('Circuit'), { Drive2DSim } = await load('Drive2DSim'), { LapTimer, savedLap } = await load('LapTimer');
  const { CircuitRivals, PLAYER_SLOT, racingInput } = await load('CircuitRivals'), { gridPosition } = await load('RaceGrid');
  const { StartLights, lampsAt } = await load('CircuitHud'), { TD_PLAYER_SPECS } = await load('TopDownTypes');

  // The track joins up: position, heading and height carry on across the start of the lap.
  const a = C.trackAt(C.LAP - .01), b = C.trackAt(.01);
  assert(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < .1, 'the lap closes');
  assert(Math.abs(Math.atan2(Math.sin(a.psi - b.psi), Math.cos(a.psi - b.psi))) < .01, 'no kink where it closes');
  // Distance along the lap is real distance along the road.
  let length = 0;
  for (let s = 0; s < C.LAP; s += 2) { const p = C.trackAt(s), q = C.trackAt(s + 2); length += Math.hypot(p.x - q.x, p.z - q.z); }
  assert(Math.abs(length / C.LAP - 1) < .01, `lap ${C.LAP} m, measured ${length.toFixed(0)} m`);
  for (let s = 0; s < C.LAP; s += 5) {
    const [left, right] = C.walls(s), line = C.racingLine(s);
    assert(Math.abs(line - C.CENTRE) < C.HALF_WIDTH + C.KERB, 'the racing line stays on the track at ' + s);
    assert(left < C.CENTRE - C.HALF_WIDTH && right > C.CENTRE + C.HALF_WIDTH, 'walls stand outside the track at ' + s);
  }
  assert.equal(C.lapGap(10, C.LAP - 10), 20);
  assert(Math.abs(C.lapGap(3 * C.LAP + 5, 15) + 10) < 1e-6);

  const start = (ride, handling, laps, sky = 'clear') => {
    const sim = new Drive2DSim(ride);
    Object.assign(sim, { course: 'circuit', handling, laps, sky });
    sim.reset('heavy', false);
    return sim;
  };
  // Asking for heavy traffic still gives an empty track.
  assert.equal(start('swift', 'easy', 3).agents.length, 0);
  assert.equal(start('swift', 'easy', 3).roadLength, 3 * C.LAP + C.LINE_AT);

  // Every class of car can lap the circuit cleanly by following the line and its speeds.
  for (const [ride, handling, sky, top] of [['f1', 'easy', 'clear', 260], ['f1', 'hard', 'clear', 260], ['porsche', 'medium', 'rain', 170], ['swift', 'easy', 'night', 130]]) {
    const sim = start(ride, handling, 1, sky), timer = new LapTimer(ride + handling + sky, 1);
    let time = 0, hits = 0, off = 0;
    while (sim.player.s < sim.roadLength && time < 400) {
      if (sim.step(1 / 60, racingInput(sim), true).impact !== 'none') hits++;
      time += 1 / 60;
      if (sim.speedZone) off += 1 / 60;
      timer.update(sim.player.s, time);
    }
    const name = [ride, handling, sky].join('/');
    assert.equal(hits, 0, name + ' touches nothing');
    assert(off < 4, `${name} spends ${off.toFixed(1)} s off the track`);
    assert(sim.player.topSpeedKmh > top, `${name} reaches ${sim.player.topSpeedKmh.toFixed(0)} km/h`);
    assert.equal(timer.laps.length, 1, name + ' counts one lap');
    assert(Math.abs(timer.laps[0] - time * 1000) < 20, name + ' lap time is the race time');
    assert.equal(savedLap(name.replaceAll('/', '')).sectors.reduce((x, y) => x + y), timer.laps[0], 'sectors add up to the lap');
  }

  // The outer wall holds a car that never steers.
  const lost = start('f1', 'hard', 1);
  for (let t = 0; t < 40; t += 1 / 60) {
    lost.step(1 / 60, { throttle: true, brake: false, left: false, right: false, horn: false, dipper: false }, true);
    const [left, right] = C.walls(lost.player.s);
    assert(lost.player.lateral > left && lost.player.lateral < right, 'inside the walls at ' + lost.player.s);
  }

  // Two laps with a slower second one: colours, record and gap to the best.
  const timer = new LapTimer('timer', 2);
  for (let i = 1, t = 0; i <= 2 * 512; i++) {
    t += i > 512 ? .11 : .1;
    timer.update(C.LINE_AT + i * C.LAP / 512 + 1e-6, t);
    if (i === 512) assert.equal(timer.record, true);
  }
  assert.deepEqual(timer.colours, ['yellow', 'yellow', 'yellow']);
  assert(timer.delta > 4 && timer.delta < 6 && timer.laps[1] > timer.laps[0]);

  // A race: seven rivals from the same class leave the grid, stay on the track and finish close together.
  const sim = start('f1', 'medium', 1);
  Object.assign(sim.player, gridPosition(PLAYER_SLOT));
  const rivals = new CircuitRivals(sim);
  sim.solidRivals = true;
  assert.equal(rivals.size, 8);
  assert.equal(rivals.place(sim.player.s), PLAYER_SLOT + 1, 'grid order before the start');
  let time = 0;
  while (time < 200 && rivals.cars.some(c => c.racer.status === 'racing')) {
    rivals.step(sim, 1 / 60, time + 1 / 60);
    sim.step(1 / 60, racingInput(sim), true);
    time += 1 / 60;
    for (const { body, driver } of rivals.cars) assert(Math.abs(body.lateral - C.CENTRE) < C.HALF_WIDTH + C.KERB + 2, driver.name + ' stays on the track');
  }
  const times = rivals.cars.map(c => c.racer.timeMs);
  assert(times.every(Boolean), 'every rival finishes');
  assert(Math.max(...times) - Math.min(...times) < 20000, 'the field stays close: ' + times);
  assert(TD_PLAYER_SPECS.f1.maxSpeedKmh < sim.spec.maxSpeedKmh, 'Formula 1 runs longer gears here');

  // The lamps come on one at a time and go out at a moment that varies.
  const holds = new Set();
  for (let run = 0; run < 5; run++) {
    const lights = new StartLights(), seen = [];
    lights.begin();
    let t = 0;
    for (; lights.waiting; t += 1 / 60) { if (seen.at(-1) !== lights.lit) seen.push(lights.lit); lights.step(1 / 60); }
    assert.deepEqual(seen, [0, 1, 2, 3, 4, 5]);
    assert.equal(lights.lit, 0);
    holds.add(t.toFixed(2));
  }
  assert(holds.size > 1);
  assert.deepEqual([3000, 2400, 900, 100, 0].map(lampsAt), [0, 1, 4, 5, 0]);
  console.log('Circuit: closed lap, clean laps in four cars, walls, lap timer, eight-car race and start lights passed');
} finally {
  await vite.close();
}

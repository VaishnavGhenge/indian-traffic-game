import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
const random = Math.random;
try {
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const { TopDownSim } = await vite.ssrLoadModule('/src/topdown/TopDownSim.ts');
  const { TD_VEHICLE_SPECS: specs, TD_ROAD_LENGTH } = await vite.ssrLoadModule('/src/topdown/TopDownTypes.ts');
  const off = { throttle: false, brake: false, left: false, right: false, horn: false, dipper: false };
  const space = (a, b) => (specs[a.kind].length + specs[b.kind].length) / 2;
  for (const Sim of [Drive2DSim, TopDownSim]) {
    for (const hz of [20, 40, 60]) {
      let seed = 723;
      Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      const sim = new Sim();
      sim.reset('heavy', false);
      const [lead, tail, free] = sim.agents.filter(a => a.direction === -1 && !a.wrongSide);
      sim.agents = [tail, free, lead];
      Object.assign(lead, { s: 3050, lateral: 3, speed: 10, baseSpeed: 10 });
      Object.assign(tail, { s: 3090, lateral: 3.5, speed: 35, baseSpeed: 35 });
      Object.assign(free, { s: 3090, lateral: 8, speed: 35, baseSpeed: 35 });
      sim.player.s = 3040;
      for (let i = 0; i < 5 * hz; i++) {
        sim.step(1 / hz, off, Sim === Drive2DSim);
        assert.ok(tail.s - lead.s >= space(lead, tail), Sim.name + ' ran through leader at ' + lead.s);
      }
      assert.ok(free.s < lead.s && tail.speed <= 11);
      // Simultaneous wraps used to spawn every car at the same coordinate.
      for (const a of sim.agents) Object.assign(a, { s: -39.99, lateral: 5, speed: 20 });
      sim.step(1 / hz, off, false);
      const queue = sim.agents.slice().sort((a, b) => a.s - b.s);
      assert.ok(queue[0].s >= TD_ROAD_LENGTH - 50);
      for (let i = 1; i < queue.length; i++) {
        assert.ok(queue[i].s - queue[i - 1].s >= space(queue[i], queue[i - 1]));
      }
    }
    console.log(Sim.name, 'oncoming traffic, adjacent overtakes and wrap passed');
  }
} finally {
  Math.random = random;
  await vite.close();
}

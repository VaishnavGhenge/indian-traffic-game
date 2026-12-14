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
      // A stopped driver straddling the middle lane with two riders at the bumper.
      const jam = new Sim();
      jam.reset('heavy', false);
      const car = { s: 120, lateral: -7.15, halfL: 2, halfW: .94, speed: 0 };
      const riders = [-.65,.65].map((offset,i) => {
        const bike = jam.spawnAgent(i ? 'activa' : 'pulsar', 116.4, 1, car.lateral + offset, 1);
        return Object.assign(bike, {speed:0, cooldown:0});
      });
      jam.agents = [...riders];
      const local = Sim === Drive2DSim;
      if (local) Object.assign(jam.player, car);
      else jam.externalObstacles = [car];
      const clear = (a,b) => Math.abs(a.s-b.s) >= a.halfL+b.halfL ||
        Math.abs(a.lateral-b.lateral) >= a.halfW+b.halfW;
      for (let i=0;i<9*hz;i++) {
        jam.step(1/hz,off,local);
        for (const a of riders) {
          if (Math.abs(a.s-car.s)<2) assert.equal(Math.sign(a.lateral-car.lateral),a===riders[0] ? -1 : 1);
        }
        assert.ok(riders.every(a=>clear(a,car)) && clear(...riders), 'rider overlap');
      }
      assert.ok(riders.every(a=>a.s>car.s+4), 'riders queued behind a stopped car');
      // A boxed-in rider waits, then takes the one side that opens.
      const bike = jam.spawnAgent('pulsar',116.4,1,car.lateral,1);
      Object.assign(bike,{speed:0,cooldown:0});
      jam.agents = [bike];
      const side = offset => ({...car, s:116.4, lateral:car.lateral+offset});
      jam.externalObstacles = [car, side(-2), side(2)];
      for (let i=0;i<3*hz;i++) jam.step(1/hz,off,false);
      assert.equal(bike.lateral,car.lateral);
      jam.externalObstacles.pop();
      for (let i=0;i<9*hz;i++) {
        jam.step(1/hz,off,false);
        if (Math.abs(bike.s-car.s)<2) assert.ok(bike.lateral>car.lateral);
        assert.ok(jam.externalObstacles.every(o=>clear(bike,o)));
      }
      assert.ok(bike.s>car.s+4);
      // Autos need to begin turning while they still have room.
      const auto = jam.spawnAgent('auto',90,1,car.lateral,1);
      Object.assign(auto,{speed:12,baseSpeed:14,cooldown:2});
      jam.agents = [auto];
      jam.externalObstacles = [car];
      for (let i=0;i<12*hz;i++) {
        jam.step(1/hz,off,false);
        assert.ok(clear(auto,car));
      }
      assert.ok(auto.s>car.s+4,'auto stuck behind car');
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
    console.log(Sim.name, 'queue filtering, boxed-in rider, auto pass, oncoming traffic and wrap passed');
  }
} finally {
  Math.random = random;
  await vite.close();
}

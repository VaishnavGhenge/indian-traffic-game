// The 3D resolution governor against simulated devices. Run with `node tests/gl-governor.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { ResolutionGovernor } = await vite.ssrLoadModule('/src/topdown/gl/ResolutionGovernor.ts');
  /** Runs `seconds` on a device whose frame takes the longer of its CPU and GPU time (ms, GPU at scale 1), on a 60 Hz display. */
  const run = (g, seconds, cpu, gpu) => {
    const scales = [];
    let share = 0;
    for (let t = 0; t < seconds;) {
      const ms = Math.max(cpu, gpu * g.scale ** 2, 1000 / 60);
      // Vsync: a 25 ms frame alternates between one and two refreshes.
      const refreshes = ms * 60 / 1000;
      share += refreshes - Math.floor(refreshes);
      let shown = Math.floor(refreshes + 1e-9);
      if (share >= 1) { shown++; share--; }
      const dt = shown / 60;
      t += dt;
      if (g.push(dt)) scales.push(g.scale);
    }
    return scales;
  };

  const quick = new ResolutionGovernor(1.5, 2);
  run(quick, 60, 5, 2);
  assert.equal(quick.scale, 2, 'a fast device climbs to full resolution');
  assert.equal(quick.exhausted, false);

  const cpuBound = new ResolutionGovernor(1.5, 2);
  let low = 0, total = 0;
  for (let i = 0; i < 120; i++) { run(cpuBound, 1, 30, 3); total++; if (cpuBound.scale < 1.5) low++; }
  assert.ok(low / total < .15, `CPU-bound: ${low} of ${total} s spent at a pointless lower resolution`);
  assert.equal(cpuBound.exhausted, false, 'CPU-bound: shadows stay, dropping them would not help');

  const gpuBound = new ResolutionGovernor(1.5, 2);
  run(gpuBound, 60, 5, 20);
  assert.ok(gpuBound.scale < 1.1 && gpuBound.scale > .6, `GPU-bound: settles where it holds the frame rate, got ${gpuBound.scale}`);
  assert.equal(gpuBound.exhausted, false);

  const weak = new ResolutionGovernor(1.5, 2);
  run(weak, 60, 5, 90);
  assert.equal(weak.scale, .6, 'a very weak GPU ends at the lowest resolution');
  assert.equal(weak.exhausted, true, 'and then gives up shadows');
  console.log('governor: climbs when fast, cuts when the GPU is slow, leaves a CPU-bound picture sharp');
} finally {
  await vite.close();
}

// Frame pacing and physics steps on every common display rate.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const vite = await createServer({ server: { middlewareMode: true, hmr: false, watch: null, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { FramePacer, physicsSteps } = await vite.ssrLoadModule('/src/topdown/FramePacer.ts');
  function drive(hz, saver, work = 0) {
    const pacer = new FramePacer(() => saver), drawn = [];
    let now = 1000, seed = 7;
    for (let i = 0; i < hz * 5; i++) {
      const noise = ((seed = seed * 16807 % 2147483647) / 2147483647 - .5) * .4;
      if (pacer.due(now + noise)) {
        drawn.push(now);
        // Work longer than a refresh misses the following ones.
        now += Math.floor(work * hz / 1000) * 1000 / hz;
      }
      now += 1000 / hz;
    }
    const tail = drawn.slice(-60), gaps = tail.slice(1).map((t, i) => t - tail[i]);
    return { fps: 1000 * gaps.length / (tail.at(-1) - tail[0]), spread: Math.max(...gaps) - Math.min(...gaps) };
  }
  for (const [hz, desktop, phone] of [[60, 60, 60], [75, 75, 75], [90, 90, 90], [120, 120, 60], [144, 144, 72], [165, 165, 82.5], [240, 120, 60]]) {
    for (const [saver, want] of [[false, desktop], [true, phone]]) {
      const { fps, spread } = drive(hz, saver);
      assert(Math.abs(fps - want) < 1, `${hz} Hz ${saver ? 'phone' : 'desktop'} drew ${fps.toFixed(1)}, wanted ${want}`);
      assert(spread < .01, `${hz} Hz uneven by ${spread.toFixed(2)} ms`);
    }
  }
  // Too slow for 120, comfortable at 60: settle on an even 60.
  let i = 0;
  const pacer = new FramePacer(() => false);
  let now = 0;
  for (let k = 0; k < 900; k++) { if (pacer.due(now) && i++ % 3 === 0) now += 1000 / 120; now += 1000 / 120; }
  assert.equal(pacer.divisor, 2);

  for (const ms of [16.6, 16.667, 16.7, 16.8, 13.3, 11.1, 8.3, 6.9]) assert.equal(physicsSteps(ms / 1000), 1, ms + ' ms');
  assert.equal(physicsSteps(.0334), 2);
  assert.equal(physicsSteps(.1), 6);
  assert.equal(physicsSteps(0), 1);
  console.log('pacing even on 60 to 240 Hz, one physics step per 60 Hz frame');
} finally { await vite.close(); }

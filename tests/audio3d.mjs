// Start the local game server, then run node tests/audio3d.mjs [origin].
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.goto(new URL('/credits.html', process.argv[2] ?? 'http://127.0.0.1:5173').href);
  const stats = await page.evaluate(async () => {
    const { DriveMix } = await import('/src/audio/DriveMix.ts');
    const { TD_PLAYER_SPECS } = await import('/src/topdown/TopDownTypes.ts');
    const results = [];
    const sr = 32000;
    for (const rideId of Object.keys(TD_PLAYER_SPECS)) {
      const ctx = new OfflineAudioContext(2, sr * 4, sr);
      const mix = new DriveMix(ctx, ctx.createBuffer(1, sr * 3, sr));
      await mix.ready;
      if (mix.samples.size !== 5) throw Error('Missing recorded engine loops');
      const limit = TD_PLAYER_SPECS[rideId].gearTopKmh[0];
      const run = (gear, throttle) => {
        mix.update({ s: 100, speed: gear ? limit / 3.6 : 0, gear: gear || 1, rideId,
          lateral: -7.15, shiftTimer: 0 }, [], throttle, 0, false, false, false, 0, null);
      };
      const pitch = [];
      run(0, false);
      for (const [time, gear, throttle] of [[.5,1,true],[1.5,2,true],[2.5,2,false],[3.5,0,false]]) {
        ctx.suspend(time).then(() => {
          pitch.push(mix.fundamental.frequency.value);
          if (gear) run(gear, throttle);
          else mix.stop();
          ctx.resume();
        });
      }
      const rendered = await ctx.startRendering();
      const data = rendered.getChannelData(0);
      const rms = (a,b) => Math.sqrt(data.slice(a*sr,b*sr).reduce((sum,v) => sum+v*v,0)/((b-a)*sr));
      results.push({ rideId, peak: data.reduce((max,v) => Math.max(max,Math.abs(v)),0),
        throttle: rms(.85,1.4), lift: rms(2.8,3.4), stopped: rms(3.9,4), pitch });
    }
    const { SoundEngine } = await import('/src/audio/SoundEngine.ts');
    // Verify reverse gear revs the engine (instead of staying at idle)
    const revCtx = new OfflineAudioContext(2, sr * 2, sr);
    const revMix = new DriveMix(revCtx, revCtx.createBuffer(1, sr * 3, sr));
    await revMix.ready;
    revMix.update({ s: 100, speed: 0, vLong: 0, reverse: true, gear: 1, rideId: 'swift',
      lateral: -7.15, shiftTimer: 0 }, [], false, 0, false, false, false, 0, null);
    let revPitchIdle = 0;
    let revPitchMoving = 0;
    revCtx.suspend(0.4).then(() => {
      revPitchIdle = revMix.fundamental.frequency.value;
      revMix.update({ s: 95, speed: 0, vLong: -5.5, reverse: true, gear: 1, rideId: 'swift',
        lateral: -7.15, shiftTimer: 0 }, [], true, 0, false, false, false, 0, null);
      revCtx.resume();
    });
    revCtx.suspend(1.2).then(() => {
      revPitchMoving = revMix.fundamental.frequency.value;
      revMix.stop();
      revCtx.resume();
    });
    const revBuf = await revCtx.startRendering();
    const revData = revBuf.getChannelData(0);
    const revPeak = revData.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

    // Verify all upgraded SoundEngine SFX render cleanly without clipping
    const sfxCtx = new OfflineAudioContext(2, sr * 3, sr);
    const sfx = new SoundEngine();
    sfx.init(sfxCtx, true);
    sfx.setVehicleProfile('rally');
    sfx.setHorn(true);
    sfxCtx.suspend(0.25).then(() => { sfx.setHorn(false); sfx.playPassWhoosh(true, -0.5, 1.2); sfxCtx.resume(); });
    sfxCtx.suspend(0.75).then(() => { sfx.playBoost(); sfx.playChime(1.2); sfxCtx.resume(); });
    sfxCtx.suspend(1.35).then(() => { sfx.playKnock(true, 0.3); sfx.playKnock(false, -0.3); sfxCtx.resume(); });
    sfxCtx.suspend(1.85).then(() => { sfx.playCrash(1.0, 0.4); sfx.playTakedown(0.4); sfxCtx.resume(); });
    sfxCtx.suspend(2.45).then(() => { sfx.playScrape(0.8, -0.4); sfx.playCameraFlash(); sfxCtx.resume(); });
    const sfxBuf = await sfxCtx.startRendering();
    const sfxData = sfxBuf.getChannelData(0);
    const sfxPeak = sfxData.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const sfxRms = Math.sqrt(sfxData.reduce((s, v) => s + v * v, 0) / sfxData.length);

    return { results, revPitchIdle, revPitchMoving, revPeak, sfxPeak, sfxRms };
  });
  assert.equal(stats.results.length, 5);
  for (const row of stats.results) {
    assert.ok(row.peak < 1 && row.throttle > row.lift && row.lift > .001, row.rideId);
    assert.ok(row.pitch[1] > row.pitch[2] && row.pitch[2] > row.pitch[0], row.rideId);
    assert.ok(row.stopped < .0001, row.rideId);
    console.log(row.rideId, 'shift, lift, headroom and stop passed');
  }
  assert.ok(stats.revPitchMoving > stats.revPitchIdle * 1.5 && stats.revPeak < 1, 'reverse audio climbs in pitch');
  assert.ok(stats.sfxRms > 0.01 && stats.sfxPeak <= 1.0, `SFX headroom ok (peak ${stats.sfxPeak.toFixed(3)}, rms ${stats.sfxRms.toFixed(3)})`);
  console.log('reverse and SFX headroom passed');
} finally {
  await browser.close();
}

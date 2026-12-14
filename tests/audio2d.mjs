import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:'chrome'});
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0]);
  const results = await page.evaluate(async capture => {
    const {SoundEngine} = await import('/src/audio/SoundEngine.ts');
    const {TD_PLAYER_SPECS} = await import('/src/topdown/TopDownTypes.ts');
    const tracks = [];
    const sr = 32000;
    for (const [ride,spec] of Object.entries(TD_PLAYER_SPECS)) {
      const ctx = new OfflineAudioContext(1,sr*7,sr);
      const sound = new SoundEngine();
      sound.init(ctx);
      sound.setRide(ride);
      const engine = sound.engine;
      await engine.ready;
      if (!engine.loop) throw Error('Missing recording for '+ride);
      const rates = [];
      for (let frame=0;frame<350;frame++) {
        const t = frame/50;
        const tick = () => {
          const gear = t<2.4 || t>=5.8 ? 1 : 2;
          const speed = t<.5 ? 0 : t<2.4 ? (t-.5)/1.9*spec.gearTopKmh[0] :
            t<4 ? spec.gearTopKmh[0]+(t-2.4)/1.6*(spec.gearTopKmh[1]*.83-spec.gearTopKmh[0]) :
            spec.gearTopKmh[1]*.83*Math.max(0,1-Math.max(0,t-5.2)*.85);
          if (frame===118 || frame===129) rates.push(engine.loop.playbackRate.value);
          if (t<6.5) sound.updateEngine(speed/spec.gearTopKmh[gear-1],speed,gear,t>=.5&&t<5.2,t>=2.4&&t<2.5,0);
          else if (frame===325) sound.stopEngine();
        };
        if (!frame) tick();
        else ctx.suspend(t).then(()=>{tick();ctx.resume()});
      }
      const data = (await ctx.startRendering()).getChannelData(0);
      const rms = (a,b) => Math.sqrt(data.slice(a*sr,b*sr).reduce((s,x)=>s+x*x,0)/((b-a)*sr));
      const stats = {idle:rms(.2,.45), pull:rms(1.6,2.35), cruise:rms(4.8,5.18), lift:rms(5.45,5.75),
        stopped:rms(6.85,7), peak:data.reduce((v,x)=>Math.max(v,Math.abs(x)),0)};
      tracks.push({ride,stats,rates,pcm:capture?Array.from(data,v=>Math.round(v*32767)):[]});
    }
    return tracks;
  }, Boolean(process.env.CAPTURE_AUDIO));
  await page.route('**/audio/drive/petrol.wav', route=>route.abort());
  const fallback = await page.evaluate(async () => {
    const {SoundEngine} = await import('/src/audio/SoundEngine.ts');
    const ctx = new OfflineAudioContext(1,32000,32000);
    const sound = new SoundEngine();
    sound.init(ctx);
    sound.setRide('swift');
    await sound.engine.ready;
    sound.updateEngine(.65,27,1,true,false,0);
    const data = (await ctx.startRendering()).getChannelData(0);
    return !sound.engine.loop && data.some(x=>Math.abs(x)>.02);
  });
  assert.ok(fallback, 'Missing recordings should retain the synthesized engine');
  const pcm = [];
  for(const {ride,stats,rates,pcm:track} of results) {
    const {idle,pull,cruise,lift,stopped,peak}=stats;
    console.log(ride,Object.values(stats).map(n=>n.toFixed(4)),rates);
    assert.ok(peak<.98 && pull>.02 && pull>idle*1.5 && cruise<pull && lift<cruise && stopped<.001);
    assert.ok(rates[1]<rates[0]*.9 && rates[1]>rates[0]*.55);
    if(track.length) pcm.push(Buffer.from(Int16Array.from(track).buffer));
  }
  if (pcm.length) {
    const data=Buffer.concat(pcm);
    const head=Buffer.alloc(44);
    head.write('RIFF');head.writeUInt32LE(data.length+36,4);head.write('WAVEfmt ',8);
    head.writeUInt32LE(16,16);head.writeUInt16LE(1,20);head.writeUInt16LE(1,22);
    head.writeUInt32LE(32000,24);head.writeUInt32LE(64000,28);
    head.writeUInt16LE(2,32);head.writeUInt16LE(16,34);
    head.write('data',36);head.writeUInt32LE(data.length,40);
    writeFileSync(process.env.CAPTURE_AUDIO,Buffer.concat([head,data]));
  }
} finally {
  await browser?.close();
  await server.close();
}

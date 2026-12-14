import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright-core';
const server = await createServer({server:{host:'127.0.0.1',port:0}});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:'chrome'});
  const p = await browser.newPage();
  await p.goto(server.resolvedUrls.local[0]+'credits.html');
  const rms = await p.evaluate(async()=>{
    const {SoundEngine}=await import('/src/audio/SoundEngine.ts');
    const sr=24000, ctx=new OfflineAudioContext(2,sr*8,sr);
    const sound=new SoundEngine();
    sound.init(ctx);
    sound.updateRoad(false,false,30,0,0);
    for(const [t,fn] of [
      [1,()=>sound.updateRoad(false,false,30,0,6)],
      [2,()=>sound.updateRoad(true,true,35,0,0)],
      [3,()=>sound.updateRoad(true,true,42,1,0)],
      [4.1,()=>sound.updateRoad(true,true,35,0,0)],
      [6,()=>sound.playCrash(.8,.45)],
      [7,()=>sound.stopEngine()],
    ]) ctx.suspend(t).then(()=>{fn();ctx.resume()});
    const channel=(await ctx.startRendering()).getChannelData(0);
    return Array.from({length:8},(_,i)=>{
      const a=channel.slice((i+(i===6 ? .01 : .24))*sr,(i+.84)*sr);
      return Math.sqrt(a.reduce((sum,x)=>sum+x*x,0)/a.length);
    });
  });
  const levels = await p.evaluate(async()=>{
    const {SoundEngine}=await import('/src/audio/SoundEngine.ts');
    const sr=24000, ctx=new OfflineAudioContext(2,sr*3,sr);
    const sound=new SoundEngine();
    sound.init(ctx);
    sound.updateRoad(false,false,0,0,0);
    for(const [time,side] of [[.25,-5],[.85,5],[2.2,5]]) {
      ctx.suspend(time).then(()=>{sound.trafficHorn('swift',side,8);ctx.resume()});
    }
    const audio=await ctx.startRendering();
    return [.3,.9,2.25].map(t=>[0,1].map(c=>{
      const block=audio.getChannelData(c).slice(t*sr,(t+.1)*sr);
      return Math.sqrt(block.reduce((sum,x)=>sum+x*x,0)/block.length);
    }));
  });
  assert.ok(levels[0][0]>levels[0][1]*2 && levels[2][1]>levels[2][0]*2);
  assert.ok(Math.max(...levels[1])<levels[0][0]*.25,'nearby horns should be rate limited');
  console.log('Directional traffic horns and spacing passed');
  console.log('Road audio RMS',rms.map(x=>x.toFixed(5)));
  assert.ok(rms.every(Number.isFinite));
  assert.ok(rms[1]>rms[0]*2 && rms[2]>rms[0]*2 && rms[3]>rms[2] && rms[4]>rms[2] && rms[6]>rms[2] && rms[7]<.001);
}finally{await browser?.close();await server.close()}

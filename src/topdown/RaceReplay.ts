import type { TopDownSim } from './TopDownSim';
import type { Racer } from './LanProtocol';

type Frame = Pick<TopDownSim, 'player' | 'agents' | 'sparks' | 'skids' | 'damage'> & {
  time: number;
  racers: Racer[];
};

function interpolate<T extends {s:number; lateral:number; heading:number}>(a:T, b:T | undefined, t:number): T {
  if (!b || Math.abs(b.s - a.s) > 12) return a;
  return { ...a, s:a.s+(b.s-a.s)*t, lateral:a.lateral+(b.lateral-a.lateral)*t,
    heading:a.heading+(b.heading-a.heading)*t };
}

/** Four seconds of nearby world state. Playback never steps physics or sends poses. */
export class RaceReplay {
  private frames: Frame[] = [];
  private impact: Frame[] = [];
  private clip: Frame[] = [];
  private start = 0;
  private index = 0;

  capture(sim: TopDownSim, racers: Racer[], time: number, crash = false) {
    if (!crash && sim.player.s < sim.roadLength && time - (this.frames.at(-1)?.time ?? -1) < .045) return;
    const frame: Frame = {
      time, player: {...sim.player}, damage: sim.damage,
      agents: sim.agents.filter(a => Math.abs(a.s-sim.player.s)<90).map(a=>({...a})),
      sparks: sim.sparks.map(s=>({...s})), skids: sim.skids.slice(-60).map(s=>({...s})),
      racers: racers.filter(r=>r.status === 'racing').map(r=>({...r, pose:r.pose && {...r.pose}})),
    };
    this.frames.push(frame);
    while (time-this.frames[0].time > 4 || this.frames.length > 96) this.frames.shift();
    if (crash) this.impact = this.frames.slice();
  }

  get hasCrash() { return this.impact.length > 1; }
  get available() { return this.frames.length > 1; }
  play(now: number, finish = false) {
    this.clip = !finish && this.hasCrash ? this.impact : this.frames;
    this.start = now;
    this.index = 0;
  }
  sample(sim: TopDownSim, now: number) {
    const time = this.clip[0].time + (now-this.start)/2000;
    if (time > this.clip.at(-1)!.time + .35) return;
    while (this.clip[this.index+1]?.time <= time) this.index++;
    const a = this.clip[this.index], b = this.clip[this.index+1] ?? a;
    const t = a === b ? 0 : (time-a.time)/(b.time-a.time);
    const next = new Map(b.agents.map(agent=>[agent.id,agent]));
    const scene: TopDownSim = Object.assign(Object.create(sim), a, {
      player: interpolate(a.player,b.player,t),
      agents: a.agents.map(agent=>interpolate(agent,next.get(agent.id),t)),
    });
    const racers = a.racers.map(r=>({...r, pose:r.pose && interpolate(r.pose,b.racers.find(p=>p.number===r.number)?.pose,t)}));
    return { scene, racers, time };
  }
}

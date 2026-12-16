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
  private best: Frame[] = [];
  private priority = 0;
  private until = 0;
  highlight = '';

  mark(label: string, priority: number, time: number) {
    if (priority < this.priority || (priority === this.priority && time < this.until)) return;
    this.priority = priority;
    this.highlight = label;
    this.until = time + .85;
    this.best = this.frames.filter(f => f.time >= time - 3);
  }

  private start = 0;
  private index = 0;

  capture(sim: TopDownSim, racers: Racer[], time: number, crash = false) {
    if (!crash && sim.player.s < sim.roadLength && time - (this.frames.at(-1)?.time ?? -1) < .05) return;
    const pS = sim.player.s;
    const nearbyAgents: TopDownSim['agents'] = [];
    for (let i = 0; i < sim.agents.length; i++) {
      const a = sim.agents[i];
      if (Math.abs(a.s - pS) < 90) nearbyAgents.push({ ...a });
    }
    const sparks: TopDownSim['sparks'] = [];
    for (let i = 0; i < sim.sparks.length; i++) sparks.push({ ...sim.sparks[i] });
    const skidsStart = Math.max(0, sim.skids.length - 60);
    const skids: TopDownSim['skids'] = [];
    for (let i = skidsStart; i < sim.skids.length; i++) skids.push({ ...sim.skids[i] });
    const racing: Racer[] = [];
    for (let i = 0; i < racers.length; i++) {
      const r = racers[i];
      if (r.status === 'racing') racing.push({ ...r, pose: r.pose && { ...r.pose } });
    }
    const frame: Frame = {
      time, player: { ...sim.player }, damage: sim.damage,
      agents: nearbyAgents, sparks, skids, racers: racing,
    };
    this.frames.push(frame);
    if (this.highlight && time <= this.until) this.best.push(frame);
    let drop = 0;
    while (drop < this.frames.length && (time - this.frames[drop].time > 4 || this.frames.length - drop > 96)) drop++;
    if (drop > 0) this.frames.splice(0, drop);
    if (crash) this.impact = this.frames.slice();
  }

  get hasCrash() { return this.impact.length > 1; }
  get available() { return this.frames.length > 1; }
  play(now: number, finish = false, highlight = false) {
    this.clip = highlight && this.best.length > 1 ? this.best : !finish && this.hasCrash ? this.impact : this.frames;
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

import { PHOTO_LIMIT_MS } from './Highlights';
import type { Racer, RoomView } from './LanProtocol';
import type { TDPlayer, TDAgent } from './TopDownSim';

export function preciseTime(ms: number) {
  return Math.floor(ms/60000) + ':' + ((ms%60000)/1000).toFixed(3).padStart(6,'0');
}

export function finishMargin(racers: Racer[]) {
  const first = racers.find(r=>r.place===1), second = racers.find(r=>r.place===2);
  if (first?.timeMs === undefined || second?.timeMs === undefined) return '';
  const ms = second.timeMs - first.timeMs;
  return (ms <= PHOTO_LIMIT_MS ? ' · Photo finish ' : ' · Margin ') + (ms/1000).toFixed(3) + 's';
}

export class RaceDirector {
  private passed = new Set<number>();
  private alongside = new Map<number,number>();
  private lastImpact = -10;
  private previousRank = 0;
  private lastAlert = -10;
  private sector = 0;
  private lastSplit = 0;
  private nextCheck = 0;

  /** Without splits the race has its own sector times, as on the circuit. */
  constructor(splits = true) { if (!splits) { this.sector = 2; this.lastAlert = 0; } }

  // Require a complete, clean pass at speed. Oscillating beside one car
  // or overtaking a recycled vehicle cannot repeatedly earn boost.
  reward(p: TDPlayer, agents: TDAgent[], time: number, hit: boolean, near: boolean) {
    if (hit) {
      this.lastImpact = time;
      this.alongside.clear();
    }
    if (p.reverse || p.vLong<12 || time-this.lastImpact<1.5 || p.lateral < -12.9 || p.lateral > -2.78) {
      this.alongside.clear();
      return false;
    }
    let pass = false;
    for (const a of agents) {
      const gap = a.s-p.s;
      if (gap>14 || gap < -18 || a.direction<0 || a.parked || a.incident || a.wreck || a.speed<2 || this.passed.has(a.id)) continue;
      const separation = Math.abs(a.lateral-p.lateral)-a.halfW-p.halfW;
      const length = a.halfL+p.halfL;
      if (separation>3.5 || p.vLong<a.speed+1) continue;
      if (gap>length) this.alongside.set(a.id,time);
      if (gap < -length && time-(this.alongside.get(a.id) ?? -10)<4) {
        this.passed.add(a.id);
        this.alongside.delete(a.id);
        pass = true;
      }
    }
    if (pass || near) p.boostTimer = Math.min(7.5,p.boostTimer+(near?1.2:.8));
    return pass;
  }

  // Keep commentary brief, leaving collision and reward messages priority.
  alert(p: TDPlayer, time: number, length: number, peers: Racer[], room?: RoomView) {
    if (time<this.nextCheck || time<1) return;
    this.nextCheck=time+.2;
    const active = peers.filter(r=>r.status==='racing' && r.pose);
    const rank = 1 + peers.filter(r=>r.place || (r.status==='racing' && (r.pose?.s ?? 0)>p.s)).length;
    const previous = this.previousRank;
    this.previousRank=rank;
    if (this.sector<2 && p.s >= length*(this.sector+1)/3) {
      const sector=this.sector++;
      const split=time-this.lastSplit;
      this.lastSplit=time;
      this.lastAlert=time;
      const best = Math.min(...(room?.racers ?? []).filter(r=>r.number!==room?.number).map(r=>r.sectors?.[sector] ?? Infinity));
      return 'SECTOR '+(sector+1)+' · '+split.toFixed(2)+'s'+(split*1000<best && room?' · FASTEST SO FAR':'');
    }
    if (time-this.lastAlert<4 || !peers.length) return;
    if (previous && rank!==previous) {
      this.lastAlert=time;
      return (rank===1?'LEADING':rank<previous?'UP TO P'+rank:'DOWN TO P'+rank);
    }
    const rival=active.find(r=>r.pose!.s<p.s-2 && r.pose!.s>p.s-22 && r.pose!.speed>p.speed+4);
    if (rival && time-this.lastAlert>9) {
      this.lastAlert=time;
      return rival.name+' CLOSING · '+Math.round(p.s-rival.pose!.s)+' m';
    }
  }
}

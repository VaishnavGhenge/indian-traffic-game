import type { Racer, SeriesStanding } from '../src/topdown/LanProtocol';

// Interpolate within a recent pair of server observations only. A stale
// connection must never receive credit for an entire missing interval.
export function crossingTime(prevS: number, s: number, line: number, prevAt: number, now: number) {
  if (s<=prevS || prevS>=line || s<line || now-prevAt>250) return now;
  return Math.round(prevAt+(now-prevAt)*(line-prevS)/(s-prevS));
}

export function orderFinishers(racers: Racer[]) {
  const finished = racers.filter(r=>r.timeMs !== undefined).sort((a,b)=>a.timeMs!-b.timeMs! ||
    (a.place ?? Infinity)-(b.place ?? Infinity));
  finished.forEach((r,i)=>r.place=i+1);
}

const points = [25,18,15,12,10,8,6,4];

export class Series {
  heat = 0;
  completed = false;
  standings: SeriesStanding[] = [];

  start() {
    if (this.completed) {
      this.heat = 0;
      this.standings = [];
      this.completed = false;
    }
    this.heat++;
  }

  score(racers: Racer[]) {
    for (const racer of racers) {
      if (!racer.entrant) continue;
      let row = this.standings.find(r=>r.entrant===racer.entrant);
      if (!row) {
        row = { entrant:racer.entrant, name:racer.name, points:0, wins:0, time:0, finishes:0 };
        this.standings.push(row);
      }
      row.name = racer.name;
      if (!racer.place || racer.timeMs === undefined) continue;
      row.points += points[racer.place-1] ?? 0;
      row.wins += Number(racer.place===1);
      row.time += racer.timeMs;
      row.finishes++;
    }
    this.standings.sort((a,b)=>b.points-a.points || b.wins-a.wins || b.finishes-a.finishes || a.time-b.time);
    this.completed = this.heat === 3;
  }
}

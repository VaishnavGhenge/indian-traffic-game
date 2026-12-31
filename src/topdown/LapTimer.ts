import { LAP, LINE_AT } from './Circuit';

const STEP = 25;
const POINTS = Math.floor(LAP / STEP);
const KEY = 'rush-laps-v1';
export interface BestLap { ms: number; sectors: number[]; trace: number[] }
/** purple: fastest of anyone in this race and the player's best. green: the player's best. yellow: slower. */
export type SectorColour = 'purple' | 'green' | 'yellow';

function load(): Record<string, BestLap> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    const ok = ([, b]: [string, unknown]) => { const v = b as BestLap; return v && Number.isFinite(v.ms) && Array.isArray(v.sectors) && v.sectors.length === 3 && Array.isArray(v.trace); };
    return Object.fromEntries(Object.entries(saved ?? {}).filter(ok)) as Record<string, BestLap>;
  } catch { return {}; }
}
export const savedLap = (key: string): BestLap | undefined => load()[key];

/** Laps, sectors and the live gap to the best lap, from the car's distance alone. */
export class LapTimer {
  /** Laps completed. */
  done = 0;
  laps: number[] = [];
  sectors: number[] = [];
  colours: SectorColour[] = [];
  /** Seconds ahead (negative) or behind the best lap at the last timing point. */
  delta?: number;
  best?: BestLap;
  /** The player set a new saved best in this race. */
  record = false;
  private start = 0;
  private trace: number[] = [];
  private lastS = 0;
  private lastAt = 0;
  private readonly fastest = [Infinity, Infinity, Infinity];

  constructor(readonly key: string, readonly total: number) {
    this.best = savedLap(key);
    this.best?.sectors.forEach((ms, i) => { this.fastest[i] = ms; });
  }

  get lap() { return Math.min(this.total, this.done + 1); }
  /** Seconds since this lap began. */
  current(elapsed: number) { return Math.max(0, elapsed - this.start); }
  get last() { return this.laps[this.laps.length - 1]; }
  get fastestLap() { return this.laps.length ? Math.min(...this.laps) : undefined; }

  /** Call after every physics step. Returns the lap that just ended, in ms. */
  update(s: number, elapsed: number): number | undefined {
    const from = this.lastS, t0 = this.lastAt;
    this.lastS = s; this.lastAt = elapsed;
    if (s <= from) return;
    const when = (at: number) => t0 + (elapsed - t0) * Math.max(0, Math.min(1, (at - from) / (s - from)));
    const base = LINE_AT + this.done * LAP;
    while (this.trace.length < POINTS && s >= base + (this.trace.length + 1) * STEP) {
      const i = this.trace.length, t = when(base + (i + 1) * STEP) - this.start;
      this.trace.push(Math.round(t * 1000) / 1000);
      if (this.best?.trace[i] !== undefined) this.delta = t - this.best.trace[i];
    }
    const sector = this.sectors.length;
    if (sector < 3 && s >= base + (sector + 1) * LAP / 3) {
      const at = when(base + (sector + 1) * LAP / 3) - this.start;
      const ms = Math.round(at * 1000) - this.sectors.reduce((a, b) => a + b, 0);
      if (!sector) this.colours = [];
      this.sectors.push(ms);
      this.colours.push(ms <= this.fastest[sector] ? 'purple' : ms <= (this.best?.sectors[sector] ?? Infinity) ? 'green' : 'yellow');
      this.fastest[sector] = Math.min(this.fastest[sector], ms);
      if (sector === 2) return this.finishLap(base + LAP, when);
    }
  }

  private finishLap(line: number, when: (s: number) => number) {
    const at = when(line), ms = Math.round((at - this.start) * 1000);
    this.laps.push(ms);
    if (!this.best || ms < this.best.ms) {
      this.best = { ms, sectors: this.sectors, trace: this.trace };
      this.record = true;
      try { localStorage.setItem(KEY, JSON.stringify({ ...load(), [this.key]: this.best })); } catch { /* This race only. */ }
    }
    this.start = at;
    this.done++;
    this.sectors = [];
    this.trace = [];
    return ms;
  }
}

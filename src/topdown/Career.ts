import { completeEvent, newProgress, type Progress } from './Championship';
import type { TDPlayer } from './TopDownSim';
import { TD_PLAYER_SPECS, type TDPlayerRideId, type TDPlayerSpec } from './TopDownTypes';
import type { Racer } from './LanProtocol';

export const specials: Record<string, TDPlayerSpec> = {
  comet: { ...TD_PLAYER_SPECS.swift, name: 'Nano Comet', kind: 'nano', paint: '#ff833e',
    massKg: 665, wheelbase: 2.23, tireGrip: 1.18, engineAccel: 8.6, maxSpeedKmh: 176, gearTopKmh: [46,84,124,153,176] },
  apex: { ...TD_PLAYER_SPECS.creta, name: 'Creta Apex', paint: '#a3ef53', drivetrain: 'awd',
    maxSpeedKmh: 205, engineAccel: 9.1, tireGrip: 1.23, brakeDecel: 12.6, gearTopKmh: [49,90,126,165,189,205] },
};
export const prices: Record<string, number> = { comet: 450, apex: 950 };
export const upgrades = { engine: 'Engine', tyres: 'Tyres', brakes: 'Brakes' };
export type Upgrade = keyof typeof upgrades;
type Result = { time: number; score: number; car: string };
type Board = { rows: Result[]; trace: number[]; ride: TDPlayerRideId; kind: TDPlayerSpec['kind'] };
type Profile = { progress: Progress; credits: number; owned: string[]; levels: Record<string, number>; boards: Record<string, Board> };
const storageKey = 'traffic-rush.career.v1';

export class Career {
  data: Profile = { progress: newProgress(), credits: 0, owned: [], levels: {}, boards: {} };
  persistent = true;
  private samples: number[] = [];

  constructor() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && typeof saved === 'object' && !Array.isArray(saved) &&
            Number.isSafeInteger(saved.credits) && saved.credits >= 0 &&
            Array.isArray(saved.owned) && saved.levels && typeof saved.levels === 'object' && !Array.isArray(saved.levels) &&
            saved.boards && typeof saved.boards === 'object' && !Array.isArray(saved.boards)) {
          const cleanLevels: Record<string, number> = {};
          for (const [k, v] of Object.entries(saved.levels as Record<string, unknown>)) {
            if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype' &&
                typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3) {
              cleanLevels[k] = v;
            }
          }
          const cleanBoards: Record<string, Board> = {};
          for (const [k, v] of Object.entries(saved.boards as Record<string, unknown>)) {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype' || !v || typeof v !== 'object' || Array.isArray(v)) continue;
            const b = v as Partial<Board>;
            if (Array.isArray(b.rows) && b.rows.length > 0 && Array.isArray(b.trace) &&
                typeof b.ride === 'string' && Object.hasOwn(TD_PLAYER_SPECS, b.ride) &&
                typeof b.kind === 'string') {
              const rows = b.rows.filter(r => r && typeof r.time === 'number' && Number.isFinite(r.time) &&
                typeof r.score === 'number' && Number.isFinite(r.score) && typeof r.car === 'string');
              if (rows.length) {
                cleanBoards[k] = {
                  rows,
                  trace: b.trace.filter(n => typeof n === 'number' && Number.isFinite(n)).slice(0, 18000),
                  ride: b.ride as TDPlayerRideId,
                  kind: b.kind as TDPlayerSpec['kind'],
                };
              }
            }
          }
          this.data = {
            progress: saved.progress && typeof saved.progress === 'object' && !Array.isArray(saved.progress)
              ? { ...this.data.progress, ...saved.progress }
              : this.data.progress,
            credits: saved.credits,
            owned: saved.owned.filter((id: unknown): id is string => typeof id === 'string' && Object.hasOwn(specials, id)),
            levels: cleanLevels,
            boards: cleanBoards,
          };
        }
      }
    } catch { this.persistent = false; }
  }
  private save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(this.data));
      this.persistent = true;
    } catch { this.persistent = false; }
  }
  level(car: string, part: Upgrade) { return this.data.levels[car + '/' + part] ?? 0; }
  price(car: string, part: Upgrade) { return 120 * (1 + this.level(car, part)); }
  buy(car: string, part?: Upgrade) {
    const owned = !Object.hasOwn(specials, car) || this.data.owned.includes(car);
    const cost = part ? this.price(car, part) : prices[car];
    if (!cost || cost > this.data.credits || (part ? !owned || this.level(car, part) >= 3 : owned)) return false;
    this.data.credits -= cost;
    if (part) this.data.levels[car + '/' + part] = this.level(car, part) + 1;
    else this.data.owned.push(car);
    this.save();
    return true;
  }
  build(car: string): TDPlayerSpec {
    const base = specials[car] ?? TD_PLAYER_SPECS[car as TDPlayerRideId];
    const engine = this.level(car, 'engine');
    return { ...base, maxSpeedKmh: base.maxSpeedKmh + engine * 4,
      engineAccel: base.engineAccel * (1 + engine * .06),
      brakeDecel: base.brakeDecel * (1 + this.level(car, 'brakes') * .06),
      tireGrip: base.tireGrip * (1 + this.level(car, 'tyres') * .045) };
  }
  start(p: TDPlayer) {
    this.samples = [];
    this.record(0, p);
  }
  record(time: number, p: TDPlayer) {
    // Fixed 100 ms samples, quantised to centimetres and hundredths of a radian.
    if (this.samples.length >= 18000 || time * 10 < this.samples.length / 3) return;
    this.samples.push(Math.round(p.s * 100), Math.round(p.lateral * 100), Math.round((p.heading + p.spin) * 100));
  }
  ghost(key: string, time: number): Racer | undefined {
    const board = Object.hasOwn(this.data.boards, key) ? this.data.boards[key] : undefined;
    if (!board || !board.rows.length || time >= board.rows[0].time) return;
    const t = time * 10, i = Math.floor(t) * 3, a = board.trace;
    if (i >= a.length) return;
    const mix = (k: number) => (a[i+k] + ((a[i+k+3] ?? a[i+k]) - a[i+k]) * (t % 1)) / 100;
    const delta = ((a[i+5] ?? a[i+2]) - a[i+2]) / 100;
    return { name: 'Best', number: 0, host: false, ready: false, ride: board.ride, kind: board.kind, status: 'racing',
      pose: { s: mix(0), lateral: mix(1), heading: a[i+2]/100 + Math.atan2(Math.sin(delta), Math.cos(delta)) * (t % 1),
        speed: 0, braking: false, wheelPhase: 0, steeringAngle: 0 } };
  }
  finish(key: string, car: TDPlayerSpec, time: number, score: number, distance: number, complete: boolean, won: boolean, clean = false, tour = false, order: string[] = [], misses = 0) {
    const [, sky, density] = key.split('/');
    const challenge = (density === 'heavy' ? 75 : density === 'moderate' ? 30 : 0)
      + (sky === 'storm' ? 50 : sky === 'rain' ? 30 : sky === 'night' ? 15 : 0);
    const { bonus, messages, result } = complete
      ? completeEvent(this.data.progress, tour, order, clean, sky === 'storm', misses)
      : { bonus: 0, messages: [] };
    const earned = bonus + Math.floor(Math.max(0, distance) / 100) * 4
      + (complete ? 180 + challenge + (clean ? 60 : 0) + (won ? 100 : 0) : 0);
    this.data.credits += earned;
    let best = false;
    if (complete) {
      const board = this.data.boards[key] ??= { rows: [], trace: [], ride: car.id, kind: car.kind };
      best = !board.rows.length || time < board.rows[0].time;
      if (best) {
        board.trace = this.samples;
        board.ride = car.id;
        board.kind = car.kind;
      }
      board.rows.push({ time, score: Math.round(score), car: car.name });
      board.rows.sort((a, b) => a.time - b.time || b.score - a.score);
      board.rows.length = Math.min(5, board.rows.length);
    }
    this.save();
    return { earned, best, messages, result };
  }
}

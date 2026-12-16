import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { TD_PLAYER_SPECS, type TDPlayerRideId } from '../src/topdown/TopDownTypes';
import type { RankedTime } from '../src/topdown/LanProtocol';

function isValidRow(v: unknown): v is RankedTime {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  return typeof r.name === 'string' && r.name.length > 0 && r.name.length <= 16 &&
    typeof r.ride === 'string' && Object.hasOwn(TD_PLAYER_SPECS, r.ride) &&
    typeof r.timeMs === 'number' && Number.isFinite(r.timeMs) && r.timeMs > 0;
}

/** Single race server. Keep only the fastest 20 verified public finishes per event. */
export class Rankings {
  private boards: Record<string, RankedTime[]> = Object.create(null);
  private file: string;
  persistent = true;
  constructor(private dir = process.env.RACE_DATA_DIR || join(homedir(), '.traffic-rush')) {
    this.file = join(dir, 'rankings.json');
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (key === '__proto__' || key === 'constructor' || key === 'prototype' || !Array.isArray(value)) continue;
          const clean = value.filter(isValidRow).slice(0, 20).map(r => ({
            name: r.name,
            ride: r.ride as TDPlayerRideId,
            timeMs: Math.round(r.timeMs),
          }));
          if (clean.length) this.boards[key] = clean;
        }
      } else {
        this.persistent = false;
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.persistent = false;
    }
  }
  get(key: string) { return Object.hasOwn(this.boards, key) ? this.boards[key] : []; }
  add(key: string, row: RankedTime) {
    if (!isValidRow(row)) return;
    const rows = Object.hasOwn(this.boards, key) ? this.boards[key] : (this.boards[key] = []);
    rows.push(row);
    rows.sort((a,b)=>a.timeMs-b.timeMs);
    if (rows.length > 20) rows.pop();
    if (!this.persistent || !rows.includes(row)) return;
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      writeFileSync(this.file + '.tmp', JSON.stringify(this.boards), { mode: 0o600 });
      renameSync(this.file + '.tmp', this.file);
    } catch {
      this.persistent = false;
      console.warn('Rankings will only persist until this server restarts.');
    }
  }
}

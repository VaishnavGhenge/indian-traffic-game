import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { RankedTime } from '../src/topdown/LanProtocol';

/** Single race server. Keep only the fastest 20 verified public finishes per event. */
export class Rankings {
  private boards: Record<string, RankedTime[]> = {};
  private file: string;
  persistent = true;
  constructor(private dir = process.env.RACE_DATA_DIR || join(homedir(), '.traffic-rush')) {
    this.file = join(dir, 'rankings.json');
    try {
      this.boards = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.persistent = false;
    }
  }
  get(key: string) { return this.boards[key] ?? []; }
  add(key: string, row: RankedTime) {
    const rows = this.boards[key] ??= [];
    rows.push(row);
    rows.sort((a,b)=>a.timeMs-b.timeMs);
    if (rows.length > 20) rows.pop();
    if (!this.persistent || !rows.includes(row)) return;
    try {
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(this.boards), { mode: 0o600 });
      renameSync(this.file + '.tmp', this.file);
    } catch {
      this.persistent = false;
      console.warn('Rankings will only persist until this server restarts.');
    }
  }
}

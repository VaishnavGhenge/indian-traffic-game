import { LapTimer } from './LapTimer';
import { preciseTime } from './RaceDirector';
import { setText } from './RaceUI2D';

const LIGHTS = 5;
const EVERY = .9;

/** Five red lamps come on one by one, hold for a moment nobody can predict, then go out: that is the start. */
export class StartLights {
  private time = 0;
  private out = 0;
  begin() { this.time = 0; this.out = .6 + LIGHTS * EVERY + .5 + Math.random() * 1.7; }
  stop() { this.time = this.out = 0; }
  get waiting() { return this.time < this.out; }
  get lit() { return this.waiting ? Math.max(0, Math.min(LIGHTS, Math.floor((this.time - .6) / EVERY) + 1)) : 0; }
  step(dt: number) { this.time += dt; }
}
/** The same lamps for a countdown the race server owns. */
export const lampsAt = (msLeft: number) => msLeft > 0 ? Math.min(LIGHTS, Math.max(0, LIGHTS - Math.floor(msLeft / 500))) : 0;

const lapTime = (ms?: number) => ms === undefined ? '-:--.---' : preciseTime(ms);

/** Lap number, times, sectors and the gap to the player's best lap. */
export class LapPanel {
  timer?: LapTimer;
  private readonly cells: Record<'now' | 'delta' | 'last' | 'best', HTMLElement>;
  private readonly sectors: HTMLElement[];
  private shown = '';

  constructor(private readonly root: HTMLElement) {
    const cell = (id: string) => root.querySelector<HTMLElement>(`[data-lap="${id}"]`)!;
    this.cells = { now: cell('now'), delta: cell('delta'), last: cell('last'), best: cell('best') };
    this.sectors = [...root.querySelectorAll<HTMLElement>('[data-sector]')];
  }

  begin(key: string, total: number) {
    this.timer = new LapTimer(key, total);
    this.shown = '';
    this.root.classList.remove('hidden');
    this.draw(0);
  }
  end() {
    this.timer = undefined;
    this.root.classList.add('hidden');
  }

  draw(elapsed: number) {
    const t = this.timer;
    if (!t) return;
    const now = Math.floor(t.current(elapsed) * 10) * 100;
    setText(this.cells.now, preciseTime(now).slice(0, -2));
    // The gap moves on every timing point; the rest only when a sector ends.
    const state = [t.delta?.toFixed(2), t.sectors.length, t.done].join('/');
    if (state === this.shown) return;
    this.shown = state;
    const { delta } = t;
    setText(this.cells.delta, delta === undefined ? '' : (delta < 0 ? '-' : '+') + Math.abs(delta).toFixed(2));
    this.cells.delta.className = delta === undefined ? '' : delta < 0 ? 'up' : 'down';
    setText(this.cells.last, lapTime(t.last));
    setText(this.cells.best, lapTime(t.best?.ms));
    this.sectors.forEach((el, i) => { el.className = t.colours[i] ?? (i === t.sectors.length ? 'now' : ''); });
  }
}

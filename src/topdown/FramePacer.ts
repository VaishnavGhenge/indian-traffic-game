/** Physics steps for one frame. A 60 Hz frame arrives as 16.67 to 16.8 ms, and
 * plain rounding up would run that sliver as a second full step. */
export function physicsSteps(dt: number): number {
  return Math.max(1, Math.ceil(dt * 60 - .15));
}

/** Chooses which display refreshes to draw. Every rate drawn is a whole fraction
 * of the display's own, so frames stay evenly spaced on 60, 75, 90, 120 and 144 Hz. */
export class FramePacer {
  private last = 0;
  private drawn = 0;
  private gaps: number[] = [];
  private late = 0;
  private frames = 0;
  private struggling = false;
  /** Milliseconds between display refreshes. */
  period = 1000 / 60;

  /** Phones hold about 60 fps to save heat and battery. */
  constructor(private readonly saver: () => boolean) {}

  reset(): void {
    this.last = this.drawn = this.late = this.frames = 0;
    this.gaps.length = 0;
    this.struggling = false;
  }

  /** Refreshes per drawn frame. Never paces a display below 60 fps. */
  get divisor(): number {
    const rate = 1000 / this.period;
    return Math.max(1, Math.floor(rate / (this.saver() || this.struggling ? 59 : 118)));
  }

  /** Call on every refresh. True when this one should be drawn. */
  due(now: number): boolean {
    const gap = now - this.last;
    this.last = now;
    if (gap > 0 && gap < 100) {
      this.gaps.push(gap);
      if (this.gaps.length === 24) {
        // Late frames only lengthen a gap, so the short end is the display.
        this.gaps.sort((a, b) => a - b);
        this.period = this.gaps[4];
        this.gaps.length = 0;
      }
    }
    const step = this.period * this.divisor, since = now - this.drawn;
    if (this.drawn && since < step - this.period * .5) return false;
    if (this.drawn && since < 100) {
      this.frames++;
      if (since > step + this.period * .5) this.late++;
      if (this.frames >= 90) {
        // Even pacing at a lower rate beats an uneven high one.
        if (this.late > 18 && !this.struggling && this.period < 8.6) this.struggling = true;
        this.frames = this.late = 0;
      }
    }
    this.drawn = now;
    return true;
  }
}

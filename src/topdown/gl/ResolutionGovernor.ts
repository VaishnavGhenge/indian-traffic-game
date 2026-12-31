/** Seconds of frames judged at once. */
const WINDOW = 1.5;
/** A lower resolution must cut the frame time by this share to be kept. */
const GAIN = .07;

/**
 * Trades resolution for frame rate. It needs several slow or fast windows in a
 * row before it moves, so the image does not breathe between two sizes, and it
 * takes a cut back when the cut did not help: then the CPU is the limit, and a
 * blurry picture would run just as slowly.
 */
export class ResolutionGovernor {
  private times: number[] = [];
  private slow = 0;
  private fast = 0;
  private trial?: { from: number; mean: number; settled: boolean };
  /** Windows left before another cut may be tried, and how long the next wait lasts. */
  private hold = 0;
  private wait = 12;
  /** Slow at the lowest resolution, with every cut on the way having helped: drop other GPU work. */
  exhausted = false;

  constructor(public scale: number, private readonly max: number, private readonly min = .6) {}

  /** Feed every frame's seconds. True when `scale` changed. */
  push(dt: number): boolean {
    if (dt <= 0 || dt > .25) return false;
    this.times.push(dt);
    const sum = this.times.reduce((a, b) => a + b, 0);
    if (sum < WINDOW) return false;
    const sorted = [...this.times].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * .9)], mean = sum / sorted.length;
    this.times.length = 0;
    if (this.hold) this.hold--;

    if (this.trial) {
      // The first window after a cut still contains the resize itself.
      if (!this.trial.settled) { this.trial.settled = true; return false; }
      const { from, mean: before } = this.trial;
      this.trial = undefined;
      if (mean > before * (1 - GAIN)) {
        this.hold = this.wait;
        this.wait = Math.min(80, this.wait * 2);
        this.slow = this.fast = 0;
        return this.set(from);
      }
    }
    if (p90 > 1 / 42) { this.slow++; this.fast = 0; }
    else if (p90 < 1 / 58) { this.fast++; this.slow = 0; }
    else this.slow = this.fast = 0;

    if (this.slow >= 2 && !this.hold) {
      this.slow = 0;
      if (this.scale <= this.min) { this.exhausted = true; return false; }
      this.trial = { from: this.scale, mean, settled: false };
      return this.set(Math.max(this.min, this.scale - .25));
    }
    if (this.fast >= 4) { this.fast = 0; return this.set(Math.min(this.max, this.scale + .125)); }
    return false;
  }

  private set(scale: number) {
    if (scale === this.scale) return false;
    this.scale = scale;
    return true;
  }
}

import { DriveMix } from './DriveMix';
import type { TDAgent, TDPlayer } from '../topdown/TopDownSim';
import { TD_PLAYER_SPECS } from '../topdown/TopDownTypes';
import { puddles } from '../world/Puddles';
import type { MetroProximity } from '../world/PuneMetroLine3';

// Continuous dual-layer tyre/asphalt bed, stereo monsoon rain + distant thunder,
// tactile bridge expansion joints, and the shared 3D audio context.
export class RoadAudio {
  private mix?: DriveMix;
  private ctx?: AudioContext;
  private noise?: AudioBuffer;
  private rainL?: GainNode;
  private rainR?: GainNode;
  private roofL?: BiquadFilterNode;
  private roofR?: BiquadFilterNode;
  private tyreLow?: GainNode;
  private tyreLowFilter?: BiquadFilterNode;
  private tyreHigh?: GainNode;
  private tyreHighFilter?: BiquadFilterNode;
  private metroRumble?: GainNode;
  private metroRumbleFilter?: BiquadFilterNode;
  private metroMotor?: OscillatorNode;
  private metroMotorGain?: GainNode;
  private metroPan?: StereoPannerNode;
  private lastS = 0;
  private nextThunderAt = 0;

  getContext(): AudioContext | null {
    return this.ctx ?? null;
  }

  init(): void {
    if (!window.AudioContext) return;
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = this.ctx = new AudioContext();
    const noise = this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    let tick = 0;
    for (let i = 0; i < samples.length; i++) {
      tick = Math.random() < .0035 ? Math.random() : tick * .992;
      samples[i] = (Math.random() * 2 - 1) * (.25 + tick * .75);
    }
    this.mix = new DriveMix(ctx, noise);

    const makeLoop = (offset: number) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      src.start(0, offset);
      return src;
    };

    const srcA = makeLoop(0);
    const srcB = makeLoop(1.7);

    // Stereo rain bed (two decorrelated streams panned L/R for spatial monsoon ambience)
    const makeRainSide = (src: AudioBufferSourceNode, panVal: number) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3200;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      pan.pan.value = panVal;
      src.connect(filter).connect(gain).connect(pan).connect(ctx.destination);
      return { filter, gain };
    };
    const leftRain = makeRainSide(srcA, -0.65);
    const rightRain = makeRainSide(srcB, 0.65);
    this.roofL = leftRain.filter;
    this.rainL = leftRain.gain;
    this.roofR = rightRain.filter;
    this.rainR = rightRain.gain;

    // Dual-band asphalt/tyre rolling bed: low carcass rumble + upper tread/spray hiss
    this.tyreLowFilter = ctx.createBiquadFilter();
    this.tyreLowFilter.type = 'bandpass';
    this.tyreLowFilter.frequency.value = 145;
    this.tyreLowFilter.Q.value = 1.1;
    this.tyreLow = ctx.createGain();
    this.tyreLow.gain.value = 0;
    srcA.connect(this.tyreLowFilter).connect(this.tyreLow).connect(ctx.destination);

    this.tyreHighFilter = ctx.createBiquadFilter();
    this.tyreHighFilter.type = 'bandpass';
    this.tyreHighFilter.frequency.value = 720;
    this.tyreHighFilter.Q.value = 0.85;
    this.tyreHigh = ctx.createGain();
    this.tyreHigh.gain.value = 0;
    srcB.connect(this.tyreHighFilter).connect(this.tyreHigh).connect(ctx.destination);

    // Subtle spatial overhead metro rail-rumble + electric Alstom traction hum (right-panned)
    this.metroPan = ctx.createStereoPanner();
    this.metroPan.pan.value = 0.65;
    this.metroPan.connect(ctx.destination);

    this.metroRumbleFilter = ctx.createBiquadFilter();
    this.metroRumbleFilter.type = 'bandpass';
    this.metroRumbleFilter.frequency.value = 210;
    this.metroRumbleFilter.Q.value = 1.4;
    this.metroRumble = ctx.createGain();
    this.metroRumble.gain.value = 0;
    srcA.connect(this.metroRumbleFilter).connect(this.metroRumble).connect(this.metroPan);

    this.metroMotor = ctx.createOscillator();
    this.metroMotor.type = 'triangle';
    this.metroMotor.frequency.value = 340;
    const motorBp = ctx.createBiquadFilter();
    motorBp.type = 'bandpass';
    motorBp.frequency.value = 620;
    motorBp.Q.value = 2.4;
    this.metroMotorGain = ctx.createGain();
    this.metroMotorGain.gain.value = 0;
    this.metroMotor.connect(motorBp).connect(this.metroMotorGain).connect(this.metroPan);
    this.metroMotor.start();

    this.nextThunderAt = ctx.currentTime + 6 + Math.random() * 8;
  }

  private updateRail(metro?: MetroProximity | null, insulated = false): void {
    if(!this.ctx)return;
    const t=this.ctx.currentTime;
    // Subtle spatial rail rumble & electric traction hum when a Pune Metro Line 3 train glides past
    if (this.metroRumble && this.metroRumbleFilter && this.metroMotor && this.metroMotorGain && this.metroPan) {
      if (metro && metro.distS < 95 && metro.speed > 1.5) {
        const prox = Math.max(0, 1 - metro.distS / 95);
        const env = prox * prox * Math.min(1, metro.speed / 18) * (insulated ? 0.48 : 1);
        this.metroPan.pan.setTargetAtTime(Math.tanh(metro.lateralDelta / 22), t, 0.08);
        this.metroRumbleFilter.frequency.setTargetAtTime(160 + metro.speed * 7.5, t, 0.08);
        this.metroRumble.gain.setTargetAtTime(0.11 * env, t, 0.09);
        this.metroMotor.frequency.setTargetAtTime(220 + metro.speed * 15, t, 0.08);
        this.metroMotorGain.gain.setTargetAtTime(0.018 * env, t, 0.09);
      } else {
        this.metroRumble.gain.setTargetAtTime(0, t, 0.12);
        this.metroMotorGain.gain.setTargetAtTime(0, t, 0.12);
      }
    }

  }

  stop(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const node of [this.rainL, this.rainR, this.tyreLow, this.tyreHigh, this.metroRumble, this.metroMotorGain]) {
      node?.gain.setTargetAtTime(0, t, .04);
    }
    this.mix?.stop();
    this.lastS = 0;
  }

  /** Occasional distant monsoon thunder rumble (low-passed stereo swell). */
  private playDistantThunder(ctx: AudioContext, insulated: boolean): void {
    if (!this.noise) return;
    const t = ctx.currentTime;
    const dur = 2.6 + Math.random() * 1.4;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(160, t);
    lp.frequency.exponentialRampToValueAtTime(52, t + dur);
    lp.Q.value = 1.2;

    const pan = ctx.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 1.3;

    const gain = ctx.createGain();
    const peak = (insulated ? 0.14 : 0.22) * (0.75 + Math.random() * 0.35);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(peak * 0.45, t + 0.7);
    gain.gain.linearRampToValueAtTime(peak * 0.72, t + 1.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(lp).connect(gain).connect(pan).connect(ctx.destination);
    src.start(t, Math.random() * 2);
    src.stop(t + dur + 0.05);
  }

  update(p: TDPlayer, agents: TDAgent[], throttle: boolean, scrub: number, wet: boolean,
         inside: boolean, open: boolean, sweep: number, metro?: MetroProximity | null): void {
    const { s } = p;
    const absSpeed = Math.abs(p.vLong ?? p.speed);
    const wheelbase = TD_PLAYER_SPECS[p.rideId].wheelbase;
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const pool = wet && this.lastS && s - this.lastS < 4
      ? puddles.find(pool => this.lastS < pool.s && pool.s <= s &&
        Math.abs(p.lateral - pool.lateral) < p.halfW + .72) : undefined;
    this.mix?.update(p, agents, throttle, scrub, inside, open, wet, sweep,
      pool ? Math.tanh(pool.lateral - p.lateral) : null);

    const insulated = inside && !open;
    const rainGain = wet ? (insulated ? .14 : .085) : 0;
    this.rainL!.gain.setTargetAtTime(rainGain, t, .1);
    this.rainR!.gain.setTargetAtTime(rainGain * 0.94, t, .1);
    this.roofL!.frequency.setTargetAtTime(insulated ? 1750 : 5400, t, .12);
    this.roofR!.frequency.setTargetAtTime(insulated ? 2150 : 6200, t, .12);

    if (wet && t >= this.nextThunderAt) {
      this.playDistantThunder(ctx, insulated);
      this.nextThunderAt = t + 14 + Math.random() * 16;
    }

    // Speed- and surface-sensitive tyre/asphalt noise (rougher on left shoulder/service verge)
    const speedNorm = Math.min(1, absSpeed / 38);
    const onRoughShoulder = p.lateral < -12.6 || p.lateral > -1.7;
    const roughBoost = onRoughShoulder ? 1.45 : 1.0;
    const cabinAtten = insulated ? .62 : 1;

    this.tyreLowFilter!.frequency.setTargetAtTime(110 + speedNorm * 135 + (onRoughShoulder ? 35 : 0), t, .08);
    this.tyreLow!.gain.setTargetAtTime(speedNorm * (wet ? .11 : .075) * roughBoost * cabinAtten, t, .08);

    this.tyreHighFilter!.frequency.setTargetAtTime(
      (wet ? 880 : 480) + speedNorm * (wet ? 1550 : 920), t, .08,
    );
    this.tyreHigh!.gain.setTargetAtTime(
      speedNorm * (wet ? .18 : .055) * roughBoost * (insulated ? .52 : 1), t, .08,
    );

    this.updateRail(metro,insulated);

    // Mula bridge concrete expansion joints: front + rear axle double thump + suspension slap
    if (s >= 560 && s <= 765 && s - this.lastS > 0 && s - this.lastS < 4 &&
        Math.floor((s - 560) / 25) > Math.floor((this.lastS - 560) / 25)) {
      for (const delay of [0, wheelbase / Math.max(absSpeed, 5)]) {
        const at = t + delay;
        const thudLevel = Math.min(.11, absSpeed * .0036) * (insulated ? .85 : 1);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(118, at);
        osc.frequency.exponentialRampToValueAtTime(34, at + .09);
        gain.gain.setValueAtTime(thudLevel, at);
        gain.gain.exponentialRampToValueAtTime(.0001, at + .11);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + .12);

        if (this.noise) {
          const slap = ctx.createBufferSource();
          slap.buffer = this.noise;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = insulated ? 420 : 820;
          bp.Q.value = 1.6;
          const sg = ctx.createGain();
          sg.gain.setValueAtTime(thudLevel * 0.55, at);
          sg.gain.exponentialRampToValueAtTime(0.0001, at + 0.055);
          slap.connect(bp).connect(sg).connect(ctx.destination);
          slap.start(at, Math.random());
          slap.stop(at + 0.065);
        }
      }
    }
    this.lastS = s;
  }
}

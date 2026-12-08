import type { TDPlayerRideId } from '../topdown/TopDownTypes';

interface EngineProfile {
  idleRpm: number;
  redlineRpm: number;
  /** Relative combustion pulse strengths over one four-stroke cycle. */
  firing: readonly number[];
  /** Exhaust pulse decay as a fraction of the cycle. */
  pulseDecay: number;
  resonanceHz: number;
  resonanceDb: number;
  cutoffHz: number;
  level: number;
  turbo: number;
}

const PROFILES: Record<TDPlayerRideId, EngineProfile> = {
  // Lightweight petrol hatchback with a bright intake.
  swift: {
    idleRpm: 820, redlineRpm: 6500, firing: [1, 0.85, 0.97, 0.9], pulseDecay: 0.031,
    resonanceHz: 410, resonanceDb: 4, cutoffHz: 880, level: 0.15, turbo: 0,
  },
  // Low-rev diesel with a sharp combustion edge and a deep cabin resonance.
  fortuner: {
    idleRpm: 700, redlineRpm: 4350, firing: [1, 0.75, 0.93, 0.78], pulseDecay: 0.018,
    resonanceHz: 128, resonanceDb: 6, cutoffHz: 790, level: 0.20, turbo: 0.36,
  },
  // Softer exhaust and more low-mid body than the Swift.
  creta: {
    idleRpm: 760, redlineRpm: 6100, firing: [1, 0.95, 0.98, 0.94], pulseDecay: 0.058,
    resonanceHz: 220, resonanceDb: 4.5, cutoffHz: 660, level: 0.15, turbo: 0,
  },
  // Open rally exhaust and a pronounced turbo under load.
  i20: {
    idleRpm: 1150, redlineRpm: 8200, firing: [1, 0.72, 0.96, 0.79], pulseDecay: 0.022,
    resonanceHz: 510, resonanceDb: 5, cutoffHz: 1700, level: 0.23, turbo: 1,
  },
  // One firing pulse every two crank revolutions gives the bike its thump.
  pulsar: {
    idleRpm: 1350, redlineRpm: 9100, firing: [1], pulseDecay: 0.077,
    resonanceHz: 285, resonanceDb: 5.5, cutoffHz: 1230, level: 0.22, turbo: 0,
  },
};

function exhaustWave(ctx: AudioContext, profile: EngineProfile): PeriodicWave {
  const real = new Float32Array(65);
  const imag = new Float32Array(real.length);
  for (let harmonic = 1; harmonic < real.length; harmonic++) {
    const angle = 2 * Math.PI * harmonic;
    // Fourier coefficients of a pressure pulse with a fast rise and slower decay.
    const decay = profile.pulseDecay;
    const rise = decay * 0.16;
    const decayDenom = 1 + (angle * decay) ** 2;
    const riseDenom = 1 + (angle * rise) ** 2;
    const pulseReal = decay / decayDenom - rise / riseDenom;
    const pulseImag = angle * (decay ** 2 / decayDenom - rise ** 2 / riseDenom);
    profile.firing.forEach((strength, cylinder) => {
      const phase = angle * cylinder / profile.firing.length;
      real[harmonic] += strength * (pulseReal * Math.cos(phase) - pulseImag * Math.sin(phase));
      imag[harmonic] += strength * (pulseReal * Math.sin(phase) + pulseImag * Math.cos(phase));
    });
  }
  return ctx.createPeriodicWave(real, imag);
}

export class EngineVoice {
  private readonly pulse: OscillatorNode;
  private readonly resonance: BiquadFilterNode;
  private readonly exhaust: BiquadFilterNode;
  private readonly intake: BiquadFilterNode;
  private readonly airLevel: GainNode;
  private readonly turbo: OscillatorNode;
  private readonly turboLevel: GainNode;
  private readonly output: GainNode;
  private readonly waves = new Map<TDPlayerRideId, PeriodicWave>();
  private profile = PROFILES.swift;

  constructor(private readonly ctx: AudioContext, noise: AudioBuffer) {
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    this.output.connect(ctx.destination);

    this.pulse = ctx.createOscillator();
    this.resonance = ctx.createBiquadFilter();
    this.resonance.type = 'peaking';
    this.resonance.Q.value = 1.05;
    this.exhaust = ctx.createBiquadFilter();
    this.exhaust.type = 'lowpass';
    this.exhaust.Q.value = 0.65;
    this.pulse.connect(this.resonance).connect(this.exhaust).connect(this.output);
    this.setRide('swift');
    this.pulse.frequency.value = this.profile.idleRpm / 120;
    this.pulse.start();

    const air = ctx.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    this.intake = ctx.createBiquadFilter();
    this.intake.type = 'bandpass';
    this.intake.Q.value = 0.8;
    this.airLevel = ctx.createGain();
    this.airLevel.gain.value = 0;
    air.connect(this.intake).connect(this.airLevel).connect(this.output);
    air.start();

    this.turbo = ctx.createOscillator();
    this.turboLevel = ctx.createGain();
    this.turboLevel.gain.value = 0;
    this.turbo.connect(this.turboLevel).connect(this.output);
    this.turbo.start();
  }

  setRide(ride: TDPlayerRideId): void {
    this.profile = PROFILES[ride];
    let wave = this.waves.get(ride);
    if (!wave) {
      wave = exhaustWave(this.ctx, this.profile);
      this.waves.set(ride, wave);
    }
    this.pulse.setPeriodicWave(wave);
  }

  update(rpmNorm: number, throttle: boolean, shifting: boolean): void {
    const now = this.ctx.currentTime;
    const { idleRpm, redlineRpm, resonanceHz, resonanceDb, cutoffHz, level, turbo } = this.profile;
    // The sim reports unloaded idle at 0.16. An oscillator cycle spans two crank turns.
    const revs = Math.max(0, Math.min(1, (rpmNorm - 0.16) / 0.83));
    const rpm = idleRpm + (redlineRpm - idleRpm) * revs;
    const load = throttle ? (shifting ? 0.12 : 1) : 0;
    const boost = turbo * load * revs ** 1.6;

    this.pulse.frequency.setTargetAtTime(rpm / 120, now, 0.025);
    this.resonance.frequency.setTargetAtTime(resonanceHz * (1 + revs * 0.42), now, 0.04);
    this.resonance.gain.setTargetAtTime(resonanceDb * (0.8 + 0.2 * load), now, 0.04);
    this.exhaust.frequency.setTargetAtTime(cutoffHz * (0.38 + revs * 0.52 + load * 0.56), now, 0.035);
    this.intake.frequency.setTargetAtTime(480 + resonanceHz + revs * 1250, now, 0.05);
    this.airLevel.gain.setTargetAtTime(0.028 + 0.28 * load * revs + 0.38 * boost, now, 0.05);
    this.turbo.frequency.setTargetAtTime(370 + revs * 760 + boost * 180, now, 0.09);
    this.turboLevel.gain.setTargetAtTime(boost * 0.075, now, 0.075);
    this.output.gain.setTargetAtTime(
      level * (0.24 + revs * 0.20 + load * 0.52), now, shifting ? 0.012 : 0.028,
    );
  }

  silence(): void {
    const now = this.ctx.currentTime;
    this.output.gain.setTargetAtTime(0, now, 0.06);
    this.turboLevel.gain.setTargetAtTime(0, now, 0.06);
  }
}

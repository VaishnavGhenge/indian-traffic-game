import type { TDPlayerRideId } from '../topdown/TopDownTypes';

interface EngineProfile {
  clip: string;
  idleRate: number;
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
    clip: 'petrol', idleRate: .68,
    idleRpm: 820, redlineRpm: 6500, firing: [1, 0.85, 0.97, 0.9], pulseDecay: 0.031,
    resonanceHz: 410, resonanceDb: 4, cutoffHz: 880, level: 0.17, turbo: 0,
  },
  // Low-rev diesel with a sharp combustion edge and a deep cabin resonance.
  fortuner: {
    clip: 'diesel', idleRate: .78,
    idleRpm: 700, redlineRpm: 4350, firing: [1, 0.75, 0.93, 0.78], pulseDecay: 0.018,
    resonanceHz: 128, resonanceDb: 6, cutoffHz: 790, level: 0.165, turbo: 0.36,
  },
  // Softer exhaust and more low-mid body than the Swift.
  creta: {
    clip: 'boxer', idleRate: .65,
    idleRpm: 760, redlineRpm: 6100, firing: [1, 0.95, 0.98, 0.94], pulseDecay: 0.058,
    resonanceHz: 220, resonanceDb: 4.5, cutoffHz: 660, level: 0.15, turbo: 0,
  },
  // Open rally exhaust and a pronounced turbo under load.
  i20: {
    clip: 'turbo', idleRate: .45,
    idleRpm: 1150, redlineRpm: 8200, firing: [1, 0.72, 0.96, 0.79], pulseDecay: 0.022,
    resonanceHz: 510, resonanceDb: 5, cutoffHz: 1700, level: 0.18, turbo: 1,
  },
  // Twin-turbo V8 with a low cross-plane burble.
  m5: {
    clip: 'turbo', idleRate: .5,
    idleRpm: 750, redlineRpm: 7200, firing: [1, 0.7, 0.94, 0.88, 0.72, 1, 0.8, 0.92], pulseDecay: 0.02,
    resonanceHz: 210, resonanceDb: 5.5, cutoffHz: 1350, level: 0.175, turbo: 0.55,
  },
  // Flat six that sings to 9,000 rpm, no turbo.
  porsche: {
    clip: 'boxer', idleRate: .6,
    idleRpm: 900, redlineRpm: 9000, firing: [1, 0.92, 0.97, 0.9, 0.98, 0.93], pulseDecay: 0.018,
    resonanceHz: 560, resonanceDb: 5, cutoffHz: 2100, level: 0.17, turbo: 0,
  },
  gtr: {
    clip: 'turbo', idleRate: .48,
    idleRpm: 850, redlineRpm: 7100, firing: [1, 0.84, 0.95, 0.82, 0.96, 0.86], pulseDecay: 0.02,
    resonanceHz: 330, resonanceDb: 5, cutoffHz: 1500, level: 0.175, turbo: 0.85,
  },
  ferrari: {
    clip: 'turbo', idleRate: .5,
    idleRpm: 950, redlineRpm: 8000, firing: [1, 0.96, 0.98, 0.95, 0.99, 0.96, 0.98, 0.95], pulseDecay: 0.014,
    resonanceHz: 620, resonanceDb: 5, cutoffHz: 2200, level: 0.175, turbo: 0.4,
  },
  // Naturally aspirated V12.
  lambo: {
    clip: 'turbo', idleRate: .52,
    idleRpm: 900, redlineRpm: 8700, firing: [1, 0.97, 0.99, 0.96, 0.98, 0.97, 1, 0.96, 0.99, 0.97, 0.98, 0.96], pulseDecay: 0.011,
    resonanceHz: 700, resonanceDb: 5, cutoffHz: 2500, level: 0.175, turbo: 0,
  },
  f1: {
    clip: 'turbo', idleRate: .4,
    idleRpm: 3500, redlineRpm: 12500, firing: [1, 0.94, 0.98, 0.93, 0.97, 0.95], pulseDecay: 0.014,
    resonanceHz: 820, resonanceDb: 5.5, cutoffHz: 2800, level: 0.17, turbo: 0.7,
  },
  // One firing pulse every two crank revolutions gives the bike its thump.
  pulsar: {
    clip: 'bike', idleRate: .86,
    idleRpm: 1350, redlineRpm: 9100, firing: [1], pulseDecay: 0.077,
    resonanceHz: 285, resonanceDb: 5.5, cutoffHz: 1230, level: 0.17, turbo: 0,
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
  private readonly recordings = new Map<string, Promise<AudioBuffer>>();
  private loop?: AudioBufferSourceNode;
  private readonly recording: GainNode;
  private readonly synthetic: GainNode;
  private readonly breath: GainNode;
  private playbackRate = 1;
  private previousGear = 0;
  private previousSpeed = 0;
  private previousTime = -1;
  private pulling = false;
  private attack = 0;
  private acceleration = 0;
  private blip = 0;
  ready: Promise<void> = Promise.resolve();

  constructor(private readonly ctx: AudioContext, noise: AudioBuffer, destination: AudioNode) {
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    this.output.connect(destination);
    this.recording = ctx.createGain();
    this.recording.gain.value = 0;
    this.synthetic = ctx.createGain();

    this.pulse = ctx.createOscillator();
    this.resonance = ctx.createBiquadFilter();
    this.resonance.type = 'peaking';
    this.resonance.Q.value = 1.05;
    this.exhaust = ctx.createBiquadFilter();
    this.exhaust.type = 'lowpass';
    this.exhaust.Q.value = 0.65;
    this.pulse.connect(this.synthetic).connect(this.resonance).connect(this.exhaust).connect(this.output);
    this.recording.connect(this.exhaust);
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
    // A second air path gives a short induction rush on throttle changes.
    this.breath = ctx.createGain();
    this.breath.gain.value = 0;
    this.intake.connect(this.breath).connect(this.output);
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
    this.resetResponse();
    const { clip } = this.profile;
    if (this.loop) {
      this.loop.stop();
      this.loop.disconnect();
      this.loop = undefined;
    }
    this.playbackRate = this.profile.idleRate;
    this.recording.gain.setValueAtTime(0, this.ctx.currentTime);
    let buffer = this.recordings.get(clip);
    if (!buffer) {
      buffer = fetch('/audio/drive/' + clip + '.wav').then(async response => {
        if (!response.ok) throw Error(String(response.status));
        return this.ctx.decodeAudioData(await response.arrayBuffer());
      });
      this.recordings.set(clip, buffer);
    }
    // Start immediately on the synthesized voice. Only the latest selection
    // may attach a decoded recording, including during rapid restarts.
    const ready = buffer.then(data => {
      if (this.ready !== ready) return;
      const loop = this.ctx.createBufferSource();
      loop.buffer = data;
      loop.loop = true;
      loop.playbackRate.value = this.playbackRate;
      loop.connect(this.recording);
      loop.start();
      this.loop = loop;
    }).catch(() => {
      if (this.recordings.get(clip) === buffer) this.recordings.delete(clip);
    });
    this.ready = ready;
  }

  private resetResponse() {
    this.previousGear = 0;
    this.previousTime = -1;
    this.pulling = false;
    this.attack = this.acceleration = this.blip = 0;
  }

  update(revs: number, kmh: number, gear: number, throttle: boolean, shifting: boolean): void {
    const now = this.ctx.currentTime;
    const dt = this.previousTime < 0 ? 0 : Math.min(.2, now - this.previousTime);
    const { idleRpm, redlineRpm, resonanceHz, resonanceDb, cutoffHz, level, turbo, idleRate } = this.profile;
    const pulling = throttle && !shifting;
    const downshift = gear > 0 && gear < this.previousGear;
    const release = this.pulling && !pulling;
    // Smooth wheel acceleration so holding auto-gas at top speed settles
    // into a quieter cruise. Renew the intake attack as each gear catches.
    const acceleration = dt > 0 ? Math.min(1, Math.max(0, (kmh - this.previousSpeed) / (dt * 13))) : 0;
    this.acceleration += (acceleration - this.acceleration) * (1 - Math.exp(-dt * 6));
    this.attack = pulling && !this.pulling ? 1 : this.attack * Math.exp(-dt * 4);
    this.blip = downshift ? 1 : this.blip * Math.exp(-dt * 13);
    const load = pulling ? .38 + .62 * Math.max(this.attack, this.acceleration) : .06;
    const boost = turbo * load * revs ** 1.6;
    const flare = .09 * this.blip + .08 * this.attack * (1 - revs);
    const pitch = Math.min(1.04, revs + flare);
    const rpm = idleRpm + (redlineRpm - idleRpm) * pitch;
    if (release && revs > .32) {
      this.breath.gain.cancelScheduledValues(now);
      this.breath.gain.setTargetAtTime((.32 + turbo * 1.55) * revs, now, .009);
      this.breath.gain.setTargetAtTime(0, now + .025, .088);
    }
    this.previousTime = now;
    this.previousSpeed = kmh;
    this.previousGear = gear;
    this.pulling = pulling;

    this.playbackRate = idleRate * (1 + 2.15 * pitch);
    this.loop?.playbackRate.setTargetAtTime(this.playbackRate, now, downshift ? .015 : .043);
    this.recording.gain.setTargetAtTime(this.loop ? 3.6 + .9 * load : 0, now, .045);
    this.synthetic.gain.setTargetAtTime(this.loop ? .24 + .12 * load : 1, now, .045);
    this.pulse.frequency.setTargetAtTime(rpm / 120, now, .032);
    this.resonance.frequency.setTargetAtTime(resonanceHz * (1 + revs * .42), now, .04);
    this.resonance.gain.setTargetAtTime(resonanceDb * (.7 + .3 * load), now, .04);
    this.exhaust.frequency.setTargetAtTime(cutoffHz * (.72 + revs * .85 + load * 1.25 + this.attack * .7), now, .04);
    this.intake.frequency.setTargetAtTime(420 + resonanceHz + revs * 1300 + this.attack * 480, now, .05);
    this.airLevel.gain.setTargetAtTime(.025 + .4 * load * revs + .55 * boost + .6 * this.attack, now, .04);
    this.turbo.frequency.setTargetAtTime(370 + revs * 760 + boost * 180, now, .09);
    this.turboLevel.gain.setTargetAtTime(boost * .04, now, .075);
    this.output.gain.setTargetAtTime(
      level * (.19 + revs * .14 + load * .5 + .16 * this.attack + .21 * this.blip) * (shifting ? .52 : 1),
      now, shifting ? .012 : .036,
    );
  }

  silence(): void {
    this.resetResponse();
    const now = this.ctx.currentTime;
    this.output.gain.setTargetAtTime(0, now, 0.06);
    this.turboLevel.gain.setTargetAtTime(0, now, 0.06);
  }
}

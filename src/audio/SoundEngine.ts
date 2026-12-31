import { HighwayAudio } from './HighwayAudio';
import type { TDPlayerRideId } from '../topdown/TopDownTypes';
import { EngineVoice } from './EngineVoice';

function makeSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  // Put zero exactly at the centre so silent inputs produce no DC offset.
  const n = 513;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * amount);
  }
  return curve;
}

/**
 * Web Audio sound effects and procedural engine synth:
 * - Authentic Indian dual-tone brassy horns (vehicle-specific pitch & formant)
 * - Multi-layered crashes (sub thud + sheet-metal crunch + glass/debris scatter)
 * - Gritty metallic scrapes & stereo Doppler traffic pass bow-waves
 * - Hollow rubber cone bounce & water-filled barrier thud + splash
 * - Slipstream turbo-surge boost, musical combo chimes, DSLR speed-cam shutter, & takedown accent
 * - Optional shared AudioContext, so tests can render offline
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private ownsCtx = false;
  private suspendTimer: number | null = null;
  private highway?: HighwayAudio;
  private engine: EngineVoice | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private worldBus: BiquadFilterNode | null = null;
  private uiBus: GainNode | null = null;
  private crashShaper: WaveShaperNode | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  private scrubGain: GainNode | null = null;
  private scrubFilter: BiquadFilterNode | null = null;

  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornSub: OscillatorNode | null = null;
  private hornFormant: BiquadFilterNode | null = null;
  private hornGain: GainNode | null = null;
  private isHornActive = false;
  private noiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private vehicleProfile: 'petrol' | 'diesel' | 'rally' | 'bike' = 'petrol';
  private hornFreqs: [number, number, number] = [412, 518, 1080];

  setVehicleProfile(profile: 'petrol' | 'diesel' | 'rally' | 'bike'): void {
    this.vehicleProfile = profile;
    if (profile === 'bike') {
      this.hornFreqs = [510, 638, 1450];
    } else if (profile === 'diesel') {
      this.hornFreqs = [332, 418, 760];
    } else if (profile === 'rally') {
      this.hornFreqs = [435, 548, 1180];
    } else {
      this.hornFreqs = [412, 518, 1080];
    }

    if (this.ctx && this.hornOsc1 && this.hornOsc2 && this.hornSub && this.hornFormant) {
      const now = this.ctx.currentTime;
      const [f1, f2, formant] = this.hornFreqs;
      this.hornOsc1.frequency.setTargetAtTime(f1, now, 0.02);
      this.hornOsc2.frequency.setTargetAtTime(f2, now, 0.02);
      this.hornSub.frequency.setTargetAtTime(f1 * 0.5, now, 0.02);
      this.hornFormant.frequency.setTargetAtTime(formant, now, 0.02);
    }
  }

  private ensureRunning(): void {
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (this.ownsCtx && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  init(sharedCtx?: AudioContext | null): void {
    if (this.ctx) {
      this.ensureRunning();
      return;
    }

    if (sharedCtx) {
      this.ctx = sharedCtx;
      this.ownsCtx = false;
    } else {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.ownsCtx = true;
    }

    const ctx = this.ctx;

    // Shared safety limiter so heavy crashes + boost + horn never clip harshly
    const limiter = this.limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.ratio.value = 10;
    limiter.knee.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.09;
    limiter.connect(ctx.destination);

    // Exterior world SFX bus
    const worldBus = this.worldBus = ctx.createBiquadFilter();
    worldBus.type = 'lowpass';
    worldBus.frequency.value = 18500;
    worldBus.connect(limiter);

    // Crisp UI/feedback bus, kept apart from world SFX
    const uiBus = this.uiBus = ctx.createGain();
    uiBus.gain.value = 1;
    uiBus.connect(limiter);

    // Reusable saturation node for crunchy impacts & scrapes
    this.crashShaper = ctx.createWaveShaper();
    this.crashShaper.curve = makeSaturationCurve(3.4);
    this.crashShaper.oversample = '2x';
    this.crashShaper.connect(worldBus);

    // 2-second brown/pink-weighted noise buffer for whooshes, rumble & wind
    const bufLen = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.035 * white) / 1.035;
      data[i] = lastOut * 2.8 + white * 0.14;
    }

    // 2-second crisp white noise buffer for metallic crunch, glass, water splash & shutter
    this.whiteNoiseBuffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const wData = this.whiteNoiseBuffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      wData[i] = Math.random() * 2 - 1;
    }

    // Procedural engine, wind and tyre-scrub beds
    this.highway = new HighwayAudio(ctx, worldBus, this.whiteNoiseBuffer, this.noiseBuffer);
    this.engine = new EngineVoice(ctx, this.noiseBuffer, limiter);

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 220;
    this.windFilter.Q.value = 0.65;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;

    windSrc.connect(this.windFilter).connect(this.windGain).connect(worldBus);
    windSrc.start();

    const scrubSrc = ctx.createBufferSource();
    scrubSrc.buffer = this.noiseBuffer;
    scrubSrc.loop = true;

    this.scrubFilter = ctx.createBiquadFilter();
    this.scrubFilter.type = 'bandpass';
    this.scrubFilter.frequency.value = 1450;
    this.scrubFilter.Q.value = 6.5;

    this.scrubGain = ctx.createGain();
    this.scrubGain.gain.value = 0;

    scrubSrc.connect(this.scrubFilter).connect(this.scrubGain).connect(worldBus);
    scrubSrc.start();

    // Authentic Indian dual-tone brassy horn (Roots/Minda disc & windtone)
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;

    const hornDrive = ctx.createWaveShaper();
    hornDrive.curve = makeSaturationCurve(2.2);

    this.hornFormant = ctx.createBiquadFilter();
    this.hornFormant.type = 'bandpass';
    this.hornFormant.frequency.value = this.hornFreqs[2];
    this.hornFormant.Q.value = 1.6;

    const hornPeak = ctx.createBiquadFilter();
    hornPeak.type = 'peaking';
    hornPeak.frequency.value = 1950;
    hornPeak.Q.value = 2.0;
    hornPeak.gain.value = 4.5;

    const [f1, f2] = this.hornFreqs;
    this.hornOsc1 = ctx.createOscillator();
    this.hornOsc1.type = 'sawtooth';
    this.hornOsc1.frequency.value = f1;

    this.hornOsc2 = ctx.createOscillator();
    this.hornOsc2.type = 'sawtooth';
    this.hornOsc2.frequency.value = f2;

    this.hornSub = ctx.createOscillator();
    this.hornSub.type = 'triangle';
    this.hornSub.frequency.value = f1 * 0.5;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.28;

    this.hornOsc1.connect(hornDrive);
    this.hornOsc2.connect(hornDrive);
    this.hornSub.connect(subGain).connect(hornDrive);
    hornDrive.connect(this.hornFormant).connect(hornPeak).connect(this.hornGain);
    this.hornGain.connect(worldBus);

    // Subtle open-road stereo slapback for the horn so it feels loud and outdoors
    const slapDelayL = ctx.createDelay(0.15);
    slapDelayL.delayTime.value = 0.052;
    const slapPanL = ctx.createStereoPanner();
    slapPanL.pan.value = -0.65;
    const slapGain = ctx.createGain();
    slapGain.gain.value = 0.16;
    this.hornGain.connect(slapDelayL).connect(slapPanL).connect(slapGain).connect(worldBus);

    const slapDelayR = ctx.createDelay(0.15);
    slapDelayR.delayTime.value = 0.089;
    const slapPanR = ctx.createStereoPanner();
    slapPanR.pan.value = 0.65;
    this.hornGain.connect(slapDelayR).connect(slapPanR).connect(slapGain);

    this.hornOsc1.start();
    this.hornOsc2.start();
    this.hornSub.start();
  }

  private panConnect(node: AudioNode, pan: number, dest: AudioNode): void {
    if (this.ctx && typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.01) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.9, Math.min(0.9, pan));
      node.connect(p).connect(dest);
    } else {
      node.connect(dest);
    }
  }

  setRide(ride: TDPlayerRideId): void {
    this.engine?.setRide(ride);
  }

  updateRoad(...args: Parameters<HighwayAudio['update']>) {
    this.highway?.update(...args);
  }

  trafficHorn(...args: Parameters<HighwayAudio['honk']>) {
    this.highway?.honk(...args);
  }

  stopEngine(): void {
    this.highway?.stop();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.engine?.silence();
    this.windGain?.gain.setTargetAtTime(0, now, 0.08);
    this.scrubGain?.gain.setTargetAtTime(0, now, 0.06);
    if (this.ownsCtx && this.suspendTimer === null) {
      this.suspendTimer = window.setTimeout(() => {
        this.suspendTimer = null;
        if (this.ownsCtx && this.ctx && this.ctx.state === 'running') {
          void this.ctx.suspend();
        }
      }, 450);
    }
  }

  updateEngine(revs: number, speedKmh: number, gear: number, throttle: boolean, shifting: boolean, tireScrub: number): void {
    if (!this.ctx) return;
    this.ensureRunning();
    const now = this.ctx.currentTime;
    this.engine?.update(revs, speedKmh, gear, throttle, shifting);

    if (this.windGain && this.windFilter) {
      const speedRatio = Math.max(0, Math.min(1, (speedKmh - 28) / 132));
      this.windGain.gain.setTargetAtTime(speedRatio * speedRatio * 0.14, now, 0.08);
      this.windFilter.frequency.setTargetAtTime(185 + speedRatio * 540, now, 0.08);
    }

    if (this.scrubGain && this.scrubFilter) {
      this.scrubGain.gain.setTargetAtTime(tireScrub * 0.085, now, 0.04);
      this.scrubFilter.frequency.setTargetAtTime(1250 + tireScrub * 480, now, 0.05);
    }
  }

  setHorn(pressed: boolean): void {
    if (!this.ctx || !this.hornGain || !this.hornOsc1 || !this.hornOsc2 || pressed === this.isHornActive) return;
    if (pressed) this.ensureRunning();
    this.isHornActive = pressed;
    const now = this.ctx.currentTime;
    if (pressed) {
      // Quick pitch-up transient mimics an electromagnetic disc / air horn coming up to resonance
      const [f1, f2] = this.hornFreqs;
      this.hornOsc1.frequency.cancelScheduledValues(now);
      this.hornOsc2.frequency.cancelScheduledValues(now);
      this.hornOsc1.frequency.setValueAtTime(f1 * 0.94, now);
      this.hornOsc1.frequency.exponentialRampToValueAtTime(f1, now + 0.022);
      this.hornOsc2.frequency.setValueAtTime(f2 * 0.94, now);
      this.hornOsc2.frequency.exponentialRampToValueAtTime(f2, now + 0.024);
      const lvl = this.vehicleProfile === 'bike' ? 0.12 : this.vehicleProfile === 'diesel' ? 0.16 : 0.14;
      this.hornGain.gain.setTargetAtTime(lvl, now, 0.014);
    } else {
      this.hornGain.gain.setTargetAtTime(0, now, 0.024);
    }
  }

  /** Stereo Doppler pass whoosh + aerodynamic bow-wave thump (heavier for trucks/buses). */
  playPassWhoosh(heavy: boolean, pan: number, speedFactor = 1): void {
    if (!this.ctx || !this.noiseBuffer || !this.worldBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const clampedSpeed = Math.min(1.45, Math.max(0.5, speedFactor));
    const dur = (heavy ? 0.48 : 0.28) / Math.sqrt(clampedSpeed);

    // 1. High-speed air rush with Doppler pitch drop
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq = (heavy ? 540 : 1050) * clampedSpeed;
    const endFreq = heavy ? 95 : 190;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    filter.Q.value = heavy ? 1.15 : 1.7;

    const gain = ctx.createGain();
    const peak = (heavy ? 0.28 : 0.15) * Math.min(1.3, clampedSpeed);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + dur * 0.28);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter).connect(gain);
    this.panConnect(gain, pan, this.worldBus);
    src.start(now, Math.random() * 1.1, dur + 0.05);

    // 2. Aerodynamic pressure wave ("thump-whoom") right at closest approach
    const bow = ctx.createOscillator();
    bow.type = 'sine';
    bow.frequency.setValueAtTime(heavy ? 88 : 132, now);
    bow.frequency.exponentialRampToValueAtTime(heavy ? 32 : 52, now + dur * 0.72);
    const bowGain = ctx.createGain();
    const bowPeak = (heavy ? 0.24 : 0.09) * Math.min(1.2, clampedSpeed);
    bowGain.gain.setValueAtTime(0.0001, now);
    bowGain.gain.linearRampToValueAtTime(bowPeak, now + dur * 0.22);
    bowGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.78);
    bow.connect(bowGain);
    this.panConnect(bowGain, pan * 0.85, this.worldBus);
    bow.start(now);
    bow.stop(now + dur * 0.82);
  }

  playNearMiss(combo = 1): void {
    this.playPassWhoosh(false, 0, 1.3);
    this.playChime(1 + Math.min(combo - 1, 6) * 0.08);
  }

  /** Rich harmonic two-note chime that climbs cleanly with combo multiplier. */
  playChime(pitchMult = 1): void {
    if (!this.ctx || !this.uiBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const base = 523.25 * pitchMult; // C5 scaled
    const notes: Array<[number, number, number, number]> = [
      [base, 0, 0.16, 0.068],
      [base * 1.498, 0.045, 0.22, 0.058], // Perfect fifth
      [base * 2.0, 0.065, 0.26, 0.032],   // Octave shimmer
    ];
    for (const [freq, delay, dur, amp] of notes) {
      const t = now + delay;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(amp, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.uiBus);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  /** Slipstream / clean-triple nitro surge: sub ignition + rising turbine + harmonic lift. */
  playBoost(): void {
    if (!this.ctx || !this.noiseBuffer || !this.worldBus || !this.uiBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Deep ignition punch
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(64, now);
    sub.frequency.exponentialRampToValueAtTime(148, now + 0.16);
    sub.frequency.exponentialRampToValueAtTime(48, now + 0.44);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.28, now + 0.03);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);
    sub.connect(subGain).connect(this.worldBus);
    sub.start(now);
    sub.stop(now + 0.48);

    // 2. Rising pressurized air / turbine roar
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.34);
    filter.Q.value = 1.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    src.connect(filter).connect(gain).connect(this.worldBus);
    src.start(now, 0.2, 0.52);

    // 3. Uplifting turbine/synth harmonic sweep
    for (const [f0, f1, amp] of [[220, 440, 0.045], [330, 660, 0.035]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f1, now + 0.36);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(750, now);
      lp.frequency.exponentialRampToValueAtTime(2800, now + 0.34);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      osc.connect(lp).connect(g).connect(this.uiBus);
      osc.start(now);
      osc.stop(now + 0.45);
    }
  }

  /** Crisp DSLR speed-camera mechanical shutter clack + strobe capacitor ping. */
  playCameraFlash(): void {
    if (!this.ctx || !this.whiteNoiseBuffer || !this.uiBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Two mechanical shutter blades ("ka-chk")
    for (const [delay, hz, dur, amp] of [[0, 2600, 0.028, 0.16], [0.042, 3400, 0.035, 0.14]] as const) {
      const t = now + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = hz;
      bp.Q.value = 1.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(bp).connect(g).connect(this.uiBus);
      src.start(t, Math.random() * 0.5, dur + 0.01);
    }

    // Subtle high-voltage flash strobe recharge chirp
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650, now + 0.05);
    osc.frequency.exponentialRampToValueAtTime(2480, now + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now + 0.05);
    g.gain.linearRampToValueAtTime(0.045, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(g).connect(this.uiBus);
    osc.start(now + 0.05);
    osc.stop(now + 0.26);
  }

  /** Gritty metallic guardrail / vehicle sideswipe scrape with sparks & chassis thud. */
  playScrape(intensity = 0.65, pan = 0): void {
    if (!this.ctx || !this.whiteNoiseBuffer || !this.worldBus || !this.crashShaper) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const lvl = Math.max(0.3, Math.min(1.25, intensity));

    // 1. Harsh metallic grind noise
    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1850 + Math.random() * 450, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.28);
    bp.Q.value = 3.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.26 * lvl, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.31);

    src.connect(bp).connect(gain);
    this.panConnect(gain, pan, this.crashShaper);
    src.start(now, Math.random() * 0.8, 0.34);

    // 2. Metallic screech resonance
    const screech = ctx.createOscillator();
    screech.type = 'sawtooth';
    screech.frequency.setValueAtTime(1240 + Math.random() * 260, now);
    screech.frequency.exponentialRampToValueAtTime(640, now + 0.22);
    const sbp = ctx.createBiquadFilter();
    sbp.type = 'bandpass';
    sbp.frequency.value = 1500;
    sbp.Q.value = 5.5;
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.065 * lvl, now);
    sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    screech.connect(sbp).connect(sGain);
    this.panConnect(sGain, pan, this.worldBus);
    screech.start(now);
    screech.stop(now + 0.26);

    // 3. Body panel thump
    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(112, now);
    thump.frequency.exponentialRampToValueAtTime(36, now + 0.16);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(0.28 * lvl, now);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    thump.connect(tGain);
    this.panConnect(tGain, pan * 0.6, this.worldBus);
    thump.start(now);
    thump.stop(now + 0.2);
  }

  /** Hollow rubber traffic cone bounce OR heavy water-filled barrier thud + water slosh. */
  playKnock(heavy = false, pan = 0): void {
    if (!this.ctx || !this.whiteNoiseBuffer || !this.worldBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const hit = (delay: number, scale: number) => {
      const t = now + delay;
      // Hollow shell transient
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer!;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(heavy ? 360 : 840, t);
      bp.frequency.exponentialRampToValueAtTime(heavy ? 140 : 420, t + (heavy ? 0.18 : 0.08));
      bp.Q.value = heavy ? 3.2 : 4.8;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime((heavy ? 0.36 : 0.22) * scale, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (heavy ? 0.22 : 0.1));
      src.connect(bp).connect(gain);
      this.panConnect(gain, pan, this.worldBus!);
      src.start(t, Math.random() * 0.5, 0.26);

      // Resonant hollow drum body
      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(heavy ? 155 : 290, t);
      body.frequency.exponentialRampToValueAtTime(heavy ? 52 : 125, t + (heavy ? 0.14 : 0.08));
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime((heavy ? 0.34 : 0.19) * scale, t);
      bGain.gain.exponentialRampToValueAtTime(0.0001, t + (heavy ? 0.18 : 0.11));
      body.connect(bGain);
      this.panConnect(bGain, pan, this.worldBus!);
      body.start(t);
      body.stop(t + 0.2);
    };

    hit(0, 1.0);
    if (!heavy) {
      // Secondary bounce as the cone lands back on the road
      hit(0.14 + Math.random() * 0.05, 0.42);
    } else {
      // Water-filled barrier slosh / burst spray
      const slosh = ctx.createBufferSource();
      slosh.buffer = this.whiteNoiseBuffer;
      const sbp = ctx.createBiquadFilter();
      sbp.type = 'bandpass';
      sbp.frequency.setValueAtTime(620, now + 0.02);
      sbp.frequency.exponentialRampToValueAtTime(2400, now + 0.14);
      sbp.frequency.exponentialRampToValueAtTime(480, now + 0.38);
      sbp.Q.value = 1.4;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now + 0.02);
      sg.gain.linearRampToValueAtTime(0.24, now + 0.07);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      slosh.connect(sbp).connect(sg);
      this.panConnect(sg, pan, this.worldBus);
      slosh.start(now + 0.02, Math.random() * 0.7, 0.45);
    }
  }

  /** Multi-layered crash: sub-bass impact + sheet-metal crunch + chassis clang + glass/debris tail. */
  playCrash(intensity = 0.9, pan = 0): void {
    if (!this.ctx || !this.whiteNoiseBuffer || !this.worldBus || !this.crashShaper) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const lvl = Math.max(0.35, Math.min(1.25, intensity));

    // 1. Heavy low-end chassis impact punch (saturated for weight)
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(148, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.36);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.46 * lvl, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    sub.connect(subGain);
    this.panConnect(subGain, pan * 0.45, this.crashShaper);
    sub.start(now);
    sub.stop(now + 0.44);

    // 2. Crumpling sheet-metal crunch burst
    const crunch = ctx.createBufferSource();
    crunch.buffer = this.whiteNoiseBuffer;
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = 'bandpass';
    cFilter.frequency.setValueAtTime(1350, now);
    cFilter.frequency.exponentialRampToValueAtTime(240, now + 0.34);
    cFilter.Q.value = 1.25;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(0.42 * lvl, now);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    crunch.connect(cFilter).connect(cGain);
    this.panConnect(cGain, pan, this.crashShaper);
    crunch.start(now, Math.random() * 0.8, 0.42);

    // 3. Inharmonic metallic chassis ring/clang
    for (const [hz, dur, amp] of [[318, 0.24, 0.11], [547, 0.19, 0.085], [892, 0.14, 0.055]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(hz * (0.94 + Math.random() * 0.12), now);
      osc.frequency.exponentialRampToValueAtTime(hz * 0.72, now + dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = hz * 1.4;
      bp.Q.value = 3.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp * lvl, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(bp).connect(g);
      this.panConnect(g, pan, this.worldBus);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    // 4. Staggered glass / flying debris scatter tail for medium-to-heavy crashes
    const shards = lvl > 0.65 ? 6 : 3;
    for (let i = 0; i < shards; i++) {
      const delay = 0.045 + i * 0.042 + Math.random() * 0.04;
      const t = now + delay;
      const shard = ctx.createBufferSource();
      shard.buffer = this.whiteNoiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 3200 + Math.random() * 3400;
      hp.Q.value = 7.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime((0.095 - i * 0.01) * lvl, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
      shard.connect(hp).connect(g);
      this.panConnect(g, Math.max(-0.85, Math.min(0.85, pan + (Math.random() - 0.5) * 0.9)), this.worldBus);
      shard.start(t, Math.random() * 0.9, 0.08);
    }
  }

  /** Satisfying metallic punch + resonant confirmation when knocking down a vehicle. */
  playTakedown(pan = 0): void {
    if (!this.ctx || !this.uiBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const hit = ctx.createOscillator();
    hit.type = 'triangle';
    hit.frequency.setValueAtTime(196, now);
    hit.frequency.exponentialRampToValueAtTime(98, now + 0.14);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.16, now);
    hg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    hit.connect(hg);
    this.panConnect(hg, pan * 0.5, this.uiBus);
    hit.start(now);
    hit.stop(now + 0.2);

    // Crisp two-tone victory metallic sting
    for (const [freq, delay, amp] of [[440, 0.02, 0.055], [659.25, 0.075, 0.065]] as const) {
      const t = now + delay;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(g).connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.26);
    }
  }
}

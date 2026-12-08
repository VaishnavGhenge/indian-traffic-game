import type { TDPlayerRideId } from '../topdown/TopDownTypes';
import { EngineVoice } from './EngineVoice';

/**
 * Procedural Web Audio automotive sound engine:
 * - Ride-specific engine, intake, and turbo voices
 * - Speed-scaled cabin wind & asphalt tire hum
 * - Hard brake / swerve tire scrub
 * - Dual-tone Indian car horn (H)
 * - Stereo Doppler air whoosh when passing traffic
 * - Sideswipe metallic scrape, slipstream boost whoosh, speed-camera shutter, & combo chime
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private engine: EngineVoice | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  private scrubGain: GainNode | null = null;
  private scrubFilter: BiquadFilterNode | null = null;

  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;
  private isHornActive = false;
  private noiseBuffer: AudioBuffer | null = null;
  private vehicleProfile: 'petrol' | 'diesel' | 'rally' | 'bike' = 'petrol';

  setVehicleProfile(profile: 'petrol' | 'diesel' | 'rally' | 'bike'): void {
    this.vehicleProfile = profile;
    if (this.ctx && this.hornOsc1 && this.hornOsc2) {
      const now = this.ctx.currentTime;
      if (profile === 'bike') {
        this.hornOsc1.frequency.setTargetAtTime(495, now, 0.02);
        this.hornOsc2.frequency.setTargetAtTime(615, now, 0.02);
      } else if (profile === 'diesel') {
        this.hornOsc1.frequency.setTargetAtTime(345, now, 0.02);
        this.hornOsc2.frequency.setTargetAtTime(432, now, 0.02);
      } else {
        this.hornOsc1.frequency.setTargetAtTime(405, now, 0.02);
        this.hornOsc2.frequency.setTargetAtTime(510, now, 0.02);
      }
    }
  }

  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    // Shared 2-second brown/pink-weighted noise buffer for wind, tire scrub, scrape & whooshes
    const bufLen = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.035 * white) / 1.035;
      data[i] = lastOut * 2.8 + white * 0.14;
    }

    this.engine = new EngineVoice(this.ctx, this.noiseBuffer);

    // Cabin wind & asphalt tire rumble
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 220;
    this.windFilter.Q.value = 0.65;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;

    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.ctx.destination);
    windSrc.start();

    // Tire scrub / hard brake chirp
    const scrubSrc = this.ctx.createBufferSource();
    scrubSrc.buffer = this.noiseBuffer;
    scrubSrc.loop = true;

    this.scrubFilter = this.ctx.createBiquadFilter();
    this.scrubFilter.type = 'bandpass';
    this.scrubFilter.frequency.value = 1450;
    this.scrubFilter.Q.value = 6.5;

    this.scrubGain = this.ctx.createGain();
    this.scrubGain.gain.value = 0;

    scrubSrc.connect(this.scrubFilter);
    this.scrubFilter.connect(this.scrubGain);
    this.scrubGain.connect(this.ctx.destination);
    scrubSrc.start();

    // Dual-tone car horn (405 Hz + 510 Hz classic Swift/Indian dual horn)
    this.hornGain = this.ctx.createGain();
    this.hornGain.gain.value = 0;

    const hornFilter = this.ctx.createBiquadFilter();
    hornFilter.type = 'bandpass';
    hornFilter.frequency.value = 880;
    hornFilter.Q.value = 1.4;

    this.hornOsc1 = this.ctx.createOscillator();
    this.hornOsc1.type = 'sawtooth';
    this.hornOsc1.frequency.value = 405;

    this.hornOsc2 = this.ctx.createOscillator();
    this.hornOsc2.type = 'sawtooth';
    this.hornOsc2.frequency.value = 510;

    this.hornOsc1.connect(hornFilter);
    this.hornOsc2.connect(hornFilter);
    hornFilter.connect(this.hornGain);
    this.hornGain.connect(this.ctx.destination);

    this.hornOsc1.start();
    this.hornOsc2.start();
  }

  setRide(ride: TDPlayerRideId): void {
    this.engine?.setRide(ride);
  }

  stopEngine(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.engine?.silence();
    this.windGain?.gain.setTargetAtTime(0, now, 0.08);
    this.scrubGain?.gain.setTargetAtTime(0, now, 0.06);
  }

  updateEngine(rpmNorm: number, speedKmh: number, throttle: boolean, shifting: boolean, tireScrub: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.engine?.update(rpmNorm, throttle, shifting);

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
    if (!this.ctx || !this.hornGain || pressed === this.isHornActive) return;
    this.isHornActive = pressed;
    this.hornGain.gain.setTargetAtTime(pressed ? 0.11 : 0, this.ctx.currentTime, 0.02);
  }

  playPassWhoosh(heavy: boolean, pan: number, speedFactor = 1): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dur = heavy ? 0.44 : 0.25;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq = (heavy ? 480 : 840) * Math.max(0.75, speedFactor);
    const endFreq = heavy ? 115 : 220;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    filter.Q.value = heavy ? 1.3 : 1.8;

    const gain = this.ctx.createGain();
    const peak = (heavy ? 0.22 : 0.12) * Math.min(1.25, Math.max(0.45, speedFactor));
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + dur * 0.34);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      src.connect(filter);
      filter.connect(gain);
      gain.connect(panner);
      panner.connect(this.ctx.destination);
    } else {
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
    }

    src.start(now, Math.random() * 1.1, dur + 0.05);
  }

  playNearMiss(combo = 1): void {
    this.playPassWhoosh(false, 0, 1.3);
    this.playChime(1 + Math.min(combo - 1, 6) * 0.08);
  }

  playChime(pitchMult = 1): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587 * pitchMult, now);
    osc.frequency.exponentialRampToValueAtTime(880 * pitchMult, now + 0.09);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playBoost(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.28);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, 0.2, 0.36);
  }

  playCameraFlash(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.setValueAtTime(1960, now + 0.06);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playScrape(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.26);
    bp.Q.value = 3.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, 0.4, 0.3);

    // Sub thump
    const thump = this.ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(95, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const tGain = this.ctx.createGain();
    tGain.gain.setValueAtTime(0.26, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    thump.connect(tGain);
    tGain.connect(this.ctx.destination);
    thump.start(now);
    thump.stop(now + 0.21);
  }

  playCrash(): void {
    if (!this.ctx) return;
    this.playScrape();
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.42);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.48);
  }
}

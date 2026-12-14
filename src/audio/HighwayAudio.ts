import type { TDVehicleKind } from '../topdown/TopDownTypes';
import { trafficHorn } from './TrafficHorn';

/** Continuous tyre, rain and traffic layers. One graph per audio context. */
export class HighwayAudio {
  private output: GainNode;
  private rain: GainNode;
  private traffic: GainNode;
  private squeal: GainNode;
  private tone: OscillatorNode;
  private nextThunder = 0;
  private nextHorn = 0;
  private nextUpdate = 0;
  private running = false;

  constructor(private ctx: AudioContext, bus: AudioNode, white: AudioBuffer, private rumble: AudioBuffer) {
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    this.output.connect(bus);
    const bed = (buffer: AudioBuffer, frequency: number, rate: number) => {
      const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = rate;
      filter.type = 'bandpass';
      filter.frequency.value = frequency;
      filter.Q.value = .65;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.output);
      src.start();
      return gain;
    };
    this.rain = bed(white, 3700, .94);
    this.traffic = bed(rumble, 170, .73);
    this.squeal = ctx.createGain();
    this.squeal.gain.value = 0;
    this.tone = ctx.createOscillator();
    this.tone.type = 'triangle';
    this.tone.connect(this.squeal).connect(this.output);
    this.tone.start();
  }

  update(raining: boolean, storm: boolean, speed: number, slip: number, nearby: number) {
    const now = this.ctx.currentTime;
    if (!this.running) {
      this.running = true;
      this.nextThunder = now + 4;
      this.output.gain.setTargetAtTime(1, now, .08);
    }
    if (now < this.nextUpdate) return;
    this.nextUpdate = now + .04;
    const rush = Math.min(1, speed / 42);
    this.rain.gain.setTargetAtTime(raining ? .047 + .058 * rush + .009 * Math.sin(now * 1.7) : 0, now, .18);
    this.traffic.gain.setTargetAtTime(.015 + Math.min(.18, nearby * .035), now, .28);
    this.tone.frequency.setTargetAtTime(620 + 375 * rush + 190 * slip + 31 * Math.sin(now * 39), now, .025);
    this.squeal.gain.setTargetAtTime(Math.max(0, slip - .27) * rush * (raining ? .035 : .095), now, .045);
    if (storm && now >= this.nextThunder) {
      this.nextThunder = now + 13 + Math.random() * 15;
      for (const delay of [0, .32, .95]) {
        const src = this.ctx.createBufferSource(), lp = this.ctx.createBiquadFilter(), gain = this.ctx.createGain();
        const at = now + delay;
        src.buffer = this.rumble;
        src.playbackRate.value = .48 - delay * .17;
        lp.frequency.setValueAtTime(390, at);
        lp.frequency.exponentialRampToValueAtTime(70, at + 1.9);
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(.55 - delay * .2, at + .095);
        gain.gain.exponentialRampToValueAtTime(.0001, at + 3);
        src.connect(lp).connect(gain).connect(this.output);
        src.start(at);
        src.stop(at + 3.1);
      }
    }
  }

  honk(kind: TDVehicleKind, lateral: number, distance: number) {
    const now = this.ctx.currentTime;
    if (now < this.nextHorn || distance >= 35) return;
    this.nextHorn = now + 1.65;
    trafficHorn(this.ctx, this.output, kind, Math.tanh(lateral / 4), .14 * (1 - distance / 35));
  }

  stop() {
    this.running = false;
    this.output.gain.setTargetAtTime(0, this.ctx.currentTime, .035);
  }
}

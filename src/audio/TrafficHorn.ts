import { TD_VEHICLE_SPECS, type TDVehicleKind } from '../topdown/TopDownTypes';

/** Short dual-tone disc or air horn, positioned relative to the driver. */
export function trafficHorn(ctx: BaseAudioContext, bus: AudioNode, kind: TDVehicleKind, pan: number, level: number) {
  const t = ctx.currentTime;
  const heavy = TD_VEHICLE_SPECS[kind].isHeavy;
  const isAuto = kind === 'auto';
  const bike = TD_VEHICLE_SPECS[kind].isTwoWheeler;
  const f = heavy ? 226 : isAuto ? 545 : bike ? 488 : 408;
  const ratio = heavy ? 1.25 : isAuto ? 1.19 : 1.26;
  const stereo = ctx.createStereoPanner();
  stereo.pan.value = pan;
  stereo.connect(bus);

  const formant = ctx.createBiquadFilter();
  formant.type = 'bandpass';
  formant.frequency.value = heavy ? 620 : isAuto ? 1320 : 1020;
  formant.Q.value = 1.65;
  formant.connect(stereo);

  const gain = ctx.createGain();
  gain.connect(formant);
  const dur = heavy ? .52 : isAuto ? .18 : .24;
  const end = t + dur;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(level * 1.45, t + .016);
  gain.gain.setValueAtTime(level * 1.3, end - .045);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  for (const multiple of [1, ratio]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f * multiple * 0.96, t);
    osc.frequency.exponentialRampToValueAtTime(f * multiple, t + 0.028);
    osc.connect(gain);
    osc.start(t);
    osc.stop(end + 0.01);
  }
}

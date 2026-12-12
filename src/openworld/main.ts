import { CityRenderer, TimeOfDay } from './CityRenderer';
import { OpenWorldSim, OWInput } from './OpenWorldSim';
import { BLOCK, ROAD_HALF, areaName, hasSignal, lotAt, signalFor } from './CityMap';
import { SoundEngine } from '../audio/SoundEngine';
import { RoadAudio } from '../audio/RoadAudio';
import type { TDAgent, TDPlayer } from '../topdown/TopDownSim';
import { TD_PLAYER_SPECS, TDPlayerRideId } from '../topdown/TopDownTypes';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('ow-canvas');
const loading = $('ow-loading');
const menu = $('ow-menu');
const hud = $('ow-hud');
const toastEl = $('ow-toast');
const mapCanvas = $<HTMLCanvasElement>('ow-map');
const map = mapCanvas.getContext('2d')!;

const renderer = new CityRenderer(canvas);
const sim = new OpenWorldSim();
const sound = new SoundEngine();
const roadAudio = new RoadAudio();

let ride: TDPlayerRideId = 'swift';
let time: TimeOfDay = 'day';
let traffic = 70;
let playing = false;
let takedowns = 0;
let challans = 0;
let blinker: -1 | 0 | 1 = 0;
const input: OWInput & { horn: boolean } = { throttle: false, brake: false, handbrake: false, left: false, right: false, horn: false };

function choose(groupId: string, attr: string, onPick: (value: string) => void): void {
  const group = $(groupId);
  group.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      group.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
      onPick(btn.dataset[attr]!);
    });
  });
}
choose('ow-rides', 'ride', v => { ride = v as TDPlayerRideId; });
choose('ow-times', 'time', v => { time = v as TimeOfDay; renderer.setTime(time); });
choose('ow-traffic', 'traffic', v => { traffic = Number(v); });

let toastTimer = 0;
function toast(text: string, seconds = 2): void {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  toastTimer = seconds;
}

$('ow-start').addEventListener('click', start);
function start(): void {
  roadAudio.init();
  sound.init(roadAudio.getContext(), true);
  sound.setVehicleProfile(TD_PLAYER_SPECS[ride].soundProfile);
  if (sim.player.ride !== ride || !sim.cars.length) {
    sim.reset(ride);
    takedowns = challans = 0;
  }
  sim.trafficTarget = traffic;
  menu.classList.add('hidden');
  hud.classList.remove('hidden');
  playing = true;
  toast(areaName(sim.player.x, sim.player.z).toUpperCase(), 2.2);
}

function openMenu(): void {
  playing = false;
  for (const k of ['throttle', 'brake', 'handbrake', 'left', 'right', 'horn'] as const) input[k] = false;
  sound.setHorn(false);
  roadAudio.stop();
  menu.classList.remove('hidden');
  $('ow-start').textContent = 'Resume';
}

const keyMap: Record<string, keyof typeof input> = {
  KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'handbrake', KeyH: 'horn',
};
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { if (playing) openMenu(); else if (sim.cars.length) start(); return; }
  if (!playing) return;
  const k = keyMap[e.code];
  if (k) { input[k] = true; e.preventDefault(); }
  if (e.repeat) return;
  if (e.code === 'KeyC') toast(`Camera · ${renderer.cycleCamera()}`, 1.2);
  if (e.code === 'KeyN') {
    time = time === 'day' ? 'sunset' : time === 'sunset' ? 'night' : 'day';
    renderer.setTime(time);
    toast(time, 1.2);
  }
  if (e.code === 'KeyR') { sim.recover(); toast('Back on the road', 1.2); }
  if (e.code === 'KeyQ') blinker = blinker === -1 ? 0 : -1;
  if (e.code === 'KeyE') blinker = blinker === 1 ? 0 : 1;
});
window.addEventListener('keyup', (e) => {
  const k = keyMap[e.code];
  if (k) input[k] = false;
});
window.addEventListener('blur', () => { if (playing) openMenu(); });
window.addEventListener('resize', () => renderer.resize());

// The shared road audio expects a highway player and traffic in road coordinates.
// Map the open world into a frame where s points along the player's heading.
const audioPlayer = {
  s: 100000, lateral: -7, speed: 0, vLong: 0, rideId: 'swift', halfW: 0.9, gear: 1,
  shiftTimer: 0, reverse: false, rpmNorm: 0.2,
} as unknown as TDPlayer;
const audioAgents: TDAgent[] = [];
function updateAudio(slip: number): void {
  const p = sim.player;
  Object.assign(audioPlayer, {
    s: 100000 + p.odometer, speed: Math.max(0, p.u), vLong: p.u, rideId: p.ride, halfW: p.halfW,
    gear: p.gear, shiftTimer: p.shiftTimer, reverse: p.reverse, rpmNorm: p.rpmNorm,
  });
  audioAgents.length = 0;
  const fx = Math.cos(p.h);
  const fz = Math.sin(p.h);
  for (const c of sim.cars) {
    const dx = c.x - p.x;
    const dz = c.z - p.z;
    if (Math.abs(dx) > 50 || Math.abs(dz) > 50) continue;
    const same = Math.cos(c.h - p.h);
    audioAgents.push({
      id: c.id, kind: c.kind, s: audioPlayer.s + dx * fx + dz * fz, lateral: -7 + (-dx * fz + dz * fx),
      speed: c.wreck ? 0 : c.speed, direction: same >= 0 ? 1 : -1, braking: c.braking, lane: 0, pendingLane: 0,
    } as unknown as TDAgent);
  }
  const loaded = p.reverse ? input.brake && !input.throttle : input.throttle && !input.brake;
  roadAudio.update(audioPlayer, audioAgents, loaded, Math.abs(p.u) > 5 ? slip : 0, false,
    renderer.cameraMode === 'hood', true, 0);
  sound.setHorn(input.horn);
}

function drawMap(): void {
  const p = sim.player;
  const w = mapCanvas.width;
  const k = w / 300; // 300 m across
  map.clearRect(0, 0, w, w);
  map.save();
  map.beginPath();
  map.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2);
  map.clip();
  map.fillStyle = '#1b2331';
  map.fillRect(0, 0, w, w);
  map.translate(w / 2, w / 2);
  map.rotate(-Math.PI / 2 - p.h);
  const i0 = Math.floor((p.x - 220) / BLOCK);
  const i1 = Math.ceil((p.x + 220) / BLOCK);
  const j0 = Math.floor((p.z - 220) / BLOCK);
  const j1 = Math.ceil((p.z + 220) / BLOCK);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const lot = lotAt(i, j);
    const x0 = (i * BLOCK + ROAD_HALF - p.x) * k;
    const z0 = (j * BLOCK + ROAD_HALF - p.z) * k;
    const size = (BLOCK - 2 * ROAD_HALF) * k;
    map.fillStyle = lot.kind === 'park' ? '#2f5a35' : lot.kind === 'ground' ? '#5b4a38' : '#2b3443';
    map.fillRect(x0, z0, size, size);
    map.fillStyle = '#4b5567';
    for (const b of lot.buildings) map.fillRect((b.x - b.w / 2 - p.x) * k, (b.z - b.d / 2 - p.z) * k, b.w * k, b.d * k);
    if (hasSignal(i, j)) {
      const s = signalFor(i, j, Math.abs(Math.cos(p.h)) > Math.abs(Math.sin(p.h)), sim.time);
      map.fillStyle = s === 'green' ? '#22c55e' : s === 'amber' ? '#f59e0b' : '#ef4444';
      map.beginPath();
      map.arc((i * BLOCK - p.x) * k, (j * BLOCK - p.z) * k, 3, 0, Math.PI * 2);
      map.fill();
    }
  }
  for (const c of sim.cars) {
    const x = (c.x - p.x) * k;
    const z = (c.z - p.z) * k;
    if (Math.abs(x) > w || Math.abs(z) > w) continue;
    map.fillStyle = c.wreck ? '#f97316' : '#cbd5e1';
    map.fillRect(x - 2, z - 2, 4, 4);
  }
  map.restore();
  // Player arrow, always pointing up.
  map.fillStyle = '#fbbf24';
  map.beginPath();
  map.moveTo(w / 2, w / 2 - 9);
  map.lineTo(w / 2 + 6, w / 2 + 7);
  map.lineTo(w / 2 - 6, w / 2 + 7);
  map.closePath();
  map.fill();
}

const el = {
  speed: $('ow-speed'), gear: $('ow-gear'), area: $('ow-area'), odo: $('ow-odo'),
  takedowns: $('ow-takedowns'), challans: $('ow-challans'), signal: $('ow-signal'),
};
let lastArea = '';
let hudTimer = 0;
function updateHud(dt: number): void {
  const p = sim.player;
  el.speed.textContent = String(Math.round(Math.abs(p.u) * 3.6));
  el.gear.textContent = p.reverse ? 'R' : String(p.gear);
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.15;
  const area = areaName(p.x, p.z);
  if (area !== lastArea) {
    if (lastArea && playing) toast(area, 1.8);
    lastArea = area;
    el.area.textContent = area;
  }
  el.odo.textContent = `${(p.odometer / 1000).toFixed(1)} km`;
  el.takedowns.textContent = String(takedowns);
  el.challans.textContent = String(challans);
  const sig = sim.upcomingSignal();
  el.signal.classList.toggle('hidden', !sig);
  if (sig) {
    const dot = el.signal.querySelector('i') as HTMLElement;
    dot.style.background = dot.style.color = sig.signal === 'green' ? '#22c55e' : sig.signal === 'amber' ? '#f59e0b' : '#ef4444';
    (el.signal.querySelector('span') as HTMLElement).textContent = `${Math.round(sig.dist)} m`;
  }
  drawMap();
}

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  const h = dt / steps;
  let slip = 0;
  for (let n = 0; n < steps; n++) {
    const ev = sim.step(h, input, playing);
    slip = Math.max(slip, sim.player.slip);
    if (!playing) continue;
    if (ev.knocks) {
      takedowns += ev.knocks;
      sound.playTakedown(ev.impactPan);
      toast(`Takedown · ${takedowns}`, 1.6);
    }
    if (ev.impact > 2.5) {
      const severity = Math.min(1, ev.impact / 18);
      if (ev.impact > 7) sound.playCrash(severity, ev.impactPan);
      else sound.playScrape(severity, ev.impactPan);
    }
    if (ev.redLight) {
      challans++;
      sound.playCameraFlash();
      toast(`Red light jumped · e-challan ₹1,000`, 2.2);
    }
  }
  if (playing) updateAudio(slip);
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) toastEl.classList.remove('show');
  renderer.render(sim, dt, blinker);
  updateHud(dt);
}

renderer.init((pct, label) => {
  $('ow-load-fill').style.width = `${pct}%`;
  $('ow-load-label').textContent = label;
}).then(() => {
  renderer.setTime(time);
  sim.reset(ride);
  loading.classList.add('hidden');
  menu.classList.remove('hidden');
  requestAnimationFrame(frame);
}).catch((err) => {
  $('ow-load-label').textContent = `Could not load: ${String(err)}`;
});

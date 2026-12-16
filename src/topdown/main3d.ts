import { canEditRoom, showRoomSetting } from './RoomSettings';
import { DRIVER_COLORS, gridPosition, ROOM_CAPACITY } from './RaceGrid';
import { TurnSignals } from './TurnSignals';
import { setupGraphics } from './GraphicsQuality';
import { loadChoices, saveChoices, type Camera3D } from './Preferences';
import { RaceMinimap, type MinimapRacer } from './RaceMinimap';
import { RoadAudio } from '../audio/RoadAudio';
import type { Weather } from '../world/WeatherRig';
import '../style.css';
import { LanSocket, lanRequest, raceEndpoint } from './LanClient';
import type {
  AgentDyn,
  AgentMeta,
  LanServerMsg,
  PeerTick,
  Pose,
  PoseTuple,
  Racer,
  RaceStatus,
  RoomView,
  Session,
} from './LanProtocol';
import { SoundEngine } from '../audio/SoundEngine';
import { TDAgent, TDInput } from './TopDownSim';
import { Drive3DSim } from './Drive3DSim';
import { TopDown3DRenderer } from './TopDown3DRenderer';
import {
  TD_DIFFICULTIES,
  TD_LANDMARKS,
  TD_PLAYER_SPECS,
  TD_ROAD_LENGTH,
  TD_SPEED_CAM_S,
  TD_VEHICLE_SPECS,
  TDDifficulty,
  TDGameState,
  TDPlayerRideId,
} from './TopDownTypes';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const screenFlash = document.getElementById('screen-flash');
const countdownBanner = document.getElementById('countdown-banner')!;
const startScreen = document.getElementById('start-screen')!;
const hud = document.getElementById('hud')!;
const endScreen = document.getElementById('end-screen')!;

const tabSolo = document.getElementById('tab-solo') as HTMLButtonElement;
const tabLan = document.getElementById('tab-lan') as HTMLButtonElement;
const soloActions = document.getElementById('solo-actions')!;
const lanPanel = document.getElementById('lan-panel')!;
const lanSetup = document.getElementById('lan-setup')!;
const lanRoom = document.getElementById('lan-room')!;

const vehicleBtns = document.querySelectorAll<HTMLButtonElement>('#vehicle-buttons .vehicle-btn');
const diffBtns = document.querySelectorAll<HTMLButtonElement>('#difficulty-buttons .seg-btn');
const specName = document.getElementById('spec-name')!;
const specDrive = document.getElementById('spec-drive')!;
const specMass = document.getElementById('spec-mass')!;
const barSpeed = document.getElementById('bar-speed') as HTMLDivElement;
const valSpeed = document.getElementById('val-speed')!;
const barBrake = document.getElementById('bar-brake') as HTMLDivElement;
const valBrake = document.getElementById('val-brake')!;
const barGrip = document.getElementById('bar-grip') as HTMLDivElement;
const valGrip = document.getElementById('val-grip')!;
const dialMid = document.getElementById('dial-mid')!;
const dialMaxEl = document.getElementById('dial-max')!;
const startBtn = document.getElementById('start-btn') as HTMLButtonElement;
const restartBtn = document.getElementById('restart-btn') as HTMLButtonElement;
const lobbyBtn = document.getElementById('lobby-btn') as HTMLButtonElement;
const menuBtn = document.getElementById('menu-btn') as HTMLButtonElement;

const hudDist = document.getElementById('hud-dist')!;
const routeFill = document.getElementById('route-fill') as HTMLDivElement;
const minimap = new RaceMinimap(document.getElementById('race-minimap')!);
minimap.setRoute(TD_ROAD_LENGTH);
const landmarkNotice = document.getElementById('landmark-notice')!;
const hudClock = document.getElementById('hud-clock')!;
const clockChip = document.getElementById('clock-chip')!;
const hudScore = document.getElementById('hud-score')!;
const hudCombo = document.getElementById('hud-combo')!;
const toastBanner = document.getElementById('toast-banner')!;
const speedDial = document.getElementById('speed-dial')!;
const hudSpeed = document.getElementById('hud-speed')!;
const hudGear = document.getElementById('hud-gear')!;
const hudRpm = document.getElementById('hud-rpm') as HTMLDivElement;
const integrityPips = document.querySelectorAll<HTMLSpanElement>('#hud-integrity .integrity-pip');
const hudBodyPct = document.getElementById('hud-body-pct');
const hudDraftTag = document.getElementById('hud-draft-tag')!;
const loadingScreen = document.getElementById('loading-screen');
const loadingStatus = document.getElementById('loading-status');
const loadingBar = document.getElementById('loading-bar') as HTMLDivElement | null;
const viewSwitchLink = document.querySelector<HTMLAnchorElement>('.view-switch-link');

const endBadge = document.getElementById('end-badge')!;
const endTitle = document.getElementById('end-title')!;
const endSubtitle = document.getElementById('end-subtitle')!;
const statScore = document.getElementById('stat-score')!;
const statTime = document.getElementById('stat-time')!;
const statTopSpeed = document.getElementById('stat-topspeed')!;
const statNearMiss = document.getElementById('stat-nearmiss')!;
const statDist = document.getElementById('stat-dist')!;

const markers = TD_LANDMARKS.map((lm, i) => {
  const el = document.getElementById(`lm-${i}`)!;
  el.style.setProperty('--marker-position', `${(lm.s / TD_ROAD_LENGTH) * 100}%`);
  return { ...lm, el };
});


const savedChoices = loadChoices();
let selectedRide: TDPlayerRideId = savedChoices.ride ?? 'swift';
let selectedDiff: TDDifficulty = savedChoices.difficulty ?? 'moderate';
const sim = new Drive3DSim(selectedRide);
const renderer = new TopDown3DRenderer(canvas);
setupGraphics(level => renderer.setQuality(level));
const signals = new TurnSignals(() => sim.player.lateral);
const headlightButton = document.querySelector<HTMLButtonElement>('#headlights')!;
function cycleLights() {
  const autoOn = !session && weather !== 'day';
  const next = renderer.headlights === null ? !autoOn
    : renderer.headlights === autoOn ? null : autoOn;
  renderer.headlights = next;
  headlightButton.textContent = 'Lights · ' + (next === null ? 'Auto' : next ? 'On' : 'Off');
  if (!paused) showToast(headlightButton.textContent);
}
headlightButton.addEventListener('click', cycleLights);
const sound = new SoundEngine();
const roadAudio = new RoadAudio();
function initAudio(): void {
  roadAudio.init();
  sound.init(roadAudio.getContext(), true);
}
const tabTimed = document.querySelector<HTMLButtonElement>('#tab-timed')!;
let weather: Weather = savedChoices.weather3d ?? 'sunset';
let freeDrive = true;
const conditions = document.querySelectorAll<HTMLButtonElement>('[data-weather]');
function syncWeatherUI(): void {
  for (const option of conditions) {
    const active = option.dataset.weather === weather;
    option.classList.toggle('active', active);
    option.setAttribute('aria-pressed', String(active));
  }
}
syncWeatherUI();
renderer.setWeather(weather);
conditions.forEach(button => button.addEventListener('click', () => {
  weather = button.dataset.weather as Weather;
  saveChoices({ weather3d: weather });
  syncWeatherUI();
  renderer.setWeather(weather);
}));

const cameraBtns = document.querySelectorAll<HTMLButtonElement>('#camera-buttons .seg-btn');
function syncCameraUI(mode: Camera3D): void {
  cameraBtns.forEach(btn => {
    const active = btn.dataset.camera === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}
function setCamera3D(mode: Camera3D, persist = true): void {
  renderer.setCamera(mode);
  syncCameraUI(mode);
  hud.classList.toggle('cabin', mode === 'cockpit' && selectedRide !== 'pulsar');
  if (persist) saveChoices({ camera3d: mode });
}
setCamera3D(savedChoices.camera3d ?? 'chase', false);
cameraBtns.forEach(btn => btn.addEventListener('click', () => {
  setCamera3D((btn.dataset.camera as Camera3D) || 'chase');
}));

function cycleCamera(): void {
  if (paused || state !== 'playing') return;
  const mode = renderer.toggleCamera();
  syncCameraUI(mode);
  saveChoices({ camera3d: mode });
  hud.classList.toggle('cabin', mode === 'cockpit' && sim.player.rideId !== 'pulsar');
  showToast(mode === 'cockpit' ? 'FIRST PERSON (COCKPIT)' : mode === 'hood' ? 'HOOD CAMERA' : 'CHASE CAMERA');
}
document.querySelector('#camera-drive')!.addEventListener('click', cycleCamera);

if (viewSwitchLink && location.search) {
  const srcParams = new URLSearchParams(location.search);
  const targetUrl = new URL(viewSwitchLink.getAttribute('href') || '/', location.origin);
  const room = srcParams.get('room');
  if (room) targetUrl.searchParams.set('room', room.trim().toUpperCase().slice(0, 5));
  if (srcParams.get('public') === '1') targetUrl.searchParams.set('public', '1');
  viewSwitchLink.href = targetUrl.pathname + targetUrl.search;
}

if (renderer.init) {
  void renderer.init((pct, label) => {
    if (loadingBar) loadingBar.style.width = `${pct}%`;
    if (loadingStatus) loadingStatus.textContent = label;
  }).catch((err) => {
    console.warn('3D init warning:', err);
  }).finally(() => {
    loadingScreen?.classList.add('hidden');
    if (state === 'menu') startScreen.classList.remove('hidden');
  });
}

let state: TDGameState = 'menu';
let elapsed = 0;
let cleanPasses = 0;
const passMeter = document.querySelector<HTMLElement>('#pass-meter')!;
function updateBoostMeter(): void {
  const boosting = sim.player.boostTimer > 0;
  hud.classList.toggle('boost-active', boosting);
  passMeter.classList.toggle('hidden', !!session);
  passMeter.dataset.count = String(boosting ? 3 : cleanPasses);
}
let timeLeft = 98;
let score = 0;
let combo = 1;
let comboTimer = 0;
let nearMisses = 0;
const takedowns = { vehicles: 0, props: 0 };
let lastNearMissAt = -10;
let integrity = 100;
let speedCamDone = false;
let toastTimer = 0;
let nextLmIdx = 0;
let fpsActual = 60;
let fpsFrames = 0;
let fpsWindowStart = performance.now();

const input: TDInput = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  horn: false,
  dipper: false,
};

const lanName = document.querySelector<HTMLInputElement>('#lan-name')!;
const lanHost = document.querySelector<HTMLButtonElement>('#lan-host')!;
const lanJoin = document.querySelector<HTMLFormElement>('#lan-join')!;
const lanCode = document.querySelector<HTMLInputElement>('#lan-code')!;
const lanError = document.querySelector<HTMLParagraphElement>('#lan-error')!;
const lanRoomCode = document.querySelector<HTMLDivElement>('#lan-room-code')!;
const lanCopy = document.querySelector<HTMLButtonElement>('#lan-copy')!;
const lanAddress = document.querySelector<HTMLDivElement>('#lan-address')!;
const lanCount = document.querySelector<HTMLSpanElement>('#lan-count')!;
const lanRoster = document.querySelector<HTMLUListElement>('#lan-roster')!;
const lanStart = document.querySelector<HTMLButtonElement>('#lan-start')!;
const lanReady = document.querySelector<HTMLButtonElement>('#lan-ready')!;
const lanStatus = document.querySelector<HTMLParagraphElement>('#lan-status')!;
const lanRaceHud = document.querySelector<HTMLDivElement>('#lan-race')!;
const lanStandings = document.getElementById('lan-standings')!;
const lanResults = document.querySelector<HTMLDivElement>('#lan-results')!;
const lanWinner = document.querySelector<HTMLParagraphElement>('#lan-winner')!;
const endCollapse = document.querySelector<HTMLButtonElement>('#end-collapse')!;
const spectateBar = document.querySelector<HTMLElement>('#spectate-bar')!;
const spectateList = document.querySelector<HTMLDivElement>('#spectate-list')!;
const spectateResults = document.querySelector<HTMLButtonElement>('#spectate-results')!;

let activeTab: 'solo' | 'timed' | 'lan' = 'solo';
let session: Session | undefined;
let lanSocket: LanSocket | null = null;
let lanConnecting = false;
let raceRound = 0;
let countdownAt = 0;
let goBannerUntil = 0;
let raceStatus: RaceStatus = 'racing';
let peers: Racer[] = [];
let lastPoseSent = 0;
/** Pose captured when this client finished/crashed; resent until the server's room view confirms it. */
let finalPose: PoseTuple | null = null;

let lastStandingsAt = 0;
let inviteUrl = '';
/** Racer number the camera follows while the local player is out of the race (null = own car). */
let spectateTarget: number | null = null;
/** True once the user picked a target; auto-pick then only overrides if that racer disappears. */
let spectateManual = false;
let lastResultsKey = '';

interface LanAgentTrack {
  agent: TDAgent;
  targetS: number;
  targetLat: number;
  targetSpeed: number;
  targetHeading: number;
  targetSteer: number;
  targetLean: number;
  targetHeadYaw: number;
  targetVs: number;
  targetVl: number;
  hasVel: boolean;
  rxAt: number;
  initialized: boolean;
}

const lanAgents = new Map<number, LanAgentTrack>();
/** A track with no tick for this long is hidden and excluded from collision, but kept for when it re-enters range. */
const LAN_AGENT_STALE_MS = 1200;
const peerTargets = new Map<number, { pose: Pose; vs: number; vl: number; rxAt: number }>();
const activeLanAgents: TDAgent[] = [];

function dampedAge(rawSec: number, fullSec = 0.18, decaySec = 0.35): number {
  if (rawSec <= 0) return 0;
  if (rawSec <= fullSec) return rawSec;
  return fullSec + decaySec * (1 - Math.exp(-(rawSec - fullSec) / decaySec));
}

function makePoseTuple(): PoseTuple {
  const p = sim.player;
  return [
    Math.round(p.s * 100) / 100,
    Math.round(p.lateral * 100) / 100,
    Math.round(p.speed * 100) / 100,
    Math.round(p.heading * 1000) / 1000,
    Math.round(p.steeringAngle * 1000) / 1000,
    Math.round(p.wheelPhase * 100) / 100,
    p.braking ? 1 : 0,
    Math.round(p.lean * 1000) / 1000,
  ];
}

function updateStandingsDisplay(room: RoomView, force = false): void {
  const now = performance.now();
  if (!force && now - lastStandingsAt < 200) return;
  lastStandingsAt = now;
  if (state === 'finished' || state === 'crashed') {
    renderLanResults(room);
    refreshSpectate(room);
  }
}

function applyLanTick(round: number, peerTicks: PeerTick[], meta: AgentMeta[] | undefined, dyn: AgentDyn[]): void {
  if (!session || round !== raceRound || (state !== 'playing' && !isSpectating())) return;
  const now = performance.now();

  // 1. Update peer targets for 60fps dead-reckoning
  for (let i = 0; i < peerTicks.length; i++) {
    const [num, s, lateral, speed, heading, steeringAngle, wheelPhase, braking, lean, vs, vl] = peerTicks[i];
    const pose: Pose = { s, lateral, speed, heading, steeringAngle, wheelPhase, braking: braking === 1, lean };
    const pvs = vs ?? speed * Math.cos(heading);
    const pvl = vl ?? speed * Math.sin(heading);
    peerTargets.set(num, { pose, vs: pvs, vl: pvl, rxAt: now });
    const r = session.room.racers.find(x => x.number === num);
    if (r) r.pose = pose;
  }
  updateStandingsDisplay(session.room, false);

  // 2. Register any newly-seen static traffic metadata (sent once per agent per round)
  if (meta) {
    for (let i = 0; i < meta.length; i++) {
      const [id, kind, color, helmetColor, jacketColor, direction, wrongSideNum, halfW, halfL] = meta[i];
      if (lanAgents.has(id)) continue;
      const wrongSide = wrongSideNum === 1;
      const agent: TDAgent = {
        id,
        kind,
        color,
        helmetColor,
        jacketColor,
        s: 0,
        lateral: 0,
        speed: 0,
        baseSpeed: 0,
        heading: 0,
        steeringAngle: 0,
        lane: 0,
        targetLane: 0,
        pendingLane: 0,
        signalTimer: 0,
        cooldown: 0,
        direction,
        wrongSide,
        halfW,
        halfL,
        braking: false,
        blinker: 0,
        nearMissAwarded: direction === -1 && !wrongSide,
        passWhooshed: false,
        wheelPhase: (id * 1.7) % 6.28,
        lean: 0,
        headYaw: 0,
      };
      lanAgents.set(id, {
        agent,
        targetS: 0,
        targetLat: 0,
        targetSpeed: 0,
        targetHeading: 0,
        targetSteer: 0,
        targetLean: 0,
        targetHeadYaw: 0,
        targetVs: 0,
        targetVl: 0,
        hasVel: false,
        rxAt: now,
        initialized: false,
      });
    }
  }

  // 3. Apply compact dynamic traffic targets
  for (let i = 0; i < dyn.length; i++) {
    const [id, s, lat, speed, heading, steer, flags, lean = 0, headYaw = 0, vs, vl] = dyn[i];
    const track = lanAgents.get(id);
    if (!track) continue;
    // Resuming after a gap (left the server's send window): snap instead of blending from an old pose
    if (now - track.rxAt > LAN_AGENT_STALE_MS) track.initialized = false;
    track.targetS = s;
    track.targetLat = lat;
    track.targetSpeed = speed;
    track.targetHeading = heading;
    track.targetSteer = steer;
    track.targetLean = lean;
    track.targetHeadYaw = headYaw;
    track.hasVel = vs !== undefined && vl !== undefined;
    track.targetVs = vs ?? track.agent.direction * speed * Math.cos(heading);
    track.targetVl = vl ?? track.agent.direction * speed * Math.sin(heading);
    track.rxAt = now;
    track.agent.speed = speed;
    track.agent.braking = (flags & 1) === 1;
    track.agent.blinker = (((flags >> 1) & 3) - 1) as -1 | 0 | 1;
    if (!track.initialized) {
      track.initialized = true;
      track.agent.s = s;
      track.agent.lateral = lat;
      track.agent.heading = heading;
      track.agent.steeringAngle = steer;
      track.agent.lean = lean;
      track.agent.headYaw = headYaw;
    }
  }
}

function stepLanInterpolation(dt: number, now: number): void {
  const pullS = 1 - Math.exp(-18 * dt);
  const pullAttr = 1 - Math.exp(-22 * dt);

  // Smoothly extrapolate & blend persistent traffic agents at 60fps
  activeLanAgents.length = 0;
  for (const track of lanAgents.values()) {
    if (now - track.rxAt > LAN_AGENT_STALE_MS || !track.initialized) continue;
    const a = track.agent;
    const rawAge = Math.max(0, (now - track.rxAt) / 1000);
    const age = dampedAge(rawAge, 0.22, 0.45);
    const vs = track.hasVel ? track.targetVs : a.direction * track.targetSpeed;
    const predS = track.targetS + vs * age;
    if (Math.abs(predS - a.s) > 18) {
      a.s = predS;
    } else {
      a.s += vs * dt;
      a.s += (predS - a.s) * pullS;
    }
    const latAge = track.hasVel ? Math.min(0.16, rawAge) : 0;
    const predLat = Math.max(-24, Math.min(14, track.targetLat + track.targetVl * latAge));
    a.lateral += (predLat - a.lateral) * pullAttr;
    const yawDelta = track.targetHeading - a.heading;
    a.heading += Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)) * pullAttr;
    a.steeringAngle += (track.targetSteer - a.steeringAngle) * pullAttr;
    a.lean += (track.targetLean - a.lean) * pullAttr;
    a.headYaw += (track.targetHeadYaw - a.headYaw) * pullAttr;
    a.wheelPhase += (track.targetSpeed * dt) / 0.34;
    activeLanAgents.push(a);
  }
  sim.agents = activeLanAgents;

  // Smoothly dead-reckon & blend opponent cars at 60fps
  for (const peer of peers) {
    const t = peerTargets.get(peer.number);
    if (!t) continue;
    if (!peer.pose) {
      peer.pose = { ...t.pose };
      continue;
    }
    const rawAge = Math.max(0, (now - t.rxAt) / 1000);
    const age = dampedAge(rawAge, 0.18, 0.38);
    const predS = t.pose.s + t.vs * age;
    if (Math.abs(predS - peer.pose.s) > 25) {
      peer.pose.s = predS;
    } else {
      peer.pose.s += t.vs * dt;
      peer.pose.s += (predS - peer.pose.s) * pullS;
    }
    const latAge = Math.min(0.12, rawAge);
    const predLat = Math.max(-24, Math.min(14, t.pose.lateral + t.vl * latAge * 0.75));
    peer.pose.speed = t.pose.speed;
    peer.pose.lateral += (predLat - peer.pose.lateral) * pullAttr;
    const yawDelta = t.pose.heading - peer.pose.heading;
    peer.pose.heading += Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)) * pullAttr;
    peer.pose.steeringAngle += (t.pose.steeringAngle - peer.pose.steeringAngle) * pullAttr;
    peer.pose.lean = (peer.pose.lean ?? 0) + ((t.pose.lean ?? 0) - (peer.pose.lean ?? 0)) * pullAttr;
    peer.pose.wheelPhase += (t.pose.speed * dt) / 0.34;
    peer.pose.braking = t.pose.braking;
  }
}

try {
  const savedName = localStorage.getItem('nh48_driver_name');
  if (savedName) lanName.value = savedName;
} catch {
  // ignore storage restriction
}

function setModeTab(tab: 'solo' | 'timed' | 'lan'): void {
  if (session && tab !== 'lan') return;
  activeTab = tab;
  const isLan = tab === 'lan';
  tabSolo.classList.toggle('active', tab === 'solo');
  tabSolo.setAttribute('aria-selected', String(tab === 'solo'));
  tabTimed.classList.toggle('active', tab === 'timed');
  tabTimed.setAttribute('aria-selected', String(tab === 'timed'));
  renderer.setWeather(isLan ? 'day' : weather);
  startBtn.firstChild!.textContent = tab === 'solo' ? 'Start free drive ' : 'Start time trial ';
  document.querySelector('.drive-goal')!.textContent = tab === 'solo'
    ? 'Explore at your own pace · No timer or damage limit'
    : 'Beat the clock · 3 clean passes earn a boost';
  tabLan.classList.toggle('active', isLan);
  tabLan.setAttribute('aria-selected', String(isLan));
  lanPanel.classList.toggle('hidden', !isLan);
  soloActions.classList.toggle('hidden', isLan);
}

tabSolo.addEventListener('click', () => setModeTab('solo'));
tabTimed.addEventListener('click', () => setModeTab('timed'));
tabLan.addEventListener('click', () => setModeTab('lan'));

function setLanError(msg: string | null): void {
  if (!msg) {
    lanError.textContent = '';
    lanError.classList.add('hidden');
  } else {
    lanError.textContent = msg;
    lanError.classList.remove('hidden');
  }
}

function syncDiffUI(diff: TDDifficulty, disabled: boolean): void {
  showRoomSetting('difficulty', { none: 'No traffic', light: 'Light', moderate: 'Moderate', heavy: 'Rush hour' }[diff], session?.room);
  selectedDiff = diff;
  diffBtns.forEach((btn) => {
    const isAct = btn.dataset.difficulty === diff;
    btn.classList.toggle('active', isAct);
    btn.setAttribute('aria-pressed', String(isAct));
    btn.disabled = disabled;
  });
}

function renderRoster(room: RoomView): void {
  lanCount.textContent = `${room.racers.length} / ${ROOM_CAPACITY}`;
  lanRoster.replaceChildren();
  for (let seat = 1; seat <= ROOM_CAPACITY; seat++) {
    const racer = room.racers.find(r => r.number === seat);
    const li = document.createElement('li');
    li.dataset.p = String(seat);
    if (!racer) {
      li.className = 'roster-slot empty';
      li.innerHTML = `<span class="roster-driver"><span class="roster-seat">D${seat}</span><span>Open seat — waiting for driver…</span></span>`;
    } else {
      const isSelf = racer.number === room.number;
      li.className = `roster-slot${isSelf ? ' is-self' : ''}`;
      const left = document.createElement('span');
      left.className = 'roster-driver';
      const badge = document.createElement('span');
      badge.className = `roster-seat p${racer.number}`;
      badge.textContent = `D${racer.number}`;
      const nameEl = document.createElement('span');
      nameEl.className = 'roster-name';
      nameEl.textContent = isSelf ? `${racer.name} (you)` : racer.name;
      left.append(badge, nameEl);

      const right = document.createElement('span');
      right.className = 'roster-meta';
      const rideEl = document.createElement('span');
      rideEl.className = 'roster-ride';
      rideEl.textContent = TD_PLAYER_SPECS[racer.ride].name;
      const pill = document.createElement('span');
      pill.className = `roster-pill ${racer.host ? 'host' : racer.ready ? 'ready' : ''}`;
      pill.textContent = racer.host ? 'HOST' : racer.ready ? 'READY' : 'JOINED';
      right.append(rideEl, pill);
      li.append(left, right);
    }
    lanRoster.appendChild(li);
  }
}

function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** Short outcome label for a racer who is no longer racing. */
function racerOutcome(r: Racer): string {
  if (r.status === 'finished') return r.place ? ordinal(r.place) : '–';
  if (r.status === 'crashed') return 'Crashed';
  if (r.status === 'dnf') return 'DNF';
  return 'Racing';
}

function raceOver(room: RoomView): boolean {
  return room.round === raceRound && !room.racers.some(r => r.status === 'racing');
}

/** Finished by place, then still racing by distance, then crashed, DNF and late joiners. */
function resultOrder(room: RoomView): Racer[] {
  const rank = (r: Racer) => r.place ? 0 : r.status === 'racing' ? 1 : r.status === 'crashed' ? 2 : r.status === 'dnf' ? 3 : 4;
  return [...room.racers].sort((a, b) =>
    rank(a) - rank(b) || (a.place ?? 0) - (b.place ?? 0) || (b.pose?.s ?? 0) - (a.pose?.s ?? 0));
}

/** End screen: own place/time, live standings while others race, final table with the winner once over. */
function renderLanResults(room: RoomView): void {
  const over = raceOver(room);
  const order = resultOrder(room);
  const me = room.racers.find(r => r.number === room.number);
  const winner = room.racers.find(r => r.place === 1);
  const stillRacing = room.racers.filter(r => r.status === 'racing').length;
  const key = JSON.stringify([over, raceStatus, order.map(r => [r.number, r.name, r.status, r.place, r.timeMs,
    r.status === 'racing' ? Math.round((r.pose?.s ?? 0) / 100) : 0])]);
  if (key === lastResultsKey) return;
  lastResultsKey = key;

  // Own result
  if (me?.status === 'finished' && me.place && me.timeMs !== undefined) {
    endBadge.textContent = me.place === 1 ? 'Winner' : 'Finished';
    endBadge.classList.remove('crash');
    endTitle.textContent = `${ordinal(me.place)} · ${formatTime(me.timeMs / 1000)}`;
  } else if (raceStatus === 'finished') {
    endBadge.textContent = 'Finished';
    endBadge.classList.remove('crash');
    endTitle.textContent = `Finished · ${formatTime(elapsed)}`;
  } else if (me?.status === 'dnf') {
    endBadge.textContent = 'DNF';
    endBadge.classList.add('crash');
    endTitle.textContent = 'Did not finish';
  } else {
    endBadge.textContent = 'Crashed';
    endBadge.classList.add('crash');
    endTitle.textContent = 'Crashed out';
  }
  endSubtitle.textContent = over
    ? 'Race over. Final results below.'
    : raceStatus === 'finished' && !me?.place
      ? 'Confirming your place with the host…'
      : `${stillRacing} still racing. Pick a driver in the bar below to watch.`;

  if (winner && winner.timeMs !== undefined) {
    const you = winner.number === room.number ? ' (you)' : '';
    lanWinner.textContent = over
      ? `Winner: ${winner.name}${you} · ${formatTime(winner.timeMs / 1000)}`
      : `${winner.name}${you} won in ${formatTime(winner.timeMs / 1000)}. Waiting for the others…`;
  } else {
    lanWinner.textContent = over ? 'Nobody finished this race.' : 'No finisher yet.';
  }
  lanWinner.classList.remove('hidden');

  lanResults.replaceChildren();
  lanResults.classList.toggle('final', over);
  for (const r of order) {
    const row = document.createElement('div');
    row.className = 'lan-result-row';
    if (r.number === room.number) row.classList.add('is-self');
    if (over && r.place === 1) row.classList.add('winner');
    const pos = document.createElement('span');
    pos.className = 'lan-result-pos';
    pos.textContent = r.place ? ordinal(r.place) : r.status === 'racing' ? '···' : '–';
    const name = document.createElement('span');
    name.className = 'lan-result-name';
    name.textContent = `${r.name}${r.number === room.number ? ' (you)' : ''}`;
    const time = document.createElement('strong');
    time.className = 'mono';
    time.textContent = r.place && r.timeMs !== undefined
      ? formatTime(r.timeMs / 1000)
      : r.status === 'racing'
        ? `${(Math.max(0, TD_ROAD_LENGTH - (r.pose?.s ?? 0)) / 1000).toFixed(1)} km to go`
        : racerOutcome(r);
    row.append(pos, name, time);
    lanResults.appendChild(row);
  }
}

function isSpectating(): boolean {
  return !!session && (state === 'finished' || state === 'crashed') && raceRound > 0 &&
    session.room.round === raceRound;
}

function setSpectateTarget(target: number | null, manual: boolean): void {
  spectateManual = manual && target !== null;
  if (target === spectateTarget) return;
  spectateTarget = target;
  if (!renderer.setSpectateTarget) return;
  renderer.setSpectateTarget(target);
  lanSocket?.send({ t: 'watch', n: target });
}

function setResultsMinimised(min: boolean): void {
  endScreen.classList.toggle('minimised', min);
  endCollapse.setAttribute('aria-expanded', String(!min));
  spectateResults.setAttribute('aria-pressed', String(!min));
}

function resetSpectate(): void {
  setSpectateTarget(null, false);
  setResultsMinimised(false);
  spectateBar.classList.add('hidden');
  endCollapse.classList.add('hidden');
  spectateList.replaceChildren();
  lanWinner.classList.add('hidden');
  lastResultsKey = '';
}

/** Racers the camera can follow: remote peers with a known pose (only renderers with a spectate camera). */
function spectateCandidates(): Racer[] {
  if (!renderer.setSpectateTarget) return [];
  return peers.filter(p => p.pose).sort((a, b) => a.number - b.number);
}

function cycleSpectate(step: 1 | -1): void {
  const list = spectateCandidates();
  if (!list.length) return;
  const idx = list.findIndex(p => p.number === spectateTarget);
  const next = list[(idx + step + list.length) % list.length];
  setSpectateTarget(next.number, true);
  if (session) refreshSpectate(session.room);
}

function refreshSpectate(room: RoomView): void {
  if (!isSpectating()) {
    if (!spectateBar.classList.contains('hidden')) resetSpectate();
    return;
  }
  spectateBar.classList.remove('hidden');
  endCollapse.classList.remove('hidden');

  const candidates = spectateCandidates();
  const current = candidates.find(p => p.number === spectateTarget);
  if (!current || (!spectateManual && current.status !== 'racing')) {
    const leader = candidates
      .filter(p => p.status === 'racing')
      .sort((a, b) => (b.pose?.s ?? 0) - (a.pose?.s ?? 0))[0];
    setSpectateTarget(leader?.number ?? current?.number ?? candidates[0]?.number ?? null, false);
  }

  // Update chips in place so a click is never lost to a rebuild
  const seen = new Set<number>();
  for (const r of resultOrder(room)) {
    seen.add(r.number);
    let chip = spectateList.querySelector<HTMLButtonElement>(`[data-racer="${r.number}"]`);
    if (!chip) {
      chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'spectate-chip';
      chip.dataset.racer = String(r.number);
      chip.append(document.createElement('span'), document.createElement('small'));
      chip.addEventListener('click', () => {
        const n = Number(chip!.dataset.racer);
        if (session && n === session.room.number) setSpectateTarget(null, true);
        else setSpectateTarget(n, true);
        setResultsMinimised(true);
        if (session) refreshSpectate(session.room);
      });
    }
    spectateList.appendChild(chip); // keeps standings order
    const self = r.number === room.number;
    const watchable = self || candidates.some(p => p.number === r.number);
    const watching = self ? spectateTarget === null : spectateTarget === r.number;
    chip.disabled = !watchable;
    chip.classList.toggle('active', watching);
    chip.classList.toggle('out', r.status !== 'racing');
    chip.setAttribute('aria-pressed', String(watching));
    chip.children[0].textContent = `${r.name}${self ? ' (you)' : ''}`;
    chip.children[1].textContent = r.status === 'racing'
      ? `Racing · ${(Math.max(0, TD_ROAD_LENGTH - (r.pose?.s ?? 0)) / 1000).toFixed(1)} km`
      : r.place && r.timeMs !== undefined
        ? `${ordinal(r.place)} · ${formatTime(r.timeMs / 1000)}`
        : racerOutcome(r);
  }
  for (const chip of [...spectateList.querySelectorAll<HTMLButtonElement>('[data-racer]')]) {
    if (!seen.has(Number(chip.dataset.racer))) chip.remove();
  }
}

function acceptRoom(room: RoomView): void {
  if (!session) return;
  session.room = room;
  const now = performance.now();

  if (room.round !== raceRound && room.round > 0) {
    raceRound = room.round;
    countdownAt = now + (room.startsIn ?? 0) * 1000;
    goBannerUntil = countdownAt + 750;
    raceStatus = 'racing';
    finalPose = null;
    lanAgents.clear();
    peerTargets.clear();
    lastPoseSent = 0;
    startRun();
    const slot = room.racers.find(r => r.number === room.number)?.gridSlot ?? room.number - 1;
    Object.assign(sim.player, gridPosition(slot));
    sim.player.speed = 0;
    sim.player.vLong = 0;
    peers = [];
  }

  const oldPeers = new Map(peers.map(peer => [peer.number, peer]));
  peers = room.racers.filter(peer => peer.number !== room.number).map(peer => {
    const old = oldPeers.get(peer.number);
    return {
      ...peer,
      pose: old?.pose ?? (peer.pose ? { ...peer.pose } : undefined),
    };
  });

  updateStandingsDisplay(room, true);

  const running = room.startsIn !== null && room.racers.some(p => p.status === 'racing');
  const me = room.racers.find(r => r.number === room.number);
  const notReady = room.racers.filter(r => !r.host && !r.ready);
  const canStart = !running && room.racers.length >= 2 && notReady.length === 0;
  const waitingHint = `Waiting for ${notReady.map(r => r.name).join(', ')} to ready up…`;

  // Server dropped us from the race (post-finish time limit or stale connection)
  if (state === 'playing' && room.round === raceRound && raceStatus === 'racing' &&
      me && me.status !== 'racing' && performance.now() >= countdownAt) {
    endRun('timeout');
    updateStandingsDisplay(room, true);
  }

  // Only touch lobby DOM when in the lobby (zero mid-race DOM churn!)
  if (state === 'menu') {
    lanRoomCode.textContent = room.code;
    renderRoster(room);
    syncDiffUI(room.difficulty, !canEditRoom(room));
    for (const button of vehicleBtns) button.disabled = running;

    lanStart.classList.toggle('hidden', !room.host);
    lanStart.disabled = !canStart;
    lanStart.innerHTML = `${room.round ? 'Start next race' : 'Start race'} <span aria-hidden="true">→</span>`;

    lanReady.classList.toggle('hidden', room.host);
    lanReady.disabled = running && me?.status === 'racing';
    lanReady.textContent = me?.ready ? 'Ready ✓' : 'Ready up';

    if (running) {
      lanStatus.textContent = 'Race in progress…';
    } else if (room.host) {
      lanStatus.textContent = room.racers.length < 2
        ? 'Share the invite link or room code. Waiting for at least 1 more driver…'
        : notReady.length
          ? waitingHint
          : `${room.racers.length} drivers on the grid — ready to launch!`;
    } else {
      lanStatus.textContent = me?.ready
        ? 'You are ready. Waiting for host to start the race…'
        : 'Pick your vehicle below and click Ready up.';
    }
  }

  if (state === 'finished' || state === 'crashed') {
    restartBtn.classList.remove('hidden');
    if (!room.host) {
      // Non-host: "Race again" just marks ready for the next round
      restartBtn.disabled = !!me?.ready;
      if (me?.ready) restartBtn.textContent = 'Ready ✓ Waiting for host…';
      else restartBtn.innerHTML = 'Race again <span aria-hidden="true">→</span>';
    } else {
      restartBtn.disabled = !canStart;
      if (!running && room.racers.length >= 2 && notReady.length) {
        restartBtn.textContent = waitingHint;
      } else {
        restartBtn.innerHTML = 'Race again <span aria-hidden="true">→</span>';
      }
    }
    lobbyBtn.classList.toggle('hidden', false);
    menuBtn.textContent = 'Leave room';
  }
}

function handleLanMessage(msg: LanServerMsg): void {
  if (!session) return;
  switch (msg.t) {
    case 'room':
      acceptRoom(msg.room);
      break;
    case 'tick':
      applyLanTick(msg.r, msg.p, msg.m, msg.a);
      break;
    case 'err':
      lanStatus.textContent = msg.error;
      break;
    case 'left':
      leaveLan(msg.reason ?? 'Disconnected from room.');
      break;
  }
}

function configureLan(patch: { ride?: TDPlayerRideId; difficulty?: TDDifficulty; ready?: boolean }): void {
  if (!session || !lanSocket) return;
  lanSocket.send({ t: 'cfg', ...patch });
}

async function connectLan(action: 'create' | 'join'): Promise<void> {
  if (lanConnecting || session) return;
  initAudio();
  setLanError(null);
  const nameVal = lanName.value.trim();
  try {
    if (nameVal) localStorage.setItem('nh48_driver_name', nameVal);
  } catch {
    // ignore
  }
  lanConnecting = true;
  lanHost.disabled = true;
  lanCode.disabled = true;
  lanJoin.querySelector('button')!.disabled = true;
  try {
    session = await lanRequest<Session>({
      action,
      code: lanCode.value.trim().toUpperCase(),
      ride: selectedRide,
      ...(action === 'create' && { difficulty: selectedDiff }),
      name: nameVal,
    });
    raceRound = session.room.round;
    tabTimed.disabled = tabSolo.disabled = true;
    lanSetup.classList.add('hidden');
    lanRoom.classList.remove('hidden');

    const baseUrl = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && session.urls.length
      ? session.urls[0]
      : `${location.origin}/`;
    const pagePath = '/3d.html';
    inviteUrl = `${baseUrl.replace(/\/$/, '')}${pagePath}?room=${session.room.code}`;
    lanAddress.textContent = inviteUrl;
    lanAddress.classList.remove('hidden');

    lanSocket?.close();
    lanSocket = new LanSocket(
      session.token,
      handleLanMessage,
      wsState => {
        if (!session) return;
        const reconnecting = wsState === 'reconnecting';
        lanStandings.textContent = reconnecting ? 'Reconnecting…' : '';
        if (!reconnecting) {
          lastPoseSent = 0; // resend pose / pending finish immediately
        }
      },
    );
    acceptRoom(session.room);
  } catch (error) {
    setLanError(String(error instanceof Error ? error.message : error));
    lanHost.disabled = false;
    lanCode.disabled = false;
    lanJoin.querySelector('button')!.disabled = false;
  } finally {
    lanConnecting = false;
  }
}

function backToMenu(): void {
  signals.toggle(0);
  renderer.preview(true);
  hud.classList.remove('cabin');
  resetSpectate();
  sound.setHorn(false);
  sound.stopEngine();
  roadAudio.stop();
  resetTouchControls();
  countdownBanner.classList.add('hidden');
  endScreen.classList.add('hidden');
  hud.classList.add('hidden');
  startScreen.classList.remove('hidden');
  sim.reset(selectedDiff, false);
  state = 'menu';
  if (session) acceptRoom(session.room);
}

function leaveLan(message?: string): void {
  if (lanSocket) {
    lanSocket.send({ t: 'leave' });
    lanSocket.close();
    lanSocket = null;
  }
  if (session) {
    void lanRequest({ action: 'leave', token: session.token }).catch(() => {});
    session = undefined;
  }
  peers = [];
  lanAgents.clear();
  peerTargets.clear();
  finalPose = null;
  raceStatus = 'racing';

  inviteUrl = '';
  raceRound = 0;
  countdownAt = 0;
  goBannerUntil = 0;
  tabTimed.disabled = tabSolo.disabled = false;
  lanRoom.classList.add('hidden');
  lanSetup.classList.remove('hidden');
  lanAddress.classList.add('hidden');
  lanRaceHud.classList.add('hidden');
  lanResults.classList.add('hidden');
  lanHost.disabled = false;
  lanCode.disabled = false;
  lanJoin.querySelector('button')!.disabled = false;
  syncDiffUI(loadChoices().difficulty ?? 'moderate', false);
  for (const button of vehicleBtns) button.disabled = false;
  restartBtn.classList.remove('hidden');
  restartBtn.disabled = false;
  restartBtn.innerHTML = 'Drive again <span aria-hidden="true">→</span>';
  lobbyBtn.classList.add('hidden');
  menuBtn.textContent = 'Back to route board';
  setLanError(message ?? null);
  backToMenu();
}

function startLan(): void {
  if (!session || !lanSocket) return;
  initAudio();
  lanSocket.send({ t: 'start' });
}

lanHost.addEventListener('click', () => void connectLan('create'));
lanJoin.addEventListener('submit', event => {
  event.preventDefault();
  void connectLan('join');
});
lanStart.addEventListener('click', () => {
  if (touchUI && tiltEnabled) void enableTiltSteering();
  startLan();
});
lanReady.addEventListener('click', () => {
  if (touchUI && tiltEnabled) void enableTiltSteering();
  const me = session?.room.racers.find(r => r.number === session?.room.number);
  configureLan({ ready: !(me?.ready ?? false) });
});
lanCopy.addEventListener('click', async () => {
  if (!inviteUrl) return;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    lanCopy.textContent = 'Copied ✓';
    window.setTimeout(() => { lanCopy.textContent = 'Copy invite link'; }, 1800);
  } catch {
    lanCopy.textContent = 'Select link below';
    window.setTimeout(() => { lanCopy.textContent = 'Copy invite link'; }, 1800);
  }
});
document.querySelector('#lan-leave')!.addEventListener('click', () => leaveLan());
document.querySelector('#lan-quit')!.addEventListener('click', () => leaveLan());
/** A non-host leaving the end screen to race again is clearly ready for the next round. */
function markReadyFromEndScreen(): void {
  if (!session || session.room.host) return;
  const me = session.room.racers.find(r => r.number === session!.room.number);
  if (!me?.ready) configureLan({ ready: true });
}

lobbyBtn.addEventListener('click', () => {
  markReadyFromEndScreen();
  setModeTab('lan');
  backToMenu();
});
endCollapse.addEventListener('click', () => setResultsMinimised(true));
spectateResults.addEventListener('click', () => setResultsMinimised(!endScreen.classList.contains('minimised')));

// Auto-open LAN Race tab if opened via an invite URL (?room=XXXXX)
const inviteRoomParam = new URLSearchParams(location.search).get('room');
if (inviteRoomParam) {
  lanCode.value = inviteRoomParam.trim().toUpperCase().slice(0, 5);
  setModeTab('lan');
}
window.addEventListener('pagehide', () => {
  if (session) navigator.sendBeacon(raceEndpoint, JSON.stringify({ action: 'leave', token: session.token }));
});

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`;
}

function showToast(text: string): void {
  toastBanner.textContent = text;
  toastBanner.classList.remove('hidden');
  toastTimer = 1.4;
}

function flash(cls: 'cam-flash' | 'scrape-flash'): void {
  if (!screenFlash) return;
  screenFlash.classList.remove('cam-flash', 'scrape-flash');
  void screenFlash.offsetWidth;
  screenFlash.classList.add(cls);
  window.setTimeout(() => screenFlash.classList.remove(cls), 60);
}

function updateIntegrity(): void {
  const pct = Math.max(0, Math.min(100, Math.round(integrity)));
  const activeCount = pct <= 0 ? 0 : pct <= 34 ? 1 : pct <= 67 ? 2 : 3;
  integrityPips.forEach((pip, idx) => {
    const active = idx < activeCount;
    pip.classList.toggle('active', active);
    pip.classList.toggle('warn', active && pct <= 60 && pct > 30);
    pip.classList.toggle('crit', active && pct <= 30);
  });
  if (hudBodyPct) {
    hudBodyPct.textContent = `${pct}%`;
    hudBodyPct.classList.toggle('warn', pct <= 60 && pct > 30);
    hudBodyPct.classList.toggle('crit', pct <= 30);
  }
}

function startRun(): void {
  signals.toggle(0);
  resetSpectate();
  pauseButton?.classList.toggle('hidden', !!session);
  resetTouchControls();
  initAudio();
  roadAudio.stop();
  freeDrive = !session && activeTab === 'solo';
  sim.wet = !session && weather === 'rain';
  renderer.preview(false);
  renderer.setWeather(session ? 'day' : weather);
  hud.classList.toggle('free', freeDrive);
  endScreen.classList.toggle('free', freeDrive);
  const localRacer = session?.room.racers.find(racer => racer.number === session?.room.number);
  const activeRide = localRacer?.ride ?? selectedRide;
  sim.setPlayerRide(activeRide);
  hud.classList.toggle('cabin', renderer.getCamera() === 'cockpit' && activeRide !== 'pulsar');
  windowButton.classList.toggle('hidden', activeRide === 'pulsar');
  sound.setVehicleProfile(TD_PLAYER_SPECS[activeRide].soundProfile);
  sim.handling = session?.room.handling ?? 'easy';
  sim.reset(session?.room.difficulty ?? selectedDiff, !session);
  if (session) {
    sim.agents = [];
  }
  lanRaceHud.classList.toggle('hidden', !session);
  lanResults.classList.toggle('hidden', !session);
  document.querySelector('#clock-chip .metric-label')!.textContent = session ? 'RACE TIME' : 'CLOCK';
  elapsed = 0;
  cleanPasses = 0;
  updateBoostMeter();
  timeLeft = TD_DIFFICULTIES[selectedDiff].timeLimitSec;
  score = 0;
  combo = 1;
  comboTimer = 0;
  nearMisses = 0;
  takedowns.vehicles = takedowns.props = 0;
  lastNearMissAt = -10;
  integrity = 100;
  speedCamDone = false;
  toastTimer = 0;
  nextLmIdx = 0;
  markers.forEach((m) => m.el.classList.remove('passed'));
  updateIntegrity();
  hudClock.textContent = formatTime(session ? 0 : timeLeft);
  hudCombo.classList.add('hidden');
  hudDraftTag.classList.add('hidden');
  toastBanner.classList.add('hidden');
  startScreen.classList.add('hidden');
  endScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  state = 'playing';
  if (!session) showToast(touchUI
    ? (autoGas ? 'AUTO GAS · HOLD ARROWS TO STEER' : 'HOLD GAS TO GO')
    : 'W / ↑ GAS    ·    A D / ← → STEER');
}

function endRun(outcome: 'finished' | 'crashed' | 'timeout'): void {
  if (session) {
    raceStatus = outcome === 'finished' ? 'finished' : 'crashed';
    finalPose = makePoseTuple();
    if (lanSocket && raceRound > 0) {
      // May be dropped while reconnecting; the main loop resends until the room view confirms it
      lastPoseSent = performance.now();
      lanSocket.send({ t: 'pose', r: raceRound, p: finalPose, st: raceStatus });
    }
    restartBtn.classList.toggle('hidden', !session.room.host);
    restartBtn.disabled = true;
    lobbyBtn.classList.remove('hidden');
    menuBtn.textContent = 'Leave room';
  } else {
    restartBtn.classList.remove('hidden');
    restartBtn.disabled = false;
    restartBtn.innerHTML = 'Drive again <span aria-hidden="true">→</span>';
    lobbyBtn.classList.add('hidden');
    menuBtn.textContent = 'Back to route board';
  }
  state = outcome === 'finished' ? 'finished' : 'crashed';
  sound.setHorn(false);
  sound.stopEngine();
  roadAudio.stop();
  resetTouchControls();
  countdownBanner.classList.add('hidden');
  hud.classList.add('hidden');
  endScreen.classList.remove('hidden');

  if (outcome === 'crashed') {
    endBadge.textContent = 'Wrecked';
    endBadge.classList.add('crash');
    endTitle.textContent = 'Drive ended';
    endSubtitle.textContent = 'Heavy impact — watch wrong-side scooters & Metro Line 3 cones.';
  } else if (outcome === 'timeout') {
    endBadge.textContent = 'Time up';
    endBadge.classList.add('crash');
    endTitle.textContent = 'Clock expired';
    endSubtitle.textContent = session
      ? 'Race time limit reached after the leader finished.'
      : 'Thread near-misses (+1.5s) and use the service road to beat the jam!';
  } else {
    const bonus = session || freeDrive ? 0 : Math.round(timeLeft * 40);
    score += bonus;
    endBadge.textContent = 'Complete';
    endBadge.classList.remove('crash');
    endTitle.textContent = 'Finish line crossed';
    endSubtitle.textContent = session ? `Multiplayer · ${formatTime(elapsed)}` : freeDrive ? 'Free drive · Highway Sprint' : `Time trial · +${bonus} time bonus`;
  }

  statScore.textContent = Math.round(score).toLocaleString();
  statTime.textContent = formatTime(elapsed);
  statTopSpeed.textContent = `${Math.round(sim.player.topSpeedKmh)} km/h`;
  statNearMiss.textContent = String(nearMisses);
  statDist.textContent = `${(Math.min(TD_ROAD_LENGTH, Math.max(0, sim.player.s - 16)) / 1000).toFixed(2)} km`;

  if (session) {
    lastResultsKey = '';
    acceptRoom(session.room); // end-screen buttons, results table and spectate bar
    // Crashed out with others still driving: go straight to watching them
    if (outcome !== 'finished' && !raceOver(session.room)) setResultsMinimised(true);
  }
}

function updateRideCard(ride: TDPlayerRideId): void {
  const pSpec = TD_PLAYER_SPECS[ride];
  const vSpec = TD_VEHICLE_SPECS[pSpec.kind];
  specName.textContent = vSpec.name;
  specDrive.textContent = pSpec.drivetrain.toUpperCase();
  specMass.textContent = `${pSpec.massKg.toLocaleString()} kg`;
  barSpeed.style.width = `${Math.round((pSpec.maxSpeedKmh / 220) * 100)}%`;
  valSpeed.textContent = `${pSpec.maxSpeedKmh} km/h`;
  const brakeG = pSpec.brakeDecel / 9.81;
  barBrake.style.width = `${Math.round((brakeG / 1.38) * 100)}%`;
  valBrake.textContent = `${brakeG.toFixed(2)} G`;
  barGrip.style.width = `${Math.round((pSpec.tireGrip / 1.35) * 100)}%`;
  valGrip.textContent = `${pSpec.tireGrip.toFixed(2)} μ`;
  dialMid.textContent = String(Math.round(pSpec.maxSpeedKmh / 2));
  dialMaxEl.textContent = String(pSpec.maxSpeedKmh);
}

// Menu button wiring
vehicleBtns.forEach((btn) => {
  const active = btn.dataset.car === selectedRide;
  btn.classList.toggle('active', active);
  btn.setAttribute('aria-pressed', String(active));
  btn.addEventListener('click', () => {
    selectedRide = (btn.dataset.car as TDPlayerRideId) || 'swift';
    saveChoices({ ride: selectedRide });
    vehicleBtns.forEach((b) => {
      b.classList.toggle('active', b === btn);
      b.setAttribute('aria-pressed', String(b === btn));
    });
    sim.setPlayerRide(selectedRide);
    updateRideCard(selectedRide);
    if (session && state === 'menu') {
      void configureLan({ ride: selectedRide });
    }
  });
});
updateRideCard(selectedRide);

diffBtns.forEach((btn) => {
  const active = btn.dataset.difficulty === selectedDiff;
  btn.classList.toggle('active', active);
  btn.setAttribute('aria-pressed', String(active));
  btn.addEventListener('click', () => {
    const difficulty = (btn.dataset.difficulty as TDDifficulty) || 'moderate';
    if (session) {
      if (state === 'menu' && canEditRoom(session.room)) configureLan({ difficulty });
      return;
    }
    syncDiffUI(difficulty, false);
    saveChoices({ difficulty });
    sim.reset(difficulty, false);
  });
});

startBtn.addEventListener('click', () => {
  if (touchUI && tiltEnabled) void enableTiltSteering();
  startRun();
});
restartBtn.addEventListener('click', () => {
  if (!session) startRun();
  else if (session.room.host) startLan();
  else if (raceOver(session.room) || session.room.round !== raceRound) {
    markReadyFromEndScreen();
    setModeTab('lan');
    backToMenu();
  } else {
    markReadyFromEndScreen(); // others still racing: stay and spectate until the host starts
  }
});
menuBtn.addEventListener('click', () => session ? leaveLan() : backToMenu());

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (state === 'playing') {
    if (!session && (e.code === 'Escape' || e.code === 'KeyP')) {
      e.preventDefault();
      if (!e.repeat) setPaused(!paused);
      return;
    }
    if (paused) return;
    if (!e.repeat && !isSpectating()) {
      if (e.code === 'KeyL') cycleLights();
      if (e.code === 'KeyQ') signals.toggle(-1);
      if (e.code === 'KeyE') signals.toggle(1);
    }
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  }
  if (isSpectating() && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    if (!e.repeat) cycleSpectate(e.code === 'ArrowLeft' ? -1 : 1);
    return;
  }
  if (e.code === 'KeyW' || e.code === 'ArrowUp') input.throttle = true;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') input.brake = true;
  if (e.code === 'Space') input.handbrake = true;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') input.left = true;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') input.right = true;
  if (e.code === 'KeyH') input.horn = true;
  if (e.code === 'KeyF') input.dipper = true;
  if (!e.repeat && e.code === 'KeyC') cycleCamera();
  if (!e.repeat && e.code === 'KeyO' && state === 'playing') toggleWindow();
  if (!e.repeat && !session && state === 'playing' && e.code === 'KeyR') startRun();
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') input.throttle = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') input.brake = false;
  if (e.code === 'Space') input.handbrake = false;
  if (e.code === 'KeyA' || e.code === 'ArrowLeft') input.left = false;
  if (e.code === 'KeyD' || e.code === 'ArrowRight') input.right = false;
  if (e.code === 'KeyH') input.horn = false;
  if (e.code === 'KeyF') input.dipper = false;
});

const pausePanel = document.querySelector<HTMLElement>('#pause-panel');
const pauseButton = document.querySelector<HTMLButtonElement>('#pause-drive');
let paused = false;
let windowOpen = false;
const windowButton = document.querySelector<HTMLButtonElement>('#window-audio')!;
function toggleWindow(): void {
  if (sim.player.rideId === 'pulsar') return;
  windowOpen = !windowOpen;
  windowButton.setAttribute('aria-pressed', String(windowOpen));
  windowButton.textContent = windowOpen ? 'Cockpit window · Open' : 'Cockpit window · Closed';
  if (!paused) showToast(windowButton.textContent);
}
windowButton.addEventListener('click', toggleWindow);
function setPaused(value: boolean): void {
  if (session || state !== 'playing') return;
  paused = value;
  hud.inert = value;
  if (!value) lastTime = performance.now();
  pausePanel?.classList.toggle('hidden', !value);
  clearDrivingInput();
  if (value) {
    sound.stopEngine();
    roadAudio.stop();
    sound.setHorn(false);
    const remaining = Math.max(0,(TD_ROAD_LENGTH-sim.player.s)/1000);
    document.getElementById('pause-info')!.textContent =
      `${specName.textContent} · ${remaining.toFixed(2)} km to City Gate`;
    document.getElementById('resume-drive')?.focus();
  }
}
pauseButton?.addEventListener('click', () => setPaused(true));
document.querySelector('#resume-drive')?.addEventListener('click', () => setPaused(false));
document.querySelector('#retry-drive')?.addEventListener('click', () => {
  setPaused(false);
  startRun();
});
document.querySelector('#exit-drive')?.addEventListener('click', () => {
  setPaused(false);
  backToMenu();
});
window.addEventListener('blur', () => {
  clearDrivingInput();
  setPaused(true);
});
function clearDrivingInput(): void {
  input.throttle = false;
  input.brake = false;
  input.handbrake = false;
  input.left = false;
  input.right = false;
  input.horn = false;
  input.dipper = false;
  resetTouchControls();
}
window.addEventListener('resize', () => renderer.resize());
new ResizeObserver(() => renderer.resize()).observe(canvas);

const touchControls = document.getElementById('touch-controls')!;
const touchAuto = document.getElementById('touch-auto') as HTMLButtonElement;
const touchGasBtn = document.getElementById('touch-gas') as HTMLButtonElement;
const touchTiltBtn = document.getElementById('touch-tilt-btn') as HTMLButtonElement;
const tiltIndicator = document.getElementById('tilt-indicator') as HTMLDivElement;
const tiltDot = document.getElementById('tilt-dot') as HTMLDivElement;
const touchSteerFallback = document.getElementById('touch-steer-fallback') as HTMLDivElement;
const driveButtons = touchControls.querySelectorAll<HTMLButtonElement>('button[data-drive]');
const touchPointers = new Map<number, {
  group: Element | null;
  button: HTMLButtonElement | null;
}>();
const pressedControls = new Set<string>();
let autoGas = savedChoices.autoGas ?? true;
let touchUI = false;

// === Phone Gravity / Tilt Steering ===
let tiltEnabled = false;
let tiltListening = false;
let tiltHasData = false;
let tiltZeroDeg: number | null = null;
let tiltSmoothDeg = 0;
let tiltAxis = 0;

function getScreenAngle(): number {
  const angle = window.screen?.orientation?.angle;
  if (typeof angle === 'number') return ((angle % 360) + 360) % 360;
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' ? ((legacy % 360) + 360) % 360 : 0;
}

function updateTiltUI(): void {
  const usingTilt = tiltEnabled && tiltHasData;
  tiltIndicator.classList.toggle('hidden', !usingTilt);
  touchSteerFallback.classList.toggle('hidden', usingTilt);
  touchTiltBtn.textContent = usingTilt ? 'Tilt on' : 'Tilt';
  touchTiltBtn.setAttribute('aria-pressed', String(usingTilt));
}

function applyRawTiltDeg(rawDeg: number): void {
  if (!Number.isFinite(rawDeg)) return;
  if (!tiltHasData) {
    tiltHasData = true;
    updateTiltUI();
  }
  if (tiltZeroDeg === null) tiltZeroDeg = rawDeg;
  // Clamp calibration offset so resting phone at a slight angle still feels natural
  const rel = rawDeg - tiltZeroDeg;
  tiltSmoothDeg += (rel - tiltSmoothDeg) * 0.34;

  const deadzone = 2.5;
  const maxTilt = 22;
  const abs = Math.abs(tiltSmoothDeg);
  if (abs <= deadzone) {
    tiltAxis = 0;
  } else {
    const norm = Math.min(1, (abs - deadzone) / (maxTilt - deadzone));
    tiltAxis = Math.sign(tiltSmoothDeg) * Math.pow(norm, 1.15);
  }
  tiltDot.style.setProperty('--tilt-px', `${(tiltAxis * 30).toFixed(1)}px`);
}

function onDeviceOrientation(e: DeviceOrientationEvent): void {
  if (!tiltEnabled) return;
  const angle = getScreenAngle();
  let rawDeg: number | null = null;
  if (angle === 0 && typeof e.gamma === 'number') rawDeg = e.gamma;
  else if (angle === 180 && typeof e.gamma === 'number') rawDeg = -e.gamma;
  else if (angle === 90 && typeof e.beta === 'number') rawDeg = e.beta;
  else if (angle === 270 && typeof e.beta === 'number') rawDeg = -e.beta;
  else if (typeof e.gamma === 'number') rawDeg = e.gamma;
  if (rawDeg !== null) applyRawTiltDeg(rawDeg);
}

function onDeviceMotion(e: DeviceMotionEvent): void {
  // Fallback if deviceorientation isn't firing but gravity accelerometer is
  if (!tiltEnabled || tiltHasData) return;
  const g = e.accelerationIncludingGravity;
  if (!g || typeof g.x !== 'number' || typeof g.y !== 'number') return;
  const angle = getScreenAngle();
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const sign = isIOS ? 1 : -1;
  const latG = angle === 90 ? g.y : angle === 270 ? -g.y : g.x * sign;
  const approxDeg = Math.asin(Math.max(-1, Math.min(1, latG / 9.81))) * (180 / Math.PI);
  applyRawTiltDeg(approxDeg);
}

function startTiltListeners(): void {
  if (tiltListening) return;
  tiltListening = true;
  window.addEventListener('deviceorientation', onDeviceOrientation, true);
  window.addEventListener('devicemotion', onDeviceMotion, true);
}

async function enableTiltSteering(): Promise<void> {
  tiltEnabled = true;
  tiltZeroDeg = null;
  try {
    const doe = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof doe?.requestPermission === 'function') {
      const res = await doe.requestPermission();
      if (res !== 'granted') {
        tiltEnabled = false;
        updateTiltUI();
        showToast('Motion permission denied — using touch steering');
        return;
      }
    }
    startTiltListeners();
    updateTiltUI();
  } catch {
    tiltEnabled = false;
    updateTiltUI();
  }
}

function enableTouchUI(): void {
  if (touchUI) return;
  touchUI = true;
  document.body.classList.add('touch-active');
  setAutoGas(autoGas);
  startTiltListeners();
  updateTiltUI();
}

if (window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0) {
  enableTouchUI();
}
window.addEventListener('touchstart', enableTouchUI, { once: true, passive: true });
window.addEventListener('orientationchange', () => { tiltZeroDeg = null; });

function showPressedControls(): void {
  const pressed = new Set([...touchPointers.values()].map(pointer => pointer.button));
  pressedControls.clear();
  for (const button of driveButtons) {
    const active = pressed.has(button);
    button.classList.toggle('active', active);
    if (active) pressedControls.add(button.dataset.drive!);
  }
}

touchControls.addEventListener('pointerdown', event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-drive]');
  if (!button || event.button !== 0 || state !== 'playing') return;

  event.preventDefault();
  touchControls.setPointerCapture(event.pointerId);
  touchPointers.set(event.pointerId, { group: button.closest('.touch-steer-fallback'), button });
  showPressedControls();
});

touchControls.addEventListener('pointermove', event => {
  const pointer = touchPointers.get(event.pointerId);
  if (!pointer?.group) return;

  const button = document.elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLButtonElement>('button[data-drive]');
  const next = button && pointer.group.contains(button) ? button : null;
  if (next === pointer.button) return;

  pointer.button = next;
  showPressedControls();
});

function releaseTouchPointer(event: PointerEvent): void {
  if (touchPointers.delete(event.pointerId)) showPressedControls();
}

touchControls.addEventListener('pointerup', releaseTouchPointer);
touchControls.addEventListener('pointercancel', releaseTouchPointer);
touchControls.addEventListener('lostpointercapture', releaseTouchPointer);
touchControls.addEventListener('contextmenu', event => event.preventDefault());

function setAutoGas(enabled: boolean): void {
  autoGas = enabled;
  touchAuto.setAttribute('aria-pressed', String(enabled));
  touchGasBtn.classList.toggle('hidden', enabled);
}

touchAuto.addEventListener('click', () => {
  setAutoGas(!autoGas);
  saveChoices({ autoGas });
});

touchTiltBtn.addEventListener('click', () => {
  if (tiltEnabled) {
    tiltEnabled = false;
    tiltAxis = 0;
    updateTiltUI();
    showToast('Switched to touch steering');
  } else {
    void enableTiltSteering().then(() => {
      if (!tiltHasData && !window.isSecureContext) {
        showToast('Tilt needs HTTPS on phones — using touch steering');
      } else if (tiltEnabled) {
        showToast(tiltHasData ? 'Tilt steering enabled' : 'Waiting for motion · arrows still active');
      }
    });
  }
});

function resetTouchControls(): void {
  for (const pointerId of touchPointers.keys()) {
    if (touchControls.hasPointerCapture(pointerId)) touchControls.releasePointerCapture(pointerId);
  }
  touchPointers.clear();
  showPressedControls();
  tiltZeroDeg = null;
  tiltSmoothDeg = 0;
  tiltAxis = 0;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resetTouchControls();
    setPaused(true);
  }
});

function getActiveInput(): TDInput {
  if (!touchUI) return input;

  const brake = input.brake || pressedControls.has('brake');
  const handbrake = input.handbrake || pressedControls.has('handbrake');
  const useTilt = tiltEnabled && tiltHasData && !input.left && !input.right;
  return {
    throttle: !brake && !handbrake && (input.throttle || pressedControls.has('throttle') || autoGas),
    brake,
    handbrake,
    left: input.left || (!useTilt && pressedControls.has('left')),
    right: input.right || (!useTilt && pressedControls.has('right')),
    steerAxis: useTilt ? tiltAxis : undefined,
    horn: input.horn || pressedControls.has('horn'),
    dipper: input.dipper || pressedControls.has('dipper'),
  };
}

// Initialize preview scene
sim.reset(selectedDiff, false);

(window as unknown as { __GAME2D_PERF__: () => unknown }).__GAME2D_PERF__ = () => ({
  fps: fpsActual,
  agents: sim.agents.length,
  s: Math.round(sim.player.s),
  speedKmh: Math.round(sim.player.speed * 3.6),
});

let lastTime = performance.now();
function loop(now: number): void {
  requestAnimationFrame(loop);
  // Keep the finish scene intact while the solo results are open.
  if (document.hidden || paused || (!session && (state === 'finished' || state === 'crashed'))) return;
  const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
  lastTime = now;

  fpsFrames++;
  if (now - fpsWindowStart >= 450) {
    fpsActual = Math.round((fpsFrames * 1000) / (now - fpsWindowStart));
    fpsFrames = 0;
    fpsWindowStart = now;
  }

  const countdown = session && state === 'playing' ? Math.max(0, countdownAt - now) : 0;
  if (countdown > 0) {
    countdownBanner.textContent = String(Math.ceil(countdown / 1000));
    countdownBanner.classList.remove('hidden');
  } else if (session && state === 'playing' && now < goBannerUntil) {
    countdownBanner.textContent = 'GO!';
    countdownBanner.classList.remove('hidden');
  } else {
    countdownBanner.classList.add('hidden');
  }
  const isPlaying = state === 'playing' && !countdown;
  if (session && (state === 'playing' || isSpectating())) {
    // Keep LAN traffic and peers moving after our own run ends so we can spectate
    stepLanInterpolation(dt, now);
  }
  if (session && state === 'playing') {
    if (isPlaying && lanSocket && raceRound > 0 && now - lastPoseSent >= 28) {
      lastPoseSent = now;
      lanSocket.send({ t: 'pose', r: raceRound, p: makePoseTuple(), st: raceStatus });
    }
  } else if (session && lanSocket && finalPose && raceStatus !== 'racing' && raceRound > 0 &&
             session.room.round === raceRound && now - lastPoseSent >= 300) {
    // Keep reporting our finish/crash until the server's room view no longer shows us racing
    const me = session.room.racers.find(r => r.number === session!.room.number);
    if (me?.status === 'racing' && session.room.startsIn !== null) {
      lastPoseSent = now;
      lanSocket.send({ t: 'pose', r: raceRound, p: finalPose, st: raceStatus });
    } else {
      finalPose = null;
    }
  }
  const frameInput = getActiveInput();
  if (session && isPlaying) sim.updateRecovery(peers);
  const res = sim.step(dt, frameInput, isPlaying, !!session);

  if (isPlaying) {
    elapsed += dt;
    if (!freeDrive) timeLeft = Math.max(0, timeLeft - dt);
    const kmh = sim.player.speed * 3.6;

    const { gear, rpmNorm, braking } = sim.player;
    const engineLoaded = sim.player.reverse
      ? frameInput.brake && !frameInput.throttle
      : frameInput.throttle && !frameInput.brake && !(braking && sim.player.kind !== 'pulsar');
    const inCabin = hud.classList.contains('cabin');
    sound.setCabinMuffle(inCabin && !windowOpen);
    sound.setHorn(frameInput.horn);
    roadAudio.update(sim.player, sim.agents, engineLoaded, res.tireScrub, sim.wet,
      inCabin, windowOpen, renderer.wiperPhase,
      renderer.getClosestMetroTrain(sim.player.s, sim.player.lateral));
    if (res.passEvent) {
      sound.playPassWhoosh(res.passEvent.heavy, res.passEvent.pan, res.passEvent.relSpeed);
    }

    const impactPan = (sim.lastSparkEvent?.side ?? 0) * 0.65;

    // Free collisions: knocked vehicles and smashed work-zone props.
    const smashedProps = res.smashed.cones + res.smashed.barriers;
    if (smashedProps > 0) {
      sound.playKnock(res.smashed.barriers > 0, impactPan);
      takedowns.props += smashedProps;
      if (!freeDrive) score += res.smashed.cones * 25 + res.smashed.barriers * 120;
      if (res.impact === 'none') {
        showToast(res.smashed.barriers ? `BARRIER DOWN · ${takedowns.props} SMASHED` : `CONE · ${takedowns.props} SMASHED`);
      }
    }
    if (res.knocks > 0) {
      sound.playTakedown(impactPan);
      takedowns.vehicles += res.knocks;
      if (!freeDrive) score += res.knocks * 250;
      if (freeDrive) showToast(`TAKEDOWN · ${takedowns.vehicles} TOTAL`);
    }

    if (!freeDrive) {
      if (kmh > 75) score += (kmh - 65) * 0.16 * combo * dt;

      // Slipstream draft & slingshot boost
      if (res.isDrafting && sim.player.boostTimer <= 0) {
        sim.player.draftCharge = Math.min(1, sim.player.draftCharge + dt * 0.9);
        hudDraftTag.classList.remove('hidden');
        hudDraftTag.textContent = sim.player.draftCharge >= 0.7 ? 'PULL OUT!' : 'DRAFT';
      } else {
        if (sim.player.draftCharge >= 0.7 && sim.player.boostTimer <= 0) {
          const fullBonus = Math.max(0, (sim.player.draftCharge - 0.7) / 0.3);
          sim.player.boostTimer = 4.0 + fullBonus * 1.2;
          sim.player.draftCharge = 0;
          sound.playBoost();
          score += 150 * combo;
          showToast('SLIPSTREAM BOOST! +150');
        } else {
          sim.player.draftCharge = Math.max(0, sim.player.draftCharge - dt * 1.4);
        }
        if (sim.player.boostTimer > 0) {
          hudDraftTag.classList.remove('hidden');
          hudDraftTag.textContent = `BOOST ${sim.player.boostTimer.toFixed(1)}s`;
        } else {
          hudDraftTag.classList.add('hidden');
        }
      }
      speedDial.classList.toggle('boosting', sim.player.boostTimer > 0);
      if (sim.recovery > .1 && !sim.speedZone && sim.player.boostTimer <= 0 && !sim.player.reverse && !res.isDrafting) {
        hudDraftTag.classList.remove('hidden');
        hudDraftTag.textContent = 'CATCH UP';
      }

      if (!session) {
        if (res.impact !== 'none') cleanPasses = 0;
        else if (res.passes > 0) {
          cleanPasses += res.passes;
          score += res.passes * 75 * combo;
          if (cleanPasses >= 3) {
            cleanPasses %= 3;
            sim.player.boostTimer = Math.min(7.5, sim.player.boostTimer + 3.5);
            sound.playBoost();
            showToast('CLEAN TRIPLE · BOOST!');
          } else if (!res.nearMiss) {
            showToast(`CLEAN PASS  ${cleanPasses}/3 · +${res.passes * 75 * combo}`);
          }
        }
      }

      updateBoostMeter();

      // Combo decay
      if (combo > 1) {
        comboTimer -= dt * (kmh < 80 ? 1.8 : 1.0);
        if (comboTimer <= 0) {
          combo = 1;
          hudCombo.classList.add('hidden');
        }
      }

      // Near miss
      if (res.nearMiss) {
        nearMisses++;
        const dbl = elapsed - lastNearMissAt < 1.3;
        lastNearMissAt = elapsed;
        combo = Math.min(8, combo + 1);
        comboTimer = 4.6;
        const bonusSec = dbl ? 3.0 : 1.5;
        const pts = (dbl ? 300 : 150) * combo;
        timeLeft += bonusSec;
        if (sim.player.boostTimer > 0) {
          sim.player.boostTimer = Math.min(7.5, sim.player.boostTimer + 1.2);
        }
        score += pts;
        sound.playChime(1 + combo * 0.08);
        hudCombo.textContent = `×${combo}`;
        hudCombo.classList.remove('hidden');
        showToast(dbl ? `DOUBLE SQUEEZE ×${combo} · +3.0s` : `NEAR MISS ×${combo} · +1.5s`);
      }

      // Speed camera
      if (!speedCamDone && sim.player.s >= TD_SPEED_CAM_S) {
        speedCamDone = true;
        if (kmh <= 105) {
          timeLeft += 2.0;
          score += 500;
          sound.playChime(1.25);
          showToast('CLEAN SPEED PASS · +2.0s  +500');
        } else {
          flash('cam-flash');
          sound.playCameraFlash();
          score += 1000;
          showToast(`E-CHALLAN ${Math.round(kmh)} KM/H · OUTLAW +1000`);
        }
      }

    }

    // Impact handling (both roadside scrapes & car crashes cost body % + minimal sparks)
    if (res.impact === 'scrape' || res.impact === 'crash') {
      const dmg = res.damagePct || (res.impact === 'crash' ? 20 : 8);
      if (!freeDrive) integrity = Math.max(0, integrity - dmg);
      updateIntegrity();
      flash('scrape-flash');
      const severity = integrity <= 0 ? 1.25 : Math.min(1.15, Math.max(0.45, dmg / 24));
      if (res.impact === 'crash' || integrity <= 0) sound.playCrash(severity, impactPan);
      else sound.playScrape(severity, impactPan);
      combo = 1;
      hudCombo.classList.add('hidden');
      if (integrity <= 0) {
        endRun('crashed');
      } else {
        const label = res.knocks > 0 ? 'TAKEDOWN' : res.impact === 'crash' ? 'IMPACT' : 'SCRAPE';
        if (!freeDrive) showToast(`${label} -${dmg}% · BODY ${Math.round(integrity)}%`);
      }
    } else if (sim.player.s >= TD_ROAD_LENGTH) {
      sound.playChime(1.4);
      endRun('finished');
    } else if (!session && !freeDrive && timeLeft <= 0) {
      endRun('timeout');
    }

    // Update HUD
    const remKm = Math.max(0, (TD_ROAD_LENGTH - sim.player.s) / 1000);
    hudDist.textContent = remKm.toFixed(2);
    routeFill.style.width = `${Math.min(100, Math.max(0, (sim.player.s / TD_ROAD_LENGTH) * 100)).toFixed(1)}%`;
    while (nextLmIdx < markers.length && sim.player.s >= markers[nextLmIdx].s) {
      markers[nextLmIdx++].el.classList.add('passed');
    }
    const nextLm = markers[nextLmIdx];
    const lmRem = nextLm ? nextLm.s - sim.player.s : Infinity;
    const bend = sim.bendNotice;
    if (sim.speedZone) {
      landmarkNotice.textContent = sim.speedZone === 'SERVICE' ? 'SERVICE · 48 km/h' : 'SHOULDER · 66 km/h';
      landmarkNotice.classList.remove('hidden');
    } else if (bend) {
      landmarkNotice.textContent = bend;
      landmarkNotice.classList.remove('hidden');
    } else if (lmRem <= 240) {
      landmarkNotice.textContent = `${nextLm.name} · ${Math.ceil(lmRem / 25) * 25} m`;
      landmarkNotice.classList.remove('hidden');
    } else {
      landmarkNotice.classList.add('hidden');
    }

    hudClock.textContent = formatTime(session ? elapsed : timeLeft);
    clockChip.classList.toggle('clock-warn', !session && timeLeft <= 15 && timeLeft > 7);
    clockChip.classList.toggle('clock-crit', !session && timeLeft <= 7);
    hudScore.textContent = Math.round(score).toLocaleString();
    hudSpeed.textContent = String(Math.round(Math.abs(sim.player.vLong) * 3.6));
    hudGear.textContent = sim.player.reverse ? 'R' : String(gear);
    hudRpm.style.width = `${Math.round(rpmNorm * 100)}%`;
    const dialMax = TD_PLAYER_SPECS[sim.player.rideId].maxSpeedKmh;
    const sweepDeg = Math.min(246, (kmh / dialMax) * 246);
    speedDial.style.setProperty('--speed-sweep', `${sweepDeg.toFixed(1)}deg`);

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastBanner.classList.add('hidden');
    }
  }

  if (state === 'playing') {
    const code = (name: string, fallback: string) =>
      name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || fallback;
    const mapRacers: MinimapRacer[] = [
      { id: 'self', label: 'YOU', s: sim.player.s, color: '#ffd144', isSelf: true, slot: session?.room.racers.find(r => r.number === session?.room.number)?.gridSlot, status: session ? raceStatus : 'racing' },
    ];
    if (session) {
      for (const peer of peers) {
        mapRacers.push({
          id: `p${peer.number}`,
          label: /^Driver \d+$/.test(peer.name) ? `D${peer.number}` : code(peer.name, `D${peer.number}`),
          s: peer.pose?.s ?? gridPosition(peer.gridSlot ?? peer.number - 1).s,
          place: peer.place, slot: peer.gridSlot,
          color: DRIVER_COLORS[(peer.number - 1) % DRIVER_COLORS.length],
          status: peer.status,
        });
      }
    }
    minimap.update(mapRacers);
  } else {
    minimap.update([]);
  }

  renderer.signal = state === 'playing' ? signals.step(dt, sim.player.heading) : 0;
  renderer.render(sim, dt, now, peers);
}

requestAnimationFrame(loop);

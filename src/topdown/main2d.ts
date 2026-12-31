import { FramePacer, physicsSteps } from './FramePacer';
import { setupRaceDisplay } from './RaceDisplay';
import { pointsTable, setText, setupJoinForm, updateTower } from './RaceUI2D';
import { RaceDirector, preciseTime, finishMargin } from './RaceDirector';
import { mapOffset } from './RoadSections';
import { canEditRoom, showRoomSetting } from './RoomSettings';
import { DRIVER_COLORS, gridPosition, ROOM_CAPACITY } from './RaceGrid';
import { awards, cups, standings } from './Championship';
import { Career, specials, prices, upgrades, type Upgrade } from './Career';
import { courses, skies, wet, type Course, type Sky } from './Courses';
import { loadChoices, saveChoices, type Camera2D } from './Preferences';
import { RaceMinimap, type MinimapRacer } from './RaceMinimap';
import { AttractRun } from './Attract';
import { Rivals } from './Rivals';
import { LAP, lapAt, lapDistance, LAPS, LINE_AT } from './Circuit';
import { CircuitRivals, PLAYER_SLOT } from './CircuitRivals';
import { lampsAt, LapPanel, StartLights } from './CircuitHud';
import '../style.css';
import '../race2d.css';
import '../setup2d.css';
import { ArrivalClock, CONTACT_HORIZON_MS } from './LanProtocol';
import { LanSocket, lanRequest, raceEndpoint } from './LanClient';
import type {
  AgentDyn,
  PublicRoom, RankedTime,
  AgentMeta,
  LanServerMsg,
  PeerTick,
  Pose,
  PoseTuple,
  Racer,
  RaceStatus, RaceOptions,
  RoomView,
  Session,
} from './LanProtocol';
import { SoundEngine } from '../audio/SoundEngine';
import type { TDAgent, TDInput } from './TopDownSim';
import { ClipRecorder, downloadClip, photoFinish, photoTime, type PhotoFinish } from './Highlights';
import { RaceReplay } from './RaceReplay';
import { Drive2DSim, type NetworkPeerBody } from './Drive2DSim';
import { activeRenderer, createRaceRenderer, saveRendererChoice, type RendererChoice } from './RaceRenderer';
import { GLRaceRenderer } from './gl/GLRaceRenderer';
import {
  TD_DIFFICULTIES,
  TD_LANDMARKS,
  TD_PLAYER_SPECS,
  TD_ROAD_LENGTH,
  TD_SPEED_CAM_S,
  TD_VEHICLE_SPECS,
  TDDifficulty,
  type TDHandling,
  TD_HANDLING,
  TDGameState,
  TDPlayerRideId,
} from './TopDownTypes';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const screenFlash = document.getElementById('screen-flash');
const countdownBanner = document.getElementById('countdown-banner')!;
const countdownValue = document.getElementById('countdown-value')!;
const lampRow = countdownBanner.querySelector('.start-lights')!;
const lapPanel = new LapPanel(document.getElementById('lap-panel')!);
const startLights = new StartLights();
const startScreen = document.getElementById('start-screen')!;
const hud = document.getElementById('hud')!;
const endScreen = document.getElementById('end-screen')!;

const tabSolo = document.getElementById('tab-solo') as HTMLButtonElement;
const tabLan = document.getElementById('tab-lan') as HTMLButtonElement;
const soloActions = document.getElementById('solo-actions')!;
const playerContact = document.querySelector<HTMLInputElement>('#player-contact')!;
const contactState = document.getElementById('contact-state')!;
playerContact.addEventListener('change', () => configureLan({ playerContact: playerContact.checked }));
const lanPanel = document.getElementById('lan-panel')!;
const lanSetup = document.getElementById('lan-setup')!;
const lanRoom = document.getElementById('lan-room')!;

const shortcuts = document.querySelector('.setup-shortcuts')!;
const picker = document.querySelector<HTMLDialogElement>('#vehicle-picker')!;
const settings = document.querySelector<HTMLDialogElement>('#drive-settings')!;
const chooseVehicle = document.querySelector<HTMLButtonElement>('#choose-vehicle')!;
chooseVehicle.onclick = () => {
  picker.showModal();
  picker.querySelector<HTMLButtonElement>('.vehicle-btn.active')?.focus();
};
document.getElementById('open-settings')!.onclick = () => {
  settings.showModal();
  settings.querySelector('.picker-body')!.scrollTop = 0;
};
function closeSetupDialogs() {
  closeDisplay();
  picker.close();
  settings.close();
}
const eventGrid = document.querySelector('.event-grid')!;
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
const minimap = new RaceMinimap(document.getElementById('race-minimap')!, updateTower);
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


const endBadge = document.getElementById('end-badge')!;
const endTitle = document.getElementById('end-title')!;
const endSubtitle = document.getElementById('end-subtitle')!;
const statScore = document.getElementById('stat-score')!;
const statTime = document.getElementById('stat-time')!;
const statTopSpeed = document.getElementById('stat-topspeed')!;
const statNearMiss = document.getElementById('stat-nearmiss')!;
const statDist = document.getElementById('stat-dist')!;

const markers: {s: number; name: string; el: HTMLElement}[] = TD_LANDMARKS.map((lm, i) => {
  const el = document.getElementById(`lm-${i}`)!;
  el.style.setProperty('--marker-position', `${(lm.s / TD_ROAD_LENGTH) * 100}%`);
  return { ...lm, el };
});

const savedChoices = loadChoices();
let selectedRide: TDPlayerRideId = savedChoices.ride ?? 'swift';
let selectedDiff: TDDifficulty = savedChoices.difficulty ?? 'moderate';
const handlingBtns = document.querySelectorAll<HTMLButtonElement>('#handling-buttons .seg-btn');
/** The player's own solo choice. Multiplayer rooms override it without saving. */
let soloHandling: TDHandling = savedChoices.handling ?? 'easy';
let soloLaps = savedChoices.laps ?? LAPS;
const sim = new Drive2DSim(selectedRide);
const overhead = createRaceRenderer(canvas);
/** The self-driving race behind the setup screen. Created on the first menu frame. */
let attract: AttractRun | undefined;
let attractAt = 0;
const cameraSwitches = document.querySelectorAll<HTMLInputElement>('[data-steady-camera]');
const systemMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
function syncCameraSwitches() {
  cameraSwitches.forEach(input => {
    input.checked = overhead.steadyCamera || systemMotion.matches;
    input.disabled = systemMotion.matches;
    input.title = systemMotion.matches ? 'Reduced motion is enabled on this device' : 'Fixed zoom and no camera shake';
  });
}
try { overhead.steadyCamera = localStorage.getItem('rush-steady-camera') === '1'; } catch { /* Session only */ }
syncCameraSwitches();
systemMotion.addEventListener('change', syncCameraSwitches);
cameraSwitches.forEach(input => input.addEventListener('change', () => {
  overhead.steadyCamera = input.checked;
  syncCameraSwitches();
  try { localStorage.setItem('rush-steady-camera', input.checked ? '1' : '0'); } catch { /* Session only */ }
}));

const cameraBtns = document.querySelectorAll<HTMLButtonElement>('#camera-buttons .seg-btn');
const camToggleBtn = document.getElementById('cam-toggle') as HTMLButtonElement;
const pauseFpvCheck = document.getElementById('pause-fpv') as HTMLInputElement;
function setCameraView(mode: Camera2D, persist = true, notify = false): void {
  overhead.setCamera(mode);
  const isFpv = mode === 'fpv';
  cameraBtns.forEach(btn => {
    const active = btn.dataset.camera === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  camToggleBtn.textContent = isFpv ? '3RD' : '1ST';
  camToggleBtn.setAttribute('aria-pressed', String(isFpv));
  camToggleBtn.setAttribute('aria-label', isFpv ? 'Switch to third-person view' : 'Switch to first-person view');
  pauseFpvCheck.checked = isFpv;
  if (persist) saveChoices({ camera2d: mode });
  if (notify && state === 'playing') {
    showToast(isFpv ? 'FIRST PERSON' : 'THIRD PERSON');
  }
}
setCameraView(savedChoices.camera2d ?? 'chase', false);
cameraBtns.forEach(btn => btn.addEventListener('click', () => {
  setCameraView((btn.dataset.camera as Camera2D) || 'chase');
  updateSettingsSummary();
}));
camToggleBtn.addEventListener('click', () => {
  setCameraView(overhead.cameraMode === 'fpv' ? 'chase' : 'fpv', true, true);
  camToggleBtn.blur();
});
pauseFpvCheck.addEventListener('change', () => {
  setCameraView(pauseFpvCheck.checked ? 'fpv' : 'chase', true, false);
});

// Graphics: the 3D WebGL renderer or the 80s arcade Canvas one. A canvas that has
// handed out a WebGL context cannot give a 2D one, so switching saves and reloads.
const graphicsBtns = document.querySelectorAll<HTMLButtonElement>('#graphics-buttons .seg-btn');
const graphicsNow = activeRenderer(overhead);
graphicsBtns.forEach(btn => {
  const choice = btn.dataset.renderer as RendererChoice;
  const on = choice === graphicsNow;
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
  if (choice === 'webgl' && !GLRaceRenderer.supported()) {
    btn.disabled = true;
    btn.title = 'This browser does not support WebGL 2';
  }
  btn.addEventListener('click', () => {
    if (choice === graphicsNow) return;
    if (session) { showToast('Leave the room to change graphics'); return; }
    saveRendererChoice(choice);
    const url = new URL(location.href);
    url.searchParams.delete('renderer');
    // replace() to a URL that differs only by #hash would not reload.
    if (url.href === location.href) location.reload(); else location.replace(url);
  });
});
let director = new RaceDirector();
let finishReplay = false;
const cupResults = document.getElementById('cup-results')!;
const rules = document.getElementById('race-rules')!;
const sprint = document.querySelector<HTMLInputElement>('#room-sprint')!;
const recovery = document.querySelector<HTMLInputElement>('#room-recovery')!;
const championship = document.querySelector<HTMLInputElement>('#room-series')!;
const board = document.getElementById('series-board')!;
function changeRules(patch: RaceOptions) {
  if (session && state==='menu' && canEditRoom(session.room)) configureLan(patch);
}
sprint.onchange = () => changeRules({sprint:sprint.checked});
recovery.onchange = () => changeRules({catchUp:recovery.checked});
championship.onchange = () => changeRules({championship:championship.checked});
function syncRules(room: RoomView) {
  rules.classList.toggle('hidden',!!room.publicRace || room.playerContact===undefined);
  sprint.checked=!!room.sprint;
  recovery.checked=room.catchUp!==false;
  championship.checked=!!room.championship;
  const series = room.series;
  sprint.disabled=recovery.disabled=!canEditRoom(room);
  championship.disabled=!canEditRoom(room) || !!(series?.heat && !series.completed);
  board.textContent = (room.publicRace ? 'Public race · ' : room.host ? '' : 'Set by host · ') +
    (sim.circuit ? sim.sprint ? '1 lap' : LAPS + ' laps' : room.sprint ? '2 km sprint' : 'Full route') + (room.playerContact ? ' · Contact' : ' · Ghosts') +
    (room.catchUp === false ? ' · No catch-up' : '') + (series ? ' · Championship' : '');
  if (series?.standings.length) {
    board.append(seriesTable(room, series.completed ? 'Final standings' : 'Next race ' + (series.heat + 1) + '/3'));
  }
}

function seriesTable(room: RoomView, title: string) {
  const me = room.racers.find(r => r.number === room.number);
  const series = room.series!;
  return pointsTable(title, series.standings.map(r => ({ ...r, self: r.entrant === me?.entrant })), series.completed);
}
let replay = new RaceReplay();
const replayBtn = document.getElementById('replay-btn')!;
const exitReplay = document.getElementById('exit-replay')!;
const shot = document.getElementById('race-shot')!;
const clipTools = document.getElementById('clip-tools')!;
const photoBtn = document.querySelector<HTMLButtonElement>('#photo-btn')!;
const highlightBtn = document.querySelector<HTMLButtonElement>('#highlight-btn')!;
const downloadBtn = document.getElementById('download-btn')!;
const clipStatus = document.getElementById('clip-status')!;
const recorder = new ClipRecorder();
let photo: PhotoFinish | undefined;
let playingPhoto: PhotoFinish | undefined;
let photoStart = 0;
let clipFile: File | undefined;
let replayTrigger: HTMLElement = replayBtn;

function setPhoto(value?: PhotoFinish) {
  photo = value;
  photoBtn.classList.toggle('hidden', !photo);
  if (photo) photoBtn.textContent = `Photo finish · ${photo.gap} ms`;
  clipTools.classList.toggle('hidden', !photo && (!replay.available || !recorder.mime));
  highlightBtn.classList.toggle('hidden', !recorder.mime);
  if (!clipFile && !highlightBtn.disabled) {
    highlightBtn.textContent = photo ? 'Create finish clip' : 'Create highlight';
    clipStatus.textContent = photo ? '' : replay.highlight;
  }
}

function resetReplay() {
  stopReplay();
  recorder.cancel();
  replay = new RaceReplay();
  clipFile = undefined;
  highlightBtn.disabled = false;
  downloadBtn.classList.add('hidden');
  setPhoto();
}

function stopReplay(complete = false) {
  if (!overhead.replaying) return;
  if (complete) recorder.finish();
  else if (highlightBtn.disabled) {
    recorder.cancel();
    highlightBtn.disabled = false;
    clipStatus.textContent = 'Recording cancelled';
  }
  playingPhoto = undefined;
  overhead.replaying = false;
  exitReplay.classList.add('hidden');
  endScreen.classList.remove('hidden');
  document.body.classList.remove('watching-replay', 'photo-replay');
  replayTrigger.focus();
}

function playReplay(trigger: HTMLElement, timing?: PhotoFinish) {
  replayTrigger = trigger;
  playingPhoto = timing;
  photoStart = performance.now();
  if (!timing) replay.play(photoStart, finishReplay, trigger === highlightBtn);
  overhead.replaying = true;
  shot.className = '';
  document.body.classList.add('watching-replay');
  document.body.classList.toggle('photo-replay', !!timing);
  endScreen.classList.add('hidden');
  exitReplay.textContent = trigger === highlightBtn ? 'Recording · Cancel' : timing ? 'Exit photo finish' : 'Replay · ½ speed　✕ Exit';
  exitReplay.classList.remove('hidden');
  exitReplay.focus();
}

replayBtn.onclick = () => playReplay(replayBtn);
photoBtn.onclick = () => playReplay(photoBtn, photo);
exitReplay.onclick = () => stopReplay();
downloadBtn.onclick = () => { if (clipFile) downloadClip(clipFile); };
highlightBtn.onclick = async () => {
  if (clipFile) {
    const files = [clipFile];
    if (!navigator.canShare?.({ files })) return downloadClip(clipFile);
    try { await navigator.share({ files, title: 'Traffic Rush India' }); }
    catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) clipStatus.textContent = 'Sharing unavailable. Use Download.';
    }
    return;
  }
  highlightBtn.disabled = true;
  clipStatus.textContent = 'Preparing clip…';
  recorder.start(canvas, file => {
    highlightBtn.disabled = false;
    if (!file) {
      clipStatus.textContent = 'Could not record this clip. Try again.';
      return;
    }
    clipFile = file;
    const share = navigator.canShare?.({ files: [file] });
    highlightBtn.textContent = share ? 'Share clip' : 'Download clip';
    downloadBtn.classList.toggle('hidden', !share);
    clipStatus.textContent = 'Clip ready · ' + (file.size / 1048576).toFixed(1) + ' MB';
    highlightBtn.focus();
  });
  if (highlightBtn.disabled) playReplay(highlightBtn, photo);
};
const sound = new SoundEngine();

let state: TDGameState = 'menu';
let elapsed = 0;
let stuckFor = 0;
let stuckHintAt = -Infinity;
let timeLeft = 98;
let score = 0;
let combo = 1;
let comboTimer = 0;
let nearMisses = 0;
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
const spectateStats = document.querySelector<HTMLElement>('#spectate-stats')!;
const watchName = document.querySelector<HTMLElement>('#watch-name')!;
const watchStatus = document.querySelector<HTMLElement>('#watch-status')!;
const watchHealth = document.querySelector<HTMLElement>('#watch-health')!;
const watchSpeed = document.querySelector<HTMLElement>('#watch-speed')!;
const watchPoints = document.querySelector<HTMLElement>('#watch-points')!;
const watchMisses = document.querySelector<HTMLElement>('#watch-misses')!;
const spectateList = document.querySelector<HTMLDivElement>('#spectate-list')!;
const spectateResults = document.querySelector<HTMLButtonElement>('#spectate-results')!;

let activeTab: 'solo' | 'lan' = 'solo';
let session: Session | undefined;
let lanSocket: LanSocket | null = null;
let lanConnecting = false;
let raceRound = 0;
let lastContact = 0;
let pendingAckFlush = false;
let currentFrameInput: TDInput = { throttle: false, brake: false, handbrake: false, left: false, right: false, horn: false, dipper: false };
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
const contactHorizon = CONTACT_HORIZON_MS / 1000;
let deliverySec = 0;
let tickClock = new ArrivalClock();
const peerTargets = new Map<number, { pose: Pose; vs: number; vl: number; rxAt: number; poseAge: number }>();
const activeLanAgents: TDAgent[] = [];
const networkPeerBodies: NetworkPeerBody[] = [];

// Only bridge the round trip. A matched server contact ends the prediction
// immediately, and an unconfirmed collision must never own the car indefinitely.
const shoves = new Map<string, { vs: number; vl: number; at: number }>();
sim.onPredictedShove = (key, vs, vl) => shoves.set(key, {vs, vl, at: performance.now()});
function advanceShove(key: string, vehicle: Pick<Pose,'s'|'lateral'>, now: number, dt: number) {
  const shove = shoves.get(key);
  if (!shove) return false;
  if (now - shove.at > 120) {
    shoves.delete(key);
    return false;
  }
  vehicle.s += shove.vs * dt;
  vehicle.lateral += shove.vl * dt;
  return true;
}

/** Smoothly damped extrapolation time: full speed up to 0.18s, then gently decays across jitter gaps instead of freezing. */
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
    Math.round((p.heading + p.spin) * 1000) / 1000,
    Math.round(p.steeringAngle * 1000) / 1000,
    Math.round(p.wheelPhase * 100) / 100,
    p.braking ? 1 : 0,
    Math.round(p.lean * 1000) / 1000,
    [integrity, Math.round(score), nearMisses],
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

function applyLanTick(round: number, peerTicks: PeerTick[], meta: AgentMeta[] | undefined, dyn: AgentDyn[], sentAt?: number): void {
  if (!session || round !== raceRound || (state !== 'playing' && !isSpectating())) return;
  // Date every sample from when the server sent it, so a late packet reads as an
  // older sample instead of pulling vehicles back.
  const now = tickClock.at(sentAt, performance.now());

  // 1. Update peer targets for 60fps dead-reckoning
  for (let i = 0; i < peerTicks.length; i++) {
    const [num, s, lateral, speed, heading, steeringAngle, wheelPhase, braking, lean, vs, vl, ageMs = 0, stats] = peerTicks[i];
    const pose: Pose = { s, lateral, speed, heading, steeringAngle, wheelPhase, braking: braking === 1, lean, stats };
    const pvs = vs ?? speed * Math.cos(heading);
    const pvl = vl ?? speed * Math.sin(heading);
    peerTargets.set(num, { pose, vs: pvs, vl: pvl, rxAt: now, poseAge: ageMs / 1000 });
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
    // The local traffic solver can create a wreck. Retire its old velocity
    // when the authoritative simulation reports normal driving again.
    if (!track.hasVel) track.agent.wreck = undefined;
    else if (track.agent.wreck) {
      track.agent.wreck.vs = track.targetVs;
      track.agent.wreck.vlat = track.targetVl;
    }
    track.agent.speed = speed;
    track.agent.braking = (flags & 1) === 1;
    track.agent.incident = (flags >> 4) & 3;
    track.agent.hornTime = flags & 8 ? .24 : 0;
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
    if (shoves.size && advanceShove('a'+a.id, a, now, dt)) {
      activeLanAgents.push(a);
      continue;
    }
    const rawAge = deliverySec + Math.max(0, (now - track.rxAt) / 1000);
    const age = dampedAge(rawAge, 0.22, 0.45);
    const vs = track.hasVel ? track.targetVs : a.direction * track.targetSpeed;
    const predS = track.targetS + vs * age;
    if (Math.abs(predS - a.s) > 18) {
      a.s = predS;
    } else {
      // A small correction slows the vehicle. It never reverses one.
      const step = vs * dt + (predS - a.s - vs * dt) * pullS;
      a.s += vs * step < 0 && Math.abs(predS - a.s) < 4 ? 0 : step;
    }
    const latAge = track.hasVel ? Math.min(0.16, rawAge) : 0;
    const predLat = Math.max(-24, Math.min(14, track.targetLat + track.targetVl * latAge));
    if (track.hasVel) a.lateral += track.targetVl * Math.min(dt, Math.max(0, .16 - rawAge + dt));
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
  networkPeerBodies.length = 0;
  for (const peer of peers) {
    const t = peerTargets.get(peer.number);
    if (!t) continue;
    const rawAge = deliverySec + Math.max(0, (now - t.rxAt) / 1000);
    const sampleAge = t.poseAge + rawAge;
    // The server already projected up to the contact horizon. Continue from there
    // through short sender stalls, then coast to a stop on a lost connection.
    const age = dampedAge(sampleAge, .28, .23);
    const lead = age - Math.min(contactHorizon, t.poseAge);
    const predS = Math.max(0, Math.min(sim.roadLength + 5, t.pose.s + t.vs * lead));
    if (!peer.pose) {
      peer.pose = { ...t.pose, s: predS };
    } else if (shoves.size && advanceShove('r'+peer.number, peer.pose, now, dt)) {
      continue;
    } else {
      const advance = age - dampedAge(sampleAge - dt, .28, .23);
      const coast = t.vs * (sampleAge < dt ? dt : advance);
      const error = predS - peer.pose.s - coast;
      const step = coast + error * pullS;
      if (Math.abs(error) > 25) peer.pose.s = predS;
      // A small correction slows the rival. It never reverses one.
      else if (t.vs * step >= 0 || Math.abs(error) >= 4) peer.pose.s += step;
      const latAge = Math.min(Math.max(0, contactHorizon - t.poseAge), rawAge);
      const predLat = Math.max(-24, Math.min(14, t.pose.lateral + t.vl * latAge));
      peer.pose.speed = t.pose.speed;
      peer.pose.lateral += t.vl * Math.min(dt, Math.max(0, contactHorizon - sampleAge + dt));
      peer.pose.lateral += (predLat - peer.pose.lateral) * pullAttr;
      const yawDelta = t.pose.heading - peer.pose.heading;
      peer.pose.heading += Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)) * pullAttr;
      peer.pose.steeringAngle += (t.pose.steeringAngle - peer.pose.steeringAngle) * pullAttr;
      peer.pose.lean = (peer.pose.lean ?? 0) + ((t.pose.lean ?? 0) - (peer.pose.lean ?? 0)) * pullAttr;
      peer.pose.wheelPhase += (t.pose.speed * dt) / 0.34;
      peer.pose.braking = t.pose.braking;
    }
    // Extra coasting is visual only. Never predict damage against a stale driver.
    if (sampleAge > contactHorizon) continue;
    networkPeerBodies.push({
      number: peer.number,
      ride: peer.ride,
      status: peer.status,
      pose: peer.pose,
      vs: t.vs,
      vl: t.vl,
    });
  }
  sim.networkPeers = networkPeerBodies;
}

try {
  const savedName = localStorage.getItem('nh48_driver_name');
  if (savedName) lanName.value = savedName;
} catch {
  // ignore storage restriction
}

const career = new Career();
const courseSelect = document.querySelector<HTMLSelectElement>('#course')!;
const skySelect = document.querySelector<HTMLSelectElement>('#sky')!;
const eventSelect = document.querySelector<HTMLSelectElement>('#event-mode')!;
const ghostCheck = document.querySelector<HTMLInputElement>('#ghost')!;
const careerDialog = document.querySelector<HTMLDialogElement>('#career-dialog')!;
const careerBody = document.getElementById('career-body')!;
const summary = document.getElementById('solo-summary')!;
const savedSoloCar = savedChoices.soloCar;
let soloCar: string = savedSoloCar && (
  Object.prototype.hasOwnProperty.call(TD_PLAYER_SPECS, savedSoloCar) ||
  (Object.prototype.hasOwnProperty.call(specials, savedSoloCar) && career.data.owned.includes(savedSoloCar))
) ? savedSoloCar : selectedRide;
let rivals: Rivals | undefined;
/** A solo run against the clock. Races and laps of the circuit have no time limit. */
let timed = false;
let eventKey = '';
let tour = false;
for (const [id, route] of Object.entries(courses)) {
  const option = new Option(route.name, id);
  option.dataset.note = (route.length / 1000).toFixed(1) + ' km · ' + route.detail;
  courseSelect.add(option);
}
const weatherNotes = {clear:'Clear roads', rain:'Wet roads · Reduced grip', night:'Headlights on', storm:'Low visibility · Reduced grip'};
for (const [id, name] of Object.entries(skies)) {
  const option = new Option(name, id);
  option.dataset.note = weatherNotes[id as Sky];
  skySelect.add(option);
}
let soloEvent: 'solo' | 'race' = savedChoices.event ?? 'solo';
const DIFF_LABEL: Record<TDDifficulty, string> = { none: 'No traffic', light: 'Light', moderate: 'Moderate', heavy: 'Rush hour' };
const trafficNote = document.querySelector<HTMLParagraphElement>('#traffic-note');

if (graphicsNow !== 'webgl') {
  // Only the 3D renderer can draw a closed lap.
  const option = courseSelect.querySelector<HTMLOptionElement>('[value="circuit"]')!;
  option.disabled = true;
  option.text += ' (3D graphics only)';
  if (savedChoices.course === 'circuit') delete savedChoices.course;
}
if (savedChoices.course) sim.course = savedChoices.course;
sim.laps = soloLaps;
if (savedChoices.sky) sim.sky = savedChoices.sky;
syncEventSelect();
if (typeof savedChoices.ghost === 'boolean') ghostCheck.checked = savedChoices.ghost;

/** Rivals need traffic to race through on the roads. The circuit never has any. */
function syncEventSelect() {
  const alone = selectedDiff === 'none' && !sim.circuit;
  eventSelect.disabled = alone;
  eventSelect.value = alone ? 'solo' : soloEvent;
}
const racing = () => eventSelect.value === 'race' && (sim.circuit || selectedDiff !== 'none');
const raceText = () => `Race ${sim.circuit ? 7 : 3} rivals`;
const raceLabel = () => racing() ? raceText() : sim.circuit ? 'Start laps' : 'Start drive';
const lapsText = () => { const n = sim.sprint ? 1 : sim.laps; return n + (n === 1 ? ' lap' : ' laps'); };
function boardKey() {
  const ev = racing() ? 'race' : 'solo';
  return sim.circuit ? [sim.course, sim.sky, 'none', ev, sim.laps].join('/') : [sim.course, sim.sky, selectedDiff, ev].join('/');
}
function refreshEvent() {
  const route = courses[sim.course];
  const { circuit } = sim;
  document.body.classList.toggle('on-circuit', circuit);
  document.getElementById('laps-options')!.classList.toggle('hidden', !circuit || !!session);
  document.getElementById('traffic-options')!.classList.toggle('hidden', circuit);
  document.getElementById('sprint-label')!.textContent = circuit ? 'Sprint · 1 lap' : 'Sprint · 2 km';
  document.getElementById('race-option')!.textContent = raceText();
  if (!session) syncEventSelect();
  updateSettingsSummary();
  if (circuit) minimap.setCircuit(sim.roadLength);
  else minimap.setRoute(sim.roadLength, sim.course === 'hills' ? s => route.x(s)+mapOffset(s) : route.x);
  courseSelect.value = sim.course;
  skySelect.value = sim.sky;
  attract?.retarget(sim.course, sim.sky, demoRide());
  document.querySelectorAll('.route-shield').forEach(el => el.textContent = route.code);
  document.querySelector('.board-origin')!.textContent = circuit ? route.name : 'River Bridge → ' + route.name;
  document.querySelector('.board-distance')!.textContent = route.detail;
  document.querySelector('.board-km strong')!.textContent = (sim.roadLength / 1000).toFixed(1);
  const stops = circuit ? [...route.detail.split(' · '), lapsText()] : ['River Bridge', ...route.detail.split(' · ').filter(stop => !/^river bridge$/i.test(stop)), route.name];
  document.querySelector('.route-strip')!.replaceChildren(...stops.map((stop, i) => {
    const li = document.createElement('li');
    li.textContent = stop;
    if (i === stops.length - 1) {
      const km = document.createElement('small');
      km.textContent = (sim.roadLength / 1000).toFixed(1) + ' km';
      li.append(km);
    }
    return li;
  }));
  document.querySelector('.navigation-strip')!.setAttribute('aria-label', circuit ? 'Race progress' : 'Route to ' + route.name);
  document.querySelector('.nav-dest')!.textContent = route.name;
  markers.forEach((m,i) => {
    if (circuit) {
      // The bar shows one lap, with a mark at the end of each sector.
      m.el.classList.toggle('hidden', i > 1);
      m.el.style.setProperty('--marker-position', (100 * (i + 1) / 3) + '%');
      return;
    }
    if (i === 1) m.name = route.work;
    if (i === 2) m.name = route.landmark;
    if (i === markers.length - 1) { m.s = sim.roadLength; m.name = route.name; }
    m.el.classList.toggle('hidden',i<markers.length-1 && m.s>=sim.roadLength);
    m.el.style.setProperty('--marker-position', (100 * m.s / sim.roadLength) + '%');
  });
  const best = career.data.boards[boardKey()]?.rows[0];
  ghostCheck.disabled = !best;
  document.getElementById('ghost-hint')!.textContent = best ? 'Race your best time' : 'Finish to unlock';
  const bestLabel = document.getElementById('menu-best')!;
  bestLabel.classList.toggle('hidden', !best || activeTab === 'lan');
  bestLabel.textContent = best ? 'Best ' + formatTime(best.time) + ' · ' + best.car : '';
  document.getElementById('wallet')!.textContent = career.data.credits + ' CR';
  startBtn.firstChild!.textContent = raceLabel() + ' ';
}

function chooseEvent() {
  sim.course = courseSelect.value as Course;
  sim.sky = skySelect.value as Sky;
  if (!eventSelect.disabled) {
    soloEvent = eventSelect.value === 'race' ? 'race' : 'solo';
  }
  saveChoices({
    course: sim.course,
    sky: sim.sky,
    event: soloEvent,
  });
  if (session?.room.host) configureLan({ course: sim.course, sky: sim.sky });
  refreshEvent();
}
for (const el of [courseSelect, skySelect, eventSelect]) el.addEventListener('change', chooseEvent);
const lapBtns = document.querySelectorAll<HTMLButtonElement>('#laps-buttons .seg-btn');
function syncLaps() {
  lapBtns.forEach(btn => {
    const on = Number(btn.dataset.laps) === soloLaps;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}
syncLaps();
lapBtns.forEach(btn => btn.addEventListener('click', () => {
  if (session) return;
  sim.laps = soloLaps = Number(btn.dataset.laps);
  saveChoices({ laps: soloLaps });
  syncLaps();
  refreshEvent();
}));
ghostCheck.addEventListener('change', () => saveChoices({ ghost: ghostCheck.checked }));

function detail(tag: string, text: string, parent = careerBody) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
const panelActions = document.getElementById('panel-actions')!;
function panelButton(label: string, click: () => void, primary = false) {
  const button = detail('button', label, panelActions);
  if (primary) button.className = 'panel-primary';
  button.onclick = click;
  return button;
}
function emptyPanel(title: string, message: string) {
  const state = detail('div', '');
  state.className = 'panel-empty';
  state.setAttribute('role', 'status');
  detail('h3', title, state);
  detail('p', message, state);
}
function openPanel(title: string, online = false) {
  document.getElementById('career-title')!.textContent = title;
  careerBody.replaceChildren();
  if (!careerDialog.open) careerDialog.showModal();
  panelActions.replaceChildren();
  careerBody.scrollTop = 0;
  if (online) careerDialog.querySelector('button')!.focus();
  if (!online && !career.persistent) detail('p', 'Storage unavailable. This session’s progress may be lost on reload.');
}
function showGarage() {
  openPanel('Garage');
  detail('h3', career.data.credits + ' CR available');
  const earnings = detail('details', '');
  detail('summary', 'How to earn credits', earnings);
  detail('p', 'Earn 4 CR per 100 m, 180 for finishing and 100 for winning. Finish with at least 90% body for 60 more. Traffic and weather add up to 125 CR. Multiplayer uses stock cars.', earnings);
  function action(label: string, caption: string, enabled: boolean, click: () => void) {
    const row = detail('div', '', careerBody);
    row.className = 'career-row';
    detail('span', label, row);
    const button = detail('button', caption, row) as HTMLButtonElement;
    button.className = 'panel-primary';
    button.disabled = !enabled;
    button.onclick = () => {
      const offset = careerBody.scrollTop;
      const index = Array.from(careerBody.querySelectorAll('button')).indexOf(button);
      click();
      updateRideCard(selectedRide);
      refreshEvent();
      showGarage();
      careerBody.scrollTop = offset;
      const next = careerBody.querySelectorAll('button')[index];
      (next.disabled ? careerDialog.querySelector('button')! : next).focus({ preventScroll: true });
    };
  }
  detail('h3', career.build(soloCar).name + ' · Upgrades');
  for (const part of Object.keys(upgrades) as Upgrade[]) {
    const level = career.level(soloCar, part), cost = career.price(soloCar, part);
    action(upgrades[part] + ' · ' + level + '/3', level === 3 ? 'Max' : '+' + (part === 'tyres' ? '4.5' : '6') + '% · ' + cost + ' CR',
      level < 3 && career.data.credits >= cost, () => career.buy(soloCar, part));
  }
  detail('h3', 'Special editions');
  for (const [id, car] of Object.entries(specials)) {
    const owned = career.data.owned.includes(id), price = prices[id];
    action(car.name + ' · ' + car.maxSpeedKmh + ' km/h', soloCar === id ? 'Selected' : owned ? 'Drive' : price + ' CR',
      soloCar !== id && (owned || career.data.credits >= price), () => {
        if (owned || career.buy(id)) {
          soloCar = id;
          saveChoices({ soloCar });
        }
      });
  }
  detail('p', 'Choose a standard vehicle on the route board to switch back. Upgrades apply to the selected car.');
}
function startLeg() {
  if (touchUI && tiltEnabled) void enableTiltSteering();
  const { cup, leg } = career.data.progress;
  const [course, sky, traffic] = cups[cup].legs[leg];
  sim.course = course;
  sim.sky = sky;
  syncDiffUI(traffic, false);
  soloEvent = 'race';
  eventSelect.value = 'race';
  refreshEvent();
  tour = true;
  careerDialog.close();
  startRun();
}
document.getElementById('tour')!.onclick = () => {
  openPanel('Career');
  const progress = career.data.progress, cup = cups[progress.cup];
  detail('h3', 'Level ' + (1 + Math.floor(progress.xp / 500)) + ' · ' + progress.xp + ' XP · ' + progress.finishes + (progress.finishes === 1 ? ' finish' : ' finishes'));
  const meter = document.createElement('progress');
  meter.max = 500;
  meter.value = progress.xp % 500;
  meter.setAttribute('aria-label', 'Progress to next level');
  careerBody.append(meter);
  detail('h3', cup.name + ' · Round ' + (progress.leg+1) + '/3');
  detail('p', standings(progress));
  cup.legs.forEach(([course,sky,diff],i)=>{
    const row = detail('div','');
    row.className = 'career-row';
    if (progress.leg === i) row.setAttribute('aria-current', 'step');
    detail('span', (progress.leg > i ? '✓ ' : '') + courses[course].name, row);
    detail('strong', skies[sky] + ' · ' + diff, row);
  });
  detail('p','Earn 10, 7, 5 or 3 points by position. Finish each round to advance. Top the standings to win 400 CR and enter the next cup. Ties share the title.');
  panelButton('Race round ' + (progress.leg+1), startLeg, true).id = 'start-leg';
  detail('h3','Missions · 75 CR each');
  awards.forEach(([title,goal],i)=>{
    const done = progress.earned.includes(i);
    detail('p',(done ? '✓ ' : '○ ') + title + ' — ' + goal);
  });
  detail('h3','Trophy cabinet');
  cups.forEach((c,i)=>detail('p', c.name + (progress.titles.includes(i) ? ' · Champion' : (i === progress.cup ? ' · In progress' : ' · Locked'))));
};
document.getElementById('garage')!.onclick = showGarage;
document.getElementById('records')!.onclick = () => {
  openPanel('Leaderboard');
  detail('h3', courses[sim.course].name + ' · ' + skies[sim.sky]);
  detail('p', (sim.circuit ? lapsText() : selectedDiff === 'none' ? 'No traffic' : DIFF_LABEL[selectedDiff] + ' traffic') + ' · ' + eventSelect.selectedOptions[0].text + ' · Fastest five on this device');
  const rows = career.data.boards[boardKey()]?.rows ?? [];
  if (!rows.length) {
    emptyPanel('No times yet', 'Finish this event to set your best time and unlock a replay ghost.');
    panelButton(raceLabel(), () => {
      careerDialog.close();
      startBtn.click();
    }, true);
  }
  rows.forEach((entry,i) => {
    const row = detail('div','');
    row.className = 'career-row';
    detail('span', (i+1) + '. ' + entry.car + (sim.circuit ? '' : ' · ' + entry.score + ' pts'), row);
    detail('strong', formatTime(entry.time), row);
  });
};

function setModeTab(tab: 'solo' | 'lan'): void {
  if (session && tab === 'solo') return;
  activeTab = tab;
  syncHandlingUI(session?.room.handling ?? soloHandling);
  refreshEvent();
  updateRideCard(selectedRide);
  const isLan = tab === 'lan';
  document.querySelectorAll('[data-solo-only]').forEach(el => el.classList.toggle('hidden', isLan));
  tabSolo.classList.toggle('active', !isLan);
  tabSolo.setAttribute('aria-selected', String(!isLan));
  tabLan.classList.toggle('active', isLan);
  tabLan.setAttribute('aria-selected', String(isLan));
  lanPanel.classList.toggle('hidden', !isLan);
  soloActions.classList.toggle('hidden', isLan);
}

for (const tab of [tabSolo,tabLan]) {
  tab.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const target = e.key === 'Home' ? tabSolo : e.key === 'End' ? tabLan : tab === tabLan ? tabSolo : tabLan;
    if (!target.disabled) { target.click(); target.focus(); }
  });
}

tabSolo.addEventListener('click', () => setModeTab('solo'));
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

const credits = document.getElementById('credits')!;
credits.addEventListener('toggle', async () => {
  const list = document.getElementById('credit-list')!;
  if (list.childElementCount) return;
  const { default: models } = await import('../../art/sources.json');
  list.replaceChildren(...models.map(m => {
    const li = document.createElement('li'), link = document.createElement('a');
    link.href = m.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = m.title;
    li.append(link, ` by ${m.author} (${m.licence}), adapted for the game`);
    return li;
  }));
});

function updateSettingsSummary() {
  const handling = activeTab === 'lan' && !session ? '' : TD_HANDLING[sim.handling].label + ' · ';
  document.querySelector('#open-settings small')!.textContent = session?.room.host ? 'Race settings' : 'Settings';
  document.getElementById('view-choice')!.textContent = handling + (sim.circuit ? lapsText() : DIFF_LABEL[selectedDiff]) +
    (overhead.cameraMode === 'fpv' ? ' · FPV' : '');
}

function syncDiffUI(diff: TDDifficulty, disabled: boolean): void {
  showRoomSetting('difficulty', DIFF_LABEL[diff], session?.room);
  selectedDiff = diff;
  updateSettingsSummary();
  const noTraffic = diff === 'none';
  if (trafficNote) {
    trafficNote.textContent = noTraffic ? 'Empty highway · Service roads closed · Solo vehicle or multiplayer only' : '';
    trafficNote.hidden = !noTraffic;
  }
  if (!session) {
    syncEventSelect();
  }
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
  for (const racer of room.racers) {
    const li = document.createElement('li');
    li.dataset.p = String(racer.number);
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
  const participants = room.racers.filter(r => r.status !== 'finished' || r.place !== undefined);
  return [...participants, ...(room.departedFinishers ?? [])].sort((a, b) =>
    rank(a) - rank(b) || (a.place ?? 0) - (b.place ?? 0) || (b.pose?.s ?? 0) - (a.pose?.s ?? 0));
}

/** End screen: own place/time, live standings while others race, final table with the winner once over. */
function renderLanResults(room: RoomView): void {
  const over = raceOver(room);
  const order = resultOrder(room);
  const me = room.racers.find(r => r.number === room.number);
  const winner = order.find(r => r.place === 1);
  const stillRacing = room.racers.filter(r => r.status === 'racing').length;
  const key = JSON.stringify([over, raceStatus, room.series, order.map(r => [r.number, r.name, r.status, r.place, r.timeMs,
    r.status === 'racing' ? Math.round((r.pose?.s ?? 0) / 100) : 0])]);
  if (key === lastResultsKey) return;
  lastResultsKey = key;

  // Own result
  if (me?.status === 'finished' && me.place && me.timeMs !== undefined) {
    endBadge.textContent = me.place === 1 ? 'Winner' : 'Finished';
    endBadge.classList.remove('crash');
    endTitle.textContent = `${ordinal(me.place)} · ${preciseTime(me.timeMs)}`;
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
    ? (room.series ? 'Championship · Race ' + room.series.heat + ' of 3' : 'Final results')
    : raceStatus === 'finished' && !me?.place
      ? 'Confirming your place with the host…'
      : `${stillRacing} still racing. Pick a driver in the bar below to watch.`;

  if (winner && winner.timeMs !== undefined) {
    const you = winner.number === room.number ? ' (you)' : '';
    lanWinner.textContent = over
      ? `Winner: ${winner.name}${you} · ${preciseTime(winner.timeMs)}`
      : `${winner.name}${you} won in ${preciseTime(winner.timeMs)}. Waiting for the others…`;
  } else {
    lanWinner.textContent = over ? 'Nobody finished this race.' : 'No finisher yet.';
  }
  lanWinner.textContent += finishMargin(order);
  setPhoto(photoFinish(order));
  lanWinner.classList.remove('hidden');
  const series = room.series;
  cupResults.replaceChildren();
  if (series && over) {
    cupResults.append(seriesTable(room, series.completed ? 'Championship · Final standings' : 'Championship · Race ' + series.heat + '/3'));
  }
  if (over) {
    const sectors = [0, 1, 2].map(i => order.filter(r => r.sectors?.[i]).sort((a,b) => a.sectors![i] - b.sectors![i])[0]);
    if (sectors.every(Boolean)) {
      const details = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = 'Fastest sectors';
      details.append(title);
      sectors.forEach((r, i) => {
        const row = document.createElement('div');
        row.textContent = 'S' + (i+1) + ' · ' + r.name + ' · ' + (r.sectors![i]/1000).toFixed(2) + 's';
        details.append(row);
      });
      cupResults.append(details);
    }
  }
  cupResults.classList.toggle('hidden', !cupResults.childElementCount);

  lanResults.replaceChildren();
  lanResults.classList.toggle('final', over);
  for (const r of order) {
    const row = document.createElement('div');
    row.className = 'lan-result-row st-' + r.status;
    row.dataset.p = String(r.number);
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
      ? preciseTime(r.timeMs)
      : r.status === 'racing'
        ? `${(Math.max(0, sim.roadLength - (r.pose?.s ?? 0)) / 1000).toFixed(1)} km to go`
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
  spectateManual = manual;
  if (target === spectateTarget) return;
  spectateTarget = target;
  overhead.setSpectateTarget(target);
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
  spectateStats.classList.add('hidden');
  endCollapse.classList.add('hidden');
  spectateList.replaceChildren();
  lanWinner.classList.add('hidden');
  lastResultsKey = '';
}

/** Racers the camera can follow: remote peers with a known pose. */
function spectateCandidates(): Racer[] {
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

function updateSpectateStats(driver?: Racer): void {
  spectateStats.classList.toggle('hidden', !driver?.pose);
  if (!driver?.pose) return;
  const { stats, speed, s } = driver.pose;
  const health = driver.status === 'crashed' ? 0 : stats?.[0];
  watchName.textContent = driver.name;
  watchStatus.textContent = driver.status === 'racing'
    ? `${(Math.max(0, sim.roadLength - s) / 1000).toFixed(2)} km left`
    : racerOutcome(driver);
  watchHealth.textContent = health === undefined ? '—' : `${health}%`;
  watchHealth.classList.toggle('critical', health !== undefined && health <= 30);
  watchSpeed.textContent = driver.status === 'racing' ? String(Math.round(speed * 3.6)) : '—';
  watchPoints.textContent = stats ? stats[1].toLocaleString() : '—';
  watchMisses.textContent = stats ? String(stats[2]) : '—';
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
  const manualTargetAvailable = spectateManual && (spectateTarget === null || current);
  if (!manualTargetAvailable && current?.status !== 'racing') {
    const leader = candidates
      .filter(p => p.status === 'racing')
      .sort((a, b) => (b.pose?.s ?? 0) - (a.pose?.s ?? 0))[0];
    setSpectateTarget(leader?.number ?? current?.number ?? candidates[0]?.number ?? null, false);
  }

  updateSpectateStats(room.racers.find(r => r.number === spectateTarget));

  // Update chips in place so a click is never lost to a rebuild
  const seen = new Set<number>();
  for (const r of resultOrder(room)) {
    if (room.departedFinishers?.includes(r)) continue;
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
      ? `Racing · ${(Math.max(0, sim.roadLength - (r.pose?.s ?? 0)) / 1000).toFixed(1)} km`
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
  sim.sprint = !!room.sprint;
  sim.laps = LAPS;
  sim.course = room.course ?? 'city';
  sim.sky = room.sky ?? 'clear';
  // Everyone in the room races on the host's driving difficulty.
  sim.handling = room.handling ?? 'easy';
  courseSelect.disabled = skySelect.disabled = !!room.publicRace || !room.host || room.startsIn !== null || room.playerContact === undefined;
  refreshEvent();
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
  const waitingHint = notReady.length === 1 ? `Waiting for ${notReady[0].name} to ready up…`
    : `Waiting for ${notReady.length} drivers to ready up…`;

  // Server dropped us from the race (post-finish time limit or stale connection)
  if (state === 'playing' && room.round === raceRound && raceStatus === 'racing' &&
      me && me.status !== 'racing' && performance.now() >= countdownAt) {
    endRun('timeout');
    updateStandingsDisplay(room, true);
  }

  // Only touch lobby DOM when in the lobby (zero mid-race DOM churn!)
  if (state === 'menu') {
    playerContact.parentElement!.classList.toggle('hidden', room.playerContact === undefined);
    playerContact.disabled = !!room.publicRace || !room.host || running;
    playerContact.checked = !!room.playerContact;
    contactState.textContent = room.playerContact ? 'On' : 'Ghosts';
    lanRoomCode.textContent = room.code;
    renderRoster(room);
    syncRules(room);
    syncDiffUI(room.difficulty, !canEditRoom(room));
    syncHandlingUI(room.handling ?? 'easy');
    chooseVehicle.disabled = running;
    for (const button of vehicleBtns) button.disabled = running;

    lanStart.classList.toggle('hidden', !room.host);
    lanStart.disabled = !canStart;
    lanStart.textContent = room.round ? 'Start next race' : 'Start race';

    lanReady.classList.toggle('hidden', room.host);
    lanReady.disabled = running && me?.status === 'racing';
    lanReady.textContent = me?.ready ? 'Ready ✓' : 'Ready up';
    lanReady.setAttribute('aria-pressed', String(!!me?.ready));

    if (running) {
      lanStatus.textContent = 'Race in progress…';
    } else if (room.host) {
      lanStatus.textContent = room.racers.length < 2
        ? 'Invite at least one more driver to start.'
        : notReady.length
          ? waitingHint
          : `${room.racers.length} drivers on the grid — ready to launch!`;
    } else {
      lanStatus.textContent = me?.ready
        ? 'You are ready. Waiting for host to start the race…'
        : 'Choose a vehicle below, then ready up.';
    }
    if (room.publicRace) lanStatus.textContent = room.racers.length === 1
      ? 'Public room · Waiting for a match. Start when everyone is ready.'
      : 'Public room · ' + lanStatus.textContent;
  }

  if (state === 'finished' || state === 'crashed') {
    restartBtn.classList.remove('hidden');
    const next = !room.series ? 'Race again' : room.series.completed ? 'New championship' : 'Next race';
    if (!room.host) {
      // Non-host: "Race again" just marks ready for the next round
      restartBtn.disabled = !!me?.ready;
      if (me?.ready) restartBtn.textContent = 'Ready ✓ Waiting for host…';
      else restartBtn.textContent = 'Ready for next race';
    } else {
      restartBtn.disabled = !canStart;
      if (!running && room.racers.length >= 2 && notReady.length) {
        restartBtn.textContent = `Waiting for ${notReady.length} ${notReady.length === 1 ? 'driver' : 'drivers'}…`;
      } else {
        restartBtn.textContent = next;
      }
    }
    lobbyBtn.classList.toggle('hidden', false);
    menuBtn.textContent = 'Leave room';
  }
}

const pingLabel = document.getElementById('race-ping')!;
let pingId = 0;
let pingSentAt: number | undefined;
let nextPingAt = 0;

function showPing(ms?: number) {
  pingLabel.textContent = ms === undefined ? '— ms' : ms + ' ms';
  pingLabel.dataset.quality = ms === undefined ? 'unknown' : ms < 100 ? 'good' : ms < 200 ? 'fair' : 'slow';
}

function resetPing() {
  pingSentAt = undefined;
  nextPingAt = 0;
  deliverySec = 0;
  tickClock = new ArrivalClock();
  showPing();
}

function probePing(now: number) {
  if (now < nextPingAt) return;
  nextPingAt = now + 2000;
  if (pingSentAt !== undefined) showPing();
  const sentAt = performance.now();
  pingSentAt = lanSocket?.send({ t: 'ping', id: ++pingId }) ? sentAt : undefined;
}

function handleLanMessage(msg: LanServerMsg): void {
  if (!session) return;
  switch (msg.t) {
    case 'pong':
      if (msg.id === pingId && pingSentAt !== undefined) {
        const rtt = performance.now() - pingSentAt;
        // Approximate the inbound half of the trip. Bound and smooth it so a
        // slow frame or a ping spike cannot fling a car forward.
        const halfTrip = Math.min(.06, rtt / 2000);
        deliverySec = deliverySec ? deliverySec * .8 + halfTrip * .2 : halfTrip;
        showPing(Math.round(rtt));
        pingSentAt = undefined;
      }
      break;
    case 'room':
      acceptRoom(msg.room);
      break;
    case 'contact':
      if (state === 'playing' && msg.r === raceRound && msg.id > lastContact) {
        lastContact = msg.id;
        if (msg.rival !== undefined) shoves.delete('r'+msg.rival);
        if (msg.agent !== undefined) shoves.delete('a'+msg.agent);
        sim.queueContact(msg.kick, msg.rival, msg.agent);
        pendingAckFlush = true;
      }
      break;
    case 'tick':
      applyLanTick(msg.r, msg.p, msg.m, msg.a, msg.ts);
      break;
    case 'err':
      lanStatus.textContent = msg.error;
      break;
    case 'left':
      leaveLan(msg.reason ?? 'Disconnected from room.');
      break;
  }
}

function configureLan(patch: RaceOptions & { course?: Course; sky?: Sky; playerContact?: boolean; ride?: TDPlayerRideId; difficulty?: TDDifficulty; handling?: TDHandling; ready?: boolean }): void {
  if (!session || !lanSocket) return;
  lanSocket.send({ t: 'cfg', ...patch });
}

const quickMatch = document.querySelector<HTMLButtonElement>('#quick-match')!;
quickMatch.onclick = () => void connectLan('match');
async function browsePublic(times: boolean) {
  const event = { course: sim.course, sky: sim.sky, difficulty: selectedDiff };
  openPanel(times ? 'Global times' : 'Open rooms', true);
  const loading = detail('p', 'Loading…');
  loading.setAttribute('role', 'status');
  const refresh = () => void browsePublic(times);
  try {
    if (times) {
      const result = await lanRequest<{ rows: RankedTime[]; persistent: boolean }>({action:'rankings', ...event});
      if (!loading.isConnected || !careerDialog.open) return;
      loading.remove();
      detail('h3', [courses[event.course].name, skies[event.sky], DIFF_LABEL[event.difficulty]].join(' · '));
      if (!result.rows.length) emptyPanel('No qualifying finishes yet', 'Finish a public race on these settings to set the first time.');
      else detail('p','Fastest 20 public finishes on this server.');
      if (!result.persistent) detail('p','Times are only available for this server session.');
      result.rows.forEach((entry,i)=>{
        const row = detail('div','');
        row.className = 'career-row';
        detail('span', (i+1) + '. ' + entry.name + ' · ' + TD_PLAYER_SPECS[entry.ride].name,row);
        detail('strong', (entry.timeMs / 1000).toFixed(3) + ' s',row);
      });
    } else {
      const { rooms } = await lanRequest<{rooms: PublicRoom[]}>({action:'rooms'});
      if (!loading.isConnected || !careerDialog.open) return;
      loading.remove();
      if (!rooms.length) emptyPanel('No open rooms', 'Quick match joins an available race or opens a room for you.');
      for (const room of rooms) {
        const row = detail('div','');
        row.className = 'career-row';
        const info = detail('div', courses[room.course].name, row);
        detail('small', [skies[room.sky], DIFF_LABEL[room.difficulty], room.drivers + '/' + ROOM_CAPACITY + ' drivers'].join(' · '), info);
        const join = detail('button','Join',row);
        join.className = 'panel-primary';
        join.onclick = () => { careerDialog.close(); void connectLan('join',room.code); };
      }
      detail('p','Public races share driver names, vehicles and times.').className = 'panel-note';
    }
    panelButton('Refresh', refresh);
    if (!times) panelButton('Quick match', () => {
      careerDialog.close();
      quickMatch.click();
    }, true);
  } catch (e) {
    if (!loading.isConnected || !careerDialog.open) return;
    loading.remove();
    emptyPanel(times ? 'Times unavailable' : 'Rooms unavailable', e instanceof Error ? e.message : 'Race server unavailable.');
    panelButton('Try again', refresh, true);
  }
}
document.getElementById('global-times')!.onclick = () => void browsePublic(true);
document.getElementById('browse-rooms')!.onclick = () => void browsePublic(false);

async function connectLan(action: 'create' | 'join' | 'match', publicCode?: string): Promise<void> {
  if (lanConnecting || session) return;
  sound.init();
  setLanError(null);
  const nameVal = lanName.value.trim();
  try {
    if (nameVal) localStorage.setItem('nh48_driver_name', nameVal);
  } catch {
    // ignore
  }
  lanConnecting = true;
  quickMatch.disabled = lanHost.disabled = true;
  lanCode.disabled = true;
  lanJoin.querySelector('button')!.disabled = true;
  try {
    session = await lanRequest<Session>({
      action,
      overhead: true,
      course: sim.course, sky: sim.sky,
      code: publicCode ?? lanCode.value.trim().toUpperCase(),
      publicRace: !!publicCode,
      ride: selectedRide,
      ...(action !== 'join' && { difficulty: selectedDiff }),
      ...(action === 'create' && { handling: soloHandling }),
      name: nameVal,
    });
    raceRound = session.room.round;
    tabSolo.disabled = true;
    lanSetup.classList.add('hidden');
    lanRoom.classList.remove('hidden');
    document.getElementById('lan-actions')!.after(shortcuts);
    document.querySelector('.setup-scroll')!.scrollTop = 0;
    startScreen.scrollTop = 0;

    const baseUrl = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && session.urls.length
      ? session.urls[0]
      : `${location.origin}/`;
    const pagePath = '/';
    inviteUrl = `${baseUrl.replace(/\/$/, '')}${pagePath}?room=${session.room.code}${session.room.publicRace ? '&public=1' : ''}`;
    lanAddress.textContent = inviteUrl;
    lanAddress.classList.remove('hidden');

    lanSocket?.close();
    lanSocket = new LanSocket(
      session.token,
      handleLanMessage,
      wsState => {
        if (!session) return;
        resetPing();
        const reconnecting = wsState === 'reconnecting';
        lanStandings.textContent = reconnecting ? 'Reconnecting…' : '';
        if (!reconnecting) {
          if (spectateTarget !== null) lanSocket?.send({ t: 'watch', n: spectateTarget });
          lastPoseSent = 0; // resend pose / pending finish immediately
        }
      },
    );
    acceptRoom(session.room);
  } catch (error) {
    setLanError(String(error instanceof Error ? error.message : error));
    quickMatch.disabled = lanHost.disabled = false;
    lanCode.disabled = false;
    lanJoin.querySelector('button')!.disabled = false;
  } finally {
    lanConnecting = false;
  }
}

function backToMenu(): void {
  closeSetupDialogs();
  updateSettingsSummary();
  resetReplay();
  shot.className = '';
  overhead.finishAt = -Infinity;
  tour = false;
  resetSpectate();
  sound.setHorn(false);
  sound.stopEngine();
  resetTouchControls();
  countdownBanner.classList.add('hidden');
  startLights.stop();
  lapPanel.end();
  endScreen.classList.add('hidden');
  hud.classList.add('hidden');
  startScreen.classList.remove('hidden');
  startScreen.scrollTop = 0;
  document.querySelector('.setup-scroll')!.scrollTop = 0;
  sim.reset(selectedDiff, false);
  state = 'menu';
  rivals = undefined;
  refreshEvent();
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
  tabSolo.disabled = false;
  courseSelect.disabled = skySelect.disabled = false;
  sim.sprint = false;
  sim.laps = soloLaps;
  syncHandlingUI(soloHandling);
  lanRoom.classList.add('hidden');
  playerContact.parentElement!.classList.add('hidden');
  rules.classList.add('hidden');
  eventGrid.after(shortcuts);
  lanSetup.classList.remove('hidden');
  lanAddress.classList.add('hidden');
  lanRaceHud.classList.add('hidden');
  lanResults.classList.add('hidden');
  quickMatch.disabled = lanHost.disabled = false;
  lanCode.disabled = false;
  lanJoin.querySelector('button')!.disabled = false;
  syncDiffUI(loadChoices().difficulty ?? 'moderate', false);
  chooseVehicle.disabled = false;
  for (const button of vehicleBtns) button.disabled = false;
  restartBtn.classList.remove('hidden');
  restartBtn.disabled = false;
  restartBtn.textContent = 'Drive again';
  lobbyBtn.classList.add('hidden');
  menuBtn.textContent = 'Back to menu';
  setLanError(message ?? null);
  backToMenu();
}

function startLan(): void {
  if (!session || !lanSocket) return;
  sound.init();
  lanSocket.send({ t: 'start' });
}

lanHost.addEventListener('click', () => void connectLan('create'));
lanJoin.addEventListener('submit', event => {
  event.preventDefault();
  void connectLan('join', publicInvite && lanCode.value === publicInvite ? publicInvite : undefined);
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
const inviteRoomParam = new URLSearchParams(location.search).get('room')?.trim().toUpperCase().slice(0, 5);
const publicInvite = new URLSearchParams(location.search).get('public') === '1' ? inviteRoomParam : undefined;
if (inviteRoomParam) {
  lanCode.value = inviteRoomParam;
  setModeTab('lan');
}
setupJoinForm(lanCode.value || null, !!publicInvite);
window.addEventListener('pagehide', () => {
  if (session) navigator.sendBeacon(raceEndpoint, JSON.stringify({ action: 'leave', token: session.token }));
});

function formatTime(sec: number): string {
  const tenths = Math.round(sec * 10);
  const m = Math.floor(tenths / 600);
  const r = (tenths % 600) / 10;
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

function updateIntegrity(value = integrity): void {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const activeCount = pct <= 0 ? 0 : pct <= 34 ? 1 : pct <= 67 ? 2 : 3;
  integrityPips.forEach((pip, idx) => {
    const active = idx < activeCount;
    pip.classList.toggle('active', active);
    pip.classList.toggle('warn', active && pct <= 60 && pct > 30);
    pip.classList.toggle('crit', active && pct <= 30);
  });
  if (hudBodyPct) {
    setText(hudBodyPct, `${pct}%`);
    hudBodyPct.classList.toggle('warn', pct <= 60 && pct > 30);
    hudBodyPct.classList.toggle('crit', pct <= 30);
  }
}

const pauseDialog = document.querySelector<HTMLDialogElement>('#race-pause')!;
const pauseRace = document.getElementById('pause-race')!;
const display = setupRaceDisplay(hud, overhead);
function closeDisplay() {
  if (!display.dialog.open) return;
  display.close();
  if (state === 'menu') {
    hud.classList.add('hidden');
    document.querySelector('.nav-dest')!.textContent = courses[sim.course].name;
    toastBanner.classList.add('hidden');
    minimap.update([]);
  }
  if (!session) lastTime = performance.now();
}
display.dialog.querySelector('form')!.onsubmit = e => { e.preventDefault(); closeDisplay(); };
display.dialog.oncancel = e => { e.preventDefault(); closeDisplay(); };

document.getElementById('open-display')!.onclick = () => {
  const sample = new Drive2DSim(selectedRide);
  sample.course = sim.circuit ? 'city' : sim.course;
  sample.sky = sim.sky;
  sample.loadout = activeTab === 'solo' ? career.build(soloCar) : undefined;
  sample.setPlayerRide(sample.loadout?.id ?? selectedRide);
  sample.reset(selectedDiff, true);
  const pack = new Rivals().cars.map(({racer}, i) => {
    racer.pose!.s = sample.player.s + [19, 8, -7][i];
    return racer;
  });
  minimap.update([
    {id:'self', label:'YOU', s:sample.player.s, isSelf:true, color:'#ffdb16'},
    ...pack.map((r,i) => ({id:'demo'+i, label:r.name.slice(0,3).toUpperCase(), name:r.name,
      s:r.pose!.s, color:DRIVER_COLORS[i]})),
  ]);
  // The lobby can be reopened after a race. Clear the previous finish telemetry.
  document.querySelector('.nav-dest')!.textContent = '3RD / 4';
  document.querySelector('#clock-chip .metric-label')!.textContent = 'RACE TIME';
  clockChip.classList.remove('clock-warn', 'clock-crit');
  pingLabel.hidden = false;
  showPing(42);
  hudClock.textContent = formatTime(2.5);
  hudDist.textContent = (sample.roadLength / 1000).toFixed(2);
  routeFill.style.width = '0%';
  markers.forEach(m => m.el.classList.remove('passed'));
  hudSpeed.textContent = '86';
  hudGear.textContent = '3';
  hudScore.textContent = '12';
  updateIntegrity(100);
  pauseRace.hidden = false;
  for (const el of [hudCombo, hudDraftTag, landmarkNotice, lanRaceHud]) el.classList.add('hidden');
  toastBanner.textContent = 'Near miss +10';
  toastBanner.classList.remove('hidden');
  display.open({sim:sample, peers:pack}, 'Sample race · Changes save automatically');
};
document.getElementById('display-gear')!.onclick = () => {
  if (state !== 'playing') return;
  clearControls();
  if (!session) sound.stopEngine();
  display.open(session ? {live:canvas} : {sim, peers:rivals?.cars.map(c => c.racer) ?? []},
    session ? 'Online race continues while settings are open' : 'Race paused · Done to resume');
};
function pauseSolo(): void {
  if (session || state !== 'playing' || pauseDialog.open || display.dialog.open) return;
  clearControls();
  sound.stopEngine();
  sound.setHorn(false);
  document.getElementById('pause-stats')!.textContent =
    `${sim.circuit ? lapLabel() : ((sim.roadLength - sim.player.s) / 1000).toFixed(2) + ' km left'} · ${timed ? formatTime(timeLeft) + ' remaining' : formatTime(elapsed) + ' elapsed'}`;
  pauseDialog.showModal();
}
function resumeSolo(): void {
  lastTime = performance.now();
  pauseDialog.close();
}
pauseRace.addEventListener('click', pauseSolo);
pauseDialog.addEventListener('cancel', e => { e.preventDefault(); resumeSolo(); });
document.getElementById('race-resume')!.addEventListener('click', resumeSolo);
document.getElementById('race-retry')!.addEventListener('click', () => { resumeSolo(); startRun(); });
document.getElementById('race-menu')!.addEventListener('click', () => { resumeSolo(); backToMenu(); });

const lapLabel = () => `Lap ${Math.min(lapAt(sim.player.s) + 1, sim.sprint ? 1 : sim.laps)} of ${sim.sprint ? 1 : sim.laps}`;
/** Solo circuit starts wait on the grid for the lights. */
function lineUp() {
  Object.assign(sim.player, gridPosition(racing() ? PLAYER_SLOT : 0));
  startLights.begin();
}

function startRun(): void {
  // Leave the poster before the start screen hides, so the canvas never measures 0×0.
  placeCanvas(false);
  closeSetupDialogs();
  resetReplay();
  overhead.finishAt = -Infinity;
  shot.textContent = courses[sim.course].name + ' · ' + skies[sim.sky];
  shot.className = 'grid-shot';
  pauseRace.hidden = !!session;
  pingLabel.hidden = !session;
  resetPing();
  resetSpectate();
  resetTouchControls();
  sound.init();
  director = new RaceDirector(!sim.circuit);
  startLights.stop();
  cupResults.classList.add('hidden');
  const localRacer = session?.room.racers.find(racer => racer.number === session?.room.number);
  sim.loadout = session ? undefined : career.build(soloCar);
  const activeRide = localRacer?.ride ?? sim.loadout?.id ?? selectedRide;
  sim.setPlayerRide(activeRide);
  sound.setRide(activeRide);
  sound.setVehicleProfile(TD_PLAYER_SPECS[activeRide].soundProfile);
  sim.reset(session?.room.difficulty ?? selectedDiff, !session && !sim.circuit);
  if (sim.circuit && !session) lineUp();
  shoves.clear();
  lastContact = 0;
  pendingAckFlush = false;
  sim.serverContacts = !!session?.room.serverContacts;
  sim.networkPeers = [];
  sim.onPreContact = session ? () => {
    if (!lanSocket || raceRound <= 0 || state !== 'playing') return;
    const nowMs = performance.now();
    // Hold the next regular pose briefly so the server's 50Hz tick resolves this exact overlap first.
    lastPoseSent = nowMs + 22;
    const { vs, vl } = sim.roadBody();
    lanSocket.send({
      t: 'pose',
      r: raceRound,
      p: makePoseTuple(),
      st: raceStatus,
      motion: [vs, vl],
      signals: Number(currentFrameInput.horn) | (Number(currentFrameInput.dipper) << 1),
      ack: lastContact,
    });
  } : undefined;
  rivals = session || !racing() ? undefined : sim.circuit ? new CircuitRivals(sim) : new Rivals();
  timed = !session && !rivals && !sim.circuit;
  eventKey = boardKey();
  if (sim.circuit) lapPanel.begin([sim.sky, sim.spec.name].join('/'), sim.sprint ? 1 : sim.laps);
  else lapPanel.end();
  setText(distUnit, sim.circuit ? 'lap' : 'km');
  if (sim.circuit) {
    setText(hudDist, '1/' + lapPanel.timer!.total);
    routeFill.style.width = '0%';
    if (!session) setText(navDestEl, rivals ? ordinal(PLAYER_SLOT + 1) + ' / ' + rivals.size : 'Time trial');
  }
  dialMid.textContent = String(Math.round(sim.spec.maxSpeedKmh / 2));
  dialMaxEl.textContent = String(Math.round(sim.spec.maxSpeedKmh));
  if (!session) career.start(sim.player);
  sim.solidRivals = !!rivals || !!session?.room.playerContact;
  summary.classList.add('hidden');
  if (session) {
    sim.agents = [];
    sound.updateEngine(0, 0, 1, false, false, 0);
  }
  lanRaceHud.classList.toggle('hidden', !session);
  lanResults.classList.toggle('hidden', !session);
  document.querySelector('#clock-chip .metric-label')!.textContent = timed ? 'CLOCK' : 'RACE TIME';
  elapsed = 0;
  timeLeft = Math.round(TD_DIFFICULTIES[selectedDiff].timeLimitSec * sim.roadLength / TD_ROAD_LENGTH * (wet(sim.sky) ? 1.15 : 1) * (selectedDiff === 'heavy' ? 1.23 : 1) * TD_HANDLING[sim.handling].time);
  score = 0;
  combo = 1;
  comboTimer = 0;
  nearMisses = 0;
  lastNearMissAt = -10;
  integrity = 100;
  speedCamDone = sim.circuit;
  toastTimer = 0;
  nextLmIdx = sim.circuit ? markers.length : 0;
  markers.forEach((m) => m.el.classList.remove('passed'));
  updateIntegrity();
  hudClock.textContent = formatTime(timed ? timeLeft : 0);
  hudCombo.classList.add('hidden');
  hudDraftTag.classList.add('hidden');
  toastBanner.classList.add('hidden');
  startScreen.classList.add('hidden');
  endScreen.classList.add('hidden');
  hud.classList.remove('hidden');
  state = 'playing';
  pacer.reset();
  lastMinimapAt = 0;
  hudCache.dist = hudCache.routeW = hudCache.notice = hudCache.clock = hudCache.score = hudCache.speed = hudCache.gear = hudCache.rpmW = hudCache.sweep = hudCache.navDest = '';
  hudCache.noticeHidden = landmarkNotice.classList.contains('hidden');
  hudCache.warn = clockChip.classList.contains('clock-warn');
  hudCache.crit = clockChip.classList.contains('clock-crit');
  showKeyHints();
}

/** Keyboard hints fade after the opening seconds, and stay away once the keys are known. */
function showKeyHints(): void {
  let races = 0;
  try { races = Number(localStorage.getItem('rush-races-2d')) || 0; } catch { /* Session only */ }
  try { localStorage.setItem('rush-races-2d', String(races + 1)); } catch { /* Session only */ }
  hud.classList.remove('keys-fresh');
  hud.classList.toggle('keys-known', races >= 3);
  void hud.offsetWidth;
  hud.classList.add('keys-fresh');
}

function endRun(outcome: 'finished' | 'crashed' | 'timeout', crossing = elapsed): void {
  closeDisplay();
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
    restartBtn.textContent = 'Drive again';
    lobbyBtn.classList.add('hidden');
    menuBtn.textContent = 'Back to menu';
  }
  state = outcome === 'finished' ? 'finished' : 'crashed';
  if (outcome === 'finished') overhead.finishAt = performance.now();
  shot.className = outcome === 'finished' ? 'flag-shot' : '';
  shot.textContent = 'Finish · ' + formatTime(elapsed);
  replayBtn.classList.toggle('hidden', !replay.available);
  finishReplay = outcome==='finished';
  setPhoto();
  replayBtn.textContent = finishReplay ? 'Finish replay' : replay.hasCrash ? 'Crash replay' : 'Watch replay';
  sound.setHorn(false);
  sound.stopEngine();
  resetTouchControls();
  countdownBanner.classList.add('hidden');
  hud.classList.add('hidden');
  endScreen.classList.remove('hidden');
  endScreen.querySelector('.trip-receipt')!.scrollTop = 0;

  if (outcome === 'crashed') {
    endBadge.textContent = 'Wrecked';
    endBadge.classList.add('crash');
    endTitle.textContent = 'Drive ended';
    endSubtitle.textContent = sim.circuit ? 'The walls cost more than a slow corner. Brake where the line turns red.'
      : 'Watch for wrong-way scooters and cones near ' + courses[sim.course].work + '.';
  } else if (outcome === 'timeout') {
    endBadge.textContent = 'Time up';
    endBadge.classList.add('crash');
    endTitle.textContent = 'Clock expired';
    endSubtitle.textContent = session
      ? 'Race time limit reached after the leader finished.'
      : 'Thread near-misses (+1.5s) and use the service road to beat the jam!';
  } else {
    const bonus = timed ? Math.round(timeLeft * 40) : 0;
    score += bonus;
    endBadge.textContent = 'Complete';
    endBadge.classList.remove('crash');
    endTitle.textContent = 'Finish line crossed';
    endSubtitle.textContent = session ? `Multiplayer · ${formatTime(elapsed)}` : `${TD_DIFFICULTIES[selectedDiff].label} · +${bonus} time bonus`;
  }

  if (!session) {
    const finished = outcome === 'finished';
    const results = finished ? rivals?.finishOrder(sim, elapsed, crossing) : undefined;
    const place = results?.find(r => r.name === 'You')?.place ?? rivals?.place(sim.player.s);
    if (results) setPhoto(photoFinish(results));

    if (rivals && finished) {
      endTitle.textContent = ordinal(place!) + ' of ' + rivals.size + ' · ' + formatTime(elapsed);
      endSubtitle.textContent = courses[sim.course].name + ' · ' + skies[sim.sky];
    }
    if (sim.circuit && finished) endSubtitle.textContent = [courses.circuit.name, skies[sim.sky], lapsText()].join(' · ');
    const order: string[] = rivals?.positionOrder.map(c => c.driver.name) ?? [];
    if (place) order.splice(place - 1, 0, 'You');
    const { earned, best, messages, result } = career.finish(eventKey, sim.spec, elapsed, score, sim.player.s - 16,
      finished, place === 1 && finished, integrity >= 90, tour, order, nearMisses);
    if (tour) restartBtn.textContent = finished ? 'Continue career' : 'Retry round';
    summary.replaceChildren();
    if (result) {
      const rows = Object.entries(result.points).sort((a,b) => b[1] - a[1])
        .map(([name, points]) => ({ name, points, self: name === 'You' }));
      cupResults.replaceChildren(pointsTable(result.title, rows, result.final, true));
      cupResults.classList.remove('hidden');
    }
    const payout = document.createElement('div');
    payout.className = 'summary-payout';
    if (best) {
      const pb = document.createElement('span');
      pb.className = 'summary-pb';
      pb.textContent = '★ Personal best';
      payout.append(pb);
    }
    const earnedEl = document.createElement('strong');
    earnedEl.className = 'summary-earned';
    earnedEl.textContent = `+${earned} CR`;
    const totalEl = document.createElement('span');
    totalEl.className = 'summary-total';
    totalEl.textContent = `${career.data.credits} CR total`;
    payout.append(earnedEl, totalEl);
    summary.append(payout);

    if (place) {
      const orderRow = document.createElement('div');
      orderRow.className = 'summary-order';
      orderRow.append(document.createTextNode(`${finished ? 'At finish' : 'At exit'} · `));
      order.forEach((name, i) => {
        if (i > 0) orderRow.append(document.createTextNode(' › '));
        const item = document.createElement(name === 'You' ? 'strong' : 'span');
        item.textContent = name;
        orderRow.append(item);
      });
      summary.append(orderRow);
    }

    if (sim.circuit) summary.append(lapSummary());

    if (messages.length) {
      const bonuses = document.createElement('div');
      bonuses.className = 'summary-bonuses';
      for (const msg of messages) {
        const row = document.createElement('div');
        row.className = 'summary-bonus-row';
        const parts = msg.split(' · ');
        if (parts.length === 2) {
          const title = document.createElement('span');
          title.textContent = parts[0];
          const tag = document.createElement('span');
          tag.className = 'summary-bonus-tag';
          tag.textContent = parts[1];
          row.append(title, tag);
        } else {
          row.textContent = msg;
        }
        bonuses.append(row);
      }
      summary.append(bonuses);
    }

    if (!career.persistent) {
      const note = document.createElement('p');
      note.className = 'summary-note';
      note.textContent = 'Storage unavailable. Progress is temporary.';
      summary.append(note);
    }
    summary.classList.remove('hidden');
  }
  const { timer } = lapPanel, circuit = !!timer;
  statScore.previousElementSibling!.textContent = circuit ? 'Best lap' : 'Score';
  statNearMiss.previousElementSibling!.textContent = circuit ? 'Laps' : 'Near misses';
  statScore.textContent = circuit ? timer!.fastestLap ? preciseTime(timer!.fastestLap) : '-' : Math.round(score).toLocaleString();
  statTime.textContent = formatTime(elapsed);
  statTopSpeed.textContent = `${Math.round(sim.player.topSpeedKmh)} km/h`;
  statNearMiss.textContent = circuit ? timer!.done + ' / ' + timer!.total : String(nearMisses);
  statDist.textContent = `${(Math.min(sim.roadLength, Math.max(0, sim.player.s - 16)) / 1000).toFixed(2)} km`;

  if (session) {
    lastResultsKey = '';
    acceptRoom(session.room); // end-screen buttons, results table and spectate bar
    // Crashed out with others still driving: go straight to watching them
    if (outcome !== 'finished' && !raceOver(session.room)) setResultsMinimised(true);
  }
}

/** Every lap of the race, with the fastest lap of the field. */
function lapSummary() {
  const list = document.createElement('ol'), { timer } = lapPanel;
  list.className = 'lap-list';
  const add = (label: string, ms: number, best: boolean) => {
    const li = document.createElement('li'), name = document.createElement('span'), time = document.createElement('strong');
    name.textContent = label;
    time.textContent = preciseTime(ms);
    li.classList.toggle('best', best);
    li.append(name, time);
    list.append(li);
  };
  const mine = timer?.fastestLap;
  timer?.laps.forEach((ms, i) => add('Lap ' + (i + 1), ms, ms === mine));
  if (rivals instanceof CircuitRivals) {
    const field = rivals.cars.map(c => ({ name: c.driver.name, ms: (rivals as CircuitRivals).best.get(c.racer.number) ?? Infinity }));
    const top = [...field, { name: 'You', ms: mine ?? Infinity }].sort((a, b) => a.ms - b.ms)[0];
    if (Number.isFinite(top.ms)) add('Fastest lap · ' + top.name, top.ms, true);
  }
  return list;
}

function updateRideCard(ride: TDPlayerRideId): void {
  const pSpec = activeTab === 'lan' ? TD_PLAYER_SPECS[ride] : career.build(soloCar);
  for (const button of vehicleBtns) {
    const active = button.dataset.car === (activeTab === 'lan' ? ride : soloCar);
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    const id = button.dataset.car as TDPlayerRideId;
    const car = activeTab === 'lan' ? TD_PLAYER_SPECS[id] : career.build(id);
    button.querySelector('small')!.textContent = Math.round(car.maxSpeedKmh) + ' km/h';
    button.querySelector<HTMLElement>('.paint-chip')!.style.setProperty('--paint', car.paint);
  }
  document.getElementById('ride-choice')!.textContent = pSpec.name;
  attract?.retarget(sim.course, sim.sky, pSpec.id);
  const preview = document.getElementById('ride-preview')!;
  const chip = document.createElement('i');
  chip.className = 'paint-chip';
  chip.style.setProperty('--paint', pSpec.paint);
  preview.replaceChildren(chip);
  const vSpec = TD_VEHICLE_SPECS[pSpec.kind];
  specName.textContent = activeTab !== 'lan' && specials[soloCar] ? pSpec.name : vSpec.name;
  specDrive.textContent = pSpec.drivetrain.toUpperCase();
  specMass.textContent = `${pSpec.massKg.toLocaleString()} kg`;
  barSpeed.style.width = `${Math.round((pSpec.maxSpeedKmh / 260) * 100)}%`;
  valSpeed.textContent = `${pSpec.maxSpeedKmh} km/h`;
  const brakeG = pSpec.brakeDecel / 9.81;
  barBrake.style.width = `${Math.round((brakeG / 1.6) * 100)}%`;
  valBrake.textContent = `${brakeG.toFixed(2)} G`;
  barGrip.style.width = `${Math.round((pSpec.tireGrip / 1.55) * 100)}%`;
  valGrip.textContent = `${pSpec.tireGrip.toFixed(2)} μ`;
  dialMid.textContent = String(Math.round(pSpec.maxSpeedKmh / 2));
  dialMaxEl.textContent = String(pSpec.maxSpeedKmh);
}

// Menu button wiring
vehicleBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    selectedRide = (btn.dataset.car as TDPlayerRideId) || 'swift';
    if (activeTab === 'solo') soloCar = selectedRide;
    saveChoices({ ride: selectedRide, ...(activeTab === 'solo' ? { soloCar } : {}) });
    sim.setPlayerRide(selectedRide);
    updateRideCard(selectedRide);
    picker.close();
    if (session && state === 'menu') {
      void configureLan({ ride: selectedRide });
    }
  });
});
updateRideCard(selectedRide);
syncDiffUI(selectedDiff, false);

function syncHandlingUI(mode: TDHandling): void {
  const waiting = activeTab === 'lan' && !session;
  const disabled = session ? !canEditRoom(session.room) : waiting;
  document.getElementById('handling-label')!.parentElement!.classList.toggle('hidden', waiting);
  showRoomSetting('handling', TD_HANDLING[mode].label, session?.room);
  sim.handling = mode;
  updateSettingsSummary();
  const note = document.getElementById('handling-note');
  if (note) note.textContent = TD_HANDLING[mode].note;
  handlingBtns.forEach((btn) => {
    const on = btn.dataset.handling === mode;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.disabled = disabled;
  });
}
syncHandlingUI(soloHandling);
handlingBtns.forEach((btn) => btn.addEventListener('click', () => {
  const mode = (btn.dataset.handling as TDHandling) || 'easy';
  if (session) {
    // Only a private-room host in the lobby can change it; the server echoes it to every racer.
    if (state === 'menu' && canEditRoom(session.room)) configureLan({ handling: mode });
    return;
  }
  if (activeTab !== 'solo') return;
  soloHandling = mode;
  saveChoices({ handling: mode });
  syncHandlingUI(mode);
}));

diffBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const difficulty = (btn.dataset.difficulty as TDDifficulty) || 'moderate';
    if (session) {
      if (state === 'menu' && canEditRoom(session.room)) configureLan({ difficulty });
      return;
    }
    syncDiffUI(difficulty, false);
    saveChoices({ difficulty });
    sim.reset(difficulty, false);
    refreshEvent();
  });
});

startBtn.addEventListener('click', () => {
  if (touchUI && tiltEnabled) void enableTiltSteering();
  startRun();
});
restartBtn.addEventListener('click', () => {
  if (tour && state === 'finished') startLeg();
  else if (!session) startRun();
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

// Roll from one steering key to the other without a frame of neutral input.
// Releasing the newer key restores the direction still being held.
const steeringKeys = new Map<string, number>();
function steerKey(code: string, down: boolean): void {
  const side = code === 'KeyA' || code === 'ArrowLeft' ? -1 :
    code === 'KeyD' || code === 'ArrowRight' ? 1 : 0;
  if (!side) return;
  if (down) steeringKeys.set(code, side);
  else steeringKeys.delete(code);
  const current = Array.from(steeringKeys.values()).pop();
  input.left = current === -1;
  input.right = current === 1;
}

window.addEventListener('keydown', (e) => {
  if (overhead.replaying) {
    if (e.code === 'Escape') stopReplay();
    return;
  }
  if (display.dialog.open || careerDialog.open || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (state === 'menu') return;
  if (pauseDialog.open) {
    if (e.code === 'KeyP' && !e.repeat) resumeSolo();
    return;
  }
  if (state === 'playing' && !session && (e.code === 'Escape' || e.code === 'KeyP')) {
    e.preventDefault();
    if (!e.repeat) pauseSolo();
    return;
  }
  if (state === 'playing' && (e.code.startsWith('Arrow') || e.code === 'Space')) e.preventDefault();
  if (isSpectating() && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    if (!e.repeat) cycleSpectate(e.code === 'ArrowLeft' ? -1 : 1);
    return;
  }
  if (e.code === 'KeyW' || e.code === 'ArrowUp') input.throttle = true;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') input.brake = true;
  if (e.code === 'Space') input.handbrake = true;
  steerKey(e.code, true);
  if (e.code === 'KeyH') {
    input.horn = true;
    if (!e.repeat) hornUntil = performance.now() + 150;
  }
  if (e.code === 'KeyF') input.dipper = true;
  if (!e.repeat && e.code === 'KeyC') {
    setCameraView(overhead.cameraMode === 'fpv' ? 'chase' : 'fpv', true, true);
  }
  if (!e.repeat && !session && state === 'playing' && e.code === 'KeyR') startRun();
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') input.throttle = false;
  if (e.code === 'KeyS' || e.code === 'ArrowDown') input.brake = false;
  if (e.code === 'Space') input.handbrake = false;
  steerKey(e.code, false);
  if (e.code === 'KeyH') input.horn = false;
  if (e.code === 'KeyF') input.dipper = false;
});

// A quick tap may begin and end between physics frames or LAN poses.
let hornUntil = 0;
function clearControls(): void {
  hornUntil = 0;
  steeringKeys.clear();
  input.throttle = false;
  input.brake = false;
  input.handbrake = false;
  input.left = false;
  input.right = false;
  input.horn = false;
  input.dipper = false;
  resetTouchControls();
}
window.addEventListener('blur', () => { clearControls(); pauseSolo(); });
window.addEventListener('resize', () => { endScreenSettled = false; overhead.resize(); });
new ResizeObserver(() => { endScreenSettled = false; overhead.resize(); }).observe(canvas);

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
  if (tiltZeroDeg === null) {
    tiltZeroDeg = rawDeg;
    tiltSmoothDeg = 0;
  }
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
  display.apply();
  setAutoGas(autoGas);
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
  if (button.dataset.drive === 'horn') hornUntil = performance.now() + 150;
  touchControls.setPointerCapture(event.pointerId);
  touchPointers.set(event.pointerId, { group: button.closest('.touch-steer-fallback, .race-pedals'), button });
  showPressedControls();
});

touchControls.addEventListener('pointermove', event => {
  const pointer = touchPointers.get(event.pointerId);
  if (!pointer?.group) return;

  const button = document.elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLButtonElement>('button[data-drive]');
  // Keep the previous input across the narrow gap between adjacent buttons.
  if (!button && pointer.button) {
    const rect = pointer.group.getBoundingClientRect();
    if (event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom) return;
  }
  const next = button && pointer.group.contains(button) ? button : null;
  // A drifting thumb must not restart auto gas. Release on lift, cancel,
  // or a deliberate slide onto the gas pedal.
  if (!next && pointer.button?.dataset.drive === 'brake') return;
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
        showToast('Tilt steering enabled — tilt phone to steer');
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
  if (document.hidden) { clearControls(); sound.setHorn(false); sound.stopEngine(); pauseSolo(); }
  else lastTime = performance.now();
});

function getActiveInput(): TDInput {
  const horn = input.horn || performance.now() < hornUntil;
  if (!touchUI) return horn === input.horn ? input : { ...input, horn };

  const brake = input.brake || pressedControls.has('brake');
  const handbrake = input.handbrake || pressedControls.has('handbrake');
  const keyboard = input.left || input.right;
  const useTilt = tiltEnabled && tiltHasData && !keyboard;
  let direction = 0;
  if (!keyboard && !useTilt) {
    for (const pointer of touchPointers.values()) {
      if (pointer.button?.dataset.drive === 'left') direction = -1;
      if (pointer.button?.dataset.drive === 'right') direction = 1;
    }
  }
  return {
    throttle: !brake && !handbrake && (input.throttle || pressedControls.has('throttle') || autoGas),
    brake,
    handbrake,
    left: input.left || direction === -1,
    right: input.right || direction === 1,
    steerAxis: useTilt ? tiltAxis : undefined,
    horn: horn || pressedControls.has('horn'),
    dipper: input.dipper || pressedControls.has('dipper'),
  };
}

// Initialize preview scene
refreshEvent();
sim.reset(selectedDiff, false);

(window as unknown as { __GAME2D_PERF__: () => unknown }).__GAME2D_PERF__ = () => ({
  fps: fpsActual,
  agents: sim.agents.length,
  s: Math.round(sim.player.s),
  speedKmh: Math.round(sim.player.speed * 3.6),
});

let nearbyTraffic = 0;
let lastTrafficSample = 0;
let lastTime = performance.now();
let endScreenSettled = false;
const pacer = new FramePacer(() => touchUI);
/** 0 once the minimap is cleared. */
let lastMinimapAt = 0;
const MINIMAP_MS = 50;
const ATTRACT_MIN_MS = 31;
const distUnit = document.querySelector('.navigation-line strong small')!;
const navDestEl = document.querySelector<HTMLElement>('.nav-dest')!;
const hudCache = {
  dist: '', routeW: '', notice: '', noticeHidden: true,
  clock: '', warn: false, crit: false, score: '', speed: '', gear: '', rpmW: '', sweep: '', navDest: '',
};
// The setup screen shows a race that drives itself, inside the poster area.
const poster = document.querySelector<HTMLElement>('.race-poster')!;
const canvasSlot = document.createComment('game canvas');
canvas.before(canvasSlot);
function demoRide(): TDPlayerRideId {
  return activeTab === 'lan' ? selectedRide : career.build(soloCar).id;
}
function placeCanvas(menu: boolean): void {
  if (menu === (canvas.parentElement === poster)) return;
  if (menu) poster.prepend(canvas);
  else {
    canvasSlot.after(canvas);
    canvas.style.opacity = '';
    overhead.showNames = display.prefs.names;
  }
  canvas.classList.toggle('attract-canvas', menu);
}
function runAttract(now: number): void {
  placeCanvas(true);
  if (picker.open || settings.open || careerDialog.open) return;
  if (!canvas.clientWidth || !canvas.clientHeight) return;
  if (attract && attractAt > 0 && now - attractAt < ATTRACT_MIN_MS) return;
  attract ??= new AttractRun(sim.course, sim.sky, demoRide());
  const dt = Math.min(0.1, Math.max(0, (now - attractAt) / 1000));
  attractAt = now;
  if (systemMotion.matches) {
    // Reduced motion: hold one frame a few seconds after the start.
    if (attract.fade >= 0) {
      attract.restart();
      attract.fade = -1;
    }
    while (attract.elapsed < 5) attract.step(1 / 60);
  } else {
    const steps = physicsSteps(dt);
    for (let i = 0; i < steps; i++) attract.step(dt / steps);
  }
  // The player's saved view stays as it is. The menu always watches from behind.
  const mode = overhead.cameraMode;
  overhead.setCamera('chase');
  overhead.showMirror = false;
  overhead.showNames = false;
  overhead.startLights = 0;
  overhead.opening = 0;
  overhead.skipAdapt = true;
  canvas.style.opacity = String(1 - attract.dim);
  overhead.render(attract.sim, systemMotion.matches ? 0 : dt, now, attract.racers, false);
  overhead.skipAdapt = false;
  overhead.setCamera(mode);
}

function loop(now: number): void {
  requestAnimationFrame(loop);
  if (document.hidden || pauseDialog.open || (display.dialog.open && (!session || state === 'menu'))) return;
  if (state === 'menu' && !finalPose) {
    endScreenSettled = false;
    lastTime = fpsWindowStart = now;
    fpsFrames = 0;
    runAttract(now);
    return;
  }
  if (!pacer.due(now) && !overhead.replaying) return;
  placeCanvas(false);
  if (state === 'playing' || overhead.replaying || session) {
    endScreenSettled = false;
  } else if (!endScreen.classList.contains('hidden') && sim.player.speed < 0.05 && sim.sparks.length === 0) {
    if (endScreenSettled) { lastTime = now; return; }
    endScreenSettled = true;
  }
  if (session && state === 'playing') probePing(now);
  // Bound catch-up after a long stall. Never simulate time spent in the countdown.
  const from = session && state === 'playing' && now >= countdownAt ? Math.max(lastTime, countdownAt) : lastTime;
  const dt = Math.min(0.5, Math.max(0, (now - from) / 1000));
  lastTime = now;

  fpsFrames++;
  if (now - fpsWindowStart >= 450) {
    fpsActual = Math.round((fpsFrames * 1000) / (now - fpsWindowStart));
    fpsFrames = 0;
    fpsWindowStart = now;
  }

  const countdown = session && state === 'playing' ? Math.max(0, countdownAt - now) : 0;
  if (!session && state === 'playing' && startLights.waiting) startLights.step(Math.min(dt, .1));
  const holding = !session && state === 'playing' && startLights.waiting;
  const lamps = !sim.circuit || state !== 'playing' ? 0 : session ? lampsAt(countdown) : startLights.lit;
  if (lamps !== (overhead.startLights ?? 0)) {
    // One beep for each lamp, a higher one when they go out.
    if (state === 'playing') sound.playChime(lamps ? .6 : 1.5);
    overhead.startLights = lamps;
    [...lampRow.children].forEach((lamp, i) => lamp.classList.toggle('on', i < lamps));
  }
  const grid = sim.circuit && (countdown > 0 || holding);
  lampRow.classList.toggle('hidden', !grid);
  if (grid) {
    setText(countdownValue, '');
    countdownBanner.classList.remove('hidden');
  } else if (countdown > 0) {
    setText(countdownValue, String(Math.ceil(countdown / 1000)));
    countdownBanner.classList.remove('hidden');
  } else if (session && state === 'playing' && now < goBannerUntil) {
    setText(countdownValue, 'GO!');
    countdownBanner.classList.remove('hidden');
  } else {
    countdownBanner.classList.add('hidden');
  }
  const isPlaying = state === 'playing' && !countdown && !holding;
  if (session && state !== 'playing' && lanSocket && finalPose && raceStatus !== 'racing' && raceRound > 0 &&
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
  currentFrameInput = frameInput;
  if (isPlaying) {
    if (session) stepLanInterpolation(dt, now);
    // Run collisions and scoring for every physics step, then update audio/HUD/replay once per frame.
    const steps = physicsSteps(dt);
    const step = dt / steps;
    for (let i = 1; i <= steps && state === 'playing'; i++) {
      const stepNow = now - (steps - i) * step * 1000;
      advanceRace(step, stepNow, frameInput, i === steps);
    }
    if (session && state === 'playing' && lanSocket && raceRound > 0 && (pendingAckFlush || now - lastPoseSent >= 28)) {
      pendingAckFlush = false;
      lastPoseSent = now;
      const { vs, vl } = sim.roadBody();
      lanSocket.send({ t: 'pose', r: raceRound, p: makePoseTuple(), st: raceStatus,
        motion: [vs, vl], signals: Number(frameInput.horn) | (Number(frameInput.dipper) << 1), ack: lastContact,
        ct: Math.round(now * 10) / 10 });
    }
    const { gear, rpmNorm } = sim.player;
    const kmh = sim.player.speed * 3.6;
    // Update HUD (dirty-checked to avoid redundant style/layout work each frame)
    const remKm = Math.max(0, (sim.roadLength - sim.player.s) / 1000);
    const { timer } = lapPanel;
    const distStr = timer ? `${timer.lap}/${timer.total}` : remKm.toFixed(2);
    lapPanel.draw(elapsed);
    if (hudCache.dist !== distStr) { hudCache.dist = distStr; setText(hudDist, distStr); }
    const routeW = `${Math.min(100, Math.max(0, (timer ? sim.player.s < LINE_AT ? 0 : lapDistance(sim.player.s) / LAP : sim.player.s / sim.roadLength) * 100)).toFixed(1)}%`;
    if (hudCache.routeW !== routeW) { hudCache.routeW = routeW; routeFill.style.width = routeW; }
    while (nextLmIdx < markers.length && sim.player.s >= markers[nextLmIdx].s) {
      markers[nextLmIdx++].el.classList.add('passed');
    }
    const nextLm = markers[nextLmIdx];
    const lmRem = nextLm ? nextLm.s - sim.player.s : Infinity;
    const bend = sim.bendNotice;
    let notice = '';
    if (sim.speedZone) {
      notice = sim.speedZone === 'OFF TRACK' ? 'OFF TRACK · Rejoin when clear' : sim.speedZone === 'SERVICE' ? 'SERVICE · 48 km/h' : 'SHOULDER · 66 km/h';
    } else if (bend) {
      notice = bend;
    } else if (lmRem <= 240) {
      notice = `${nextLm.name} · ${Math.ceil(lmRem / 25) * 25} m`;
    }
    if (notice) {
      if (hudCache.notice !== notice) { hudCache.notice = notice; setText(landmarkNotice, notice); }
      if (hudCache.noticeHidden) { hudCache.noticeHidden = false; landmarkNotice.classList.remove('hidden'); }
    } else if (!hudCache.noticeHidden) {
      hudCache.noticeHidden = true;
      landmarkNotice.classList.add('hidden');
    }

    const clockStr = formatTime(timed ? timeLeft : elapsed);
    if (hudCache.clock !== clockStr) { hudCache.clock = clockStr; setText(hudClock, clockStr); }
    const warn = timed && timeLeft <= 15 && timeLeft > 7;
    if (hudCache.warn !== warn) { hudCache.warn = warn; clockChip.classList.toggle('clock-warn', warn); }
    const crit = timed && timeLeft <= 7;
    if (hudCache.crit !== crit) { hudCache.crit = crit; clockChip.classList.toggle('clock-crit', crit); }
    const scoreStr = Math.round(score).toLocaleString();
    if (hudCache.score !== scoreStr) { hudCache.score = scoreStr; setText(hudScore, scoreStr); }
    const speedStr = String(Math.round(Math.abs(sim.player.vLong) * 3.6));
    if (hudCache.speed !== speedStr) { hudCache.speed = speedStr; setText(hudSpeed, speedStr); }
    const gearStr = sim.player.reverse ? 'R' : String(gear);
    if (hudCache.gear !== gearStr) { hudCache.gear = gearStr; setText(hudGear, gearStr); }
    const rpmW = `${Math.round(rpmNorm * 100)}%`;
    if (hudCache.rpmW !== rpmW) { hudCache.rpmW = rpmW; hudRpm.style.width = rpmW; }
    const dialMax = sim.spec.maxSpeedKmh;
    const sweepDeg = Math.min(246, (kmh / dialMax) * 246);
    const sweepStr = `${(Math.round(sweepDeg * 2) / 2).toFixed(1)}deg`;
    if (hudCache.sweep !== sweepStr) { hudCache.sweep = sweepStr; speedDial.style.setProperty('--speed-sweep', sweepStr); }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastBanner.classList.add('hidden');
    }
  } else {
    if (session && (countdown > 0 || isSpectating())) stepLanInterpolation(dt, now);
    sim.step(Math.min(dt, 0.05), frameInput, false, !!session);
  }

  let visible = peers;
  let activeGhost: Racer | false | undefined = false;
  if (!session && state === 'playing') {
    visible = rivals?.cars.filter(c => c.racer.status === 'racing').map(c => c.racer) ?? [];
    if (rivals) {
      const dest = ordinal(rivals.place(sim.player.s)) + ' / ' + rivals.size;
      if (hudCache.navDest !== dest) { hudCache.navDest = dest; setText(navDestEl, dest); }
    }
    if (!rivals && sim.circuit && hudCache.navDest !== 'Time trial') setText(navDestEl, hudCache.navDest = 'Time trial');
    activeGhost = ghostCheck.checked && career.ghost(eventKey, elapsed);
    if (activeGhost) visible.push(activeGhost);
  }
  if (state === 'playing' && !overhead.replaying) {
    if (now - lastMinimapAt >= MINIMAP_MS) {
      lastMinimapAt = now;
      const code = (name: string, fallback: string) =>
        name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase() || fallback;
      const mapRacers: MinimapRacer[] = [
        { id: 'self', label: 'YOU', s: sim.player.s, color: '#ffd144', isSelf: true, slot: session ? session.room.racers.find(r => r.number === session?.room.number)?.gridSlot : sim.circuit ? PLAYER_SLOT - .5 : undefined, status: session ? raceStatus : 'racing' },
      ];
      if (session) {
        for (const peer of peers) {
          mapRacers.push({
            id: `p${peer.number}`, name: peer.name,
            label: /^Driver \d+$/.test(peer.name) ? `D${peer.number}` : code(peer.name, `D${peer.number}`),
            s: peer.place ? sim.roadLength : peer.pose?.s ?? gridPosition(peer.gridSlot ?? peer.number - 1).s,
            place: peer.place, slot: peer.gridSlot,
            color: DRIVER_COLORS[(peer.number - 1) % DRIVER_COLORS.length],
            status: peer.status,
          });
        }
        for (const r of session.room.departedFinishers ?? []) {
          mapRacers.push({ id: 'fin' + r.place, label: code(r.name, 'FIN'), name: r.name, s: sim.roadLength,
            color: DRIVER_COLORS[(r.number - 1) % DRIVER_COLORS.length], status: 'finished', place: r.place });
        }
      } else if (rivals) {
        const finishOrder = rivals.cars.some(c => c.racer.status === 'finished') ? rivals.positionOrder : undefined;
        rivals.cars.forEach((c, idx) => {
          mapRacers.push({
            id: `r${idx}`, name: c.driver.name, slot: idx,
            place: finishOrder && c.racer.status === 'finished' ? finishOrder.indexOf(c) + 1 : undefined,
            label: code(c.driver.name, `R${idx + 1}`),
            s: c.racer.status === 'finished' ? sim.roadLength : c.body.s,
            color: DRIVER_COLORS[idx % DRIVER_COLORS.length],
            status: c.racer.status,
          });
        });
      }
      if (activeGhost) {
        mapRacers.push({
          id: 'ghost',
          label: 'GST',
          s: activeGhost.pose?.s ?? 0,
          color: '#cfc8b8',
          isGhost: true,
          status: 'racing',
        });
      }
      minimap.update(mapRacers);
    }
  } else if (lastMinimapAt) {
    lastMinimapAt = 0;
    minimap.update([]);
  }
  overhead.showMirror = state === 'playing' && display.prefs.mirror;
  overhead.opening = state !== 'playing' ? 0 : session ? Math.min(1,countdown/3000) : Math.max(0,1-elapsed/1.5);
  if (overhead.replaying) {
    if (playingPhoto) {
      const ms = photoTime(now - photoStart, playingPhoto.gap);
      if (ms !== undefined) {
        overhead.renderPhoto(playingPhoto, ms);
        recorder.frame(canvas);
        return;
      }
    }
    const frame = !playingPhoto && replay.sample(sim,now);
    if (frame) {
      overhead.render(frame.scene,dt,frame.time*1000,frame.racers,false);
      recorder.frame(canvas);
      return;
    }
    stopReplay(true);
  }
  overhead.render(sim, dt, now, visible, touchUI && state === 'playing');
}

function advanceRace(dt: number, now: number, frameInput: TDInput, isLastStep = true): void {
  rivals?.step(sim, dt, elapsed + dt);
  if (session) sim.updateRecovery(session.room.catchUp===false ? [] : peers);
  else if (rivals && !sim.circuit) sim.updateRecovery(rivals.cars.map(car => car.racer));
  const before = sim.player.s;
  const res = sim.step(dt, frameInput, true, !!session);
  if (!session) career.record(elapsed + dt, sim.player);
  elapsed = session ? (now - countdownAt) / 1000 : elapsed + dt;
  const lap = lapPanel.timer?.update(sim.player.s, elapsed);
  if (lap !== undefined) {
    const { timer } = lapPanel, left = timer!.total - timer!.done;
    sound.playChime(1.2);
    showToast(`${left === 1 ? 'FINAL LAP · ' : ''}${preciseTime(lap)}${timer!.best?.ms === lap ? ' · BEST LAP' : ''}`);
  }
  // Reverse is a held brake, which nobody finds while wedged against traffic. Say so.
  const pinned = frameInput.throttle && !sim.player.reverse && Math.abs(sim.player.vLong) < 0.6 && elapsed > 2;
  stuckFor = pinned ? stuckFor + dt : 0;
  if (stuckFor > 1.1 && now - stuckHintAt > 9000) {
    stuckHintAt = now;
    showToast(touchUI ? 'STUCK? HOLD BRAKE TO REVERSE' : 'STUCK? HOLD S TO REVERSE');
  }
  if (timed) timeLeft = Math.max(0, timeLeft - dt);
  const kmh = sim.player.speed * 3.6;

  if (isLastStep) {
    const { gear, shiftTimer, braking, reverse, vLong } = sim.player;
    const engineLoaded = sim.player.reverse
      ? frameInput.brake && !frameInput.throttle
      : frameInput.throttle && !frameInput.brake && !(braking && sim.player.kind !== 'pulsar');
    if (now - lastTrafficSample > 160) {
      lastTrafficSample = now;
      nearbyTraffic = 0;
      let honking: TDAgent | undefined;
      let nearest = 35;
      for (const a of sim.agents) {
        const distance = Math.abs(a.s - sim.player.s) + Math.abs(a.lateral - sim.player.lateral);
        if (a.hornTime && distance < nearest && !a.wreck) {
          nearest = distance;
          honking = a;
        }
        if (distance < 36) nearbyTraffic += (1 - distance / 36) * (TD_VEHICLE_SPECS[a.kind].isHeavy ? 2 : 1);
      }
      if (honking) sound.trafficHorn(honking.kind, honking.lateral - sim.player.lateral, nearest);
    }
    sound.updateRoad(wet(sim.sky), sim.sky === 'storm', sim.player.speed, res.tireScrub, nearbyTraffic);
    // The HUD shows progress through each gear. For sound use wheel speed
    // relative to the full gear ratio so an upshift retains the engine revs.
    const gearLimit = reverse ? 24 : sim.spec.gearTopKmh[gear - 1];
    const revs = Math.min(1, Math.abs(vLong) * 3.6 / gearLimit);
    sound.updateEngine(revs, kmh, reverse ? 0 : gear, engineLoaded, shiftTimer > 0, res.tireScrub);
    sound.setHorn(frameInput.horn);
  }
  if (res.passEvent) {
    sound.playPassWhoosh(res.passEvent.heavy, res.passEvent.pan, res.passEvent.relSpeed);
  }

  if (kmh > 75 && !sim.circuit) score += (kmh - 65) * 0.16 * combo * dt;

  // Slipstream draft & slingshot boost
  if (res.isDrafting && sim.player.boostTimer <= 0) {
    sim.player.draftCharge = Math.min(1, sim.player.draftCharge + dt * 0.9);
    if (isLastStep) {
      hudDraftTag.classList.remove('hidden');
      setText(hudDraftTag, sim.player.draftCharge >= 0.7 ? 'PULL OUT!' : 'DRAFT');
    }
  } else {
    if (sim.player.draftCharge >= 0.7 && sim.player.boostTimer <= 0) {
      const fullBonus = Math.max(0, (sim.player.draftCharge - 0.7) / 0.3);
      sim.player.boostTimer = 4.0 + fullBonus * 1.2;
      sim.player.draftCharge = 0;
      sound.playBoost();
      score += 150 * combo;
      showToast(sim.circuit ? 'SLIPSTREAM BOOST!' : `SLIPSTREAM BOOST! +${150 * combo}`);
    } else {
      sim.player.draftCharge = Math.max(0, sim.player.draftCharge - dt * 1.4);
    }
    if (isLastStep) {
      if (sim.player.boostTimer > 0) {
        hudDraftTag.classList.remove('hidden');
        setText(hudDraftTag, `BOOST ${sim.player.boostTimer.toFixed(1)}s`);
      } else {
        hudDraftTag.classList.add('hidden');
      }
    }
  }
  if (isLastStep) {
    speedDial.classList.toggle('boosting', sim.player.boostTimer > 0);
    if (sim.recovery > .1 && !sim.speedZone && sim.player.boostTimer <= 0 && !sim.player.reverse && !res.isDrafting) {
      hudDraftTag.classList.remove('hidden');
      setText(hudDraftTag, 'CATCH UP');
    }
  }

  // Combo decay
  if (combo > 1) {
    comboTimer -= dt * (kmh < 80 ? 1.8 : 1.0);
    if (comboTimer <= 0) {
      combo = 1;
      hudCombo.classList.add('hidden');
    }
  }

  const wasBoosting = sim.player.boostTimer > 0;
  const cleanPass = director.reward(sim.player,sim.agents,elapsed,res.impact!=='none',res.nearMiss);
  if (!wasBoosting && sim.player.boostTimer > 0) sound.playBoost();
  if (cleanPass) replay.mark('Clean pass', 1, elapsed);
  if (cleanPass && !res.nearMiss) showToast('CLEAN PASS · +0.8s BOOST');
  const alert = director.alert(sim.player,elapsed,sim.roadLength,rivals ? rivals.cars.map(c=>c.racer) : peers,session?.room);
  if (alert && toastTimer<=0 && !res.nearMiss) showToast(alert);
  // Near miss
  if (res.nearMiss) {
    nearMisses++;
    const dbl = elapsed - lastNearMissAt < 1.3;
    replay.mark(dbl ? 'Double squeeze' : 'Near miss', dbl ? 4 : 2, elapsed);
    lastNearMissAt = elapsed;
    combo = Math.min(8, combo + 1);
    comboTimer = 4.6;
    const bonusSec = dbl ? 3.0 : 1.5;
    const pts = (dbl ? 300 : 150) * combo;
    if (timed) timeLeft += bonusSec;
    score += pts;
    sound.playChime(1 + combo * 0.08);
    setText(hudCombo, `×${combo}`);
    hudCombo.classList.remove('hidden');
    const reward = timed ? `+${bonusSec.toFixed(1)}s` : `+${pts} pts`;
    showToast(`${dbl ? 'DOUBLE SQUEEZE' : 'NEAR MISS'} ×${combo} · ${reward}`);
  }

  // Speed camera
  if (!speedCamDone && sim.player.s >= TD_SPEED_CAM_S) {
    speedCamDone = true;
    if (kmh <= 105) {
      if (timed) timeLeft += 2.0;
      score += 500;
      sound.playChime(1.25);
      showToast(timed ? 'CLEAN SPEED PASS · +2.0s  +500' : 'CLEAN SPEED PASS · +500 pts');
    } else {
      flash('cam-flash');
      sound.playCameraFlash();
      score += 250;
      showToast(`E-CHALLAN ${Math.round(kmh)} KM/H · OUTLAW +250`);
    }
  }

  const replayCars = rivals ? rivals.cars.map(c=>c.racer) : peers;
  // Impact handling (both roadside scrapes & car crashes cost body % + minimal sparks)
  if (res.impact === 'scrape' || res.impact === 'crash') {
    const dmg = Math.round((res.damagePct || (res.impact === 'crash' ? 20 : 8)) * TD_HANDLING[sim.handling].damage);
    integrity = Math.max(0, integrity - dmg);
    sim.damage = 1 - integrity / 100;
    if (res.impact === 'crash' || integrity <= 0) replay.mark('Impact', 3, elapsed);
    replay.capture(sim,replayCars,elapsed,res.impact === 'crash' || integrity <= 0);
    updateIntegrity();
    flash('scrape-flash');
    if (res.impact === 'crash' || integrity <= 0) sound.playCrash(Math.min(1.25, .35 + dmg / 30), Math.sign(sim.lastSparkEvent?.side ?? 0) * -.45);
    else sound.playScrape();
    combo = 1;
    hudCombo.classList.add('hidden');
    if (integrity <= 0) {
      endRun('crashed');
    } else {
      const label = res.impact === 'crash' ? 'IMPACT' : 'SCRAPE';
      showToast(`${label} -${dmg}% · BODY ${Math.round(integrity)}%`);
    }
  } else {
    if (isLastStep || sim.player.s >= sim.roadLength) replay.capture(sim,replayCars,elapsed);
    if (sim.player.s >= sim.roadLength) {
      sound.playChime(1.4);
      const overshoot = Math.max(0, sim.player.s - sim.roadLength);
      endRun('finished', elapsed - dt * Math.min(1, overshoot / Math.max(.001, sim.player.s - before)));
    } else if (timed && timeLeft <= 0) {
      endRun('timeout');
    }
  }
}

requestAnimationFrame(loop);

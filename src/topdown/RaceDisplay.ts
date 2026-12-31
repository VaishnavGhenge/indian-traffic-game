import { TopDownRenderer } from './TopDownRenderer';
import type { RaceRenderer } from './RaceRenderer';
import type { Drive2DSim } from './Drive2DSim';
import type { Racer } from './LanProtocol';

const choices = {
  compact: 'Compact controls',
  mirror: 'Rear-view mirror',
  map: 'Minimap',
  tower: 'Standings',
  names: 'Driver names',
  score: 'Score',
  ping: 'Online ping',
  messages: 'Race messages',
  signals: 'Horn & dipper',
  line: 'Racing line',
};
type Key = keyof typeof choices;
const keys = Object.keys(choices) as Key[];
const storageKey = 'rush-display-2d-v1';
type Scene = { sim: Drive2DSim; peers: Racer[] } | { live: HTMLCanvasElement };

export function setupRaceDisplay(hud: HTMLElement, renderer: RaceRenderer) {
  const dialog = document.querySelector<HTMLDialogElement>('#display-settings')!;
  const toggles = document.getElementById('display-toggles')!;
  const frame = document.getElementById('preview-frame')!;
  const canvas = frame.querySelector('canvas')!;
  const defaults = () => Object.fromEntries(keys.map(key => [key, true])) as Record<Key, boolean>;
  const prefs = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
    for (const key of keys) if (typeof saved?.[key] === 'boolean') prefs[key] = saved[key];
  } catch { /* Use defaults if storage is unavailable. */ }

  let preview: TopDownRenderer | undefined;
  let scene: Scene | undefined;
  function paint() {
    if (!dialog.open || !scene) return;
    const area = frame.parentElement!;
    const width = window.innerWidth, height = window.innerHeight;
    const scale = Math.min(area.clientWidth / width, area.clientHeight / height);
    frame.style.width = width + 'px';
    frame.style.height = height + 'px';
    frame.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
    if ('live' in scene) return;
    preview ??= new TopDownRenderer(canvas);
    preview.resize();
    preview.setCamera(renderer.cameraMode);
    preview.showMirror = prefs.mirror;
    preview.showNames = prefs.names;
    preview.compactHud = renderer.compactHud;
    preview.render(scene.sim, 0, performance.now(), scene.peers, document.body.classList.contains('touch-active'));
  }
  const observer = new ResizeObserver(paint);
  function apply() {
    for (const key of keys) {
      document.body.classList.toggle('display-' + key, prefs[key]);
      toggles.querySelector<HTMLInputElement>('[data-display="' + key + '"]')!.checked = prefs[key];
    }
    renderer.showNames = prefs.names;
    renderer.racingLine = prefs.line;
    renderer.compactHud = prefs.compact && document.body.classList.contains('touch-active');
    paint();
  }
  function save() {
    apply();
    try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch { /* Session only. */ }
  }
  for (const key of keys) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.display = key;
    input.onchange = () => { prefs[key] = input.checked; save(); };
    label.className = 'ghost-toggle';
    label.append(input, choices[key]);
    toggles.append(label);
  }
  document.getElementById('display-reset')!.onclick = () => { Object.assign(prefs, defaults()); save(); };
  apply();

  // Scale the actual HUD inside an inert frame. Its fixed controls then use the
  // same viewport dimensions, media queries and safe areas as the full race.
  const home = document.createComment('race HUD');
  hud.before(home);
  const canvasHome = document.createComment('live race');
  function open(sample: Scene, status: string) {
    document.getElementById('display-status')!.textContent = status;
    scene = sample;
    // Keep online telemetry and traffic in sync without rendering the race twice.
    if ('live' in sample) {
      sample.live.before(canvasHome);
      canvas.replaceWith(sample.live);
    }
    frame.append(hud);
    hud.classList.remove('hidden');
    dialog.showModal();
    dialog.querySelector('.display-options')!.scrollTop = 0;
    paint();
    observer.observe(frame.parentElement!);
    window.addEventListener('resize', paint);
  }
  function close() {
    if (!dialog.open) return;
    dialog.close();
    observer.disconnect();
    window.removeEventListener('resize', paint);
    if (scene && 'live' in scene) {
      scene.live.replaceWith(canvas);
      canvasHome.replaceWith(scene.live);
    }
    home.after(hud);
    scene = preview = undefined;
    canvas.width = canvas.height = 1;
  }
  return { dialog, open, close, apply, prefs };
}

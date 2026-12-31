import type { PhotoFinish } from './Highlights';
import type { Racer } from './LanProtocol';
import type { TopDownSim } from './TopDownSim';
import { TopDownRenderer } from './TopDownRenderer';
import { GLRaceRenderer } from './gl/GLRaceRenderer';

/** What the game loop needs from a renderer. Both the 3D (GPU) and Canvas renderers provide it. */
export interface RaceRenderer {
  opening: number;
  finishAt: number;
  replaying: boolean;
  showNames: boolean;
  showMirror: boolean;
  /** The circuit's racing line and start lights; only the 3D renderer draws the circuit. */
  racingLine?: boolean;
  startLights?: number;
  compactHud: boolean;
  steadyCamera: boolean;
  skipAdapt?: boolean;
  cameraMode: 'chase' | 'fpv';
  toggleCamera(): 'chase' | 'fpv';
  setCamera(mode: 'chase' | 'fpv'): 'chase' | 'fpv';
  setSpectateTarget(number: number | null): void;
  resize(): void;
  render(sim: TopDownSim, dt: number, nowMs: number, peers?: Racer[], touchRace?: boolean): void;
  renderPhoto(photo: PhotoFinish, ms: number): void;
}

export type RendererChoice = 'webgl' | 'canvas';
const STORAGE_KEY = 'rush-renderer';

/** The player's saved graphics choice; `?renderer=` in the URL overrides it for one visit. */
export function preferredRenderer(): RendererChoice {
  let choice: string | null = null;
  try { choice = new URLSearchParams(location.search).get('renderer'); } catch { /* No location in tests. */ }
  try { choice ??= localStorage.getItem(STORAGE_KEY); } catch { /* Storage blocked: use the default. */ }
  return choice === 'canvas' ? 'canvas' : 'webgl';
}

export function saveRendererChoice(choice: RendererChoice) {
  try { localStorage.setItem(STORAGE_KEY, choice); } catch { /* Session only. */ }
}

/**
 * Which renderer is actually drawing: 3D can be chosen but unavailable. The GPU
 * renderer starts asynchronously, so this can turn from 'webgl' to 'canvas'
 * shortly after startup if neither WebGPU nor WebGL 2 comes up.
 */
export function activeRenderer(renderer: RaceRenderer): RendererChoice {
  return renderer instanceof GLRaceRenderer && renderer.gpuActive ? 'webgl' : 'canvas';
}

/**
 * The 3D renderer (WebGPU, or WebGL 2 where WebGPU is missing) unless the player
 * picked the 80s arcade (Canvas 2D) one. Canvas is also the fallback when
 * neither GPU API is available. The 'webgl' choice name predates WebGPU and is
 * kept so saved settings and `?renderer=webgl` links still work.
 */
export function createRaceRenderer(canvas: HTMLCanvasElement): RaceRenderer {
  if (preferredRenderer() === 'webgl' && GLRaceRenderer.supported()) {
    try {
      return new GLRaceRenderer(canvas);
    } catch (error) {
      console.warn('WebGL renderer unavailable, using Canvas 2D.', error);
    }
  }
  return new TopDownRenderer(canvas);
}

import type { PhotoFinish } from './Highlights';
import type { Racer } from './LanProtocol';
import type { TopDownSim } from './TopDownSim';
import { TopDownRenderer } from './TopDownRenderer';
import { GLRaceRenderer } from './gl/GLRaceRenderer';

/** What the game loop needs from a renderer. Both the WebGL and Canvas renderers provide it. */
export interface RaceRenderer {
  opening: number;
  finishAt: number;
  replaying: boolean;
  showNames: boolean;
  showMirror: boolean;
  compactHud: boolean;
  steadyCamera: boolean;
  cameraMode: 'chase' | 'fpv';
  toggleCamera(): 'chase' | 'fpv';
  setCamera(mode: 'chase' | 'fpv'): 'chase' | 'fpv';
  setSpectateTarget(number: number | null): void;
  resize(): void;
  render(sim: TopDownSim, dt: number, nowMs: number, peers?: Racer[], touchRace?: boolean): void;
  renderPhoto(photo: PhotoFinish, ms: number): void;
}

export type RendererChoice = 'webgl' | 'canvas';

/**
 * WebGL by default. `?renderer=canvas` forces the Canvas 2D renderer, and it
 * is also the automatic fallback on browsers without WebGL 2.
 */
export function createRaceRenderer(canvas: HTMLCanvasElement): RaceRenderer {
  let forced: string | null = null;
  try { forced = new URLSearchParams(location.search).get('renderer'); } catch { /* No location in tests. */ }
  if (forced !== 'canvas' && GLRaceRenderer.supported()) {
    try {
      return new GLRaceRenderer(canvas);
    } catch (error) {
      console.warn('WebGL renderer unavailable, using Canvas 2D.', error);
    }
  }
  return new TopDownRenderer(canvas);
}

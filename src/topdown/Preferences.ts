import { courses, skies, type Course, type Sky } from './Courses';
import {
  TD_DIFFICULTIES,
  TD_HANDLING,
  TD_PLAYER_SPECS,
  type TDDifficulty,
  type TDHandling,
  type TDPlayerRideId,
} from './TopDownTypes';

export type Weather3D = 'day' | 'sunset' | 'rain';
export type Camera2D = 'chase' | 'fpv';
export type Camera3D = 'chase' | 'hood' | 'cockpit';

export interface SavedChoices {
  course?: Course;
  sky?: Sky;
  event?: 'solo' | 'race';
  difficulty?: TDDifficulty;
  handling?: TDHandling;
  ride?: TDPlayerRideId;
  soloCar?: string;
  ghost?: boolean;
  autoGas?: boolean;
  weather3d?: Weather3D;
  camera2d?: Camera2D;
  camera3d?: Camera3D;
}

const STORAGE_KEY = 'rush-last-choices-v1';

function hasOwn(obj: object, key: unknown): key is string {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

export function loadChoices(): SavedChoices {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: SavedChoices = {};
    if (hasOwn(courses, parsed.course)) out.course = parsed.course as Course;
    if (hasOwn(skies, parsed.sky)) out.sky = parsed.sky as Sky;
    if (parsed.event === 'solo' || parsed.event === 'race') out.event = parsed.event;
    if (hasOwn(TD_DIFFICULTIES, parsed.difficulty)) out.difficulty = parsed.difficulty as TDDifficulty;
    if (hasOwn(TD_HANDLING, parsed.handling)) out.handling = parsed.handling as TDHandling;
    if (hasOwn(TD_PLAYER_SPECS, parsed.ride)) out.ride = parsed.ride as TDPlayerRideId;
    if (typeof parsed.soloCar === 'string' && parsed.soloCar.length > 0) out.soloCar = parsed.soloCar;
    if (typeof parsed.ghost === 'boolean') out.ghost = parsed.ghost;
    if (typeof parsed.autoGas === 'boolean') out.autoGas = parsed.autoGas;
    if (parsed.weather3d === 'day' || parsed.weather3d === 'sunset' || parsed.weather3d === 'rain') {
      out.weather3d = parsed.weather3d;
    }
    if (parsed.camera2d === 'chase' || parsed.camera2d === 'fpv') out.camera2d = parsed.camera2d;
    if (parsed.camera3d === 'chase' || parsed.camera3d === 'hood' || parsed.camera3d === 'cockpit') {
      out.camera3d = parsed.camera3d;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveChoices(patch: Partial<SavedChoices>): void {
  try {
    const next: SavedChoices = { ...loadChoices(), ...patch };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Session only when storage is unavailable
  }
}

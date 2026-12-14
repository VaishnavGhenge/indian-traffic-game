import { FORWARD_LANE_OFFSETS, LANE_WIDTH, MEDIAN_HALF_WIDTH } from '../types';

export const OUTER_ASPHALT_OFFSET = MEDIAN_HALF_WIDTH + LANE_WIDTH * 3 + 2.2;
export const OUTER_RAIL_OFFSET = OUTER_ASPHALT_OFFSET + 0.15;
export const SERVICE_LANE_OFFSET = -(OUTER_ASPHALT_OFFSET + 4.3); // Center of Left NH-48 Service Road (-19.2m)
export const SERVICE_OUTER_CURB = -(OUTER_ASPHALT_OFFSET + 8.35); // Outer left wall of service road (-23.25m)
export const MULA_BRIDGE_START = 560;
export const MULA_BRIDGE_END = 760;
export const PULL_OFF_START = 1710;
export const PULL_OFF_END = 1810;

// 5 open Wakad -> Baner slip-ramp openings so BOTH player cars & service-road traffic can enter/exit NH-48!
export const SERVICE_MERGE_ZONES: ReadonlyArray<{ start: number; end: number; label: string }> = [
  { start: 190, end: 355, label: 'Flyover Entry' },
  { start: 445, end: 548, label: 'River Bridge Merge' },
  { start: 1040, end: 1215, label: 'Stadium Entry' },
  { start: 2080, end: 2260, label: 'Market Junction Entry' },
  { start: 2850, end: 3080, label: 'City Gate Re-Entry' },
];

export function isInServiceMergeZone(s: number): boolean {
  for (let i = 0; i < SERVICE_MERGE_ZONES.length; i++) {
    const z = SERVICE_MERGE_ZONES[i];
    if (s >= z.start && s <= z.end) return true;
  }
  return false;
}

export function isServiceRoadAvailable(s: number): boolean {
  return s < MULA_BRIDGE_START - 14 || s > MULA_BRIDGE_END + 14;
}

// PMRDA Pune Metro Line 3 barricade squeeze closing Lane 2 along Balewadi stretch
export const ROADWORK_START_S = 1320;
export const ROADWORK_END_S = 1460;
export const ROADWORK_TAPER_LENGTH = 26;
export const CLOSED_LANE = 2;
const CLOSED_LANE_EDGE = FORWARD_LANE_OFFSETS[CLOSED_LANE] - LANE_WIDTH / 2 + 0.1;

export function leftRailOffset(s: number): number {
  const taper = Math.max(0, Math.min(1, (s - PULL_OFF_START) / 17, (PULL_OFF_END - s) / 17));
  return -OUTER_RAIL_OFFSET - taper * 2.8;
}

export function roadworkConeOffset(s: number): number {
  const t = Math.max(0, Math.min(1, (s - ROADWORK_START_S) / ROADWORK_TAPER_LENGTH));
  return -MEDIAN_HALF_WIDTH - 0.35 + t * (CLOSED_LANE_EDGE + MEDIAN_HALF_WIDTH + 0.35);
}

export function roadworkClearance(s: number, halfLength: number): number | undefined {
  if (s + halfLength < ROADWORK_START_S || s - halfLength > ROADWORK_END_S) return;
  return roadworkConeOffset(s + halfLength) - 0.24;
}

export type RoadworkPropKind = 'cone' | 'barrier';

/** Cones along the lane 2 closure and the barriers inside it, cones first. Shared by the sim and the renderer. */
export function roadworkPropLayout(): Array<{ kind: RoadworkPropKind; s: number; lat: number }> {
  const out: Array<{ kind: RoadworkPropKind; s: number; lat: number }> = [];
  for (let i = 0; i < 8; i++) {
    const s = ROADWORK_START_S + (i / 7) * ROADWORK_TAPER_LENGTH;
    out.push({ kind: 'cone', s, lat: roadworkConeOffset(s) });
  }
  for (let s = ROADWORK_START_S + 28; s <= ROADWORK_END_S; s += 9) {
    out.push({ kind: 'cone', s, lat: roadworkConeOffset(s) });
  }
  for (const s of [ROADWORK_START_S + 26, ROADWORK_START_S + 56, ROADWORK_START_S + 86]) {
    out.push({ kind: 'barrier', s, lat: FORWARD_LANE_OFFSETS[CLOSED_LANE] });
  }
  return out;
}

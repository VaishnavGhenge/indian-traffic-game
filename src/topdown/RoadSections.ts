import type { Course } from './Courses';

export type Section = { kind: 'tunnel' | 'flyover' | 'hairpin'; start: number; end: number; inset: number; direction?: 1 | -1 };
const switchbacks = [
  { kind: 'hairpin', start: 1680, end: 1880, inset: 1.05, direction: 1 },
  { kind: 'hairpin', start: 1950, end: 2150, inset: 1.05, direction: -1 },
  { kind: 'hairpin', start: 2220, end: 2420, inset: 1.05, direction: 1 },
] as const;
export const sections: Record<Course, Section[]> = {
  city: [
    { kind: 'flyover', start: 1550, end: 1920, inset: 1.2 },
    { kind: 'tunnel', start: 2450, end: 2660, inset: 1.5 },
  ],
  hills: [
    { kind: 'tunnel', start: 810, end: 1010, inset: 1.5 },
    ...switchbacks,
  ],
  coast: [
    { kind: 'flyover', start: 825, end: 1030, inset: .9 },
    { kind: 'tunnel', start: 2540, end: 2780, inset: 1.2 },
    { kind: 'flyover', start: 3150, end: 3510, inset: 1.35 },
  ],
};

function ease(t: number) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

// The median stays fixed. The three lanes narrow together before each portal.
export function insetAt(course: Course, s: number) {
  let inset = 0;
  for (const z of sections[course]) {
    const edge = Math.min(s - z.start, z.end - s);
    if (edge > -55) inset = Math.max(inset, z.inset * ease((edge + 55) / 55));
  }
  return inset;
}

export function deckHeight(course: Course, s: number) {
  for (const z of sections[course]) {
    if (z.kind === 'flyover' && s > z.start && s < z.end)
      return 5.2 * ease(Math.min(s - z.start, z.end - s) / 96);
  }
  return 0;
}

// A hairpin cannot be expressed as x(distance) on a straight axis. Integrate
// the road heading in the moving camera frame instead. 20 m entry/exit
// transitions and 160 m at constant curvature turn through 162 degrees.
export const firstHairpin = switchbacks[0].start;
export const lastHairpin = switchbacks[switchbacks.length - 1].end;
const k = .9 * Math.PI / 180;
export function hairpinCurvature(course: Course, s: number) {
  if (course !== 'hills') return 0;
  for (const z of switchbacks) {
    if (s >= z.start && s <= z.end)
      return z.direction * k * Math.min(1, (s - z.start) / 20, (z.end - s) / 20);
  }
  return 0;
}

export function cornerSpeed(course: Course, s: number, wet: boolean) {
  return course === 'hills' && switchbacks.some(z => s > z.start - 80 && s < z.end)
    ? (wet ? 16 : 20) : Infinity;
}

export function turnProfile(s: number) {
  let heading = 0, offset = 0;
  for (const z of switchbacks) {
    const d = s - z.start;
    if (d <= 0) break;
    const rate = k * z.direction;
    if (d >= 200) {
      heading += 180 * rate;
      offset += 180 * rate * (d - 100);
      continue;
    }
    const t = Math.min(d, 200-d);
    const h = t < 20 ? t*t/40 : t-10;
    const x = t < 20 ? t*t*t/120 : (t-10)**2/2 + 100/6;
    heading += rate * (d <= 100 ? h : 180-h);
    offset += rate * (d <= 100 ? x : x+180*(d-100));
  }
  return { heading, offset };
}

export function mapOffset(s: number) {
  for (const z of switchbacks) {
    if (s > z.start && s < z.end) return -z.direction * 64 * Math.sin(Math.PI*(s-z.start)/200);
  }
  return 0;
}

export const incidents = ['','BREAKDOWN','CRASH','ROADWORKS'] as const;

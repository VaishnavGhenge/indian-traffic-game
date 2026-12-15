import type { Course } from './Courses';

export type Section = { kind: 'tunnel' | 'flyover' | 'hairpin'; start: number; end: number; inset: number };
export const sections: Record<Course, Section[]> = {
  city: [
    { kind: 'flyover', start: 1550, end: 1920, inset: 1.2 },
    { kind: 'tunnel', start: 2450, end: 2660, inset: 1.5 },
  ],
  hills: [
    { kind: 'tunnel', start: 810, end: 1010, inset: 1.5 },
    { kind: 'hairpin', start: 1680, end: 1880, inset: 1.05 },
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
  for (const z of sections[course]) {
    const edge = Math.min(s - z.start, z.end - s);
    if (edge > -55) return z.inset * ease((edge + 55) / 55);
  }
  return 0;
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
const hairpin = sections.hills[1];
const k = .9 * Math.PI / 180;
export function hairpinCurvature(course: Course, s: number) {
  if (course !== 'hills') return 0;
  return k * Math.max(0, Math.min(1, (s - hairpin.start) / 20, (hairpin.end - s) / 20));
}

export function turnProfile(s: number) {
  const d = s - hairpin.start;
  if (d <= 0) return { heading: 0, offset: 0 };
  if (d >= 200) return { heading: 180*k, offset: 180*k*(d-100) };
  const t = Math.min(d, 200-d);
  const h = t < 20 ? t*t/40 : t-10;
  const x = t < 20 ? t*t*t/120 : (t-10)**2/2 + 100/6;
  return d <= 100 ? { heading:k*h, offset:k*x } :
    { heading:k*(180-h), offset:k*(x+180*(d-100)) };
}

// The vertical axis of the strip map is distance, so trace the horizontal
// excursion of the switchback while preserving each driver's race progress.
export function mapOffset(s: number) {
  const d = s - hairpin.start;
  return d <= 0 || d >= 200 ? 0 : -64 * Math.sin(Math.PI*d/200);
}

export const incidents = ['','BREAKDOWN','CRASH','ROADWORKS'] as const;

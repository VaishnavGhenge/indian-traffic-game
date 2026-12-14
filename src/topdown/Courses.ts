import { tdRoadCenterX, TD_ROAD_LENGTH } from './TopDownTypes';

export const courses = {
  city: { code: 'TR 01', work: 'Metro Line 3 Works', landmark: 'Market Junction', name: 'City Gate', length: TD_ROAD_LENGTH, detail: 'River bridge · Metro works · Market junction', x: tdRoadCenterX },
  hills: { code: 'TR 02', work: 'Slope repairs', landmark: 'Summit Bend', name: 'Hill Pass', length: 2600, detail: 'Tight S-bends · Short sprint',
    x: (s: number) => 13 * Math.sin(s / 68) + 5 * Math.sin(s / 40) },
  coast: { code: 'TR 03', work: 'Seawall repairs', landmark: 'Ferry Junction', name: 'Harbour Road', length: 4200, detail: 'Sweeping bends · Long expressway',
    x: (s: number) => 37 * Math.sin(s / 195) - 14 * Math.sin(s / 103) },
};
export type Course = keyof typeof courses;
export const skies = { clear: 'Daylight', rain: 'Monsoon', night: 'Night', storm: 'Night rain' };
export type Sky = keyof typeof skies;
export const wet = (sky: Sky) => sky === 'rain' || sky === 'storm';
export const dark = (sky: Sky) => sky === 'night' || sky === 'storm';
export const isCourse = (value: unknown): value is Course => typeof value === 'string' && Object.hasOwn(courses, value);
export const isSky = (value: unknown): value is Sky => typeof value === 'string' && Object.hasOwn(skies, value);

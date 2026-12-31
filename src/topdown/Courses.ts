import { LAPS, raceLength } from './Circuit';
import { roadBends, tdRoadCenterX, TD_ROAD_LENGTH } from './TopDownTypes';

export const courses = {
  city: { code: 'TR 01', work: 'Metro Line 3 Works', landmark: 'Market Junction', name: 'City Gate', length: TD_ROAD_LENGTH, detail: 'River bridge · Flyover · City tunnel', x: (s: number) => tdRoadCenterX(s, TD_ROAD_LENGTH) },
  hills: { code: 'TR 02', work: 'Slope repairs', landmark: 'Summit Bend', name: 'Hill Pass', length: 2600, detail: 'Mountain tunnel · 3 hairpins',
    x: roadBends([
      [100,0],[255,-42],[405,6],[565,-44],[735,14],[950,99],[1090,54],[1240,98],
      [1430,38],[1630,82],[2440,82],[2580,48],
    ]) },
  coast: { code: 'TR 03', work: 'Seawall repairs', landmark: 'Ferry Junction', name: 'Harbour Road', length: 4200, detail: 'Twin flyovers · Harbour tunnel',
    x: roadBends([
      [100,0],[405,101],[790,-39],[1030,30],[1190,-3],[1430,69],[1710,2],[2050,125],
      [2270,59],[2450,102],[2730,18],[3080,138],[3310,64],[3500,106],
      [3650,73],[3890,142],[4120,81],
    ]) },
  // The lap bends through its curvature alone (see hairpinCurvature), so x stays 0.
  circuit: { code: 'GP', work: '', landmark: '', name: 'Buddh Circuit', length: raceLength(LAPS), detail: '16 turns · 1 km back straight · No traffic', x: (_s: number) => 0 },
};
export type Course = keyof typeof courses;
export const skies = { clear: 'Daylight', rain: 'Monsoon', night: 'Night', storm: 'Night rain' };
export type Sky = keyof typeof skies;
export const wet = (sky: Sky) => sky === 'rain' || sky === 'storm';
export const dark = (sky: Sky) => sky === 'night' || sky === 'storm';
export const isCourse = (value: unknown): value is Course => typeof value === 'string' && Object.hasOwn(courses, value);
export const isSky = (value: unknown): value is Sky => typeof value === 'string' && Object.hasOwn(skies, value);

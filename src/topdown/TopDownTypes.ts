export type TDVehicleKind =
  | 'swift'
  | 'fortuner'
  | 'creta'
  | 'i20'
  | 'nano'
  | 'auto'
  | 'pulsar'
  | 'splendor'
  | 'activa'
  | 'pmpml_bus'
  | 'shivneri_bus'
  | 'tata_truck'
  | 'cement_mixer';

export type TDPlayerRideId = 'swift' | 'fortuner' | 'creta' | 'i20' | 'pulsar';
export type TDDifficulty = 'light' | 'moderate' | 'heavy';
export type TDGameState = 'menu' | 'playing' | 'finished' | 'crashed';

export interface TDPersonality {
  /** Preferred lane indices (0=slow, 1=mid, 2=fast) */
  preferredLanes: readonly number[];
  /** Following time headway in seconds (lower = closer tailgating) */
  headway: number;
  /** Longitudinal acceleration (m/s^2) */
  accel: number;
  /** Braking deceleration (m/s^2) */
  brake: number;
  /** Peak lateral cornering accel during lane change (m/s^2) */
  maxLat: number;
  /** Blinker warning time before steering into new lane (sec) */
  signalSec: number;
  /** Base cooldown between lane-change decisions (sec) */
  laneCooldown: number;
  /** Probability [0..1] of yielding left when player honks or flashes dipper */
  yieldToHorn: number;
  /** Subtle in-lane lateral drift amplitude in meters (0 = laser straight) */
  laneWander: number;
  /** Proactive overtaking when ahead is slower than baseSpeed - threshold (m/s) */
  overtakeTriggerMs: number;
  /** Probability [0..1] of actually remembering to use an indicator before changing lanes! */
  blinkerChance: number;
  /** Persistent off-center lane-line straddling bias (m) — classic Pune driving */
  laneStraddle: number;
  /** Slows briefly near Pune bus stops / slip-ramps (PMPML buses & autos) */
  curbStopper?: boolean;
  /** Likes lane-splitting gaps aggressively (Pulsar) vs cautiously (Activa/Splendor) */
  splitAggression?: number;
}

export const TD_PERSONALITIES: Record<TDVehicleKind, TDPersonality> = {
  // Zippy everyday Pune commuter: nimble, polite to dipper/horn, usually signals
  swift: {
    preferredLanes: [1, 2], headway: 0.56, accel: 3.4, brake: 8.2, maxLat: 7.2,
    signalSec: 0.48, laneCooldown: 2.0, yieldToHorn: 0.85, laneWander: 0.08, overtakeTriggerMs: 2.8,
    blinkerChance: 0.65, laneStraddle: 0.14,
  },
  // Fast-lane king: hugs Lane 2, tailgates, rarely yields to horns, often cuts without blinking
  fortuner: {
    preferredLanes: [2, 1], headway: 0.36, accel: 4.4, brake: 8.2, maxLat: 6.8,
    signalSec: 0.28, laneCooldown: 1.4, yieldToHorn: 0.2, laneWander: 0.05, overtakeTriggerMs: 1.8,
    blinkerChance: 0.35, laneStraddle: 0.18,
  },
  // Impatient urban SUV: actively hunts open lanes (including undertaking left!), skips blinker half the time
  creta: {
    preferredLanes: [1, 2], headway: 0.44, accel: 3.9, brake: 8.2, maxLat: 7.0,
    signalSec: 0.36, laneCooldown: 1.6, yieldToHorn: 0.5, laneWander: 0.08, overtakeTriggerMs: 2.1,
    blinkerChance: 0.48, laneStraddle: 0.16,
  },
  // Sporty highway weaver: fast acceleration, undertakes & weaves eagerly, rarely blinks
  i20: {
    preferredLanes: [2, 1], headway: 0.35, accel: 5.1, brake: 9.2, maxLat: 8.4,
    signalSec: 0.24, laneCooldown: 1.15, yieldToHorn: 0.35, laneWander: 0.04, overtakeTriggerMs: 1.5,
    blinkerChance: 0.3, laneStraddle: 0.12,
  },
  // Cautious left-lane drifter: wide gap, slow accel, wanders & straddles lane lines, yields fast on horn
  nano: {
    preferredLanes: [0, 1], headway: 0.92, accel: 1.9, brake: 7.4, maxLat: 5.8,
    signalSec: 0.8, laneCooldown: 3.4, yieldToHorn: 0.95, laneWander: 0.24, overtakeTriggerMs: 5.0,
    blinkerChance: 0.72, laneStraddle: 0.38,
  },
  // Classic Pune Auto Rickshaw: snappy no-blinker darts, straddles lines, dips onto shoulder, stops abruptly at slip-ramps
  auto: {
    preferredLanes: [0], headway: 0.38, accel: 3.3, brake: 8.8, maxLat: 8.8,
    signalSec: 0.14, laneCooldown: 1.35, yieldToHorn: 0.72, laneWander: 0.28, overtakeTriggerMs: 2.0,
    blinkerChance: 0.22, laneStraddle: 0.44, curbStopper: true,
  },
  // Bajaj Pulsar: aggressive no-blinker lane-splitter, tight gaps, fast flicks left or right
  pulsar: {
    preferredLanes: [1, 2], headway: 0.15, accel: 5.3, brake: 9.2, maxLat: 10.8,
    signalSec: 0.08, laneCooldown: 0.5, yieldToHorn: 0.3, laneWander: 0.08, overtakeTriggerMs: 1.0,
    blinkerChance: 0.25, laneStraddle: 0.18, splitAggression: 1.0,
  },
  // Hero Splendor: steady commuter bike, rides shoulder & split-01, forgets indicator often
  splendor: {
    preferredLanes: [0, 1], headway: 0.25, accel: 3.6, brake: 8.2, maxLat: 8.8,
    signalSec: 0.18, laneCooldown: 1.05, yieldToHorn: 0.68, laneWander: 0.16, overtakeTriggerMs: 2.1,
    blinkerChance: 0.32, laneStraddle: 0.26, splitAggression: 0.55,
  },
  // Honda Activa: shoulder & wrong-side service-road drifter, wanders in-lane, rarely signals
  activa: {
    preferredLanes: [0], headway: 0.26, accel: 3.1, brake: 8.0, maxLat: 8.4,
    signalSec: 0.14, laneCooldown: 1.15, yieldToHorn: 0.6, laneWander: 0.32, overtakeTriggerMs: 2.2,
    blinkerChance: 0.18, laneStraddle: 0.38, splitAggression: 0.48,
  },
  // PMPML Bus: unstoppable red/green giant, ignores horns, cuts across for bus stops creating traffic waves
  pmpml_bus: {
    preferredLanes: [0, 1], headway: 1.0, accel: 1.55, brake: 6.4, maxLat: 3.5,
    signalSec: 0.72, laneCooldown: 3.8, yieldToHorn: 0.0, laneWander: 0.12, overtakeTriggerMs: 3.8,
    blinkerChance: 0.45, laneStraddle: 0.28, curbStopper: true,
  },
  // Shivneri Volvo: expressway clipper in mid/fast lanes, ignores horns, decisive overtakes
  shivneri_bus: {
    preferredLanes: [1, 2], headway: 0.82, accel: 2.2, brake: 6.8, maxLat: 4.2,
    signalSec: 0.62, laneCooldown: 3.0, yieldToHorn: 0.05, laneWander: 0.06, overtakeTriggerMs: 2.8,
    blinkerChance: 0.68, laneStraddle: 0.12,
  },
  // Tata Cargo Truck: slow heavy crawler, ignores horns, straddles lines & occasional slow "elephant race" into Lane 1
  tata_truck: {
    preferredLanes: [0, 1], headway: 1.15, accel: 1.35, brake: 5.8, maxLat: 3.2,
    signalSec: 0.95, laneCooldown: 4.5, yieldToHorn: 0.0, laneWander: 0.1, overtakeTriggerMs: 3.2,
    blinkerChance: 0.38, laneStraddle: 0.36,
  },
  // Concrete Mixer: heaviest slow crawler, hugs Lane 0, never yields
  cement_mixer: {
    preferredLanes: [0], headway: 1.32, accel: 1.15, brake: 5.4, maxLat: 2.8,
    signalSec: 1.1, laneCooldown: 5.5, yieldToHorn: 0.0, laneWander: 0.08, overtakeTriggerMs: 4.8,
    blinkerChance: 0.35, laneStraddle: 0.3,
  },
};

export interface TDVehicleSpec {
  kind: TDVehicleKind;
  name: string;
  length: number; // meters
  width: number;  // meters
  height: number; // 2.5D roof parallax height in meters
  wheelbase: number;
  isTwoWheeler: boolean;
  isHeavy: boolean;
  minSpeedKmh: number;
  maxSpeedKmh: number;
  colors: string[];
}

export const TD_VEHICLE_SPECS: Record<TDVehicleKind, TDVehicleSpec> = {
  swift: {
    kind: 'swift', name: 'Maruti Swift', length: 3.9, width: 1.76, height: 1.5, wheelbase: 2.45,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 62, maxSpeedKmh: 96,
    colors: ['#dce3ea', '#b8c3ce', '#a82028', '#224578', '#424b57'],
  },
  fortuner: {
    kind: 'fortuner', name: 'Toyota Fortuner', length: 4.82, width: 1.94, height: 1.88, wheelbase: 2.75,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 76, maxSpeedKmh: 112,
    colors: ['#f4f7fa', '#1e242c', '#98a4b0', '#3d4854'],
  },
  creta: {
    kind: 'creta', name: 'Hyundai Creta', length: 4.35, width: 1.84, height: 1.66, wheelbase: 2.61,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 68, maxSpeedKmh: 102,
    colors: ['#1b3b66', '#eef2f6', '#56606b', '#8d242a'],
  },
  i20: {
    kind: 'i20', name: 'Hyundai i20 WRC', length: 4.12, width: 1.86, height: 1.48, wheelbase: 2.57,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 88, maxSpeedKmh: 128,
    colors: ['#58a6d8'],
  },
  nano: {
    kind: 'nano', name: 'Tata Nano', length: 3.12, width: 1.56, height: 1.58, wheelbase: 2.2,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 52, maxSpeedKmh: 78,
    colors: ['#eab308', '#3b82f6', '#ef4444', '#e2e8f0', '#22c55e'],
  },
  auto: {
    kind: 'auto', name: 'Auto Rickshaw', length: 2.65, width: 1.32, height: 1.72, wheelbase: 1.95,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 38, maxSpeedKmh: 54,
    colors: ['#facc15'],
  },
  pulsar: {
    kind: 'pulsar', name: 'Bajaj Pulsar', length: 2.08, width: 0.74, height: 1.32, wheelbase: 1.35,
    isTwoWheeler: true, isHeavy: false, minSpeedKmh: 68, maxSpeedKmh: 108,
    colors: ['#18181b', '#b91c1c', '#1d4ed8', '#334155'],
  },
  splendor: {
    kind: 'splendor', name: 'Hero Splendor', length: 2.0, width: 0.72, height: 1.28, wheelbase: 1.28,
    isTwoWheeler: true, isHeavy: false, minSpeedKmh: 54, maxSpeedKmh: 82,
    colors: ['#1f2937', '#7f1d1d', '#374151'],
  },
  activa: {
    kind: 'activa', name: 'Honda Activa', length: 1.86, width: 0.72, height: 1.25, wheelbase: 1.26,
    isTwoWheeler: true, isHeavy: false, minSpeedKmh: 46, maxSpeedKmh: 72,
    colors: ['#e2e8f0', '#475569', '#991b1b', '#1e3a8a', '#d97706'],
  },
  pmpml_bus: {
    kind: 'pmpml_bus', name: 'PMPML Bus', length: 10.6, width: 2.52, height: 3.15, wheelbase: 5.4,
    isTwoWheeler: false, isHeavy: true, minSpeedKmh: 44, maxSpeedKmh: 66,
    colors: ['#dc2626', '#16a34a'], // Iconic Pune red/green PMPML buses
  },
  shivneri_bus: {
    kind: 'shivneri_bus', name: 'Shivneri Volvo', length: 11.8, width: 2.56, height: 3.45, wheelbase: 6.1,
    isTwoWheeler: false, isHeavy: true, minSpeedKmh: 62, maxSpeedKmh: 86,
    colors: ['#f1f5f9'],
  },
  tata_truck: {
    kind: 'tata_truck', name: 'Tata Cargo Truck', length: 7.4, width: 2.42, height: 3.25, wheelbase: 4.2,
    isTwoWheeler: false, isHeavy: true, minSpeedKmh: 44, maxSpeedKmh: 64,
    colors: ['#c2410c', '#1e40af', '#15803d', '#991b1b'],
  },
  cement_mixer: {
    kind: 'cement_mixer', name: 'Concrete Mixer', length: 8.1, width: 2.52, height: 3.4, wheelbase: 4.4,
    isTwoWheeler: false, isHeavy: true, minSpeedKmh: 40, maxSpeedKmh: 56,
    colors: ['#ea580c'],
  },
};

export type TDDrivetrain = 'fwd' | 'rwd' | 'awd' | 'bike';
export type TDSoundProfile = 'petrol' | 'diesel' | 'rally' | 'bike';

export interface TDPlayerSpec {
  id: TDPlayerRideId;
  kind: TDVehicleKind;
  name: string;
  paint: string;
  drivetrain: TDDrivetrain;
  soundProfile: TDSoundProfile;
  massKg: number;
  maxSpeedKmh: number;
  /** Peak wheel acceleration in 1st gear (m/s^2) */
  engineAccel: number;
  /** Realistic peak braking deceleration (m/s^2, ~0.9G - 1.25G) */
  brakeDecel: number;
  /** Peak lateral tire friction coefficient (mu) */
  tireGrip: number;
  /** Front / rear cornering stiffness (controls understeer vs oversteer) */
  frontStiffness: number;
  rearStiffness: number;
  /** Aerodynamic drag factor */
  aeroDrag: number;
  /** Visual 2.5D body roll sensitivity (higher = softer SUV suspension) */
  rollFactor: number;
  /** Gear upshift speeds in km/h */
  gearTopKmh: readonly number[];
  wheelbase: number;
}

export const TD_PLAYER_SPECS: Record<TDPlayerRideId, TDPlayerSpec> = {
  swift: {
    id: 'swift', kind: 'swift', name: 'Swift', paint: '#dce4ec',
    drivetrain: 'fwd', soundProfile: 'petrol', massKg: 920,
    maxSpeedKmh: 164, engineAccel: 6.4, brakeDecel: 10.6,
    tireGrip: 1.06, frontStiffness: 6.4, rearStiffness: 7.2,
    aeroDrag: 0.00082, rollFactor: 0.72,
    gearTopKmh: [42, 78, 114, 144, 164], wheelbase: 2.45,
  },
  fortuner: {
    id: 'fortuner', kind: 'fortuner', name: 'Fortuner', paint: '#f5f8fb',
    drivetrain: 'rwd', soundProfile: 'diesel', massKg: 2130,
    maxSpeedKmh: 180, engineAccel: 6.8, brakeDecel: 9.2,
    tireGrip: 0.96, frontStiffness: 5.5, rearStiffness: 5.8,
    aeroDrag: 0.00092, rollFactor: 1.25,
    gearTopKmh: [40, 74, 110, 142, 166, 180], wheelbase: 2.75,
  },
  creta: {
    id: 'creta', kind: 'creta', name: 'Creta', paint: '#1f4477',
    drivetrain: 'fwd', soundProfile: 'petrol', massKg: 1310,
    maxSpeedKmh: 174, engineAccel: 6.6, brakeDecel: 10.2,
    tireGrip: 1.04, frontStiffness: 6.1, rearStiffness: 6.9,
    aeroDrag: 0.00086, rollFactor: 0.92,
    gearTopKmh: [44, 80, 118, 150, 174], wheelbase: 2.61,
  },
  i20: {
    id: 'i20', kind: 'i20', name: 'i20 WRC', paint: '#58a6d8',
    drivetrain: 'awd', soundProfile: 'rally', massKg: 1190,
    maxSpeedKmh: 210, engineAccel: 9.4, brakeDecel: 12.8,
    tireGrip: 1.28, frontStiffness: 8.2, rearStiffness: 7.9,
    aeroDrag: 0.00072, rollFactor: 0.42,
    gearTopKmh: [52, 92, 130, 165, 192, 210], wheelbase: 2.57,
  },
  pulsar: {
    id: 'pulsar', kind: 'pulsar', name: 'Pulsar 220', paint: '#dc2626',
    drivetrain: 'bike', soundProfile: 'bike', massKg: 235,
    maxSpeedKmh: 162, engineAccel: 8.4, brakeDecel: 10.4,
    tireGrip: 1.14, frontStiffness: 7.5, rearStiffness: 7.5,
    aeroDrag: 0.00105, rollFactor: 1.0,
    gearTopKmh: [38, 68, 98, 128, 162], wheelbase: 1.35,
  },
};

export interface TDDifficultyCfg {
  label: string;
  timeLimitSec: number;
  forwardCars: number;
  twoWheelers: number;
  serviceVehicles: number;
  oncomingVehicles: number;
  jamMinKmh: number;
}

export const TD_DIFFICULTIES: Record<TDDifficulty, TDDifficultyCfg> = {
  light: {
    label: '6:30 AM',
    timeLimitSec: 140,
    forwardCars: 34,
    twoWheelers: 16,
    serviceVehicles: 12,
    oncomingVehicles: 18,
    jamMinKmh: 46,
  },
  moderate: {
    label: '2:00 PM',
    timeLimitSec: 155,
    forwardCars: 56,
    twoWheelers: 28,
    serviceVehicles: 20,
    oncomingVehicles: 24,
    jamMinKmh: 28,
  },
  heavy: {
    label: '5:30 PM Rush',
    timeLimitSec: 175,
    forwardCars: 82,
    twoWheelers: 44,
    serviceVehicles: 30,
    oncomingVehicles: 30,
    jamMinKmh: 16,
  },
};

// Wakad Flyover -> Baner Radha Chowk 3.2 km Highway Layout (meters)
export const TD_ROAD_LENGTH = 3200;
export const TD_LANE_WIDTH = 3.7;
export const TD_MEDIAN_HALF = 1.6;
// Left-hand Indian traffic: Forward lanes on -X, central median at 0, oncoming on +X
export const TD_FORWARD_LANES = [
  -(TD_MEDIAN_HALF + 2.5 * TD_LANE_WIDTH), // Lane 0 (slow): -10.85m
  -(TD_MEDIAN_HALF + 1.5 * TD_LANE_WIDTH), // Lane 1 (mid):  -7.15m
  -(TD_MEDIAN_HALF + 0.5 * TD_LANE_WIDTH), // Lane 2 (fast): -3.45m
];
export const TD_ONCOMING_LANES = [
  TD_MEDIAN_HALF + 0.5 * TD_LANE_WIDTH,
  TD_MEDIAN_HALF + 1.5 * TD_LANE_WIDTH,
  TD_MEDIAN_HALF + 2.5 * TD_LANE_WIDTH,
];
export const TD_MAIN_LEFT_EDGE = -(TD_MEDIAN_HALF + 3 * TD_LANE_WIDTH + 2.1); // -14.8m
export const TD_DIVIDER_X = TD_MAIN_LEFT_EDGE - 0.5; // -15.3m
export const TD_SERVICE_CENTER = -19.2; // Center of Left Service Road
export const TD_SERVICE_OUTER = -23.1;  // Outer curb of Left Service Road
export const TD_SHOULDER_X = -13.6;     // Left highway shoulder for autos/bikes
export const TD_SPLIT_01_X = (TD_FORWARD_LANES[0] + TD_FORWARD_LANES[1]) * 0.5; // -9.0m
export const TD_SPLIT_12_X = (TD_FORWARD_LANES[1] + TD_FORWARD_LANES[2]) * 0.5; // -5.3m

export const TD_MULA_START = 560;
export const TD_MULA_END = 760;
export const TD_METRO_WORK_START = 1320;
export const TD_METRO_WORK_END = 1480;
export const TD_SPEED_CAM_S = 2360;

export const TD_SERVICE_MERGES: ReadonlyArray<{ start: number; end: number; label: string }> = [
  { start: 190, end: 355, label: 'Wakad Slip-Ramp' },
  { start: 445, end: 548, label: 'Mula Bridge Entry' },
  { start: 1040, end: 1215, label: 'Balewadi Entry' },
  { start: 2080, end: 2260, label: 'Balewadi Phata Entry' },
  { start: 2850, end: 3080, label: 'Radha Chowk Re-Entry' },
];

export const TD_LANDMARKS = [
  { s: 660, name: 'Mula River Bridge' },
  { s: 1320, name: 'Metro Line 3 Works' },
  { s: 2020, name: 'Balewadi Phata' },
  { s: 3200, name: 'Radha Chowk · Baner' },
] as const;

export function tdIsInServiceMerge(s: number): boolean {
  for (let i = 0; i < TD_SERVICE_MERGES.length; i++) {
    const z = TD_SERVICE_MERGES[i];
    if (s >= z.start && s <= z.end) return true;
  }
  return false;
}

export function tdHasServiceRoad(s: number): boolean {
  return s < TD_MULA_START - 12 || s > TD_MULA_END + 12;
}

/** Gentle analytical highway centerline X(s) for Wakad -> Mula Bridge -> Balewadi -> Radha Chowk */
export function tdRoadCenterX(s: number): number {
  const bStart = Math.max(0, Math.min(1, (s - 100) / 260));
  const bEnd = 1 - Math.max(0, Math.min(1, (s - 2860) / 260));
  const env = bStart * bStart * (3 - 2 * bStart) * (bEnd * bEnd * (3 - 2 * bEnd));
  return env * (Math.sin(s * 0.00175) * 40 + Math.sin(s * 0.0041 + 0.85) * 12);
}

export function tdRoadSlopeX(s: number): number {
  return (tdRoadCenterX(s + 1) - tdRoadCenterX(s - 1)) * 0.5;
}

/** Signed highway curvature d^2X/ds^2 (rad/m) for real centrifugal lateral load in bends */
export function tdRoadCurvature(s: number): number {
  const h = 4;
  return (tdRoadCenterX(s + h) - 2 * tdRoadCenterX(s) + tdRoadCenterX(s - h)) / (h * h);
}

export type TDVehicleKind =
  | 'swift'
  | 'fortuner'
  | 'creta'
  | 'i20'
  | 'nano'
  | 'm5'
  | 'porsche'
  | 'gtr'
  | 'ferrari'
  | 'lambo'
  | 'f1'
  | 'auto'
  | 'pulsar'
  | 'splendor'
  | 'activa'
  | 'pmpml_bus'
  | 'shivneri_bus'
  | 'tata_truck'
  | 'cement_mixer';

export type TDPlayerRideId = 'swift' | 'fortuner' | 'creta' | 'i20' | 'pulsar' | 'm5' | 'porsche' | 'gtr' | 'ferrari' | 'lambo' | 'f1';
export type TDDifficulty = 'none' | 'light' | 'moderate' | 'heavy';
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

const SPORTS_CAR: TDPersonality = {
  preferredLanes: [2, 1], headway: 0.4, accel: 6.2, brake: 10.5, maxLat: 9.4,
  signalSec: 0.3, laneCooldown: 1.1, yieldToHorn: 0.5, laneWander: 0.12, overtakeTriggerMs: 1.0,
  blinkerChance: 0.6, laneStraddle: 0.3,
};

export const TD_PERSONALITIES: Record<TDVehicleKind, TDPersonality> = {
  // Zippy everyday Pune commuter: straddles lines, undertakes left, blinks less than half the time
  swift: {
    preferredLanes: [1, 2], headway: 0.36, accel: 3.7, brake: 8.6, maxLat: 8.0,
    signalSec: 0.22, laneCooldown: 1.05, yieldToHorn: 0.75, laneWander: 0.28, overtakeTriggerMs: 1.6,
    blinkerChance: 0.35, laneStraddle: 0.62,
  },
  // Fast-lane king: tailgates aggressively, squeezes through tight pockets, rarely blinks or yields
  fortuner: {
    preferredLanes: [2, 1], headway: 0.24, accel: 4.8, brake: 8.8, maxLat: 7.6,
    signalSec: 0.14, laneCooldown: 0.78, yieldToHorn: 0.14, laneWander: 0.18, overtakeTriggerMs: 1.1,
    blinkerChance: 0.18, laneStraddle: 0.52,
  },
  // Impatient urban SUV: dives left/right into any half-open gap, straddles dividers freely
  creta: {
    preferredLanes: [1, 2], headway: 0.30, accel: 4.3, brake: 8.6, maxLat: 7.8,
    signalSec: 0.18, laneCooldown: 0.88, yieldToHorn: 0.38, laneWander: 0.24, overtakeTriggerMs: 1.3,
    blinkerChance: 0.26, laneStraddle: 0.58,
  },
  // Sporty highway weaver: constant zig-zagging across split lines & shoulder, almost never blinks
  i20: {
    preferredLanes: [2, 1], headway: 0.22, accel: 5.4, brake: 9.4, maxLat: 9.2,
    signalSec: 0.12, laneCooldown: 0.65, yieldToHorn: 0.28, laneWander: 0.16, overtakeTriggerMs: 0.9,
    blinkerChance: 0.15, laneStraddle: 0.54,
  },
  // Sports cars are driven by players, not traffic: calm defaults in case one is ever spawned
  m5: SPORTS_CAR, porsche: SPORTS_CAR, gtr: SPORTS_CAR, ferrari: SPORTS_CAR, lambo: SPORTS_CAR, f1: SPORTS_CAR,
  // Cautious drifter: wanders heavily across lane lines at slow pace, oblivious until honked
  nano: {
    preferredLanes: [0, 1], headway: 0.68, accel: 2.1, brake: 7.8, maxLat: 6.4,
    signalSec: 0.45, laneCooldown: 1.9, yieldToHorn: 0.88, laneWander: 0.48, overtakeTriggerMs: 3.4,
    blinkerChance: 0.42, laneStraddle: 0.85,
  },
  // Classic Pune Auto Rickshaw: chaotic zero-blinker swerves, rides white lines & shoulder, sudden curb stops
  auto: {
    preferredLanes: [0, 1], headway: 0.24, accel: 3.6, brake: 9.0, maxLat: 9.6,
    signalSec: 0.08, laneCooldown: 0.72, yieldToHorn: 0.62, laneWander: 0.52, overtakeTriggerMs: 1.2,
    blinkerChance: 0.12, laneStraddle: 0.95, curbStopper: true,
  },
  // Bajaj Pulsar: fearless lane-splitter weaving constantly between cars with tiny gaps
  pulsar: {
    preferredLanes: [1, 2], headway: 0.12, accel: 5.6, brake: 9.6, maxLat: 11.4,
    signalSec: 0.05, laneCooldown: 0.32, yieldToHorn: 0.25, laneWander: 0.26, overtakeTriggerMs: 0.7,
    blinkerChance: 0.1, laneStraddle: 0.55, splitAggression: 1.0,
  },
  // Hero Splendor: rides lane dividers & shoulder, drifts unpredictably across lanes
  splendor: {
    preferredLanes: [0, 1], headway: 0.18, accel: 3.9, brake: 8.6, maxLat: 9.5,
    signalSec: 0.1, laneCooldown: 0.58, yieldToHorn: 0.55, laneWander: 0.36, overtakeTriggerMs: 1.3,
    blinkerChance: 0.14, laneStraddle: 0.68, splitAggression: 0.78,
  },
  // Honda Activa: carefree drifter weaving across shoulder & lane lines, rarely signals
  activa: {
    preferredLanes: [0, 1], headway: 0.2, accel: 3.4, brake: 8.4, maxLat: 9.2,
    signalSec: 0.08, laneCooldown: 0.64, yieldToHorn: 0.48, laneWander: 0.52, overtakeTriggerMs: 1.4,
    blinkerChance: 0.1, laneStraddle: 0.78, splitAggression: 0.72,
  },
  // PMPML Bus: cuts across multiple lanes for bus stops, straddles wide, ignores horns completely
  pmpml_bus: {
    preferredLanes: [0, 1], headway: 0.76, accel: 1.75, brake: 6.8, maxLat: 4.2,
    signalSec: 0.42, laneCooldown: 2.2, yieldToHorn: 0.0, laneWander: 0.24, overtakeTriggerMs: 2.6,
    blinkerChance: 0.28, laneStraddle: 0.58, curbStopper: true,
  },
  // Shivneri Volvo: bullies through mid/fast lanes, decisive overtakes, ignores horns
  shivneri_bus: {
    preferredLanes: [1, 2], headway: 0.62, accel: 2.45, brake: 7.2, maxLat: 4.8,
    signalSec: 0.34, laneCooldown: 1.85, yieldToHorn: 0.04, laneWander: 0.18, overtakeTriggerMs: 2.0,
    blinkerChance: 0.42, laneStraddle: 0.44,
  },
  // Tata Cargo Truck: famously hogs middle & fast lanes at slow speeds, straddles white lines
  tata_truck: {
    preferredLanes: [1, 0, 2], headway: 0.88, accel: 1.5, brake: 6.2, maxLat: 3.6,
    signalSec: 0.58, laneCooldown: 2.9, yieldToHorn: 0.0, laneWander: 0.24, overtakeTriggerMs: 2.4,
    blinkerChance: 0.22, laneStraddle: 0.64,
  },
  // Concrete Mixer: slow heavy roadblock crawling across Lane 0 or Lane 1, never yields
  cement_mixer: {
    preferredLanes: [0, 1], headway: 1.0, accel: 1.3, brake: 5.8, maxLat: 3.2,
    signalSec: 0.7, laneCooldown: 3.4, yieldToHorn: 0.0, laneWander: 0.22, overtakeTriggerMs: 3.5,
    blinkerChance: 0.2, laneStraddle: 0.56,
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
  m5: {
    kind: 'm5', name: 'BMW M5 CS', length: 5.0, width: 1.9, height: 1.47, wheelbase: 2.98,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 96, maxSpeedKmh: 140,
    colors: ['#16291e', '#5b6167', '#e8ebee'],
  },
  porsche: {
    kind: 'porsche', name: 'Porsche 911 GT3', length: 4.57, width: 1.85, height: 1.28, wheelbase: 2.46,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 98, maxSpeedKmh: 144,
    colors: ['#1c7ed6', '#f2f4f6', '#e3b505'],
  },
  gtr: {
    kind: 'gtr', name: 'Nissan GT-R', length: 4.67, width: 1.9, height: 1.37, wheelbase: 2.78,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 98, maxSpeedKmh: 144,
    colors: ['#8f979e', '#15171a', '#a3151d'],
  },
  ferrari: {
    kind: 'ferrari', name: 'Ferrari 488 Pista', length: 4.6, width: 1.98, height: 1.2, wheelbase: 2.65,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 100, maxSpeedKmh: 148,
    colors: ['#c8102e', '#e9c313'],
  },
  lambo: {
    kind: 'lambo', name: 'Lamborghini Aventador SVJ', length: 4.94, width: 2.1, height: 1.14, wheelbase: 2.7,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 100, maxSpeedKmh: 150,
    colors: ['#7ac70c', '#f28c0f', '#5a2ea6'],
  },
  f1: {
    kind: 'f1', name: 'Red Bull RB19', length: 5.5, width: 2.0, height: 1.18, wheelbase: 3.55,
    isTwoWheeler: false, isHeavy: false, minSpeedKmh: 110, maxSpeedKmh: 160,
    colors: ['#121f45'],
  },
  nano: {
    kind: 'nano', name: 'Tata Nano', length: 3.12, width: 1.56, height: 1.65, wheelbase: 2.2,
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

/** Kerb weight in kg, with rider for two-wheelers. Used to share crash impulses. */
export const TD_VEHICLE_MASS: Record<TDVehicleKind, number> = {
  swift: 900, fortuner: 2100, creta: 1300, i20: 1200, nano: 650, auto: 450,
  m5: 1825, porsche: 1418, gtr: 1740, ferrari: 1385, lambo: 1525, f1: 798,
  pulsar: 230, splendor: 200, activa: 190,
  pmpml_bus: 11000, shivneri_bus: 13500, tata_truck: 9000, cement_mixer: 16000,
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
  /** Extra grip from the wings at 70 m/s, as a share of tireGrip. */
  downforce?: number;
  /** Factor on top speed and gearing on the race circuit, for a car the open roads hold back. */
  trackSpeed?: number;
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
  m5: {
    id: 'm5', kind: 'm5', name: 'BMW M5 CS', paint: '#16291e',
    drivetrain: 'awd', soundProfile: 'rally', massKg: 1825,
    maxSpeedKmh: 226, engineAccel: 9.6, brakeDecel: 12.2,
    tireGrip: 1.24, frontStiffness: 7.6, rearStiffness: 7.9,
    aeroDrag: 0.00068, rollFactor: 0.5,
    gearTopKmh: [54, 92, 130, 166, 198, 226], wheelbase: 2.98,
  },
  porsche: {
    id: 'porsche', kind: 'porsche', name: '911 GT3', paint: '#1c7ed6',
    drivetrain: 'rwd', soundProfile: 'rally', massKg: 1418,
    maxSpeedKmh: 230, engineAccel: 9.9, brakeDecel: 13.2,
    tireGrip: 1.34, frontStiffness: 8.3, rearStiffness: 8.6,
    aeroDrag: 0.0007, rollFactor: 0.34,
    gearTopKmh: [58, 98, 136, 172, 204, 230], wheelbase: 2.46,
  },
  gtr: {
    id: 'gtr', kind: 'gtr', name: 'GT-R', paint: '#8f979e',
    drivetrain: 'awd', soundProfile: 'rally', massKg: 1740,
    maxSpeedKmh: 228, engineAccel: 10.1, brakeDecel: 12.4,
    tireGrip: 1.28, frontStiffness: 7.9, rearStiffness: 8.1,
    aeroDrag: 0.00069, rollFactor: 0.44,
    gearTopKmh: [56, 95, 133, 169, 201, 228], wheelbase: 2.78,
  },
  ferrari: {
    id: 'ferrari', kind: 'ferrari', name: '488 Pista', paint: '#c8102e',
    drivetrain: 'rwd', soundProfile: 'rally', massKg: 1385,
    maxSpeedKmh: 236, engineAccel: 10.4, brakeDecel: 13.2,
    tireGrip: 1.34, frontStiffness: 8.5, rearStiffness: 8.7,
    aeroDrag: 0.00066, rollFactor: 0.32,
    gearTopKmh: [60, 101, 140, 177, 210, 236], wheelbase: 2.65,
  },
  lambo: {
    id: 'lambo', kind: 'lambo', name: 'Aventador SVJ', paint: '#7ac70c',
    drivetrain: 'awd', soundProfile: 'rally', massKg: 1525,
    maxSpeedKmh: 238, engineAccel: 10.5, brakeDecel: 13,
    tireGrip: 1.33, frontStiffness: 8.3, rearStiffness: 8.5,
    aeroDrag: 0.00066, rollFactor: 0.32,
    gearTopKmh: [61, 103, 143, 180, 212, 238], wheelbase: 2.7,
  },
  f1: {
    id: 'f1', kind: 'f1', name: 'Red Bull RB19', paint: '#121f45',
    drivetrain: 'rwd', soundProfile: 'rally', massKg: 798,
    maxSpeedKmh: 252, engineAccel: 12.4, brakeDecel: 15.5,
    tireGrip: 1.5, frontStiffness: 9.6, rearStiffness: 9.8,
    aeroDrag: 0.00062, rollFactor: 0.12,
    gearTopKmh: [68, 104, 138, 170, 200, 228, 252], wheelbase: 3.55,
    downforce: 1.4, trackSpeed: 1.28,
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
  none: {
    label: 'No traffic',
    timeLimitSec: 125,
    forwardCars: 0,
    twoWheelers: 0,
    serviceVehicles: 0,
    oncomingVehicles: 0,
    jamMinKmh: 999,
  },
  light: {
    label: '6:30 AM',
    timeLimitSec: 140,
    forwardCars: 34,
    twoWheelers: 16,
    serviceVehicles: 16,
    oncomingVehicles: 18,
    jamMinKmh: 46,
  },
  moderate: {
    label: '2:00 PM',
    timeLimitSec: 155,
    forwardCars: 56,
    twoWheelers: 28,
    serviceVehicles: 28,
    oncomingVehicles: 24,
    jamMinKmh: 28,
  },
  heavy: {
    label: '5:30 PM Rush',
    timeLimitSec: 175,
    forwardCars: 82,
    twoWheelers: 44,
    serviceVehicles: 42,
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
  { start: 190, end: 355, label: 'Flyover Slip-Ramp' },
  { start: 445, end: 548, label: 'River Bridge Entry' },
  { start: 1040, end: 1215, label: 'Stadium Entry' },
  { start: 2080, end: 2260, label: 'Market Junction Entry' },
  { start: 2850, end: 3080, label: 'City Gate Re-Entry' },
  // Ramps past 3.2 km (Harbour Road).
  { start: 3560, end: 3740, label: 'Ring Road Entry' },
  { start: 4330, end: 4510, label: 'Depot Entry' },
  { start: 5120, end: 5300, label: 'Flyover Slip-Ramp' },
  { start: 5930, end: 6150, label: 'Bypass Re-Entry' },
  { start: 6860, end: 7040, label: 'Harbour Entry' },
  { start: 7680, end: 7900, label: 'Terminal Re-Entry' },
];

export const TD_LANDMARKS = [
  { s: 660, name: 'River Bridge' },
  { s: 1320, name: 'Metro Line 3 Works' },
  { s: 2020, name: 'Market Junction' },
  { s: 3200, name: 'City Gate' },
] as const;

/**
 * Driving difficulty.
 * - `follow`: share of each bend the car takes by itself.
 * - `settle`: how hard it straightens along the road with the steering released.
 * - `grip`: tyre grip multiplier. `damage`: multiplier on body damage per hit.
 * - `time`: multiplier on the time-trial clock.
 */
export type TDHandling = 'easy' | 'medium' | 'hard';
export const TD_HANDLING: Record<TDHandling, {
  label: string; follow: number; settle: number; grip: number; damage: number; time: number; note: string;
}> = {
  easy: { label: 'Easy', follow: 0.12, settle: 0.18, grip: 1, damage: 1.25, time: 1,
    note: 'Steer through bends · 12% assist · Damage ×1.25' },
  medium: { label: 'Medium', follow: 0.05, settle: 0.08, grip: 0.92, damage: 1.6, time: 0.9,
    note: '5% assist · Grip −8% · Damage ×1.6 · Clock −10%' },
  hard: { label: 'Hard', follow: 0, settle: 0, grip: 0.84, damage: 2.2, time: 0.8,
    note: 'No steering assist · Grip −16% · Damage ×2.2 · Clock −20%' },
};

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

// A pair of linked turns with straight tangents at both ends. Quintic
// easing also takes curvature to zero at each join.
export function roadBends(points: [number, number][]) {
  return (s: number) => {
    let left = 0, right = points.length - 1;
    while (right - left > 1) {
      const mid = (left + right) >> 1;
      if (s < points[mid][0]) right = mid;
      else left = mid;
    }
    const [start, x] = points[left], [end, y] = points[right];
    const t = Math.max(0, Math.min(1, (s - start) / (end - start)));
    return x + (y - x) * t ** 3 * (10 + t * (6 * t - 15));
  };
}

// City blocks, a straight bridge, a long approach to the works and a
// succession of shorter bends through the market.
const cityLine = roadBends([
  [100,0],[290,46],[540,-25],[765,-25],[965,31],[1150,-15],[1310,12],
  [1530,12],[1780,-66],[2010,8],[2180,-31],[2320,-8],[2480,-46],
  [2680,6],[2930,68],[3120,15],
]);
export function tdRoadCenterX(s: number, length = TD_ROAD_LENGTH): number {
  return cityLine(s * TD_ROAD_LENGTH / length);
}

export function tdRoadSlopeX(s: number): number {
  return (tdRoadCenterX(s + 1) - tdRoadCenterX(s - 1)) * 0.5;
}

/** Signed highway curvature d^2X/ds^2 (rad/m) for real centrifugal lateral load in bends */
export function tdRoadCurvature(s: number): number {
  const h = 4;
  return (tdRoadCenterX(s + h) - 2 * tdRoadCenterX(s) + tdRoadCenterX(s - h)) / (h * h);
}

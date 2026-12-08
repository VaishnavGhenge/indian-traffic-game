export type Difficulty = 'light' | 'moderate' | 'heavy';

export type PlayerCarId = 'swift' | 'fortuner' | 'creta' | 'i20' | 'cybertruck';

export interface PlayerCarSpec {
  id: PlayerCarId;
  name: string;
  templateKey: string;
  kind: 'swift_hatch' | 'fortuner_suv' | 'creta_suv' | 'wrc_i20' | 'cybertruck_hover';
  paintHex: number;
  maxSpeedKmh: number;
  accelForce: number;
  brakeForce: number;
  maxLatAccel: number;
  wheelbase: number;
  hoodCamForward: number;
  hoodCamHeight: number;
  chaseBack: number;
  chaseHeight: number;
  canFly?: boolean;
  badge?: string;
}

export const PLAYER_CAR_SPECS: Record<PlayerCarId, PlayerCarSpec> = {
  swift: {
    id: 'swift',
    name: 'Maruti Swift',
    templateKey: 'suzuki-swift',
    kind: 'swift_hatch',
    paintHex: 0xc2ccd4, // Silky Silver Metallic
    maxSpeedKmh: 154,
    accelForce: 7.2,
    brakeForce: 16.2,
    maxLatAccel: 7.0,
    wheelbase: 2.45,
    hoodCamForward: 0.58,
    hoodCamHeight: 1.2,
    chaseBack: 6.4,
    chaseHeight: 2.45,
    badge: 'Agile Hatch',
  },
  fortuner: {
    id: 'fortuner',
    name: 'Toyota Fortuner',
    templateKey: 'toyota-fortuner',
    kind: 'fortuner_suv',
    paintHex: 0xf1f5f8, // Pearl White (classic Indian expressway Fortuner!)
    maxSpeedKmh: 168,
    accelForce: 7.5,
    brakeForce: 15.2,
    maxLatAccel: 6.2,
    wheelbase: 2.75,
    hoodCamForward: 0.55,
    hoodCamHeight: 1.56,
    chaseBack: 7.3,
    chaseHeight: 2.85,
    badge: 'Highway SUV',
  },
  creta: {
    id: 'creta',
    name: 'Hyundai Creta',
    templateKey: 'hyundai-creta',
    kind: 'creta_suv',
    paintHex: 0x1b365d, // Deep Knight Blue
    maxSpeedKmh: 162,
    accelForce: 7.4,
    brakeForce: 16.0,
    maxLatAccel: 6.7,
    wheelbase: 2.61,
    hoodCamForward: 0.52,
    hoodCamHeight: 1.38,
    chaseBack: 6.7,
    chaseHeight: 2.6,
    badge: 'Balanced SUV',
  },
  i20: {
    id: 'i20',
    name: 'Hyundai i20 WRC',
    templateKey: 'hyundai-i20',
    kind: 'wrc_i20',
    paintHex: 0xffffff, // Keep original WRC rally livery!
    maxSpeedKmh: 196,
    accelForce: 10.6,
    brakeForce: 20.5,
    maxLatAccel: 8.6,
    wheelbase: 2.57,
    hoodCamForward: 0.48,
    hoodCamHeight: 1.18,
    chaseBack: 6.3,
    chaseHeight: 2.38,
    badge: 'Rally Spec',
  },
  cybertruck: {
    id: 'cybertruck',
    name: 'Cybertruck Hover',
    templateKey: 'cybertruck',
    kind: 'cybertruck_hover',
    paintHex: 0xd4dce4,
    maxSpeedKmh: 210,
    accelForce: 11.4,
    brakeForce: 19.5,
    maxLatAccel: 7.4,
    wheelbase: 3.15,
    hoodCamForward: 0.62,
    hoodCamHeight: 1.54,
    chaseBack: 7.8,
    chaseHeight: 2.95,
    canFly: true,
    badge: 'Hover EV',
  },
};

export type QualityPreset = 'eco' | 'balanced' | 'ultra';

export interface QualityConfig {
  label: string;
  maxDpr: number;
  fpsCap: number;
  cameraFar: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  treeDrawDist: number;
  grassDrawDist: number;
  trafficDrawDist: number;
  trafficNearLodDist: number;
  treeShadows: boolean;
}

export const QUALITY_CONFIGS: Record<QualityPreset, QualityConfig> = {
  eco: {
    label: 'ECO COOL',
    maxDpr: 1.0,
    fpsCap: 45,
    cameraFar: 280,
    shadowMapSize: 512,
    shadowsEnabled: false,
    treeDrawDist: 185,
    grassDrawDist: 65,
    trafficDrawDist: 220,
    trafficNearLodDist: 70,
    treeShadows: false,
  },
  balanced: {
    label: 'BALANCED HD',
    maxDpr: 1.25,
    fpsCap: 60,
    cameraFar: 360,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    treeDrawDist: 255,
    grassDrawDist: 105,
    trafficDrawDist: 285,
    trafficNearLodDist: 95,
    treeShadows: false,
  },
  ultra: {
    label: 'ULTRA HD',
    maxDpr: 1.75,
    fpsCap: 60,
    cameraFar: 460,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    treeDrawDist: 360,
    grassDrawDist: 155,
    trafficDrawDist: 380,
    trafficNearLodDist: 140,
    treeShadows: true,
  },
};

export type GameState = 'loading' | 'menu' | 'playing' | 'paused' | 'finished' | 'crashed';

export type CameraMode = 'chase' | 'hood' | 'bumper';

export interface TrafficDifficultyConfig {
  label: string;
  forwardCount: number;
  oncomingCount: number;
  minGap: number;
  laneChangeChance: number;
  speedMultiplier: number;
  timeLimitSec: number;
}

export const DIFFICULTY_CONFIGS: Record<Difficulty, TrafficDifficultyConfig> = {
  light: {
    label: '6:30 AM',
    forwardCount: 24,
    oncomingCount: 14,
    minGap: 68,
    laneChangeChance: 0.18,
    speedMultiplier: 0.94,
    timeLimitSec: 94,
  },
  moderate: {
    label: '2:00 PM',
    forwardCount: 40,
    oncomingCount: 18,
    minGap: 42,
    laneChangeChance: 0.32,
    speedMultiplier: 0.96,
    timeLimitSec: 98,
  },
  heavy: {
    label: '5:30 PM Rush',
    forwardCount: 58,
    oncomingCount: 22,
    minGap: 26,
    laneChangeChance: 0.48,
    speedMultiplier: 0.92,
    timeLimitSec: 112,
  },
};

export const ROAD_LENGTH = 3200; // 3.2 km NH-48 Wakad Flyover → Baner Radha Chowk passage
export const ROAD_LANDMARKS = {
  mulaBridge: 660,
  metroZone: 1480,
  balewadiPhata: 2020,
  radhaChowk: ROAD_LENGTH,
} as const;
export const LANE_WIDTH = 3.7;
export const MEDIAN_HALF_WIDTH = 1.6;
// Forward lanes are on the LEFT side of the divided highway (Indian left-hand traffic!)
//Wait: Keeping forward lanes on the RIGHT (+X) or LEFT (-X)?
// In India we drive on the LEFT, so the central median is on our RIGHT (+X) and slow shoulder is on our LEFT (-X)!
// Lanes from left (slow) to right (fast/overtaking):
// Lane 0 (slow / trucks & autos): x = -MEDIAN_HALF_WIDTH - 2.5 * LANE_WIDTH
// Lane 1 (middle / buses & sedans): x = -MEDIAN_HALF_WIDTH - 1.5 * LANE_WIDTH
// Lane 2 (fast / overtaking): x = -MEDIAN_HALF_WIDTH - 0.5 * LANE_WIDTH
export const FORWARD_LANE_OFFSETS = [
  -(MEDIAN_HALF_WIDTH + 2.5 * LANE_WIDTH), // Left slow lane (-10.85m)
  -(MEDIAN_HALF_WIDTH + 1.5 * LANE_WIDTH), // Middle lane (-7.15m)
  -(MEDIAN_HALF_WIDTH + 0.5 * LANE_WIDTH), // Right fast lane (-3.45m)
];

export const ONCOMING_LANE_OFFSETS = [
  MEDIAN_HALF_WIDTH + 0.5 * LANE_WIDTH,
  MEDIAN_HALF_WIDTH + 1.5 * LANE_WIDTH,
  MEDIAN_HALF_WIDTH + 2.5 * LANE_WIDTH,
];

export const FORWARD_MAX_X = -MEDIAN_HALF_WIDTH - 0.06;

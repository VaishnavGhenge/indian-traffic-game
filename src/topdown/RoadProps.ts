import { roadworkPropLayout, type RoadworkPropKind } from '../world/HighwayLayout';
import { TD_MEDIAN_HALF, TD_SERVICE_OUTER } from './TopDownTypes';

/** A loose roadside object in road coordinates. Rotations are relative to the road direction. */
export interface RoadProp {
  kind: RoadworkPropKind;
  s: number;
  lat: number;
  y: number; // height of the base above the road
  vs: number;
  vlat: number;
  vy: number;
  yaw: number;
  pitch: number; // tumble about the lateral axis
  roll: number; // tumble about the road axis
  spinYaw: number;
  spinPitch: number;
  spinRoll: number;
  halfL: number; // along the road
  halfW: number; // across the road
  height: number;
  mass: number;
  moving: boolean;
  hitCooldown: number;
}

const QUARTER = Math.PI / 2;
const nearestQuarter = (a: number) => Math.round(a / QUARTER) * QUARTER;

export function createRoadProps(): RoadProp[] {
  return roadworkPropLayout().map(({ kind, s, lat }) => {
    const cone = kind === 'cone';
    return {
      kind, s, lat, y: 0, vs: 0, vlat: 0, vy: 0,
      yaw: 0, pitch: 0, roll: 0, spinYaw: 0, spinPitch: 0, spinRoll: 0,
      // A traffic cone is 4 kg. The barrier is a 2.8 m water-filled plastic unit, about 120 kg.
      halfL: cone ? 0.24 : 0.28,
      halfW: cone ? 0.24 : 1.4,
      height: cone ? 0.78 : 0.95,
      mass: cone ? 4 : 120,
      moving: false,
      hitCooldown: 0,
    };
  });
}

/**
 * A body of mass `m` moving at (vs, vlat) hits a prop. The prop takes the
 * impulse and tumbles; the return value is the speed the body loses (m/s).
 */
export function strikeProp(prop: RoadProp, lat: number, vs: number, vlat: number, m: number): number {
  if (prop.hitCooldown > 0) return 0;
  const rvs = vs - prop.vs;
  const rvl = vlat - prop.vlat;
  const closing = Math.hypot(rvs, rvl);
  if (closing < 0.3) return 0;
  const e = 0.35;
  const j = (1 + e) * closing / (1 / m + 1 / prop.mass);
  const dvProp = j / prop.mass;
  const ux = rvs / closing;
  const uy = rvl / closing;
  // Off-centre contact throws the prop sideways and spins it.
  const offset = Math.max(-1, Math.min(1, (prop.lat - lat) / (prop.halfW + 0.9)));
  const flight = Math.min(dvProp, 42);
  prop.vs += ux * flight * 0.9;
  prop.vlat += uy * flight * 0.9 + offset * flight * 0.28 + (Math.random() - 0.5) * flight * 0.12;
  prop.vy = Math.max(prop.vy, Math.min(prop.kind === 'cone' ? 9 : 4.5, 1.2 + flight * (prop.kind === 'cone' ? 0.24 : 0.16)));
  prop.spinPitch += -ux * flight * (prop.kind === 'cone' ? 0.9 : 0.35);
  prop.spinRoll += (uy + offset * 0.6) * flight * (prop.kind === 'cone' ? 0.8 : 0.3);
  prop.spinYaw += offset * flight * (prop.kind === 'cone' ? 0.6 : 0.4) + (Math.random() - 0.5) * 2;
  prop.moving = true;
  prop.hitCooldown = 0.2;
  return j / m;
}

/** Integrate all moving props. Returns true if anything moved. */
export function stepRoadProps(props: RoadProp[], dt: number): boolean {
  let moved = false;
  for (const p of props) {
    if (p.hitCooldown > 0) p.hitCooldown -= dt;
    if (!p.moving) continue;
    moved = true;
    p.vy -= 9.81 * dt;
    p.y += p.vy * dt;
    p.s += p.vs * dt;
    p.lat += p.vlat * dt;
    p.yaw += p.spinYaw * dt;
    p.pitch += p.spinPitch * dt;
    p.roll += p.spinRoll * dt;
    if (p.y <= 0) {
      p.y = 0;
      if (p.vy < -1.5) {
        p.vy = -p.vy * 0.3;
        p.spinPitch *= 0.6;
        p.spinRoll *= 0.6;
      } else {
        p.vy = 0;
      }
    }
    const grounded = p.y <= 0 && p.vy === 0;
    if (grounded) {
      const v = Math.hypot(p.vs, p.vlat);
      if (v > 0) {
        const k = Math.max(0, v - 5 * dt) / v;
        p.vs *= k;
        p.vlat *= k;
      }
      const settle = Math.exp(-7 * dt);
      p.spinPitch *= settle;
      p.spinRoll *= settle;
      p.spinYaw *= Math.exp(-3 * dt);
      // Come to rest flat on a face.
      p.pitch += (nearestQuarter(p.pitch) - p.pitch) * (1 - Math.exp(-8 * dt));
      p.roll += (nearestQuarter(p.roll) - p.roll) * (1 - Math.exp(-8 * dt));
      if (v < 0.05 && Math.abs(p.spinYaw) < 0.05 && Math.abs(p.spinPitch) + Math.abs(p.spinRoll) < 0.05) {
        p.pitch = nearestQuarter(p.pitch);
        p.roll = nearestQuarter(p.roll);
        p.vs = p.vlat = p.spinYaw = p.spinPitch = p.spinRoll = 0;
        p.moving = false;
      }
    }
    // The median wall and the outer service-road kerb stop props leaving the carriageway.
    const maxLat = -TD_MEDIAN_HALF - 0.1;
    const minLat = TD_SERVICE_OUTER + 0.3;
    if ((p.lat > maxLat && p.vlat > 0) || (p.lat < minLat && p.vlat < 0)) {
      p.lat = Math.max(minLat, Math.min(maxLat, p.lat));
      p.vlat *= -0.3;
    }
  }
  return moved;
}

/** Overlap test against a prop's footprint, using its standing size. Airborne props are skipped. */
export function touchesProp(p: RoadProp, s: number, lat: number, halfL: number, halfW: number): boolean {
  if (p.y > 1.1) return false;
  // A lying barrier or cone covers about the same footprint, rotated by its yaw.
  const c = Math.abs(Math.cos(p.yaw));
  const sn = Math.abs(Math.sin(p.yaw));
  const pl = p.halfL * c + p.halfW * sn;
  const pw = p.halfW * c + p.halfL * sn;
  return Math.abs(s - p.s) < halfL + pl && Math.abs(lat - p.lat) < halfW + pw;
}

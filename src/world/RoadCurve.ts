import * as THREE from 'three';

export interface RoadSample {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  yaw: number;
  pitch: number;
}

export function createRoadSample(): RoadSample {
  return {
    position: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
  };
}

/**
 * Analytical centerline for the 3.2 km Wakad–Radha Chowk route.
 * Uses smooth multi-frequency sweeping curves and gentle elevation rolls
 * so the highway feels organic and non-repetitive while staying ultra-fast to sample.
 */
export class RoadCurve {
  private readonly upRef = new THREE.Vector3(0, 1, 0);
  private readonly scratchSample = createRoadSample();

  /** Horizontal NH-48 Wakad → Mula Bridge → Balewadi → Baner Radha Chowk centerline X(s) */
  getCenterX(s: number): number {
    // Straight off Wakad Flyover (0..220m), gentle sweep across Mula River & Balewadi, straight into Radha Chowk (2960..3300m)
    const blendStart = THREE.MathUtils.smoothstep(s, 110, 360);
    const blendEnd = 1 - THREE.MathUtils.smoothstep(s, 2860, 3120);
    const env = blendStart * blendEnd;
    return (
      env *
      (Math.sin(s * 0.00175) * 44 +
        Math.sin(s * 0.0041 + 0.85) * 14 +
        Math.cos(s * 0.00115) * 16 -
        16)
    );
  }

  /** Elevation profile Y(s): Wakad Flyover ramp -> Mula River Bridge crest -> rolling Balewadi-Baner grade */
  getCenterY(s: number): number {
    // Descend off Wakad Flyover at start
    const flyoverDescent = (1 - THREE.MathUtils.smoothstep(s, 0, 260)) * 3.4;
    // Gentle rise onto Mula River Bridge (s = 560..760m)
    const bridgeCrest =
      Math.exp(-Math.pow((s - 660) / 145, 2)) * 3.8;
    // Subtle urban bypass undulation toward Baner / Radha Chowk
    const midEnv = THREE.MathUtils.smoothstep(s, 820, 1100) * (1 - THREE.MathUtils.smoothstep(s, 2900, 3140));
    const urbanGrade = midEnv * (Math.sin(s * 0.0026) * 2.4 + Math.cos(s * 0.0014 + 0.4) * 1.4 + 1.1);
    return flyoverDescent + bridgeCrest + urbanGrade;
  }

  /** Forward distance maps cleanly to -Z */
  getCenterZ(s: number): number {
    return -s;
  }

  sampleAtS(s: number, target?: RoadSample): RoadSample {
    const eps = 0.5;
    const x0 = this.getCenterX(s);
    const y0 = this.getCenterY(s);
    const z0 = this.getCenterZ(s);

    const x1 = this.getCenterX(s + eps);
    const y1 = this.getCenterY(s + eps);
    const z1 = this.getCenterZ(s + eps);

    const out: RoadSample = target ?? {
      position: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      yaw: 0,
      pitch: 0,
    };

    out.position.set(x0, y0, z0);
    out.tangent.set(x1 - x0, y1 - y0, z1 - z0).normalize();
    out.right.crossVectors(out.tangent, this.upRef).normalize();
    out.up.crossVectors(out.right, out.tangent).normalize();

    // Yaw aligns local -Z with tangent
    out.yaw = Math.atan2(-out.tangent.x, -out.tangent.z);
    out.pitch = Math.asin(THREE.MathUtils.clamp(out.tangent.y, -0.5, 0.5));
    return out;
  }

  /** Computes world position given distance along highway (s), lateral offset (+right/-left), and height above road */
  getWorldPosition(s: number, lateralOffset: number, heightOffset = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const sample = this.sampleAtS(s, this.scratchSample);
    out.copy(sample.position);
    out.addScaledVector(sample.right, lateralOffset);
    out.y += heightOffset;
    return out;
  }
}

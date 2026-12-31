import * as THREE from 'three/webgpu';
import { attribute, float, fract, max, mix, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import { LAP, racingLine, wrap, type SpeedPlan } from '../Circuit';
import type { RoadFrame } from './RoadFrame';

const ROWS = Math.round(LAP / 2.5);
const AHEAD = 300;
const WIDTH = 1;
/** Rows drawn from the car on: the buffer repeats this many past the end of the lap. */
const SHOWN = Math.ceil(AHEAD / LAP * ROWS) + 2;

/**
 * The best line round the lap, painted on the track ahead of the car. Each
 * point knows the fastest speed the car can carry there: green while the car is
 * at or below it, through yellow to red as it arrives too fast. Where the car
 * can already accelerate out of a corner the line stays green.
 */
export class RacingLine {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly pace = new THREE.BufferAttribute(new Float32Array((ROWS + SHOWN) * 2 * 2), 2);
  private readonly speed = uniform(0);
  private readonly from = uniform(0);
  private plan?: SpeedPlan;

  constructor(frame: RoadFrame) {
    const n = ROWS + SHOWN, pos = new Float32Array(n * 6), uvs = new Float32Array(n * 4), index: number[] = [];
    const p = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const s = i * LAP / ROWS;
      for (const e of [0, 1]) {
        frame.point(s, racingLine(s) + (e - .5) * WIDTH, .03, p);
        pos.set(p, i * 6 + e * 3);
        uvs[i * 4 + e * 2] = e; uvs[i * 4 + e * 2 + 1] = s;
      }
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2);
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setAttribute('pace', this.pace);
    this.geometry.setIndex(index);
    const material = new THREE.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const pace = attribute<'vec2'>('pace', 'vec2'), at = uv();
    const over = this.speed.sub(pace.x).div(max(pace.x, float(6))).mul(pace.y);
    const green = vec3(.03, .72, .16), yellow = vec3(1, .62, .02), red = vec3(.95, .05, .03);
    material.colorNode = mix(mix(green, yellow, smoothstep(.015, .1, over)), red, smoothstep(.1, .24, over));
    const d = at.y.sub(this.from);
    // Chevrons 3.4 m apart pointing the way the car goes, with soft edges across the ribbon.
    const across = at.x.sub(.5).abs();
    const arrow = fract(at.y.add(across.mul(1.7)).div(LAP / Math.round(LAP / 3.4)));
    const shape = smoothstep(0, .08, arrow).mul(smoothstep(.72, .62, arrow)).mul(smoothstep(.5, .42, across));
    material.opacityNode = shape.mul(smoothstep(2, 9, d)).mul(smoothstep(AHEAD, AHEAD * .55, d)).mul(.82);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 2;
  }

  update(plan: SpeedPlan, s: number, speed: number) {
    if (plan !== this.plan) {
      this.plan = plan;
      const a = this.pace.array as Float32Array;
      for (let i = 0; i < ROWS + SHOWN; i++) {
        const at = i * LAP / ROWS, v = plan.at(at);
        // 1 while braking or holding the corner, 0 once the plan speeds up again.
        const hold = plan.at(at + 9) > v + .35 ? 0 : 1;
        for (const e of [0, 1]) { a[i * 4 + e * 2] = v; a[i * 4 + e * 2 + 1] = hold; }
      }
      this.pace.needsUpdate = true;
    }
    this.speed.value = speed;
    this.from.value = wrap(s);
    const row = Math.floor(wrap(s) / LAP * ROWS);
    this.geometry.setDrawRange(row * 6, (SHOWN - 1) * 6);
  }
}

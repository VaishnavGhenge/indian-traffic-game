import * as THREE from 'three';
import { TD_VEHICLE_SPECS, type TDVehicleKind } from '../TopDownTypes';
import { buildVehicleModel, buildWheelGeometry, type VehicleModel } from './VehicleModels';
import type { RoadFrame } from './RoadFrame';
import { beamTexture, contactShadowTexture } from './Textures';

export interface VehicleDraw {
  kind: TDVehicleKind;
  color: string;
  s: number;
  lateral: number;
  /** Heading relative to the road, + = turned right. */
  heading: number;
  direction: 1 | -1;
  braking: boolean;
  blinker: -1 | 0 | 1;
  /** Lean to the right in radians (two-wheelers). */
  lean: number;
  wheelPhase: number;
  steer: number;
  helmet: string;
  jacket: string;
  alpha: number;
  /** Extra height and roll for wrecks, pitch/roll for body motion. */
  lift?: number;
  roll?: number;
  pitch?: number;
  highBeam?: boolean;
  beamRange?: number;
  shade: number;
}

/** Shader extension: per-vertex material slots coloured from per-instance attributes. */
function slotMaterial(transparent: boolean) {
  // Standard (PBR) so paint and helmets pick up a sun highlight and sky reflection;
  // trim, tyres and glass stay rough through the per-slot roughness below.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent, depthWrite: !transparent, roughness: .8, metalness: 0 });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float slot;
attribute vec3 iPaint;
attribute vec3 iHelmet;
attribute vec3 iJacket;
attribute vec4 iLamps;
attribute vec2 iShade;
varying vec3 vEmit;
varying vec2 vShade;
varying vec2 vSurface;`)
      .replace('#include <color_vertex>', `
vColor = vec3(1.0);
#ifdef USE_COLOR
  vColor = color.rgb;
#endif
vEmit = vec3(0.0);
// x = roughness, y = metalness. Paint and helmets are glossy, everything else matte.
vSurface = vec2(.78, 0.0);
if (slot > 0.5 && slot < 1.5) { vColor = iPaint; vSurface = vec2(.32, .2); }
else if (slot > 1.5 && slot < 2.5) { vColor = iHelmet; vSurface = vec2(.28, 0.0); }
else if (slot > 2.5 && slot < 3.5) vColor = iJacket;
else if (slot > 3.5 && slot < 4.5) { vColor = vec3(0.32, 0.02, 0.02); vEmit = vec3(1.0, 0.06, 0.04) * iLamps.x; }
else if (slot > 4.5 && slot < 5.5) { vColor = vec3(0.4, 0.22, 0.02); vEmit = vec3(1.0, 0.5, 0.04) * iLamps.y; }
else if (slot > 5.5 && slot < 6.5) { vColor = vec3(0.4, 0.22, 0.02); vEmit = vec3(1.0, 0.5, 0.04) * iLamps.z; }
else if (slot > 6.5) { vColor = vec3(0.75, 0.75, 0.68); vEmit = vec3(1.0, 0.93, 0.75) * iLamps.w; }
vShade = iShade;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vEmit;
varying vec2 vShade;
varying vec2 vSurface;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = vSurface.x;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = vSurface.y;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= vShade.x;
diffuseColor.a *= vShade.y;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vEmit;`);
  };
  return mat;
}

class Batch {
  mesh!: THREE.InstancedMesh;
  depth?: THREE.InstancedMesh;
  count = 0;
  private cap = 0;
  private paint!: THREE.InstancedBufferAttribute;
  private helmet!: THREE.InstancedBufferAttribute;
  private jacket!: THREE.InstancedBufferAttribute;
  private lamps!: THREE.InstancedBufferAttribute;
  private shade!: THREE.InstancedBufferAttribute;

  constructor(private readonly parent: THREE.Group, private readonly model: VehicleModel,
    private readonly material: THREE.Material, private readonly depthMat?: THREE.Material) {
    this.grow(16);
  }

  private grow(cap: number) {
    if (this.mesh) { this.parent.remove(this.mesh); this.mesh.dispose(); }
    if (this.depth) { this.parent.remove(this.depth); this.depth.dispose(); }
    this.cap = cap;
    const geo = this.model.geometry.clone();
    const attr = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size).setUsage(THREE.DynamicDrawUsage);
    this.paint = attr(3); this.helmet = attr(3); this.jacket = attr(3); this.lamps = attr(4); this.shade = attr(2);
    geo.setAttribute('iPaint', this.paint);
    geo.setAttribute('iHelmet', this.helmet);
    geo.setAttribute('iJacket', this.jacket);
    geo.setAttribute('iLamps', this.lamps);
    geo.setAttribute('iShade', this.shade);
    this.mesh = new THREE.InstancedMesh(geo, this.material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    // Solid vehicles cast and receive sun shadows; ghosts do neither.
    this.mesh.castShadow = this.mesh.receiveShadow = !this.depthMat;
    if (this.depthMat) {
      // Ghost cars: a depth-only pass first, so only the front-most surface is blended.
      this.depth = new THREE.InstancedMesh(geo, this.depthMat, cap);
      this.depth.instanceMatrix = this.mesh.instanceMatrix;
      this.depth.frustumCulled = false;
      this.depth.renderOrder = 5;
      this.mesh.renderOrder = 6;
      this.depth.count = 0;
      this.parent.add(this.depth);
    }
    this.parent.add(this.mesh);
  }

  push(m: THREE.Matrix4, paint: THREE.Color, helmet: THREE.Color, jacket: THREE.Color, lamps: [number, number, number, number], shade: number, alpha: number) {
    if (this.count >= this.cap) {
      const old = this.mesh.instanceMatrix.array.slice(0, this.count * 16);
      const arrays = [this.paint, this.helmet, this.jacket, this.lamps, this.shade].map(a => a.array.slice(0, this.count * a.itemSize));
      const n = this.count;
      this.grow(this.cap * 2);
      (this.mesh.instanceMatrix.array as Float32Array).set(old);
      [this.paint, this.helmet, this.jacket, this.lamps, this.shade].forEach((a, i) => (a.array as Float32Array).set(arrays[i]));
      this.count = n;
    }
    const i = this.count++;
    this.mesh.setMatrixAt(i, m);
    this.paint.setXYZ(i, paint.r, paint.g, paint.b);
    this.helmet.setXYZ(i, helmet.r, helmet.g, helmet.b);
    this.jacket.setXYZ(i, jacket.r, jacket.g, jacket.b);
    this.lamps.setXYZW(i, ...lamps);
    this.shade.setXY(i, shade, alpha);
  }

  flush() {
    this.mesh.count = this.count;
    if (this.depth) this.depth.count = this.count;
    if (!this.count) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const a of [this.paint, this.helmet, this.jacket, this.lamps, this.shade]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
    this.count = 0;
  }
}

/** Every vehicle in the scene: traffic, rivals, ghosts and the player. */
export class VehicleLayer {
  readonly group = new THREE.Group();
  private solid = new Map<TDVehicleKind, Batch>();
  private ghost = new Map<TDVehicleKind, Batch>();
  private solidMat = slotMaterial(false);
  private ghostMat = slotMaterial(true);
  private depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  private wheels: THREE.InstancedMesh;
  private static readonly MAX_WHEELS = 1024;
  private wheelCount = 0;
  private shadows: THREE.InstancedMesh;
  private shadowCount = 0;
  private beams: THREE.InstancedMesh;
  private beamCount = 0;
  private m = new THREE.Matrix4();
  private w = new THREE.Matrix4();
  private r = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private p = [0, 0, 0];
  private c1 = new THREE.Color();
  private c2 = new THREE.Color();
  private c3 = new THREE.Color();
  private grey = new THREE.Color();
  night = false;
  /** Positions for name tags: filled during the frame for vehicles that asked for one. */
  readonly anchors: { x: number; y: number; z: number; tag: string; color: string }[] = [];

  constructor() {
    const wheelGeo = buildWheelGeometry();
    const wheelMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.wheels = new THREE.InstancedMesh(wheelGeo, wheelMat, VehicleLayer.MAX_WHEELS);
    this.wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wheels.frustumCulled = false;
    this.wheels.castShadow = true;
    this.wheels.setColorAt(0, new THREE.Color(1, 1, 1));
    this.shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: contactShadowTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    }), 256);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -.5), new THREE.MeshBasicMaterial({
      map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#fff2c4',
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }), 256);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 3;
    this.group.add(this.wheels, this.shadows, this.beams);
  }

  private batch(kind: TDVehicleKind, ghost: boolean) {
    const map = ghost ? this.ghost : this.solid;
    let b = map.get(kind);
    if (!b) map.set(kind, b = new Batch(this.group, buildVehicleModel(kind), ghost ? this.ghostMat : this.solidMat, ghost ? this.depthMat : undefined));
    return b;
  }

  begin() {
    this.wheelCount = this.shadowCount = this.beamCount = 0;
    this.anchors.length = 0;
  }

  add(frame: RoadFrame, v: VehicleDraw, nowMs: number) {
    const spec = TD_VEHICLE_SPECS[v.kind];
    const model = buildVehicleModel(v.kind);
    const lift = v.lift ?? 0;
    frame.point(v.s, v.lateral, lift, this.p);
    const yaw = frame.heading(v.s) + v.heading + (v.direction === -1 ? Math.PI : 0);
    const grade = (frame.surface(v.s + 1, v.lateral) - frame.surface(v.s - 1, v.lateral)) / 2;
    const pitch = Math.atan(grade) * v.direction + (v.pitch ?? 0);
    const roll = -(v.lean) + (v.roll ?? 0);
    this.e.set(pitch, -yaw, roll, 'YXZ');
    this.q.setFromEuler(this.e);
    this.v.set(this.p[0], this.p[1], this.p[2]);
    this.m.compose(this.v, this.q, this.sc.set(1, 1, 1));
    const ghost = v.alpha < .99;
    const blinkOn = Math.floor(nowMs / 220) % 2 === 0;
    const head = v.highBeam ? 1.4 : this.night ? 1 : .04;
    const lamps: [number, number, number, number] = [
      v.braking ? 1.2 : this.night ? .45 : .08,
      v.blinker === -1 && blinkOn ? 1.3 : 0,
      v.blinker === 1 && blinkOn ? 1.3 : 0,
      head,
    ];
    this.batch(v.kind, ghost).push(this.m, this.c1.set(v.color), this.c2.set(v.helmet), this.c3.set(v.jacket), lamps, v.shade, v.alpha);

    // Wheels: steer the front ones, spin all of them.
    for (const spot of model.wheels) {
      // Capacity, not wheels.count: end() shrinks count to what was drawn.
      if (this.wheelCount >= VehicleLayer.MAX_WHEELS) break;
      const spin = v.wheelPhase * .34 / spot.radius;
      this.w.makeTranslation(spot.x, spot.y, spot.z);
      if (spot.steer) this.w.multiply(this.r.makeRotationY(-v.steer));
      this.w.multiply(this.r.makeRotationX(-spin));
      this.w.scale(this.sc.set(spot.width, spot.radius, spot.radius));
      this.w.premultiply(this.m);
      this.wheels.setMatrixAt(this.wheelCount, this.w);
      this.wheels.setColorAt(this.wheelCount, this.grey.setScalar(v.shade));
      this.wheelCount++;
    }

    // Contact shadow under the footprint (lies on the surface, not on the wreck).
    if (this.shadowCount < 256 && lift < 1.5) {
      frame.point(v.s, v.lateral, .02, this.p);
      this.e.set(Math.atan(grade) * v.direction, -yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      const k = spec.isTwoWheeler ? 1.4 : 1.18;
      this.w.compose(this.v.set(this.p[0], this.p[1], this.p[2]), this.q, this.sc.set(spec.width * k, 1, spec.length * 1.1));
      this.shadows.setMatrixAt(this.shadowCount++, this.w);
    }

    // Headlight footprint on the road ahead at night or on high beam.
    if ((this.night || v.highBeam) && this.beamCount < 256 && lift < .5) {
      const range = v.beamRange ?? 10;
      const front = -spec.length / 2;
      this.v.set(0, .03 - lift, front).applyMatrix4(this.m);
      this.e.set(Math.atan(grade) * v.direction, -yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.w.compose(this.v, this.q, this.sc.set(Math.max(3.2, spec.width * 2.2), 1, range));
      this.beams.setMatrixAt(this.beamCount++, this.w);
    }
  }

  end() {
    for (const b of this.solid.values()) b.flush();
    for (const b of this.ghost.values()) b.flush();
    this.wheels.count = this.wheelCount;
    this.wheels.instanceMatrix.needsUpdate = true;
    if (this.wheels.instanceColor) this.wheels.instanceColor.needsUpdate = true;
    this.shadows.count = this.shadowCount;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.beams.count = this.beamCount;
    this.beams.instanceMatrix.needsUpdate = true;
    (this.beams.material as THREE.MeshBasicMaterial).opacity = this.night ? .55 : .3;
  }

  /** Build every model up front so the first race frame never stalls on geometry. */
  warm(kinds: TDVehicleKind[]) {
    for (const k of kinds) { this.batch(k, false); }
  }
}

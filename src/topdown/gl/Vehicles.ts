import * as THREE from 'three/webgpu';
import { attribute, float, materialColor, materialOpacity, select, varying, vec2, vec3, vec4 } from 'three/tsl';
import { TD_VEHICLE_SPECS, type TDVehicleKind } from '../TopDownTypes';
import { buildVehicleModel, buildWheelGeometry, SLOT, type VehicleModel, type WheelSpot } from './VehicleModels';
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

type SlotId = (typeof SLOT)[Exclude<keyof typeof SLOT, 'fixed'>];

/**
 * One mesh of a vehicle. `surface` says how it is coloured:
 * - 'vertex': a vec4 `slotColor` attribute holds the vertex colour and, in w, the SLOT;
 * - a SLOT number: the whole mesh is that slot, e.g. a glTF mesh whose material is "paint";
 * - a material: fixed PBR colours, still darkened in tunnels and faded for ghosts.
 */
export interface VehiclePart {
  geometry: THREE.BufferGeometry;
  surface: 'vertex' | SlotId | THREE.MeshStandardMaterial;
}

/** What the batch draws for one vehicle kind. A glTF loader only has to produce this. */
export interface VehicleAsset { parts: VehiclePart[]; wheels: WheelSpot[] }

/** The procedural model as one 'vertex' part. Colour and slot share an attribute (see Batch). */
export function assetFromModel(model: VehicleModel): VehicleAsset {
  const src = model.geometry;
  const color = src.getAttribute('color'), slot = src.getAttribute('slot');
  const packed = new Float32Array(color.count * 4);
  for (let i = 0; i < color.count; i++) {
    packed[i * 4] = color.getX(i); packed[i * 4 + 1] = color.getY(i); packed[i * 4 + 2] = color.getZ(i); packed[i * 4 + 3] = slot.getX(i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', src.getAttribute('position'));
  geometry.setAttribute('normal', src.getAttribute('normal'));
  geometry.setAttribute('slotColor', new THREE.BufferAttribute(packed, 4));
  geometry.index = src.index;
  return { parts: [{ geometry, surface: 'vertex' }], wheels: model.wheels };
}

/**
 * Per-instance data, one interleaved buffer read as four vec4s:
 * iA = paint rgb + shade, iB = helmet rgb + alpha, iC = jacket rgb, iD = lamps
 * (brake, blink left, blink right, head). WebGPU allows 8 vertex buffers per draw
 * and three keeps the instance matrix on the fast shared path only while the
 * geometry has at most 7 attributes, hence the packing.
 */
const STRIDE = 16;
const INSTANCE = ['iA', 'iB', 'iC', 'iD'] as const;

const inst = (name: typeof INSTANCE[number]) => attribute<'vec4'>(name, 'vec4');

/**
 * Slot colours from per-instance attributes. Standard (PBR) so paint and helmets
 * pick up a sun highlight and sky reflection; trim, tyres and glass stay rough.
 * Worked out per vertex: a triangle never mixes slots.
 */
function slotMaterial(source: 'vertex' | SlotId, ghost: boolean) {
  const mat = new THREE.MeshStandardNodeMaterial({ transparent: ghost, depthWrite: !ghost });
  const packed = attribute<'vec4'>('slotColor', 'vec4');
  const slot = source === 'vertex' ? packed.w : float(source);
  const base = source === 'vertex' ? packed.xyz : vec3(1);
  const is = (n: number) => slot.greaterThan(n - .5).and(slot.lessThan(n + .5));
  const lamps = inst('iD');
  const amber = vec3(.4, .22, .02);
  const color = select(is(SLOT.paint), inst('iA').xyz,
    select(is(SLOT.helmet), inst('iB').xyz,
      select(is(SLOT.jacket), inst('iC').xyz,
        select(is(SLOT.brake), vec3(.32, .02, .02),
          select(is(SLOT.blinkL).or(is(SLOT.blinkR)), amber,
            select(slot.greaterThan(SLOT.head - .5), vec3(.75, .75, .68), base))))));
  const emit = select(is(SLOT.brake), vec3(1, .06, .04).mul(lamps.x),
    select(is(SLOT.blinkL), vec3(1, .5, .04).mul(lamps.y),
      select(is(SLOT.blinkR), vec3(1, .5, .04).mul(lamps.z),
        select(slot.greaterThan(SLOT.head - .5), vec3(1, .93, .75).mul(lamps.w), vec3(0)))));
  // x = roughness, y = metalness. Paint and helmets are glossy, everything else matte.
  const surface = select(is(SLOT.paint), vec2(.32, .2), select(is(SLOT.helmet), vec2(.28, 0), vec2(.78, 0)));
  const shade = varying(vec2(inst('iA').w, inst('iB').w));
  mat.colorNode = vec4(varying(color).mul(shade.x), 1);
  mat.opacityNode = shade.y;
  mat.emissiveNode = varying(emit);
  const surf = varying(surface);
  mat.roughnessNode = surf.x;
  mat.metalnessNode = surf.y;
  return mat;
}

/** A fixed glTF material, darkened and faded per instance like the slot parts. */
function fixedMaterial(src: THREE.MeshStandardMaterial, ghost: boolean) {
  const mat = new THREE.MeshStandardNodeMaterial({ transparent: ghost || src.transparent, depthWrite: !ghost && src.depthWrite });
  const keys = ['color', 'map', 'roughness', 'metalness', 'roughnessMap', 'metalnessMap', 'normalMap', 'normalScale',
    'emissive', 'emissiveMap', 'emissiveIntensity', 'aoMap', 'aoMapIntensity', 'alphaMap', 'opacity', 'vertexColors', 'side'] as const;
  for (const k of keys) (mat as unknown as Record<string, unknown>)[k] = src[k];
  const shade = varying(vec2(inst('iA').w, inst('iB').w));
  mat.colorNode = materialColor.mul(vec4(shade.x, shade.x, shade.x, 1));
  mat.opacityNode = materialOpacity.mul(shade.y);
  return mat;
}

class Materials {
  private slot = new Map<string, THREE.Material>();
  private fixed = new WeakMap<THREE.Material, [THREE.Material?, THREE.Material?]>();
  readonly depth = new THREE.MeshBasicNodeMaterial({ colorWrite: false });

  for(surface: VehiclePart['surface'], ghost: boolean): THREE.Material {
    if (typeof surface === 'object') {
      let pair = this.fixed.get(surface);
      if (!pair) this.fixed.set(surface, pair = []);
      return pair[+ghost] ??= fixedMaterial(surface, ghost);
    }
    const key = surface + (ghost ? 'g' : 's');
    let m = this.slot.get(key);
    if (!m) this.slot.set(key, m = slotMaterial(surface, ghost));
    return m;
  }
}

/**
 * Every instance of one vehicle kind, solid or ghost: one InstancedMesh per part,
 * all sharing the instance matrices and the per-instance data.
 */
class Batch {
  private meshes: THREE.InstancedMesh[] = [];
  private matrix!: THREE.InstancedBufferAttribute;
  private data!: THREE.InstancedInterleavedBuffer;
  count = 0;
  private cap = 0;

  constructor(private readonly parent: THREE.Group, private readonly asset: VehicleAsset,
    private readonly materials: Materials, private readonly ghost: boolean) {
    this.grow(16);
  }

  private grow(cap: number) {
    this.dispose();
    this.cap = cap;
    this.matrix = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16).setUsage(THREE.DynamicDrawUsage);
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage);
    for (const part of this.asset.parts) {
      const geo = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(part.geometry.attributes)) geo.setAttribute(name, a);
      geo.index = part.geometry.index;
      INSTANCE.forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4)));
      const add = (material: THREE.Material, order: number) => {
        const mesh = new THREE.InstancedMesh(geo, material, cap);
        mesh.instanceMatrix = this.matrix;
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.renderOrder = order;
        this.meshes.push(mesh);
        this.parent.add(mesh);
        return mesh;
      };
      if (this.ghost) {
        // Ghost cars: a depth-only pass first, so only the front-most surface is blended.
        add(this.materials.depth, 5);
        add(this.materials.for(part.surface, true), 6);
      } else {
        // Solid vehicles cast and receive sun shadows; ghosts do neither.
        const mesh = add(this.materials.for(part.surface, false), 0);
        mesh.castShadow = mesh.receiveShadow = true;
      }
    }
  }

  push(m: THREE.Matrix4, paint: THREE.Color, helmet: THREE.Color, jacket: THREE.Color, lamps: [number, number, number, number], shade: number, alpha: number) {
    if (this.count >= this.cap) {
      const n = this.count;
      const matrices = this.matrix.array.slice(0, n * 16), data = this.data.array.slice(0, n * STRIDE);
      this.grow(this.cap * 2);
      (this.matrix.array as Float32Array).set(matrices);
      (this.data.array as Float32Array).set(data);
      this.count = n;
    }
    const i = this.count++;
    m.toArray(this.matrix.array, i * 16);
    const d = this.data.array as Float32Array, o = i * STRIDE;
    d[o] = paint.r; d[o + 1] = paint.g; d[o + 2] = paint.b; d[o + 3] = shade;
    d[o + 4] = helmet.r; d[o + 5] = helmet.g; d[o + 6] = helmet.b; d[o + 7] = alpha;
    d[o + 8] = jacket.r; d[o + 9] = jacket.g; d[o + 10] = jacket.b;
    d[o + 12] = lamps[0]; d[o + 13] = lamps[1]; d[o + 14] = lamps[2]; d[o + 15] = lamps[3];
  }

  flush() {
    for (const m of this.meshes) m.count = this.count;
    if (!this.count) return;
    for (const [a, size] of [[this.matrix, 16], [this.data, STRIDE]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * size);
      a.needsUpdate = true;
    }
    this.count = 0;
  }

  /** Drops the meshes. Their part attributes stay alive: other batches and the next grow() share them. */
  dispose() {
    for (const m of this.meshes) this.parent.remove(m);
    this.meshes = [];
  }
}

/** Every vehicle in the scene: traffic, rivals, ghosts and the player. */
export class VehicleLayer {
  readonly group = new THREE.Group();
  private solid = new Map<TDVehicleKind, Batch>();
  private ghost = new Map<TDVehicleKind, Batch>();
  private materials = new Materials();
  private assets = new Map<TDVehicleKind, VehicleAsset>();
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

  private asset(kind: TDVehicleKind) {
    let a = this.assets.get(kind);
    if (!a) this.assets.set(kind, a = assetFromModel(buildVehicleModel(kind)));
    return a;
  }

  private batch(kind: TDVehicleKind, ghost: boolean) {
    const map = ghost ? this.ghost : this.solid;
    let b = map.get(kind);
    if (!b) map.set(kind, b = new Batch(this.group, this.asset(kind), this.materials, ghost));
    return b;
  }

  /** Draw `kind` with another asset from the next frame on, e.g. a loaded glTF model. */
  useAsset(kind: TDVehicleKind, asset: VehicleAsset) {
    this.assets.set(kind, asset);
    for (const map of [this.solid, this.ghost]) { map.get(kind)?.dispose(); map.delete(kind); }
  }

  begin() {
    this.wheelCount = this.shadowCount = this.beamCount = 0;
    this.anchors.length = 0;
  }

  add(frame: RoadFrame, v: VehicleDraw, nowMs: number) {
    const spec = TD_VEHICLE_SPECS[v.kind];
    const model = this.asset(v.kind);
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

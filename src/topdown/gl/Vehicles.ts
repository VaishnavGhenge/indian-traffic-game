import * as THREE from 'three/webgpu';
import {
  mix, smoothstep, clamp, array, attribute, cos, cross, dot, float, int, max, normalLocal, positionLocal, renderGroup, select, sin, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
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
  /** The car the camera follows: always the full model. */
  hero?: boolean;
  highBeam?: boolean;
  beamRange?: number;
  shade: number;
}

/**
 * Every vehicle mesh carries a vec4 `slotColor` attribute: rgb is the base colour
 * with baked AO multiplied in (for slots that take a per-instance colour, the AO
 * alone; for GLOW, the emitted colour), or for textured parts (u, v, ao). w packs,
 * as an exact integer below 2^24, clear * 65536 + rig * 4096 + slot * 256 +
 * roughness * 16 + metalness, with clear (1 - opacity), roughness and metalness
 * quantised to 0..15. `rig` selects a wheel or spinner of the vehicle's Rig (0 = rigid).
 */
export function packCode(slot: number, roughness: number, metalness: number, rig = 0, opacity = 1) {
  const q = (v: number) => Math.max(0, Math.min(15, Math.round(v * 15)));
  return q(1 - opacity) * 65536 + rig * 4096 + slot * 256 + q(roughness) * 16 + q(metalness);
}

/** Self-lit fixed surface (LED boards, lit signs): drawn in the main part instead of a part of its own. */
export const GLOW = 8;

/** How a part is shaded beyond the packed per-vertex values. */
export interface PartLook {
  /** Blended at this opacity; no shadow, no depth write. Untextured glass instead packs its opacity per vertex. */
  opacity?: number;
  doubleSided?: boolean;
  /** Base colour from this texture times `tint`; slotColor is then (u, v, ao, code). Its alpha cuts holes, and lamp slots light it up. */
  map?: THREE.Texture;
  tint?: THREE.Color;
  /** The texture's navy areas take the car's paint: a whole grid can share one team livery. */
  livery?: boolean;
}

export interface VehiclePart { geometry: THREE.BufferGeometry; look?: PartLook }

/**
 * Wheels and other moving parts, as uniforms of the vehicle's materials. Entry i
 * (1-based, 0 is rigid) is `pivot` = (x, y, z, rate) and `axis` = (x, y, z, mode):
 * mode 1 spins at rate * wheel phase about the axis, mode 2 also steers about Y,
 * mode 3 spins at rate * seconds (a mixer drum).
 */
export interface Rig { pivot: THREE.Vector4[]; axis: THREE.Vector4[] }
export const RIG_SIZE = 10;
export const RIG_WHEEL = 1, RIG_STEER = 2, RIG_SPIN = 3;

export function emptyRig(): Rig {
  const zero = () => Array.from({ length: RIG_SIZE }, () => new THREE.Vector4(0, 0, 0, 0));
  return { pivot: zero(), axis: zero() };
}

/**
 * What the batches draw for one vehicle kind. A loaded model has `far`, and its
 * parts carry their own wheels, turned by `rig`; a procedural one has no `far`
 * and its `wheels` are drawn by the shared procedural wheel mesh.
 */
export interface VehicleAsset {
  /** Full detail (LOD0). */
  parts: VehiclePart[];
  /** Between the two, for models detailed enough to need it. */
  mid?: VehiclePart[];
  /** Low detail for distance. */
  far?: VehiclePart[];
  wheels: WheelSpot[];
  rig: Rig;
  /** Top of the model in metres, rider included. */
  height: number;
}

const LAMP_COLORS: Partial<Record<number, [number, number, number]>> = {
  [SLOT.brake]: [.32, .02, .02], [SLOT.blinkL]: [.4, .22, .02], [SLOT.blinkR]: [.4, .22, .02], [SLOT.head]: [.75, .75, .68],
};
/** Roughness and metalness of the procedural models' slots: paint and helmets glossy, the rest matte. */
const PROC_SURFACE: Partial<Record<number, [number, number]>> = { [SLOT.paint]: [.32, .2], [SLOT.helmet]: [.28, 0] };

/** The procedural model as one part in the packed format. */
export function assetFromModel(model: VehicleModel): VehicleAsset {
  const src = model.geometry;
  const color = src.getAttribute('color'), slot = src.getAttribute('slot');
  const packed = new Float32Array(color.count * 4);
  for (let i = 0; i < color.count; i++) {
    const s = slot.getX(i);
    const lamp = LAMP_COLORS[s];
    const [r, m] = PROC_SURFACE[s] ?? [.78, 0];
    packed[i * 4] = lamp ? lamp[0] : color.getX(i);
    packed[i * 4 + 1] = lamp ? lamp[1] : color.getY(i);
    packed[i * 4 + 2] = lamp ? lamp[2] : color.getZ(i);
    packed[i * 4 + 3] = packCode(s, r, m);
  }
  const geometry = vehicleGeometry(src.getAttribute('position'), src.getAttribute('normal'), packed, src.index);
  if (!src.boundingBox) src.computeBoundingBox();
  return { parts: [{ geometry }], wheels: model.wheels, rig: EMPTY_RIG, height: src.boundingBox!.max.y };
}

const EMPTY_RIG = emptyRig();

/**
 * Position, normal and slotColor interleaved in one buffer: each draw then binds
 * three vertex buffers (this, the instance data and the matrices) instead of five.
 */
export function vehicleGeometry(position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  normal: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, packed: Float32Array, index: THREE.BufferAttribute | null) {
  const n = position.count;
  const data = new Float32Array(n * 10);
  for (let i = 0; i < n; i++) {
    const o = i * 10;
    data[o] = position.getX(i); data[o + 1] = position.getY(i); data[o + 2] = position.getZ(i);
    data[o + 3] = normal.getX(i); data[o + 4] = normal.getY(i); data[o + 5] = normal.getZ(i);
    data[o + 6] = packed[i * 4]; data[o + 7] = packed[i * 4 + 1]; data[o + 8] = packed[i * 4 + 2]; data[o + 9] = packed[i * 4 + 3];
  }
  const buffer = new THREE.InterleavedBuffer(data, 10);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  geometry.setAttribute('slotColor', new THREE.InterleavedBufferAttribute(buffer, 4, 6));
  geometry.index = index;
  return geometry;
}

/**
 * Per-instance data, one interleaved buffer read as four vec4s:
 * iA = paint rgb + shade, iB = helmet rgb + alpha, iC = jacket rgb + wheel phase,
 * iD = brake, blinker (- left, + right), steer, head lamps. WebGPU allows 8 vertex
 * buffers per draw and three keeps the instance matrix on the shared path only while
 * the geometry has at most 7 attributes: position, normal, slotColor and these four.
 */
const STRIDE = 16;
const INSTANCE = ['iA', 'iB', 'iC', 'iD'] as const;

const inst = (name: typeof INSTANCE[number]) => attribute<'vec4'>(name, 'vec4');
// In the render group: an object-group uniform that changes every frame re-uploads
// its whole group once per draw.
const seconds = uniform(0).setGroup(renderGroup);

/**
 * A kind's rig as shader constants. Uniform arrays would be re-uploaded on every
 * draw, every frame (three always reports buffer bindings as changed), and the
 * rig never changes once the model is built.
 */
interface RigNodes { pivot: ReturnType<typeof array>; axis: ReturnType<typeof array> }

function rigNodes(rig: Rig): RigNodes | undefined {
  if (!rig.axis.some(a => a.w > 0)) return undefined;
  const consts = (v: THREE.Vector4[]) => array(v.map(e => vec4(e.x, e.y, e.z, e.w)));
  return { pivot: consts(rig.pivot), axis: consts(rig.axis) };
}

/**
 * Turns wheel and spinner vertices about their pivot before three applies the
 * instance matrix. Shadow passes use three's own depth material, so shadows show
 * the wheels unrotated, which for round wheels is the same silhouette.
 */
function applyRig(rig: RigNodes) {
  const code = attribute<'vec4'>('slotColor', 'vec4').w.add(.5);
  const index = int(code.sub(code.div(65536).floor().mul(65536)).div(4096).floor());
  const pivot = rig.pivot.element(index) as THREE.Node<'vec4'>, axis = rig.axis.element(index) as THREE.Node<'vec4'>;
  const mode = axis.w;
  const angle = select(mode.greaterThan(2.5), seconds, inst('iC').w).mul(pivot.w);
  const steer = select(mode.greaterThan(1.5).and(mode.lessThan(2.5)), inst('iD').z.negate(), float(0));
  const k = axis.xyz, c = cos(angle), s = sin(angle), cy = cos(steer), sy = sin(steer);
  const turn = (v: THREE.Node<'vec3'>) => {
    const r = v.mul(c).add(cross(k, v).mul(s)).add(k.mul(dot(k, v).mul(c.oneMinus())));
    return vec3(r.x.mul(cy).add(r.z.mul(sy)), r.y, r.z.mul(cy).sub(r.x.mul(sy)));
  };
  positionLocal.assign(turn(positionLocal.sub(pivot.xyz)).add(pivot.xyz));
  normalLocal.assign(turn(normalLocal));
}

class RiggedStandardMaterial extends THREE.MeshStandardNodeMaterial {
  constructor(private readonly rig: RigNodes | undefined, params: THREE.MeshStandardNodeMaterialParameters) { super(params); }
  setupPosition(builder: THREE.NodeBuilder) { if (this.rig) applyRig(this.rig); return super.setupPosition(builder); }
}

class RiggedDepthMaterial extends THREE.MeshBasicNodeMaterial {
  constructor(private readonly rig: RigNodes | undefined) { super({ colorWrite: false }); }
  setupPosition(builder: THREE.NodeBuilder) { if (this.rig) applyRig(this.rig); return super.setupPosition(builder); }
}

/** Slot colours from per-instance attributes, fixed colours from the packed vertex values. */
function vehicleMaterial(look: PartLook, rig: RigNodes | undefined, ghost: boolean) {
  const blended = look.opacity !== undefined && look.opacity < 1;
  const mat = new RiggedStandardMaterial(rig, {
    transparent: ghost || blended, depthWrite: !ghost && !blended, side: look.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    // Two-sided parts in one pass rather than three's back-then-front pair.
    forceSinglePass: true,
    // Packed glass opacity becomes MSAA coverage, so glass draws in the opaque pass, unsorted.
    alphaToCoverage: !ghost && !blended,
  });
  const packed = attribute<'vec4'>('slotColor', 'vec4');
  const code = packed.w.add(.5);
  const clear = code.div(65536).floor();
  const rest = code.sub(code.div(4096).floor().mul(4096));
  const slot = rest.div(256).floor();
  const r16 = rest.sub(slot.mul(256));
  const rq = r16.div(16).floor();
  const mq = r16.sub(rq.mul(16)).floor();
  const base = look.map ? vec3(packed.z) : packed.xyz;
  const is = (n: number) => slot.greaterThan(n - .5).and(slot.lessThan(n + .5));
  const lamps = inst('iD');
  const color = select(is(SLOT.paint), inst('iA').xyz.mul(base),
    select(is(SLOT.helmet), inst('iB').xyz.mul(base),
      select(is(SLOT.jacket), inst('iC').xyz.mul(base),
        select(is(GLOW), base.mul(.2), base))));
  const emit = select(is(SLOT.brake), vec3(1, .06, .04).mul(lamps.x),
    select(is(SLOT.blinkL), vec3(1, .5, .04).mul(max(lamps.y.negate(), 0)),
      select(is(SLOT.blinkR), vec3(1, .5, .04).mul(max(lamps.y, 0)),
        select(is(SLOT.head), vec3(1, .93, .75).mul(lamps.w),
          select(is(GLOW), base, vec3(0))))));
  const shade = varying(vec2(inst('iA').w, inst('iB').w));
  let rgb = varying(color).mul(shade.x);
  let glow: THREE.Node<'vec3'> = varying(emit);
  let opacity: THREE.Node<'float'> = shade.y.mul(varying(clear.div(15).oneMinus()));
  if (look.map) {
    const t = look.tint ?? new THREE.Color(1, 1, 1);
    const texel = texture(look.map, varying(packed.xy));
    let painted: THREE.Node<'vec3'> = texel.rgb;
    if (look.livery) {
      const navy = smoothstep(.004, .014, texel.b.sub(max(texel.r, texel.g).mul(1.5))).mul(smoothstep(.1, .2, texel.b).oneMinus());
      painted = mix(texel.rgb, varying(inst('iA').xyz).mul(clamp(texel.b.div(.045), .4, 1.1)), navy);
    }
    rgb = rgb.mul(painted).mul(vec3(t.r, t.g, t.b));
    // A lit lamp keeps the reflector's own pattern of bright and dark.
    glow = glow.mul(max(texel.r, max(texel.g, texel.b)).mul(1.4).add(.12));
    opacity = opacity.mul(texel.a);
  }
  mat.colorNode = vec4(rgb, 1);
  mat.opacityNode = blended ? opacity.mul(look.opacity!) : opacity;
  mat.emissiveNode = glow;
  const surf = varying(vec2(rq.div(15), mq.div(15)));
  mat.roughnessNode = surf.x;
  mat.metalnessNode = surf.y;
  return mat;
}

function lookKey(look: PartLook | undefined) {
  if (!look) return '';
  return [look.opacity ?? 1, look.doubleSided ? 2 : 1, look.map?.uuid ?? '', look.tint?.getHexString() ?? '', look.livery ? 1 : 0].join('|');
}

class Materials {
  private rigs = new WeakMap<Rig, { nodes: RigNodes | undefined; byLook: Map<string, THREE.Material>; depth?: THREE.Material }>();

  private entry(rig: Rig) {
    let e = this.rigs.get(rig);
    if (!e) {
      e = { nodes: rigNodes(rig), byLook: new Map() };
      this.rigs.set(rig, e);
    }
    return e;
  }

  for(look: PartLook | undefined, rig: Rig, ghost: boolean): THREE.Material {
    const e = this.entry(rig);
    const key = lookKey(look) + (ghost ? 'g' : 's');
    let m = e.byLook.get(key);
    if (!m) e.byLook.set(key, m = vehicleMaterial(look ?? {}, e.nodes, ghost));
    return m;
  }

  depth(rig: Rig): THREE.Material {
    const e = this.entry(rig);
    return e.depth ??= new RiggedDepthMaterial(e.nodes);
  }
}

/**
 * Every instance of one vehicle kind at one level of detail, solid or ghost: one
 * InstancedMesh per part, all sharing the instance matrices and per-instance data.
 */
class Batch {
  private meshes: THREE.InstancedMesh[] = [];
  private matrix!: THREE.InstancedBufferAttribute;
  private data!: THREE.InstancedInterleavedBuffer;
  count = 0;
  /** Instances at the front of the buffers that can shade the sun's shadow square; the shadow pass draws only these. */
  private casters = 0;
  private shadowCount = 0;
  private cap = 0;

  constructor(private readonly parent: THREE.Object3D, private readonly parts: VehiclePart[], private readonly rig: Rig,
    private readonly materials: Materials, private readonly ghost: boolean) {
    this.grow(16);
  }

  private grow(cap: number) {
    this.dispose();
    this.cap = cap;
    this.matrix = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16).setUsage(THREE.DynamicDrawUsage);
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE).setUsage(THREE.DynamicDrawUsage);
    for (const part of this.parts) {
      const geo = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(part.geometry.attributes)) geo.setAttribute(name, a);
      geo.index = part.geometry.index;
      INSTANCE.forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.data, 4, i * 4)));
      const add = (material: THREE.Material, order: number) => {
        const mesh = new THREE.InstancedMesh(geo, material, cap);
        mesh.instanceMatrix = this.matrix;
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.visible = false;
        mesh.renderOrder = order;
        this.meshes.push(mesh);
        this.parent.add(mesh);
        return mesh;
      };
      const blended = part.look?.opacity !== undefined && part.look.opacity < 1;
      if (this.ghost) {
        // Ghost cars: a depth-only pass first, so only the front-most surface is blended.
        add(this.materials.depth(this.rig), 5);
        add(this.materials.for(part.look, this.rig, true), 6);
      } else {
        // Solid vehicles cast and receive sun shadows (blended parts only receive); ghosts do neither.
        const mesh = add(this.materials.for(part.look, this.rig, false), 0);
        mesh.userData.casts = !blended;
        let all = 0;
        mesh.onBeforeShadow = () => { all = mesh.count; mesh.count = this.shadowCount; };
        mesh.onAfterShadow = () => { mesh.count = all; };
        mesh.receiveShadow = true;
      }
    }
  }

  push(m: THREE.Matrix4, paint: THREE.Color, helmet: THREE.Color, jacket: THREE.Color, lamps: readonly number[], phase: number, shade: number, alpha: number, casts = true) {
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
    d[o + 8] = jacket.r; d[o + 9] = jacket.g; d[o + 10] = jacket.b; d[o + 11] = phase;
    d[o + 12] = lamps[0]; d[o + 13] = lamps[1]; d[o + 14] = lamps[2]; d[o + 15] = lamps[3];
    if (casts) this.swap(i, this.casters++);
  }

  private swap(i: number, j: number) {
    if (i === j) return;
    for (const [a, size] of [[this.matrix.array, 16], [this.data.array, STRIDE]] as const) {
      for (let k = 0; k < size; k++) { const t = a[i * size + k]; a[i * size + k] = a[j * size + k]; a[j * size + k] = t; }
    }
  }

  flush() {
    for (const m of this.meshes) {
      m.count = this.count;
      m.visible = this.count > 0;
      m.castShadow = m.userData.casts === true && this.casters > 0;
    }
    this.shadowCount = this.casters;
    this.casters = 0;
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

interface KindBatches { near: Batch; mid?: Batch; far?: Batch }

/**
 * Pixels per metre on screen below which a vehicle switches to its far model.
 * At 32 the far model's decimation error (2 to 3 cm) covers at most one pixel.
 */
export const LOD_PIXELS_PER_METRE = 32;
/** The same for the switch from the full model to the middle one. */
export const MID_PIXELS_PER_METRE = 95;

/** Every vehicle in the scene: traffic, rivals, ghosts and the player. */
export class VehicleLayer {
  readonly group = new THREE.Group();
  private solid = new Map<TDVehicleKind, KindBatches>();
  private ghost = new Map<TDVehicleKind, KindBatches>();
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
  private lamps = [0, 0, 0, 0];
  private cullSphere = new THREE.Sphere();
  night = false;
  /** Camera position and the distance beyond which vehicles use their far model; set per frame. */
  readonly eye = new THREE.Vector3();
  readonly shadowCenter = new THREE.Vector3();
  shadowReach = Infinity;
  frustum?: THREE.Frustum;
  lodDistance = Infinity;
  /** Called the first time a kind is drawn, to fetch models only the races that use them need. */
  onFirstUse?: (kind: TDVehicleKind) => void;
  /** See LOD_PIXELS_PER_METRE. */
  lodPixels = LOD_PIXELS_PER_METRE;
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
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -.5), new THREE.MeshBasicMaterial({
      map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#fff2c4',
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }), 256);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 3;
    this.group.add(this.wheels, this.shadows, this.beams);
    // Every mesh here stays at the origin; instances carry the positions.
    this.group.updateMatrixWorld = () => {};
  }

  private asset(kind: TDVehicleKind) {
    let a = this.assets.get(kind);
    if (!a) {
      this.assets.set(kind, a = assetFromModel(buildVehicleModel(kind)));
      this.onFirstUse?.(kind);
    }
    return a;
  }

  private batches(kind: TDVehicleKind, ghost: boolean) {
    const map = ghost ? this.ghost : this.solid;
    let b = map.get(kind);
    if (!b) map.set(kind, b = this.build(this.group, this.asset(kind), ghost));
    return b;
  }

  private build(parent: THREE.Object3D, asset: VehicleAsset, ghost: boolean): KindBatches {
    return {
      near: new Batch(parent, asset.parts, asset.rig, this.materials, ghost),
      mid: asset.mid && new Batch(parent, asset.mid, asset.rig, this.materials, ghost),
      far: asset.far && new Batch(parent, asset.far, asset.rig, this.materials, ghost),
    };
  }

  /** Model height in metres, rider included: the loaded model's once it is in. */
  height(kind: TDVehicleKind) { return this.asset(kind).height; }

  /** Draw `kind` with another asset from the next frame on, e.g. a loaded glTF model. */
  useAsset(kind: TDVehicleKind, asset: VehicleAsset) {
    const warm = this.solid.has(kind);
    this.assets.set(kind, asset);
    for (const map of [this.solid, this.ghost]) {
      const b = map.get(kind);
      b?.near.dispose(); b?.mid?.dispose(); b?.far?.dispose();
      map.delete(kind);
    }
    if (warm) this.batches(kind, false);
  }

  /**
   * One instance of every solid part of `asset`, in a group outside the scene, so
   * the renderer can compile its pipelines before the asset goes live.
   */
  preview(asset: VehicleAsset): { group: THREE.Group; dispose: () => void } {
    const group = new THREE.Group();
    const b = this.build(group, asset, false);
    const one = new THREE.Color(1, 1, 1);
    for (const batch of [b.near, b.mid, b.far]) {
      if (!batch) continue;
      batch.push(new THREE.Matrix4(), one, one, one, [0, 0, 0, 0], 0, 1, 1);
      batch.flush();
    }
    return { group, dispose: () => { b.near.dispose(); b.mid?.dispose(); b.far?.dispose(); } };
  }

  begin(nowMs = 0) {
    this.wheelCount = this.shadowCount = this.beamCount = 0;
    this.anchors.length = 0;
    seconds.value = nowMs / 1000;
  }

  add(frame: RoadFrame, v: VehicleDraw, nowMs: number) {
    const spec = TD_VEHICLE_SPECS[v.kind];
    const model = this.asset(v.kind);
    const lift = v.lift ?? 0;
    frame.point(v.s, v.lateral, lift, this.p);
    this.v.set(this.p[0], this.p[1], this.p[2]);
    const radius = Math.max(spec.length, spec.width) * .75 + 1.5;
    const ghost = v.alpha < .99;
    const shadowLim = this.shadowReach + radius;
    const inShadow = !ghost && this.shadowReach > 0 &&
      (this.shadowReach === Infinity || this.v.distanceToSquared(this.shadowCenter) <= shadowLim * shadowLim);
    let inView = true;
    if (this.frustum) {
      this.cullSphere.center.set(this.p[0], this.p[1] + spec.height * .5, this.p[2]);
      this.cullSphere.radius = radius + (this.night || v.highBeam ? (v.beamRange ?? 10) : 0);
      inView = this.frustum.intersectsSphere(this.cullSphere);
      if (!inView && !inShadow) return;
    }
    const yaw = frame.heading(v.s) + v.heading + (v.direction === -1 ? Math.PI : 0);
    const grade = (frame.surface(v.s + 1, v.lateral) - frame.surface(v.s - 1, v.lateral)) / 2;
    const pitch = Math.atan(grade) * v.direction + (v.pitch ?? 0);
    const roll = -(v.lean) + (v.roll ?? 0);
    this.e.set(pitch, -yaw, roll, 'YXZ');
    this.q.setFromEuler(this.e);
    const d2 = this.v.distanceToSquared(this.eye), midDistance = this.lodDistance * this.lodPixels / MID_PIXELS_PER_METRE;
    const far = !!model.far && !v.hero && (!inView || d2 > this.lodDistance * this.lodDistance);
    const mid = !!model.mid && !v.hero && !far && d2 > midDistance * midDistance;
    this.m.compose(this.v, this.q, this.sc.set(1, 1, 1));
    const blinkOn = Math.floor(nowMs / 220) % 2 === 0;
    const lamps = this.lamps;
    lamps[0] = v.braking ? 1.2 : this.night ? .45 : .08;
    lamps[1] = blinkOn ? v.blinker * 1.3 : 0;
    lamps[2] = v.steer;
    lamps[3] = v.highBeam ? 1.4 : this.night ? 1 : .04;
    const phase = v.wheelPhase * .34;
    const set = this.batches(v.kind, ghost);
    (far ? set.far! : mid ? set.mid! : set.near).push(this.m, this.c1.set(v.color), this.c2.set(v.helmet), this.c3.set(v.jacket), lamps, phase, v.shade, v.alpha, inShadow);

    // Procedural wheels: steer the front ones, spin all of them. Loaded models turn their own.
    if (!model.far) {
      for (const spot of model.wheels) {
        // Capacity, not wheels.count: end() shrinks count to what was drawn.
        if (this.wheelCount >= VehicleLayer.MAX_WHEELS) break;
        this.w.makeTranslation(spot.x, spot.y, spot.z);
        if (spot.steer) this.w.multiply(this.r.makeRotationY(-v.steer));
        this.w.multiply(this.r.makeRotationX(-phase / spot.radius));
        this.w.scale(this.sc.set(spot.width, spot.radius, spot.radius));
        this.w.premultiply(this.m);
        this.wheels.setMatrixAt(this.wheelCount, this.w);
        this.wheels.setColorAt(this.wheelCount, this.grey.setScalar(v.shade));
        this.wheelCount++;
      }
    }

    // Contact shadow under the footprint (lies on the surface, not on the wreck).
    if (inView && this.shadowCount < 256 && lift < 1.5) {
      frame.point(v.s, v.lateral, .02, this.p);
      this.e.set(Math.atan(grade) * v.direction, -yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      const k = spec.isTwoWheeler ? 1.4 : 1.18;
      this.w.compose(this.v.set(this.p[0], this.p[1], this.p[2]), this.q, this.sc.set(spec.width * k, 1, spec.length * 1.1));
      this.shadows.setMatrixAt(this.shadowCount++, this.w);
    }

    // Headlight footprint on the road ahead at night or on high beam. An F1 car has no headlights.
    if (inView && v.kind !== 'f1' && (this.night || v.highBeam) && this.beamCount < 256 && lift < .5) {
      const range = v.beamRange ?? 10;
      const front = -spec.length / 2;
      this.v.set(0, .04 - lift, front).applyMatrix4(this.m);
      // Follows the road it covers, not the slope under the car, and rises a little so a crest doesn't cut through it.
      const along = Math.cos(v.heading) * v.direction, from = v.s - along * front;
      const rise = frame.surface(from + along * range, v.lateral) - frame.surface(from, v.lateral) + .1;
      this.e.set(Math.atan(rise / range), -yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.w.compose(this.v, this.q, this.sc.set(Math.max(3.2, spec.width * 2.2), 1, range));
      this.beams.setMatrixAt(this.beamCount++, this.w);
    }
  }

  end() {
    for (const map of [this.solid, this.ghost]) for (const b of map.values()) { b.near.flush(); b.mid?.flush(); b.far?.flush(); }
    this.wheels.count = this.wheelCount;
    this.wheels.visible = this.wheelCount > 0;
    if (this.wheelCount > 0) {
      this.wheels.instanceMatrix.clearUpdateRanges();
      this.wheels.instanceMatrix.addUpdateRange(0, this.wheelCount * 16);
      this.wheels.instanceMatrix.needsUpdate = true;
      if (this.wheels.instanceColor) {
        this.wheels.instanceColor.clearUpdateRanges();
        this.wheels.instanceColor.addUpdateRange(0, this.wheelCount * 3);
        this.wheels.instanceColor.needsUpdate = true;
      }
    }
    this.shadows.count = this.shadowCount;
    this.shadows.visible = this.shadowCount > 0;
    if (this.shadowCount > 0) {
      this.shadows.instanceMatrix.clearUpdateRanges();
      this.shadows.instanceMatrix.addUpdateRange(0, this.shadowCount * 16);
      this.shadows.instanceMatrix.needsUpdate = true;
    }
    this.beams.count = this.beamCount;
    this.beams.visible = this.beamCount > 0;
    if (this.beamCount > 0) {
      this.beams.instanceMatrix.clearUpdateRanges();
      this.beams.instanceMatrix.addUpdateRange(0, this.beamCount * 16);
      this.beams.instanceMatrix.needsUpdate = true;
    }
    (this.beams.material as THREE.MeshBasicMaterial).opacity = this.night ? .55 : .3;
  }

  /** Build every model up front so the first race frame never stalls on geometry. */
  warm(kinds: TDVehicleKind[]) {
    for (const k of kinds) this.batches(k, false);
  }
}

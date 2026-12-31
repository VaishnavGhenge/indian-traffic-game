/// <reference types="vite/client" />
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { TD_VEHICLE_SPECS, type TDVehicleKind } from '../TopDownTypes';
import { buildWheelGeometry, SLOT, type WheelSpot } from './VehicleModels';
import {
  emptyRig, GLOW, packCode, RIG_SIZE, RIG_SPIN, RIG_STEER, RIG_WHEEL, vehicleGeometry, type PartLook, type Rig, type VehicleAsset,
  type VehiclePart,
} from './Vehicles';

// Lists the files at build time. The loaders are never called (that would bundle
// the files); only the names are used, so a kind without a file is never requested.
const files = import.meta.glob('/public/models/vehicles/*.glb', { query: '?url', import: 'default' });

/** URL of every vehicle model that exists, by kind. */
export function vehicleModelUrls(): Partial<Record<TDVehicleKind, string>> {
  const out: Partial<Record<TDVehicleKind, string>> = {};
  for (const path of Object.keys(files)) {
    const kind = path.slice(path.lastIndexOf('/') + 1, -4);
    if (kind in TD_VEHICLE_SPECS) out[kind as TDVehicleKind] = import.meta.env.BASE_URL + 'models/vehicles/' + kind + '.glb';
  }
  return out;
}

let loader: GLTFLoader | undefined;

export async function loadVehicleAsset(url: string, anisotropy = 8): Promise<VehicleAsset> {
  loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  return assetFromGltf(gltf.scene as unknown as THREE.Object3D, anisotropy);
}

const SLOT_NAMES: Record<string, number> = {
  slot_paint: SLOT.paint, slot_helmet: SLOT.helmet, slot_jacket: SLOT.jacket, slot_brake: SLOT.brake,
  slot_blinkL: SLOT.blinkL, slot_blinkR: SLOT.blinkR, slot_head: SLOT.head,
};
/** Slot of a material name; whatever follows "@" only tells variants of one slot apart. */
const slotOf = (name: string): number | undefined => SLOT_NAMES[name.split('@')[0]];
/** Mixer drum turn rate, radians per second. */
const DRUM_RATE = .9;

interface Prim { mesh: THREE.Mesh; matrix: THREE.Matrix4; rig: number }

/**
 * Groups primitives into draws: every untextured material, glass included, in one
 * part; each textured material in a part of its own.
 */
class PartBuilder {
  private groups = new Map<string, { look: PartLook; prims: Prim[] }>();

  add(prim: Prim) {
    const mat = prim.mesh.material as THREE.MeshStandardMaterial;
    const look: PartLook = {};
    let key = 'main';
    if (mat.map) {
      look.map = mat.map;
      look.tint = mat.color.clone();
      if (mat.side === THREE.DoubleSide) look.doubleSided = true;
      if (mat.transparent || mat.opacity < 1) look.opacity = mat.opacity;
      key = [mat.map.uuid, look.tint.getHexString(), look.opacity, look.doubleSided].join('|');
    }
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, g = { look, prims: [] });
    g.prims.push(prim);
  }

  build(): VehiclePart[] {
    const parts: VehiclePart[] = [];
    for (const { look, prims } of this.groups.values()) {
      parts.push({ geometry: merge(prims, !!look.map), look: Object.keys(look).length ? look : undefined });
    }
    // Opaque first, so blended parts draw after what they show.
    return parts.sort((a, b) => +(a.look?.opacity !== undefined) - +(b.look?.opacity !== undefined));
  }
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();

/**
 * Bakes each primitive's transform and material into position, normal and packed
 * slotColor. In the untextured part, two-sided materials get a reversed copy of
 * their faces, so the part keeps back-face culling.
 */
function merge(prims: Prim[], textured: boolean): THREE.BufferGeometry {
  const twoSided = (m: THREE.Material) => !textured && m.side === THREE.DoubleSide;
  let vertices = 0, indices = 0;
  for (const { mesh } of prims) {
    const g = mesh.geometry, k = twoSided(mesh.material as THREE.Material) ? 2 : 1;
    vertices += g.getAttribute('position').count * k;
    indices += (g.index ? g.index.count : g.getAttribute('position').count) * k;
  }
  const pos = new Float32Array(vertices * 3), nor = new Float32Array(vertices * 3), packed = new Float32Array(vertices * 4);
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let vo = 0, io = 0;
  for (const { mesh, matrix, rig } of prims) {
    const g = mesh.geometry;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), ao = g.getAttribute('color'), uv = g.getAttribute('uv');
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const glow = !textured && mat.emissive && mat.emissiveIntensity > 0 && mat.emissive.getHex() !== 0;
    const slot = slotOf(mat.name) ?? (glow ? GLOW : SLOT.fixed);
    const emitted = glow ? mat.emissive.clone().multiplyScalar(mat.emissiveIntensity) : undefined;
    // Slots that take a per-instance colour keep only the AO; the rest bake their base colour in.
    const tinted = slot === SLOT.paint || slot === SLOT.helmet || slot === SLOT.jacket || textured;
    const opacity = !textured && (mat.transparent || mat.opacity < 1) ? mat.opacity : 1;
    const code = packCode(slot, mat.roughness ?? 1, mat.metalness ?? 0, rig, opacity);
    _nm.getNormalMatrix(matrix);
    const copies = twoSided(mat) ? 2 : 1;
    for (let copy = 0; copy < copies; copy++) {
      const flip = copy ? -1 : 1;
      for (let i = 0; i < p.count; i++) {
        _p.fromBufferAttribute(p, i).applyMatrix4(matrix);
        _n.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize().multiplyScalar(flip);
        const o = vo + i;
        pos[o * 3] = _p.x; pos[o * 3 + 1] = _p.y; pos[o * 3 + 2] = _p.z;
        nor[o * 3] = _n.x; nor[o * 3 + 1] = _n.y; nor[o * 3 + 2] = _n.z;
        const a = ao ? ao.getX(i) : 1;
        if (textured) {
          packed[o * 4] = uv ? uv.getX(i) : 0; packed[o * 4 + 1] = uv ? uv.getY(i) : 0; packed[o * 4 + 2] = a;
        } else if (emitted) {
          packed[o * 4] = emitted.r; packed[o * 4 + 1] = emitted.g; packed[o * 4 + 2] = emitted.b;
        } else if (tinted) {
          packed[o * 4] = packed[o * 4 + 1] = packed[o * 4 + 2] = a;
        } else {
          packed[o * 4] = mat.color.r * a; packed[o * 4 + 1] = mat.color.g * a; packed[o * 4 + 2] = mat.color.b * a;
        }
        packed[o * 4 + 3] = code;
      }
      const count = g.index ? g.index.count : p.count;
      const at = (i: number) => g.index ? g.index.getX(i) : i;
      for (let i = 0; i < count; i += 3) {
        // The reversed copy swaps two corners of every triangle.
        index[io++] = at(i) + vo;
        index[io++] = at(copy ? i + 2 : i + 1) + vo;
        index[io++] = at(copy ? i + 1 : i + 2) + vo;
      }
      vo += p.count;
    }
  }
  const geometry = vehicleGeometry(new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(nor, 3), packed, new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingBox();
  return geometry;
}

/** Meshes under `node`, skipping subtrees in `skip`, with transforms relative to `root`. */
function meshes(node: THREE.Object3D, toRoot: THREE.Matrix4, skip: Set<THREE.Object3D>, rig: number, out: Prim[]) {
  const visit = (o: THREE.Object3D) => {
    if (skip.has(o) && o !== node) return;
    if ((o as THREE.Mesh).isMesh) out.push({ mesh: o as THREE.Mesh, matrix: toRoot.clone().multiply(o.matrixWorld), rig });
    for (const c of o.children) visit(c);
  };
  visit(node);
  return out;
}

function boxOf(prims: Prim[]) {
  const box = new THREE.Box3();
  for (const { mesh, matrix } of prims) {
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) box.expandByPoint(_p.fromBufferAttribute(p, i).applyMatrix4(matrix));
  }
  return box;
}

/**
 * The simple wheels the far model spins: the procedural wheel shape, coloured
 * from the file's tyre and rim materials.
 */
function farWheels(wheels: { spot: WheelSpot; rig: number; prims: Prim[] }[]): Prim[] {
  const out: Prim[] = [];
  const src = buildWheelGeometry();
  for (const { spot, rig, prims } of wheels) {
    const byMat = new Map<THREE.MeshStandardMaterial, number>();
    for (const { mesh } of prims) {
      const m = mesh.material as THREE.MeshStandardMaterial;
      byMat.set(m, (byMat.get(m) ?? 0) + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count));
    }
    const ranked = [...byMat].sort((a, b) => b[1] - a[1]).map(([m]) => m);
    const tyre = ranked.find(m => /rubber|tyre|tire/.test(m.name)) ?? ranked[0];
    const rim = ranked.find(m => m !== tyre) ?? tyre;
    // The procedural wheel is three cylinders: tyre, rim, hub, in that order of colour.
    const color = src.getAttribute('color');
    const tyreColor = color.getX(0);
    const pieces: [THREE.MeshStandardMaterial, number[]][] = [[tyre, []], [rim, []]];
    for (let i = 0; i < color.count; i += 3) pieces[color.getX(i) === tyreColor ? 0 : 1][1].push(i);
    for (const [material, starts] of pieces) {
      const geo = new THREE.BufferGeometry();
      const p = src.getAttribute('position'), n = src.getAttribute('normal');
      const pa = new Float32Array(starts.length * 9), na = new Float32Array(starts.length * 9);
      starts.forEach((s, k) => {
        for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) {
          pa[k * 9 + j * 3 + c] = p.getComponent(s + j, c);
          na[k * 9 + j * 3 + c] = n.getComponent(s + j, c);
        }
      });
      geo.setAttribute('position', new THREE.BufferAttribute(pa, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(na, 3));
      const mesh = new THREE.Mesh(geo, material);
      const matrix = new THREE.Matrix4().makeTranslation(spot.x, spot.y, spot.z).scale(_p.set(spot.width, spot.radius, spot.radius));
      out.push({ mesh, matrix, rig });
    }
  }
  return out;
}

/**
 * Converts a vehicle glTF scene (see the contract in art/blender/lib/__init__.py)
 * into instanced parts: LOD0 plus the file's wheels and drum as the near model,
 * LOD1 plus simple wheels as the far model. Files with a LOD2 bring light wheels of
 * their own (midwheel_*): LOD1 is then the middle model and LOD2 the far one.
 */
export function assetFromGltf(scene: THREE.Object3D, anisotropy = 8): VehicleAsset {
  scene.updateMatrixWorld(true);
  const lod0 = scene.getObjectByName('LOD0');
  const lod1 = scene.getObjectByName('LOD1');
  const lod2 = scene.getObjectByName('LOD2');
  if (!lod0) throw new Error('vehicle model has no LOD0 node');
  const toRoot = new THREE.Matrix4();
  const wheelNodes: THREE.Object3D[] = [], spinNodes: THREE.Object3D[] = [];
  // GLTFLoader names a multi-primitive node's child meshes after it, so stop at the first match.
  const find = (o: THREE.Object3D) => {
    if (/^wheel_/.test(o.name)) wheelNodes.push(o);
    else if (/^midwheel_/.test(o.name)) return;
    else if (o.userData?.spin === true || o.name === 'drum') spinNodes.push(o);
    else o.children.forEach(find);
  };
  find(scene);
  const skip = new Set([...wheelNodes, ...spinNodes]);
  const rig: Rig = emptyRig();
  if (wheelNodes.length + spinNodes.length >= RIG_SIZE) throw new Error('too many wheels and spinning parts');

  const pivotOf = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  const wheels = wheelNodes.map((node, i) => {
    const prims = meshes(node, toRoot, skip, i + 1, []);
    const c = pivotOf(node);
    const box = boxOf(prims);
    const radius = Number(node.userData.radius) || (box.max.y - box.min.y) / 2;
    const steer = node.userData.steer === true;
    const axis = new THREE.Vector3(1, 0, 0).transformDirection(node.matrixWorld);
    rig.pivot[i + 1].set(c.x, c.y, c.z, -1 / radius);
    rig.axis[i + 1].set(axis.x, axis.y, axis.z, steer ? RIG_STEER : RIG_WHEEL);
    const spot: WheelSpot = { x: c.x, y: c.y, z: c.z, radius, width: Math.max(.05, box.max.x - box.min.x), steer };
    return { spot, rig: i + 1, prims };
  });
  const spinners = spinNodes.map((node, j) => {
    const index = wheelNodes.length + j + 1;
    const c = pivotOf(node);
    // `localAxis` is in the node's frame, `axis` already in the vehicle's.
    const vec = (a: unknown) => Array.isArray(a) && a.length === 3 ? new THREE.Vector3(a[0], a[1], a[2]) : undefined;
    const local = vec(node.userData.localAxis), given = vec(node.userData.axis);
    const axis = local ? local.transformDirection(node.matrixWorld)
      : given ? given.normalize() : new THREE.Vector3(0, 0, 1).transformDirection(node.matrixWorld);
    rig.pivot[index].set(c.x, c.y, c.z, DRUM_RATE);
    rig.axis[index].set(axis.x, axis.y, axis.z, RIG_SPIN);
    return meshes(node, toRoot, skip, index, []);
  });

  const nearPrims = meshes(lod0, toRoot, skip, 0, []);
  const near = new PartBuilder();
  for (const p of nearPrims) near.add(p);
  for (const w of wheels) for (const p of w.prims) near.add(p);
  for (const s of spinners) for (const p of s) near.add(p);

  let farParts: VehiclePart[] | undefined, midParts: VehiclePart[] | undefined;
  if (lod1 && lod2) {
    const level = (body: THREE.Object3D) => {
      const b = new PartBuilder();
      for (const p of meshes(body, toRoot, skip, 0, [])) b.add(p);
      wheelNodes.forEach((node, i) => {
        const light = scene.getObjectByName('mid' + node.name);
        if (light) for (const p of meshes(light, toRoot, skip, i + 1, [])) b.add(p);
      });
      return b.build();
    };
    midParts = level(lod1);
    farParts = level(lod2);
  } else if (lod1) {
    const far = new PartBuilder();
    for (const p of meshes(lod1, toRoot, skip, 0, [])) far.add(p);
    for (const p of farWheels(wheels)) far.add(p);
    for (const s of spinners) for (const p of s) far.add(p);
    farParts = far.build();
  }
  const parts = near.build();
  farParts ??= parts;
  for (const part of [...parts, ...midParts ?? [], ...farParts]) if (part.look?.map) part.look.map.anisotropy = anisotropy;

  const box = boxOf([...nearPrims, ...wheels.flatMap(w => w.prims), ...spinners.flat()]);
  return { parts, mid: midParts, far: farParts, wheels: wheels.map(w => w.spot), rig, height: box.max.y };
}

/** Bounds of the near model at rest, for tests: body, wheels and spinners. */
export function assetBounds(asset: VehicleAsset): THREE.Box3 {
  const box = new THREE.Box3();
  for (const part of asset.parts) {
    part.geometry.computeBoundingBox();
    box.union(part.geometry.boundingBox!);
  }
  return box;
}

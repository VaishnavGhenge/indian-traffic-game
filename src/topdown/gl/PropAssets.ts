/// <reference types="vite/client" />
import * as THREE from 'three/webgpu';
import { attribute, float, mix, normalMap, positionView, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { SurfaceName, Surfaces } from './Surfaces';

// Build-time list of the files; only the names are used (see VehicleAssets).
const files = import.meta.glob('/public/models/props/*.glb', { query: '?url', import: 'default' });

export const PROP_NAMES = [
  'neem_tree', 'banyan_tree', 'gulmohar_tree', 'coconut_palm', 'shrub_clump', 'street_lamp', 'guard_rail', 'jersey_barrier',
  'km_stone', 'chevron_sign', 'curve_sign', 'gantry_sign', 'billboard', 'building_a', 'building_b', 'building_c', 'dhaba',
] as const;
export type PropName = typeof PROP_NAMES[number];

/** URL of every prop model that exists, by name. */
export function propModelUrls(): Partial<Record<PropName, string>> {
  const out: Partial<Record<PropName, string>> = {};
  for (const path of Object.keys(files)) {
    const name = path.slice(path.lastIndexOf('/') + 1, -4);
    if ((PROP_NAMES as readonly string[]).includes(name)) out[name as PropName] = import.meta.env.BASE_URL + 'models/props/' + name + '.glb';
  }
  return out;
}

/** Props whose slot_sign board takes a label texture per placement. */
const LABELLED = new Set<PropName>(['gantry_sign', 'km_stone', 'billboard']);
/** Materials that use a PBR set; UVs are metres (see the contract in art/blender/lib/props.py). */
const SURFACE_OF: Record<string, SurfaceName> = {
  concrete: 'concrete', concrete_dark: 'concrete', plaster: 'plaster', slot_paint: 'plaster', brick: 'brick',
};
const TINTED = new Set(['slot_foliage', 'slot_bloom', 'slot_paint', 'slot_sign']);

/** 1 at night: lamp heads (slot_head) glow. */
export const propGlow = uniform(0);
const GLOW_COLOR = new THREE.Color('#ffd79a').multiplyScalar(5);

export interface PropPart {
  /** position, normal, uv, color (base colour x AO), rm (roughness, metalness), flags (tint mask, glow mask). */
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardNodeMaterial;
  /** The slot_sign board of a labelled prop: World gives each placement its own label material. */
  sign?: boolean;
}

export interface PropAsset {
  name: PropName;
  /** Near and far versions; far is the near one when the file has no LOD1. */
  lods: [PropPart[], PropPart[]];
  /** Bounds of LOD0 in metres. */
  box: THREE.Box3;
  triangles: [number, number];
  extras: {
    tile?: number;
    lights?: [number, number, number][];
    sign?: { width: number; height: number };
    tint?: string[];
  };
}

let loader: GLTFLoader | undefined;

export async function loadPropAsset(name: PropName, url: string, surfaces: Surfaces, anisotropy = 8): Promise<PropAsset> {
  loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(url);
  return propFromGltf(name, gltf.scene as unknown as THREE.Object3D, surfaces, anisotropy);
}

interface Prim { mesh: THREE.Mesh; matrix: THREE.Matrix4 }

const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();
const WHITE = new THREE.Color(1, 1, 1);

/** Converts a prop glTF scene into merged, instanceable parts per LOD. */
export function propFromGltf(name: PropName, scene: THREE.Object3D, surfaces: Surfaces, anisotropy = 8): PropAsset {
  scene.updateMatrixWorld(true);
  const lod0 = scene.getObjectByName('LOD0');
  const lod1 = scene.getObjectByName('LOD1');
  if (!lod0) throw new Error(`${name}: no LOD0 node`);
  const root = scene.getObjectByName(name);
  const extras = (root?.userData ?? {}) as PropAsset['extras'];
  const prims = (node: THREE.Object3D) => {
    const out: Prim[] = [];
    node.traverse(o => { if ((o as THREE.Mesh).isMesh) out.push({ mesh: o as THREE.Mesh, matrix: o.matrixWorld.clone() }); });
    return out;
  };
  const materials = new Map<string, THREE.MeshStandardNodeMaterial>();
  const build = (list: Prim[]) => {
    const groups = new Map<string, { prims: Prim[]; kind: 'solid' | 'surface' | 'map' | 'sign'; src?: THREE.MeshStandardMaterial }>();
    for (const prim of list) {
      const m = prim.mesh.material as THREE.MeshStandardMaterial;
      let key = 'solid', kind: 'solid' | 'surface' | 'map' | 'sign' = 'solid';
      if (m.name === 'slot_sign' && LABELLED.has(name)) { key = 'sign'; kind = 'sign'; }
      else if (SURFACE_OF[m.name]) { key = 'surface:' + SURFACE_OF[m.name]; kind = 'surface'; }
      else if (m.map) { key = 'map:' + m.map.uuid; kind = 'map'; }
      const g = groups.get(key) ?? groups.set(key, { prims: [], kind, src: m }).get(key)!;
      g.prims.push(prim);
    }
    const parts: PropPart[] = [];
    for (const [key, g] of groups) {
      let material = materials.get(key);
      if (!material) {
        material = partMaterial(g.kind, g.src!, key, surfaces, anisotropy);
        materials.set(key, material);
      }
      const geometry = merge(g.prims);
      if (g.kind === 'sign' && material.userData.mirrorLabel === undefined) material.userData.mirrorLabel = uRunsLeft(geometry);
      parts.push({ geometry, material, sign: g.kind === 'sign' || undefined });
    }
    return parts;
  };
  const p0 = prims(lod0);
  const near = build(p0);
  const far = lod1 ? build(prims(lod1)) : near;
  if (name === 'gantry_sign') {
    // The board hangs at the chase camera's height: dissolve the structure around the
    // camera so a pass underneath shows the road, not a screenful of board.
    for (const m of materials.values()) { m.opacityNode = smoothstep(2.5, 4.5, positionView.length()); m.alphaTest = .5; }
  }
  const box = new THREE.Box3();
  for (const part of near) { part.geometry.computeBoundingBox(); box.union(part.geometry.boundingBox!); }
  const tris = (parts: PropPart[]) => parts.reduce((n, p) => n + p.geometry.index!.count / 3, 0);
  return { name, lods: [near, far], box, triangles: [tris(near), tris(far)], extras };
}

/**
 * Bakes each primitive's transform and material into one indexed geometry.
 * Tinted slots keep only their AO in the colour, so the instance tint sets the colour.
 */
function merge(prims: Prim[]): THREE.BufferGeometry {
  let vertices = 0, indices = 0;
  for (const { mesh } of prims) {
    const g = mesh.geometry;
    vertices += g.getAttribute('position').count;
    indices += g.index ? g.index.count : g.getAttribute('position').count;
  }
  const pos = new Float32Array(vertices * 3), nor = new Float32Array(vertices * 3), uvs = new Float32Array(vertices * 2);
  const col = new Float32Array(vertices * 3), rm = new Float32Array(vertices * 2), flags = new Float32Array(vertices * 2);
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let vo = 0, io = 0;
  for (const { mesh, matrix } of prims) {
    const g = mesh.geometry;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), ao = g.getAttribute('color'), t = g.getAttribute('uv');
    const m = mesh.material as THREE.MeshStandardMaterial;
    const tint = TINTED.has(m.name) ? 1 : 0;
    const glow = m.name === 'slot_head' ? 1 : 0;
    // Tinted slots keep only their AO: the instance tint or the label supplies the colour.
    const base = tint ? WHITE : m.color;
    _nm.getNormalMatrix(matrix);
    for (let i = 0; i < p.count; i++) {
      const o = vo + i;
      _p.fromBufferAttribute(p, i).applyMatrix4(matrix);
      _n.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize();
      pos[o * 3] = _p.x; pos[o * 3 + 1] = _p.y; pos[o * 3 + 2] = _p.z;
      nor[o * 3] = _n.x; nor[o * 3 + 1] = _n.y; nor[o * 3 + 2] = _n.z;
      if (t) { uvs[o * 2] = t.getX(i); uvs[o * 2 + 1] = t.getY(i); }
      const a = ao ? ao.getX(i) : 1;
      col[o * 3] = base.r * a; col[o * 3 + 1] = base.g * a; col[o * 3 + 2] = base.b * a;
      rm[o * 2] = m.roughness ?? 1; rm[o * 2 + 1] = m.metalness ?? 0;
      flags[o * 2] = tint; flags[o * 2 + 1] = glow;
    }
    const count = g.index ? g.index.count : p.count;
    for (let i = 0; i < count; i++) index[io++] = (g.index ? g.index.getX(i) : i) + vo;
    vo += p.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setAttribute('rm', new THREE.BufferAttribute(rm, 2));
  geometry.setAttribute('flags', new THREE.BufferAttribute(flags, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Instance tint, applied where the vertex's tint flag is set. Every prop mesh carries the attribute. */
const tintOf = () => mix(vec3(1), attribute<'vec3'>('tint', 'vec3'), attribute<'vec2'>('flags', 'vec2').x);

function partMaterial(kind: string, src: THREE.MeshStandardMaterial, key: string, surfaces: Surfaces, anisotropy: number) {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  m.name = 'prop:' + key;
  const vc = attribute<'vec3'>('color', 'vec3');
  const rm = attribute<'vec2'>('rm', 'vec2');
  const flags = attribute<'vec2'>('flags', 'vec2');
  m.roughnessNode = rm.x;
  m.metalnessNode = rm.y;
  m.emissiveNode = vec3(GLOW_COLOR.r, GLOW_COLOR.g, GLOW_COLOR.b).mul(flags.y).mul(propGlow);
  if (kind === 'surface') {
    const set = surfaces.sets[SURFACE_OF[src.name]];
    const at = uv().mul(set.perMetre);
    m.colorNode = vc.mul(tintOf()).mul(set.detail(set.color(at), .9));
    m.roughnessNode = mix(float(.9), set.orms(at).g, set.ready);
    m.normalNode = normalMap(mix(vec3(.5, .5, 1), texture(set.normal, at).rgb, set.ready));
  } else if (kind === 'map') {
    const map = src.map!;
    map.anisotropy = anisotropy;
    const tex = texture(map);
    // Alpha in the colour node: the shadow pass reads it with alphaTest, so leaves cast cut-out shadows.
    m.colorNode = vec4(vc.mul(tintOf()).mul(tex.rgb), tex.a);
    if (src.alphaTest > 0 || src.transparent) {
      m.alphaTest = src.alphaTest || .5;
      m.alphaToCoverage = true;
    }
    m.side = src.side;
  } else if (kind === 'sign') {
    // World swaps in a labelMaterial per placement; until then the board is plain.
    m.colorNode = vc;
  } else {
    m.colorNode = vc.mul(tintOf());
  }
  if (src.side === THREE.DoubleSide) m.side = THREE.DoubleSide;
  return m;
}

/**
 * True when U on a board's front face grows towards the viewer's left: some boards
 * are UV-mapped from behind, and their labels must be flipped to read.
 */
function uRunsLeft(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uvs = g.getAttribute('uv');
  const n = new THREE.Vector3();
  for (let i = 0; i < nor.count; i++) n.x += nor.getX(i), n.y += nor.getY(i), n.z += nor.getZ(i);
  // A viewer facing the board looks along -n; their right is (-n) x up.
  const right = n.negate().cross(new THREE.Vector3(0, 1, 0)).normalize();
  let mp = 0, mu = 0, c = 0;
  for (let i = 0; i < pos.count; i++) { mp += _p.fromBufferAttribute(pos, i).dot(right); mu += uvs.getX(i); }
  mp /= pos.count; mu /= pos.count;
  for (let i = 0; i < pos.count; i++) c += (_p.fromBufferAttribute(pos, i).dot(right) - mp) * (uvs.getX(i) - mu);
  return c < 0;
}

/** A sign material showing `label` across the board's 0..1 UVs. */
export function labelMaterial(base: THREE.MeshStandardNodeMaterial, label: THREE.Texture) {
  const m = base.clone();
  const vc = attribute<'vec3'>('color', 'vec3');
  // glTF UVs run top-down; the canvas label is uploaded bottom-up.
  const u = base.userData.mirrorLabel ? uv().x.oneMinus() : uv().x;
  m.colorNode = vc.mul(texture(label, vec2(u, uv().y.oneMinus())).rgb);
  m.roughnessNode = float(.45);
  return m;
}

/** One instance of every part, for compiling pipelines before the props go into the scene. */
export function propPreview(assets: Iterable<PropAsset>) {
  const group = new THREE.Group();
  const wrappers: THREE.BufferGeometry[] = [];
  const tint = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
  for (const asset of assets) {
    for (const parts of new Set(asset.lods)) {
      for (const part of parts) {
        const g = new THREE.BufferGeometry();
        for (const [name, a] of Object.entries(part.geometry.attributes)) g.setAttribute(name, a);
        g.setIndex(part.geometry.index);
        g.setAttribute('tint', tint);
        wrappers.push(g);
        const mesh = new THREE.InstancedMesh(g, part.material, 1);
        mesh.setMatrixAt(0, new THREE.Matrix4());
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
      }
    }
  }
  return { group, dispose: () => { for (const g of wrappers) g.dispose(); } };
}

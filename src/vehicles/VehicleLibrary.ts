import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createMaharashtraPlateTexture } from '../world/ProceduralTextures';
import { PLAYER_CAR_SPECS, PlayerCarId } from '../types';

export type VehicleKind =
  | 'swift_hatch'
  | 'city_hatch'
  | 'fortuner_suv'
  | 'creta_suv'
  | 'wrc_i20'
  | 'tata_truck'
  | 'tata_signa'
  | 'tata_truck_wb'
  | 'cement_mixer'
  | 'auto_rickshaw'
  | 'pulsar_bike'
  | 'indian_scooter'
  | 'cybertruck_hover'
  | 'city_bus';

/** Vehicle forward is local -Z, so forward rolling is a negative rotation about X. */
export function rollTyres(vehicle: VehicleInstance, distance: number, headingChange = 0): void {
  if (distance === 0) return;
  for (const wheel of vehicle.wheels) {
    const radius = wheel.userData.rollingRadius || 0.34;
    const travel = distance - (wheel.userData.axleOffset || 0) * headingChange;
    // Prevent high-speed wagon-wheel aliasing (strobing backwards at 60fps)
    const rawAngle = travel / radius;
    const clampedAngle = Math.sign(rawAngle) * Math.min(Math.abs(rawAngle), 0.44);
    wheel.rotation.x = (wheel.rotation.x - clampedAngle) % (2 * Math.PI);
  }
}

export interface VehicleInstance {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  farProxy: THREE.Group | null;
  interiorMeshes: THREE.Object3D[];
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  brakeLightMats: THREE.MeshStandardMaterial[];
  shadowCasters: THREE.Mesh[];
  castShadowEnabled: boolean;
  isNearLod: boolean;
  setCastShadow: (enabled: boolean) => void;
  setLod: (near: boolean) => void;
  setInteriorVisible: (visible: boolean) => void;
  setBlinker: (dir: -1 | 0 | 1, lit: boolean) => void;
  setDipper: (on: boolean) => void;
  setHoverGlow?: (intensity: number, altitude?: number) => void;
  setRiderPose?: (leanRad: number, headYawRad: number, tuckNorm: number) => void;
  halfWidth: number;
  halfLength: number;
  kind: VehicleKind;
}

const INDIAN_CAR_COLORS = [
  0xeef2f5, // Pearl Arctic White
  0xb8c1ca, // Silky Silver Metallic
  0x3f4752, // Magma Grey Metallic
  0x183459, // Nexa Deep Blue Metallic
  0x8f1d24, // Solid Fire / Blaze Red
  0xa8521b, // Desert Copper Metallic
  0x161b22, // Midnight Black Pearl
  0x174a35, // Deep Forest Metallic
];

export class VehicleLibrary {
  private gltfLoader: GLTFLoader;
  private templates: Map<string, THREE.Group> = new Map();
  private riderTemplate: THREE.Group | null = null;
  private paintMatCache: Map<string, THREE.MeshStandardMaterial> = new Map();
  private readonly plateTexture = createMaharashtraPlateTexture();
  private sharedShadowGeo: THREE.PlaneGeometry;
  private sharedShadowMat: THREE.MeshBasicMaterial;
  private sharedTireGeoCache: Map<string, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry }> = new Map();
  private sharedTireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85, metalness: 0.08 });
  private sharedRimMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.25, metalness: 0.85 });
  private sharedBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private sharedProxyGlassMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.15, metalness: 0.25 });
  private sharedProxyTailMat = new THREE.MeshBasicMaterial({ color: 0xd92626 });
  private sharedBlinkerGeo = new THREE.BoxGeometry(0.18, 0.12, 0.08);
  private sharedBlinkerMat = new THREE.MeshBasicMaterial({ color: 0xffa800 });
  private sharedDipperGeo = new THREE.SphereGeometry(0.11, 8, 8);
  private sharedDipperMat = new THREE.MeshBasicMaterial({ color: 0xfffbe6 });
  private proxyPaintMatCache: Map<number, THREE.MeshStandardMaterial> = new Map();
  private riderGeoCache: {
    sportBody: THREE.BufferGeometry;
    scooterBody: THREE.BufferGeometry;
    helmet: THREE.BufferGeometry;
    visor: THREE.BufferGeometry;
    backpack: THREE.BufferGeometry;
    pants: THREE.BufferGeometry;
  } | null = null;
  private riderPantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
  private riderBagMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.72 });
  private riderVisorMat = new THREE.MeshPhysicalMaterial({ color: 0x090d14, roughness: 0.06, metalness: 0.35, clearcoat: 1.0 });
  private riderJacketCache: Map<number, THREE.MeshStandardMaterial> = new Map();
  private riderHelmetCache: Map<number, THREE.MeshPhysicalMaterial> = new Map();

  constructor() {
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);

    // ONE shared contact shadow texture + material + geometry for all vehicles
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    this.sharedShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    this.sharedShadowGeo = new THREE.PlaneGeometry(1, 1);
    this.sharedShadowGeo.rotateX(-Math.PI / 2);
  }

  async loadAll(onProgress?: (pct: number, label: string) => void): Promise<void> {
    const entries: Array<{ key: string; url: string; targetLen: number; maxWidth?: number }> = [
      { key: 'suzuki-swift', url: '/models/suzuki-swift.glb', targetLen: 3.85, maxWidth: 1.9 },
      { key: 'tata-nano', url: '/models/tata-nano.glb', targetLen: 3.05, maxWidth: 1.76 },
      { key: 'toyota-fortuner', url: '/models/toyota-fortuner.glb', targetLen: 4.84, maxWidth: 2.15 },
      { key: 'hyundai-creta', url: '/models/hyundai-creta.glb', targetLen: 4.35, maxWidth: 1.98 },
      { key: 'hyundai-i20', url: '/models/hyundai-i20.glb', targetLen: 4.1, maxWidth: 1.95 },
      { key: 'auto-rickshaw', url: '/models/auto-rickshaw.glb', targetLen: 2.55, maxWidth: 1.34 },
      { key: 'bajaj-pulsar', url: '/models/bajaj-pulsar.glb', targetLen: 2.06, maxWidth: 0.78 },
      { key: 'indian-scooter', url: '/models/indian-scooter.glb', targetLen: 1.83, maxWidth: 0.7 },
      { key: 'tata-truck', url: '/models/tata-truck.glb', targetLen: 5.85, maxWidth: 2.34 },
      { key: 'tata-signa', url: '/models/tata-signa.glb', targetLen: 15.5, maxWidth: 2.55 },
      { key: 'tata-truck-wb', url: '/models/tata-truck-wb.glb', targetLen: 7.65, maxWidth: 2.48 },
      { key: 'cement-mixer', url: '/models/cement-mixer.glb', targetLen: 7.55, maxWidth: 2.56 },
      { key: 'cybertruck', url: '/models/cybertruck.glb', targetLen: 5.45, maxWidth: 2.2 },
      { key: 'city-bus', url: '/models/city-bus.glb', targetLen: 11.2, maxWidth: 2.55 },
    ];

    let loaded = 0;
    const total = entries.length + 1;
    await Promise.all([
      ...entries.map(async (entry) => {
        try {
          const gltf = await this.gltfLoader.loadAsync(entry.url);
          this.templates.set(entry.key, this.normalizeGlb(gltf.scene, entry.key, entry.targetLen, entry.maxWidth));
        } catch (error) {
          console.warn(`Failed to load ${entry.url}, using a fallback vehicle`, error);
        }
        onProgress?.(Math.round((++loaded / total) * 95), `Preparing traffic · ${loaded}/${total}`);
      }),
      (async () => {
        try {
          const gltf = await this.gltfLoader.loadAsync('/models/rider-rpm.glb');
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              m.castShadow = true;
              m.receiveShadow = true;
              m.frustumCulled = false;
            }
          });
          this.riderTemplate = gltf.scene;
        } catch (error) {
          console.warn('Failed to load /models/rider-rpm.glb, using fallback rider', error);
        }
        onProgress?.(Math.round((++loaded / total) * 95), `Preparing traffic · ${loaded}/${total}`);
      })(),
    ]);
    onProgress?.(100, 'Preparing NH-48 Expressway...');
  }

  /**
   * Normalizes any imported GLB so:
   * - Longest horizontal axis is aligned along Z (facing -Z forward)
   * - Length equals targetLength in meters
   * - Centered at X=0, Z=0, bottom flush at Y=0
   * - Shadows enabled on all meshes
   */
  private normalizeGlb(scene: THREE.Group, key: string, targetLen: number, maxWidth = 2.55): THREE.Group {
    const wrapper = new THREE.Group();
    const inner = scene;
    wrapper.add(inner);

    inner.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(inner, true);
    let size = new THREE.Vector3();
    box.getSize(size);

    // If vehicle is oriented along X instead of Z, rotate 90 deg
    if (size.x > size.z * 1.15) {
      inner.rotation.y = Math.PI / 2;
      inner.updateMatrixWorld(true);
      box = new THREE.Box3().setFromObject(inner, true);
      box.getSize(size);
    }

    if (key === 'tata-nano') {
      // The front faces -X in this source export -> -PI/2 aligns it to -Z forward.
      inner.rotation.y = -Math.PI / 2;
    } else if (
      key === 'toyota-fortuner' ||
      key === 'hyundai-creta' ||
      key === 'hyundai-i20' ||
      key === 'auto-rickshaw' ||
      key === 'tata-signa' ||
      key === 'tata-truck-wb' ||
      key === 'cement-mixer' ||
      key === 'cybertruck'
    ) {
      // Face +Z after auto X->Z alignment; flip 180° to face -Z forward.
      inner.rotation.y += Math.PI;
    }

    inner.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(inner, true);
    box.getSize(size);

    const currentLen = Math.max(size.z, 0.001);
    const scale = targetLen / currentLen;
    inner.scale.multiplyScalar(scale);

    inner.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(inner, true);
    const center = new THREE.Vector3();
    box.getCenter(center);

    inner.position.x -= center.x;
    inner.position.z -= center.z;
    inner.position.y -= box.min.y;

    // Some exports are disproportionately wide when scaled by length alone; cap X width while keeping Y/Z uniform so wheels stay circular.
    const modelWidth = box.max.x - box.min.x;
    wrapper.scale.x = Math.min(1, maxWidth / modelWidth);

    inner.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.computeBoundingBox();
        const mb = mesh.geometry.boundingBox;
        const maxDim = mb
          ? Math.max(mb.max.x - mb.min.x, mb.max.y - mb.min.y, mb.max.z - mb.min.z) * scale
          : 1;
        // Skip shadow casting on tiny sub-parts (bolts, badges, wipers, pedals < 0.35m)
        mesh.castShadow = maxDim > 0.35;
        mesh.receiveShadow = true;
      }
    });

    this.extractAutoWheels(wrapper, key);
    return wrapper;
  }

  /**
   * Automatically extracts individual spinning wheel groups around their exact axle centers
   * for EVERY vehicle type (cars, trucks, concrete mixer, auto-rickshaw, and two-wheelers)!
   */
  private extractAutoWheels(wrapper: THREE.Group, key: string): void {
    if (key === 'cybertruck') return;
    let hasNamedWheels = false;
    wrapper.traverse((obj) => {
      const n = obj.name.toLowerCase();
      if (
        n === 'wheel_fl' || n === 'wheel_fr' || n === 'wheel_rl' || n === 'wheel_rr' ||
        /^wheel(front|rear)[lr]$/.test(n) ||
        n === 'wheellf' || n === 'wheelrf' || n === 'wheellb' || n === 'wheelrb'
      ) {
        obj.updateWorldMatrix(true, true);
        const bounds = new THREE.Box3().setFromObject(obj, true);
        obj.userData.rollingRadius = (bounds.max.y - bounds.min.y) * 0.5;
        hasNamedWheels = true;
      }
    });
    if (hasNamedWheels) return;

    wrapper.updateMatrixWorld(true);
    const invWrapper = wrapper.matrixWorld.clone().invert();
    const overallBox = new THREE.Box3().setFromObject(wrapper, true);
    const overallSize = overallBox.getSize(new THREE.Vector3());

    const allMeshes: THREE.Mesh[] = [];
    const tireMeshes: THREE.Mesh[] = [];
    const isTireMat = (name: string) => /^(tire|tire_front|tire_rear|pneu|tyre)$/i.test(name);
    const isPureWheelMat = (name: string) => /^(tire|tire_front|tire_rear|pneu|tyre|rim_front|rim_rear|disc|breaks)$/i.test(name);
    const isSkipMat = (name: string) => /carpaint|glass|window|taillight|headlight|lamp|interior|chair|seat|mirror|wiper|decal|indicator|signal/i.test(name);

    wrapper.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      if (Array.isArray(mesh.material)) return;
      allMeshes.push(mesh);
      if (isTireMat(mesh.material.name || '')) {
        tireMeshes.push(mesh);
      }
    });
    if (allMeshes.length === 0) return;

    const v = new THREE.Vector3();
    const relMat = new THREE.Matrix4();
    interface WheelSpec {
      name: string;
      center: THREE.Vector3;
      radius: number;
      halfThick: number;
    }
    const wheels: WheelSpec[] = [];

    if (tireMeshes.length > 0) {
      // Case A: Cars with explicit tire materials (Fortuner, Creta, i20 WRC, Nano)
      const quadBoxes = [new THREE.Box3(), new THREE.Box3(), new THREE.Box3(), new THREE.Box3()];
      for (const mesh of tireMeshes) {
        const pos = mesh.geometry.attributes.position;
        if (!pos) continue;
        relMat.multiplyMatrices(invWrapper, mesh.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(relMat);
          const qi = (v.z >= 0 ? 2 : 0) + (v.x >= 0 ? 1 : 0);
          quadBoxes[qi].expandByPoint(v);
        }
      }
      const names = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
      for (let qi = 0; qi < 4; qi++) {
        const b = quadBoxes[qi];
        if (b.isEmpty()) return;
        const c = b.getCenter(new THREE.Vector3());
        const s = b.getSize(new THREE.Vector3());
        const radius = Math.max(s.y, s.z) * 0.5;
        const halfThick = Math.max(0.12, s.x * 0.5);
        if (radius < 0.2 || radius > 0.68) return;
        wheels.push({ name: names[qi], center: c, radius, halfThick });
      }
    } else if (key === 'bajaj-pulsar' || key === 'indian-scooter') {
      // Case B: Two-wheelers (front wheel z < -0.25, rear wheel z > 0.25 near ground)
      const fBox = new THREE.Box3();
      const rBox = new THREE.Box3();
      const maxWheelY = key === 'indian-scooter' ? 0.44 : 0.62;
      for (const mesh of allMeshes) {
        const pos = mesh.geometry.attributes.position;
        if (!pos) continue;
        relMat.multiplyMatrices(invWrapper, mesh.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(relMat);
          if (v.y > maxWheelY || Math.abs(v.x) > 0.22) continue;
          if (v.z < -0.22) fBox.expandByPoint(v);
          else if (v.z > 0.22) rBox.expandByPoint(v);
        }
      }
      for (const [name, b] of [['wheel_fl', fBox], ['wheel_rl', rBox]] as const) {
        if (b.isEmpty()) continue;
        const c = b.getCenter(new THREE.Vector3());
        const s = b.getSize(new THREE.Vector3());
        const radius = Math.min(Math.max(s.y, s.z) * 0.5, maxWheelY * 0.52);
        wheels.push({ name, center: new THREE.Vector3(0, radius, c.z), radius, halfThick: 0.11 });
      }
    } else if (key === 'auto-rickshaw') {
      // Case C: 3-wheeler (1 front center wheel + 2 rear outer wheels)
      const boxes = [new THREE.Box3(), new THREE.Box3(), new THREE.Box3()];
      for (const mesh of allMeshes) {
        const pos = mesh.geometry.attributes.position;
        if (!pos) continue;
        relMat.multiplyMatrices(invWrapper, mesh.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(relMat);
          if (v.y > 0.44) continue;
          if (v.z < -0.35 && Math.abs(v.x) < 0.28) boxes[0].expandByPoint(v);
          else if (v.z > 0.15 && v.x < -0.28) boxes[1].expandByPoint(v);
          else if (v.z > 0.15 && v.x > 0.28) boxes[2].expandByPoint(v);
        }
      }
      const names = ['wheel_fl', 'wheel_rl', 'wheel_rr'];
      boxes.forEach((b, i) => {
        if (b.isEmpty()) return;
        const c = b.getCenter(new THREE.Vector3());
        const r = Math.min(0.24, Math.max(0.18, b.getSize(new THREE.Vector3()).y * 0.5));
        wheels.push({ name: names[i], center: new THREE.Vector3(i === 0 ? 0 : c.x, r, c.z), radius: r, halfThick: 0.11 });
      });
    } else {
      // Case D: Heavy trucks & concrete mixer (detect tire contact patches at y < 0.18m along outer edges!)
      const halfW = overallSize.x * 0.5;
      const zBins: number[] = [];
      for (const mesh of allMeshes) {
        const pos = mesh.geometry.attributes.position;
        if (!pos) continue;
        relMat.multiplyMatrices(invWrapper, mesh.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(relMat);
          // Ground-contacting tire patches sit at y < 0.16m near the outer sides
          if (v.y < 0.16 && Math.abs(v.x) > halfW * 0.45) {
            zBins.push(v.z);
          }
        }
      }
      if (zBins.length < 12) return;
      zBins.sort((p, q) => p - q);
      // Cluster Z positions into distinct axles (separated by > 0.95m)
      const axleZs: number[] = [];
      let sum = zBins[0];
      let cnt = 1;
      for (let i = 1; i < zBins.length; i++) {
        if (zBins[i] - zBins[i - 1] > 0.95) {
          axleZs.push(sum / cnt);
          sum = zBins[i];
          cnt = 1;
        } else {
          sum += zBins[i];
          cnt++;
        }
      }
      axleZs.push(sum / cnt);
      if (axleZs.length < 2) return;

      const truckRadius = key === 'tata-signa' ? 0.5 : 0.48;
      axleZs.forEach((az, ai) => {
        const isFront = ai === 0;
        for (const side of [-1, 1] as const) {
          const name = isFront ? (side < 0 ? 'wheel_fl' : 'wheel_fr') : (side < 0 ? 'wheel_rl' : 'wheel_rr');
          wheels.push({
            name,
            center: new THREE.Vector3(side * (halfW - 0.26), truckRadius, az),
            radius: truckRadius,
            halfThick: 0.24,
          });
        }
      });
    }

    if (wheels.length === 0) return;

    const wheelGroups = wheels.map((w) => {
      const g = new THREE.Group();
      g.name = w.name;
      g.userData.rollingRadius = w.radius;
      g.position.copy(w.center);
      wrapper.add(g);
      return g;
    });

    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const triCenter = new THREE.Vector3();
    const normalMat = new THREE.Matrix3();
    const nVec = new THREE.Vector3();

    const buildSubGeo = (
      src: THREE.BufferGeometry,
      triIndices: number[],
      mat4: THREE.Matrix4,
      shiftCenter: THREE.Vector3 | null
    ): THREE.BufferGeometry => {
      const posAttr = src.attributes.position;
      const normAttr = src.attributes.normal;
      const uvAttr = src.attributes.uv;
      const idxAttr = src.index;
      const vertCount = triIndices.length * 3;
      const outPos = new Float32Array(vertCount * 3);
      const outNorm = normAttr ? new Float32Array(vertCount * 3) : null;
      const outUv = uvAttr ? new Float32Array(vertCount * 2) : null;
      normalMat.getNormalMatrix(mat4);

      let wi = 0;
      for (let t = 0; t < triIndices.length; t++) {
        const base = triIndices[t] * 3;
        for (let k = 0; k < 3; k++) {
          const vi = idxAttr ? idxAttr.getX(base + k) : base + k;
          v.fromBufferAttribute(posAttr, vi).applyMatrix4(mat4);
          if (shiftCenter) v.sub(shiftCenter);
          outPos[wi * 3] = v.x;
          outPos[wi * 3 + 1] = v.y;
          outPos[wi * 3 + 2] = v.z;
          if (outNorm && normAttr) {
            nVec.fromBufferAttribute(normAttr, vi).applyMatrix3(normalMat).normalize();
            outNorm[wi * 3] = nVec.x;
            outNorm[wi * 3 + 1] = nVec.y;
            outNorm[wi * 3 + 2] = nVec.z;
          }
          if (outUv && uvAttr) {
            outUv[wi * 2] = uvAttr.getX(vi);
            outUv[wi * 2 + 1] = uvAttr.getY(vi);
          }
          wi++;
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
      if (outNorm) geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
      else geo.computeVertexNormals();
      if (outUv) geo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
      return geo;
    };

    // Step 2: Split tire & in-wheel-well rim/alloy triangles into the spinning wheel groups
    for (const mesh of allMeshes) {
      const mat = mesh.material as THREE.Material;
      const matName = mat.name || '';
      if (tireMeshes.length > 0 && isSkipMat(matName)) continue;
      if (/caliper|suspension/i.test(matName)) continue;
      if (key === 'hyundai-i20' && !isPureWheelMat(matName)) continue;

      const geo = mesh.geometry;
      const posAttr = geo.attributes.position;
      if (!posAttr) continue;
      const idxAttr = geo.index;
      const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
      if (triCount === 0) continue;

      relMat.multiplyMatrices(invWrapper, mesh.matrixWorld);
      const pureWheel = isPureWheelMat(matName);
      const buckets: number[][] = wheels.map(() => []);
      const keepTris: number[] = [];

      for (let t = 0; t < triCount; t++) {
        const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
        const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(posAttr, i0).applyMatrix4(relMat);
        b.fromBufferAttribute(posAttr, i1).applyMatrix4(relMat);
        c.fromBufferAttribute(posAttr, i2).applyMatrix4(relMat);
        triCenter.copy(a).add(b).add(c).multiplyScalar(1 / 3);

        let matched = -1;
        for (let qi = 0; qi < wheels.length; qi++) {
          const w = wheels[qi];
          const dx = Math.abs(triCenter.x - w.center.x);
          const dy = triCenter.y - w.center.y;
          const dz = triCenter.z - w.center.z;
          const rScale = pureWheel ? 1.15 : 0.94;
          const xPad = pureWheel ? 0.14 : 0.05;
          if (dx <= w.halfThick + xPad && dy * dy + dz * dz <= (w.radius * rScale) ** 2) {
            // A body panel can cross the wheel well with its centroid inside the rim.
            // Keep the entire panel on the chassis if a corner extends outside the tyre.
            const insideRim = (point: THREE.Vector3) =>
              Math.hypot(point.y - w.center.y, point.z - w.center.z) <= w.radius * 1.015 &&
              Math.abs(point.x - w.center.x) <= w.halfThick + xPad;
            if (!pureWheel && !(insideRim(a) && insideRim(b) && insideRim(c))) continue;
            matched = qi;
            break;
          }
        }
        if (matched >= 0) buckets[matched].push(t);
        else keepTris.push(t);
      }

      const movedCount = buckets.reduce((acc, list) => acc + list.length, 0);
      if (movedCount === 0) continue;

      for (let qi = 0; qi < wheels.length; qi++) {
        if (buckets[qi].length === 0) continue;
        const wGeo = buildSubGeo(geo, buckets[qi], relMat, wheels[qi].center);
        const wMesh = new THREE.Mesh(wGeo, mat);
        wMesh.castShadow = mesh.castShadow;
        wMesh.receiveShadow = mesh.receiveShadow;
        wheelGroups[qi].add(wMesh);
      }

      if (keepTris.length === 0) {
        mesh.removeFromParent();
      } else {
        const keepGeo = buildSubGeo(geo, keepTris, relMat, null);
        const keepMesh = new THREE.Mesh(keepGeo, mat);
        keepMesh.castShadow = mesh.castShadow;
        keepMesh.receiveShadow = mesh.receiveShadow;
        wrapper.add(keepMesh);
        mesh.removeFromParent();
      }
    }
  }

  createPlayerCar(carId: PlayerCarId = 'swift'): VehicleInstance {
    const spec = PLAYER_CAR_SPECS[carId];
    return this.createFromTemplate(spec.templateKey, spec.kind, spec.paintHex, true);
  }

  /**
   * Creates a traffic vehicle of the specified kind with randomized authentic Indian paint
   */
  hasTemplate(key: string): boolean {
    return this.templates.has(key);
  }

  createTrafficVehicle(kind: VehicleKind, colorOverride?: number): VehicleInstance {
    const color =
      colorOverride ?? INDIAN_CAR_COLORS[Math.floor(Math.random() * INDIAN_CAR_COLORS.length)];

    switch (kind) {
      case 'swift_hatch':
        return this.createFromTemplate('suzuki-swift', kind, color, false);
      case 'city_hatch':
        return this.createFromTemplate('tata-nano', kind, color, false);
      case 'fortuner_suv':
        return this.createFromTemplate('toyota-fortuner', kind, color, false);
      case 'creta_suv':
        return this.createFromTemplate('hyundai-creta', kind, color, false);
      case 'wrc_i20':
        return this.createFromTemplate('hyundai-i20', kind, 0xffffff, false);
      case 'tata_truck':
        return this.createFromTemplate('tata-truck', kind, color, false);
      case 'tata_signa':
        return this.createFromTemplate('tata-signa', kind, color, false);
      case 'tata_truck_wb':
        return this.createFromTemplate('tata-truck-wb', kind, color, false);
      case 'cement_mixer':
        return this.createFromTemplate('cement-mixer', kind, color, false);
      case 'pulsar_bike':
        return this.createFromTemplate('bajaj-pulsar', kind, color, false);
      case 'indian_scooter':
        return this.createFromTemplate('indian-scooter', kind, color, false);
      case 'cybertruck_hover':
        return this.createFromTemplate('cybertruck', kind, 0xd4dce4, false);
      case 'city_bus':
        return this.createFromTemplate('city-bus', kind, color, false);
      case 'auto_rickshaw':
        return this.templates.has('auto-rickshaw')
          ? this.createFromTemplate('auto-rickshaw', kind, 0xfacc15, false)
          : this.createAutoRickshaw();
    }
  }

  private createFromTemplate(
    templateKey: string,
    kind: VehicleKind,
    paintHex: number,
    isPlayer: boolean
  ): VehicleInstance {
    const tpl = this.templates.get(templateKey);
    if (!tpl) {
      return this.createFallbackCar(kind, paintHex);
    }

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const clone = tpl.clone(true);
    bodyGroup.add(clone);

    const brakeLightMats: THREE.MeshStandardMaterial[] = [];
    const shadowCasters: THREE.Mesh[] = [];
    const interiorMeshes: THREE.Object3D[] = [];
    const wheels: THREE.Object3D[] = [];
    const frontWheels: THREE.Object3D[] = [];
    const importedWheels: { object: THREE.Object3D; front: boolean }[] = [];
    const wheelObjSet = new Set<THREE.Object3D>();
    const perCarBrakeCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const toRemove: THREE.Object3D[] = [];

    const isHiddenInteriorOrMicro = (n: string): boolean =>
      n.startsWith('interior') ||
      n === 'engine' ||
      n.includes('front engine') ||
      n.includes('pedal') ||
      n.includes('floormat') ||
      n.includes('steering') ||
      n.includes('carpet') ||
      n.includes('leather') ||
      n.includes('wiper') ||
      n.includes('screw') ||
      n === 'brakes' ||
      n === 'brake' ||
      n.startsWith('logo');

    // Share static materials across instances; strip hidden micro/interior geometry on traffic.
    clone.traverse((obj) => {
      const name = obj.name.toLowerCase();

      if (isHiddenInteriorOrMicro(name)) {
        if (!isPlayer) {
          toRemove.push(obj);
          return;
        } else if (name.startsWith('interior') || name === 'engine' || name.includes('pedal') || name.includes('floormat')) {
          interiorMeshes.push(obj);
        }
      }

      if (
        name === 'wheel_fl' ||
        name === 'wheel_fr' ||
        name === 'wheel_rl' ||
        name === 'wheel_rr' ||
        /^wheel(front|rear)[lr]$/.test(name) ||
        name === 'wheellf' ||
        name === 'wheelrf' ||
        name === 'wheellb' ||
        name === 'wheelrb'
      ) {
        importedWheels.push({ object: obj, front: /fl|fr|front|lf|rf/.test(name) });
        obj.traverse((child) => wheelObjSet.add(child));
      }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (!isPlayer) {
          mesh.receiveShadow = false;
        }

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        let changed = false;
        const newMats = mats.map((m) => {
          if (!(m instanceof THREE.MeshStandardMaterial)) return m;

          const materialName = m.name.toLowerCase();

          // 1. Two-layer Clearcoat Metallic Car Paint (Sketchfab studio PBR quality!)
          if (
            materialName.endsWith('pearl_ablaze_red') ||
            materialName === 'carpaint' ||
            materialName === 'body_mat' ||
            materialName === 'body_paint' ||
            materialName === 'ag_rw_i20_wrc_2017_body'
          ) {
            changed = true;
            const keepMapColor = materialName === 'ag_rw_i20_wrc_2017_body';
            const cacheKey = `${templateKey}:clearcoat:${materialName}:${keepMapColor ? 'livery' : paintHex}`;
            let cached = this.paintMatCache.get(cacheKey);
            if (!cached) {
              cached = new THREE.MeshPhysicalMaterial({
                color: keepMapColor ? new THREE.Color(0xffffff) : new THREE.Color(paintHex),
                map: m.map,
                normalMap: m.normalMap,
                roughnessMap: m.roughnessMap,
                aoMap: m.aoMap,
                metalness: keepMapColor ? 0.35 : 0.56,
                roughness: 0.2,
                clearcoat: 1.0,
                clearcoatRoughness: 0.045,
                envMapIntensity: 1.75,
              });
              this.paintMatCache.set(cacheKey, cached);
            }
            return cached;
          }

          // 2. Glossy Reflective Tinted Automotive Glass
          if (
            materialName === 'glass_mat' ||
            materialName === 'glass' ||
            materialName === 'window' ||
            materialName === 'architectural_glass' ||
            materialName === 'transparent_glass' ||
            materialName.includes('parts_glass_mat') ||
            materialName.includes('headlight_glass') ||
            materialName === 'glass_light'
          ) {
            changed = true;
            const isHeadlightLens = materialName.includes('headlight_glass') || materialName === 'glass_light';
            const isTransparentCabin = isPlayer && (templateKey === 'suzuki-swift' || templateKey === 'hyundai-i20');
            const cacheKey = `${templateKey}:glass:${isHeadlightLens}:${isTransparentCabin}`;
            let cached = this.paintMatCache.get(cacheKey);
            if (!cached) {
              cached = new THREE.MeshPhysicalMaterial({
                color: isHeadlightLens ? 0xeef6ff : 0x0b111a,
                metalness: 0.18,
                roughness: 0.04,
                clearcoat: 1.0,
                clearcoatRoughness: 0.03,
                transparent: isHeadlightLens || isTransparentCabin,
                opacity: isHeadlightLens ? 0.36 : isTransparentCabin ? 0.62 : 1.0,
                envMapIntensity: 2.1,
              });
              this.paintMatCache.set(cacheKey, cached);
            }
            return cached;
          }

          // 5. Gleaming Chrome & Alloy Wheel Spokes
          if (
            materialName.includes('chrome') ||
            materialName === 'aluminum' ||
            materialName === 'metal'
          ) {
            changed = true;
            const cacheKey = `${templateKey}:chrome:${materialName}`;
            let cached = this.paintMatCache.get(cacheKey);
            if (!cached) {
              cached = m.clone();
              cached.metalness = 0.92;
              cached.roughness = 0.14;
              cached.envMapIntensity = 1.85;
              this.paintMatCache.set(cacheKey, cached);
            }
            return cached;
          }

          // 6. Crisp Headlight LEDs & Bus Destination Board
          if (
            materialName.includes('headlight_led') ||
            materialName.includes('headlight_halogen') ||
            materialName.includes('white_bulb') ||
            materialName === 'lamphead' ||
            materialName === 'front_light'
          ) {
            changed = true;
            const cacheKey = 'shared:headlight_emissive';
            let cached = this.paintMatCache.get(cacheKey);
            if (!cached) {
              cached = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                emissive: new THREE.Color(0xfff1cc),
                emissiveIntensity: 1.7,
                roughness: 0.1,
              });
              this.paintMatCache.set(cacheKey, cached);
            }
            return cached;
          }
          if (templateKey === 'regional-bus' && materialName === 'display') {
            changed = true;
            const cacheKey = 'bus:led_display';
            let cached = this.paintMatCache.get(cacheKey);
            if (!cached) {
              cached = m.clone();
              cached.emissive.setHex(0xf59e0b);
              cached.emissiveIntensity = 1.4;
              this.paintMatCache.set(cacheKey, cached);
            }
            return cached;
          }

          // 7. Ruby Gloss Taillights & Brake Lights
          if (
            /taillight_read_?glass/.test(materialName) ||
            materialName.includes('breaklight') ||
            ['red_glass', 'backlight', 'lamptail', 'light_back', 'taillight'].includes(materialName)
          ) {
            changed = true;
            let bMat = perCarBrakeCache.get(m);
            if (!bMat) {
              bMat = new THREE.MeshPhysicalMaterial({
                color: 0x991111,
                emissive: new THREE.Color(0xe11d1d),
                emissiveIntensity: 0.28,
                roughness: 0.12,
                metalness: 0.1,
                clearcoat: 0.9,
                envMapIntensity: 1.5,
              });
              perCarBrakeCache.set(m, bMat);
              brakeLightMats.push(bMat);
            }
            return bMat;
          }

          // 8. Authentic Maharashtra Registration Plate
          if (materialName === 'india license plate') {
            changed = true;
            const cacheKey = `suzuki-swift:plate:${isPlayer}`;
            let plate = this.paintMatCache.get(cacheKey);
            if (!plate) {
              plate = m.clone();
              plate.emissive.setHex(0);
              plate.map = isPlayer ? this.plateTexture : null;
              this.paintMatCache.set(cacheKey, plate);
            }
            return plate;
          }

          return m;
        });

        if (changed) {
          mesh.material = Array.isArray(mesh.material) ? newMats : newMats[0];
        }
      }
    });

    for (const obj of toRemove) {
      obj.removeFromParent();
    }

    // Ensure world matrices are fresh BEFORE reading wheel axle world positions!
    root.updateMatrixWorld(true);

    // The player's wheels follow the road while the body moves on its suspension.
    const wheelBox = new THREE.Box3();
    const wheelSize = new THREE.Vector3();
    for (const { object, front } of importedWheels) {
      if (!object.parent) continue;
      const hub = new THREE.Group();
      // Always center the axle hub on the wheel's true geometric bounding-box center
      // so wheels spin dead-center with zero off-axis wobble!
      wheelBox.setFromObject(object, true);
      let trueRadius = object.userData.rollingRadius || 0.34;
      if (!wheelBox.isEmpty()) {
        wheelBox.getCenter(hub.position);
        wheelBox.getSize(wheelSize);
        trueRadius = Math.max(0.16, Math.max(wheelSize.y, wheelSize.z) * 0.5);
      } else {
        object.getWorldPosition(hub.position);
      }
      const wheelParent = isPlayer ? root : bodyGroup;
      wheelParent.add(hub);

      const roll = new THREE.Group();
      hub.add(roll);
      hub.updateMatrixWorld(true);
      roll.attach(object);
      roll.userData.rollingRadius = trueRadius;
      roll.userData.axleOffset = hub.position.x;
      wheels.push(roll);
      if (front) frontWheels.push(hub);
    }

    // Our newly optimized gltf-transform GLBs are already pre-joined & Meshopt compressed;
    // only merge static meshes on unjoined multi-node templates like suzuki-swift/tata-nano.
    if (templateKey === 'suzuki-swift' || templateKey === 'tata-nano') {
      const skipMergeSet = new Set<THREE.Object3D>(wheelObjSet);
      for (const im of interiorMeshes) {
        im.traverse((c) => skipMergeSet.add(c));
      }
      this.mergeStaticMeshesByMaterial(bodyGroup, clone, skipMergeSet, isPlayer);
    }

    // Collect shadow casters after merging/stripping
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).castShadow) {
        shadowCasters.push(o as THREE.Mesh);
      }
    });

    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    const size = new THREE.Vector3();
    box.getSize(size);

    // Subtle soft contact shadow plane under the chassis so car always looks grounded
    const isTwoWheeler = kind === 'pulsar_bike' || kind === 'indian_scooter';
    const setRiderPose = isTwoWheeler
      ? this.attachCommuterRider(bodyGroup, kind)
      : undefined;
    const baseShadowW = (isTwoWheeler ? 0.78 : size.x * 0.9) * 1.18;
    const baseShadowL = size.z * 0.91 * 1.14;
    const mainShadow = this.addContactShadow(isPlayer ? root : bodyGroup, isTwoWheeler ? 0.78 : size.x * 0.9, size.z * 0.91);
    if (isPlayer) {
      for (const wheel of wheels) {
        const hub = wheel.parent!;
        this.addContactShadow(root, 0.29, 0.48, hub.position.x, hub.position.z);
      }
    }

    // Hover thruster glow pads & underbody light for flying Cybertruck
    let setHoverGlow: ((intensity: number, altitude?: number) => void) | undefined;
    if (kind === 'cybertruck_hover') {
      const thrusterGroup = new THREE.Group();
      const padMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const padGeo = new THREE.CircleGeometry(0.46, 18);
      padGeo.rotateX(Math.PI / 2);
      for (const [tx, tz] of [
        [-size.x * 0.34, -size.z * 0.31],
        [size.x * 0.34, -size.z * 0.31],
        [-size.x * 0.34, size.z * 0.31],
        [size.x * 0.34, size.z * 0.31],
      ]) {
        const pad = new THREE.Mesh(padGeo, padMat);
        pad.position.set(tx, 0.14, tz);
        thrusterGroup.add(pad);
      }
      let hoverLight: THREE.PointLight | null = null;
      if (isPlayer) {
        hoverLight = new THREE.PointLight(0x38bdf8, 0, 14, 1.5);
        hoverLight.position.set(0, -0.35, 0);
        thrusterGroup.add(hoverLight);
      }
      thrusterGroup.visible = false;
      bodyGroup.add(thrusterGroup);

      // Give flying Cybertruck its own shadow material so altitude fade doesn't affect other vehicles
      const hoverShadowMat = this.sharedShadowMat.clone();
      mainShadow.material = hoverShadowMat;

      setHoverGlow = (intensity: number, altitude = 0) => {
        const clamped = THREE.MathUtils.clamp(intensity, 0, 1);
        thrusterGroup.visible = clamped > 0.02;
        padMat.opacity = clamped * 0.88;
        if (hoverLight) hoverLight.intensity = clamped * 6.5;
        // Keep ground shadow projected on road surface and shrink/soften as altitude climbs
        const altNorm = THREE.MathUtils.clamp(altitude / 8, 0, 1);
        const sScale = 1 - altNorm * 0.52;
        mainShadow.position.y = 0.017 - altitude;
        mainShadow.scale.set(baseShadowW * sScale, 1, baseShadowL * sScale);
        mainShadow.updateMatrix();
        hoverShadowMat.opacity = 1 - altNorm * 0.65;
      };
    }

    // Add rear-left & rear-right amber turn indicator pips (zero draw cost when hidden)
    const isHeavy =
      kind === 'tata_truck' ||
      kind === 'tata_signa' ||
      kind === 'tata_truck_wb' ||
      kind === 'cement_mixer';
    // Exclude thin whip antennas (e.g. i20 WRC) from visual body height for blinkers & distant LOD boxes
    const visualHeight = kind === 'wrc_i20' ? 1.36 : size.y;
    const blinkY = isHeavy ? 1.02 : visualHeight * 0.56;
    const blinkX = size.x * 0.41;
    const blinkZ = size.z * 0.495;
    const leftBlink = new THREE.Mesh(this.sharedBlinkerGeo, this.sharedBlinkerMat);
    leftBlink.position.set(-blinkX, blinkY, blinkZ);
    leftBlink.visible = false;
    const rightBlink = new THREE.Mesh(this.sharedBlinkerGeo, this.sharedBlinkerMat);
    rightBlink.position.set(blinkX, blinkY, blinkZ);
    rightBlink.visible = false;
    bodyGroup.add(leftBlink, rightBlink);

    // High-beam dipper flash group for player car (F key)
    let dipperGroup: THREE.Group | null = null;
    if (isPlayer) {
      dipperGroup = new THREE.Group();
      for (const sx of [-size.x * 0.34, size.x * 0.34]) {
        const bulb = new THREE.Mesh(this.sharedDipperGeo, this.sharedDipperMat);
        bulb.position.set(sx, 0.66, -size.z * 0.5);
        dipperGroup.add(bulb);
      }
      const beam = new THREE.SpotLight(0xfff6d6, 9.0, 95, Math.PI / 5.5, 0.5, 1.2);
      beam.position.set(0, 0.78, -size.z * 0.46);
      const target = new THREE.Object3D();
      target.position.set(0, 0.2, -size.z * 0.5 - 38);
      dipperGroup.add(beam, target);
      beam.target = target;
      dipperGroup.visible = false;
      bodyGroup.add(dipperGroup);
    }

    // Lightweight 3-mesh distant LOD proxy for traffic > 110m away (~36 tris vs 100k–358k tris!)
    const farProxy = isPlayer ? null : this.createFarProxy(size.x, visualHeight, size.z, paintHex, kind);
    if (farProxy) {
      farProxy.visible = false;
      root.add(farProxy);
    }

    return {
      root,
      bodyGroup,
      farProxy,
      interiorMeshes,
      wheels,
      frontWheels,
      brakeLightMats,
      shadowCasters,
      castShadowEnabled: true,
      isNearLod: true,
      setCastShadow(enabled: boolean) {
        if (this.castShadowEnabled === enabled) return;
        this.castShadowEnabled = enabled;
        for (let i = 0; i < this.shadowCasters.length; i++) {
          this.shadowCasters[i].castShadow = enabled;
        }
      },
      setLod(near: boolean) {
        if (this.isNearLod === near || !this.farProxy) return;
        this.isNearLod = near;
        this.bodyGroup.visible = near;
        this.farProxy.visible = !near;
      },
      setInteriorVisible(visible: boolean) {
        for (let i = 0; i < this.interiorMeshes.length; i++) {
          this.interiorMeshes[i].visible = visible;
        }
      },
      setBlinker(dir: -1 | 0 | 1, lit: boolean) {
        leftBlink.visible = lit && dir === -1;
        rightBlink.visible = lit && dir === 1;
      },
      setDipper(on: boolean) {
        if (dipperGroup) dipperGroup.visible = on;
      },
      setHoverGlow,
      setRiderPose,
      halfWidth: isTwoWheeler ? Math.max(0.35, Math.min(0.42, size.x * 0.45)) : Math.max(0.62, size.x * 0.5),
      halfLength: isTwoWheeler ? Math.max(0.88, size.z * 0.48) : Math.max(1.2, size.z * 0.5),
      kind,
    };
  }

  /** Merges non-wheel static meshes sharing a single material to cut draw calls 2x–4x */
  private mergeStaticMeshesByMaterial(
    bodyGroup: THREE.Group,
    clone: THREE.Group,
    skipSet: Set<THREE.Object3D>,
    receiveShadow = false
  ): void {
    bodyGroup.updateMatrixWorld(true);
    const invBody = bodyGroup.matrixWorld.clone().invert();
    const buckets = new Map<THREE.Material, THREE.Mesh[]>();

    clone.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      if (skipSet.has(obj)) return;
      const mesh = obj as THREE.Mesh;
      if (Array.isArray(mesh.material)) return;
      let list = buckets.get(mesh.material);
      if (!list) {
        list = [];
        buckets.set(mesh.material, list);
      }
      list.push(mesh);
    });

    for (const [mat, meshes] of buckets) {
      if (meshes.length < 2) continue;
      const geos: THREE.BufferGeometry[] = [];
      let anyCastShadow = false;
      let canMerge = true;

      for (const m of meshes) {
        const src = m.geometry;
        if (!src.attributes.position) {
          canMerge = false;
          break;
        }
        const g = src.index ? src.toNonIndexed() : src.clone();
        // Keep only standard attributes so mergeGeometries never mismatches
        for (const attrName of Object.keys(g.attributes)) {
          if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
            g.deleteAttribute(attrName);
          }
        }
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv) {
          g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        }
        const relMatrix = invBody.clone().multiply(m.matrixWorld);
        g.applyMatrix4(relMatrix);
        geos.push(g);
        if (m.castShadow) anyCastShadow = true;
      }

      if (!canMerge || geos.length < 2) {
        geos.forEach((g) => g.dispose());
        continue;
      }

      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;

      const mergedMesh = new THREE.Mesh(merged, mat);
      mergedMesh.castShadow = anyCastShadow;
      mergedMesh.receiveShadow = receiveShadow;
      bodyGroup.add(mergedMesh);
      for (const m of meshes) {
        m.removeFromParent();
      }
    }
  }

  /** Adds an expressive, helmeted Pune commuter rider with tinted visor, backpack, head-check & aero tuck */
  private attachCommuterRider(
    bodyGroup: THREE.Group,
    kind: 'pulsar_bike' | 'indian_scooter'
  ): (leanRad: number, headYawRad: number, tuckNorm: number) => void {
    const isSportBike = kind === 'pulsar_bike';
    const isScooter = kind === 'indian_scooter';
    if (!this.riderGeoCache) {
      const buildPose = (sport: boolean) => {
        const parts: THREE.BufferGeometry[] = [];
        const torso = new THREE.CapsuleGeometry(0.165, 0.3, 6, 10);
        torso.scale(1.18, 1.0, 0.78);
        torso.rotateX(sport ? -0.32 : -0.06);
        torso.translate(0, sport ? 0.28 : 0.24, sport ? -0.02 : 0.04);
        parts.push(torso);
        for (const sx of [-0.21, 0.21]) {
          const upperArm = new THREE.CapsuleGeometry(0.055, 0.22, 4, 8);
          upperArm.rotateX(sport ? 0.82 : 0.65);
          upperArm.rotateZ(sx < 0 ? 0.14 : -0.14);
          upperArm.translate(sx, sport ? 0.32 : 0.28, sport ? -0.18 : -0.12);
          const forearm = new THREE.CapsuleGeometry(0.048, 0.22, 4, 8);
          forearm.rotateX(sport ? 1.25 : 1.15);
          forearm.translate(sx * 1.12, sport ? 0.22 : 0.19, sport ? -0.38 : -0.34);
          parts.push(upperArm, forearm);
        }
        const merged = mergeGeometries(parts)!;
        parts.forEach((p) => p.dispose());
        return merged;
      };
      const legParts: THREE.BufferGeometry[] = [];
      for (const sx of [-0.14, 0.14]) {
        const thigh = new THREE.CapsuleGeometry(0.068, 0.26, 4, 8);
        thigh.rotateX(Math.PI / 2 - 0.18);
        thigh.translate(sx, 0.76, 0.08);
        const shin = new THREE.CapsuleGeometry(0.055, 0.34, 4, 8);
        shin.rotateX(0.18);
        shin.translate(sx, 0.5, -0.04);
        legParts.push(thigh, shin);
      }
      const pants = mergeGeometries(legParts)!;
      legParts.forEach((p) => p.dispose());

      const helmet = new THREE.SphereGeometry(0.155, 12, 10);
      helmet.scale(0.95, 1.02, 1.1);
      // Tinted wrap-around helmet visor facing -Z forward
      const visor = new THREE.BoxGeometry(0.24, 0.095, 0.12);
      visor.translate(0, 0.01, -0.12);
      const backpack = new THREE.CapsuleGeometry(0.125, 0.24, 4, 8);
      backpack.scale(1.15, 1.0, 0.62);
      this.riderGeoCache = {
        sportBody: buildPose(true),
        scooterBody: buildPose(false),
        helmet,
        visor,
        backpack,
        pants,
      };
    }

    const jacketPalette = [0x1d4ed8, 0x334155, 0x991b1b, 0x0f766e, 0xd97706, 0x475569, 0x166534, 0xdbeafe];
    const helmetPalette = [0x111827, 0xdc2626, 0xf8fafc, 0x1e3a8a, 0xeab308];
    const jHex = jacketPalette[Math.floor(Math.random() * jacketPalette.length)];
    const hHex = helmetPalette[Math.floor(Math.random() * helmetPalette.length)];

    let jMat = this.riderJacketCache.get(jHex);
    if (!jMat) {
      jMat = new THREE.MeshStandardMaterial({ color: jHex, roughness: 0.76 });
      this.riderJacketCache.set(jHex, jMat);
    }
    let hMat = this.riderHelmetCache.get(hHex);
    if (!hMat) {
      hMat = new THREE.MeshPhysicalMaterial({ color: hHex, roughness: 0.16, metalness: 0.22, clearcoat: 1.0 });
      this.riderHelmetCache.set(hHex, hMat);
    }

    // Use realistic casual 3D man avatar (public/models/rider-rpm.glb) posed on the bike/scooter!
    if (this.riderTemplate) {
      const riderWrapper = new THREE.Group();
      const riderRoot = new THREE.Group();
      const man = cloneSkeleton(this.riderTemplate);
      // Dress the rider cleanly: riding jacket (per-rider color), dark denim jeans, dark boots!
      man.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (m.name === 'Wolf3D_Outfit_Top') {
            m.material = jMat;
          } else if (m.name === 'Wolf3D_Outfit_Bottom') {
            m.material = this.riderPantsMat;
          } else if (m.name === 'Wolf3D_Outfit_Footwear') {
            m.material = this.riderBagMat;
          } else if (m.name === 'Wolf3D_Headwear') {
            m.visible = false;
          }
        }
      });
      riderRoot.add(man);

      // Avatar faces +Z by default -> rotate PI to face -Z (bike forward), scale to natural ~1.68m height
      riderRoot.rotation.y = Math.PI;
      riderRoot.scale.setScalar(isSportBike ? 0.9 : 0.87);
      riderRoot.position.set(0, isSportBike ? -0.11 : -0.16, isSportBike ? 0.25 : 0.22);
      riderWrapper.add(riderRoot);
      riderWrapper.updateMatrixWorld(true);

      const findBone = (name: string) => man.getObjectByName(name);

      const aimBone = (boneName: string, childName: string, targetDir: THREE.Vector3) => {
        const bone = findBone(boneName);
        const child = findBone(childName);
        if (!bone || !child || !bone.parent) return;
        riderWrapper.updateMatrixWorld(true);
        const p0 = bone.getWorldPosition(new THREE.Vector3());
        const p1 = child.getWorldPosition(new THREE.Vector3());
        const curDir = p1.sub(p0).normalize();
        const desDir = targetDir.clone().normalize();
        const worldDelta = new THREE.Quaternion().setFromUnitVectors(curDir, desDir);
        const parentWorldQ = new THREE.Quaternion();
        bone.parent.getWorldQuaternion(parentWorldQ);
        const boneWorldQ = new THREE.Quaternion();
        bone.getWorldQuaternion(boneWorldQ);
        const newWorldQ = worldDelta.multiply(boneWorldQ);
        bone.quaternion.copy(parentWorldQ.invert().multiply(newWorldQ));
        riderWrapper.updateMatrixWorld(true);
      };

      if (isSportBike) {
        // Sport bike riding posture (Pulsar): leaning forward, knees gripping tank, feet on pegs, hands on grips
        aimBone('Spine1', 'Neck', new THREE.Vector3(0, 0.85, -0.52));
        aimBone('Head', 'HeadTop_End', new THREE.Vector3(0, 0.96, -0.22));
        aimBone('LeftUpLeg', 'LeftLeg', new THREE.Vector3(-0.34, -0.42, -0.84));
        aimBone('LeftLeg', 'LeftFoot', new THREE.Vector3(-0.08, -0.86, 0.5));
        aimBone('RightUpLeg', 'RightLeg', new THREE.Vector3(0.34, -0.42, -0.84));
        aimBone('RightLeg', 'RightFoot', new THREE.Vector3(0.08, -0.86, 0.5));
        aimBone('LeftArm', 'LeftForeArm', new THREE.Vector3(-0.24, -0.56, -0.79));
        aimBone('LeftForeArm', 'LeftHand', new THREE.Vector3(-0.04, -0.22, -0.97));
        aimBone('RightArm', 'RightForeArm', new THREE.Vector3(0.24, -0.56, -0.79));
        aimBone('RightForeArm', 'RightHand', new THREE.Vector3(0.04, -0.22, -0.97));
      } else {
        // Upright scooter commuter posture (Activa): knees forward on floorboard, upright torso, hands on grips
        aimBone('Spine1', 'Neck', new THREE.Vector3(0, 0.98, -0.18));
        aimBone('Head', 'HeadTop_End', new THREE.Vector3(0, 0.99, -0.08));
        aimBone('LeftUpLeg', 'LeftLeg', new THREE.Vector3(-0.14, -0.24, -0.96));
        aimBone('LeftLeg', 'LeftFoot', new THREE.Vector3(-0.04, -0.98, 0.18));
        aimBone('RightUpLeg', 'RightLeg', new THREE.Vector3(0.14, -0.24, -0.96));
        aimBone('RightLeg', 'RightFoot', new THREE.Vector3(0.04, -0.98, 0.18));
        aimBone('LeftArm', 'LeftForeArm', new THREE.Vector3(-0.22, -0.58, -0.78));
        aimBone('LeftForeArm', 'LeftHand', new THREE.Vector3(-0.04, -0.18, -0.98));
        aimBone('RightArm', 'RightForeArm', new THREE.Vector3(0.22, -0.58, -0.78));
        aimBone('RightForeArm', 'RightHand', new THREE.Vector3(0.04, -0.18, -0.98));
      }

      const spineBone = findBone('Spine1');
      const headBone = findBone('Head');

      // Attach a sleek glossy full-face helmet directly to the Head bone
      if (headBone && this.riderGeoCache) {
        const helmetGrp = new THREE.Group();
        const helmet = new THREE.Mesh(this.riderGeoCache.helmet, hMat);
        const visor = new THREE.Mesh(this.riderGeoCache.visor, this.riderVisorMat);
        // Head bone is inside riderRoot (rotated PI around Y), so visor faces +Z in local Head space
        visor.rotation.y = Math.PI;
        helmetGrp.add(helmet, visor);
        helmetGrp.scale.setScalar(1.06);
        helmetGrp.position.set(0, 0.11, 0.01);
        headBone.add(helmetGrp);
      }

      bodyGroup.add(riderWrapper);
      const baseSpineQ = spineBone ? spineBone.quaternion.clone() : null;
      const baseHeadQ = headBone ? headBone.quaternion.clone() : null;
      const leanAxis = new THREE.Vector3(0, 0, 1);
      const yawAxis = new THREE.Vector3(0, 1, 0);
      const tuckAxis = new THREE.Vector3(1, 0, 0);
      const qLean = new THREE.Quaternion();
      const qTuck = new THREE.Quaternion();
      const qYaw = new THREE.Quaternion();

      return (leanRad: number, headYawRad: number, tuckNorm: number) => {
        riderWrapper.rotation.z = leanRad * 0.22;
        if (spineBone && baseSpineQ) {
          qLean.setFromAxisAngle(leanAxis, leanRad * 0.16);
          qTuck.setFromAxisAngle(tuckAxis, isSportBike ? tuckNorm * 0.15 : tuckNorm * 0.05);
          spineBone.quaternion.copy(baseSpineQ).multiply(qTuck).multiply(qLean);
        }
        if (headBone && baseHeadQ) {
          qYaw.setFromAxisAngle(yawAxis, headYawRad * 0.75);
          headBone.quaternion.copy(baseHeadQ).multiply(qYaw);
        }
      };
    }

    const riderGroup = new THREE.Group();
    const legs = new THREE.Mesh(this.riderGeoCache.pants, this.riderPantsMat);
    if (isScooter) {
      legs.position.set(0, -0.06, 0.06);
    }

    // Articulated upper body pivot at hip so rider can tuck at high speed & lean into overtakes!
    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.8, isSportBike ? 0.16 : 0.2);
    const upper = new THREE.Mesh(
      isSportBike ? this.riderGeoCache.sportBody : this.riderGeoCache.scooterBody,
      jMat
    );
    const bag = new THREE.Mesh(this.riderGeoCache.backpack, this.riderBagMat);
    bag.position.set(0, isSportBike ? 0.3 : 0.26, isSportBike ? 0.15 : 0.18);
    bag.rotation.x = isSportBike ? -0.32 : -0.06;

    // Articulated helmet head pivot so rider turns head to check gaps before overtaking!
    const headPivot = new THREE.Group();
    headPivot.position.set(0, isSportBike ? 0.64 : 0.62, isSportBike ? -0.14 : 0.01);
    const helmet = new THREE.Mesh(this.riderGeoCache.helmet, hMat);
    const visor = new THREE.Mesh(this.riderGeoCache.visor, this.riderVisorMat);
    headPivot.add(helmet, visor);

    torsoPivot.add(upper, bag, headPivot);
    riderGroup.add(legs, torsoPivot);
    bodyGroup.add(riderGroup);

    return (leanRad: number, headYawRad: number, tuckNorm: number) => {
      torsoPivot.rotation.z = leanRad * 0.45;
      torsoPivot.rotation.x = isSportBike ? -tuckNorm * 0.22 : -tuckNorm * 0.08;
      headPivot.rotation.y = headYawRad;
      headPivot.rotation.x = isSportBike ? tuckNorm * 0.14 : 0;
    };
  }

  /** Ultra-lightweight 3-box silhouette proxy rendered beyond 110m (~36 tris, 3 draw calls!) */
  private createFarProxy(
    w: number,
    h: number,
    l: number,
    paintHex: number,
    kind: VehicleKind
  ): THREE.Group {
    const group = new THREE.Group();
    let paintMat = this.proxyPaintMatCache.get(paintHex);
    if (!paintMat) {
      paintMat = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.45, metalness: 0.3 });
      this.proxyPaintMatCache.set(paintHex, paintMat);
    }

    const isTall =
      kind === 'tata_truck' ||
      kind === 'tata_signa' ||
      kind === 'tata_truck_wb' ||
      kind === 'cement_mixer';
    const lowerH = isTall ? h * 0.78 : h * 0.48;
    const body = new THREE.Mesh(this.sharedBoxGeo, paintMat);
    body.scale.set(w * 0.92, lowerH, l * 0.96);
    body.position.set(0, 0.28 + lowerH * 0.5, 0);
    group.add(body);

    if (!isTall) {
      const cabin = new THREE.Mesh(this.sharedBoxGeo, this.sharedProxyGlassMat);
      cabin.scale.set(w * 0.76, h * 0.34, l * 0.48);
      cabin.position.set(0, 0.28 + lowerH + h * 0.16, l * 0.04);
      group.add(cabin);
    }

    const tailBar = new THREE.Mesh(this.sharedBoxGeo, this.sharedProxyTailMat);
    tailBar.scale.set(w * 0.72, 0.16, 0.08);
    tailBar.position.set(0, 0.28 + lowerH * 0.55, l * 0.49);
    group.add(tailBar);

    return group;
  }

  /**
   * Iconic Indian Yellow-Green Auto-Rickshaw (3-wheeler)
   */
  private createAutoRickshaw(): VehicleInstance {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const greenMat = new THREE.MeshPhysicalMaterial({
      color: 0x15803d,
      roughness: 0.28,
      metalness: 0.25,
      clearcoat: 0.8,
    });
    const yellowMat = new THREE.MeshPhysicalMaterial({
      color: 0xfacc15,
      roughness: 0.32,
      metalness: 0.2,
      clearcoat: 0.6,
    });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x111827, roughness: 0.08, envMapIntensity: 1.5 });
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.1,
    });

    // Lower green body
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.75, 2.35), greenMat);
    lower.position.set(0, 0.62, 0.05);
    lower.castShadow = true;
    bodyGroup.add(lower);

    // Yellow upper cowl & nose
    const upper = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.62, 1.95), yellowMat);
    upper.position.set(0, 1.25, 0.22);
    upper.castShadow = true;
    bodyGroup.add(upper);

    // Black soft-top canopy
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.38, 2.08), canopyMat);
    canopy.position.set(0, 1.66, 0.2);
    canopy.castShadow = true;
    bodyGroup.add(canopy);

    // Front sloped windshield
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.52, 0.06), glassMat);
    glass.position.set(0, 1.28, -0.86);
    glass.rotation.x = 0.22;
    bodyGroup.add(glass);

    // Single bright round headlight
    const hl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0b3, emissiveIntensity: 2.2 })
    );
    hl.rotation.x = Math.PI / 2;
    hl.position.set(0, 0.72, -1.14);
    bodyGroup.add(hl);

    // Rear taillights
    for (const sx of [-0.5, 0.5]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.06), brakeMat);
      tl.position.set(sx, 0.68, 1.24);
      bodyGroup.add(tl);
    }

    const wheels = this.addWheels(bodyGroup, [
      [0, 0.26, -0.95],
      [-0.62, 0.26, 0.82],
      [0.62, 0.26, 0.82],
    ], 0.26, 0.16);

    this.addContactShadow(bodyGroup, 1.45, 2.45);

    return this.wrapProceduralInstance(root, bodyGroup, wheels, [brakeMat], 0.72, 1.25, 'auto_rickshaw');
  }

  private createFallbackCar(kind: VehicleKind, paintHex: number): VehicleInstance {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const paint = new THREE.MeshPhysicalMaterial({
      color: paintHex,
      metalness: 0.55,
      roughness: 0.2,
      clearcoat: 1.0,
    });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, envMapIntensity: 1.6 });
    const brakeMat = new THREE.MeshStandardMaterial({
      color: 0xcc1111,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.2,
    });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.62, 4.35), paint);
    chassis.position.set(0, 0.62, 0);
    chassis.castShadow = true;
    bodyGroup.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.56, 2.2), glass);
    cabin.position.set(0, 1.15, 0.15);
    cabin.castShadow = true;
    bodyGroup.add(cabin);

    for (const sx of [-0.66, 0.66]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), brakeMat);
      tl.position.set(sx, 0.72, 2.18);
      bodyGroup.add(tl);
    }

    const wheels = this.addWheels(bodyGroup, [
      [-0.88, 0.34, -1.32],
      [0.88, 0.34, -1.32],
      [-0.88, 0.34, 1.32],
      [0.88, 0.34, 1.32],
    ], 0.34, 0.24);

    this.addContactShadow(bodyGroup, 1.95, 4.4);

    return this.wrapProceduralInstance(root, bodyGroup, wheels, [brakeMat], 0.94, 2.18, kind);
  }

  private wrapProceduralInstance(
    root: THREE.Group,
    bodyGroup: THREE.Group,
    wheels: THREE.Object3D[],
    brakeLightMats: THREE.MeshStandardMaterial[],
    halfWidth: number,
    halfLength: number,
    kind: VehicleKind
  ): VehicleInstance {
    const shadowCasters: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).castShadow) {
        shadowCasters.push(o as THREE.Mesh);
      }
    });
    return {
      root,
      bodyGroup,
      farProxy: null,
      interiorMeshes: [],
      wheels,
      frontWheels: [],
      brakeLightMats,
      shadowCasters,
      castShadowEnabled: true,
      isNearLod: true,
      setCastShadow(enabled: boolean) {
        if (this.castShadowEnabled === enabled) return;
        this.castShadowEnabled = enabled;
        for (let i = 0; i < this.shadowCasters.length; i++) {
          this.shadowCasters[i].castShadow = enabled;
        }
      },
      setLod() {},
      setInteriorVisible() {},
      setBlinker() {},
      setDipper() {},
      halfWidth,
      halfLength,
      kind,
    };
  }

  private addWheels(
    parent: THREE.Group,
    positions: Array<[number, number, number]>,
    radius: number,
    width: number
  ): THREE.Object3D[] {
    const key = `${radius.toFixed(2)}_${width.toFixed(2)}`;
    let cached = this.sharedTireGeoCache.get(key);
    if (!cached) {
      const tire = new THREE.CylinderGeometry(radius, radius, width, 16);
      tire.rotateZ(Math.PI / 2);
      const rim = new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.02, 10);
      rim.rotateZ(Math.PI / 2);
      cached = { tire, rim };
      this.sharedTireGeoCache.set(key, cached);
    }

    const wheels: THREE.Object3D[] = [];
    for (const [x, y, z] of positions) {
      const wg = new THREE.Group();
      wg.position.set(x, y, z);
      wg.userData.rollingRadius = radius;
      wg.userData.axleOffset = x;
      const tire = new THREE.Mesh(cached.tire, this.sharedTireMat);
      tire.castShadow = false;
      const rim = new THREE.Mesh(cached.rim, this.sharedRimMat);
      wg.add(tire, rim);
      parent.add(wg);
      wheels.push(wg);
    }
    return wheels;
  }

  private addContactShadow(parent: THREE.Group, w: number, l: number, x = 0, z = 0): THREE.Mesh {
    const plane = new THREE.Mesh(this.sharedShadowGeo, this.sharedShadowMat);
    plane.scale.set(w * 1.18, 1, l * 1.14);
    plane.position.set(x, 0.017, z);
    plane.matrixAutoUpdate = false;
    plane.updateMatrix();
    parent.add(plane);
    return plane;
  }

}

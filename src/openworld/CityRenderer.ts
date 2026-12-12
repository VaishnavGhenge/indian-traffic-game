import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { VehicleInstance, VehicleKind, VehicleLibrary, rollTyres } from '../vehicles/VehicleLibrary';
import { dressTraffic } from '../vehicles/TrafficTrim';
import { loadHighwayAssets, HighwayAssets } from '../world/HighwayAssets';
import { facadeTile, Frontages } from '../world/Facades';
import { createPuneTowerEmissiveTexture } from '../world/ProceduralTextures';
import type { TDAgent } from '../topdown/TopDownSim';
import { TD_PLAYER_SPECS, TD_VEHICLE_SPECS, TDPlayerRideId, TDVehicleKind } from '../topdown/TopDownTypes';
import {
  BLOCK, KERB, LOT_INSET, ROAD_HALF, STOP, blockOf, hasSignal, lotAt, signalFor,
} from './CityMap';
import type { OpenWorldSim, OWCar, OWPlayer } from './OpenWorldSim';

export type TimeOfDay = 'day' | 'sunset' | 'night';
export type CameraMode = 'chase' | 'far' | 'hood';

const RADIUS = 5; // blocks streamed around the player in each direction
const SPAN = 2 * RADIUS + 1;
const BLOCKS = SPAN * SPAN;
const SEG = BLOCK - 2 * ROAD_HALF;
const LOT = BLOCK - 2 * LOT_INSET;

function trafficModel(kind: TDVehicleKind): VehicleKind {
  switch (kind) {
    case 'swift': return 'swift_hatch';
    case 'fortuner': return 'fortuner_suv';
    case 'creta': return 'creta_suv';
    case 'i20': return 'wrc_i20';
    case 'nano': return 'city_hatch';
    case 'auto': return 'auto_rickshaw';
    case 'pulsar': return 'pulsar_bike';
    case 'splendor': return 'pulsar_bike';
    case 'activa': return 'indian_scooter';
    case 'tata_truck': return 'tata_truck_wb';
    case 'cement_mixer': return 'cement_mixer';
    case 'pmpml_bus': case 'shivneri_bus': return 'city_bus';
  }
}

/** Road markings for one 84 m segment, Indian style: kerb edge lines, dashed lane line, solid centre, zebra at both ends. */
function markingTexture(): THREE.CanvasTexture {
  const ppm = 16;
  const c = document.createElement('canvas');
  c.width = 2 * ROAD_HALF * ppm;
  c.height = SEG * ppm;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  const mid = c.width / 2;
  const line = (x: number, w: number, color: string, dash = 0, gap = 0) => {
    g.fillStyle = color;
    if (!dash) { g.fillRect(x - w / 2, 7 * ppm, w, c.height - 14 * ppm); return; }
    for (let y = 7 * ppm; y < c.height - 7 * ppm; y += (dash + gap) * ppm) g.fillRect(x - w / 2, y, w, dash * ppm);
  };
  line(mid - 0.12 * ppm, 0.15 * ppm, '#f4d03f');
  line(mid + 0.12 * ppm, 0.15 * ppm, '#f4d03f');
  for (const side of [-1, 1]) {
    line(mid + side * 3.85 * ppm, 0.14 * ppm, 'rgba(240,240,235,.92)', 3, 5);
    line(mid + side * 7.6 * ppm, 0.15 * ppm, 'rgba(240,240,235,.85)');
  }
  // Zebra crossings and stop lines.
  g.fillStyle = 'rgba(242,242,236,.9)';
  for (const end of [0, 1]) {
    const y0 = end ? c.height - 4.5 * ppm : 0.6 * ppm;
    for (let x = 0.4 * ppm; x < c.width - 0.4 * ppm; x += 1.1 * ppm) g.fillRect(x, y0, 0.55 * ppm, 3.9 * ppm);
    // Stop line STOP metres from the junction centre, on the approach side only.
    // The canvas top is the north end: northbound traffic keeps left, i.e. the west (left) half.
    const fromEnd = (STOP - ROAD_HALF) * ppm;
    const stop = end ? c.height - fromEnd - 0.3 * ppm : fromEnd;
    if (end) g.fillRect(mid, stop, mid, 0.3 * ppm);
    else g.fillRect(0, stop, mid, 0.3 * ppm);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Facade textures tile in metres on every instanced box, regardless of its scale. */
function tileFacade(mat: THREE.MeshStandardMaterial, tileW: number, tileH: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float fw = abs(normal.x) > 0.5 ? sc.z : sc.x;
  vec2 rep = abs(normal.y) > 0.5 ? vec2(0.0) : vec2(max(1.0, floor(fw / ${tileW.toFixed(1)} + 0.5)), max(1.0, floor(sc.y / ${tileH.toFixed(1)} + 0.5)));
  #ifdef USE_MAP
  vMapUv *= rep;
  #endif
  #ifdef USE_EMISSIVEMAP
  vEmissiveMapUv *= rep;
  #endif
#endif`);
  };
  mat.customProgramCacheKey = () => `facade-${tileW}-${tileH}`;
}

/** Build InstancedMeshes that reproduce a multi-mesh GLB group, for trees. */
class InstancedModel {
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly tmp = new THREE.Matrix4();
  readonly height: number;
  constructor(group: THREE.Group, capacity: number, scene: THREE.Scene) {
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    this.height = Math.max(0.1, box.max.y - box.min.y);
    const base = box.min.y;
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const geo = m.geometry.clone();
      geo.applyMatrix4(m.matrixWorld);
      geo.translate(0, -base, 0);
      const inst = new THREE.InstancedMesh(geo, m.material, capacity);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.count = 0;
      inst.frustumCulled = false;
      scene.add(inst);
      this.meshes.push(inst);
    });
  }
  set(index: number, matrix: THREE.Matrix4): void {
    for (const m of this.meshes) m.setMatrixAt(index, matrix);
  }
  finish(count: number): void {
    for (const m of this.meshes) {
      m.count = count;
      m.instanceMatrix.needsUpdate = true;
    }
  }
}

interface CarVisual { inst: VehicleInstance; kind: TDVehicleKind }

export class CityRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.25, 900);
  private readonly vehicles = new VehicleLibrary();
  private assets!: HighwayAssets;
  private readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
  private readonly hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5b5146, 1.1);
  private readonly sky = new Sky();
  private readonly headlamp = new THREE.SpotLight(0xfff3d6, 0, 70, 0.55, 0.45, 1.2);
  private time: TimeOfDay = 'day';
  cameraMode: CameraMode = 'chase';

  // City instanced layers.
  private roads!: THREE.InstancedMesh;
  private marks!: THREE.InstancedMesh;
  private junctions!: THREE.InstancedMesh;
  private walks!: THREE.InstancedMesh;
  private lotTops!: Record<'paved' | 'park' | 'ground', THREE.InstancedMesh>;
  private towers!: THREE.InstancedMesh[]; // residential, IT, shops
  private roofs!: THREE.InstancedMesh;
  private tanks!: THREE.InstancedMesh;
  private trees!: InstancedModel[];
  private poles!: THREE.InstancedMesh;
  private lamps!: THREE.InstancedMesh;
  private sigPoles!: THREE.InstancedMesh;
  private sigHeads!: THREE.InstancedMesh;
  private sigLamps!: THREE.InstancedMesh;
  private sigSlots: Array<{ i: number; j: number; alongX: boolean }> = [];
  private ground!: THREE.Mesh;
  private towerMats: THREE.MeshStandardMaterial[] = [];
  private frontages!: Frontages;
  private lampMat!: THREE.MeshStandardMaterial;
  private centre = '';

  private playerInst: VehicleInstance | null = null;
  private playerRide: TDPlayerRideId | null = null;
  private readonly visuals = new Map<number, CarVisual>();
  private readonly pool = new Map<TDVehicleKind, VehicleInstance[]>();
  private readonly seen = new Set<number>();

  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v3 = new THREE.Vector3();
  private readonly s3 = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly camPos = new THREE.Vector3();
  private readonly camLook = new THREE.Vector3();
  private camReady = false;
  private lastU = 0;
  private pitch = 0;
  private signalTimer = 0;
  private blink = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    this.sky.scale.setScalar(4000);
    this.scene.add(this.sky);
    this.scene.add(this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -75;
    sc.right = sc.top = 75;
    sc.near = 1;
    sc.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.headlamp.castShadow = false;
    this.scene.add(this.headlamp, this.headlamp.target);
    this.scene.fog = new THREE.Fog(0xc9d6e2, 160, 520);
    this.resize();
  }

  async init(onProgress?: (pct: number, label: string) => void): Promise<void> {
    onProgress?.(4, 'Loading city textures and vehicles...');
    const [assets] = await Promise.all([
      loadHighwayAssets(this.renderer),
      this.vehicles.loadAll((pct, label) => onProgress?.(Math.min(95, Math.round(8 + pct * 0.85)), label)),
    ]);
    this.assets = assets;
    this.buildLayers();
    this.setTime(this.time);
    onProgress?.(100, 'Ready');
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  // ---------- City ----------

  private buildLayers(): void {
    const a = this.assets;
    const asphalt = a.asphalt.clone();
    asphalt.repeat.set(2, SEG / 8);
    asphalt.needsUpdate = true;
    const asphaltN = a.asphaltNormal.clone();
    asphaltN.repeat.copy(asphalt.repeat);
    asphaltN.needsUpdate = true;
    const roadMat = new THREE.MeshStandardMaterial({ map: asphalt, normalMap: asphaltN, roughness: 0.92, color: 0xb8b8b8 });
    const roadGeo = new THREE.PlaneGeometry(2 * ROAD_HALF, SEG).rotateX(-Math.PI / 2);
    this.roads = this.instanced(roadGeo, roadMat, BLOCKS * 2, false, true);

    const markMat = new THREE.MeshStandardMaterial({
      map: markingTexture(), transparent: true, roughness: 0.7, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.marks = this.instanced(roadGeo, markMat, BLOCKS * 2, false, true);

    const jAsphalt = a.asphalt.clone();
    jAsphalt.repeat.set(2, 2);
    jAsphalt.needsUpdate = true;
    const jMat = new THREE.MeshStandardMaterial({ map: jAsphalt, roughness: 0.92, color: 0xb0b0b0 });
    this.junctions = this.instanced(new THREE.PlaneGeometry(2 * ROAD_HALF, 2 * ROAD_HALF).rotateX(-Math.PI / 2), jMat, BLOCKS, false, true);

    const paver = a.concrete.clone();
    paver.repeat.set(SEG / 3, SEG / 3);
    paver.needsUpdate = true;
    const walkMat = new THREE.MeshStandardMaterial({ map: paver, color: 0xc9c2b4, roughness: 0.9 });
    this.walks = this.instanced(new THREE.BoxGeometry(SEG, KERB, SEG).translate(0, KERB / 2, 0), walkMat, BLOCKS, false, true);

    const lotGeo = new THREE.PlaneGeometry(LOT, LOT).rotateX(-Math.PI / 2);
    const paved = a.concrete.clone();
    paved.repeat.set(LOT / 6, LOT / 6);
    paved.needsUpdate = true;
    const grass = a.dryField.clone();
    grass.repeat.set(LOT / 10, LOT / 10);
    grass.needsUpdate = true;
    const dirt = a.gravel.clone();
    dirt.repeat.set(LOT / 8, LOT / 8);
    dirt.needsUpdate = true;
    this.lotTops = {
      paved: this.instanced(lotGeo, new THREE.MeshStandardMaterial({ map: paved, color: 0xa9a49a, roughness: 0.95 }), BLOCKS, false, true),
      park: this.instanced(lotGeo, new THREE.MeshStandardMaterial({ map: grass, color: 0x7fae5a, roughness: 1 }), BLOCKS, false, true),
      ground: this.instanced(lotGeo, new THREE.MeshStandardMaterial({ map: dirt, color: 0xc7a582, roughness: 1 }), BLOCKS, false, true),
    };

    // Buildings: residential, IT glass, shop rows.
    const res = facadeTile(a.facades, .504, .002, .492, .495);
    const resE = createPuneTowerEmissiveTexture('residential');
    resE.wrapS = resE.wrapT = THREE.RepeatWrapping;
    const it = facadeTile(a.facades, .002, .509, .494, .487);
    const itE = createPuneTowerEmissiveTexture('it_glass');
    itE.wrapS = itE.wrapT = THREE.RepeatWrapping;
    this.frontages = new Frontages(a.facades);
    const shop = this.frontages.shops[0];
    const resMat = new THREE.MeshStandardMaterial({ map: res, emissive: 0xffc870, emissiveMap: resE, emissiveIntensity: 0, roughness: 0.75, metalness: 0.08 });
    const itMat = new THREE.MeshStandardMaterial({ map: it, emissive: 0xffd088, emissiveMap: itE, emissiveIntensity: 0, roughness: 0.2, metalness: 0.35 });
    const shopMat = new THREE.MeshStandardMaterial({ map: shop.map, emissive: 0xffd59f, emissiveMap: shop.map, emissiveIntensity: 0.1, roughness: 0.8 });
    tileFacade(resMat, 14, 16);
    tileFacade(itMat, 14, 16);
    tileFacade(shopMat, 18, 30);
    this.towerMats = [resMat, itMat, shopMat];
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.towers = this.towerMats.map(m => this.instanced(box, m, BLOCKS * 16, true, true));
    this.roofs = this.instanced(box, new THREE.MeshStandardMaterial({ color: 0x5b6068, map: a.concrete, roughness: 0.9 }), BLOCKS * 16, true, true);
    this.tanks = this.instanced(new THREE.CylinderGeometry(0.9, 0.9, 1.7, 10).translate(0, 0.85, 0),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }), BLOCKS * 8, true, false);

    this.trees = a.broadleaf.map(g => new InstancedModel(g, BLOCKS * 24, this.scene));

    // Street lights.
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.6, roughness: 0.45 });
    this.poles = this.instanced(new THREE.CylinderGeometry(0.08, 0.12, 8, 6).translate(0, 4, 0), poleMat, BLOCKS * 4, true, false);
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.4 });
    this.lamps = this.instanced(new THREE.BoxGeometry(0.5, 0.16, 1.6).translate(0, 7.95, 0.7), this.lampMat, BLOCKS * 4, false, false);

    // Traffic signals: pole + housing + three lamps per approach.
    const sigMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6 });
    this.sigPoles = this.instanced(new THREE.CylinderGeometry(0.09, 0.11, 3.6, 6).translate(0, 1.8, 0), sigMat, BLOCKS * 4, true, false);
    this.sigHeads = this.instanced(new THREE.BoxGeometry(0.42, 1.2, 0.3).translate(0, 4.1, 0), sigMat, BLOCKS * 4, true, false);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.sigLamps = this.instanced(new THREE.SphereGeometry(0.13, 10, 8), lampMat, BLOCKS * 12, false, false);
    this.sigLamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BLOCKS * 12 * 3), 3);

    const field = a.dryField.clone();
    field.repeat.set(300, 300);
    field.needsUpdate = true;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: field, color: 0x9c8f78, roughness: 1 }));
    this.ground.position.y = -0.05;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, cast: boolean, receive: boolean): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.castShadow = cast;
    m.receiveShadow = receive;
    m.count = 0;
    m.frustumCulled = false;
    this.scene.add(m);
    return m;
  }

  /** Refill every instanced layer when the player moves into a new block. */
  private rebuildCity(bi: number, bj: number): void {
    const m = this.m4;
    const q = this.q;
    const up = new THREE.Vector3(0, 1, 0);
    const n = { road: 0, junc: 0, walk: 0, paved: 0, park: 0, ground: 0, t0: 0, t1: 0, t2: 0, roof: 0, tank: 0, pole: 0, sig: 0 };
    const tc = [0, 0];
    const place = (mesh: THREE.InstancedMesh, idx: number, x: number, y: number, z: number, yaw = 0, sx = 1, sy = 1, sz = 1) => {
      q.setFromAxisAngle(up, yaw);
      m.compose(this.v3.set(x, y, z), q, this.s3.set(sx, sy, sz));
      mesh.setMatrixAt(idx, m);
    };
    this.sigSlots = [];
    for (let i = bi - RADIUS; i <= bi + RADIUS; i++) {
      for (let j = bj - RADIUS; j <= bj + RADIUS; j++) {
        const x0 = i * BLOCK;
        const z0 = j * BLOCK;
        // Road segment along x = x0 (north-south) and along z = z0 (east-west).
        place(this.roads, n.road, x0, 0, z0 + BLOCK / 2);
        place(this.marks, n.road++, x0, 0.01, z0 + BLOCK / 2);
        place(this.roads, n.road, x0 + BLOCK / 2, 0, z0, Math.PI / 2);
        place(this.marks, n.road++, x0 + BLOCK / 2, 0.01, z0, Math.PI / 2);
        place(this.junctions, n.junc++, x0, 0.002, z0);
        place(this.walks, n.walk++, x0 + BLOCK / 2, 0, z0 + BLOCK / 2);
        const lot = lotAt(i, j);
        const top = lot.kind === 'park' ? 'park' : lot.kind === 'ground' ? 'ground' : 'paved';
        place(this.lotTops[top], n[top]++, x0 + BLOCK / 2, KERB + 0.01, z0 + BLOCK / 2);
        for (const b of lot.buildings) {
          const key = (['t0', 't1', 't2'] as const)[b.style];
          const mesh = this.towers[b.style];
          place(mesh, n[key], b.x, KERB, b.z, 0, b.w, b.h, b.d);
          mesh.setColorAt(n[key]++, this.color.setHex(b.tint));
          place(this.roofs, n.roof++, b.x, KERB + b.h, b.z, 0, b.w + 0.4, 0.9, b.d + 0.4);
          if (b.style === 0 && n.tank < BLOCKS * 8) place(this.tanks, n.tank++, b.x + b.w * 0.25, KERB + b.h + 0.9, b.z - b.d * 0.2);
        }
        for (const t of lot.trees) {
          const model = this.trees[t.variant];
          const s = (7.5 * t.scale) / model.height;
          q.setFromAxisAngle(up, (t.x * 13.7 + t.z) % 6.28);
          m.compose(this.v3.set(t.x, KERB, t.z), q, this.s3.set(s, s, s));
          model.set(tc[t.variant]++, m);
        }
        // Two street lights on this block's west and north footpaths.
        for (const k of [0.3, 0.7]) {
          place(this.poles, n.pole, x0 + ROAD_HALF + 0.7, KERB, z0 + BLOCK * k, -Math.PI / 2);
          place(this.lamps, n.pole++, x0 + ROAD_HALF + 0.7, KERB, z0 + BLOCK * k, -Math.PI / 2);
          place(this.poles, n.pole, x0 + BLOCK * k, KERB, z0 + ROAD_HALF + 0.7, Math.PI);
          place(this.lamps, n.pole++, x0 + BLOCK * k, KERB, z0 + ROAD_HALF + 0.7, Math.PI);
        }
        // Signals at the junction (x0, z0): one pole per approach, on the approach's left (India keeps left).
        if (hasSignal(i, j)) {
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            // Approach travelling (dx, dz). Left of travel is (dz, -dx). Pole sits before the junction, on the left kerb.
            const px = x0 - dx * (ROAD_HALF + 1.2) + dz * (ROAD_HALF + 1.2);
            const pz = z0 - dz * (ROAD_HALF + 1.2) - dx * (ROAD_HALF + 1.2);
            const face = Math.atan2(-dx, -dz); // lamps face oncoming traffic: local +z points at -travel
            place(this.sigPoles, n.sig, px, KERB, pz, face);
            place(this.sigHeads, n.sig, px, KERB, pz, face);
            for (let l = 0; l < 3; l++) {
              const ox = Math.sin(face) * 0.17;
              const oz = Math.cos(face) * 0.17;
              place(this.sigLamps, n.sig * 3 + l, px + ox, KERB + 4.48 - l * 0.38, pz + oz);
            }
            this.sigSlots.push({ i, j, alongX: dx !== 0 });
            n.sig++;
          }
        }
      }
    }
    const fin = (mesh: THREE.InstancedMesh, count: number) => {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
    fin(this.roads, n.road); fin(this.marks, n.road); fin(this.junctions, n.junc); fin(this.walks, n.walk);
    fin(this.lotTops.paved, n.paved); fin(this.lotTops.park, n.park); fin(this.lotTops.ground, n.ground);
    fin(this.towers[0], n.t0); fin(this.towers[1], n.t1); fin(this.towers[2], n.t2);
    fin(this.roofs, n.roof); fin(this.tanks, n.tank);
    fin(this.poles, n.pole); fin(this.lamps, n.pole);
    fin(this.sigPoles, n.sig); fin(this.sigHeads, n.sig); fin(this.sigLamps, n.sig * 3);
    this.trees[0].finish(tc[0]);
    this.trees[1].finish(tc[1]);
    this.signalTimer = 0;
  }

  private updateSignals(time: number): void {
    const off = 0.07;
    const colors = [[1, 0.08, 0.05], [1, 0.62, 0.05], [0.1, 1, 0.35]];
    let k = 0;
    for (const slot of this.sigSlots) {
      const s = signalFor(slot.i, slot.j, slot.alongX, time);
      const lit = s === 'red' ? 0 : s === 'amber' ? 1 : 2;
      for (let l = 0; l < 3; l++) {
        const [r, g, b] = colors[l];
        const f = l === lit ? 1.6 : off;
        this.sigLamps.setColorAt(k++, this.color.setRGB(r * f, g * f, b * f));
      }
    }
    if (this.sigLamps.instanceColor) this.sigLamps.instanceColor.needsUpdate = true;
  }

  setTime(t: TimeOfDay): void {
    this.time = t;
    if (!this.towerMats.length) return;
    const night = t === 'night';
    const u = this.sky.material.uniforms;
    const elevation = t === 'day' ? 38 : t === 'sunset' ? 3.5 : -8;
    const phi = THREE.MathUtils.degToRad(90 - elevation);
    const theta = THREE.MathUtils.degToRad(t === 'sunset' ? 250 : 210);
    const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(sunDir);
    u.turbidity.value = t === 'sunset' ? 8 : 4;
    u.rayleigh.value = t === 'sunset' ? 2.6 : 1.4;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.85;
    this.sky.visible = !night;
    this.scene.background = night ? new THREE.Color(0x0b1220) : null;
    this.sunDir.copy(sunDir.y > 0.08 ? sunDir : new THREE.Vector3(0.4, 0.8, 0.3)).normalize();
    this.sun.intensity = t === 'day' ? 2.7 : t === 'sunset' ? 1.5 : 0.12;
    this.sun.color.setHex(t === 'sunset' ? 0xffb071 : night ? 0x9fb4ff : 0xfff1dc);
    this.hemi.intensity = t === 'day' ? 1.1 : t === 'sunset' ? 0.65 : 0.22;
    this.hemi.color.setHex(night ? 0x334466 : t === 'sunset' ? 0xffc8a0 : 0xcfe3ff);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(t === 'day' ? 0xc9d6e2 : t === 'sunset' ? 0xd9a27e : 0x0b1220);
    fog.near = night ? 60 : 160;
    fog.far = night ? 360 : 520;
    this.renderer.toneMappingExposure = t === 'day' ? 0.95 : t === 'sunset' ? 0.85 : 1.15;
    this.scene.environmentIntensity = night ? 0.12 : 0.55;
    this.towerMats[0].emissiveIntensity = night ? 0.9 : t === 'sunset' ? 0.35 : 0;
    this.towerMats[1].emissiveIntensity = night ? 1.0 : t === 'sunset' ? 0.4 : 0;
    this.towerMats[2].emissiveIntensity = night ? 1.4 : 0.1;
    this.lampMat.emissiveIntensity = night ? 3 : t === 'sunset' ? 0.8 : 0;
    this.headlamp.intensity = night ? 260 : t === 'sunset' ? 60 : 0;
  }
  private readonly sunDir = new THREE.Vector3(0.4, 0.8, 0.3);
  get night(): boolean { return this.time === 'night'; }

  // ---------- Vehicles ----------

  private ensurePlayer(ride: TDPlayerRideId): VehicleInstance {
    if (this.playerInst && this.playerRide === ride) return this.playerInst;
    if (this.playerInst) this.scene.remove(this.playerInst.root);
    let inst: VehicleInstance;
    if (ride === 'pulsar') {
      inst = this.vehicles.createTrafficVehicle('pulsar_bike', parseInt(TD_PLAYER_SPECS.pulsar.paint.slice(1), 16));
      inst.setLod(true);
      inst.setCastShadow(true);
    } else inst = this.vehicles.createPlayerCar(ride);
    this.scene.add(inst.root);
    inst.root.add(this.headlamp);
    this.headlamp.position.set(0, 0.9, -inst.halfLength);
    inst.root.add(this.headlamp.target);
    this.headlamp.target.position.set(0, 0, -inst.halfLength - 20);
    this.playerInst = inst;
    this.playerRide = ride;
    this.camReady = false;
    return inst;
  }

  private takeVisual(c: OWCar): VehicleInstance {
    const pooled = this.pool.get(c.kind)?.pop();
    if (pooled) { pooled.root.visible = true; pooled.root.userData.placed = false; return pooled; }
    let inst: VehicleInstance;
    if (c.kind === 'pmpml_bus' || c.kind === 'shivneri_bus') {
      inst = this.vehicles.createTrafficVehicle('city_bus', c.id % 3 ? 0x569541 : 0xd97706);
      inst.root.scale.setScalar(TD_VEHICLE_SPECS[c.kind].length / 11.2);
    } else inst = this.vehicles.createTrafficVehicle(trafficModel(c.kind), c.color);
    dressTraffic(inst, { kind: c.kind, id: c.id } as TDAgent, this.vehicles.personModel);
    this.scene.add(inst.root);
    return inst;
  }

  /** Place a vehicle model. Sim heading h has forward (cos h, sin h); models face local -Z. */
  private pose(inst: VehicleInstance, x: number, y: number, z: number, h: number, steer: number): void {
    const root = inst.root;
    const oldYaw = root.rotation.y;
    const px = root.position.x;
    const pz = root.position.z;
    root.position.set(x, y, z);
    root.rotation.order = 'YXZ';
    root.rotation.y = -h - Math.PI / 2;
    if (root.userData.placed) {
      const dx = x - px;
      const dz = z - pz;
      if (dx * dx + dz * dz < 64) {
        const dist = dx * Math.cos(h) + dz * Math.sin(h);
        const turn = oldYaw - root.rotation.y;
        rollTyres(inst, dist, Math.atan2(Math.sin(turn), Math.cos(turn)));
      }
    }
    root.userData.placed = true;
    for (const fw of inst.frontWheels) fw.rotation.y = -steer;
  }

  // ---------- Frame ----------

  render(sim: OpenWorldSim, dt: number, blinkerHeld: -1 | 0 | 1): void {
    const p = sim.player;
    const bi = blockOf(p.x);
    const bj = blockOf(p.z);
    const key = bi + ',' + bj;
    if (key !== this.centre) {
      this.centre = key;
      this.rebuildCity(bi, bj);
    }
    this.signalTimer -= dt;
    if (this.signalTimer <= 0) {
      this.signalTimer = 0.2;
      this.updateSignals(sim.time);
    }
    this.blink = (this.blink + dt) % 0.9;
    const blinkOn = this.blink < 0.45;

    // Player.
    const inst = this.ensurePlayer(p.ride);
    this.pose(inst, p.x, p.y, p.z, p.h, p.steer);
    const spec = TD_PLAYER_SPECS[p.ride];
    const accel = (p.u - this.lastU) / Math.max(dt, 1e-3);
    this.lastU = p.u;
    this.pitch = this.pitch + (Math.max(-9, Math.min(9, accel)) - this.pitch) * Math.min(1, dt * 6);
    if (inst.setRiderPose) {
      inst.bodyGroup.rotation.z = -p.lean;
      inst.setRiderPose(p.lean, p.steer * 0.6, Math.min(1, Math.abs(p.u) / 38));
    } else {
      const latG = (p.u * p.r) / 9.81;
      inst.bodyGroup.rotation.z = Math.max(-1, Math.min(1, -latG * 0.5 * spec.rollFactor)) * 0.05;
      inst.bodyGroup.rotation.x = (-this.pitch / 11) * 0.03;
    }
    inst.setLights(this.time !== 'day', false, p.braking, p.reverse, blinkOn ? blinkerHeld : 0);

    // Traffic.
    this.seen.clear();
    for (const c of sim.cars) {
      const dist = Math.hypot(c.x - p.x, c.z - p.z);
      if (dist > 300) continue;
      this.seen.add(c.id);
      let vis = this.visuals.get(c.id);
      if (!vis) {
        vis = { inst: this.takeVisual(c), kind: c.kind };
        this.visuals.set(c.id, vis);
      }
      const spec2 = TD_VEHICLE_SPECS[c.kind];
      const downed = !!c.wreck && spec2.isTwoWheeler;
      this.pose(vis.inst, c.x, downed ? 0.32 : 0, c.z, c.h, c.steer);
      vis.inst.bodyGroup.rotation.z = downed ? 1.45 : 0;
      vis.inst.setLod(dist < 75);
      vis.inst.setCastShadow(dist < 50);
      vis.inst.setLights(this.time !== 'day', false, c.braking, false, blinkOn && !c.wreck ? c.blinker : 0);
    }
    for (const [id, vis] of this.visuals) {
      if (this.seen.has(id)) continue;
      vis.inst.root.visible = false;
      let list = this.pool.get(vis.kind);
      if (!list) this.pool.set(vis.kind, list = []);
      list.push(vis.inst);
      this.visuals.delete(id);
    }

    // Sun and shadow box follow the player.
    this.sun.position.set(p.x, 0, p.z).addScaledVector(this.sunDir, 220);
    this.sun.target.position.set(p.x, 0, p.z);
    this.ground.position.x = Math.round(p.x / 50) * 50;
    this.ground.position.z = Math.round(p.z / 50) * 50;
    this.updateCamera(p, dt);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCamera(p: OWPlayer, dt: number): void {
    const fx = Math.cos(p.h);
    const fz = Math.sin(p.h);
    const bike = p.ride === 'pulsar';
    let back = bike ? 5.2 : 6.6;
    let up = bike ? 2.1 : 2.6;
    if (this.cameraMode === 'far') { back *= 1.9; up *= 2.3; }
    const shake = p.shake * 0.25;
    if (this.cameraMode === 'hood') {
      this.camPos.set(p.x + fx * (bike ? 0.1 : 0.4), p.y + (bike ? 1.45 : 1.3), p.z + fz * (bike ? 0.1 : 0.4));
      this.camLook.set(p.x + fx * 20, p.y + 1.1, p.z + fz * 20);
      this.camera.position.copy(this.camPos);
    } else {
      const want = this.v3.set(p.x - fx * back, p.y + up, p.z - fz * back);
      if (!this.camReady) { this.camPos.copy(want); this.camReady = true; }
      const k = 1 - Math.exp(-dt * (this.cameraMode === 'far' ? 4 : 6.5));
      this.camPos.lerp(want, k);
      // Keep a fixed distance so a fast car does not drag the camera far behind.
      const dx = this.camPos.x - p.x;
      const dz = this.camPos.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > back * 1.25) { this.camPos.x = p.x + (dx / d) * back * 1.25; this.camPos.z = p.z + (dz / d) * back * 1.25; }
      this.camera.position.copy(this.camPos);
      this.camLook.set(p.x + fx * 4, p.y + 1.1, p.z + fz * 4);
    }
    this.camera.position.x += (Math.random() - 0.5) * shake;
    this.camera.position.y += (Math.random() - 0.5) * shake;
    this.camera.lookAt(this.camLook);
    const fov = 60 + Math.min(14, Math.abs(p.u) * 0.32);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
    }
  }

  cycleCamera(): CameraMode {
    this.cameraMode = this.cameraMode === 'chase' ? 'far' : this.cameraMode === 'far' ? 'hood' : 'chase';
    this.camReady = false;
    return this.cameraMode;
  }
}

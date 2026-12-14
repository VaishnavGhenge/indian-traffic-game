import { BodyReflections } from '../vehicles/BodyReflections';
import { dressTraffic } from '../vehicles/TrafficTrim';
import { qualityLevels, type GraphicsQuality } from './GraphicsQuality';
import { WeatherRig, type Weather } from '../world/WeatherRig';
import { Cockpit } from './Cockpit';
import * as THREE from 'three';
import { IndianHighwayWorld } from '../world/IndianHighwayWorld';
import { createRoadSample } from '../world/RoadCurve';
import { VehicleInstance, VehicleKind, VehicleLibrary, rollTyres } from '../vehicles/VehicleLibrary';
import type { Racer } from './LanProtocol';
import type { TDAgent, TopDownSim } from './TopDownSim';
import type { Drive3DSim } from './Drive3DSim';
import type { TDPlayerRideId, TDVehicleKind } from './TopDownTypes';
import { TD_VEHICLE_SPECS } from './TopDownTypes';

export interface GameRenderer {
  resize(): void;
  render(sim: TopDownSim, dt: number, nowMs: number, peers?: readonly Racer[], compact?: boolean): void;
  init?(onProgress?: (pct: number, label: string) => void): Promise<void>;
  toggleCamera?(): 'chase' | 'hood' | 'cockpit' | 'fpv';
  /** LAN spectating: follow this peer's car with the chase camera (null = local player). */
  setSpectateTarget?(peerNumber: number | null): void;
}

interface AgentVisual {
  inst: VehicleInstance;
  kind: TDVehicleKind;
}

interface PeerVisual {
  inst: VehicleInstance;
  ride: TDPlayerRideId;
  badge: THREE.Sprite;
  name: string;
}

interface Spark3D {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

function parseHexColor(css: string): number {
  const clean = css.trim().replace('#', '');
  const n = parseInt(clean, 16);
  return Number.isFinite(n) ? n : 0xdce3ea;
}

function mapTDKindTo3D(kind: TDVehicleKind): VehicleKind {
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
    case 'pmpml_bus': return 'city_bus';
    case 'shivneri_bus': return 'city_bus';
  }
}

export class TopDown3DRenderer implements GameRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: IndianHighwayWorld;
  private readonly vehicles: VehicleLibrary;

  private ready = false;
  private weather: WeatherRig;
  private cabin?: Cockpit;
  get wiperPhase(): number { return this.cabin?.wiperPhase ?? 0; }
  getClosestMetroTrain(s: number, lateral: number) {
    return this.world.getClosestMetroTrain(s, lateral);
  }
  private preset: Weather = 'sunset';
  private showroom = true;
  private heave = 0;
  private heaveRate = 0;
  private lastAxleS = 0;
  headlights: boolean | null = null;
  signal: -1 | 0 | 1 = 0;

  private updateSuspension(s: number, speed: number, wheelbase: number, dt: number): void {
    if (s < this.lastAxleS || s - this.lastAxleS > 4 || this.showroom) {
      this.heave = this.heaveRate = 0;
    } else if (s >= 560 && s < 765) {
      for (const axle of [0, wheelbase]) {
        const at = s - 560 - axle;
        if (at >= 0 && at < 201 && at % 25 < s - this.lastAxleS) {
          this.heaveRate += Math.min(.54, speed * .017);
        }
      }
    }
    this.lastAxleS = s;
    this.heaveRate -= (this.heave * 148 + this.heaveRate * 12) * dt;
    this.heave += this.heaveRate * dt;
  }

  setWeather(mode: Weather): void {
    this.preset = mode;
    this.weather.set(mode);
  }

  preview(enabled: boolean): void {
    this.showroom = enabled;
    this.camInitialized = false;
  }
  private cameraMode: 'chase' | 'hood' | 'cockpit' = 'chase';

  getCamera(): 'chase' | 'hood' | 'cockpit' {
    return this.cameraMode;
  }

  setCamera(mode: 'chase' | 'hood' | 'cockpit'): 'chase' | 'hood' | 'cockpit' {
    this.cameraMode = mode;
    this.camInitialized = false;
    return this.cameraMode;
  }

  private playerVisual: VehicleInstance | null = null;
  private playerRideLoaded: TDPlayerRideId | null = null;

  private readonly agentVisuals = new Map<number, AgentVisual>();
  private readonly peerVisuals = new Map<number, PeerVisual>();
  private readonly seenAgents = new Set<number>();
  private readonly seenPeers = new Set<number>();
  private readonly liveAgentIds = new Set<number>();
  /** Traffic models whose agent no longer exists (race restart), kept for reuse by kind. */
  private readonly agentPool = new Map<TDVehicleKind, VehicleInstance[]>();
  private spectateTarget: number | null = null;
  private lastFocusS = Number.NaN;

  // Scratch vectors & samples (zero per-frame allocations)
  private readonly sample = createRoadSample();
  private readonly camSample = createRoadSample();
  private readonly camPos = new THREE.Vector3();
  private readonly camTarget = new THREE.Vector3();
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly desiredCamTarget = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();
  private camInitialized = false;

  // Minimal 3D spark particles for scrapes & bumps
  private readonly maxSparks = 72;
  private readonly sparks: Spark3D[] = [];
  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkPositions: Float32Array;
  private readonly sparkPoints: THREE.Points;
  private lastSparkSeq = 0;
  private lastPropsVersion = -1;

  // Shared bus materials
  private readonly busGlassMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.14, metalness: 0.35 });
  private readonly busRoofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55, metalness: 0.1 });
  private readonly busTireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
  private readonly busHeadMat = new THREE.MeshBasicMaterial({ color: 0xfff7d6 });
  private readonly busTailMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0x660000, emissiveIntensity: 0.6 });

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.25, 620);

    this.world = new IndianHighwayWorld(this.scene, this.renderer);
    this.vehicles = new VehicleLibrary();
    this.weather = new WeatherRig(this.scene, this.world);

    // Minimal spark points cloud
    this.sparkPositions = new Float32Array(this.maxSparks * 3);
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkGeo.setDrawRange(0, 0);
    const sparkMat = new THREE.PointsMaterial({
      color: 0xffc857,
      size: 0.24,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    this.resize();
  }

  async init(onProgress?: (pct: number, label: string) => void): Promise<void> {
    onProgress?.(5, 'Loading highway & 3D vehicles...');
    await Promise.all([
      this.world.init(),
      this.vehicles.loadAll((pct, label) => {
        onProgress?.(Math.min(96, Math.round(10 + pct * 0.86)), label);
      }),
    ]);
    this.weather.set(this.preset);
    this.world.setPeople(this.vehicles.personModel);
    this.ready = true;
    onProgress?.(100, 'Ready to drive');
  }

  setSpectateTarget(peerNumber: number | null): void {
    if (this.spectateTarget !== peerNumber) this.camInitialized = false;
    this.spectateTarget = peerNumber;
  }

  private takeAgentVisual(agent: TDAgent): VehicleInstance {
    const pooled = this.agentPool.get(agent.kind)?.pop();
    if (pooled) {
      pooled.root.visible = true;
      return pooled;
    }
    const inst = this.createAgentVisual(agent);
    dressTraffic(inst,agent,this.vehicles.personModel);
    this.scene.add(inst.root);
    return inst;
  }

  private releaseAgentVisual(kind: TDVehicleKind, inst: VehicleInstance): void {
    inst.root.visible = false;
    inst.root.userData.placed = false;
    let list = this.agentPool.get(kind);
    if (!list) {
      list = [];
      this.agentPool.set(kind, list);
    }
    list.push(inst);
  }

  toggleCamera(): 'chase' | 'hood' | 'cockpit' {
    this.cameraMode = this.cameraMode === 'chase'
      ? (this.playerRideLoaded === 'pulsar' ? 'hood' : 'cockpit')
      : this.cameraMode === 'cockpit' ? 'hood' : 'chase';
    this.camInitialized = false;
    return this.cameraMode;
  }

  private reflections=new BodyReflections();
  private quality = qualityLevels.high;

  setQuality(level: GraphicsQuality): void {
    this.quality = qualityLevels[level];
    const { dpr, shadow } = this.quality;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dpr));
    this.renderer.shadowMap.enabled = shadow > 0;
    this.world.setShadowQuality(shadow || 1024, shadow > 0);
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private ensurePlayerVisual(rideId: TDPlayerRideId, paint: string): VehicleInstance {
    if (this.playerVisual && this.playerRideLoaded === rideId) {
      return this.playerVisual;
    }
    if (this.playerVisual) {
      this.scene.remove(this.playerVisual.root);
    }
    let inst: VehicleInstance;
    if (rideId === 'pulsar') {
      inst = this.vehicles.createTrafficVehicle('pulsar_bike', parseHexColor(paint));
      inst.setLod(true);
      inst.setCastShadow(true);
    } else {
      inst = this.vehicles.createPlayerCar(rideId);
    }
    this.scene.add(inst.root);
    this.reflections.bind(inst.root);
    this.playerVisual = inst;
    this.playerRideLoaded = rideId;
    return inst;
  }

  private createBusVehicle(kind: 'pmpml_bus' | 'shivneri_bus', colorHex: number): VehicleInstance {
    const isVolvo = kind === 'shivneri_bus';
    const len = isVolvo ? 11.4 : 10.2;
    const width = 2.52;
    const height = isVolvo ? 3.35 : 3.05;

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: isVolvo ? 0xf1f5f9 : colorHex,
      roughness: 0.42,
      metalness: 0.14,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, height - 0.55, len), bodyMat);
    body.position.y = 0.55 + (height - 0.55) * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    bodyGroup.add(body);

    // Roof cap & AC pod
    const roof = new THREE.Mesh(new THREE.BoxGeometry(width - 0.14, 0.16, len - 0.3), this.busRoofMat);
    roof.position.y = height + 0.04;
    bodyGroup.add(roof);
    if (isVolvo) {
      const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, 3.6), this.busRoofMat);
      acPod.position.set(0, height + 0.24, -0.3);
      bodyGroup.add(acPod);
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.35 });
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.34, len - 0.2), stripeMat);
      stripe.position.y = 1.45;
      bodyGroup.add(stripe);
    }

    // Window strip + windshield
    const windows = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, 0.92, len - 0.7), this.busGlassMat);
    windows.position.y = height - 0.85;
    bodyGroup.add(windows);

    // Headlights & taillights
    const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.06), this.busHeadMat);
    hlL.position.set(-width * 0.36, 0.95, -len * 0.5 - 0.02);
    const hlR = hlL.clone();
    hlR.position.x = width * 0.36;
    bodyGroup.add(hlL, hlR);

    const tlMat = this.busTailMat.clone();
    const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.06), tlMat);
    tlL.position.set(-width * 0.38, 1.05, len * 0.5 + 0.02);
    const tlR = tlL.clone();
    tlR.position.x = width * 0.38;
    bodyGroup.add(tlL, tlR);

    // Wheels
    const wheels: THREE.Object3D[] = [];
    const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.32, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelCoords: Array<[number, number]> = [
      [-width * 0.46, -len * 0.3],
      [width * 0.46, -len * 0.3],
      [-width * 0.46, len * 0.28],
      [width * 0.46, len * 0.28],
    ];
    for (const [wx, wz] of wheelCoords) {
      const w = new THREE.Mesh(wheelGeo, this.busTireMat);
      w.position.set(wx, 0.48, wz);
      w.userData.rollingRadius = 0.48;
      w.userData.axleOffset = wx;
      bodyGroup.add(w);
      wheels.push(w);
    }

    return {
      root,
      bodyGroup,
      farProxy: null,
      interiorMeshes: [],
      wheels,
      frontWheels: wheels.slice(0, 2),
      brakeLightMats: [tlMat],
      shadowCasters: [body],
      castShadowEnabled: true,
      isNearLod: true,
      setCastShadow: (enabled: boolean) => {
        body.castShadow = enabled;
      },
      setLod: () => {},
      setInteriorVisible: () => {},
      setLights(running, _high, braking) {
        tlMat.emissiveIntensity = braking ? 3 : running ? .55 : 0;
      },
      halfWidth: width * 0.5,
      halfLength: len * 0.5,
      kind: 'tata_signa',
    };
  }

  private createAgentVisual(agent: TDAgent): VehicleInstance {
    const hex = parseHexColor(agent.color);
    if (agent.kind === 'pmpml_bus' || agent.kind === 'shivneri_bus') {
      if (!this.vehicles.hasTemplate('city-bus')) return this.createBusVehicle(agent.kind, hex);
      // One 11.2 m bus model, scaled to each bus's real length so it matches its hitbox.
      const isVolvo = agent.kind === 'shivneri_bus';
      const inst = this.vehicles.createTrafficVehicle('city_bus', isVolvo ? 0xf1f5f9 : agent.id%3 ? 0x569541 : hex);
      inst.root.scale.setScalar(TD_VEHICLE_SPECS[agent.kind].length / 11.2);
      return inst;
    }
    return this.vehicles.createTrafficVehicle(mapTDKindTo3D(agent.kind), hex);
  }

  private disposeBadge(badge: THREE.Sprite): void {
    this.scene.remove(badge);
    badge.material.map?.dispose();
    badge.material.dispose();
  }

  private createNameBadge(name: string): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(12, 10, 232, 44, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 24px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 14), 128, 33);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.9, 0.72, 1);
    return sprite;
  }

  private placeOnRoad(
    inst: VehicleInstance,
    s: number,
    lateral: number,
    heading: number,
    direction: 1 | -1,
    roll = 0,
    pitch = 0,
    steer = 0,
    lean = 0
  ): void {
    // Measure travel in world space so bends, grades and lateral travel all count.
    const oldYaw = inst.root.rotation.y;
    this.tmpVec.copy(inst.root.position);
    this.world.road.sampleAtS(s, this.sample);
    inst.root.position.copy(this.sample.position).addScaledVector(this.sample.right, lateral);
    // In 3D road coords, forward is -Z; positive heading turns right (-Y yaw in Three.js)
    const dirYaw = direction === 1 ? 0 : Math.PI;
    inst.root.rotation.order = 'YXZ';
    inst.root.rotation.y = this.sample.yaw + dirYaw - heading;
    inst.root.rotation.x = direction === 1 ? this.sample.pitch : -this.sample.pitch;
    inst.root.rotation.z = 0;
    // Project displacement onto the vehicle heading. Lateral skids should
    // not add RPM and reversing must unwind the wheels.
    const delta = this.tmpVec.subVectors(inst.root.position, this.tmpVec);
    const yaw = inst.root.rotation.y;
    const pitchAngle = inst.root.rotation.x;
    const distance = delta.y * Math.sin(pitchAngle) - Math.cos(pitchAngle) *
      (delta.x * Math.sin(yaw) + delta.z * Math.cos(yaw));
    if (delta.lengthSq() < 64 && inst.root.userData.placed) {
      const turn = oldYaw - yaw;
      rollTyres(inst, distance, Math.atan2(Math.sin(turn), Math.cos(turn)));
    }
    inst.root.userData.placed = true;

    if (inst.setRiderPose) {
      inst.bodyGroup.rotation.z = -lean;
      inst.bodyGroup.rotation.x = pitch * 0.04;
    } else {
      inst.bodyGroup.rotation.z = roll * 0.045;
      inst.bodyGroup.rotation.x = pitch * 0.032;
    }

    for (const fw of inst.frontWheels) {
      fw.rotation.y = -steer;
    }
  }

  private spawnImpactSparks(s: number, lateral: number, side: number, count: number): void {
    this.world.road.sampleAtS(s, this.sample);
    const origin = this.tmpVec.copy(this.sample.position).addScaledVector(this.sample.right, lateral);
    origin.y += 0.55;
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= this.maxSparks) this.sparks.shift();
      const spreadX = (Math.random() - 0.5) * 3.5 + side * (1.2 + Math.random() * 2.2);
      const spreadY = 1.4 + Math.random() * 2.6;
      const spreadZ = 4.0 + Math.random() * 6.0;
      const vel = new THREE.Vector3()
        .addScaledVector(this.sample.right, spreadX)
        .addScaledVector(this.sample.tangent, -spreadZ);
      vel.y += spreadY;
      this.sparks.push({
        pos: origin.clone().addScaledVector(this.sample.right, (Math.random() - 0.5) * 0.25),
        vel,
        life: 0,
        maxLife: 0.24 + Math.random() * 0.22,
      });
    }
  }

  private updateSparks(sim: TopDownSim, dt: number): void {
    // Consume any new spark bursts from sim
    if (sim.sparkEventSeq !== this.lastSparkSeq && sim.lastSparkEvent) {
      this.lastSparkSeq = sim.sparkEventSeq;
      const ev = sim.lastSparkEvent;
      this.spawnImpactSparks(ev.s, ev.lateral, ev.side, Math.min(14, ev.count));
    }

    let writeIdx = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vel.y -= 14 * dt;
      sp.pos.addScaledVector(sp.vel, dt);
      if (sp.pos.y < 0.08) {
        sp.pos.y = 0.08;
        sp.vel.y *= -0.35;
      }
      this.sparkPositions[writeIdx * 3] = sp.pos.x;
      this.sparkPositions[writeIdx * 3 + 1] = sp.pos.y;
      this.sparkPositions[writeIdx * 3 + 2] = sp.pos.z;
      writeIdx++;
    }
    this.sparkGeo.setDrawRange(0, writeIdx);
    this.sparkGeo.attributes.position.needsUpdate = true;
  }

  render(sim: TopDownSim, dt: number, nowMs: number, peers: readonly Racer[] = []): void {
    if (!this.ready) return;

    const p = sim.player;
    const playerInst = this.ensurePlayerVisual(p.rideId, p.paint);
    const isBike = p.kind === 'pulsar';

    this.updateSuspension(p.s, p.speed, TD_VEHICLE_SPECS[p.kind].wheelbase, dt);
    if (!isBike) playerInst.bodyGroup.position.y = this.heave;
    // 1. Update player 3D vehicle
    this.placeOnRoad(
      playerInst,
      p.s,
      p.lateral,
      p.heading,
      1,
      p.bodyRoll,
      p.bodyPitch,
      p.steeringAngle,
      p.lean
    );
    const running = this.preset !== 'day';
    const lights = this.headlights ?? running;
    playerInst.setLights(lights, p.dipperOn, p.braking, p.reverse, this.signal);
    if (playerInst.setRiderPose) {
      playerInst.setRiderPose(p.lean, p.headYaw, Math.min(1, p.speed / 38));
    }
    playerInst.setInteriorVisible(this.showroom || (this.quality.detail >= 120 && this.cameraMode === 'chase'));

    // Camera focus: the local player, or the LAN racer being spectated.
    const watched =
      this.spectateTarget !== null ? peers.find((r) => r.number === this.spectateTarget && r.pose) : undefined;
    const focus = watched?.pose
      ? {
          s: watched.pose.s,
          lateral: watched.pose.lateral,
          heading: watched.pose.heading,
          speed: watched.pose.speed,
          rideId: watched.ride,
          shake: 0,
        }
      : { s: p.s, lateral: p.lateral, heading: p.heading, speed: p.speed, rideId: p.rideId, shake: p.cameraShake };
    const cockpit = !this.showroom && this.cameraMode === 'cockpit' && !watched && !isBike;
    playerInst.root.visible = !cockpit;
    const focusIsBike = focus.rideId === 'pulsar';
    // Restart, respawn or switching who we watch: snap the camera instead of sweeping across the map.
    if (!(Math.abs(focus.s - this.lastFocusS) < 60)) this.camInitialized = false;
    this.lastFocusS = focus.s;

    // Keep sun shadow frustum & vegetation chunks centered on the focus
    this.world.road.sampleAtS(focus.s, this.camSample);
    this.tmpVec.copy(this.camSample.position).addScaledVector(this.camSample.right, focus.lateral);
    this.world.updateSunTarget(watched ? this.tmpVec : playerInst.root.position);
    const quality = this.quality;
    this.world.updateVisibility(focus.s, quality.trees, quality.grass, quality === qualityLevels.ultra, nowMs);
    this.world.updateMetro(dt);

    // 2. Sync traffic agents
    this.seenAgents.clear();
    this.liveAgentIds.clear();
    for (let i = 0; i < sim.agents.length; i++) {
      const a = sim.agents[i];
      this.liveAgentIds.add(a.id);
      const relS = a.s - focus.s;
      if (relS < -55 || relS > 275) continue;

      this.seenAgents.add(a.id);
      let vis = this.agentVisuals.get(a.id);
      if (!vis || vis.kind !== a.kind) {
        if (vis) this.releaseAgentVisual(vis.kind, vis.inst);
        const inst = this.takeAgentVisual(a);
        vis = { inst, kind: a.kind };
        this.agentVisuals.set(a.id, vis);
      }

      vis.inst.root.visible = true;
      const absDist = Math.abs(relS);
      // Trim distant geometry, shadows and interiors independently.
      vis.inst.setLod(absDist < quality.detail);
      vis.inst.setCastShadow(absDist < quality.cast);
      vis.inst.setInteriorVisible(absDist < 40);

      this.placeOnRoad(vis.inst, a.s, a.lateral, a.heading, a.direction, 0, 0, a.steeringAngle, a.lean);
      if (a.wreck) {
        // Roll about the long axis, lifted so the lowest edge rests on the road.
        const spec = TD_VEHICLE_SPECS[a.kind];
        const roll = a.wreck.roll;
        vis.inst.root.rotation.z = -roll * a.direction;
        vis.inst.root.position.y += a.wreck.y + spec.width / 2 * Math.abs(Math.sin(roll)) -
          Math.min(0, spec.height * Math.cos(roll));
      }
      // Independent flash timing, starting on the first frame of a lane-change signal.
      const state = vis.inst.root.userData;
      if(state.passenger && absDist<65){
        state.passenger.rotation.z = .036*Math.sin(nowMs*.003+a.id) - .3*a.steeringAngle;
        state.passenger.rotation.x = a.braking ? -.115 : .025*Math.sin(nowMs*.007);
      }
      if (state.signal !== a.blinker || state.driver !== a.id) {
        state.driver = a.id;
        state.signal = a.blinker;
        state.signalStart = nowMs;
      }
      const blink = (nowMs - state.signalStart) % (640 + (a.id % 7) * 23) < 340;
      vis.inst.setLights(running, false, a.braking, false, blink ? a.blinker : 0);
      if (vis.inst.setRiderPose) {
        vis.inst.setRiderPose(a.lean, a.headYaw, Math.min(1, a.speed / 30));
      }
    }

    const drive = sim as Partial<Pick<Drive3DSim, 'props' | 'propsVersion'>>;
    if (drive.props && drive.propsVersion !== this.lastPropsVersion) {
      this.lastPropsVersion = drive.propsVersion!;
      this.world.syncRoadworkProps(drive.props);
    }

    // Hide out-of-range agent meshes; recycle meshes of agents that no longer exist
    // (race restart / new LAN round) so the scene doesn't grow every run.
    for (const [id, vis] of this.agentVisuals) {
      if (!this.liveAgentIds.has(id)) {
        this.releaseAgentVisual(vis.kind, vis.inst);
        this.agentVisuals.delete(id);
      } else if (!this.seenAgents.has(id)) {
        vis.inst.root.visible = false;
      }
    }

    // 3. Sync LAN peers with floating nameplates
    this.seenPeers.clear();
    for (const peer of peers) {
      if (!peer.pose) continue;
      this.seenPeers.add(peer.number);
      let pv = this.peerVisuals.get(peer.number);
      if (pv && pv.name !== peer.name) {
        this.disposeBadge(pv.badge);
        pv.badge = this.createNameBadge(peer.name);
        pv.name = peer.name;
        this.scene.add(pv.badge);
      }
      if (!pv || pv.ride !== peer.ride) {
        if (pv) {
          this.scene.remove(pv.inst.root);
          this.disposeBadge(pv.badge);
        }
        const inst =
          peer.ride === 'pulsar'
            ? this.vehicles.createTrafficVehicle('pulsar_bike', 0xdc2626)
            : this.vehicles.createPlayerCar(peer.ride);
        inst.setLod(true);
        inst.setCastShadow(true);
        this.scene.add(inst.root);
        const badge = this.createNameBadge(peer.name);
        this.scene.add(badge);
        pv = { inst, ride: peer.ride, badge, name: peer.name };
        this.peerVisuals.set(peer.number, pv);
      }
      const pp = peer.pose;
      pv.inst.root.visible = true;
      pv.badge.visible = true;
      this.placeOnRoad(pv.inst, pp.s, pp.lateral, pp.heading, 1, 0, 0, pp.steeringAngle, pp.lean);
      pv.inst.setLights(running, false, pp.braking, false, 0);
      pv.badge.position.copy(pv.inst.root.position);
      pv.badge.position.y += 2.35;
    }
    for (const [num, pv] of this.peerVisuals) {
      // Peers between rounds have no pose: hide, keep for the next round.
      if (!this.seenPeers.has(num)) {
        pv.inst.root.visible = false;
        pv.badge.visible = false;
      }
    }

    // 4. Update minimal impact sparks
    this.updateSparks(sim, dt);

    // 5. Smooth 3D Chase / Hood Camera
    const speedNorm = Math.min(1, (focus.speed * 3.6) / 180);
    const portrait = Math.max(0, 1 - this.camera.aspect);
    const boost = !watched && p.boostTimer > 0 ? 6 : 0;
    const targetFov = this.showroom ? 39 + portrait * 21 : cockpit ? 72 + portrait*17 : (this.cameraMode === 'hood' ? 66 : 54) + speedNorm * 8 + portrait * 18 + boost;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (this.camInitialized ? 1 - Math.exp(-6 * dt) : 1);
      this.camera.updateProjectionMatrix();
    }

    this.world.road.sampleAtS(focus.s, this.camSample);
    if (this.showroom) {
      const narrow = this.camera.aspect < 1.06;
      const angle = .78 + .14 * Math.sin(nowMs * .00024);
      const radius = (focusIsBike ? 5.1 : focus.rideId === 'fortuner' ? 9.2 : 8.1) * (narrow ? .66 / this.camera.aspect + .27 : 1);
      const origin = playerInst.root.position;
      this.desiredCamPos.copy(origin);
      this.desiredCamPos.x += Math.sin(angle) * radius;
      this.desiredCamPos.z -= Math.cos(angle) * radius;
      this.desiredCamPos.y += (narrow ? 2.25 : 1.3) + .22 * Math.cos(nowMs * .00031);
      this.desiredCamTarget.copy(origin);
      const pan = narrow ? 0 : Math.min(window.innerHeight <= 500 ? 2.14 : 1.64, radius * .27);
      this.desiredCamTarget.x += Math.cos(angle) * pan;
      this.desiredCamTarget.z += Math.sin(angle) * pan;
      this.desiredCamTarget.y += narrow ? .7 - radius * (window.innerHeight > 700 ? .19 : .235) : .75;
    } else if (cockpit) {
      const height = p.rideId === 'fortuner' ? 1.62 : p.rideId === 'creta' ? 1.47 : 1.24;
      this.desiredCamPos.copy(this.camSample.position).addScaledVector(this.camSample.right, p.lateral + .34);
      this.desiredCamPos.y += height;
      this.world.road.getWorldPosition(p.s + 28, p.lateral + .34 + Math.sin(p.heading)*24,
        height - 1.25 - p.bodyPitch*.45, this.desiredCamTarget);
    } else if (!this.showroom && (this.cameraMode === 'hood' || (this.cameraMode === 'cockpit' && isBike)) && !watched) {
      const hoodH = isBike ? 1.28 : p.rideId === 'fortuner' ? 1.56 : p.rideId === 'creta' ? 1.38 : 1.22;
      this.desiredCamPos
        .copy(this.camSample.position)
        .addScaledVector(this.camSample.right, p.lateral)
        .addScaledVector(this.camSample.tangent, 0.55);
      this.desiredCamPos.y += hoodH;

      this.desiredCamTarget
        .copy(this.camSample.position)
        .addScaledVector(this.camSample.right, p.lateral + Math.sin(p.heading) * 14)
        .addScaledVector(this.camSample.tangent, 28);
      this.desiredCamTarget.y += hoodH - 0.15;
    } else {
      const chaseBack = (focusIsBike ? 5.6 : focus.rideId === 'fortuner' ? 7.6 : 6.9) + portrait * 4;
      const chaseHeight = (focusIsBike ? 2.85 : focus.rideId === 'fortuner' ? 3.7 : 3.35) + portrait * 1.3;
      const camS = Math.max(0, focus.s - chaseBack);
      this.world.road.sampleAtS(camS, this.sample);
      this.desiredCamPos
        .copy(this.sample.position)
        .addScaledVector(this.sample.right, focus.lateral);
      this.desiredCamPos.y += chaseHeight;

      const lookS = focus.s + 16;
      this.world.road.sampleAtS(lookS, this.sample);
      this.desiredCamTarget
        .copy(this.sample.position)
        .addScaledVector(this.sample.right, focus.lateral + Math.sin(focus.heading) * 5.5);
      this.desiredCamTarget.y += 0.5;
    }

    // Subtle camera shake on impact
    if (focus.shake > 0.01) {
      const amp = focus.shake * 0.22;
      this.desiredCamPos.x += (Math.random() - 0.5) * amp;
      this.desiredCamPos.y += (Math.random() - 0.5) * amp * 0.7;
    }

    if (!this.camInitialized || cockpit) {
      this.camPos.copy(this.desiredCamPos);
      this.camTarget.copy(this.desiredCamTarget);
      this.camInitialized = true;
    } else {
      const posLambda = this.cameraMode === 'hood' ? 40 : 17;
      const tgtLambda = this.cameraMode === 'hood' ? 40 : 17;
      this.camPos.lerp(this.desiredCamPos, 1 - Math.exp(-posLambda * dt));
      this.camTarget.lerp(this.desiredCamTarget, 1 - Math.exp(-tgtLambda * dt));
    }

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);

    if (!this.showroom && !watched) {
      this.camera.rotateZ(p.bodyRoll * (cockpit ? .027 : .014));
      this.camera.position.y += p.bodyPitch * .045 + this.heave * (cockpit ? 1 : .45);
    }
    this.weather.update(this.camera, focus.s, focus.lateral, focus.heading, focus.speed, !watched && p.dipperOn, dt, watched ? running : lights);
    if(!cockpit && !watched) this.reflections.update(this.renderer,this.scene,playerInst.root.position,this.preset,quality.detail);
    this.renderer.render(this.scene, this.camera);
    if (cockpit) {
      this.cabin ??= new Cockpit();
      this.cabin.render(this.renderer, this.scene, this.camera, p, nowMs, dt, this.preset === 'rain', this.signal, lights, quality.detail);
    }
  }
}

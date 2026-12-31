import * as THREE from 'three/webgpu';
import { context, float, mix, renderOutput, screenUV, texture, uniform, vec4 } from 'three/tsl';
import type { PhotoFinish } from '../Highlights';
import type { Pose, Racer } from '../LanProtocol';
import { DRIVER_COLORS } from '../RaceGrid';
import { lapGap } from '../Circuit';
import { courses, type Course } from '../Courses';
import { hairpinCurvature, sections } from '../RoadSections';
import { drawBikeCockpit, drawCarCockpit, drawMirror, type CockpitState, type MirrorItem } from '../FirstPersonArt';
import type { TDAgent, TopDownSim } from '../TopDownSim';
import { TopDownRenderer } from '../TopDownRenderer';
import {
  TD_DIVIDER_X, TD_FORWARD_LANES, TD_MEDIAN_HALF, TD_PLAYER_SPECS, TD_VEHICLE_SPECS, type TDVehicleKind,
} from '../TopDownTypes';
import { CircuitWorld } from './CircuitWorld';
import { displayColor, Environment, sprites } from './Environment';
import type { PropAsset, PropName } from './PropAssets';
import { RacingLine } from './RacingLine';
import { ResolutionGovernor } from './ResolutionGovernor';
import { Surfaces } from './Surfaces';
import * as Tex from './Textures';
import { VehicleLayer, type VehicleDraw } from './Vehicles';
import { createWorldMaterials, World, type WorldMaterials } from './World';

const FP_EYE: Partial<Record<TDVehicleKind, number>> = { swift: 1.14, i20: 1.08, creta: 1.3, fortuner: 1.48,
  m5: 1.16, porsche: 1.02, gtr: 1.1, ferrari: .96, lambo: .92, f1: .82 };
/** Never in traffic, so their models are only fetched when somebody drives one. */
const SPORTS_CARS: readonly TDVehicleKind[] = ['m5', 'porsche', 'gtr', 'ferrari', 'lambo', 'f1'];
const TRAFFIC_KINDS = (Object.keys(TD_VEHICLE_SPECS) as TDVehicleKind[]).filter(k => !SPORTS_CARS.includes(k));
const VIEW_AHEAD = 650;
const VIEW_BEHIND = 140;

export type GpuBackend = 'webgpu' | 'webgl2';

/** `?gpu=webgpu|webgl2` forces a backend, for testing. */
function forcedBackend(): GpuBackend | null {
  try {
    const v = new URLSearchParams(location.search).get('gpu');
    return v === 'webgpu' || v === 'webgl2' ? v : null;
  } catch { return null; }
}

/**
 * 3D race renderer on three's WebGPURenderer: WebGPU where the browser offers an
 * adapter, its WebGL 2 backend otherwise. Same public surface as the Canvas
 * TopDownRenderer, so main2d.ts can use either. The GPU depth buffer resolves
 * every overlap per pixel, which removes the painter's-algorithm sorting and the
 * per-feature clipping workarounds the Canvas renderer needed.
 *
 * The renderer starts asynchronously. Until it is ready, render() still moves
 * the camera and draws the HUD canvas but submits nothing; if it cannot start
 * at all, this object hands every call to a Canvas TopDownRenderer.
 */
export class GLRaceRenderer {
  readonly kind = 'webgl' as const;
  opening = 0;
  finishAt = -Infinity;
  replaying = false;
  showNames = true;
  showMirror = false;
  /** Draw the best line round the circuit, coloured by how fast the car arrives. */
  racingLine = true;
  /** Lit lamps on the circuit's start gantry, 0 to 5. */
  startLights = 0;
  compactHud = false;
  steadyCamera = false;
  skipAdapt = false;
  cameraMode: 'chase' | 'fpv' = 'chase';

  private gl: THREE.WebGPURenderer;
  /** The 3D frame in display (sRGB) values, multisampled; see the constructor. */
  private target: THREE.RenderTarget;
  private sceneContext?: ReturnType<typeof context>;
  private output: THREE.QuadMesh;
  private blank = new THREE.Scene();
  private hudOn = uniform(0);
  private ready = false;
  private backend: GpuBackend | 'starting' | 'failed' = 'starting';
  /** Set when neither GPU backend starts: the Canvas renderer draws instead. */
  private fallback?: TopDownRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 16 / 9, .3, 4000);
  private env: Environment;
  private mats: WorldMaterials;
  private worlds = new Map<Course, World>();
  private world?: World;
  private line?: RacingLine;
  private vehicles = new VehicleLayer();
  private sparks: THREE.Sprite;
  private sparkPos: THREE.InstancedBufferAttribute;
  private skids: THREE.InstancedMesh;
  private hud: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;
  private hudTex: THREE.CanvasTexture;
  private photo?: TopDownRenderer;
  private photoCanvas?: HTMLCanvasElement;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private maxDpr = Math.min(window.devicePixelRatio || 1, 2);
  private governor: ResolutionGovernor;
  private spectateTarget: number | null = null;
  private resized = true;
  /** Fixed: the GPU's limit is only known after the async start. Both backends clamp it. */
  private aniso = 8;
  // Camera state, smoothed between frames.
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private fpYaw = 0;
  private focal = 800;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private p = [0, 0, 0];
  private lastFocusS = 0;
  private lastStats = { calls: 0, triangles: 0, geometries: 0, textures: 0 };
  private shadowsOn = true;
  /** Loaded vehicle models: started after the first frame, see loadModels(). */
  private sportsWanted: TDVehicleKind[] = [];
  private models = { state: 'idle' as 'idle' | 'loading' | 'done', loaded: [] as TDVehicleKind[], failed: [] as TDVehicleKind[], pending: 0 };
  /** Environment art (PBR textures, HDRI skies, roadside props), loaded after the first frame like the vehicles. */
  private art = {
    state: 'idle' as 'idle' | 'loading' | 'done', sky: 'idle' as 'idle' | 'done' | 'failed',
    props: new Map<PropName, PropAsset>(), failed: [] as PropName[],
  };
  private surfaces: Surfaces;
  private billboard?: THREE.Texture;
  private skidM = new THREE.Matrix4();
  private skidQ = new THREE.Quaternion();
  private skidE = new THREE.Euler(0, 0, 0, 'YXZ');
  private skidA = [0, 0, 0];
  private skidB = [0, 0, 0];
  private frustum = new THREE.Frustum();
  private projScreen = new THREE.Matrix4();
  private draw: VehicleDraw = {
    kind: 'swift', color: '#fff', s: 0, lateral: 0, heading: 0, direction: 1, braking: false, blinker: 0, lean: 0,
    wheelPhase: 0, steer: 0, helmet: '#fff', jacket: '#fff', alpha: 1, shade: 1,
  };
  /** Exposed for tests and the online camera check. */
  camS = 0;
  zoom = 20;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const forced = forcedBackend();
    this.gl = new THREE.WebGPURenderer({
      // Antialiasing happens in the scene target; the canvas only receives a full-screen quad.
      canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false, forceWebGL: forced === 'webgl2',
    });
    // Tone mapping and sRGB encoding are applied per material (see sceneOutput),
    // so the renderer itself passes colours through untouched.
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.toneMappingExposure = 1.05;
    this.gl.shadowMap.enabled = true;
    // PCF is the soft filter in r186+ (PCFSoftShadowMap was folded into it).
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    // Counted per frame by present(), which submits more than one pass.
    this.gl.info.autoReset = false;
    // Phones get a lower starting resolution; the frame-time governor adjusts from there.
    const phone = window.matchMedia('(pointer: coarse)').matches;
    this.governor = new ResolutionGovernor(phone ? Math.min(this.maxDpr, 1.5) : this.maxDpr, this.maxDpr);
    this.surfaces = new Surfaces(this.aniso);
    this.mats = createWorldMaterials(this.aniso, this.surfaces);
    this.env = new Environment(this.scene, this.aniso);
    this.scene.environment = skyReflection();
    this.scene.add(this.vehicles.group);
    // The scene never moves; left on, this re-derives every world matrix below it each frame.
    this.scene.matrixAutoUpdate = false;
    this.vehicles.warm(TRAFFIC_KINDS);
    this.vehicles.onFirstUse = kind => {
      if (this.models.state === 'idle') this.sportsWanted.push(kind); else this.loadModels([kind]);
    };

    const sparks = sprites(new Float32Array(3 * 256), {
      color: '#ffb347', size: .22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.sparks = sparks.sprite;
    this.sparkPos = sparks.attr.setUsage(THREE.DynamicDrawUsage);
    this.sparks.count = 0;
    this.skids = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: '#0b0c0e', transparent: true, opacity: .42, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3,
    }), 512);
    this.skids.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.skids.frustumCulled = false;
    this.skids.visible = false;
    this.skids.renderOrder = 1;
    this.scene.add(this.sparks, this.skids);

    this.hud = document.createElement('canvas');
    this.hudCtx = this.hud.getContext('2d')!;
    this.hudTex = new THREE.CanvasTexture(this.hud);
    // Composited after tone mapping and sRGB encoding, so the 2D canvas pixels are used as they are.
    this.hudTex.colorSpace = THREE.NoColorSpace;
    this.hudTex.flipY = false;
    this.hudTex.minFilter = this.hudTex.magFilter = THREE.LinearFilter;
    this.hudTex.generateMipmaps = false;
    this.blank.background = displayColor('#10171a');

    // Two passes. The scene goes to an 8-bit multisampled target, like a canvas,
    // with tone mapping and sRGB encoding done inside every material as
    // WebGLRenderer did, so transparent surfaces blend in display space and the
    // effects tuned for that (beams, glows, rain, ghosts) keep their strength.
    // WebGPURenderer's default would blend in linear light and tone-map once at
    // the end, which roughly doubles every additive effect. The output pass then
    // lays the HUD canvas on top with straight alpha, as a 2D canvas would.
    this.target = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, samples: 4, depthBuffer: true });
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.NearestFilter;
    this.target.texture.generateMipmaps = false;
    const hud = texture(this.hudTex, screenUV);
    const frame = texture(this.target.texture, screenUV);
    const out = new THREE.NodeMaterial();
    out.fragmentNode = vec4(mix(frame.rgb, hud.rgb, hud.a.mul(this.hudOn)), float(1));
    this.output = new THREE.QuadMesh(out);

    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.resized = true; });
    this.resize();
    this.gl.init().then(() => {
      this.sceneContext = context(this.gl.contextNode, { getOutput: this.sceneOutput });
      this.backend = (this.gl.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2';
      if (forced && forced !== this.backend) console.warn(`?gpu=${forced} requested, running on ${this.backend}.`);
      this.ready = true;
      this.resize();
    }, error => {
      console.warn('GPU renderer unavailable, using Canvas 2D.', error);
      this.backend = 'failed';
      try { this.fallback = new TopDownRenderer(canvas); } catch (e) { console.warn('Canvas 2D unavailable too.', e); }
    });
  }

  static supported(): boolean {
    try {
      if (typeof navigator !== 'undefined' && 'gpu' in navigator) return true;
      return !!document.createElement('canvas').getContext('webgl2');
    } catch { return false; }
  }

  /**
   * Final colour of every material drawn into the scene target: Neutral tone
   * mapping (exposure 1.05) and sRGB, or sRGB only for `toneMapped: false`, or
   * nothing for materials flagged `userData.rawOutput`. Shadow maps and the
   * reflection prefilter also render while this context is set; they stay linear.
   */
  private sceneOutput = (out: THREE.Node<'vec4'>, builder: { material: THREE.Material; renderer: THREE.Renderer }) => {
    if (builder.renderer.getRenderTarget() !== this.target) return out;
    const m = builder.material;
    if (m.userData.rawOutput) return out;
    const node = renderOutput(out, m.toneMapped ? THREE.NeutralToneMapping : THREE.NoToneMapping, THREE.SRGBColorSpace);
    node.premultipliedAlpha = m.premultipliedAlpha;
    return node;
  };

  /** False once the GPU renderer failed to start and the Canvas one took over. */
  get gpuActive() { return this.backend !== 'failed'; }

  /** Copy the game loop's settings to the Canvas fallback before each call. */
  private sync(f: TopDownRenderer) {
    f.opening = this.opening; f.finishAt = this.finishAt; f.replaying = this.replaying; f.showNames = this.showNames;
    f.showMirror = this.showMirror; f.compactHud = this.compactHud; f.steadyCamera = this.steadyCamera;
    if (f.cameraMode !== this.cameraMode) f.setCamera(this.cameraMode);
    return f;
  }

  private get calm() { return this.steadyCamera || this.reducedMotion.matches; }

  toggleCamera(): 'chase' | 'fpv' { return this.setCamera(this.cameraMode === 'chase' ? 'fpv' : 'chase'); }
  setCamera(mode: 'chase' | 'fpv'): 'chase' | 'fpv' {
    if (this.cameraMode !== mode) { this.cameraMode = mode; this.resized = true; }
    return this.cameraMode;
  }
  setSpectateTarget(number: number | null): void {
    this.spectateTarget = number; this.resized = true;
    this.fallback?.setSpectateTarget(number);
  }

  resize(): void {
    if (this.fallback) { this.sync(this.fallback).resize(); return; }
    if (!this.canvas.clientWidth || !this.canvas.clientHeight) return;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.dpr = Math.min(this.maxDpr, this.governor.scale);
    this.gl.setPixelRatio(this.dpr);
    this.gl.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    const w = Math.round(this.width * this.dpr), h = Math.round(this.height * this.dpr);
    const buffer = this.gl.getDrawingBufferSize(new THREE.Vector2());
    this.target.setSize(buffer.x, buffer.y);
    if (this.hud.width !== w || this.hud.height !== h) {
      this.hud.width = w; this.hud.height = h;
      this.hudTex.dispose();
      this.hudTex.needsUpdate = true;
    }
    this.resized = true;
  }

  private adapt(dt: number) {
    if (this.governor.push(dt)) this.resize();
    // Not switched back on, because each switch recompiles every shader.
    if (this.governor.exhausted && this.shadowsOn) {
      this.shadowsOn = this.env.shadows = false;
      this.gl.shadowMap.enabled = false;
    }
  }

  private worldFor(course: Course): World {
    let w = this.worlds.get(course);
    if (!w) {
      w = course === 'circuit' ? new CircuitWorld(course, this.mats, this.aniso) : new World(course, this.mats, this.aniso);
      if (this.art.state === 'done') w.useProps(this.art.props, this.billboardTexture());
      this.worlds.set(course, w);
      // Keep two courses at most: the menu race and the one being driven.
      if (this.worlds.size > 2) {
        for (const [c, old] of this.worlds) {
          if (c !== course && old !== this.world) { old.dispose(); this.worlds.delete(c); break; }
        }
      }
    }
    return w;
  }

  render(sim: TopDownSim, dt: number, nowMs: number, peers: Racer[] = [], touchRace = false): void {
    if (this.fallback) { this.sync(this.fallback).render(sim, dt, nowMs, peers, touchRace); return; }
    // Frame times before the GPU is up say nothing about its speed.
    if (this.ready && !this.skipAdapt) this.adapt(dt);
    const world = this.worldFor(sim.course);
    if (world !== this.world) {
      if (this.world) this.scene.remove(this.world.group);
      this.world = world;
      this.scene.add(world.group);
      this.env.attach(world);
      this.resized = true;
    }
    const frame = world.frame;
    world.setServiceClosed(sim.serviceRoadClosed);
    world.setFinish(sim.roadLength);
    this.env.set(sim.course, sim.sky);
    this.scene.environmentIntensity = this.env.envIntensity;
    this.surfaces.wet.value = this.env.rainy ? 1 : 0;
    world.update(nowMs, this.env.night);

    const p = sim.player;
    const watched = this.replaying ? undefined : peers.find(peer => peer.number === this.spectateTarget);
    const focus: Pose = watched?.pose ?? p;
    const own = focus === p;
    const focusKind = own ? p.kind : (watched?.kind ?? TD_PLAYER_SPECS[watched?.ride ?? 'swift'].kind);
    const bike = TD_VEHICLE_SPECS[focusKind].isTwoWheeler;
    const fpv = this.cameraMode === 'fpv' && !this.replaying;
    const motion = !this.calm;
    const snap = this.resized || Math.abs(focus.s - this.lastFocusS) > 30;
    this.lastFocusS = focus.s;
    this.resized = false;
    const inside = !!frame.tunnelAt(focus.s) && focus.lateral > TD_DIVIDER_X && focus.lateral < -TD_DIVIDER_X;

    if (fpv) this.fpvCamera(frame, focus, own ? p : undefined, focusKind, bike, dt, snap, motion, touchRace);
    else this.chaseCamera(frame, focus, own ? p : undefined, dt, snap, motion, touchRace, nowMs);
    this.camS = focus.s;
    this.camera.updateMatrixWorld();
    this.projScreen.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);
    this.env.update(this.camera, dt, inside, focus.speed);

    // Vehicles.
    const night = this.env.night;
    this.vehicles.night = night;
    this.vehicles.begin(nowMs);
    this.vehicles.eye.copy(this.camera.position);
    this.vehicles.shadowCenter.copy(this.env.shadowCenter);
    this.vehicles.shadowReach = this.env.shadowReach;
    this.vehicles.frustum = this.frustum;
    // Far models once a metre covers fewer than lodPixels pixels of the drawing buffer.
    // Cap effective DPR at 1.5 for LOD distance so Retina keeps crisp near models without
    // pushing high-poly LOD0 out twice as far as needed (sub-pixel at 40 m).
    const focalPx = this.height * Math.min(this.dpr, 1.5) / (2 * Math.tan(this.camera.fov * Math.PI / 360));
    this.vehicles.lodDistance = focalPx / this.vehicles.lodPixels;
    world.cull(this.camera.position, this.vehicles.lodDistance, this.frustum, this.env.shadowCenter, this.env.shadowReach);
    // Cars a lap apart can be side by side.
    const gap = (s: number) => sim.circuit ? lapGap(s, focus.s) : s - focus.s;
    const near = (s: number) => { const d = gap(s); return d > -VIEW_BEHIND && d < VIEW_AHEAD; };
    const blinkLit = true;
    for (const a of sim.agents) {
      if (!near(a.s) || (frame.onPass(a.s) && a.lateral > 0)) continue;
      this.agentDraw(frame, a, blinkLit, nowMs);
    }
    for (const r of peers) {
      const pose = r.pose;
      if (!pose || !near(pose.s)) continue;
      if (fpv && pose === focus && focusKind !== 'f1') continue;
      const tint = r.number === 0 ? '#82eefe' : DRIVER_COLORS[(r.number - 1) % DRIVER_COLORS.length];
      const kind = r.kind ?? TD_PLAYER_SPECS[r.ride].kind;
      const d = this.reset(kind, tint, pose.s, pose.lateral);
      d.heading = pose.heading; d.steer = pose.steeringAngle; d.braking = pose.braking; d.wheelPhase = pose.wheelPhase;
      d.blinker = Math.abs(pose.heading) > .065 ? (pose.heading > 0 ? 1 : -1) : 0;
      d.helmet = tint; d.jacket = '#1e293b'; d.lean = pose.lean ?? 0;
      d.alpha = r.number === 0 ? .33 : pose === focus || (sim.solidRivals && r.status === 'racing') ? 1 : .64;
      d.shade = this.shadeAt(frame, pose.s, pose.lateral);
      d.beamRange = 12; d.hero = pose === focus;
      this.vehicles.add(frame, d, nowMs);
      if (this.showNames && pose !== focus && gap(pose.s) < (fpv ? 70 : 50) && gap(pose.s) > -20) {
        const top = frame.point(pose.s, pose.lateral, this.vehicles.height(kind) + .5, this.p);
        this.vehicles.anchors.push({ x: top[0], y: top[1], z: top[2], tag: r.number === 0 ? 'PB' : r.name || 'P' + r.number, color: tint });
      }
    }
    if (!(fpv && own) || focusKind === 'f1') {
      const d = this.reset(p.kind, p.paint, p.s, p.lateral);
      d.heading = p.heading + p.spin; d.steer = p.steeringAngle; d.braking = p.braking; d.wheelPhase = p.wheelPhase;
      d.helmet = '#facc15'; d.jacket = '#1e293b'; d.lean = p.lean; d.highBeam = p.dipperOn;
      d.pitch = motion ? -p.bodyPitch * .025 : 0; d.roll = motion ? -p.bodyRoll * .03 : 0;
      d.shade = this.shadeAt(frame, p.s, p.lateral); d.beamRange = 18; d.hero = own;
      this.vehicles.add(frame, d, nowMs);
    }
    this.vehicles.end();
    this.updateEffects(frame, sim);
    this.updateLine(world, sim, focus);

    const hud = this.drawHud(sim, peers, focus, own, focusKind, bike, fpv, touchRace, nowMs, inside, watched);
    this.present(hud);
    if (this.ready && this.models.state === 'idle') this.loadModels([...TRAFFIC_KINDS, ...this.sportsWanted]);
    if (this.ready && this.art.state === 'idle') this.loadArt();
  }

  private billboardTexture() {
    return this.billboard ??= Tex.billboardTexture(this.aniso);
  }

  /**
   * Loads the PBR ground textures, the HDRI skies and the roadside props. Each
   * part falls back on its own: flat colours, the old sky light, or the
   * procedural props. Prop pipelines compile before the props replace their stand-ins.
   */
  private loadArt() {
    this.art.state = 'loading';
    const textures = this.surfaces.load();
    const skies = import('./Sky').then(({ loadSkies }) => loadSkies()).then(maps => {
      this.env.useSkies(maps);
      this.art.sky = 'done';
    }, e => { console.warn('HDRI skies not loaded, keeping the painted sky.', e); this.art.sky = 'failed'; });
    const props = import('./PropAssets').then(async ({ propModelUrls, loadPropAsset, propPreview }) => {
      const urls = Object.entries(propModelUrls()) as [PropName, string][];
      await Promise.all(urls.map(async ([name, url]) => {
        try {
          this.art.props.set(name, await loadPropAsset(name, url, this.surfaces, this.aniso));
        } catch (e) {
          console.warn(`Prop model ${name} not loaded, keeping the built-in one.`, e);
          this.art.failed.push(name);
        }
      }));
      if (this.art.props.size) await this.compile(propPreview(this.art.props.values()));
      for (const w of this.worlds.values()) w.useProps(this.art.props, this.billboardTexture());
      if (this.world) this.env.attach(this.world);
    }, e => console.warn('Prop loader unavailable.', e));
    Promise.all([textures, skies, props]).finally(() => { this.art.state = 'done'; });
  }

  /**
   * Swaps in the glTF vehicle models that exist, one kind at a time as each is
   * decoded and its pipelines compiled. Kinds without a file, or whose file fails,
   * keep the procedural model.
   */
  private loadModels(kinds: readonly TDVehicleKind[]) {
    const m = this.models;
    m.state = 'loading';
    m.pending += kinds.length;
    const each = (kind: TDVehicleKind, work: Promise<void>) => work.then(() => { m.loaded.push(kind); }, e => {
      console.warn(`Vehicle model ${kind} not loaded, keeping the built-in one.`, e);
      m.failed.push(kind);
    }).finally(() => { if (--m.pending === 0) m.state = 'done'; });
    const loader = import('./VehicleAssets');
    for (const kind of kinds) {
      each(kind, loader.then(async ({ vehicleModelUrls, loadVehicleAsset }) => {
        const url = vehicleModelUrls()[kind];
        if (!url) throw new Error('no model file');
        const asset = await loadVehicleAsset(url, this.aniso);
        // A full grid of Formula 1 cars would otherwise all wear the same colours.
        if (kind === 'f1') for (const part of [...asset.parts, ...asset.mid ?? [], ...asset.far ?? []]) if (part.look?.map) part.look.livery = true;
        await this.compile(this.vehicles.preview(asset));
        this.vehicles.useAsset(kind, asset);
      }));
    }
  }

  /** Compiles a preview group for the scene pass, so new materials do not stall a frame. */
  private async compile(preview: { group: THREE.Group; dispose: () => void }) {
    const gl = this.gl, ctx = gl.contextNode, target = gl.getRenderTarget();
    let done: Promise<void>;
    // compileAsync reads the context and render target synchronously, before its first await.
    gl.contextNode = this.sceneContext!;
    gl.setRenderTarget(this.target);
    try { done = gl.compileAsync(preview.group, this.camera, this.scene); } finally {
      gl.setRenderTarget(target);
      gl.contextNode = ctx;
    }
    try { await done; } finally { preview.dispose(); }
  }

  private reset(kind: TDVehicleKind, color: string, s: number, lateral: number): VehicleDraw {
    const d = this.draw;
    d.kind = kind; d.color = color; d.s = s; d.lateral = lateral; d.heading = 0; d.direction = 1; d.braking = false;
    d.blinker = 0; d.lean = 0; d.wheelPhase = 0; d.steer = 0; d.helmet = '#fff'; d.jacket = '#fff'; d.alpha = 1;
    d.lift = 0; d.roll = 0; d.pitch = 0; d.highBeam = false; d.beamRange = 10; d.shade = 1; d.hero = false;
    return d;
  }

  /** 0 in the open, 1 when the chase camera must fit inside a tunnel bore. */
  private boreFactor(frame: World['frame'], s: number, lateral: number) {
    if (lateral <= TD_DIVIDER_X || lateral >= -TD_DIVIDER_X) return 0;
    const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
    let k = 0;
    for (const z of sections[frame.course]) {
      if (z.kind !== 'tunnel') continue;
      k = Math.max(k, smooth((s - (z.start - 34)) / 26) * (1 - smooth((s - (z.end + 8)) / 24)));
    }
    return k;
  }

  /** Draw statistics of the last frame and the active GPU backend, for tests and tuning. */
  stats() {
    const m = this.models;
    const a = this.art;
    return { ...this.lastStats, dpr: this.dpr, backend: this.backend, shadows: this.shadowsOn,
      models: { state: m.state, pending: m.pending, loaded: [...m.loaded].sort(), failed: [...m.failed].sort() },
      assets: {
        state: a.state, sky: a.sky, props: [...a.props.keys()].sort(), propsFailed: [...a.failed].sort(),
        textures: this.surfaces.loaded, texturesFailed: this.surfaces.failed, placed: this.world?.propNames ?? [],
      } };
  }

  private shadeAt(frame: World['frame'], s: number, lateral: number) {
    return frame.tunnelAt(s) && lateral > TD_DIVIDER_X && lateral < -TD_DIVIDER_X ? .5 : 1;
  }

  private agentDraw(frame: World['frame'], a: TDAgent, _blink: boolean, nowMs: number) {
    const d = this.reset(a.kind, a.color, a.s, a.lateral);
    d.heading = a.heading; d.direction = a.direction; d.braking = a.braking; d.blinker = a.blinker;
    d.wheelPhase = a.wheelPhase; d.steer = a.steeringAngle; d.helmet = a.helmetColor; d.jacket = a.jacketColor;
    // Traffic stores lean with the opposite sign to the player.
    d.lean = -a.lean;
    if (a.wreck) { d.lift = a.wreck.y; d.roll = a.wreck.roll; }
    d.shade = this.shadeAt(frame, a.s, a.lateral);
    d.highBeam = a.wrongSide && this.env.night;
    this.vehicles.add(frame, d, nowMs);
  }

  // ------------------------------------------------------------------ cameras

  private chaseCamera(frame: World['frame'], focus: Pose, player: TopDownSim['player'] | undefined, dt: number,
    snap: boolean, motion: boolean, touchRace: boolean, nowMs: number) {
    const portrait = this.height > this.width;
    const speed = motion ? Math.min(1, focus.speed / 44) : .5;
    const boost = !!player && player.boostTimer > 0 && motion;
    const finish = motion && !this.replaying && nowMs >= this.finishAt
      ? Math.sin(Math.PI * Math.min(1, (nowMs - this.finishAt) / 2400)) : 0;
    const sweep = motion ? this.opening ** 2 : 0;
    // A high chase camera: the car sits about three quarters down the screen and
    // the road is visible to the horizon, so traffic two lanes over reads early.
    let back = (portrait ? 13 : 11) + speed * 2 + (boost ? 1.2 : 0) + sweep * 6 - finish * 3;
    let up = (portrait ? 10 : 8) + speed * 1.2 + sweep * 4;
    let ahead = (portrait ? 10.5 : 9.7) + speed * 4;
    const fs = focus.s;
    // Tunnels: drop under the ceiling and close in before the portal, so the
    // lintel never hides the car, and stay low until the camera is out again.
    const bore = this.boreFactor(frame, fs, focus.lateral);
    if (bore > 0) {
      back += (7.2 - back) * bore;
      up += (3.3 - up) * bore;
      ahead += (16 - ahead) * bore;
    }
    const yawRoad = frame.heading(fs);
    const vehYaw = (player ? player.heading + player.spin * .4 : focus.heading) * .35;
    const turn = motion ? hairpinCurvature(frame.course, fs + 12) * Math.min(10, focus.speed * .5) : 0;
    const yaw = yawRoad + vehYaw + turn;
    let camLat = focus.lateral + (touchRace ? 0 : 1.2) * (1 - bore);
    if (bore > 0 && focus.lateral < -TD_MEDIAN_HALF) camLat = Math.max(frame.mainLeft(fs) + 1.2, Math.min(-2.4, camLat));
    const base = frame.point(fs, camLat, 0, this.p);
    const bx = base[0], bz = base[2];
    // Behind = -forward, forward = (sin yaw, -cos yaw).
    this.tmp.set(bx - Math.sin(yaw) * back, base[1] + up, bz + Math.cos(yaw) * back);
    const la = frame.point(fs + ahead, focus.lateral * .6 + (touchRace ? 0 : 1) * (1 - bore), 0, this.p);
    this.tmp2.set(la[0], la[1] - .5 + bore * 1.3, la[2]);
    const k = snap ? 1 : 1 - Math.exp(-(motion ? 7 : 12) * dt);
    this.camPos.lerp(this.tmp, k);
    this.camLook.lerp(this.tmp2, snap ? 1 : 1 - Math.exp(-9 * dt));
    if (snap) { this.camPos.copy(this.tmp); this.camLook.copy(this.tmp2); }
    // Never under the road or the hillside.
    const surf = frame.surface(fs - back * .9, focus.lateral) + 1.6;
    const ground = (this.world!.terrainSampler(this.camPos.x, this.camPos.z) ?? -Infinity) + 1.5;
    this.camPos.y = Math.max(this.camPos.y, surf, ground);
    this.camera.position.copy(this.camPos);
    const shake = motion && player ? player.cameraShake * player.cameraShake * .06 : 0;
    if (shake > .002) this.camera.position.add(this.tmp.set((Math.random() - .5) * shake, (Math.random() - .5) * shake, 0));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camLook);
    this.camera.fov = portrait ? 62 : 52;
    this.camera.near = .5;
    this.camera.far = 4000;
    this.camera.updateProjectionMatrix();
    this.zoom = this.height / (2 * Math.tan(this.camera.fov * Math.PI / 360) * back);
  }

  private fpvCamera(frame: World['frame'], focus: Pose, player: TopDownSim['player'] | undefined, kind: TDVehicleKind,
    bike: boolean, dt: number, snap: boolean, motion: boolean, touchRace: boolean) {
    const w = this.width, h = this.height, portrait = h > w;
    const rush = motion ? Math.max(0, Math.min(1, (focus.speed - 23) / 22)) : 0;
    const boost = !!player && player.boostTimer > 0 && motion;
    const targetF = Math.max(.62 * w, .6 * h) * (1 - rush * .05 - (boost ? .05 : 0));
    this.focal += (targetF - this.focal) * (snap ? 1 : 1 - Math.exp(-6 * dt));
    // Formula 1 is watched from the camera on the airbox, with the real car in the picture.
    const pod = kind === 'f1';
    const eyeH = bike ? 1.3 : pod ? 1.32 : FP_EYE[kind] ?? 1.14;
    const eyeS = focus.s + (bike ? .2 : pod ? -.62 : .1);
    const yawVeh = player ? player.heading + player.spin * .5 : focus.heading;
    const aim = Math.max(-.55, Math.min(.55, yawVeh)) +
      (motion ? Math.atan(hairpinCurvature(frame.course, eyeS + 7) * Math.min(7, focus.speed * .35)) : 0);
    this.fpYaw += (aim - this.fpYaw) * (snap ? 1 : 1 - Math.exp(-14 * dt));
    const seat = bike ? 0 : pod ? -.62 * Math.sin(yawVeh) : .36;
    const eye = frame.point(eyeS, focus.lateral + seat, eyeH, this.p);
    const yaw = frame.heading(eyeS) + this.fpYaw;
    const grade = Math.atan(frame.surface(eyeS + 4, focus.lateral) - frame.surface(eyeS - 1, focus.lateral)) / 5;
    // Horizon sits at 42% from the top in the Canvas view: tilt down to match.
    const horizon = (portrait ? .37 : touchRace ? .4 : .42) - (motion && player ? player.bodyPitch * .01 : 0);
    const pitch = -Math.atan((.5 - horizon) * h / this.focal) + Math.atan(grade * 5) * .6;
    const lean = player ? player.lean : focus.lean ?? 0;
    const roll = !motion ? 0 : bike ? -lean * .5 : player ? -player.bodyRoll * .012 : 0;
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.rotation.set(pitch, -yaw, roll, 'YXZ');
    this.camera.fov = 2 * Math.atan(h / 2 / this.focal) * 180 / Math.PI;
    this.camera.near = .3;
    this.camera.far = 4000;
    this.camera.updateProjectionMatrix();
    this.camPos.copy(this.camera.position);
    this.zoom = this.focal / 4;
  }

  // ------------------------------------------------------------------ effects

  private updateLine(world: World, sim: TopDownSim, focus: Pose) {
    if (world instanceof CircuitWorld) world.setStartLights(this.startLights);
    const on = sim.circuit && this.racingLine && !this.replaying;
    if (on && !this.line) this.scene.add((this.line = new RacingLine(world.frame)).mesh);
    if (!this.line) return;
    this.line.mesh.visible = on;
    if (on) this.line.update(sim.speedPlan, focus.s, focus.speed);
  }

  private updateEffects(frame: World['frame'], sim: TopDownSim) {
    const pos = this.sparkPos;
    let n = 0;
    for (const sp of sim.sparks) {
      if (n >= 256) break;
      const life = sp.life / Math.max(.01, sp.maxLife);
      frame.point(sp.s, sp.lat, .15 + life * .5, this.p);
      pos.setXYZ(n++, this.p[0], this.p[1], this.p[2]);
    }
    this.sparks.count = n;
    this.sparks.visible = n > 0;
    if (n) {
      pos.clearUpdateRanges();
      pos.addUpdateRange(0, n * 3);
      pos.needsUpdate = true;
    }

    const m = this.skidM, q = this.skidQ, e = this.skidE;
    let k = 0;
    for (const mark of sim.skids) {
      if (k >= 512) break;
      if (Math.abs(sim.circuit ? lapGap(mark.s1, this.camS) : mark.s1 - this.camS) > 200) continue;
      const a = frame.point(mark.s1, mark.lat1, .015, this.skidA);
      const b = frame.point(mark.s2, mark.lat2, .015, this.skidB);
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < .01) continue;
      e.set(0, Math.atan2(-(b[0] - a[0]), -(b[2] - a[2])), 0, 'YXZ');
      q.setFromEuler(e);
      m.compose(this.tmp.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, this.tmp2.set(.24, 1, len + .05));
      this.skids.setMatrixAt(k++, m);
    }
    this.skids.count = k;
    this.skids.visible = k > 0;
    if (k > 0) {
      this.skids.instanceMatrix.clearUpdateRanges();
      this.skids.instanceMatrix.addUpdateRange(0, k * 16);
      this.skids.instanceMatrix.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------------ HUD layer

  private project(x: number, y: number, z: number): [number, number, boolean] {
    this.tmp.set(x, y, z).project(this.camera);
    return [(this.tmp.x + 1) / 2 * this.width, (1 - this.tmp.y) / 2 * this.height, this.tmp.z < 1 && this.tmp.z > -1];
  }

  private drawHud(sim: TopDownSim, peers: Racer[], focus: Pose, own: boolean, focusKind: TDVehicleKind, bike: boolean,
    fpv: boolean, touchRace: boolean, nowMs: number, inside: boolean, watched: Racer | undefined) {
    const ctx = this.hudCtx, w = this.width, h = this.height;
    const p = sim.player;
    let used = false;
    const begin = () => {
      if (used) return;
      used = true;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.hud.width, this.hud.height);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    };
    // Name tags over rivals.
    if (this.vehicles.anchors.length) {
      begin();
      ctx.font = '700 12px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0c1b16';
      for (const a of this.vehicles.anchors) {
        const [x, y, ok] = this.project(a.x, a.y, a.z);
        if (!ok) continue;
        ctx.strokeText(a.tag, x, y, 90);
        ctx.fillStyle = a.color;
        ctx.fillText(a.tag, x, y, 90);
      }
    }
    const motion = !this.calm;
    // Slipstream charge / boost meter under the player's car.
    if (!fpv && (p.draftCharge > .02 || p.boostTimer > 0)) {
      begin();
      const tail = this.world!.frame.point(p.s - p.halfL - .4, p.lateral, 0, this.p);
      const [x, y, ok] = this.project(tail[0], tail[1], tail[2]);
      if (ok) {
        const boosting = p.boostTimer > 0;
        const progress = boosting ? Math.min(1, p.boostTimer / 5.2) : Math.min(1, p.draftCharge / .7);
        ctx.fillStyle = '#071625'; ctx.fillRect(x - 23, y + 5, 46, 7);
        ctx.fillStyle = boosting ? '#64ffef' : progress >= 1 ? '#aaff69' : '#ffcb47';
        ctx.fillRect(x - 21, y + 7, 42 * progress, 3);
      }
    }
    // Threat chevron when the next car is hidden behind the touch HUD.
    if (!fpv && touchRace && !p.reverse && p.speed > 10) {
      const top = h > w ? 94 : 82;
      let closest = 1.65, threat: TDAgent | undefined;
      for (const a of sim.agents) {
        if (Math.abs(a.lateral - p.lateral) > p.halfW + a.halfW + .2) continue;
        const closing = p.speed - a.direction * a.speed;
        const gap = a.s - p.s - p.halfL - a.halfL;
        if (closing > 4 && gap > 0 && gap < closest * closing) { closest = gap / closing; threat = a; }
      }
      if (threat) {
        const pt = this.world!.frame.point(threat.s - threat.halfL, threat.lateral, 0, this.p);
        const [x, y] = this.project(pt[0], pt[1], pt[2]);
        if (y < top + 10) {
          begin();
          ctx.save();
          ctx.translate(Math.max(16, Math.min(w - 16, x)), top);
          ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(-9, 6); ctx.lineTo(0, 0); ctx.lineTo(9, 6);
          ctx.lineWidth = 7; ctx.strokeStyle = '#121c28'; ctx.stroke();
          ctx.lineWidth = 4; ctx.strokeStyle = closest < 1 ? '#ff6956' : '#ffd144'; ctx.stroke();
          ctx.restore();
        }
      }
    }
    if (fpv && focusKind !== 'f1') {
      begin();
      const boosting = own && p.boostTimer > 0;
      if (boosting && motion) {
        const vx = w / 2, hy = h * .42, t = nowMs * .0034;
        ctx.strokeStyle = 'rgba(130,255,251,.3)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 18; i++) {
          const a = i * 2.399 + .4, k = (t + i * .37) % 1;
          const r0 = Math.max(w, h) * (.22 + k * .5), r1 = r0 * 1.22;
          ctx.moveTo(vx + Math.cos(a) * r0, hy + Math.sin(a) * r0 * .7);
          ctx.lineTo(vx + Math.cos(a) * r1, hy + Math.sin(a) * r1 * .7);
        }
        ctx.stroke();
      }
      const lean = own ? p.lean : focus.lean ?? 0;
      const state: CockpitState = {
        kind: focusKind,
        paint: own ? p.paint : TD_PLAYER_SPECS[watched?.ride ?? 'swift'].paint,
        steer: focus.steeringAngle,
        lean,
        speedKmh: (own ? Math.abs(p.vLong) : focus.speed) * 3.6,
        topKmh: own ? p.topSpeedKmh : 160,
        rpm: own ? p.rpmNorm : Math.min(1, focus.speed / 45),
        gear: !own ? '' : p.reverse ? 'R' : String(p.gear),
        charge: !own ? -1 : boosting ? p.boostTimer / 5.2 : p.draftCharge > .02 ? p.draftCharge / .7 : -1,
        boosting,
        night: this.env.night,
        wet: this.env.rainy,
        damage: own ? sim.damage : 0,
        now: nowMs,
        touch: touchRace,
        motion,
        shade: this.env.night ? .36 : this.env.rainy ? .8 : 1,
        nav: Math.max(0, (sim.roadLength - focus.s) / 1000).toFixed(1) + ' km',
      };
      if (bike) drawBikeCockpit(ctx, w, h, state);
      else drawCarCockpit(ctx, w, h, state);
    }
    if (this.showMirror && !this.replaying) {
      begin();
      const items: MirrorItem[] = [];
      const add = (kind: TDVehicleKind, color: string, s: number, lateral: number, rival: boolean) => {
        const d = sim.circuit ? lapGap(focus.s, s) : focus.s - s;
        if (d < 1.5 || d > 95 || (lateral < TD_DIVIDER_X) !== (focus.lateral < TD_DIVIDER_X)) return;
        const spec = TD_VEHICLE_SPECS[kind];
        items.push({ x: lateral - focus.lateral, d, w: spec.width, h: spec.height, color, lamps: this.env.night || inside, rival });
      };
      for (const a of sim.agents) if (a.direction === 1) add(a.kind, a.color, a.s, a.lateral, false);
      for (const r of peers) if (r.pose && r.number && r.status === 'racing')
        add(r.kind ?? TD_PLAYER_SPECS[r.ride].kind, DRIVER_COLORS[(r.number - 1) % DRIVER_COLORS.length], r.pose.s, r.pose.lateral, true);
      drawMirror(ctx, w, h, items, this.env.night || inside, this.env.rainy, this.compactHud);
    }
    return used;
  }

  /**
   * Submit the frame: the scene pass, then the output pass with the HUD canvas on
   * top. Skips the HUD upload when it is empty. Submission is synchronous, so a
   * drawImage(canvas) later in the same task (the clip recorder) sees this frame.
   */
  private present(hud: boolean, scene: THREE.Scene = this.scene) {
    if (!this.ready) return;
    const gl = this.gl;
    gl.info.reset();
    const ctx = gl.contextNode;
    gl.contextNode = this.sceneContext!;
    gl.setRenderTarget(this.target);
    gl.render(scene, this.camera);
    gl.setRenderTarget(null);
    gl.contextNode = ctx;
    this.hudOn.value = hud ? 1 : 0;
    if (hud) this.hudTex.needsUpdate = true;
    this.output.render(gl);
    const info = gl.info;
    this.lastStats = { calls: info.render.drawCalls, triangles: info.render.triangles,
      geometries: info.memory.geometries, textures: info.memory.textures };
  }

  renderPhoto(photo: PhotoFinish, ms: number): void {
    if (this.fallback) { this.sync(this.fallback).renderPhoto(photo, ms); return; }
    // The photo finish is a flat timing diagram: draw it with the Canvas art and present it.
    if (!this.photoCanvas) {
      this.photoCanvas = document.createElement('canvas');
      this.photo = new TopDownRenderer(this.photoCanvas);
    }
    const w = this.width, h = this.height;
    this.photo!.resizeTo(w, h, this.dpr);
    this.photo!.renderPhoto(photo, ms);
    const ctx = this.hudCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.hud.width, this.hud.height);
    ctx.drawImage(this.photoCanvas, 0, 0, this.hud.width, this.hud.height);
    // Same passes, over an empty scene cleared to the photo's backdrop.
    this.present(true, this.blank);
  }

  /** Lane centres, exposed for tests that place cars. */
  static lanes = TD_FORWARD_LANES;
  static courseLength(course: Course) { return courses[course].length; }
}

/**
 * A small sky for reflections on glossy paint: blue above, a warm horizon band
 * and dark ground below. An equirect texture; the renderer prefilters it (PMREM)
 * on first use, which blurs it per roughness.
 */
function skyReflection() {
  const W = 64, H = 32;
  const data = new Uint16Array(W * H * 4);
  const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lerp = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
  const half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < H; j++) {
    // Row 0 is the bottom of the image: straight down.
    const y = Math.sin(((j + .5) / H - .5) * Math.PI);
    const c = y > 0
      ? lerp([.95, .78, .58], [.36, .55, .82], smooth(0, .5, y))
      : lerp([.42, .40, .36], [.18, .2, .16], smooth(0, .4, -y));
    for (let i = 0; i < W; i++) {
      const o = (j * W + i) * 4;
      data[o] = half(c[0]); data[o + 1] = half(c[1]); data[o + 2] = half(c[2]); data[o + 3] = half(1);
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

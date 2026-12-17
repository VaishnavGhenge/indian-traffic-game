import * as THREE from 'three';
import type { PhotoFinish } from '../Highlights';
import type { Pose, Racer } from '../LanProtocol';
import { DRIVER_COLORS } from '../RaceGrid';
import { courses, type Course } from '../Courses';
import { hairpinCurvature, sections } from '../RoadSections';
import { drawBikeCockpit, drawCarCockpit, drawMirror, type CockpitState, type MirrorItem } from '../FirstPersonArt';
import type { TDAgent, TopDownSim } from '../TopDownSim';
import { TopDownRenderer } from '../TopDownRenderer';
import {
  TD_DIVIDER_X, TD_FORWARD_LANES, TD_MEDIAN_HALF, TD_PLAYER_SPECS, TD_VEHICLE_SPECS, type TDVehicleKind,
} from '../TopDownTypes';
import { Environment } from './Environment';
import { VehicleLayer, type VehicleDraw } from './Vehicles';
import { buildVehicleModel } from './VehicleModels';
import { createWorldMaterials, World, type WorldMaterials } from './World';

const FP_EYE: Partial<Record<TDVehicleKind, number>> = { swift: 1.14, i20: 1.08, creta: 1.3, fortuner: 1.48 };
const ALL_KINDS = Object.keys(TD_VEHICLE_SPECS) as TDVehicleKind[];
const VIEW_AHEAD = 650;
const VIEW_BEHIND = 140;

/**
 * WebGL race renderer. Same public surface as the Canvas TopDownRenderer, so
 * main2d.ts can use either. The GPU depth buffer resolves every overlap per
 * pixel, which removes the painter's-algorithm sorting and the per-feature
 * clipping workarounds the Canvas renderer needed.
 */
export class GLRaceRenderer {
  readonly kind = 'webgl' as const;
  opening = 0;
  finishAt = -Infinity;
  replaying = false;
  showNames = true;
  showMirror = false;
  compactHud = false;
  steadyCamera = false;
  cameraMode: 'chase' | 'fpv' = 'chase';

  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 16 / 9, .3, 4000);
  private env: Environment;
  private mats: WorldMaterials;
  private worlds = new Map<Course, World>();
  private world?: World;
  private vehicles = new VehicleLayer();
  private sparks: THREE.Points;
  private skids: THREE.InstancedMesh;
  private hud: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;
  private hudTex: THREE.CanvasTexture;
  private hudScene = new THREE.Scene();
  private hudCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private hudUsed = false;
  private photo?: TopDownRenderer;
  private photoCanvas?: HTMLCanvasElement;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private maxDpr = Math.min(window.devicePixelRatio || 1, 2);
  private budget: number;
  private frameTimes: number[] = [];
  private slowWindows = 0;
  private fastWindows = 0;
  private spectateTarget: number | null = null;
  private resized = true;
  private aniso: number;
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
  private skidM = new THREE.Matrix4();
  private skidQ = new THREE.Quaternion();
  private skidE = new THREE.Euler(0, 0, 0, 'YXZ');
  private skidA = [0, 0, 0];
  private skidB = [0, 0, 0];
  private draw: VehicleDraw = {
    kind: 'swift', color: '#fff', s: 0, lateral: 0, heading: 0, direction: 1, braking: false, blinker: 0, lean: 0,
    wheelPhase: 0, steer: 0, helmet: '#fff', jacket: '#fff', alpha: 1, shade: 1,
  };
  /** Exposed for tests and the online camera check. */
  camS = 0;
  zoom = 20;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral tone mapping keeps the palette's hues but rolls off bright sunlit
    // surfaces instead of clipping them to flat white.
    this.gl.toneMapping = THREE.NeutralToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.shadowMap.autoUpdate = true;
    this.aniso = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    // Phones get a lower starting resolution; the frame-time governor adjusts from there.
    const phone = window.matchMedia('(pointer: coarse)').matches;
    this.budget = phone ? Math.min(this.maxDpr, 1.5) : this.maxDpr;
    this.mats = createWorldMaterials(this.aniso);
    this.env = new Environment(this.scene, this.aniso);
    this.scene.environment = skyReflection(this.gl);
    this.scene.add(this.vehicles.group);
    this.vehicles.warm(ALL_KINDS);

    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 256), 3).setUsage(THREE.DynamicDrawUsage));
    this.sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({
      color: '#ffb347', size: .22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.sparks.frustumCulled = false;
    this.skids = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: '#0b0c0e', transparent: true, opacity: .42, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3,
    }), 512);
    this.skids.frustumCulled = false;
    this.skids.renderOrder = 1;
    this.scene.add(this.sparks, this.skids);

    this.hud = document.createElement('canvas');
    this.hudCtx = this.hud.getContext('2d')!;
    this.hudTex = new THREE.CanvasTexture(this.hud);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;
    this.hudTex.minFilter = THREE.LinearFilter;
    this.hudTex.generateMipmaps = false;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
      map: this.hudTex, transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: false, toneMapped: false,
    }));
    this.hudScene.add(quad);

    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.resized = true; });
    this.resize();
  }

  static supported(): boolean {
    try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
  }

  private get calm() { return this.steadyCamera || this.reducedMotion.matches; }

  toggleCamera(): 'chase' | 'fpv' { return this.setCamera(this.cameraMode === 'chase' ? 'fpv' : 'chase'); }
  setCamera(mode: 'chase' | 'fpv'): 'chase' | 'fpv' {
    if (this.cameraMode !== mode) { this.cameraMode = mode; this.resized = true; }
    return this.cameraMode;
  }
  setSpectateTarget(number: number | null): void { this.spectateTarget = number; this.resized = true; }

  resize(): void {
    if (!this.canvas.clientWidth || !this.canvas.clientHeight) return;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.dpr = Math.min(this.maxDpr, this.budget);
    this.gl.setPixelRatio(this.dpr);
    this.gl.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    const w = Math.round(this.width * this.dpr), h = Math.round(this.height * this.dpr);
    if (this.hud.width !== w || this.hud.height !== h) {
      this.hud.width = w; this.hud.height = h;
      this.hudTex.dispose();
    }
    this.resized = true;
  }

  /** Resolution governor. Needs several consecutive slow or fast seconds before
   * it changes anything, so the image does not breathe between two sizes. */
  private adapt(dt: number) {
    if (dt <= 0 || dt > .25) return;
    this.frameTimes.push(dt);
    let sum = 0;
    for (const t of this.frameTimes) sum += t;
    if (sum < 1.5) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * .9)];
    this.frameTimes.length = 0;
    if (p90 > 1 / 42) { this.slowWindows++; this.fastWindows = 0; }
    else if (p90 < 1 / 58) { this.fastWindows++; this.slowWindows = 0; }
    else { this.slowWindows = this.fastWindows = 0; }
    let next = this.budget;
    if (this.slowWindows >= 2) { next = Math.max(.6, this.budget - .25); this.slowWindows = 0; }
    else if (this.fastWindows >= 4) { next = Math.min(this.maxDpr, this.budget + .125); this.fastWindows = 0; }
    if (next !== this.budget) { this.budget = next; this.resize(); }
    // Still slow at the lowest resolution: give up sun shadows for the session.
    // Not switched back on, because each switch recompiles every shader.
    if (this.budget <= .6 && this.gl.shadowMap.enabled) this.gl.shadowMap.enabled = false;
  }

  private worldFor(course: Course): World {
    let w = this.worlds.get(course);
    if (!w) {
      w = new World(course, this.mats, this.aniso);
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
    this.adapt(dt);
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
    // Paint reflects a daylight sky: dim it to match the light at night and in rain.
    this.scene.environmentIntensity = this.env.night ? .12 : this.env.rainy ? .55 : 1;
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

    // Vehicles.
    const night = this.env.night;
    this.vehicles.night = night;
    this.vehicles.begin();
    const near = (s: number) => s > focus.s - VIEW_BEHIND && s < focus.s + VIEW_AHEAD;
    const blinkLit = true;
    for (const a of sim.agents) {
      if (!near(a.s) || (frame.onPass(a.s) && a.lateral > 0)) continue;
      this.agentDraw(frame, a, blinkLit, nowMs);
    }
    for (const r of peers) {
      const pose = r.pose;
      if (!pose || !near(pose.s)) continue;
      if (fpv && pose === focus) continue;
      const tint = r.number === 0 ? '#82eefe' : DRIVER_COLORS[(r.number - 1) % DRIVER_COLORS.length];
      const kind = r.kind ?? TD_PLAYER_SPECS[r.ride].kind;
      const d = this.reset(kind, tint, pose.s, pose.lateral);
      d.heading = pose.heading; d.steer = pose.steeringAngle; d.braking = pose.braking; d.wheelPhase = pose.wheelPhase;
      d.blinker = Math.abs(pose.heading) > .065 ? (pose.heading > 0 ? 1 : -1) : 0;
      d.helmet = tint; d.jacket = '#1e293b'; d.lean = pose.lean ?? 0;
      d.alpha = r.number === 0 ? .33 : pose === focus || (sim.solidRivals && r.status === 'racing') ? 1 : .64;
      d.shade = this.shadeAt(frame, pose.s, pose.lateral);
      d.beamRange = 12;
      this.vehicles.add(frame, d, nowMs);
      if (this.showNames && pose !== focus && pose.s - focus.s < (fpv ? 70 : 50) && pose.s > focus.s - 20) {
        const top = frame.point(pose.s, pose.lateral, modelHeight(kind) + .5, this.p);
        this.vehicles.anchors.push({ x: top[0], y: top[1], z: top[2], tag: r.number === 0 ? 'PB' : r.name || 'P' + r.number, color: tint });
      }
    }
    if (!(fpv && own)) {
      const d = this.reset(p.kind, p.paint, p.s, p.lateral);
      d.heading = p.heading + p.spin; d.steer = p.steeringAngle; d.braking = p.braking; d.wheelPhase = p.wheelPhase;
      d.helmet = '#facc15'; d.jacket = '#1e293b'; d.lean = p.lean; d.highBeam = p.dipperOn;
      d.pitch = motion ? -p.bodyPitch * .025 : 0; d.roll = motion ? -p.bodyRoll * .03 : 0;
      d.shade = this.shadeAt(frame, p.s, p.lateral); d.beamRange = 18;
      this.vehicles.add(frame, d, nowMs);
    }
    this.vehicles.end();
    this.updateEffects(frame, sim);
    this.env.update(this.camera, dt, inside, focus.speed);

    // 3D scene, then the HUD layer on top in the same canvas.
    this.gl.autoClear = true;
    this.gl.render(this.scene, this.camera);
    this.lastStats = { calls: this.gl.info.render.calls, triangles: this.gl.info.render.triangles,
      geometries: this.gl.info.memory.geometries, textures: this.gl.info.memory.textures };
    this.drawHud(sim, peers, focus, own, focusKind, bike, fpv, touchRace, nowMs, inside, watched);
  }

  private reset(kind: TDVehicleKind, color: string, s: number, lateral: number): VehicleDraw {
    const d = this.draw;
    d.kind = kind; d.color = color; d.s = s; d.lateral = lateral; d.heading = 0; d.direction = 1; d.braking = false;
    d.blinker = 0; d.lean = 0; d.wheelPhase = 0; d.steer = 0; d.helmet = '#fff'; d.jacket = '#fff'; d.alpha = 1;
    d.lift = 0; d.roll = 0; d.pitch = 0; d.highBeam = false; d.beamRange = 10; d.shade = 1;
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

  /** Draw statistics of the last 3D pass, for tests and tuning. */
  stats() { return { ...this.lastStats, dpr: this.dpr }; }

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
    const eyeH = bike ? 1.3 : FP_EYE[kind] ?? 1.14;
    const eyeS = focus.s + (bike ? .2 : .1);
    const yawVeh = player ? player.heading + player.spin * .5 : focus.heading;
    const aim = Math.max(-.55, Math.min(.55, yawVeh)) +
      (motion ? Math.atan(hairpinCurvature(frame.course, eyeS + 7) * Math.min(7, focus.speed * .35)) : 0);
    this.fpYaw += (aim - this.fpYaw) * (snap ? 1 : 1 - Math.exp(-14 * dt));
    const seat = bike ? 0 : .36;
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

  private updateEffects(frame: World['frame'], sim: TopDownSim) {
    const pos = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    let n = 0;
    for (const sp of sim.sparks) {
      if (n >= 256) break;
      const life = sp.life / Math.max(.01, sp.maxLife);
      frame.point(sp.s, sp.lat, .15 + life * .5, this.p);
      pos.setXYZ(n++, this.p[0], this.p[1], this.p[2]);
    }
    this.sparks.geometry.setDrawRange(0, n);
    pos.needsUpdate = true;

    const m = this.skidM, q = this.skidQ, e = this.skidE;
    let k = 0;
    for (const mark of sim.skids) {
      if (k >= 512) break;
      if (Math.abs(mark.s1 - this.camS) > 200) continue;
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
    this.skids.instanceMatrix.needsUpdate = true;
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
    if (fpv) {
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
        const d = focus.s - s;
        if (d < 1.5 || d > 95 || (lateral < TD_DIVIDER_X) !== (focus.lateral < TD_DIVIDER_X)) return;
        const spec = TD_VEHICLE_SPECS[kind];
        items.push({ x: lateral - focus.lateral, d, w: spec.width, h: spec.height, color, lamps: this.env.night || inside, rival });
      };
      for (const a of sim.agents) if (a.direction === 1) add(a.kind, a.color, a.s, a.lateral, false);
      for (const r of peers) if (r.pose && r.number && r.status === 'racing')
        add(r.kind ?? TD_PLAYER_SPECS[r.ride].kind, DRIVER_COLORS[(r.number - 1) % DRIVER_COLORS.length], r.pose.s, r.pose.lateral, true);
      drawMirror(ctx, w, h, items, this.env.night || inside, this.env.rainy, this.compactHud);
    }
    this.present(used);
  }

  /** Composite the HUD canvas over the 3D frame, skipping the upload when it is empty. */
  private present(used: boolean) {
    if (!used) {
      this.hudUsed = false;
      return;
    }
    this.hudUsed = true;
    this.hudTex.needsUpdate = true;
    this.gl.autoClear = false;
    this.gl.render(this.hudScene, this.hudCam);
    this.gl.autoClear = true;
  }

  renderPhoto(photo: PhotoFinish, ms: number): void {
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
    this.gl.setClearColor('#10171a');
    this.gl.clear();
    this.present(true);
  }

  /** Lane centres, exposed for tests that place cars. */
  static lanes = TD_FORWARD_LANES;
  static courseLength(course: Course) { return courses[course].length; }
}

/**
 * A small blurred sky for reflections on glossy paint: blue above, a warm
 * horizon band and dark ground below. Built once; costs one PMREM pass.
 */
function skyReflection(gl: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vDir;
      void main(){
        float y = vDir.y;
        vec3 sky = mix(vec3(.95, .78, .58), vec3(.36, .55, .82), smoothstep(0.0, .5, y));
        vec3 ground = mix(vec3(.42, .40, .36), vec3(.18, .2, .16), smoothstep(0.0, -.4, y));
        gl_FragColor = vec4(y > 0.0 ? sky : ground, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
  const pmrem = new THREE.PMREMGenerator(gl);
  const target = pmrem.fromScene(scene, .02);
  pmrem.dispose();
  mat.dispose();
  return target.texture;
}

const heights = new Map<TDVehicleKind, number>();
/**
 * Height of the 3D model, rider included. The spec height is lower for
 * two-wheelers because the Canvas renderer draws the rider separately.
 */
function modelHeight(kind: TDVehicleKind) {
  let h = heights.get(kind);
  if (h === undefined) {
    const g = buildVehicleModel(kind).geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    h = g.boundingBox!.max.y;
    heights.set(kind, h);
  }
  return h;
}

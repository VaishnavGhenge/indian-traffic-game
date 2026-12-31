import type { PhotoFinish } from './Highlights';
import { hairpinCurvature, firstHairpin, lastHairpin, deckHeight, insetAt, sections, turnProfile } from './RoadSections';
import { DRIVER_COLORS } from './RaceGrid';
import { drawMotorcycle } from './Motorcycle';
import { drawPanels, drawFracture } from './VehiclePanels';
import { courses, dark, wet, type Course } from './Courses';
import { prepareTerrain, rockFace, drawValley, drawPanorama, portalTerrain } from './TerrainArt';
import { canopy, roadGrain } from './RoadArt';
import type { Pose, Racer } from './LanProtocol';
import { drawMirror, drawBikeCockpit, drawCarCockpit, drawTraffic, tone, type CockpitState, type MirrorItem, type Project } from './FirstPersonArt';
import { TD_PLAYER_SPECS } from './TopDownTypes';
import { TDAgent, TopDownSim } from './TopDownSim';
import {
  TD_DIVIDER_X,
  TD_FORWARD_LANES,
  TD_LANE_WIDTH,
  TD_MAIN_LEFT_EDGE,
  TD_MEDIAN_HALF,
  TD_METRO_WORK_END,
  TD_METRO_WORK_START,
  TD_MULA_END,
  TD_MULA_START,
  TD_SERVICE_CENTER,
  TD_SERVICE_MERGES,
  TD_SERVICE_OUTER,
  TD_SPEED_CAM_S,
  TD_VEHICLE_SPECS,
  TDVehicleKind,
} from './TopDownTypes';

/** Driver eye height above the road in metres. */
const FP_EYE: Partial<Record<TDVehicleKind, number>> = { swift: 1.14, i20: 1.08, creta: 1.3, fortuner: 1.48,
  m5: 1.16, porsche: 1.02, gtr: 1.1, ferrari: .96, lambo: .92, f1: .82 };

interface BuildingProp {
  s: number;
  offset: number;
  w: number;
  l: number;
  h: number;
  kind: 'res' | 'it' | 'orchid' | 'dhaba' | 'stadium';
  color: string;
}

export class TopDownRenderer {
  opening = 0;
  finishAt = -Infinity;
  replaying = false;
  private route: typeof courses[keyof typeof courses] = courses.city;
  private night = false;
  private rainy = false;
  private damage = 0;
  private clock = 0;
  private ctx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;
  private budget = (window.devicePixelRatio || 1) >= 2.5 && window.matchMedia('(pointer: coarse)').matches ? 1.25 : 1.5;
  private sampleTime = 0;
  private slowFrames = 0;
  private fastFrames = 0;
  private lampGlow: HTMLCanvasElement;
  private sunGrad: CanvasGradient | null = null;


  private adapt(dt: number) {
    if (dt <= 0 || dt > .2) return;
    this.sampleTime += dt;
    if (dt > .02) this.slowFrames++;
    if (dt < .018) this.fastFrames++;
    if (this.sampleTime < 1) return;
    let next = this.budget;
    if (this.slowFrames > 7) next = Math.max(.75, next - .25);
    else if (this.fastFrames >= 54 && this.slowFrames < 2) next = Math.min(1.5, next + .125);
    this.slowFrames = this.fastFrames = this.sampleTime = 0;
    if (next !== this.budget) { this.budget = next; this.resize(); }
  }
  steadyCamera = false;
  cameraMode: 'chase' | 'fpv' = 'chase';
  toggleCamera(): 'chase' | 'fpv' {
    this.cameraMode = this.cameraMode === 'chase' ? 'fpv' : 'chase';
    this.resized = true;
    return this.cameraMode;
  }
  setCamera(mode: 'chase' | 'fpv'): 'chase' | 'fpv' {
    if (this.cameraMode !== mode) {
      this.cameraMode = mode;
      this.resized = true;
    }
    return this.cameraMode;
  }
  private get calm() { return this.steadyCamera || this.reducedMotion.matches; }
  private trees=[0,1,2].map(canopy);
  private anchor=.76;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private lookAhead = 0;
  private pan = 0;
  private smoke: { s: number; lat: number; drift: number; age: number; strength: number }[] = [];
  private lastSmoke = 0;
  private resized=true;
  private camS = 16;
  private spectateTarget: number | null = null;

  setSpectateTarget(number: number | null): void {
    this.spectateTarget = number;
    this.resized = true;
  }
  private camX = -7;
  private zoom = 20; // pixels per meter
  private buildings: BuildingProp[] = [];

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.lampGlow = document.createElement('canvas');
    this.lampGlow.width = this.lampGlow.height = 64;
    const gctx = this.lampGlow.getContext('2d')!;
    const pool = gctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    pool.addColorStop(0, '#ffc86a70');
    pool.addColorStop(.48, '#ffbd562e');
    pool.addColorStop(1, '#ffc15c00');
    gctx.fillStyle = pool;
    gctx.fillRect(0, 0, 64, 64);
    this.generateSkyline();
    this.resize();
  }

  /** Size an offscreen canvas explicitly; it has no layout box to measure. */
  resizeTo(width: number, height: number, dpr: number): void {
    this.dpr = dpr;
    this.width = width;
    this.height = height;
    const pw = Math.round(width * dpr), ph = Math.round(height * dpr);
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;
    this.resized = true;
  }

  resize(): void {
    // A hidden canvas reports 0×0. Keep the last size rather than dividing by zero.
    if (!this.canvas.clientWidth || !this.canvas.clientHeight) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.budget);
    this.resized=true;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    const pixelWidth = Math.round(this.width * this.dpr);
    const pixelHeight = Math.round(this.height * this.dpr);
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    const g = this.ctx.createLinearGradient(this.width, 0, 0, this.height);
    g.addColorStop(0, 'rgba(255, 198, 122, 0.14)');
    g.addColorStop(0.55, 'rgba(255, 210, 150, 0.03)');
    g.addColorStop(1, 'rgba(20, 28, 38, 0.1)');
    this.sunGrad = g;
  }

  private generateSkyline(): void {
    let seed = 4802;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const resColors = ['#dfd5c5', '#d5cab9', '#e5dcd0', '#cbc4b9'];
    const itColors = ['#3b6380', '#2d4f6b', '#487494'];

    for (let s = 35; s < this.length - 55; s += 46) {
      if (s > TD_MULA_START - 45 && s < TD_MULA_END + 45) continue;
      if (s > 2410 && s < 2690) continue; // keep city overpass / tunnel approach unobstructed
      for (const side of [-1, 1] as const) {
        if (side === 1 && s > 1360 && s < 1600) continue; // Balewadi Stadium
        if (side === -1 && s > 1690 && s < 1835) continue; // Balewadi Phata Food Court
        if (side === 1 && s > 2860 && s < 3060) continue; // Hotel Orchid

        const isIT = (side === 1 && s < 480) || rand() < 0.32;
        const w = 13 + rand() * 11;
        const l = 15 + rand() * 14;
        const h = 14 + rand() * 20;
        const offset = side < 0 ? TD_SERVICE_OUTER - 8 - w * 0.5 - rand() * 12 : -TD_SERVICE_OUTER + 6 + w * 0.5 + rand() * 14;
        this.buildings.push({
          s,
          offset,
          w,
          l,
          h,
          kind: isIT ? 'it' : 'res',
          color: isIT ? itColors[Math.floor(rand() * itColors.length)] : resColors[Math.floor(rand() * resColors.length)],
        });
      }
    }

    // Iconic landmarks
    this.buildings.push({ s: 1480, offset: 48, w: 38, l: 54, h: 16, kind: 'stadium', color: '#e2e8f0' });
    this.buildings.push({ s: 1760, offset: -32, w: 12, l: 26, h: 5.5, kind: 'dhaba', color: '#c27d4e' });
    this.buildings.push({ s: 2950, offset: 36, w: 22, l: 42, h: 24, kind: 'orchid', color: '#f1ede6' });
    this.buildings.sort((a,b)=>b.s-a.s);
  }

  // Pinhole camera in road coordinates. At the focus plane, one metre
  // across the lane spans zoom pixels. Ground depth also foreshortens.
  private pitch = .62;
  /** Screen pixels per metre of height, relative to width. The third-person view squashes height. */
  private rise = .79;
  /** Paint brightness for upright scenery in first person. */
  private shade = 1;
  private focal = 800;
  private fpYaw = 0;
  private dimTrees = new Map<number, HTMLCanvasElement[]>();
  private horizon = .095;
  private depth = 1;
  private slope = 0;
  private length = courses.city.length;
  private course: Course = 'city';
  private eye = 0;
  private turn = turnProfile(0);
  private deck = 0;
  private grade = 0;
  private inside = false;
  private serviceClosed = false;
  private crestMinS = 0;
  private readonly crestStep = 2;
  private crestY: number[] = [];
  private crestRoadY: number[] = [];
  private hasCrest = false;
  private crestTopY = 0;
  showMirror = false;
  showNames = true;
  compactHud = false;
  private scaleAt(s:number) {
    return this.zoom / Math.max(.26, 1 + (s - this.camS) / this.depth);
  }

  /** Sample the road screen-Y profile near-to-far so anything behind a flyover crest
   * is cleanly occluded by the nearer uphill road surface. */
  private buildCrestProfile(minS: number, maxS: number): void {
    this.crestMinS = minS;
    this.hasCrest = false;
    let minY = Infinity;
    const count = Math.max(2, Math.ceil((maxS - minS) / this.crestStep) + 2);
    this.crestY.length = count;
    this.crestRoadY.length = count;
    for (let i = 0; i < count; i++) {
      const s = minS + i * this.crestStep;
      const ry = this.toScreen(0, s, 0)[1];
      if (ry < minY) minY = ry;
      else if (ry > minY + 0.5) this.hasCrest = true;
      this.crestRoadY[i] = ry;
      this.crestY[i] = minY;
    }
    this.crestTopY = minY;
  }

  /** Screen-Y clip line for objects at distance s behind a flyover crest (Infinity when unoccluded). */
  private crestClipY(s: number): number {
    if (!this.hasCrest) return Infinity;
    const n = this.crestY.length;
    if (n < 2) return Infinity;
    const t = Math.max(0, Math.min(n - 1, (s - this.crestMinS) / this.crestStep));
    const i = Math.min(n - 2, Math.floor(t));
    const f = t - i;
    const ry = this.crestRoadY[i] + (this.crestRoadY[i + 1] - this.crestRoadY[i]) * f;
    const cy = this.crestY[i] + (this.crestY[i + 1] - this.crestY[i]) * f;
    return cy < ry - 0.35 ? cy + 0.5 : Infinity;
  }

  private withCrestClip(ctx: CanvasRenderingContext2D, s: number, draw: () => void): void {
    const cy = this.crestClipY(s);
    if (cy === Infinity) { draw(); return; }
    ctx.save();
    ctx.beginPath();
    ctx.rect(-this.width, -this.height, this.width * 3, cy + this.height);
    ctx.clip();
    draw();
    ctx.restore();
  }

  private toScreen(worldX: number, s: number, elevation = 0): [number, number] {
    const z = this.scaleAt(s), d = s - this.camS;
    if (this.course === 'hills' && (this.eye > firstHairpin || s > firstHairpin)) {
      worldX += turnProfile(s).offset - this.turn.offset - this.turn.heading * (s-this.eye);
    }
    if (this.course !== 'hills' && (this.deck || s > 820)) {
      elevation += deckHeight(this.course,s) - this.deck - this.grade * (s-this.eye);
    }
    return [this.width * .5 + (worldX - this.camX - this.slope * d) * z,
      this.height * this.anchor - (d * this.pitch + elevation * this.rise) * z];
  }

  render(sim: TopDownSim, dt: number, nowMs: number, peers: Racer[] = [], touchRace = false): void {
    const ctx = this.ctx;
    if (this.route !== courses[sim.course] || this.length !== sim.roadLength) {
      this.length = sim.roadLength;
      this.route = courses[sim.course];
      prepareTerrain(sim.course);
      this.buildings = [];
      this.generateSkyline();
      this.resized = true;
    }
    this.night = dark(sim.sky);
    this.rainy = wet(sim.sky);
    this.damage = sim.damage;
    this.clock = nowMs;
    this.adapt(dt);
    const p = sim.player;
    const watchedPeer = this.replaying ? undefined : peers.find(peer => peer.number === this.spectateTarget);
    const focus = watchedPeer?.pose ?? p;
    this.course = sim.course;
    this.eye = focus.s;
    this.turn = turnProfile(this.eye);
    this.deck = deckHeight(sim.course,this.eye);
    this.grade = (deckHeight(sim.course,this.eye+1)-deckHeight(sim.course,this.eye-1))*.5;
    this.inside = focus.lateral > TD_DIVIDER_X && sections[sim.course].some(z => z.kind==='tunnel' && focus.s>=z.start && focus.s<=z.end);
    this.serviceClosed = sim.serviceRoadClosed;
    const fpv = this.cameraMode === 'fpv' && !this.replaying;
    const focusKind = focus === p ? p.kind : (watchedPeer?.kind ?? TD_PLAYER_SPECS[watchedPeer?.ride ?? 'swift'].kind);
    const focusIsBike = TD_VEHICLE_SPECS[focusKind].isTwoWheeler;
    const speedNorm = this.calm ? 1 : Math.min(1, focus.speed / 44);
    // Fit more traffic ahead at speed. Keep the car clear of the portrait control banks.
    const portrait = touchRace && this.height > this.width;
    const motion = !this.calm;
    const rush = motion ? Math.max(0, Math.min(1, (focus.speed - 23) / 22)) : 0;
    const boost = focus === p && p.boostTimer > 0;
    const snap = this.resized || Math.abs(this.camS - focus.s) > 30;
    if (snap) this.smoke.length = 0;
    const focusX = this.route.x(focus.s) + focus.lateral;
    const bend = this.route.x(focus.s + 18) - this.route.x(focus.s);

    if (fpv) {
      this.renderFirstPerson(sim, dt, nowMs, peers, touchRace, focus, watchedPeer, focusKind, focusIsBike, snap);
      this.rearView(ctx,sim,peers,focus);
      return;
    }
    {
      this.rise = .79;
      this.shade = 1;
      this.horizon = .095;
      this.pitch = .62;
      const lead = motion ? 0.022 * rush + (boost ? 0.012 : 0) - (focus.braking ? 0.006 : 0) : 0;
      this.lookAhead += (lead - this.lookAhead) * (snap || !motion ? 1 : 1 - Math.exp(-4 * dt));
      const anchor = portrait ? Math.max(.52, Math.min(.69, 1 - 174 / this.height)) : touchRace ? .67 : .73;
      this.anchor = Math.min(portrait ? .71 : .80, anchor + (portrait ? Math.min(0, this.lookAhead) : this.lookAhead));
      const sweep = motion && !boost ? this.opening ** 2 : 0;
      const finish = motion && !this.replaying && nowMs >= this.finishAt
        ? Math.sin(Math.PI * Math.min(1, (nowMs - this.finishAt) / 2400)) : 0;
      const bikeZoom = focus === p && focusIsBike ? 1.15 : 1;
      const targetZoom = bikeZoom * (1 + .27 * sweep + .22 * finish) * Math.max(1,Math.min(31 - 4 * speedNorm, this.width / 15.8, this.height / (18 + 2.5 * speedNorm)));
      this.resized=false;
      this.zoom += (targetZoom * (1 - rush * .025 - (boost && motion ? .025 : 0)) - this.zoom) * (snap ? 1 : 1 - Math.exp(-6 * dt));
      this.camS = focus.s;
      // Let the car cross the screen during a lane change. Follow it further
      // onto the service road so the controls stay clear of the vehicle.
      const offset = Math.max(-3, Math.min(3, (focus.lateral - TD_FORWARD_LANES[1]) * .65));
      const sideways = focus.speed * Math.sin(focus === p ? p.heading : focus.heading);
      const anticipate = motion ? Math.max(-1.15, Math.min(1.15, sideways * .10)) : 0;
      this.pan += (anticipate - this.pan) * (snap ? 1 : 1 - Math.exp(-6 * dt));
      const targetX = focusX - offset - (portrait ? .55 : 1.3) * sweep - 3 * finish + (touchRace ? 0 : 1.4) + bend * .07 + this.pan;
      this.camX += (targetX - this.camX) * (snap ? 1 : 1 - Math.exp(-9 * dt));

      // Align with the road under the tyres so the next turn stays visible.
      this.slope = (this.route.x(focus.s + 3) - this.route.x(focus.s - 3)) / 6;
      // Look into the corner, letting the near road rotate under the car.
      if (motion && this.course === 'hills') {
        this.slope += hairpinCurvature(this.course,focus.s+9) * Math.min(10,focus.speed*.5);
      }
      this.depth = this.height * (this.anchor - this.horizon) / (this.zoom * this.pitch);
    }
    const shake = motion && focus === p ? p.cameraShake * p.cameraShake * 4 : 0;
    const sxOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
    const syOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, sxOff * this.dpr, syOff * this.dpr);

    // 1. Warm West Pune 5:30 PM terracotta/ochre earth background
    ctx.fillStyle = this.route === courses.coast ? '#d9b882' : this.route === courses.hills ? '#5b6b45' : '#947c64';
    ctx.fillRect(-60, -60, this.width + 120, this.height + 120);

    const viewMinS = this.camS - this.depth * .53;
    const viewMaxS = this.camS + Math.max(320, this.depth * 10);
    this.buildCrestProfile(Math.max(viewMinS, this.camS - this.depth * .5), viewMaxS);
    this.drawLandscape(ctx, viewMinS, viewMaxS);

    // 2. Mula River animated water channel underneath bridge (s = 560..760m)
    if (viewMaxS > TD_MULA_START - 40 && viewMinS < TD_MULA_END + 40) {
      this.drawMulaRiver(ctx, nowMs);
    }

    // 3. Road carriageways, parallel service roads, slip-ramps, lane markings & curbs
    this.drawHighwaySurface(ctx, viewMinS, viewMaxS);

    this.drawVerge(ctx,viewMinS,viewMaxS);

    // 4. Tire skid marks
    this.drawSkidMarks(ctx, sim, viewMinS, viewMaxS);
    if (motion) this.drawTyreSmoke(ctx, sim, dt, nowMs);

    // 5. Metro Line 3 barricade squeeze (Lane 2 closure), Speed Camera lines & road stencils
    this.drawRoadHazards(ctx, viewMinS, viewMaxS, nowMs);
    this.drawRoadStencils(ctx, viewMinS, viewMaxS);

    // Darken ground/road plane for night/monsoon before sky panorama & upright terrain.
    if (this.night || this.rainy) {
      ctx.fillStyle = this.night ? '#020923ad' : '#112d494d';
      ctx.fillRect(-8, -8, this.width + 16, this.height + 16);
    }

    // Deep valley drop-off, retaining walls & mountainside beneath the ghat pass (already night/rain graded).
    this.drawPassValley(ctx, viewMinS, viewMaxS, false);

    // Blend the far end of the road smoothly into the course's golden-hour / monsoon / night panorama & mist.
    this.drawHorizon(ctx);

    // Shade upright cliffs, tunnel portals, buildings & parapets consistently with night/rain,
    // and depth-sort cliffs, guardrails, parapets, tunnel portals, streetlamps & vehicles
    // far-to-near in one unified queue so tunnel mountains and blind hairpin cliffs cleanly
    // occlude cars and structures behind them.
    this.shade = this.night ? (this.rainy ? .38 : .45) : this.rainy ? .82 : 1;
    this.drawBuildings25D(ctx, viewMinS, Math.min(viewMaxS, this.camS + this.depth * 4.5));
    const thirdTunnel = sections[sim.course].find(z => z.kind === 'tunnel');
    const queue: { s: number; clipS?: number; draw: () => void }[] = [];
    this.drawPassCliffs(ctx, viewMinS, viewMaxS, false, queue);
    this.drawTunnelApproach(ctx, sim, viewMinS, viewMaxS, false, queue);
    this.drawSections(ctx, sim, viewMinS, viewMaxS, false, queue);

    // Warm street lamps with a separate reflected pool on wet asphalt (skip inside tunnels).
    for (let s = Math.floor(viewMinS / 34) * 34; s < viewMaxS; s += 34) {
      if (this.onPass(s+12) || this.onPass(s)) continue;
      if (thirdTunnel && s >= thirdTunnel.start - 4 && s <= thirdTunnel.end + 4) continue;
      queue.push({ s, draw: () => {
        const [x,y] = this.toScreen(this.route.x(s), s);
        const z = this.scaleAt(s);
        if (this.night) {
          const r = z * 11;
          ctx.drawImage(this.lampGlow, x - r, y - r, r * 2, r * 2);
          if (this.rainy) {
            ctx.fillStyle = '#ffe09b38';
            ctx.fillRect(x-z*2.25,y,z*.56,z*10);
          }
        } else {
          ctx.fillStyle = '#05112140';
          ctx.fillRect(x-z*6,y+z*.42,z*6,z*.11);
          ctx.fillRect(x-z*6,y+z*.32,z*.72,z*.3);
        }
        ctx.fillStyle='#263241';
        ctx.fillRect(x-z*.07,y-4.2*z,z*.14,4.2*z);
        ctx.fillRect(x-2.7*z,y-4.2*z,5.4*z,z*.11);
        ctx.fillStyle=this.night?'#fff0b4':'#c4cbd0';
        for(const side of [-1,1])ctx.fillRect(x+(side*2.65-.4)*z,y-4.24*z,z*.8,z*.23);
      }});
    }
    // 7. Traffic vehicles + Player vehicle (depth-sorted together with scenery & tunnel portals)
    const blinkLit = Math.floor(nowMs / 220) % 2 === 0;
    // Ambient riders store lean and head turn opposite to the player convention.
    const minVehS = viewMinS;
    for (const a of sim.agents) {
      if (a.s < minVehS || a.s > viewMaxS || (this.onPass(a.s) && a.lateral > 0)) continue;
      // While inside a tunnel bore, hide vehicles separated by the solid tunnel walls.
      if (this.inside && thirdTunnel && a.s <= thirdTunnel.end + 2
        && (a.lateral <= TD_DIVIDER_X || a.lateral >= -TD_MEDIAN_HALF)) continue;
      const sortS = a.s - a.halfL * .45;
      queue.push({s:sortS,draw:()=>this.drawVehicle(ctx, a.kind, a.color, a.s, a.lateral, a.heading,
        a.steeringAngle, a.direction, a.braking, blinkLit ? a.blinker : 0, a.wrongSide,
        a.wheelPhase, a.helmetColor, a.jacketColor, -a.lean, -a.headYaw, false)});
    }
    for (const { number, name, pose, ride, status, kind } of peers) {
      if (!pose || pose.s < minVehS || pose.s > viewMaxS) continue;
      if (this.inside && thirdTunnel && pose.s <= thirdTunnel.end + 2
        && (pose.lateral <= TD_DIVIDER_X || pose.lateral >= -TD_MEDIAN_HALF)) continue;
      queue.push({s:pose.s - 1,draw:()=>{
        const tint = number === 0 ? '#82eefe' : DRIVER_COLORS[(number - 1) % DRIVER_COLORS.length];
        ctx.save();
        ctx.globalAlpha = number === 0 ? .33 : pose === focus || (sim.solidRivals && status === 'racing') ? 1 : .64;
        const type = kind ?? TD_PLAYER_SPECS[ride].kind;
        this.drawVehicle(ctx,type,tint,pose.s,pose.lateral,pose.heading,pose.steeringAngle,1,pose.braking,
          blinkLit && Math.abs(pose.heading) > .065 ? pose.heading > 0 ? 1 : -1 : 0,
          false,pose.wheelPhase,tint,'#1e293b',pose.lean ?? 0,0,false);
        if (this.showNames && pose.s - this.camS < 50) {
          const [x,y] = this.toScreen(this.route.x(pose.s)+pose.lateral,pose.s,TD_VEHICLE_SPECS[type].height);
          const tag = number === 0 ? 'PB' : name || 'P'+number;
          ctx.font = '700 11px system-ui';
          ctx.textAlign = 'center';
          const ty = y - 7 - this.scaleAt(pose.s)*1.2;
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#0c1b16';
          ctx.strokeText(tag,x,ty,78);
          ctx.fillStyle = tint;
          ctx.fillText(tag,x,ty,78);
        }
        ctx.restore();
      }});
    }
    if (p.s >= minVehS && p.s <= viewMaxS) queue.push({s:p.s - p.halfL * .45,draw:()=>this.drawVehicle(
      ctx,p.kind,p.paint,p.s,p.lateral,p.heading+p.spin,p.steeringAngle,1,p.braking,0,p.dipperOn,
      p.wheelPhase,'#facc15','#1e293b',p.lean,p.headYaw,true,p.bodyRoll,p.bodyPitch
    )});
    queue.sort((a,b)=>b.s-a.s);
    for(const item of queue) item.draw();
    this.shade = 1;

    if (p.draftCharge > .02 || p.boostTimer > 0) {
      const [x,y] = this.toScreen(this.route.x(p.s) + p.lateral,p.s);
      const tail=y+TD_VEHICLE_SPECS[p.kind].length*this.scaleAt(p.s)*.33;
      const boosting=p.boostTimer>0;
      const progress=boosting?Math.min(1,p.boostTimer/5.2):Math.min(1,p.draftCharge/.7);
      ctx.save();
      ctx.translate(x,tail);
      if(boosting){
        const streak=ctx.createLinearGradient(0,0,0,this.zoom*3);
        streak.addColorStop(0,'#82fffbee');streak.addColorStop(1,'#13c4ff00');
        ctx.fillStyle=streak;
        for(const side of [-1,1])ctx.fillRect(side*this.zoom*.52-2,0,4,this.zoom*3);
      }
      ctx.fillStyle='#071625';ctx.fillRect(-23,5,46,7);
      ctx.fillStyle=boosting?'#64ffef':progress>=1?'#aaff69':'#ffcb47';
      ctx.fillRect(-21,7,42*progress,3);
      ctx.restore();
    }

    // 7b. Minimal impact sparks
    this.drawSparks(ctx, sim, motion, -Infinity);

    // 8. Overhead structures: Pune Metro Line 3 Viaduct, NH-48 Devanagari Gantries, Radha Chowk Interchange
    this.drawOverheadStructures(ctx, viewMinS, Math.min(viewMaxS, this.camS + this.depth * 4.8));

    if (this.inside) this.drawTunnelLining(ctx);

    // In compact views the HUD can hide the next vehicle until late in a pass.
    if(touchRace && !p.reverse && p.speed>10){
      const top = portrait ? 94 : 82;
      let closest=1.65;
      let threat:TDAgent|undefined;
      for(const a of sim.agents){
        if(Math.abs(a.lateral-p.lateral)>p.halfW+a.halfW+.2)continue;
        const closing=p.speed-a.direction*a.speed;
        const gap=a.s-p.s-p.halfL-a.halfL;
        if(closing>4 && gap>0 && gap<closest*closing){
          closest=gap/closing;
          threat=a;
        }
      }
      if(threat){
        const [x,y]=this.toScreen(this.route.x(threat.s)+threat.lateral,threat.s);
        if(y+threat.halfL*this.zoom<top+10){
          ctx.save();
          ctx.translate(Math.max(16,Math.min(this.width-16,x)),top);
          ctx.lineJoin='round';
          ctx.beginPath();ctx.moveTo(-9,6);ctx.lineTo(0,0);ctx.lineTo(9,6);
          ctx.lineWidth=7;ctx.strokeStyle='#121c28';ctx.stroke();
          ctx.lineWidth=4;ctx.strokeStyle=closest<1?'#ff6956':'#ffd144';ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 10. Subtle 5:30 PM West Pune golden-hour sunlight wash
    if (this.rainy && !this.inside) {
      const count = Math.min(this.budget < 1.1 ? 160 : 440, Math.round(this.width * this.height / 1900));
      const phase = nowMs * (this.reducedMotion.matches ? 0.55 : 1);
      ctx.strokeStyle = this.night ? '#b3e2ff63' : '#d2edff80';
      ctx.lineWidth = .9;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const y = (i * 431.75 + phase * (.57 + i % 5 * .07)) % (this.height + 44) - 22;
        const x = (i * 181.37 + this.width - y * .19) % this.width;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 3, y + 10 + rush * 9);
      }
      ctx.stroke();
    }
    ctx.fillStyle = this.night ? '#05103842' : this.rainy ? '#99b7cf26' : this.sunGrad!;
    ctx.fillRect(-60, -60, this.width + 120, this.height + 120);

    this.rearView(ctx,sim,peers,focus);
    ctx.restore();

  }

  private drawSparks(ctx: CanvasRenderingContext2D, sim: TopDownSim, motion: boolean, minS: number): void {
    if (sim.sparks.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < sim.sparks.length; i++) {
        const sp = sim.sparks[i];
        if (sp.s < minS) continue;
        const alpha = Math.max(0, 1 - sp.life / sp.maxLife);
        const [x, y] = this.toScreen(this.route.x(sp.s) + sp.lat, sp.s);
        if (sp.shard) {
          const t=sp.life/sp.maxLife, z=this.scaleAt(sp.s);
          const height=motion ? Math.abs(Math.sin(t*8))*(1-t)*z*.88 : 0;
          ctx.save();
          ctx.globalAlpha=Math.min(1,alpha*4);
          ctx.translate(x,y);
          ctx.fillStyle='#10152180';
          ctx.fillRect(-.15*z,-.06*z,.32*z,.12*z);
          ctx.translate(0,-height);
          if(motion)ctx.rotate(t*13+i);
          ctx.scale(z,z);
          ctx.fillStyle=sp.shard==='glass'?'#bcecff':sp.shard==='trim'?'#191d29':sim.player.paint;
          ctx.beginPath();ctx.moveTo(-.16,-.07);ctx.lineTo(.13,-.035);ctx.lineTo(.075,.09);ctx.lineTo(-.12,.055);ctx.fill();
          ctx.restore();
          continue;
        }
        const [tx, ty] = this.toScreen(this.route.x(sp.s - sp.vs * 0.03) + sp.lat - sp.vlat * 0.03, sp.s - sp.vs * 0.03);
        ctx.strokeStyle = `rgba(255, 214, 102, ${(alpha * 0.9).toFixed(2)})`;
        ctx.lineWidth = Math.max(1.2, 0.1 * Math.min(this.zoom, this.scaleAt(sp.s)));
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** Driver's-eye pass. The camera is a pinhole at eye height on the vehicle,
   * looking along its heading, so the road and traffic keep true proportions. */
  private renderFirstPerson(sim: TopDownSim, dt: number, nowMs: number, peers: Racer[], touchRace: boolean,
    focus: Pose, watched: Racer | undefined, focusKind: TDVehicleKind, focusIsBike: boolean, snap: boolean): void {
    const ctx = this.ctx, p = sim.player, w = this.width, h = this.height;
    const own = focus === p, motion = !this.calm, portrait = h > w;
    const rush = motion ? Math.max(0, Math.min(1, (focus.speed - 23) / 22)) : 0;
    const boost = own && p.boostTimer > 0;
    const eyeH = focusIsBike ? 1.3 : FP_EYE[focusKind] ?? 1.14;
    const targetF = Math.max(.62 * w, .6 * h) * (1 - rush * .05 - (boost && motion ? .05 : 0));
    this.focal += (targetF - this.focal) * (snap ? 1 : 1 - Math.exp(-6 * dt));
    const reach = 4;
    this.rise = 1;
    this.depth = reach;
    this.zoom = this.focal / reach;
    this.pitch = eyeH / reach;
    const dive = motion && own ? p.bodyPitch : 0;
    this.horizon = (portrait ? .37 : touchRace ? .4 : .42) - dive * .01;
    this.anchor = this.horizon + eyeH * this.zoom / h;
    const eyeS = focus.s + (focusIsBike ? .2 : .1);
    this.camS = eyeS + reach;
    const tangent = (this.route.x(eyeS + 5) - this.route.x(eyeS - 3)) / 8;
    const yaw = own ? p.heading + p.spin * .5 : focus.heading;
    const aim = tangent + Math.tan(Math.max(-.55, Math.min(.55, yaw))) +
      (motion ? hairpinCurvature(this.course, eyeS+7) * Math.min(7,focus.speed*.35) : 0);
    this.fpYaw += (aim - this.fpYaw) * (snap ? 1 : 1 - Math.exp(-14 * dt));
    this.slope = this.fpYaw;
    const seat = focusIsBike ? 0 : .36;
    const eyeX = this.route.x(eyeS) + focus.lateral + seat;
    this.camX = eyeX + this.slope * reach;
    this.pan = 0;
    this.lookAhead = 0;
    this.resized = false;
    this.shade = this.night ? (this.rainy ? .3 : .36) : this.rainy ? .8 : 1;
    const lean = own ? p.lean : focus.lean ?? 0;
    const roll = !motion ? 0 : focusIsBike ? -lean * .5 : own ? -p.bodyRoll * .012 : 0;
    const shake = motion && own ? p.cameraShake * p.cameraShake * 4 : 0;
    const sxOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
    const syOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
    const hy = h * this.horizon, M = Math.max(w, h) * .45;
    const minS = eyeS + 1.06, nearS = eyeS + 1.12, maxS = eyeS + 480;
    const T = (c: string) => this.T(c);
    const city = this.route === courses.city, coast = this.route === courses.coast;
    const tunnel = sections[sim.course].find(z => z.kind === 'tunnel');
    const enclosed = (s: number) => !!tunnel && s >= tunnel.start && s <= tunnel.end;
    const onHighway = focus.lateral > TD_DIVIDER_X;

    this.buildCrestProfile(minS, maxS);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, sxOff * this.dpr, syOff * this.dpr);
    if (roll) { ctx.translate(w / 2, hy); ctx.rotate(roll); ctx.translate(-w / 2, -hy); }

    this.drawSkyFP(ctx, M);
    ctx.fillStyle = coast ? '#d9b882' : this.route === courses.hills ? '#5b6b45' : '#947c64';
    ctx.fillRect(-M, hy, w + 2 * M, h - hy + M);
    this.drawLandscape(ctx, minS, maxS, 'flat');
    const skyMinS = this.inside && tunnel ? Math.max(minS, tunnel.end) : minS;
    this.drawLandscape(ctx, skyMinS, maxS, 'upright');
    if (maxS > TD_MULA_START - 40 && minS < TD_MULA_END + 40) this.drawMulaRiver(ctx, nowMs);

    // Draw horizon haze BEFORE elevated flyover roads so it never paints a fog bar across an uphill deck.
    const drawHaze = () => {
      const haze = ctx.createLinearGradient(0, hy - 3, 0, hy + h * .06);
      haze.addColorStop(0, this.night ? '#27325acc' : this.rainy ? '#a3b3bacc' : this.route === courses.hills ? '#9db3a4cc' : city ? '#c9bfb0cc' : '#cfd9d0cc');
      haze.addColorStop(1, this.night ? '#27325a00' : '#c9c3b600');
      ctx.fillStyle = haze;
      ctx.fillRect(-M, hy - 3, w + 2 * M, h * .06 + 3);
    };
    const elevatedAboveHorizon = this.hasCrest || this.crestTopY < hy + 2;
    if (elevatedAboveHorizon) drawHaze();

    this.drawHighwaySurface(ctx, minS, maxS, false);
    this.drawMarkingsFP(ctx, minS, Math.min(maxS, eyeS + 300));
    this.drawSkidMarks(ctx, sim, minS, maxS);
    if (maxS > TD_METRO_WORK_START && minS < TD_METRO_WORK_END) {
      this.drawRibbon(ctx, Math.max(minS, TD_METRO_WORK_START + 22), TD_METRO_WORK_END,
        TD_FORWARD_LANES[2] - 1.78, -TD_MEDIAN_HALF - 0.2, 'rgba(30, 64, 175, 0.35)', 12);
    }
    if (maxS > TD_SPEED_CAM_S && minS < TD_SPEED_CAM_S) {
      this.drawRibbon(ctx, TD_SPEED_CAM_S - 0.5, TD_SPEED_CAM_S + 0.5, TD_FORWARD_LANES[0] - 1.8, -TD_MEDIAN_HALF - 0.2, '#f8fafc', 2);
    }
    // Shade the tunnel roadway and draw its floor edge reflector strips before vehicles so tires sit on top.
    if (tunnel && tunnel.end > minS && tunnel.start < maxS) {
      const ta = Math.max(minS, tunnel.start), tb = Math.min(maxS, tunnel.end);
      const tLeft = TD_MAIN_LEFT_EDGE + tunnel.inset;
      this.drawRibbon(ctx, ta, tb, tLeft, -TD_MEDIAN_HALF, 'rgba(6, 15, 28, 0.34)', 6);
      for (let s = Math.ceil(ta / 10) * 10; s < tb; s += 10) {
        const a = Math.max(ta, s), b = Math.min(tb, s + 5);
        if (b <= a) continue;
        this.drawRibbon(ctx, a, b, tLeft, tLeft + .14, '#ffd267', 5);
        this.drawRibbon(ctx, a, b, -TD_MEDIAN_HALF - .14, -TD_MEDIAN_HALF, '#9decff', 5);
      }
    }
    this.drawStencilsFP(ctx, eyeS, eyeH, Math.min(maxS, eyeS + 170));

    // Darken the ground only. Upright scenery is toned through its paint so the sky keeps its colour.
    if (this.night || this.rainy) {
      const groundTint = this.night ? '#020923ad' : '#112d494d';
      ctx.fillStyle = groundTint;
      ctx.fillRect(-M, hy, w + 2 * M, h - hy + M);
      if (this.crestTopY < hy) {
        this.drawRibbon(ctx, minS, maxS, TD_SERVICE_OUTER, -TD_SERVICE_OUTER, groundTint, 6);
      }
    }
    if (!elevatedAboveHorizon) drawHaze();

    if (this.night) {
      // Street-lamp pools, then our own beams.
      for (let s = Math.ceil((eyeS + 7) / 34) * 34; s < eyeS + 230; s += 34) {
        if (this.onPass(s)) continue;
        if (enclosed(s) || (this.inside && tunnel && s <= tunnel.end)) continue;
        if (this.crestClipY(s) < Infinity) continue;
        const z = this.scaleAt(s);
        const r = z * 8;
        const sy = Math.min(1, eyeH / (s - eyeS)) * 1.6;
        for (const side of [-1, 1]) {
          const [x, y] = this.toScreen(this.route.x(s) + side * 3.2, s);
          ctx.drawImage(this.lampGlow, x - r, y - r * sy, r * 2, r * 2 * sy);
        }
      }
      const throwM = own && p.dipperOn ? 85 : 48, oneEyed = own && this.damage >= .45;
      const yN = this.toScreen(0, eyeS + 2.4)[1], yF = this.toScreen(0, eyeS + throwM)[1];
      const beam = ctx.createLinearGradient(0, yN, 0, yF);
      beam.addColorStop(0, 'rgba(255,238,196,.34)');
      beam.addColorStop(.55, 'rgba(255,238,196,.17)');
      beam.addColorStop(1, 'rgba(255,238,196,0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = beam;
      ctx.beginPath();
      const edge: [number, number][] = [];
      for (let d = 2.4; d <= throwM; d += 3.8) {
        const at = eyeS + d;
        const cy = this.crestClipY(at);
        const z = this.scaleAt(at), y = Math.min(cy, this.toScreen(0, at)[1]);
        const half = 1.5 + 4.6 * d / throwM, mid = w / 2 - seat * z;
        edge.push([mid + half * z, y]);
        const lx = mid - (oneEyed ? half * .25 : half) * z;
        if (d === 2.4) ctx.moveTo(lx, y); else ctx.lineTo(lx, y);
        if (cy < Infinity) break;
      }
      for (let i = edge.length - 1; i >= 0; i--) ctx.lineTo(edge[i][0], edge[i][1]);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    this.drawBuildings25D(ctx, skyMinS, maxS);
    this.drawStructuresFP(ctx, skyMinS, maxS);
    this.drawPassValley(ctx, minS, maxS, true);

    // Everything standing on the road (including tunnel walls, flyover parapets, barriers,
    // inside hairpin cliffs, tunnel approach cuttings, and traffic) is painted far to near
    // in one depth-sorted queue and clipped against any flyover crest.
    const queue: { s: number; clipS?: number; draw: () => void }[] = [];
    const tiles = this.treeTiles();
    const lamp = this.night ? '#fff0b4' : T('#c4cbd0');
    const inSectionZone = (s: number) => sections[sim.course].some(z => s > z.start - 55 && s < z.end + 55);

    // Push depth-sorted tunnel bores, flyover/hairpin parapets, portals, cliffs, and incident cones into queue.
    this.enqueueSectionsFP(ctx, sim, minS, maxS, onHighway, queue);
    this.drawPassCliffs(ctx, minS, maxS, true, queue);
    this.drawTunnelApproach(ctx, sim, minS, maxS, true, queue);

    for (let s = Math.ceil(minS / 2) * 2; s <= eyeS + 270; s += 2) {
      if (this.onPass(s)) continue;
      if (enclosed(s) || (this.inside && tunnel && s <= tunnel.end)) continue;
      if (tunnel && s >= tunnel.start - 4 && s <= tunnel.end + 4) continue;
      const far = s - eyeS > 130;
      if (far && s % 4) continue;
      const seed = Math.abs(Math.imul(s, 1597334677));
      queue.push({ s, draw: () => {
        const z = this.scaleAt(s);
        const [x, y] = this.toScreen(this.route.x(s), s);
        // Keep median shrubs strictly inside the planter width and seated above ground level.
        const span = (1.32 + seed % 10 / 36) * z;
        ctx.drawImage(tiles[seed % 3], x - span * .5 + ((seed >> 3) % 5 - 2) * .04 * z, y - span * .94, span, span);
        const inTunnelApproach = !!tunnel && s >= tunnel.start - 54 && s <= tunnel.end + 4;
        if (!inTunnelApproach && s % 4 === 0 && (!far || s % 8 === 0) && (s < TD_MULA_START - 12 || s > TD_MULA_END + 12)) {
          for (const sign of [-1, 1]) {
            if (coast && sign < 0) continue;
            if (city && sign > 0 && s > 960 && s < 2260) continue;
            const tx = x + sign * (25.7 + seed % 9 * .28) * z, r = z * (2.5 + seed % 17 * .1);
            if (tx + r < 0 || tx - r > w) continue;
            ctx.fillStyle = T('#4a3828');
            ctx.fillRect(tx - .2 * z, y - 3.4 * z, .4 * z, 3.4 * z);
            ctx.drawImage(tiles[(seed + sign + 1) % 3], tx - r, y - 3 * z - r * 1.5, 2 * r, 2 * r);
          }
        }
        if (!inTunnelApproach && coast && s % 14 === 0) this.drawPalm(ctx, x - 24 * z, y, z);
      } });
    }
    for (let s = Math.ceil(minS / 34) * 34; s < maxS - 60; s += 34) {
      if (this.onPass(s)) continue;
      if (enclosed(s) || (this.inside && tunnel && s <= tunnel.end)) continue;
      if (tunnel && s >= tunnel.start - 6 && s <= tunnel.end + 6) continue;
      queue.push({ s, draw: () => {
        const z = this.scaleAt(s);
        const [x, y] = this.toScreen(this.route.x(s), s);
        ctx.fillStyle = T('#39434f');
        ctx.fillRect(x - z * .09, y - 8.6 * z, z * .18, 8.6 * z);
        ctx.fillRect(x - 2.9 * z, y - 8.6 * z, 5.8 * z, z * .13);
        ctx.fillStyle = lamp;
        for (const side of [-1, 1]) {
          ctx.fillRect(x + (side * 2.75 - .5) * z, y - 8.62 * z, z, z * .22);
          if (this.night && z > 1.6) {
            const lx = x + side * 2.75 * z, ly = y - 8.5 * z, r = z * 2.4;
            const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
            g.addColorStop(0, 'rgba(255,222,150,.75)');
            g.addColorStop(1, 'rgba(255,200,110,0)');
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = g;
            ctx.fillRect(lx - r, ly - r, r * 2, r * 2);
            ctx.restore();
          }
        }
      } });
    }
    // Concrete barrier between the highway and the service road, open at slip ramps and replaced by section parapets.
    const face = eyeX > this.route.x(eyeS) + TD_DIVIDER_X ? .32 : -.32;
    for (let seg = Math.floor(minS / 6) * 6; seg < eyeS + 190; seg += 6) {
      if (enclosed(seg) || (this.inside && tunnel && seg <= tunnel.end + 4)) continue;
      if (inSectionZone(seg + 3) || (!this.serviceClosed && TD_SERVICE_MERGES.some(z => seg + 6 > z.start && seg < z.end))) continue;
      queue.push({ s: seg + 3, clipS: Math.max(seg, minS), draw: () => {
        const a = Math.max(seg, minS);
        this.drawRibbon(ctx, a, seg + 6, TD_DIVIDER_X - .32, TD_DIVIDER_X + .32, T('#eeebe2'), 6, .85);
        this.drawWall(ctx, a, seg + 6, TD_DIVIDER_X + face, 0, .85, T('#cdc8bb'));
        this.drawWall(ctx, a, seg + 6, TD_DIVIDER_X + face, 0, .12, T('#3a3d42'));
      } });
    }
    // Work-zone cones and barricades.
    if (maxS > TD_METRO_WORK_START && minS < TD_METRO_WORK_END) {
      const lane2Left = TD_FORWARD_LANES[2] - 1.78;
      for (let s = TD_METRO_WORK_START; s <= TD_METRO_WORK_END; s += 8) {
        if (s < nearS || s > eyeS + 260) continue;
        const taper = Math.min(1, (s - TD_METRO_WORK_START) / 26);
        const lat = -TD_MEDIAN_HALF - 0.35 + taper * (lane2Left + TD_MEDIAN_HALF + 0.35);
        queue.push({ s, draw: () => {
          const z = this.scaleAt(s);
          const [x, y] = this.toScreen(this.route.x(s) + lat, s);
          ctx.fillStyle = T('#22262c');
          ctx.fillRect(x - .26 * z, y - .05 * z, .52 * z, .07 * z);
          ctx.fillStyle = T('#f97316');
          ctx.beginPath(); ctx.moveTo(x - .2 * z, y - .04 * z); ctx.lineTo(x - .04 * z, y - .78 * z);
          ctx.lineTo(x + .04 * z, y - .78 * z); ctx.lineTo(x + .2 * z, y - .04 * z); ctx.fill();
          ctx.fillStyle = T('#f8fafc');
          ctx.fillRect(x - .12 * z, y - .5 * z, .24 * z, .14 * z);
        } });
      }
      for (const bs of [TD_METRO_WORK_START + 30, TD_METRO_WORK_START + 75, TD_METRO_WORK_START + 125]) {
        if (bs < nearS || bs > maxS - 60) continue;
        queue.push({ s: bs, draw: () => {
          const z = this.scaleAt(bs);
          const [x, y] = this.toScreen(this.route.x(bs) + TD_FORWARD_LANES[2], bs);
          ctx.fillStyle = T('#2b3038');
          for (const side of [-1, 1]) ctx.fillRect(x + side * 1.2 * z - .06 * z, y - .3 * z, .12 * z, .3 * z);
          ctx.fillStyle = T('#1d4ed8');
          ctx.fillRect(x - 1.4 * z, y - 1.25 * z, 2.8 * z, .98 * z);
          ctx.fillStyle = T('#ec4899');
          ctx.fillRect(x - 1.4 * z, y - 1.25 * z, 2.8 * z, .26 * z);
          ctx.fillStyle = T('#f8fafc');
          ctx.fillRect(x - 1.25 * z, y - .78 * z, 2.5 * z, .16 * z);
        } });
      }
    }
    if (TD_SPEED_CAM_S > nearS && TD_SPEED_CAM_S < maxS - 60) {
      queue.push({ s: TD_SPEED_CAM_S, draw: () => {
        const z = this.scaleAt(TD_SPEED_CAM_S);
        const [x, y] = this.toScreen(this.route.x(TD_SPEED_CAM_S) + TD_MAIN_LEFT_EDGE + .5, TD_SPEED_CAM_S);
        ctx.fillStyle = T('#5b6672');
        ctx.fillRect(x - .08 * z, y - 5.4 * z, .16 * z, 5.4 * z);
        ctx.fillRect(x, y - 5.4 * z, 3.4 * z, .14 * z);
        ctx.fillStyle = T('#e8edf1');
        ctx.fillRect(x + 2.7 * z, y - 5.3 * z, .9 * z, .55 * z);
        ctx.fillStyle = Math.floor(nowMs / 450) % 2 === 0 ? '#ef4444' : '#7f1d1d';
        ctx.beginPath(); ctx.arc(x + 3.15 * z, y - 5.02 * z, Math.max(1.5, .14 * z), 0, Math.PI * 2); ctx.fill();
      } });
    }
    for (const g of this.gantries()) {
      if ((this.inside && tunnel && g.s <= tunnel.end) || enclosed(g.s) || g.s < nearS + 1 || g.s > maxS - 40) continue;
      queue.push({ s: g.s, draw: () => {
        const z = this.scaleAt(g.s), cx = this.route.x(g.s);
        const [lx, gy] = this.toScreen(cx + TD_MAIN_LEFT_EDGE - .6, g.s);
        const [rx] = this.toScreen(cx - TD_MEDIAN_HALF + .6, g.s);
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, (g.s - eyeS - 2) / 5));
        ctx.fillStyle = T('#657280');
        for (const x of [lx, rx]) ctx.fillRect(x - .16 * z, gy - 7.6 * z, .32 * z, 7.6 * z);
        ctx.fillRect(lx, gy - 7.6 * z, rx - lx, .22 * z);
        ctx.fillRect(lx, gy - 6.1 * z, rx - lx, .22 * z);
        const bx = lx + (rx - lx) * .09, bw = (rx - lx) * .82, by = gy - 8 * z, bh = 2.3 * z;
        ctx.fillStyle = T(g.bg ?? '#0c6639');
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = T('#f8fafc');
        ctx.lineWidth = Math.max(1, .07 * z);
        ctx.strokeRect(bx + .12 * z, by + .12 * z, bw - .24 * z, bh - .24 * z);
        if (z > 5) {
          ctx.fillStyle = T('#ffffff');
          ctx.font = `700 ${(z * .78).toFixed(1)}px Inter, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(g.label, bx + bw / 2, by + bh / 2, bw - .6 * z);
        }
        ctx.restore();
      } });
    }

    const blinkLit = Math.floor(nowMs / 220) % 2 === 0;
    const vehicle = (kind: TDVehicleKind, color: string, s: number, lateral: number, heading: number, direction: 1 | -1,
      braking: boolean, blinker: number, helmet: string, jacket: string, tilt: number, beam: boolean,
      alpha = 1, tag = '') => {
      const spec = TD_VEHICLE_SPECS[kind], hl = spec.length / 2;
      if (s + hl < nearS + .3 || s - hl > maxS - 40 || (spec.isTwoWheeler && s < nearS)) return;
      // Cull vehicles separated from the camera by solid concrete tunnel walls.
      const inBoreLat = lateral > TD_DIVIDER_X && lateral < -TD_MEDIAN_HALF;
      if (tunnel) {
        if (this.inside && !inBoreLat && s - hl <= tunnel.end + 3) return;
        const alongsideTunnel = s + hl >= tunnel.start - 1 && s - hl <= tunnel.end + 1;
        if (!onHighway && alongsideTunnel && lateral > TD_DIVIDER_X) return;
      }
      // Vehicles outside the tunnel walls while approaching draw behind the matching tunnel slice.
      // Otherwise sort near the vehicle's rear bumper so roadside railings, median shrubs, and
      // trees alongside the vehicle never paint over the vehicle body.
      const outsideAlongTunnel = !this.inside && onHighway && !!tunnel && !inBoreLat
        && s + hl >= tunnel.start - 1 && s - hl <= tunnel.end + 1;
      const sortS = outsideAlongTunnel ? s + 6 : s - hl * .85;
      const vehInTunnel = !!tunnel && inBoreLat && s >= tunnel.start && s <= tunnel.end;
      queue.push({ s: sortS, clipS: Math.max(nearS, s - hl), draw: () => {
        const tanH = Math.tan(Math.max(-.5, Math.min(.5, heading)));
        const P: Project = (a, b, up) => {
          const at = Math.max(s + a, nearS);
          return this.toScreen(this.route.x(at) + lateral + b + (at - s) * tanH, at, up);
        };
        const px = this.scaleAt(Math.max(s - hl, nearS));
        const c0 = P(-hl, 0, 0)[0], c1 = P(hl, 0, 0)[0], pad = px * (spec.width + 1);
        if (Math.max(c0, c1) < -pad || Math.min(c0, c1) > w + pad) return;
        const baseShade = vehInTunnel ? Math.min(this.shade, .78) : this.shade;
        const lit = this.night || vehInTunnel ? Math.min(1, baseShade + .45 * Math.max(0, 1 - (s - eyeS) / 44)) : baseShade;
        const facing = direction === -1;
        ctx.globalAlpha = alpha;
        drawTraffic(ctx, P, px, { kind, spec, color, facing, braking, blinker: facing ? -blinker : blinker,
          night: this.night || vehInTunnel, wet: this.rainy && !vehInTunnel, beam, shade: lit, helmet, jacket, lean: facing ? -tilt : tilt });
        if (this.showNames && tag && s - eyeS < 70) {
          const [tx, ty] = P(0, 0, spec.height + .4);
          ctx.font = '700 12px system-ui';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#0c1b16';
          ctx.strokeText(tag, tx, ty, 90);
          ctx.fillStyle = color;
          ctx.fillText(tag, tx, ty, 90);
        }
        ctx.globalAlpha = 1;
      } });
    };
    for (const a of sim.agents) {
      if (this.onPass(a.s) && a.lateral > 0) continue;
      vehicle(a.kind, a.color, a.s, a.lateral, a.heading, a.direction, a.braking, blinkLit ? a.blinker : 0,
        a.helmetColor, a.jacketColor, -a.lean, a.wrongSide);
    }
    for (const { number, name, pose, ride, status, kind } of peers) {
      if (!pose || pose === focus) continue;
      const tint = number === 0 ? '#82eefe' : DRIVER_COLORS[(number - 1) % DRIVER_COLORS.length];
      const type = kind ?? TD_PLAYER_SPECS[ride].kind;
      vehicle(type, tint, pose.s, pose.lateral, pose.heading, 1, pose.braking,
        blinkLit && Math.abs(pose.heading) > .065 ? pose.heading > 0 ? 1 : -1 : 0, tint, '#1e293b', pose.lean ?? 0, false,
        number === 0 ? .33 : sim.solidRivals && status === 'racing' ? 1 : .64, number === 0 ? 'PB' : name || 'P' + number);
    }
    if (!own) {
      vehicle(p.kind, p.paint, p.s, p.lateral, p.heading + p.spin, 1, p.braking, 0, '#facc15', '#1e293b', p.lean, p.dipperOn);
    }
    queue.sort((a, b) => b.s - a.s);
    for (const item of queue) this.withCrestClip(ctx, item.clipS ?? item.s, item.draw);

    this.drawSparks(ctx, sim, motion, minS + 1.5);

    // Slipstream rush: streaks pull away from the vanishing point.
    if (boost && motion) {
      const vx = w / 2, n = 18, t = nowMs * .0034;
      ctx.strokeStyle = 'rgba(130,255,251,.3)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = i * 2.399 + .4, k = (t + i * .37) % 1;
        const r0 = Math.max(w, h) * (.22 + k * .5), r1 = r0 * 1.22;
        ctx.moveTo(vx + Math.cos(a) * r0, hy + Math.sin(a) * r0 * .7);
        ctx.lineTo(vx + Math.cos(a) * r1, hy + Math.sin(a) * r1 * .7);
      }
      ctx.stroke();
    }

    if (this.rainy && !this.inside) {
      const count = Math.min(this.budget < 1.1 ? 160 : 440, Math.round(w * h / 1900));
      const phase = nowMs * (this.reducedMotion.matches ? 0.55 : 1);
      ctx.strokeStyle = this.night ? '#b3e2ff63' : '#d2edff80';
      ctx.lineWidth = .9;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const y = (i * 431.75 + phase * (.57 + i % 5 * .07)) % (h + 44) - 22;
        const x = (i * 181.37 + w - y * .19) % w;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 3, y + 10 + rush * 9);
      }
      ctx.stroke();
    }
    if (this.night || this.rainy) ctx.fillStyle = this.night ? '#05103830' : '#99b7cf26';
    else {
      const sun = ctx.createLinearGradient(w, 0, 0, h);
      sun.addColorStop(0, 'rgba(255, 198, 122, 0.14)');
      sun.addColorStop(0.55, 'rgba(255, 210, 150, 0.03)');
      sun.addColorStop(1, 'rgba(20, 28, 38, 0.1)');
      ctx.fillStyle = sun;
    }
    ctx.fillRect(-M, -M, w + 2 * M, h + 2 * M);
    ctx.restore();

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, sxOff * this.dpr * .4, syOff * this.dpr * .4);
    const boosting = own && p.boostTimer > 0;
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
      night: this.night,
      wet: this.rainy,
      damage: own ? this.damage : 0,
      now: nowMs,
      touch: touchRace,
      motion,
      shade: this.shade,
      nav: Math.max(0, (this.length - focus.s) / 1000).toFixed(1) + ' km',
    };
    if (focusIsBike) drawBikeCockpit(ctx, w, h, state);
    else drawCarCockpit(ctx, w, h, state);
    ctx.restore();
  }

  private rearView(ctx:CanvasRenderingContext2D,sim:TopDownSim,peers:Racer[],focus:Pose) {
    if (!this.showMirror || this.replaying) return;
    const items:MirrorItem[]=[];
    const add = (kind:TDVehicleKind,color:string,s:number,lateral:number,rival:boolean) => {
      const d=focus.s-s;
      if (d<1.5 || d>95 || (lateral<TD_DIVIDER_X)!==(focus.lateral<TD_DIVIDER_X)) return;
      const spec=TD_VEHICLE_SPECS[kind];
      items.push({x:lateral-focus.lateral,d,w:spec.width,h:spec.height,color,lamps:this.night||this.inside,rival});
    };
    for (const a of sim.agents) if (a.direction===1) add(a.kind,a.color,a.s,a.lateral,false);
    for (const r of peers) if (r.pose && r.number && r.status==='racing')
      add(r.kind??TD_PLAYER_SPECS[r.ride].kind,DRIVER_COLORS[(r.number-1)%DRIVER_COLORS.length],r.pose.s,r.pose.lateral,true);
    ctx.save();
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
    drawMirror(ctx,this.width,this.height,items,this.night||this.inside,this.rainy,this.compactHud);
    ctx.restore();
  }

  private T(color: string): string {
    return this.shade > .99 ? color : tone(color, this.shade);
  }

  private treeTiles(): HTMLCanvasElement[] {
    if (this.shade > .99) return this.trees;
    const key = Math.round(this.shade * 20);
    let set = this.dimTrees.get(key);
    if (!set) {
      set = this.trees.map(src => {
        const tile = document.createElement('canvas');
        tile.width = src.width;
        tile.height = src.height;
        const g = tile.getContext('2d')!;
        g.drawImage(src, 0, 0);
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = `rgba(3,9,28,${(1 - this.shade).toFixed(2)})`;
        g.fillRect(0, 0, tile.width, tile.height);
        return tile;
      });
      this.dimTrees.set(key, set);
    }
    return set;
  }

  private drawSkyFP(ctx: CanvasRenderingContext2D, M: number): void {
    const w = this.width, hy = this.height * this.horizon;
    const heading = this.slope + (this.course === 'hills' ? this.turn.heading : 0);
    const wide = w + 2 * M;
    const pan = heading * w * 0.72;
    const scaleH = this.course === 'hills' ? Math.max(this.height * 1.18, w * 0.58) : Math.max(hy * 2.15, this.height * 0.88);
    const horizonAnchor = this.course === 'hills' ? hy + this.height * 0.06 : hy + 2;
    ctx.save();
    ctx.translate(-M, 0);
    drawPanorama(ctx, this.course, wide, this.height, pan + M, horizonAnchor, scaleH, this.night, this.rainy);
    ctx.restore();
    if (this.night && !this.rainy) {
      const wrap = (x: number, room: number) => ((x % (wide + room)) + wide + room) % (wide + room) - M - room / 2;
      ctx.fillStyle = '#e8eeff96';
      for (let i = 0; i < 60; i++) {
        ctx.fillRect(wrap(i * 197.3 - pan * .55, 0), hy * (.04 + (i * .618034 % 1) * .68), i % 9 ? 1.2 : 2, i % 9 ? 1.2 : 2);
      }
      const sx = wrap(w * .7 + M - pan * .55, 300), sy = hy * .36, sr = Math.min(w, this.height) * .03;
      const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 5);
      halo.addColorStop(0, 'rgba(214,224,255,.28)');
      halo.addColorStop(1, 'rgba(214,224,255,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(sx - sr * 5, sy - sr * 5, sr * 10, sr * 10);
      ctx.fillStyle = '#eeeaff';
      ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    }
  }

  private drawMarkingsFP(ctx: CanvasRenderingContext2D, s0: number, s1: number): void {
    const quad = (a: number, b: number, lat: number, half: number) => {
      const cA = this.crestClipY(a), cB = this.crestClipY(b);
      if (cA < Infinity && cB < Infinity) return;
      const xa = this.route.x(a), xb = this.route.x(b);
      const k = Math.max(half, .6 / this.scaleAt(a)), j = Math.max(half, .6 / this.scaleAt(b));
      const [x1, y1] = this.toScreen(xa + lat - k, a), [x2] = this.toScreen(xa + lat + k, a);
      const [x3, rawY3] = this.toScreen(xb + lat + j, b), [x4] = this.toScreen(xb + lat - j, b);
      const y3 = Math.min(rawY3, cB);
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y1); ctx.lineTo(x3, y3); ctx.lineTo(x4, y3); ctx.closePath();
    };
    const lanes = [-TD_MEDIAN_HALF - TD_LANE_WIDTH, -TD_MEDIAN_HALF - 2 * TD_LANE_WIDTH,
      TD_MEDIAN_HALF + TD_LANE_WIDTH, TD_MEDIAN_HALF + 2 * TD_LANE_WIDTH];
    ctx.fillStyle = '#eceee6d6';
    ctx.beginPath();
    for (let s = Math.floor(s0 / 10) * 10; s < s1; s += 10) {
      const a = Math.max(s, s0), b = s + 3.8;
      if (b <= a) continue;
      for (const lx of lanes) quad(a, b, this.laneMark(lx,a), .08);
      if (a < TD_MULA_START - 16 || a > TD_MULA_END + 16) quad(a, b, TD_SERVICE_CENTER, .07);
    }
    ctx.fill();
    ctx.fillStyle = '#1b1d20';
    ctx.beginPath();
    for (let s = Math.floor(s0 / 6) * 6; s < Math.min(s1, s0 + 200); s += 6) {
      const a = Math.max(s, s0), b = s + 3;
      if (b <= a) continue;
      for (const mx of [-TD_MEDIAN_HALF, TD_MEDIAN_HALF]) quad(a, b, mx, .15);
    }
    ctx.fill();
  }

  private drawStencilsFP(ctx: CanvasRenderingContext2D, eyeS: number, eyeH: number, maxS: number): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const st of this.stencils()) {
      const d = st.s - eyeS;
      if (d < 6 || st.s > maxS || this.crestClipY(st.s) < Infinity) continue;
      const z = this.scaleAt(st.s), flat = Math.min(1, 3.4 * eyeH / d);
      if (z * .75 * flat < 2.5) continue;
      const [x, y] = this.toScreen(this.route.x(st.s) + st.lat, st.s);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, flat);
      ctx.fillStyle = st.color ?? 'rgba(241, 245, 249, 0.5)';
      ctx.font = `800 ${(z * .75).toFixed(1)}px system-ui`;
      ctx.fillText(st.text, 0, 0, z * 7.5);
      ctx.restore();
    }
    const end = this.length;
    if (end > eyeS + 2 && end < eyeS + 400) {
      const cx = this.route.x(end);
      for (let row = 0; row < 2; row++) {
        const a = Math.max(eyeS + 1.2, end - .8 + row * .8), b = end + row * .8;
        if (b <= a) continue;
        let idx = row;
        for (let lat = TD_MAIN_LEFT_EDGE; lat < -TD_MEDIAN_HALF; lat += .8, idx++) {
          const [x1, y1] = this.toScreen(cx + lat, a), [x2] = this.toScreen(cx + lat + .8, a);
          const [x3, y3] = this.toScreen(cx + lat + .8, b), [x4] = this.toScreen(cx + lat, b);
          ctx.fillStyle = idx % 2 === 0 ? '#f8fafc' : '#111827';
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y1); ctx.lineTo(x3, y3); ctx.lineTo(x4, y3); ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  /** Vertical face along the road between two heights. */
  private drawWall(ctx: CanvasRenderingContext2D, sStart: number, sEnd: number, lat: number, h0: number, h1: number, fill: string, step = 6): void {
    if (sEnd <= sStart) return;
    const stops: number[] = [];
    for (let s = sStart; s < sEnd; s = (Math.floor(s / step) + 1) * step) stops.push(s);
    stops.push(sEnd);
    ctx.beginPath();
    for (let i = 0; i < stops.length; i++) {
      const [x, y] = this.toScreen(this.route.x(stops[i]) + lat, stops[i], h0);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    for (let i = stops.length - 1; i >= 0; i--) {
      const [x, y] = this.toScreen(this.route.x(stops[i]) + lat, stops[i], h1);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  /** Bridge parapets and the elevated metro line, seen from the road. */
  private drawStructuresFP(ctx: CanvasRenderingContext2D, minS: number, maxS: number): void {
    const ba = Math.max(minS, TD_MULA_START), bb = Math.min(maxS, TD_MULA_END);
    if (bb > ba) {
      for (const lat of [TD_MAIN_LEFT_EDGE - .35, -TD_MAIN_LEFT_EDGE + .35]) {
        this.drawRibbon(ctx, ba, bb, lat - .35, lat + .35, this.T('#d6d0c3'), 6, 1.1);
        this.drawWall(ctx, ba, bb, lat - Math.sign(lat) * .35, 0, 1.1, this.T('#b9b3a6'));
      }
    }
    const m0 = Math.max(980, minS), m1 = Math.min(2240, maxS);
    if (this.route !== courses.city || m1 <= m0) return;
    const lat = -TD_MAIN_LEFT_EDGE + 9.2;
    this.drawRibbon(ctx, m0, m1, lat - 3.6, lat + 3.6, this.T('#77726a'), 18, 9);
    this.drawWall(ctx, m0, m1, lat - 3.6, 9, 10.7, this.T('#c8c3ba'), 18);
    this.drawWall(ctx, m0, m1, lat - 3.6, 10.25, 10.7, this.T('#ec4899'), 18);
    const c0 = Math.max(1492, minS), c1 = Math.min(1548, maxS);
    if (c1 > c0) {
      this.withCrestClip(ctx, c0, () => {
        this.drawWall(ctx, c0, c1, lat - 5.2, 10.7, 14.6, this.T('#1e3a5f'), 14);
        this.drawWall(ctx, c0, c1, lat - 5.2, 11.6, 13.4, this.night ? '#ffd493' : this.T('#6f93ad'), 14);
      });
    }
    for (let s = Math.floor(m1 / 28) * 28; s >= m0; s -= 28) {
      this.withCrestClip(ctx, s, () => {
        const z = this.scaleAt(s);
        const [x, y] = this.toScreen(this.route.x(s) + lat, s);
        ctx.fillStyle = this.T('#a9a399');
        ctx.fillRect(x - .9 * z, y - 9 * z, 1.8 * z, 9 * z);
        ctx.fillStyle = this.T('#8f897f');
        ctx.fillRect(x - 2.3 * z, y - 9 * z, 4.6 * z, .9 * z);
      });
    }
  }

  private drawMulaRiver(ctx: CanvasRenderingContext2D, nowMs: number): void {
    const [, yTop] = this.toScreen(0, TD_MULA_END + 10);
    const yBot = Math.min(this.toScreen(0, TD_MULA_START - 10)[1], this.height * 1.6);
    // Muddy riverbanks
    ctx.fillStyle = '#58513c';
    ctx.fillRect(-this.width * .5, yTop - 18, this.width * 2, yBot - yTop + 36);
    // Deep blue-teal Mula River water
    const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
    grad.addColorStop(0, '#1e4252');
    grad.addColorStop(0.5, '#2b5d70');
    grad.addColorStop(1, '#1c3e4d');
    ctx.fillStyle = grad;
    ctx.fillRect(-this.width * .5, yTop, this.width * 2, yBot - yTop);

    // Subtle animated golden-hour river ripples
    ctx.strokeStyle = 'rgba(255, 224, 172, 0.22)';
    ctx.lineWidth = 2;
    const drift = (nowMs * 0.025) % 80;
    for (let y = yTop + 14; y < yBot - 10; y += 22) {
      ctx.beginPath();
      for (let x = -80 + drift; x < this.width + 80; x += 80) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + 34, y + 3);
      }
      ctx.stroke();
    }
  }

  private drawRibbon(ctx: CanvasRenderingContext2D, sStart: number, sEnd: number, leftOff: number, rightOff: number, fill: string | CanvasGradient, step = 12, elev = 0): void {
    if (sEnd <= sStart) return;
    if (!this.hasCrest) {
      ctx.beginPath();
      // Match both edges to the same world grid and keep curves smooth near the car.
      const spacing = Math.min(6, step);
      let first = true;
      for (let s = sStart; s <= sEnd; s = Math.min((Math.floor(s / spacing) + 1) * spacing, sEnd)) {
        const cx = this.route.x(s);
        const [sx, sy] = this.toScreen(cx + leftOff, s, elev);
        if (first) { ctx.moveTo(sx, sy); first = false; } else ctx.lineTo(sx, sy);
        if (s === sEnd) break;
      }
      for (let s = sEnd; s >= sStart; s = Math.max((Math.ceil(s / spacing) - 1) * spacing, sStart)) {
        const cx = this.route.x(s);
        const [sx, sy] = this.toScreen(cx + rightOff, s, elev);
        ctx.lineTo(sx, sy);
        if (s === sStart) break;
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      return;
    }
    // When a flyover crest is in view, paint segments far-to-near and cull/clamp behind the crest
    // so the ribbon never folds over itself or lets downhill asphalt bleed over uphill lanes.
    const spacing = Math.min(4, step);
    const stops: number[] = [];
    for (let s = sStart; s <= sEnd; s = Math.min((Math.floor(s / spacing) + 1) * spacing, sEnd)) {
      stops.push(s);
      if (s === sEnd) break;
    }
    if (stops.length < 2) return;
    ctx.fillStyle = fill;
    for (let i = stops.length - 1; i >= 1; i--) {
      const a = stops[i - 1], b = stops[i];
      const cA = elev === 0 ? this.crestClipY(a) : Infinity;
      const cB = elev === 0 ? this.crestClipY(b) : Infinity;
      if (cA < Infinity && cB < Infinity) continue;
      const cxa = this.route.x(a), cxb = this.route.x(b);
      const [lxA, rawYA] = this.toScreen(cxa + leftOff, a, elev);
      const [rxA] = this.toScreen(cxa + rightOff, a, elev);
      const [lxB, rawYB] = this.toScreen(cxb + leftOff, b, elev);
      const [rxB] = this.toScreen(cxb + rightOff, b, elev);
      const yA = Math.min(rawYA, cA);
      const yB = Math.min(rawYB, cB);
      ctx.beginPath();
      ctx.moveTo(lxA, yA + 0.5);
      ctx.lineTo(rxA, yA + 0.5);
      ctx.lineTo(rxB, yB - 0.5);
      ctx.lineTo(lxB, yB - 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }

  private readonly aggregate = roadGrain();

  private drawAsphaltDetail(ctx: CanvasRenderingContext2D, near: number, far: number) {
    const left = TD_SERVICE_OUTER, width = -TD_MEDIAN_HALF-left;
    const point = (s:number) => this.toScreen(this.route.x(s)+left,s);
    ctx.save();
    ctx.globalCompositeOperation='soft-light';
    ctx.globalAlpha=this.rainy ? .16 : .23;
    for(let s=Math.ceil(near/2)*2; s<far; s+=2) {
      const a=Math.max(near,s-2);
      if(s<=a || this.crestClipY(a)<Infinity) continue;
      const [x,y]=point(a), [u,v]=point(s);
      if(v>this.height || y-v<.8) continue;
      const strip = width*this.scaleAt(a);
      const source=((s%12)+12)%12;
      ctx.save();
      ctx.transform(1,0,(x-u)/(y-v),1,u,v);
      ctx.drawImage(this.aggregate,0,(12-(source||12))*32,640,(s-a)*32,0,0,strip,y-v+.4);
      ctx.restore();
      if (!this.onPass(s)) {
        const [r]=this.toScreen(this.route.x(a)+TD_MEDIAN_HALF,a);
        const [t]=this.toScreen(this.route.x(s)+TD_MEDIAN_HALF,s);
        ctx.save();
        ctx.transform(1,0,(r-t)/(y-v),1,t,v);
        ctx.drawImage(this.aggregate,0,(12-(source||12))*32,640,(s-a)*32,0,0,strip,y-v+.4);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  private drawHighwaySurface(ctx: CanvasRenderingContext2D, minS: number, maxS: number, markings = true): void {
    const s0 = markings ? Math.max(-40, Math.floor(minS / 10) * 10) : Math.max(-40, minS);
    const s1 = Math.min(this.length + 700, Math.ceil(maxS / 10) * 10);

    // Parallel Left & Right Service Roads (broken cleanly across Mula River Bridge)
    for (const [segA, segB] of [[s0, Math.min(s1, TD_MULA_START - 12)], [Math.max(s0, TD_MULA_END + 12), s1]] as const) {
      if (segB <= segA) continue;
      this.drawRibbon(ctx, segA, segB, TD_SERVICE_OUTER, TD_DIVIDER_X, '#464a50');
      this.drawRibbon(ctx, segA, segB, -TD_DIVIDER_X, -TD_SERVICE_OUTER, '#464a50');
      // Outer concrete curb of service road
      this.drawRibbon(ctx, segA, segB, TD_SERVICE_OUTER - 0.55, TD_SERVICE_OUTER, '#d6d2c7');
    }

    // Use broad light and wheel wear for depth. A scrolling flat grain
    // layer moves at the wrong speed everywhere except the focus plane.
    const asphalt = ctx.createLinearGradient(0, this.height*this.horizon, 0, this.height);
    const warm = !this.night && !this.rainy && !this.inside;
    asphalt.addColorStop(0, warm ? '#888783' : '#626975');
    asphalt.addColorStop(.48, warm ? '#57585a' : '#424953');
    asphalt.addColorStop(1, warm ? '#383b3f' : '#353c45');
    this.drawRibbon(ctx, s0, s1, TD_MAIN_LEFT_EDGE, -TD_MEDIAN_HALF, asphalt);
    this.drawRibbon(ctx, s0, s1, TD_MEDIAN_HALF, -TD_MAIN_LEFT_EDGE, asphalt);
    for(const side of [-1,1]){
      const x=side*13.04;
      this.drawRibbon(ctx,s0,s1,x-.075,x+.075,'#e5ddc4');
    }
    // Tire-wear darker tracks along forward lanes
    for (const lx of TD_FORWARD_LANES) {
      for(const side of [-1,1]){
        const center=lx+side*.77;
        this.drawRibbon(ctx,s0,s1,center-.3,center+.3,'#0a14221f',10);
        this.drawRibbon(ctx,s0,s1,center-.51,center+.51,'#07131f0d',10);
      }
    }

    this.drawAsphaltDetail(ctx,s0,Math.min(s1,this.eye+70));

    // Raised median planter with dark-green shrubs
    this.drawRibbon(ctx, s0, s1, -TD_MEDIAN_HALF, TD_MEDIAN_HALF, '#5a4e3e');
    this.drawRibbon(ctx, s0, s1, -TD_MEDIAN_HALF + 0.35, TD_MEDIAN_HALF - 0.35, '#3b5732');

    // Yellow inner lines & white outer shoulder lines
    this.drawRibbon(ctx, s0, s1, -TD_MEDIAN_HALF - 0.36, -TD_MEDIAN_HALF - 0.2, '#d8ab3a');
    this.drawRibbon(ctx, s0, s1, TD_MEDIAN_HALF + 0.2, TD_MEDIAN_HALF + 0.36, '#d8ab3a');

    // Left divider wall between Main NH-48 & Left Service Road (solid end-to-end when service road is closed)
    if (this.serviceClosed) {
      this.drawRibbon(ctx, s0, s1, TD_DIVIDER_X - 0.32, TD_DIVIDER_X + 0.32, '#e2dfd5');
    } else {
      let cursor = s0;
      for (const z of TD_SERVICE_MERGES) {
        const a = Math.max(cursor, s0);
        const b = Math.min(z.start, s1);
        if (b > a) this.drawRibbon(ctx, a, b, TD_DIVIDER_X - 0.32, TD_DIVIDER_X + 0.32, '#e2dfd5');
        // Open slip-ramp merge apron
        const ma = Math.max(z.start, s0);
        const mb = Math.min(z.end, s1);
        if (mb > ma) {
          this.drawRibbon(ctx, ma, mb, TD_DIVIDER_X - 0.5, TD_MAIN_LEFT_EDGE + 0.3, '#3f454d');
        }
        cursor = Math.max(cursor, z.end);
      }
      if (cursor < s1) {
        this.drawRibbon(ctx, cursor, s1, TD_DIVIDER_X - 0.32, TD_DIVIDER_X + 0.32, '#e2dfd5');
      }
    }

    // Mula River Bridge concrete side parapets
    const ba = Math.max(s0, TD_MULA_START);
    const bb = Math.min(s1, TD_MULA_END);
    if (bb > ba) {
      this.drawRibbon(ctx, ba, bb, TD_MAIN_LEFT_EDGE - 0.7, TD_MAIN_LEFT_EDGE, '#cbc5b8');
      this.drawRibbon(ctx, ba, bb, -TD_MAIN_LEFT_EDGE, -TD_MAIN_LEFT_EDGE + 0.7, '#cbc5b8');
    }

    // First person paints its markings as ground quads so they taper with distance.
    if (!markings) return;

    // Crisp dashed lane markings (main lanes + service road + slip-ramp merge dashes)
    // Keep the road ahead readable while easing the fastest passing
    // markings out of view below the player.
    const paint = ctx.createLinearGradient(0, this.height*this.anchor*.7, 0, this.height);
    paint.addColorStop(0, '#ebece4cc');
    paint.addColorStop(1, this.calm ? '#ebece42e' : '#ebece45c');
    ctx.strokeStyle = paint;

    const dashStep = 10;
    const dashStart = Math.floor(s0 / dashStep) * dashStep;
    ctx.beginPath();
    for (let s = dashStart; s < s1; s += dashStep) {
      const sEnd = s + 3.8;
      if (sEnd <= s0) continue;
      const sA = Math.max(s, s0);
      ctx.beginPath();
      ctx.lineWidth = Math.max(.5,.14*this.scaleAt(sA));
      const cx0 = this.route.x(sA);
      const cx1 = this.route.x(sEnd);
      for (const lx of [-TD_MEDIAN_HALF - TD_LANE_WIDTH, -TD_MEDIAN_HALF - 2 * TD_LANE_WIDTH, TD_MEDIAN_HALF + TD_LANE_WIDTH, TD_MEDIAN_HALF + 2 * TD_LANE_WIDTH]) {
        const [x0, y0] = this.toScreen(cx0 + this.laneMark(lx,sA), sA);
        const [x1, y1] = this.toScreen(cx1 + this.laneMark(lx,sEnd), sEnd);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      // Left service road centerline dash
      if (sA < TD_MULA_START - 16 || sA > TD_MULA_END + 16) {
        const [x0, y0] = this.toScreen(cx0 + TD_SERVICE_CENTER, sA);
        const [x1, y1] = this.toScreen(cx1 + TD_SERVICE_CENTER, sEnd);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }

    // Black-and-white Indian kerb stripes along central median & divider
    ctx.strokeStyle = '#1b1d20';

    ctx.beginPath();
    for (let s = Math.floor(s0 / 6) * 6; s < s1; s += 6) {
      const sEnd = s + 3;
      if (sEnd <= s0) continue;
      const sA = Math.max(s, s0);
      ctx.beginPath();
      ctx.lineWidth = Math.max(.65,.28*this.scaleAt(sA));
      const cx0 = this.route.x(sA);
      const cx1 = this.route.x(sEnd);
      for (const mx of [-TD_MEDIAN_HALF, TD_MEDIAN_HALF]) {
        const [x0, y0] = this.toScreen(cx0 + mx, sA);
        const [x1, y1] = this.toScreen(cx1 + mx, sEnd);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }
  }

  private drawVerge(ctx:CanvasRenderingContext2D,minS:number,maxS:number){
    for(let s=Math.ceil(maxS/2)*2;s>=minS;s-=2){
      const z=this.scaleAt(s);
      const [x,y]=this.toScreen(this.route.x(s),s);
      if(this.route===courses.coast && s%14===0) this.drawPalm(ctx,x-24*z,y,z);
      if (this.onPass(s)) continue;
      const seed=Math.abs(Math.imul(s,1597334677));
      const span=(2.2+seed%12/40)*z;
      // Fade the repeating shrub detail into the continuous green median.
      ctx.globalAlpha = (this.calm ? .55 : .86) * (1 - .65 * Math.min(1, Math.max(0, y/this.height)));
      ctx.fillStyle='#09132159';
      ctx.beginPath();ctx.ellipse(x+z*.54,y+z*.42,span*.54,span*.53,0,0,Math.PI*2);ctx.fill();
      ctx.drawImage(this.trees[seed%3],x-span*.5,y-span*.5,span,span);
      ctx.globalAlpha = 1;
      if(s%6===0){
        for(const sign of [-1,1]){
          ctx.fillStyle='#ffe79d99';
          ctx.fillRect(x+sign*1.72*z-1,y,2,Math.max(2,z*.24));
        }
      }
      if(s%4===0 && (s<TD_MULA_START-12||s>TD_MULA_END+12)){
        for(const sign of [-1,1]){
          if(this.route===courses.coast && sign<0) continue;
          const tx=x+sign*(25.7+seed%9*.28)*z;
          const r=z*(2.3+seed%17*.09);
          if(tx+r*2<0||tx-r*2>this.width)continue;
          ctx.fillStyle='#101a1638';
          ctx.beginPath();ctx.ellipse(tx+sign*r*.16,y+r*.36,r*.88,r*.58,0,0,Math.PI*2);ctx.fill();
          ctx.drawImage(this.trees[(seed+sign+1)%3],tx-r,y-r,2*r,2*r);
        }
      }

    }
  }

  private drawPalm(ctx:CanvasRenderingContext2D,tx:number,y:number,z:number){
    ctx.save();ctx.translate(tx,y);ctx.scale(z,z);
    ctx.strokeStyle=this.T('#694b31');ctx.lineWidth=.45;
    ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(.3,-3,1.35,-6);ctx.stroke();
    ctx.translate(1.35,-6);
    for(let j=0;j<9;j++){
      ctx.rotate(2.4);
      ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(1.75,-1.2,3.4,.55);
      ctx.quadraticCurveTo(1.1,-.15,0,.4);
      ctx.fillStyle=this.T(['#245647','#548342','#96aa4a'][j%3]);ctx.fill();
    }
    ctx.restore();
  }

  private drawTyreSmoke(ctx: CanvasRenderingContext2D, sim: TopDownSim, dt: number, now: number) {
    const p = sim.player;
    if (now < this.lastSmoke) {
      this.lastSmoke = 0;
      this.smoke.length = 0;
    }
    const strength = Math.min(1, Math.max(p.slipRatio, Math.abs(p.spin)) * 1.3);
    if (p.speed > 6 && strength > .45 && now - this.lastSmoke >= 36) {
      this.lastSmoke = now;
      const yaw = p.heading + p.spin;
      for (const side of p.kind === 'pulsar' ? [0] : [-1, 1]) {
        const track = side * p.halfW * .72, back = p.halfL * .62;
        this.smoke.push({ s: p.s - back * Math.cos(yaw) - track * Math.sin(yaw),
          lat: p.lateral - back * Math.sin(yaw) + track * Math.cos(yaw),
          drift: side * .6 + p.vLat * .18, age: 0, strength });
      }
    }
    ctx.save();
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const puff = this.smoke[i];
      puff.age += dt;
      if (puff.age >= .62) { this.smoke.splice(i, 1); continue; }
      const [x, y] = this.toScreen(this.route.x(puff.s) + puff.lat + puff.drift * puff.age, puff.s);
      const radius = this.zoom * (.26 + puff.age * 1.7);
      const cloud = ctx.createRadialGradient(x, y, 0, x, y, radius);
      cloud.addColorStop(0, '#ece7da');
      cloud.addColorStop(1, '#ece7da00');
      ctx.globalAlpha = .44 * puff.strength * (1 - puff.age / .62);
      ctx.fillStyle = cloud;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    ctx.restore();
  }

  private drawSkidMarks(ctx: CanvasRenderingContext2D, sim: TopDownSim, minS: number, maxS: number): void {

    for (let i = 0; i < sim.skids.length; i++) {
      const k = sim.skids[i];
      ctx.lineWidth = Math.max(.5, .22 * this.scaleAt(k.s2));
      if (k.s2 < minS || k.s1 > maxS) continue;
      if (this.crestClipY(k.s1) < Infinity && this.crestClipY(k.s2) < Infinity) continue;
      const [x1, y1] = this.toScreen(this.route.x(k.s1) + k.lat1, k.s1);
      const [x2, y2] = this.toScreen(this.route.x(k.s2) + k.lat2, k.s2);
      ctx.strokeStyle = `rgba(14, 15, 18, ${k.alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  private laneMark(lat: number,s: number) {
    return lat<0 ? lat + insetAt(this.course,s)*(-lat-TD_MEDIAN_HALF)/(3*TD_LANE_WIDTH) : lat;
  }

  /** Enqueue depth-sorted tunnel bores, flyover/hairpin parapets, portals and incident cones for FPV. */
  private enqueueSectionsFP(
    ctx: CanvasRenderingContext2D,
    sim: TopDownSim,
    near: number,
    far: number,
    onHighway: boolean,
    queue: { s: number; clipS?: number; draw: () => void }[]
  ): void {
    const point = (s: number, l: number, h = 0) => this.toScreen(this.route.x(s) + l, s, h);
    const panel = (a: number[], b: number[], c: number[], d: number[], fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]);
      ctx.closePath();
      ctx.fill();
    };
    const T = (c: string) => this.T(c);
    const step = 5;

    for (const zone of sections[sim.course]) {
      if (zone.end + 55 < near || zone.start - 55 > far) continue;
      const tunnel = zone.kind === 'tunnel';
      const edge = (s: number) => TD_MAIN_LEFT_EDGE + insetAt(sim.course, s);
      const sMax = Math.min(zone.end + 55, Math.ceil(far / step) * step);
      const sMin = Math.max(near, zone.start - 55);

      for (let s = sMax; s > sMin; s -= step) {
        const t = Math.max(near, s - step);
        // Tiny overlap eliminates sub-pixel cracks between adjacent curved tunnel/barrier panels.
        const tPad = Math.max(near, t - 0.16);
        const l = edge(s), m = edge(tPad);
        const stripe = Math.round(s / step) % 2 === 0;
        const wall = tunnel && s > zone.start && s <= zone.end;

        if (wall) {
          const r = -TD_MEDIAN_HALF;
          const height = 5.4;
          const sSeg = Math.min(s, zone.end);
          const tSeg = Math.max(zone.start, tPad);
          if (sSeg <= tSeg) continue;
          const ls = edge(sSeg), lt = edge(tSeg);
          queue.push({
            s: sSeg,
            clipS: tSeg,
            draw: () => {
              if (!onHighway) {
                // Viewed from outside on the left service road: solid concrete exterior wall only.
                panel(point(sSeg, ls), point(tSeg, lt), point(tSeg, lt, 6.2), point(sSeg, ls, 6.2),
                  T(stripe ? '#4c5866' : '#45515e'));
                panel(point(sSeg, ls), point(tSeg, lt), point(tSeg, lt, .75), point(sSeg, ls, .75), T('#2d3641'));
                return;
              }
              // Solid concrete left & right tunnel walls (no outer white guardrail ledge on top!)
              const lWall = stripe ? '#3b4857' : '#35414f';
              const rWall = stripe ? '#313d4b' : '#2c3744';
              const skirtL = '#232c36', skirtR = '#1d252e';
              panel(point(sSeg, ls), point(tSeg, lt), point(tSeg, lt, height), point(sSeg, ls, height), lWall);
              panel(point(sSeg, ls), point(tSeg, lt), point(tSeg, lt, .72), point(sSeg, ls, .72), skirtL);
              panel(point(sSeg, ls, .68), point(tSeg, lt, .68), point(tSeg, lt, .78), point(sSeg, ls, .78),
                stripe ? '#f5c249' : '#64748b');

              panel(point(sSeg, r), point(tSeg, r), point(tSeg, r, height), point(sSeg, r, height), rWall);
              panel(point(sSeg, r), point(tSeg, r), point(tSeg, r, .72), point(sSeg, r, .72), skirtR);
              panel(point(sSeg, r, .68), point(tSeg, r, .68), point(tSeg, r, .78), point(sSeg, r, .78),
                stripe ? '#7dd3fc' : '#475569');

              // Acoustic tunnel ceiling + recessed warm luminaire strips
              panel(point(sSeg, ls, height), point(tSeg, lt, height), point(tSeg, r, height), point(sSeg, r, height),
                stripe ? '#19232e' : '#1f2b37');
              if (stripe) {
                const la = tSeg + (sSeg - tSeg) * .25, lb = la + Math.min(.55, (sSeg - tSeg) * .35);
                for (const x of [-10.6, -4.4]) {
                  panel(point(lb, x - .95, height - .05), point(la, x - .95, height - .05),
                    point(la, x + .95, height - .05), point(lb, x + .95, height - .05), '#fff4c8');
                }
              }
            },
          });
        } else {
          // Flyover / hairpin / tunnel-approach parapet
          const height = .88;
          queue.push({
            s,
            clipS: t,
            draw: () => {
              panel(point(s, l), point(tPad, m), point(tPad, m, height), point(s, l, height),
                T(stripe ? '#fbc341' : '#25323f'));
              panel(point(s, l, height), point(tPad, m, height), point(tPad, m - .42, height), point(s, l - .42, height),
                T('#d2d8dc'));
              if (zone.kind === 'hairpin' && stripe && s < zone.end && s > zone.start - 40) {
                const [x, y] = point(s, zone.direction === -1 ? -TD_MEDIAN_HALF : l + .35, 1.2), z = this.scaleAt(s);
                const distFade = Math.max(.35, 1 - Math.max(0, s - this.eye - 105) / 145);
                ctx.save();
                ctx.globalAlpha = distFade;
                ctx.fillStyle = T('#3a454d'); ctx.fillRect(x-z*.08,y,z*.16,z*1.3);
                ctx.fillStyle = T('#202a32'); ctx.fillRect(x - z * .64, y - z * .9, z * 1.28, z * 1.38);
                ctx.fillStyle = T('#f0b835'); ctx.fillRect(x - z * .58, y - z * .84, z * 1.16, z * 1.26);
                ctx.fillStyle = '#141d26'; ctx.font = '900 ' + Math.max(1, z * 1.42) + 'px system-ui';
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(zone.direction === -1 ? '‹' : '›', x, y - z * .24);
                ctx.restore();
              }
            },
          });
        }
      }

      // Architectural concrete tunnel entrance portal framing the bore cleanly on approach.
      if (tunnel && zone.start > near && zone.start < far) {
        const ps = zone.start;
        queue.push({
          s: ps + 0.05,
          clipS: ps,
          draw: () => {
            const left = edge(ps), right = -TD_MEDIAN_HALF;
            const [lx, topY] = point(ps, left, 5.4);
            const [rx] = point(ps, right, 5.4);
            const [, baseY] = point(ps, left, 0);
            const z = this.scaleAt(ps);
            const pillarW = Math.max(2, z * 1.25);
            const headerH = Math.max(4, z * 1.55);
            portalTerrain(ctx, this.course, (lx+rx)/2, baseY, z, (rx-lx)/2/z, 5.4, this.treeTiles(), this.night, this.rainy, true);
            // Left & right concrete portal abutments with sunlit bevel
            ctx.fillStyle = T('#4d555c');
            ctx.fillRect(lx - pillarW, topY - headerH, pillarW + 1, baseY - (topY - headerH));
            ctx.fillRect(rx - 1, topY - headerH, pillarW + 1, baseY - (topY - headerH));
            ctx.fillStyle = T('#303a44');
            ctx.fillRect(lx - pillarW * .28, topY - headerH, pillarW * .28 + 1, baseY - (topY - headerH));
            ctx.fillRect(rx - 1, topY - headerH, pillarW * .28 + 1, baseY - (topY - headerH));
            // Solid lintel beam + sunlit coping + yellow clearance edge + signage
            ctx.fillStyle = T('#3a444d');
            ctx.fillRect(lx - pillarW, topY - headerH, (rx - lx) + pillarW * 2, headerH);
            ctx.fillStyle = T('#7f8384');
            ctx.fillRect(lx - pillarW, topY - headerH, (rx - lx) + pillarW * 2, Math.max(1.5, z * .22));
            ctx.fillStyle = T('#1c2630');
            ctx.fillRect(lx, topY - headerH * .82, rx - lx, headerH * .68);
            ctx.fillStyle = '#e8b942';
            ctx.fillRect(lx, topY - Math.max(1.5, z * .14), rx - lx, Math.max(1.5, z * .14));
            if (z > 2.2) {
              ctx.fillStyle = '#ffe87b';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.font = 'bold ' + Math.max(6, z * .68) + 'px system-ui';
              ctx.fillText('↓    TUNNEL    ↓', (lx + rx) * .5, topY - headerH * .48, Math.max(10, (rx - lx) * .9));
            }
          },
        });
      }
    }

    // Incident warning cones in depth-sorted queue
    const light = Math.floor(this.clock / 450) % 2 === 0;
    for (const a of sim.agents) {
      if (!a.incident || a.s < near || a.s - 28 > far || a.wreck) continue;
      const side = a.lateral < -7 ? 1 : -1;
      for (let i = 0; i < 6; i++) {
        const s = a.s - a.halfL - 2 - i * 3;
        if (s < near) continue;
        queue.push({
          s,
          draw: () => {
            const [x, y] = point(s, a.lateral + side * (1.45 - i * .58)), z = this.scaleAt(s);
            ctx.fillStyle = '#19232b'; ctx.fillRect(x - .25 * z, y - .06 * z, .5 * z, .13 * z);
            panel([x - .2 * z, y], [x + .2 * z, y], [x + .05 * z, y - .58 * z], [x - .05 * z, y - .58 * z], '#ff752b');
            ctx.fillStyle = light ? '#fff7a4' : 'white'; ctx.fillRect(x - .13 * z, y - .34 * z, .26 * z, .11 * z);
          },
        });
      }
    }
  }

  private drawSections(
    ctx: CanvasRenderingContext2D,
    sim: TopDownSim,
    near: number,
    far: number,
    fp: boolean,
    queue?: { s: number; clipS?: number; draw: () => void }[],
  ) {
    // Paired points on the same section of pavement keep the guardrails,
    // overhead lights and chevrons attached through changes in grade.
    const point = (s:number, l:number, h=0) => this.toScreen(this.route.x(s)+l,s,h);
    const panel = (a:number[], b:number[], c:number[], d:number[], fill:string) => {
      ctx.fillStyle=fill; ctx.beginPath(); ctx.moveTo(a[0],a[1]); ctx.lineTo(b[0],b[1]);
      ctx.lineTo(c[0],c[1]); ctx.lineTo(d[0],d[1]); ctx.closePath(); ctx.fill();
    };
    const emit = (s: number, draw: () => void) => {
      if (queue) queue.push({ s, draw });
      else draw();
    };
    for (const zone of sections[sim.course]) {
      if (zone.end+55 < near || zone.start-55 > far) continue;
      const tunnel = zone.kind==='tunnel';
      const edge = (s:number) => TD_MAIN_LEFT_EDGE + insetAt(sim.course,s);
      if (tunnel) {
        const ta = Math.max(near, zone.start), tb = Math.min(far, zone.end);
        if (tb > ta) this.drawRibbon(ctx, ta, tb, TD_MAIN_LEFT_EDGE + zone.inset, -TD_MEDIAN_HALF, 'rgba(6, 15, 28, 0.34)', 6);
      }
      const step = 5;
      const sectionFar = !fp && zone.kind === 'hairpin' ? Math.min(far, this.camS + this.depth * 3.1) : far;
      for(let s=Math.min(zone.end+55,Math.floor(sectionFar/step)*step); s>Math.max(near,zone.start-55);s-=step) {
        const t=Math.max(near,s-step), l=edge(s), m=edge(t);
        const stripe = (s/step)%2===0;
        const wall = tunnel && s>zone.start && s<=zone.end;
        const height = wall ? (fp ? 5.4 : 1.6) : .8;
        const distAlpha = !fp && zone.kind === 'hairpin'
          ? Math.max(0, Math.min(1, (this.camS + this.depth * 3.1 - t) / 36))
          : Math.max(.28, 1 - Math.max(0, s - this.camS - this.depth * 3.2) / (this.depth * 3.8));
        if (distAlpha <= .04) continue;
        emit(t, () => {
          ctx.save();
          ctx.globalAlpha = distAlpha;
          panel(point(s,l),point(t,m),point(t,m,height),point(s,l,height),this.T(wall?'#344353':stripe?'#eab53d':'#25313c'));
          if (!wall || !fp) {
            panel(point(s,l,height),point(t,m,height),point(t,m-.42,height),point(s,l-.42,height),this.T('#c6c9c5'));
          }
          if (wall) {
            const r = -TD_MEDIAN_HALF;
            panel(point(s,r),point(t,r),point(t,r,height),point(s,r,height),this.T('#2a3a4b'));
            if (stripe) {
              this.drawRibbon(ctx,t,s,m,m+.14,'#ffd267');
              this.drawRibbon(ctx,t,s,r-.14,r,'#9decff');
            }
          }
          if (zone.kind==='hairpin' && stripe && s<zone.end && s>zone.start-40) {
            const [x,y]=point(s,zone.direction === -1 ? -TD_MEDIAN_HALF : l+.35,1.2), z=this.scaleAt(s);
            ctx.fillStyle=this.T('#3d474e');ctx.fillRect(x-z*.08,y,z*.16,z);
            ctx.fillStyle=this.T('#202a32');ctx.fillRect(x-z*.64,y-z*.9,z*1.28,z*1.38);
            ctx.fillStyle=this.T('#f0b835');ctx.fillRect(x-z*.58,y-z*.84,z*1.16,z*1.26);
            ctx.fillStyle='#141d26';ctx.font='900 '+Math.max(1,z*1.42)+'px system-ui';
            ctx.textAlign='center';ctx.textBaseline='middle';
            ctx.fillText(zone.direction === -1 ? '‹' : '›',x,y-z*.24);
          }
          ctx.restore();
        });
      }
      if (tunnel && !this.inside && zone.start > Math.max(near, this.eye) && zone.start < far) {
        const ps = zone.start;
        emit(ps + 0.05, () => {
          ctx.save();
          const portalH = 4.5;
          const [x,y]=point(ps,edge(ps),portalH);
          const [right]=point(ps,-TD_MEDIAN_HALF,portalH);
          const [,baseY]=point(ps,edge(ps),0);
          const z=this.scaleAt(ps);
          const pw = Math.max(2, z * .75);
          const lintelH = Math.max(3, z * 1.05);
          const shade=ctx.createLinearGradient(0,y,0,baseY);
          shade.addColorStop(0,'#06101be0'); shade.addColorStop(1,'#06101b24');
          ctx.fillStyle=shade;ctx.fillRect(x,y,right-x,baseY-y);
          portalTerrain(ctx,this.course,(x+right)/2,baseY,z,(right-x)/2/z,portalH*.79,this.treeTiles(),this.night,this.rainy,fp);
          ctx.fillStyle=this.T('#4a535a');
          ctx.fillRect(x - pw, y - lintelH, pw + 1, baseY - (y - lintelH));
          ctx.fillRect(right - 1, y - lintelH, pw + 1, baseY - (y - lintelH));
          ctx.fillStyle=this.T('#2b3640');ctx.fillRect(x - pw,y-lintelH,(right-x)+pw*2,lintelH);
          ctx.fillStyle=this.T('#7e8385');ctx.fillRect(x - pw,y-lintelH,(right-x)+pw*2,Math.max(1,z*.16));
          ctx.fillStyle='#e8b942';ctx.fillRect(x,y-Math.max(1,z*.12),right-x,Math.max(1,z*.12));
          ctx.fillStyle='#ffe87b';ctx.textAlign='center';ctx.font='bold '+Math.max(1,z*.58)+'px system-ui';
          ctx.fillText('↓    TUNNEL    ↓',(x+right)/2,y-lintelH*.34);
          ctx.restore();
        });
      }
    }
    for (const a of sim.agents) {
      if (!a.incident || a.s<near || a.s-28>far || a.wreck) continue;
      const side = a.lateral < -7 ? 1 : -1;
      const light = Math.floor(this.clock/450)%2 === 0;
      for (let i=0;i<6;i++) {
        const s=a.s-a.halfL-2-i*3;
        if(s<near) continue;
        emit(s, () => {
          const [x,y]=point(s,a.lateral+side*(1.45-i*.58)),z=this.scaleAt(s);
          ctx.fillStyle='#19232b';ctx.fillRect(x-.25*z,y-.06*z,.5*z,.13*z);
          panel([x-.2*z,y],[x+.2*z,y],[x+.05*z,y-.58*z],[x-.05*z,y-.58*z],'#ff752b');
          ctx.fillStyle=light?'#fff7a4':'white';ctx.fillRect(x-.13*z,y-.34*z,.26*z,.11*z);
        });
      }
    }
  }

  private drawRoadHazards(ctx: CanvasRenderingContext2D, minS: number, maxS: number, nowMs: number): void {
    // 1. PMRDA Pune Metro Line 3 Barricades closing Lane 2 (s = 1320..1480m)
    if (maxS > TD_METRO_WORK_START - 20 && minS < TD_METRO_WORK_END + 20) {
      const lane2Left = TD_FORWARD_LANES[2] - 1.78;
      // Striped work-zone hatching
      this.drawRibbon(ctx, TD_METRO_WORK_START + 22, TD_METRO_WORK_END, lane2Left, -TD_MEDIAN_HALF - 0.2, 'rgba(30, 64, 175, 0.35)', 12);
      // Orange-white traffic cones along taper & closure
      for (let s = TD_METRO_WORK_START; s <= TD_METRO_WORK_END; s += 8) {
        if(s < minS || s > maxS) continue;
        const taper = Math.min(1, (s - TD_METRO_WORK_START) / 26);
        const lat = -TD_MEDIAN_HALF - 0.35 + taper * (lane2Left + TD_MEDIAN_HALF + 0.35);
        const [x, y] = this.toScreen(this.route.x(s) + lat, s);
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(x, y, Math.max(3, 0.32 * this.scaleAt(s)), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.4, 0.14 * this.scaleAt(s)), 0, Math.PI * 2);
        ctx.fill();
      }
      // Blue-pink PMRDA Metro Barricade blocks
      for (const bs of [TD_METRO_WORK_START + 30, TD_METRO_WORK_START + 75, TD_METRO_WORK_START + 125]) {
        if(bs < minS || bs > maxS) continue;
        const [bx, by] = this.toScreen(this.route.x(bs) + TD_FORWARD_LANES[2], bs);
        ctx.fillStyle = '#1d4ed8';
        ctx.fillRect(bx - 1.4 * this.scaleAt(bs), by - 0.35 * this.scaleAt(bs), 2.8 * this.scaleAt(bs), 0.7 * this.scaleAt(bs));
        ctx.fillStyle = '#ec4899';
        ctx.fillRect(bx - 1.4 * this.scaleAt(bs), by - 0.35 * this.scaleAt(bs), 2.8 * this.scaleAt(bs), 0.2 * this.scaleAt(bs));
      }
    }

    // 2. Pune Traffic Police Speed Camera Strip (s = 2360m)
    if (maxS > TD_SPEED_CAM_S - 15 && minS < TD_SPEED_CAM_S + 15) {
      this.drawRibbon(ctx, TD_SPEED_CAM_S - 0.5, TD_SPEED_CAM_S + 0.5, TD_FORWARD_LANES[0] - 1.8, -TD_MEDIAN_HALF - 0.2, '#f8fafc', 2);
      const pulse = Math.floor(nowMs / 450) % 2 === 0;
      for (const lx of TD_FORWARD_LANES) {
        const [cx, cy] = this.toScreen(this.route.x(TD_SPEED_CAM_S) + lx, TD_SPEED_CAM_S);
        ctx.fillStyle = pulse ? '#ef4444' : '#7f1d1d';
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(2.5, 0.22 * this.scaleAt(TD_SPEED_CAM_S)), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private stencils(): Array<{ s: number; lat: number; text: string; color?: string }> {
    const out: Array<{ s: number; lat: number; text: string; color?: string }> = [
      { s: 55, lat: TD_FORWARD_LANES[1], text: this.route.code + ' · START' },
      { s: 575, lat: TD_FORWARD_LANES[1], text: 'RIVER BRIDGE' },
      { s: 1245, lat: TD_FORWARD_LANES[2], text: '◀ '+this.route.work.toUpperCase(), color: 'rgba(253, 224, 71, 0.78)' },
      { s: 2295, lat: TD_FORWARD_LANES[1], text: 'SPEED CAM · 100', color: 'rgba(253, 224, 71, 0.72)' },
      { s: this.length - 8, lat: TD_FORWARD_LANES[1], text: this.route.name.toUpperCase() + ' · FINISH' },
    ];
    if (!this.serviceClosed) {
      out.splice(1, 0, { s: 255, lat: TD_SERVICE_CENTER, text: 'SERVICE MERGE ↗', color: 'rgba(250, 204, 21, 0.65)' });
    }
    return out;
  }

  private drawRoadStencils(ctx: CanvasRenderingContext2D, minS: number, maxS: number): void {
    const stencils = this.stencils();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(Math.max(10, 0.95 * this.zoom))}px Inter, sans-serif`;
    for (const st of stencils) {
      if (st.s < minS || st.s > maxS) continue;
      const [x, y] = this.toScreen(this.route.x(st.s) + st.lat, st.s);
      ctx.fillStyle = st.color ?? 'rgba(241, 245, 249, 0.45)';
      const size = this.scaleAt(st.s);
      if (size < 6) continue;
      ctx.font = '800 '+Math.round(size*.68)+'px system-ui';
      ctx.fillText(st.text, x, y, size*7);
    }

    // Finish line checkered threshold at Radha Chowk (s = 3200m)
    if (maxS > this.length - 15 && minS < this.length + 15) {
      const cx = this.route.x(this.length);
      const [lx, fy] = this.toScreen(cx + TD_MAIN_LEFT_EDGE, this.length);
      const [rx] = this.toScreen(cx - TD_MEDIAN_HALF, this.length);
      const sq = 0.8 * this.scaleAt(this.length);
      for (let x = lx, idx = 0; x < rx; x += sq, idx++) {
        ctx.fillStyle = idx % 2 === 0 ? '#f8fafc' : '#111827';
        ctx.fillRect(x, fy - sq * 0.5, sq, sq * 0.5);
        ctx.fillStyle = idx % 2 === 1 ? '#f8fafc' : '#111827';
        ctx.fillRect(x, fy, sq, sq * 0.5);
      }
    }
    ctx.restore();
  }

  // A timing reconstruction, with separate lanes for legibility even in ghost
  // races. Only crossing times determine the result, never network positions.
  renderPhoto(photo: PhotoFinish, ms: number) {
    const { ctx, width: w, height: h, dpr } = this;
    const line = h * .49;
    const scale = Math.min(w / 10, h / 14, 58);
    const lane = scale * 3.9;
    const left = w / 2 - lane;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#10171a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#394249';
    ctx.fillRect(left, 0, lane * 2, h);
    ctx.fillStyle = '#ffcf28';
    for (const x of [left, left + lane * 2]) ctx.fillRect(x - 2, 0, 4, h);
    ctx.fillStyle = '#c9caca';
    for (let y = 0; y < h; y += 48) ctx.fillRect(w/2 - 1, y, 2, 24);
    const sq = lane / 12;
    for (let i = 0; i < 24; i++) {
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i+j)%2 ? '#13171a' : '#f8f7ed';
        ctx.fillRect(left+i*sq, line+(j-1)*sq, sq+.5, sq);
      }
    }
    // Borrow the vehicle artwork with an orthographic camera isolated from the live view.
    const camera: TopDownRenderer = Object.assign(Object.create(this), {
      course: 'city', route: courses.city, camX: 0, camS: 0, slope: 0, zoom: scale,
      pitch: 1, depth: Infinity, night: false, rainy: false, deck: 0, grade: 0, eye: 0,
    });
    ctx.textAlign = 'center';
    const font = Math.max(12, Math.min(19, w / 25, h / 25));
    [photo.first, photo.second].forEach((r, i) => {
      const kind = r.kind ?? TD_PLAYER_SPECS[r.ride].kind;
      const tint = DRIVER_COLORS[(r.number - 1) % DRIVER_COLORS.length];
      const speed = r.pose?.speed || 30;
      const distance = (ms - i * photo.gap) * speed / 1000;
      camera.anchor = (line - distance * scale) / h;
      camera.drawVehicle(ctx,kind,tint,0,(i-.5)*3.9,0,0,1,false,0,false,distance/.34,tint,'#1e293b',0,0,false);
      const x = left + i*lane;
      ctx.fillStyle = '#090d11ee';
      ctx.fillRect(x, h-font*3.6, lane, font*3.6);
      ctx.fillStyle = tint;
      ctx.fillRect(x, h-font*3.6, lane, 4);
      ctx.font = '800 '+font+'px system-ui';
      ctx.fillStyle = '#fff';
      ctx.fillText(r.name, x+lane/2, h-font*2, lane-10);
      ctx.fillStyle = '#ffdb16';
      ctx.fillText(ms < 0 ? '—' : i ? '+'+photo.gap+' ms' : '1st', x+lane/2, h-font*.55);
    });
    ctx.fillStyle = '#090d11ee';
    ctx.fillRect(0, 0, w, font*2.4);
    ctx.fillStyle = '#ffdb16';
    ctx.font = '900 '+font+'px system-ui';
    ctx.fillText('PHOTO FINISH  ·  ⅛ SPEED  ·  TIMING REPLAY', w/2, font*1.6, w-14);
    ctx.restore();
  }

  private drawVehicle(
    ctx: CanvasRenderingContext2D,
    kind: TDVehicleKind,
    color: string,
    s: number,
    lateral: number,
    heading: number,
    steeringAngle: number,
    direction: 1 | -1,
    braking: boolean,
    blinker: -1 | 0 | 1,
    highBeam: boolean,
    wheelPhase: number,
    helmetColor: string,
    jacketColor: string,
    lean: number,
    headYaw: number,
    isPlayer: boolean,
    bodyRoll = 0,
    bodyPitch = 0
  ): void {
    const spec = TD_VEHICLE_SPECS[kind];
    const worldX = this.route.x(s) + lateral;
    const [sx, sy] = this.toScreen(worldX, s);
    const z = this.scaleAt(s);
    const w = spec.width * z, l = spec.length * z;
    if (sx < -l || sx > this.width+l || sy > this.height+l) return;
    const angle = heading + (direction === -1 ? Math.PI : 0);
    const shrink = this.pitch*z/this.zoom;
    // Project a short segment of the centreline at this lateral offset.
    // The local basis stays tangent even in distant, sharply curved lanes.
    const [ahead] = this.toScreen(this.route.x(s+.25)+lateral,s+.25);
    const [behind] = this.toScreen(this.route.x(s-.25)+lateral,s-.25);
    const shear = (behind-ahead)/(.5*z);
    const rise = spec.height * z * .79;
    ctx.save();
    ctx.translate(sx,sy);
    ctx.transform(1,0,shear,shrink,0,0);

    if (w > 10) {
      ctx.save();
      ctx.rotate(angle);
      ctx.scale(w,l);
      const contact=ctx.createRadialGradient(0,0,.18,0,0,.8);
      contact.addColorStop(0,'#05090fbb');
      contact.addColorStop(.5,'#07090b77');
      contact.addColorStop(1,'#08101a00');
      ctx.fillStyle=contact;
      ctx.fillRect(-.8,-.8,1.6,1.6);
      ctx.restore();
    }
    // 1. Directional 5:30 PM golden-hour ground shadow (cast slightly down-left / east-southeast)
    ctx.save();
    const lampDistance = ((s % 34) + 34) % 34;
    const lamp = this.night ? Math.cos(lampDistance * Math.PI / 17) : 0;
    const shadowHeight = spec.isTwoWheeler ? .68 : spec.height;
    ctx.translate(shadowHeight * (this.night ? -.23 - lamp*.1 : .32) * z,
      shadowHeight * (this.night ? Math.sin(lampDistance * Math.PI / 17) * .25 : .18) * z);
    ctx.rotate(angle);
    ctx.fillStyle = this.night ? 'rgba(2,5,15,' + (.38 + lamp*.16) + ')' : this.rainy ? '#0b192a3b' : '#090d167d';
    if (spec.isTwoWheeler) {
      ctx.beginPath();
      ctx.ellipse(0,0,w*.43,l*.46,0,0,Math.PI*2);
    } else this.roundRect(ctx, -w * 0.52, -l * 0.5, w * 1.04, l, Math.min(w * 0.25, 6));
    ctx.fill();
    ctx.restore();

    ctx.rotate(angle);

    // 2. Headlight / Dipper / Wrong-side scooter light cones (-Y is forward in local rotated frame!)
    const broken = isPlayer && this.damage >= .45;
    if (this.rainy) {
      for (const side of spec.isTwoWheeler ? [0] : [-1, 1]) {
        const trail = ctx.createLinearGradient(0, l * .45, 0, l * 1.55);
        trail.addColorStop(0, braking ? '#ff3838be' : '#ff766275');
        trail.addColorStop(1, '#ff483400');
        ctx.fillStyle = trail;
        ctx.fillRect(side * w * .31 - w * .09, l * .45, w * .18, l * 1.1);
      }
    }
    if (this.night || highBeam) {
      const range = highBeam ? 28 : isPlayer ? 18 : 9;
      const coneLen = z * range / (1 + range/(this.depth+s-this.camS));
      const coneW = this.night ? Math.max(w, z * 1.5) * (broken ? 2.3 : 4.4) : highBeam ? w * 2.2 : w * 1.1;
      const g = ctx.createLinearGradient(0, -l * 0.48, 0, -l * 0.48 - coneLen);
      g.addColorStop(0, this.night ? (highBeam ? '#fff8cd94' : '#fff2bc50') : highBeam ? 'rgba(255, 248, 210, 0.42)' : 'rgba(255, 246, 214, 0.16)');
      g.addColorStop(1, 'rgba(255, 246, 214, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(broken ? 0 : -w * 0.36, -l * 0.48);
      ctx.lineTo(w * 0.36, -l * 0.48);
      ctx.quadraticCurveTo(coneW*.48,-l*.48-coneLen*.54,coneW*.5,-l*.48-coneLen);
      ctx.lineTo(broken ? -w * .3 : -coneW * 0.5, -l * 0.48 - coneLen);
      ctx.closePath();
      ctx.fill();
    }

    if (spec.isTwoWheeler) {
      ctx.restore();
      ctx.save();
      ctx.translate(sx,sy);
      drawMotorcycle(ctx,spec,color,z,shear,shrink,angle,lean,steeringAngle,wheelPhase,
        headYaw,helmetColor,jacketColor,braking,blinker,
        this.night || highBeam,isPlayer ? this.damage : 0);
      ctx.restore();
      return;
    }

    // Lift the painted deck above the contact patch. Extrude each visible
    // edge independently so the visible side changes as the car passes.
    const heavy = spec.isHeavy, auto = kind === 'auto';
    const lift = rise * (heavy ? .84 : auto ? .67 : .49);
    const dy = -lift/shrink;
    const dx = -dy*shear + (sx / this.width - .5)*rise*.23;
    const ux = dx*Math.cos(angle)+dy*Math.sin(angle);
    const uy = dy*Math.cos(angle)-dx*Math.sin(angle);
    drawPanels(ctx,kind,color,w,l,ux,uy,braking,blinker,isPlayer ? this.damage : 0);
    ctx.translate(ux,uy);

    // 3. Turning Front Wheels & Rear Wheels
    {
      const tw = Math.max(2.2, 0.24 * z);
      const tl = Math.max(4.5, 0.62 * z);
      ctx.fillStyle = '#141619';
      for (const [wx, wy, isFront] of [
        [-w * 0.48, -l * 0.32, true],
        [w * 0.48, -l * 0.32, true],
        [-w * 0.48, l * 0.31, false],
        [w * 0.48, l * 0.31, false],
      ] as const) {
        ctx.save();
        ctx.translate(wx, wy);
        if (isFront) ctx.rotate(steeringAngle);
        ctx.fillRect(-tw * 0.5, -tl * 0.5, tw, tl);
        ctx.restore();
      }
    }

    // 4. Chassis Base + Distinct Indian Vehicle Styling
    if (kind === 'auto') {
      // Iconic Pune Yellow-and-Black Auto Rickshaw!
      ctx.fillStyle = '#facc15';
      this.roundRect(ctx, -w * 0.48, -l * 0.48, w * 0.96, l * 0.96, w * 0.28);
      ctx.fill();
      // Black canopy top with 2.5D roof shift
      ctx.fillStyle = '#18181b';
      this.roundRect(ctx, -w * 0.44, -l * 0.16, w * 0.88, l * 0.6, w * 0.18);
      ctx.fill();
      // Windshield
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-w * 0.34, -l * 0.3, w * 0.68, l * 0.14);
    } else if (kind === 'cement_mixer') {
      // Orange-and-white Concrete Mixer with rotating striped drum!
      ctx.fillStyle = '#334155';
      ctx.fillRect(-w * 0.46, -l * 0.48, w * 0.92, l * 0.96);
      // Front cab
      ctx.fillStyle = '#ea580c';
      this.roundRect(ctx, -w * 0.48, -l * 0.49, w * 0.96, l * 0.28, 3);
      ctx.fill();
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(-w * 0.42, -l * 0.45, w * 0.84, l * 0.2);
      // Mixer drum with diagonal white stripe
      ctx.fillStyle = '#f97316';
      this.roundRect(ctx, -w * 0.44, -l * 0.16, w * 0.88, l * 0.58, w * 0.35);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-w * 0.4, l * 0.04, w * 0.8, l * 0.16);
    } else if (kind === 'tata_truck') {
      // Classic Indian Tata Cargo Truck (saffron/colored cab + tarpaulin/open ribbed cargo bed)
      ctx.fillStyle = '#d97706';
      this.roundRect(ctx, -w * 0.48, -l * 0.49, w * 0.96, l * 0.27, 3);
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.fillRect(-w * 0.4, -l * 0.46, w * 0.8, l * 0.09);
      ctx.fillStyle = color;
      this.roundRect(ctx, -w * 0.49, -l * 0.19, w * 0.98, l * 0.68, 2);
      ctx.fill();
      // Cargo ribs
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.2;
      for (let ry = -l * 0.12; ry < l * 0.44; ry += l * 0.14) {
        ctx.beginPath();
        ctx.moveTo(-w * 0.45, ry);
        ctx.lineTo(w * 0.45, ry);
        ctx.stroke();
      }
    } else if (kind === 'pmpml_bus' || kind === 'shivneri_bus') {
      // Pune PMPML City Bus / Shivneri AC Volvo Coach
      ctx.fillStyle = color;
      this.roundRect(ctx, -w * 0.49, -l * 0.5, w * 0.98, l, 4);
      ctx.fill();
      // 2.5D roof with AC pods
      ctx.fillStyle = kind === 'shivneri_bus' ? '#e2e8f0' : color;
      this.roundRect(ctx, -w * 0.46, -l * 0.47, w * 0.92, l * 0.94, 3);
      ctx.fill();
      if (kind === 'shivneri_bus') {
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(-w * 0.47, -l * 0.42, w * 0.94, l * 0.12);
        ctx.fillStyle = '#cbd5e1';
        this.roundRect(ctx, -w * 0.3, -l * 0.15, w * 0.6, l * 0.35, 3);
        ctx.fill();
      } else {
        // White PMPML roof stripe
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-w * 0.34, -l * 0.36, w * 0.68, l * 0.72);
      }
      // Front panoramic windshield
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-w * 0.42, -l * 0.49, w * 0.84, l * 0.08);
    } else {
      // Modern Indian Cars (Swift, Fortuner, Creta, i20 WRC, Nano)
      ctx.fillStyle = color;
      this.roundRect(ctx, -w * 0.48, -l * 0.49, w * 0.96, l * 0.98, Math.min(w * 0.28, 6));
      ctx.fill();

      // Metallic shoulders, moulded bonnet and reflective glass (skip sub-pixel gradients on tiny far cars).
      const rich = isPlayer || (w >= 16 && this.budget >= 1.1);
      const finish = rich ? (() => {
        const g = ctx.createLinearGradient(-w*.5,0,w*.5,0);
        g.addColorStop(0,'#0005');g.addColorStop(.13,'#fff8');g.addColorStop(.29,'#fff1');
        g.addColorStop(.7,'#0001');g.addColorStop(.88,'#0004');g.addColorStop(1,'#0009');
        return g;
      })() : '#0002';
      ctx.fillStyle=finish;ctx.fill();
      ctx.fillStyle='#172434';
      for(const side of [-1,1]){
        ctx.fillRect(side*w*.49-w*.09,-l*.17,w*.18,l*.055);
        ctx.fillStyle='#faffff';ctx.fillRect(side*w*.3-w*.1,-l*.46,w*.2,l*.045);
        ctx.fillStyle='#172434';
      }
      ctx.fillRect(-w*.14,-l*.48,w*.28,l*.035);
      if (rich) {
        const glass=ctx.createLinearGradient(-w*.38,-l*.25,w*.18,l*.25);
        glass.addColorStop(0,'#141e2c');glass.addColorStop(.16,'#658396');glass.addColorStop(.23,'#39526a');
        glass.addColorStop(.52,'#0a1624');glass.addColorStop(1,'#2b475e');
        ctx.fillStyle=glass;
      } else {
        ctx.fillStyle='#17293c';
      }
      this.roundRect(ctx, -w * 0.4, -l * 0.24, w * 0.8, l * 0.58, 4);
      ctx.fill();

      // 2.5D Parallax Roof panel + dynamic suspension body roll & brake dive / launch squat
      const rx = ux*.58 + bodyRoll * 0.16 * z;
      const ry = Math.max(-l*.155,Math.min(l*.155,uy*.55)) - bodyPitch * 0.14 * z;
      ctx.fillStyle = kind === 'creta' ? '#181c22' : color;
      this.roundRect(ctx, -w * 0.36 + rx, -l * 0.1 + ry, w * 0.72, l * 0.36, 3);
      ctx.fill();

      ctx.fillStyle=finish;ctx.fill();
      ctx.fillStyle='#ffffff4d';
      ctx.fillRect(-w*.32+rx,-l*.087+ry,w*.64,1);
      ctx.fillStyle='#1d2736';
      ctx.fillRect(-w*.15,l*.415,w*.3,l*.036);

      // Side glass pillars, roof seams, wipers and an inset rear number plate.
      for (const side of [-1,1]) {
        ctx.fillStyle = '#0d1723';
        ctx.fillRect(w * side * .375 - .7, l * .045, 1.4, l * .055);
        ctx.fillStyle = '#12233866';
        ctx.fillRect(w * side * .3 + rx, -l * .07 + ry, Math.max(.65,w*.024), l*.29);
        ctx.fillStyle = '#eef7ff91';
        ctx.fillRect(w * side * .43 - w*.045, -l*.34, w*.09, l*.024);
      }
      ctx.fillStyle = '#101a26';
      ctx.fillRect(-w*.115,l*.42,w*.23,l*.026);
      if (isPlayer || this.budget > 1) {
        const sweep = this.rainy ? .5+.5*Math.sin(this.clock*.009) : 0;
        ctx.strokeStyle = '#07111ed6'; ctx.lineWidth = Math.max(.75,w*.027);
        ctx.beginPath();
        for (const start of [-.32,.015]) {
          ctx.moveTo(w*start,-l*.215);
          ctx.lineTo(w*(start+.28-.17*sweep),-l*(.213-.1*sweep));
        }
        ctx.stroke();
        if (this.night && lamp > 0) {
          ctx.fillStyle = 'rgba(255,220,143,' + lamp*.32 + ')';
          ctx.fillRect(-w*.32+rx,-l*.08+ry,w*.64,l*.31);
        }
      }
      // i20 WRC rally stripes & rear wing
      if (kind === 'i20') {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(-w * 0.12 + rx, -l * 0.48, w * 0.24, l * 0.94);
        ctx.fillStyle = '#111827';
        ctx.fillRect(-w * 0.48, l * 0.38, w * 0.96, l * 0.1);
      }
      // Fortuner silver roof rails
      if (kind === 'fortuner') {
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-w * 0.3 + rx, -l * 0.12 + ry);
        ctx.lineTo(-w * 0.3 + rx, l * 0.26 + ry);
        ctx.moveTo(w * 0.3 + rx, -l * 0.12 + ry);
        ctx.lineTo(w * 0.3 + rx, l * 0.26 + ry);
        ctx.stroke();
      }
      // Subtle player highlight outline
      if (isPlayer) {
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.55)';
        ctx.lineWidth = 1.4;
        this.roundRect(ctx, -w * 0.5, -l * 0.51, w, l * 1.02, Math.min(w * 0.28, 6));
        ctx.stroke();
      }
    }

    if (isPlayer && this.damage >= .25) {
      drawFracture(ctx,w,l,this.damage);
    }
    if (this.night || broken) {
      ctx.fillStyle = broken ? '#160f16' : '#fffbd9';
      ctx.fillRect(-w * .4, -l * .48, w * .26, Math.max(2, z * .16));
      ctx.fillStyle = '#fffbd9';
      ctx.fillRect(w * .14, -l * .48, w * .26, Math.max(2, z * .16));
    }
    if (isPlayer && this.damage > .07) {
      ctx.save();
      ctx.lineWidth = Math.max(1, z * .09);
      for (let i = 0; i < Math.ceil(this.damage * 8); i++) {
        const dx = ((i * 7) % 11 / 13 - .4) * w, dy = ((i * 5) % 13 / 16 - .39) * l;
        ctx.strokeStyle = i % 2 ? '#e2e7efcf' : '#181721de';
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx + w * .08, dy + l * .06);
        ctx.lineTo(dx - w * .06, dy + l * .13);
        ctx.stroke();
      }
      if (this.damage >= .65 && !this.calm) {
        for (let i = 0; i < 9; i++) {
          const t = (this.clock / 940 + i / 9) % 1;
          ctx.fillStyle = 'rgba(28,31,36,' + .54 * (1 - t) + ')';
          ctx.beginPath();
          ctx.arc(-w * .29 - w * t * .6 + Math.sin(10*t) * w * .12, l * (t * 1.7 - .39), w * (.11 + .51*t), 0, 2*Math.PI);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    // 5. Glowing Brake Lights (tail) & Flashing Amber Turn Indicators!
    const tailY = l * 0.47;
    if ((braking || this.night) && !(isPlayer && this.damage>.54)) {
      if (braking && this.budget >= 1) {
        ctx.fillStyle = '#ff383044';
        ctx.fillRect(-w * 0.48, tailY - 4.5, w * 0.36, 8.5);
        ctx.fillRect(w * 0.12, tailY - 4.5, w * 0.36, 8.5);
      }
      ctx.fillStyle = braking ? '#ff4735' : '#bd1820';
      ctx.fillRect(-w * 0.42, tailY - 2, w * 0.24, 3.5);
      ctx.fillRect(w * 0.18, tailY - 2, w * 0.24, 3.5);
    } else if (Math.abs(uy)<.35) {
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(-w * 0.4, tailY - 1.5, w * 0.2, 2.5);
      ctx.fillRect(w * 0.2, tailY - 1.5, w * 0.2, 2.5);
    }

    if (blinker !== 0) {
      const bx = blinker < 0 ? -w * 0.46 : w * 0.34;
      if (this.budget >= 1) {
        ctx.fillStyle = '#f59e0b44';
        ctx.fillRect(bx - 2, tailY - 4.5, w * 0.14 + 4, 8);
        ctx.fillRect(bx - 2, -l * 0.49 - 2, w * 0.14 + 4, 8);
      }
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(bx, tailY - 2.5, w * 0.14, 4);
      ctx.fillRect(bx, -l * 0.49, w * 0.14, 4);
    }

    ctx.restore();
  }

  private gantries(): Array<{ s: number; label: string; bg?: string }> {
    return [
      { s: 115, label: this.route.code + '  |  ' + this.route.name.toUpperCase() + ' ' + ((this.length-115)/1000).toFixed(1) + ' KM' },
      { s: 910, label: this.route.work.toUpperCase()+' AHEAD' },
      { s: 2080, label: this.route.landmark.toUpperCase()+'  |  '+this.route.name.toUpperCase() + ' ' + ((this.length-2080)/1000).toFixed(1) + ' KM' },
      { s: this.length, label: this.route.name.toUpperCase() + '  |  FINISH', bg: '#0b663a' },
    ].filter(g=>g.s<=this.length && !sections[this.course].some(z=>z.kind==='tunnel' && g.s>z.start && g.s<z.end));
  }

  private drawOverheadStructures(ctx: CanvasRenderingContext2D, minS: number, maxS: number): void {
    // 1. Pune Metro Line 3 Elevated Viaduct (Right / West side, s = 980..2240m)
    const m0 = Math.max(980, minS);
    const m1 = Math.min(2240, maxS);
    if (this.route === courses.city && m1 > m0) {
      const metroLat = -TD_MAIN_LEFT_EDGE + 9.2;
      // Viaduct shadow cast onto right edge
      this.drawRibbon(ctx, m0, m1, metroLat - 2.4, metroLat + 4.8, 'rgba(15, 18, 22, 0.24)', 18);
      // Concrete deck + Pink Pune Metro Line 3 fascia strip
      this.drawRibbon(ctx, m0, m1, metroLat - 3.6, metroLat + 3.6, '#c8c3ba', 18);
      this.drawRibbon(ctx, m0, m1, metroLat - 3.7, metroLat - 3.0, '#ec4899', 18);
      // Balewadi Stadium Metro Station canopy at s = 1520m
      if (maxS > 1480 && minS < 1560) {
        this.drawRibbon(ctx, 1492, 1548, metroLat - 5.2, metroLat + 5.2, '#1e3a5f', 14);
      }
    }

    // 2. Overhead NH-48 Pune Gantries + Radha Chowk Finish Skywalk
    const gantries = this.gantries();
    for (const g of gantries) {
      if (g.s < minS || g.s > maxS) continue;
      const cx = this.route.x(g.s);
      const [lx, sy] = this.toScreen(cx + TD_MAIN_LEFT_EDGE - 0.6, g.s);
      const [rx] = this.toScreen(cx - TD_MEDIAN_HALF + 0.6, g.s);
      const ratio = this.scaleAt(g.s) / 18;
      ctx.save();
      ctx.translate(lx,sy);
      ctx.scale(1,ratio);
      ctx.translate(-lx,-sy);
      ctx.globalAlpha = .16 + .84 * Math.min(1,Math.abs(g.s-this.camS)/13);
      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(lx, sy + 6, rx - lx, 14);
      ctx.fillStyle='#657280';
      for(const x of [lx,rx-2])ctx.fillRect(x,sy-60,2,60);
      ctx.translate(0,-60);
      // Green NHAI gantry board
      ctx.fillStyle = g.bg ?? '#0c6639';
      ctx.fillRect(lx, sy - 10, rx - lx, 20);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(lx + 1, sy - 9, rx - lx - 2, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.label, (lx + rx) * 0.5, sy,rx-lx-8);
      ctx.restore();
    }
  }

  private onPass(s: number) {
    return this.course === 'hills' && s >= firstHairpin - 45 && s <= lastHairpin + 15;
  }

  private passPoint(s: number, side: number): [number, number] {
    const lateral = side > 0 ? -1.1 : this.serviceClosed ? -15.4 : TD_SERVICE_OUTER - .5;
    const enterApproach = Math.max(0, firstHairpin - 45 - s);
    const exitApproach = Math.max(0, s - (lastHairpin + 15));
    const approach = Math.max(enterApproach, exitApproach);
    const shoulder = approach > 0 && side > 0 ? Math.min(22, approach * .55) : 0;
    return this.toScreen(this.route.x(s) + lateral + shoulder + side * approach * approach * .07, s);
  }

  // Valley backdrop + continuous stone masonry retaining wall & rocky/forested mountainside
  // escarpment underneath the exposed edges of the mountain switchback pass.
  private drawPassValley(ctx: CanvasRenderingContext2D, near: number, far: number, fp: boolean) {
    const passStart = firstHairpin - 45;
    const passEnd = lastHairpin + 15;
    if (this.course !== 'hills' || far < passStart || near > passEnd) return;
    const w = this.width, h = this.height;
    const heading = this.turn.heading + this.slope;
    const low = Math.max(passStart, near);
    const high = Math.min(passEnd, far);
    if (high <= low + 1) return;

    for (const side of [-1, 1]) {
      const point = (s: number) => this.passPoint(s, side);
      const outside = side > 0 ? w * 2 : -w;
      const samples: Array<{ s: number; x: number; y: number; z: number }> = [];
      for (let s = low; s < high; s += 3) {
        const [x, y] = point(s);
        samples.push({ s, x, y, z: this.scaleAt(s) });
      }
      {
        const [x, y] = point(high);
        samples.push({ s: high, x, y, z: this.scaleAt(high) });
      }

      ctx.save();
      ctx.beginPath();
      if (low > passStart) {
        // Already on the ghat pass: extend valley clip cleanly below the bottom viewport edge
        // so unclipped ground/opposing lanes never peek into the lower corners.
        ctx.moveTo(outside, h + 60);
        ctx.lineTo(samples[0].x, h + 60);
        ctx.lineTo(samples[0].x, samples[0].y);
      } else {
        ctx.moveTo(outside, samples[0].y - 18);
        ctx.lineTo(samples[0].x, samples[0].y);
      }
      for (let i = 1; i < samples.length; i++) ctx.lineTo(samples[i].x, samples[i].y);
      // Extend valley clip cleanly to the top of the horizon band so base canvas never peeks through
      const topCapY = Math.min(samples[samples.length - 1].y, this.horizon * h);
      ctx.lineTo(samples[samples.length - 1].x, topCapY);
      ctx.lineTo(outside, topCapY);
      ctx.closePath();
      ctx.clip();

      // 1. Seamless Gemini Sahyadri valley panorama aligned with the horizon (for drop-off sides).
      drawValley(ctx, w, h, heading, this.horizon * h, this.night, this.rainy);

      const isMountainSide = (s: number) => sections.hills.some(
        z => z.kind === 'hairpin' && z.direction === side && s >= z.start - 35 && s <= z.end + 35,
      );

      // 2. On the OUTSIDE (valley drop-off) segments, draw a crisp stone-masonry retaining wall
      // with a soft feathered shadow gradient into the misty Sahyadri valley (no stretched rock).
      for (let i = samples.length - 1; i > 0; i--) {
        const a = samples[i - 1], b = samples[i];
        const midS = (a.s + b.s) * .5;
        if (isMountainSide(midS)) continue;
        if (Math.max(a.x, b.x) < -a.z * 2 || Math.min(a.x, b.x) > w + a.z * 2) continue;
        const wallA = Math.max(2, a.z * (fp ? 1.8 : 2.1));
        const wallB = Math.max(2, b.z * (fp ? 1.8 : 2.1));
        const skirtA = wallA + Math.max(8, a.z * 5.2);
        const skirtB = wallB + Math.max(8, b.z * 5.2);

        // Soft feathered embankment shadow beneath the retaining wall (melts smoothly into valley)
        const shadowGrad = ctx.createLinearGradient(0, Math.min(a.y + wallA, b.y + wallB), 0, Math.max(a.y + skirtA, b.y + skirtB));
        shadowGrad.addColorStop(0, this.night ? 'rgba(6, 14, 24, 0.72)' : this.rainy ? 'rgba(32, 44, 50, 0.52)' : 'rgba(30, 46, 32, 0.56)');
        shadowGrad.addColorStop(0.55, this.night ? 'rgba(8, 18, 30, 0.32)' : this.rainy ? 'rgba(48, 64, 72, 0.22)' : 'rgba(42, 62, 44, 0.24)');
        shadowGrad.addColorStop(1, 'rgba(42, 62, 44, 0)');
        ctx.fillStyle = shadowGrad;
        ctx.beginPath();
        ctx.moveTo(a.x + side * a.z * .2, a.y + wallA - 1);
        ctx.lineTo(b.x + side * b.z * .2, b.y + wallB - 1);
        ctx.lineTo(b.x + side * b.z * 1.4, b.y + skirtB);
        ctx.lineTo(a.x + side * a.z * 1.4, a.y + skirtA);
        ctx.closePath();
        ctx.fill();

        const lit = side > 0;
        // Crisp weathered stone-masonry retaining wall body
        ctx.fillStyle = this.night
          ? (lit ? '#1c2734' : '#141e29')
          : this.rainy
            ? (lit ? '#576064' : '#434c51')
            : (lit ? '#7d7566' : '#5f5c53');
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(b.x + side * b.z * .22, b.y + wallB);
        ctx.lineTo(a.x + side * a.z * .22, a.y + wallA);
        ctx.closePath();
        ctx.fill();

        // Concrete road-deck coping lip
        ctx.fillStyle = this.night ? '#2c3948' : this.rainy ? '#7e8688' : '#b2aa97';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(b.x, b.y + Math.max(1, b.z * .28));
        ctx.lineTo(a.x, a.y + Math.max(1, a.z * .28));
        ctx.closePath();
        ctx.fill();

        // Periodic stone buttress ribs every ~9m
        if (Math.floor(a.s / 9) !== Math.floor(b.s / 9) && a.z > 2.2) {
          ctx.fillStyle = this.night ? '#111924' : 'rgba(24, 30, 28, 0.34)';
          ctx.fillRect(a.x - a.z * .08, a.y + a.z * .24, a.z * .22, wallA * .88);
        }
      }

      // 3. On the INSIDE of each hairpin, fill the mountain spur with solid forested Sahyadri
      // highland terrain and world-anchored 2.5D canopy trees so the inside of a bend reads
      // as a solid wooded mountain peak rather than a hollow valley behind a thin cliff wall.
      if (!fp) {
        const prevShade = this.shade;
        this.shade = this.night ? (this.rainy ? .38 : .45) : this.rainy ? .82 : 1;
        const tiles = this.treeTiles();
        const lateral = side > 0 ? -1.1 : this.serviceClosed ? -15.4 : TD_SERVICE_OUTER - .5;
        for (const zone of sections.hills) {
          if (zone.kind !== 'hairpin' || zone.direction !== side) continue;
          const z0 = zone.start - 35, z1 = zone.end + 35;
          // Skip distant future hairpins near the horizon so they never draw a thin green bar across the current valley
          if (z0 > this.eye + 135) continue;
          const zLow = Math.max(low, z0), zHigh = Math.min(high, z1);
          if (zHigh <= zLow + 2) continue;

          const spurPts: Array<{ s: number; x: number; y: number; z: number }> = [];
          for (let s = zLow; s < zHigh; s += 4) {
            const [x, y] = point(s);
            spurPts.push({ s, x, y, z: this.scaleAt(s) });
          }
          {
            const [x, y] = point(zHigh);
            spurPts.push({ s: zHigh, x, y, z: this.scaleAt(zHigh) });
          }

          const firstPt = spurPts[0], lastPt = spurPts[spurPts.length - 1];
          const minY = spurPts.reduce((m, p) => Math.min(m, p.y), h);
          const nearBottom = zLow > z0 + 1;
          const farOffscreen = zHigh < z1 - 1 || (lastPt.x - w * .5) * side > w * .38;
          const maxY = nearBottom ? Math.max(h + 40, firstPt.y + 40) : Math.max(firstPt.y, lastPt.y) + 20;

          // Build organic undulating outer hillside ridge when start/end of spur is visible on screen
          const ridgeEdge = (anchor: { x: number; y: number; z: number }, upward: boolean) => {
            const pts: Array<[number, number]> = [];
            for (let k = 1; k <= 8; k++) {
              const t = k / 8;
              const rx = anchor.x + (outside - anchor.x) * t;
              const slope = upward ? -t * Math.min(110, anchor.z * 9) : t * Math.min(90, anchor.z * 8);
              const wave = Math.sin(k * 1.45 + zone.start) * Math.min(18, anchor.z * 1.6);
              pts.push([rx, anchor.y + slope + wave]);
            }
            return pts;
          };
          const nearRidge = !nearBottom ? ridgeEdge(firstPt, false) : [];
          const farRidge = !farOffscreen ? ridgeEdge(lastPt, false) : [];

          // Solid mountain plateau polygon bounded strictly to this hairpin's depth span
          ctx.save();
          ctx.beginPath();
          if (nearBottom) {
            ctx.moveTo(outside, h + 60);
            ctx.lineTo(firstPt.x, h + 60);
            ctx.lineTo(firstPt.x, firstPt.y);
          } else {
            ctx.moveTo(firstPt.x, firstPt.y);
          }
          for (let i = 1; i < spurPts.length; i++) ctx.lineTo(spurPts[i].x, spurPts[i].y);
          if (farOffscreen) {
            ctx.lineTo(outside, lastPt.y);
          } else {
            for (const [rx, ry] of farRidge) ctx.lineTo(rx, ry);
          }
          if (nearBottom) {
            ctx.lineTo(outside, h + 60);
          } else {
            for (let i = nearRidge.length - 1; i >= 0; i--) ctx.lineTo(nearRidge[i][0], nearRidge[i][1]);
          }
          ctx.closePath();
          ctx.clip();

          // Warm golden-hour forested Sahyadri mountain surface gradient
          const hillGrad = ctx.createLinearGradient(
            side > 0 ? w * .38 : w * .62,
            minY,
            side > 0 ? w : 0,
            maxY,
          );
          if (this.night) {
            hillGrad.addColorStop(0, '#192a2c');
            hillGrad.addColorStop(0.5, '#122026');
            hillGrad.addColorStop(1, '#0b151e');
          } else if (this.rainy) {
            hillGrad.addColorStop(0, '#4d614e');
            hillGrad.addColorStop(0.5, '#3b4e42');
            hillGrad.addColorStop(1, '#2b3c35');
          } else {
            hillGrad.addColorStop(0, '#627342');
            hillGrad.addColorStop(0.38, '#465d38');
            hillGrad.addColorStop(0.75, '#334a30');
            hillGrad.addColorStop(1, '#243726');
          }
          ctx.fillStyle = hillGrad;
          ctx.fillRect(0, Math.max(0, minY - 40), w, maxY - Math.max(0, minY - 40) + 80);

          // Soft painterly sunlit hill contour bands following the mountain curvature
          for (let band = 0; band < 3; band++) {
            const offsetM = 8 + band * 13;
            ctx.beginPath();
            for (let i = 0; i < spurPts.length; i++) {
              const p = spurPts[i];
              const wave = Math.sin(p.s * .07 + band * 1.9) * 3.5;
              const bx = p.x + side * p.z * (offsetM + wave);
              const by = p.y + p.z * (band * 1.5);
              if (i === 0) ctx.moveTo(bx, by); else ctx.lineTo(bx, by);
            }
            ctx.lineTo(outside, lastPt.y + 20);
            ctx.lineTo(outside, nearBottom ? h + 60 : firstPt.y);
            ctx.closePath();
            ctx.fillStyle = this.night
              ? ['rgba(20,38,44,0.32)', 'rgba(14,26,34,0.36)', 'rgba(10,18,28,0.40)'][band]
              : this.rainy
                ? ['rgba(60,78,66,0.32)', 'rgba(46,62,54,0.34)', 'rgba(34,48,44,0.38)'][band]
                : ['rgba(94,112,60,0.28)', 'rgba(60,84,48,0.32)', 'rgba(38,60,38,0.36)'][band];
            ctx.fill();
          }

          // World-anchored dense multi-row stylized Sahyadri forest covering the mountaintop
          const sMinTree = Math.max(z0 + 3, Math.floor((zLow - 10) / 6) * 6);
          const sMaxTree = Math.min(z1 - 3, Math.ceil(zHigh / 6) * 6);
          for (let s = sMaxTree; s >= sMinTree; s -= 6) {
            const z = this.scaleAt(Math.max(this.camS - this.depth * .42, s));
            if (z < 1.1) continue;
            const ramp = Math.max(0, Math.min(1, (s - z0) / 38, (z1 - s) / 38));
            if (ramp < .12) continue;
            const baseElev = ramp * 8.2;
            for (let row = 0; row < 6; row++) {
              const hash = Math.abs(Math.imul(s * 17 + row * 101, 1597334677));
              const jitterS = ((hash % 11) / 11 - .5) * 4.5;
              const ts = Math.max(z0 + 2, Math.min(z1 - 2, s + jitterS));
              const depthM = 3.8 + row * 7.4 + ((hash >> 4) % 9) * .6;
              const elev = baseElev + Math.min(11, row * 2.0);
              const [tx, ty] = this.toScreen(this.route.x(ts) + lateral + side * depthM, ts, elev);
              const tz = this.scaleAt(Math.max(this.camS - this.depth * .42, ts));
              const sz = tz * (5.8 + ((hash >> 8) % 7) * .55) * (.58 + .42 * ramp);
              if (tx + sz < -20 || tx - sz > w + 20 || ty + sz < -20 || ty - sz > h + 40) continue;
              // Soft dappled shadow beneath each hilltop canopy
              ctx.fillStyle = this.night ? 'rgba(4,10,18,0.32)' : 'rgba(18,30,20,0.16)';
              ctx.beginPath();
              ctx.ellipse(tx + side * sz * .06, ty + sz * .24, sz * .44, sz * .26, 0, 0, Math.PI * 2);
              ctx.fill();
              ctx.drawImage(tiles[hash % 3], tx - sz * .5, ty - sz * .62, sz, sz);
            }
          }

          ctx.restore();

          // Soft wooded tree-line crowning any visible spur transition edge (breaks up ridge silhouettes)
          for (const [ridgePts, anchorZ] of [[nearRidge, firstPt.z], [farRidge, lastPt.z]] as const) {
            for (let i = 0; i < ridgePts.length; i++) {
              const [rx, ry] = ridgePts[i];
              if (rx < -80 || rx > w + 80) continue;
              const sz = Math.max(24, anchorZ * (5.2 + (i % 3) * 1.1));
              ctx.drawImage(tiles[(i + Math.round(zone.start)) % 3], rx - sz * .5, ry - sz * .62, sz, sz);
            }
          }
        }
        this.shade = prevShade;
      }

      ctx.restore();
    }
  }

  // Inside rock-cut cliffs, metallic guardrails, and natural wooded hillside spurs at the
  // start and end of the mountain switchback pass. In FPV, inside cliffs are pushed into
  // the depth-sorted queue so near rock walls naturally occlude distant hairpins & barriers.
  private drawPassCliffs(
    ctx: CanvasRenderingContext2D,
    near: number,
    far: number,
    fp: boolean,
    queue?: { s: number; clipS?: number; draw: () => void }[],
  ) {
    const passStart = firstHairpin - 45;
    const passEnd = lastHairpin + 15;
    if (this.course !== 'hills' || far < passStart - 85 || near > passEnd + 95) return;
    const w = this.width;
    const low = Math.max(passStart - 60, near);
    const high = Math.min(passEnd + 80, far);
    const cliffMaxS = this.camS + (fp ? 230 : this.depth * 3.2);
    const tiles = this.treeTiles();

    const drawGuardrailSegment = (side: number, a: number, b: number) => {
      const [x, y] = this.passPoint(a, side), [u, v] = this.passPoint(b, side);
      const z = this.scaleAt(a), q = this.scaleAt(b);
      if (Math.max(x, u) < -z || Math.min(x, u) > w + z) return;
      const distAlpha = Math.max(.28, 1 - Math.max(0, a - this.eye - 110) / 170);
      ctx.save();
      ctx.globalAlpha = distAlpha;
      // Steel post anchored into retaining wall coping
      ctx.fillStyle = this.T('#333d44');
      ctx.fillRect(x - .075 * z, y - z * .92, .15 * z, z * .96);
      // 3-band W-beam metallic rail (sunlit top lip, shaded mid groove, lower flange)
      ctx.beginPath();
      ctx.moveTo(x, y - z * .92); ctx.lineTo(u, v - q * .92);
      ctx.lineTo(u, v - q * .56); ctx.lineTo(x, y - z * .56); ctx.closePath();
      ctx.fillStyle = this.T('#c7ccc7'); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, y - z * .78); ctx.lineTo(u, v - q * .78);
      ctx.lineTo(u, v - q * .68); ctx.lineTo(x, y - z * .68); ctx.closePath();
      ctx.fillStyle = this.T('#6d787d'); ctx.fill();
      // Warm amber / white roadside delineator reflector
      ctx.fillStyle = Math.floor(b / 4) % 2 ? '#fff4c4' : '#eca42a';
      ctx.fillRect(x - z * .11, y - z * .98, z * .22, z * .2);
      ctx.restore();
    };

    const drawCliffSlice = (side: number, a: number, b: number, haM: number, hbM: number, idx: number, crownTree: boolean) => {
      const [ax, ay] = this.passPoint(a, side), [bx, by] = this.passPoint(b, side);
      const za = this.scaleAt(a), zb = this.scaleAt(b);
      if (Math.max(ax, bx) < -za * 7 || Math.min(ax, bx) > w + za * 7) return;
      const ha = za * haM * (fp ? 1 : .82), hb = zb * hbM * (fp ? 1 : .82);
      const tx = ax + side * ha * .34, ux = bx + side * hb * .34;

      // Grounded concrete drainage gutter & soft contact shadow along the cliff toe
      const reach = Math.min(3.5, haM * .32);
      ctx.fillStyle = 'rgba(14, 20, 24, 0.26)';
      ctx.beginPath();
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.lineTo(bx - side * zb * Math.min(3.5, hbM * .32), by);
      ctx.lineTo(ax - side * za * reach, ay);
      ctx.closePath();
      ctx.fill();

      const shade = this.night ? .72 : this.rainy ? .38 : .06 + .06 * Math.cos(b * .15);
      rockFace(ctx, [tx, ay - ha], [ux, by - hb], [ax, ay], [bx, by], idx / 6, (idx + 1) / 6, shade, 'hills');

      // Concrete drainage curb lip seating the rock neatly against the asphalt shoulder
      ctx.fillStyle = this.T('#8e8b80');
      ctx.beginPath();
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.lineTo(bx - side * zb * .28, by); ctx.lineTo(ax - side * za * .28, ay);
      ctx.closePath();
      ctx.fill();

      if (crownTree && hb > 2.4 * zb) {
        const size = Math.min(hb * .82, zb * (3.0 + .9 * Math.sin(b * .43)));
        ctx.drawImage(tiles[Math.abs(Math.round(b)) % 3], ux - size * .5, by - hb - size * .78, size, size);
      }
    };

    for (const side of [-1, 1]) {
      // 1. Metallic guardrails along exposed drop-off edges of the ghat pass (capped before horizon mist)
      // Use finer 2m steps in FPV and sort by far end `s` so railings never paint over adjacent cars.
      const railStep = fp ? 2 : 4;
      const railHigh = Math.min(passEnd, high, cliffMaxS);
      for (let s = Math.floor(railHigh / railStep) * railStep; s > Math.max(passStart, low); s -= railStep) {
        const a = Math.max(passStart, low, s - railStep);
        if (s <= a) continue;
        // Skip guardrail anywhere a hairpin inside rock-cut cliff stands on this side (including full 35m tapers)
        const againstCliff = sections.hills.some(
          z => z.kind === 'hairpin' && z.direction === side && s > z.start - 35 && a < z.end + 35,
        );
        if (againstCliff) continue;
        const fade = Math.max(0, Math.min(1, (cliffMaxS - a) / 36));
        const drawRail = () => {
          if (fade <= .04) return;
          ctx.save();
          ctx.globalAlpha = fade;
          drawGuardrailSegment(side, a, s);
          ctx.restore();
        };
        if (queue) {
          queue.push({ s: fp ? s : a, draw: drawRail });
        } else {
          drawRail();
        }
      }

      // 2. Natural wooded rocky hillside spurs screening both sides at the ghat pass entry
      // so the transition from wooded hills into the cliff-side switchbacks has zero hard seam.
      if (passStart + 12 >= low && passStart - 60 <= high) {
        if (side > 0) {
          const spurStart = passStart - 56, spurEnd = passStart + 12;
          for (let s = Math.min(spurEnd, Math.floor(high / 6) * 6); s > Math.max(spurStart, low); s -= 6) {
            const a = Math.max(spurStart, low, s - 6);
            const ramp = (v: number) => Math.max(0, Math.min(1, (v - spurStart) / 48));
            const haM = ramp(a) * (7.2 + 1.4 * Math.sin(a * .22));
            const hbM = ramp(s) * (7.2 + 1.4 * Math.sin(s * .22));
            const drawSpur = () => {
              const [ax, ay] = this.toScreen(this.route.x(a) - 1.1 + (1 - ramp(a)) * 18, a);
              const [bx, by] = this.toScreen(this.route.x(s) - 1.1 + (1 - ramp(s)) * 18, s);
              const za = this.scaleAt(a), zb = this.scaleAt(s);
              const ha = za * haM * (fp ? 1 : .82), hb = zb * hbM * (fp ? 1 : .82);
              const shade = this.night ? .72 : this.rainy ? .38 : .08;
              rockFace(ctx, [ax + za * 16, ay - ha], [bx + zb * 16, by - hb], [ax, ay], [bx, by], 0, .6, shade, 'hills');
              if (ramp(s) > .22) {
                for (let k = 0; k < 5; k++) {
                  const t = k / 3.8;
                  const tx = ax + (bx - ax) * .5 + zb * (2.5 + t * 15);
                  const ty = ay + (by - ay) * .5 - hb * (.55 + Math.min(.45, t * .45));
                  const sz = zb * (3.8 + ramp(s) * 2.4 + 1.2 * Math.sin(s + k * 2));
                  ctx.drawImage(tiles[Math.abs(Math.round(s + k)) % 3], tx - sz * .5, ty - sz * .88, sz, sz);
                }
              }
            };
            if (queue) queue.push({ s: fp ? s : a, draw: drawSpur });
            else drawSpur();
          }
        } else {
          // Soft wooded shoulder on the left flank where the valley drop opens up
          const drawLeftEdge = () => {
            const [bx, by] = this.passPoint(passStart, -1);
            const z = this.scaleAt(passStart);
            for (let k = 0; k < 9; k++) {
              const tx = bx - z * (3.5 + k * 4.8);
              const ty = by - z * (k * .35) + z * Math.sin(k * 1.9) * .9;
              const sz = z * (7.2 + 1.8 * Math.cos(k * 2.3));
              ctx.drawImage(tiles[k % 3], tx - sz * .5, ty - sz * .72, sz, sz);
            }
          };
          if (queue) queue.push({ s: passStart, draw: drawLeftEdge });
          else drawLeftEdge();
        }
      }

      // 3. Wooded summit hillside re-entry after the third hairpin (s = 2450..2535) so
      // the highway flows seamlessly onto solid forested plateau terrain into the finish!
      if (passEnd + 75 >= low && passEnd - 25 <= high) {
        const treeStart = Math.max(low, passEnd - 10);
        const treeEnd = Math.min(high, passEnd + 75);
        for (let s = Math.floor(treeEnd / 5) * 5; s >= treeStart; s -= 5) {
          const ramp = Math.max(0, Math.min(1, (s - (passEnd - 10)) / 50));
          const drawSummitTree = () => {
            const offset = side > 0 ? (15.5 + (1 - ramp) * 3) : (TD_SERVICE_OUTER - 3.5);
            const [x, y] = this.toScreen(this.route.x(s) + offset, s);
            const z = this.scaleAt(s);
            if (x + z * 8 < 0 || x - z * 8 > w) return;
            const sz = z * (4.5 + ramp * 4.5 + 1.3 * Math.sin(s * .23));
            ctx.drawImage(tiles[Math.abs(Math.round(s)) % 3], x - sz * .5, y - sz * .78, sz, sz);
          };
          if (queue) queue.push({ s, draw: drawSummitTree });
          else drawSummitTree();
        }
      }

      // 4. Inside basalt rock-cut cliff walls along each hairpin bend (capped & mist-faded
      // before the far horizon so distant bends never float across the upper sky).
      const cliffHigh = Math.min(high, cliffMaxS);
      for (const zone of sections.hills) {
        if (zone.kind !== 'hairpin' || zone.direction !== side || zone.start - 35 > cliffHigh || zone.end + 35 < low) continue;
        const top = (s: number) => {
          const ramp = Math.max(0, Math.min(1, (s - zone.start + 35) / 48, (zone.end + 35 - s) / 48));
          return ramp * (10.5 + 1.9 * Math.sin(s * .14) + 1.2 * Math.sin(s * .33));
        };
        for (let s = Math.min(zone.end + 35, Math.ceil(cliffHigh / 5) * 5); s > Math.max(zone.start - 35, low); s -= 5) {
          const a = Math.max(low, zone.start - 35, s - 5);
          const b = Math.min(cliffHigh, zone.end + 35, s);
          if (b <= a) continue;
          const idx = ((Math.floor(s / 5) - 1) % 6 + 6) % 6;
          const crown = Math.floor(s / 5) % 2 === 0;
          const fade = Math.max(0, Math.min(1, (cliffMaxS - a) / 38));
          const drawFaded = () => {
            if (fade <= .04) return;
            ctx.save();
            ctx.globalAlpha = fade;
            drawCliffSlice(side, a, b, top(a), top(b), idx, crown);
            ctx.restore();
          };
          if (queue) {
            queue.push({ s: fp ? b : a, draw: drawFaded });
          } else {
            drawFaded();
          }
        }
      }
    }
  }

  // Tapered rock-cut / concrete approach embankments leading smoothly into every tunnel
  // mouth over 52 metres so mountains, headlands & overpasses rise organically from the road.
  private drawTunnelApproach(
    ctx: CanvasRenderingContext2D,
    sim: TopDownSim,
    near: number,
    far: number,
    fp: boolean,
    queue?: { s: number; clipS?: number; draw: () => void }[],
  ) {
    const tunnel = sections[sim.course].find(z => z.kind === 'tunnel');
    if (!tunnel || this.inside) return;
    const aStart = tunnel.start - 54;
    const aEnd = tunnel.start;
    if (aEnd < Math.max(near, this.eye + 1) || aStart > far) return;

    const w = this.width;
    const tiles = this.treeTiles();
    const isCity = this.course === 'city';
    const isCoast = this.course === 'coast';

    for (const side of [-1, 1]) {
      const lat = side < 0 ? TD_SERVICE_OUTER - 1.2 : -TD_SERVICE_OUTER + 1.2;
      const maxH = isCity ? 3.2 : isCoast ? (side < 0 ? 5.0 : 8.8) : 11.2;
      const ramp = (s: number) => {
        const t = Math.max(0, Math.min(1, (s - aStart) / (aEnd - aStart)));
        return t * t * (3 - 2 * t);
      };

      for (let s = Math.min(aEnd, Math.ceil(far / 6) * 6); s > Math.max(aStart, near); s -= 6) {
        const a = Math.max(aStart, near, s - 6);
        const b = Math.min(aEnd, far, s);
        if (b <= a) continue;
        const drawSlice = () => {
          const [ax, ay] = this.toScreen(this.route.x(a) + lat, a);
          const [bx, by] = this.toScreen(this.route.x(b) + lat, b);
          const za = this.scaleAt(a), zb = this.scaleAt(b);
          if (Math.max(ax, bx) < -za * 6 || Math.min(ax, bx) > w + za * 6) return;
          const ha = za * maxH * ramp(a) * (fp ? 1 : .82);
          const hb = zb * maxH * ramp(b) * (fp ? 1 : .82);
          if (hb < 1.5 && ha < 1.5) return;

          if (isCity) {
            // Crisp vertical precast concrete retaining wall with landscaped greenery along the top
            ctx.fillStyle = this.T(side > 0 ? '#656c72' : '#535a61');
            ctx.beginPath();
            ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
            ctx.lineTo(bx + side * zb * .22, by - hb);
            ctx.lineTo(ax + side * za * .22, ay - ha);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = this.T('#a5a7a2');
            ctx.beginPath();
            ctx.moveTo(ax + side * za * .22, ay - ha);
            ctx.lineTo(bx + side * zb * .22, by - hb);
            ctx.lineTo(bx + side * zb * .22, by - hb + Math.max(1, zb * .24));
            ctx.lineTo(ax + side * za * .22, ay - ha + Math.max(1, za * .24));
            ctx.closePath();
            ctx.fill();
            if (ramp(b) > .34 && hb > zb * 1.6) {
              const sz = Math.min(hb * .95, zb * (2.6 + ramp(b) * 1.4));
              ctx.drawImage(tiles[Math.abs(Math.round(b)) % 3], bx + side * zb * 1.8 - sz * .5, by - hb - sz * .78, sz, sz);
            }
          } else {
            const idx = ((Math.floor(s / 6)) % 5 + 5) % 5;
            const shade = this.night ? .72 : this.rainy ? .36 : .06;
            const flareA = side * (ha * .55 + za * 2.2);
            const flareB = side * (hb * .55 + zb * 2.2);
            rockFace(ctx, [ax + flareA, ay - ha], [bx + flareB, by - hb], [ax, ay], [bx, by],
              idx / 5, (idx + 1) / 5, shade, this.course);
            // Seat crest foliage strictly above taller approach slopes so bushes never hang below the parapet.
            if ((!isCoast || side > 0) && ramp(b) > .34 && hb > zb * 2.6) {
              const sz = Math.min(hb * .82, zb * (2.6 + ramp(b) * 2.2));
              ctx.drawImage(tiles[Math.abs(Math.round(b)) % 3], bx + flareB - sz * .5, by - hb - sz * .78, sz, sz);
            }
          }
        };
        if (queue) queue.push({ s: fp ? b : a, clipS: a, draw: drawSlice });
        else drawSlice();
      }
    }
  }

  // Chase camera cutaway. Keep the lanes and cars exposed while the dark
  // lining and lamps replace the open landscape on either side of the bore.
  private drawTunnelLining(ctx: CanvasRenderingContext2D) {
    const zone = sections[this.course].find(z=>z.kind==='tunnel')!;
    const end = Math.min(zone.end, this.eye+160);
    const start = Math.max(zone.start,this.eye-this.depth*.45);
    const edge = (s:number, side:number) => this.toScreen(this.route.x(s) +
      (side<0 ? TD_MAIN_LEFT_EDGE+insetAt(this.course,s) : -TD_MEDIAN_HALF),s);
    const w=this.width, h=this.height;
    ctx.save();
    const exitY = edge(end,1)[1];
    const fade = Math.min(1,(this.eye-zone.start)/5,(zone.end-this.eye)/8);
    ctx.globalAlpha = Math.max(0,fade);
    for (const side of [-1,1]) {
      const outer = side<0 ? -w : w*2;
      ctx.beginPath(); ctx.moveTo(outer,h);
      ctx.lineTo(...edge(start,side));
      for(let s=start+2;s<end;s+=2) ctx.lineTo(...edge(s,side));
      ctx.lineTo(...edge(end,side)); ctx.lineTo(outer,exitY); ctx.closePath();
      ctx.fillStyle='#101822'; ctx.fill();
      for (let s=Math.ceil(end/5)*5;s>start;s-=5) {
        const a=Math.max(start,s-5), b=Math.min(end,s);
        const [x,y]=edge(a,side), [u,v]=edge(b,side);
        const z=this.scaleAt(a), q=this.scaleAt(b);
        // Smooth concrete with a dark walk, high wall and service conduits.
        const band = (from: number,to: number,colour: string) => {
          ctx.fillStyle=colour;
          ctx.beginPath();ctx.moveTo(x+side*z*from,y+1);ctx.lineTo(u+side*q*from,v-1);
          ctx.lineTo(u+side*q*to,v-1);ctx.lineTo(x+side*z*to,y+1);ctx.fill();
        };
        band(0,5,'#1b2936');
        band(.12,.44,'#62666a');
        band(.54,1.6,'#384650');
        band(1.6,3.3,'#26343f');
        band(3.3,5,'#18232d');
        for(const offset of [.18,1.1,2.6,2.85]) {
          ctx.beginPath();ctx.moveTo(x+side*z*offset,y);ctx.lineTo(u+side*q*offset,v);
          ctx.lineWidth=Math.max(1,z*.08);ctx.strokeStyle=offset<1?'#eca539':'#111d25';ctx.stroke();
        }
        ctx.fillStyle='#fff1a8';ctx.fillRect(x,y,side*z*.22,Math.max(1,z*.1));
      }
      for (let s=Math.ceil(end/10)*10-5; s>start; s-=10) {
          const [x,y]=edge(s,side), z=this.scaleAt(s);
          ctx.save();
          const pool=ctx.createRadialGradient(x,y,0,x,y,z*4);
          pool.addColorStop(0,'#ffdc9159');pool.addColorStop(1,'#ffdc9100');
          ctx.fillStyle=pool;ctx.fillRect(x-z*4,y-z*4,z*8,z*8);
          ctx.shadowColor='#ffcb72';ctx.shadowBlur=Math.min(28,z);
          ctx.fillStyle='#fff4c7';ctx.fillRect(x+side*z*.4,y-z*.5,side*z*1.8,Math.max(2,z*.16));
          ctx.restore();
      }
    }
    const [left]=edge(end,-1), [right]=edge(end,1);
    const opening = Math.min(1,Math.max(0,(85-zone.end+this.eye)/65));
    const head = Math.max(0,exitY-this.scaleAt(end)*(3+opening*13));
    ctx.fillStyle='#101822';
    ctx.beginPath();ctx.rect(0,0,w,exitY);
    const spread=opening*this.scaleAt(end)*.65;
    ctx.moveTo(left,exitY);
    const radius=Math.min(22,(right-left)*.24,(exitY-head)*.42);
    ctx.lineTo(left-spread,head+radius);
    ctx.quadraticCurveTo(left-spread,head,left-spread+radius,head);
    ctx.lineTo(right+spread-radius,head);
    ctx.quadraticCurveTo(right+spread,head,right+spread,head+radius);
    ctx.lineTo(right,exitY);
    ctx.closePath();
    ctx.fill('evenodd');
    if (opening>0 && !this.night) {
      const light=ctx.createRadialGradient((left+right)/2,exitY,0,(left+right)/2,exitY,right-left);
      light.addColorStop(0,'#fff8d878');light.addColorStop(1,'#fff4ce00');
      ctx.fillStyle=light; ctx.fillRect(0,0,w,h);
    }
    const roof = ctx.createLinearGradient(0,0,0,Math.max(1,exitY+15));
    roof.addColorStop(0,'#080e16'); roof.addColorStop(.86,'#172330'); roof.addColorStop(1,'#17233000');
    ctx.fillStyle=roof;
    if (zone.end-this.eye > 42) {
      ctx.globalAlpha *= Math.min(1,(zone.end-this.eye-42)/42);
      ctx.fillRect(0,0,w,exitY+15);
    }
    ctx.restore();
  }

  private drawLandscape(ctx: CanvasRenderingContext2D, min:number, max:number, part: 'all' | 'flat' | 'upright' = 'all') {
    if(this.route === courses.coast) {
      if(part === 'upright') return;
      // Rich painterly Arabian Sea matching coast-vista.webp, with warm golden shoreline & soft surf.
      const seaGrad = ctx.createLinearGradient(0, this.height * this.horizon, 0, this.height);
      seaGrad.addColorStop(0, '#2a8597');
      seaGrad.addColorStop(0.5, '#257d8f');
      seaGrad.addColorStop(1, '#1d6c7e');
      this.drawRibbon(ctx,min,max,-950,-25.5,seaGrad);
      this.drawRibbon(ctx,min,max,-40,-25.5,'#42a8a5');
      this.drawRibbon(ctx,min,max,-31.5,-25.5,'#7bc8ba');
      this.drawRibbon(ctx,min,max,-26.8,-23.5,'#c9a977');
      for(let s=Math.ceil(max/4)*4;s>min;s-=4){
        if (this.crestClipY(s) < Infinity) continue;
        const z=this.scaleAt(s);
        const [x,y]=this.toScreen(this.route.x(s)-27.2-Math.abs(s%7)*1.2,s);
        ctx.fillStyle='rgba(250, 245, 228, 0.52)';
        ctx.fillRect(x,y,z*(2.2+Math.sin(s*.7)),Math.max(.7,z*.11));
        ctx.fillStyle='rgba(255, 240, 206, 0.28)';
        ctx.fillRect(x-10.5*z,y,z*3.4,Math.max(.6,z*.07));
      }
    } else if(this.route === courses.hills){
      const tiles=this.treeTiles();
      for(const sign of [-1,1]){
        if(part !== 'upright') for(let j=0;j<3;j++){
          const offset=24+j*6;
          this.drawRibbon(ctx,min,max,sign*offset,sign*(offset+6),['#8e865f','#6b6b4d','#3f5439'][j]);
        }
        if(part === 'flat') continue;
        const hillTunnel = sections.hills.find(z => z.kind === 'tunnel');
        for(let s=Math.floor(max/6)*6;s>=min;s-=6){
          if (this.onPass(s)) continue;
          if (hillTunnel && s >= hillTunnel.start - 58 && s <= hillTunnel.end + 8) continue;
          this.withCrestClip(ctx, s, () => {
            const z=this.scaleAt(s);
            const [x,y]=this.toScreen(this.route.x(s)+sign*(29+Math.sin(s)*2),s);
            if(x+z*9<0||x-z*9>this.width)return;
            const h=z*(8+Math.sin(s*.44)*2);
            ctx.drawImage(tiles[Math.abs(s/6)%3],x-h*.62,y-h*.98,h*1.24,h*1.0);
          });
        }
      }
    }
  }

  private drawHorizon(ctx:CanvasRenderingContext2D) {
    const h = this.height * this.horizon, w = this.width;
    const hills = this.route === courses.hills;
    const coast = this.route === courses.coast;
    const heading = hills ? this.turn.heading + this.slope : (this.calm ? 0 : this.camX * .006 + this.slope * .4);
    const pan = heading * w * .72;
    const bandBottom = h * 1.62;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, bandBottom);
    ctx.clip();
    const scaleH = hills ? Math.max(this.height * 1.15, w * .56) : Math.max(h * 3.1, this.height * .46);
    const vistaHorizon = hills ? h : coast ? h * 1.18 : h * 1.38;
    drawPanorama(ctx, this.course, w, this.height, pan, vistaHorizon, scaleH, this.night, this.rainy);
    ctx.restore();

    // Smooth atmospheric perspective mist seamlessly blending the far highway tip into the horizon.
    const mistColor = this.night
      ? [22, 34, 60]
      : this.rainy
        ? [136, 152, 160]
        : hills
          ? [188, 202, 186]
          : coast
            ? [214, 212, 194]
            : [212, 186, 154];
    const rgba = (a: number) => `rgba(${mistColor[0]},${mistColor[1]},${mistColor[2]},${a})`;
    const haze = ctx.createLinearGradient(0, h * 1.18, 0, h * 2.45);
    haze.addColorStop(0, rgba(0));
    haze.addColorStop(0.28, rgba(this.night ? 0.82 : 0.76));
    haze.addColorStop(0.52, rgba(this.night ? 0.54 : 0.48));
    haze.addColorStop(1, rgba(0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, h * 1.18, w, h * 1.28);
  }

  private drawBuildings25D(ctx:CanvasRenderingContext2D,minS:number,maxS:number) {
    if(this.route!==courses.city)return;
    // Draw buildings far-to-near and clip against any flyover crest so distant towers never bleed through uphill asphalt.
    for(let bi=this.buildings.length-1;bi>=0;bi--){
      const b=this.buildings[bi];
      if(b.s<minS || b.s>maxS)continue;
      const side=Math.sign(b.offset);
      const near=Math.max(minS,b.s-b.l*.5),far=b.s+b.l*.5;
      const inner=b.offset-side*b.w*.5,outer=b.offset+side*b.w*.5;
      const foot=(s:number,offset:number)=>this.toScreen(this.route.x(s)+offset,s);
      const [x,y]=foot(near,inner),[u,v]=foot(far,inner);
      const [right]=foot(near,outer),[back]=foot(far,outer);
      if(Math.max(x,u,right,back)<0||Math.min(x,u,right,back)>this.width)continue;
      this.withCrestClip(ctx, near, () => {
        const h=b.h*this.scaleAt(near)*this.rise,k=b.h*this.scaleAt(far)*this.rise;
        const glass=b.kind==='it';
        const face=(a:number,t:number,c:number,d:number,e:number,f:number,g:number,j:number,paint:string)=>{
          ctx.fillStyle=paint;ctx.beginPath();ctx.moveTo(a,t);ctx.lineTo(c,d);ctx.lineTo(e,f);ctx.lineTo(g,j);ctx.closePath();ctx.fill();
        };
        face(x,y,u,v,back,v,right,y,'#17243277');
        face(x,y,u,v,u,v-k,x,y-h,this.T(glass?'#244253':'#948579'));
        ctx.fillStyle=this.T(glass?'#456477':b.color);
        ctx.fillRect(x,y-h,right-x,h);
        const floors=Math.max(2,Math.round(b.h/3.5));
        for(let i=0;i<floors;i++){
          const t=(i+.18)/floors, bot=(i+.75)/floors;
          const pane=this.night&&i%3!==0?'#ffd493':this.T(glass?'#172f45':'#4b565e');
          face(x,y-h*t,u,v-k*t,u,v-k*bot,x,y-h*bot,pane);
          ctx.fillStyle=pane;
          for(let j=0;j<6;j++)ctx.fillRect(x+(right-x)*(j+.15)/6,y-h*bot,(right-x)*.112,h*(bot-t));
        }
        if(this.rise>=1)return;
        face(x,y-h,u,v-k,back,v-k,right,y-h,'#d8cfbd');
        ctx.fillStyle='#373f4c';ctx.fillRect(x+(right-x)*.2,y-h-5,(right-x)*.24,5);
      });
    }
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }
}

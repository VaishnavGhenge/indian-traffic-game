import { drawMotorcycle } from './Motorcycle';
import { drawPanels, drawFracture } from './VehiclePanels';
import { courses, dark, wet } from './Courses';
import { canopy } from './RoadArt';
import type { Racer } from './LanProtocol';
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
  private budget = 1.5;
  private sampleTime = 0;
  private slowFrames = 0;
  private fastFrames = 0;


  private adapt(dt: number) {
    if (dt <= 0 || dt > .2) return;
    this.sampleTime += dt;
    if (dt > .021) this.slowFrames++;
    if (dt < .018) this.fastFrames++;
    if (this.sampleTime < 2) return;
    let next = this.budget;
    if (this.slowFrames > 14) next = Math.max(.8, next - .25);
    else if (this.fastFrames >= 108 && this.slowFrames < 3) next = Math.min(1.5, next + .125);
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
    this.generateSkyline();
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, this.budget);
    this.resized=true;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    const pixelWidth = Math.round(this.width * this.dpr);
    const pixelHeight = Math.round(this.height * this.dpr);
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
  }

  private generateSkyline(): void {
    let seed = 4802;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const resColors = ['#dfd5c5', '#d5cab9', '#e5dcd0', '#cbc4b9'];
    const itColors = ['#3b6380', '#2d4f6b', '#487494'];

    for (let s = 35; s < this.route.length - 55; s += 46) {
      if (s > TD_MULA_START - 45 && s < TD_MULA_END + 45) continue;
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
  private horizon = .095;
  private depth = 1;
  private slope = 0;
  private scaleAt(s:number) {
    return this.zoom / Math.max(.26, 1 + (s - this.camS) / this.depth);
  }

  private toScreen(worldX: number, s: number, elevation = 0): [number, number] {
    const z = this.scaleAt(s), d = s - this.camS;
    return [this.width * .5 + (worldX - this.camX - this.slope * d) * z,
      this.height * this.anchor - (d * this.pitch + elevation * .79) * z];
  }

  render(sim: TopDownSim, dt: number, nowMs: number, peers: Racer[] = [], touchRace = false): void {
    const ctx = this.ctx;
    if (this.route !== courses[sim.course]) {
      this.route = courses[sim.course];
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
      this.horizon = portrait ? 0.31 : 0.34;
      this.pitch = 0.24;
      this.lookAhead = 0;
      this.anchor = portrait ? 1.0 : 1.06;
      const baseFpvZoom = Math.max(52, Math.min(this.width / 8.8, this.height / 4.8));
      const targetZoom = baseFpvZoom * (1 - rush * 0.05 - (boost && motion ? 0.06 : 0));
      this.resized = false;
      this.zoom += (targetZoom - this.zoom) * (snap ? 1 : 1 - Math.exp(-8 * dt));
      this.camS = focus.s + (focusIsBike ? 0.45 : 1.05);
      // Right-hand-drive Indian driver seat offset for cars; centered for motorcycles.
      this.camX = focusX + (focusIsBike ? 0 : 0.34);
      this.pan = 0;
      const headingYaw = focus === p ? p.heading + p.spin : focus.heading;
      this.slope = bend / 18 + headingYaw * 0.38;
      this.depth = this.height * (this.anchor - this.horizon) / (this.zoom * this.pitch);
    } else {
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

      this.slope = bend / 18;
      this.depth = this.height * (this.anchor - this.horizon) / (this.zoom * this.pitch);
    }
    const shake = motion && focus === p ? p.cameraShake * p.cameraShake * 4 : 0;
    const sxOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
    const syOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, sxOff * this.dpr, syOff * this.dpr);
    if (fpv && focusIsBike && focus === p && motion && Math.abs(p.lean) > 0.005) {
      ctx.translate(this.width * 0.5, this.height * 0.52);
      ctx.rotate(-p.lean * 0.22);
      ctx.translate(-this.width * 0.5, -this.height * 0.52);
    }

    // 1. Warm West Pune 5:30 PM terracotta/ochre earth background
    ctx.fillStyle = this.route === courses.coast ? '#dbbb7e' : this.route === courses.hills ? '#657348' : '#957962';
    ctx.fillRect(-60, -60, this.width + 120, this.height + 120);
    if (fpv) this.drawHorizon(ctx);

    const viewMinS = fpv ? this.camS + 0.15 : this.camS - this.depth * .53;
    const viewMaxS = fpv ? this.camS + Math.max(220, this.depth * 9.5) : this.camS + Math.max(185, this.depth * 5);
    this.drawLandscape(ctx, viewMinS, viewMaxS);

    // 2. Mula River animated water channel underneath bridge (s = 560..760m)
    if (viewMaxS > TD_MULA_START - 40 && viewMinS < TD_MULA_END + 40) {
      this.drawMulaRiver(ctx, nowMs);
    }

    // 3. Road carriageways, parallel service roads, slip-ramps, lane markings & curbs
    this.drawHighwaySurface(ctx, viewMinS, viewMaxS);

    this.drawVerge(ctx,viewMinS,viewMaxS);


    this.drawBuildings25D(ctx, viewMinS, viewMaxS);
    // 4. Tire skid marks
    this.drawSkidMarks(ctx, sim, viewMinS, viewMaxS);
    if (motion) this.drawTyreSmoke(ctx, sim, dt, nowMs);

    // 5. Metro Line 3 barricade squeeze (Lane 2 closure) & Speed Camera lines
    this.drawRoadHazards(ctx, viewMinS, viewMaxS, nowMs);

    // 6. Radha Chowk finish threshold & painted road stencils
    this.drawRoadStencils(ctx, viewMinS, viewMaxS);

    if (this.night || this.rainy) {
      ctx.fillStyle = this.night ? '#020923ad' : '#112d494d';
      ctx.fillRect(-8, -8, this.width + 16, this.height + 16);
    }
    // Warm street lamps with a separate reflected pool on wet asphalt.
    for (let s = (fpv ? Math.ceil(viewMinS / 34) : Math.floor(viewMinS / 34)) * 34; s < viewMaxS; s += 34) {
      const [x,y] = this.toScreen(this.route.x(s), s);
      const z = this.scaleAt(s);
      if (this.night) {
        const pool = ctx.createRadialGradient(x,y,0,x,y,z*11);
        pool.addColorStop(0,'#ffc86a70');
        pool.addColorStop(.48,'#ffbd562e');
        pool.addColorStop(1,'#ffc15c00');
        ctx.fillStyle = pool;
        ctx.fillRect(x-z*11,y-z*11,z*22,z*22);
        if (this.rainy) {
          const streak = ctx.createLinearGradient(x,y,x,y+z*10);
          streak.addColorStop(0,'#ffe6ae6b'); streak.addColorStop(1,'#ffce8300');
          ctx.fillStyle = streak;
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
    }
    // 7. Traffic vehicles + Player vehicle (sorted slightly by S so roofs overlap cleanly)
    const blinkLit = Math.floor(nowMs / 220) % 2 === 0;
    const queue: {s:number;draw:()=>void}[] = [];
    // Ambient riders store lean and head turn opposite to the player convention.
    const minVehS = fpv ? this.camS + 1.15 : viewMinS;
    for (const a of sim.agents) {
      if (a.s < minVehS || a.s > viewMaxS) continue;
      queue.push({s:a.s,draw:()=>this.drawVehicle(ctx, a.kind, a.color, a.s, a.lateral, a.heading,
        a.steeringAngle, a.direction, a.braking, blinkLit ? a.blinker : 0, a.wrongSide,
        a.wheelPhase, a.helmetColor, a.jacketColor, -a.lean, -a.headYaw, false)});
    }
    const peerColors = ['#d8f28a', '#67dbe8', '#fbc26e', '#f472b6'];
    for (const { number, name, pose, ride, status, kind } of peers) {
      if (!pose || (fpv && pose === focus) || pose.s < minVehS || pose.s > viewMaxS) continue;
      queue.push({s:pose.s,draw:()=>{
        const tint = number === 0 ? '#82eefe' : peerColors[(number - 1) % peerColors.length];
        ctx.save();
        ctx.globalAlpha = number === 0 ? .33 : pose === focus || (sim.solidRivals && status === 'racing') ? 1 : .64;
        const type = kind ?? TD_PLAYER_SPECS[ride].kind;
        this.drawVehicle(ctx,type,tint,pose.s,pose.lateral,pose.heading,pose.steeringAngle,1,pose.braking,
          blinkLit && Math.abs(pose.heading) > .065 ? pose.heading > 0 ? 1 : -1 : 0,
          false,pose.wheelPhase,tint,'#1e293b',pose.lean ?? 0,0,false);
        if (pose.s - this.camS < 50) {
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
    if (!(fpv && focus === p) && p.s >= minVehS && p.s <= viewMaxS) queue.push({s:p.s,draw:()=>this.drawVehicle(
      ctx,p.kind,p.paint,p.s,p.lateral,p.heading+p.spin,p.steeringAngle,1,p.braking,0,p.dipperOn,
      p.wheelPhase,'#facc15','#1e293b',p.lean,p.headYaw,true,p.bodyRoll,p.bodyPitch
    )});
    queue.sort((a,b)=>b.s-a.s);
    for(const item of queue) item.draw();

    if (!fpv && (p.draftCharge > .02 || p.boostTimer > 0)) {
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
    if (sim.sparks.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < sim.sparks.length; i++) {
        const sp = sim.sparks[i];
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
          ctx.fillStyle=sp.shard==='glass'?'#bcecff':sp.shard==='trim'?'#191d29':p.paint;
          ctx.beginPath();ctx.moveTo(-.16,-.07);ctx.lineTo(.13,-.035);ctx.lineTo(.075,.09);ctx.lineTo(-.12,.055);ctx.fill();
          ctx.restore();
          continue;
        }
        const [tx, ty] = this.toScreen(this.route.x(sp.s - sp.vs * 0.03) + sp.lat - sp.vlat * 0.03, sp.s - sp.vs * 0.03);
        ctx.strokeStyle = `rgba(255, 214, 102, ${(alpha * 0.9).toFixed(2)})`;
        ctx.lineWidth = Math.max(1.2, 0.1 * this.zoom);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. Overhead structures: Pune Metro Line 3 Viaduct, NH-48 Devanagari Gantries, Radha Chowk Interchange
    this.drawOverheadStructures(ctx, viewMinS, viewMaxS);

    // Blend the far end of the road into the route skyline.
    if (!fpv) this.drawHorizon(ctx);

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
    const sunGrad = ctx.createLinearGradient(this.width, 0, 0, this.height);
    sunGrad.addColorStop(0, 'rgba(255, 198, 122, 0.14)');
    sunGrad.addColorStop(0.55, 'rgba(255, 210, 150, 0.03)');
    sunGrad.addColorStop(1, 'rgba(20, 28, 38, 0.1)');
    if (this.rainy) {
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
    ctx.fillStyle = this.night ? '#05103842' : this.rainy ? '#99b7cf26' : sunGrad;
    ctx.fillRect(-60, -60, this.width + 120, this.height + 120);

    ctx.restore();

    if (fpv) {
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, sxOff * this.dpr * 0.45, syOff * this.dpr * 0.45);
      this.drawFirstPersonCockpit(ctx, sim, focusKind, focusIsBike, nowMs, touchRace);
      ctx.restore();
    }
  }

  private drawFirstPersonCockpit(
    ctx: CanvasRenderingContext2D,
    sim: TopDownSim,
    kind: TDVehicleKind,
    isBike: boolean,
    nowMs: number,
    touchRace: boolean
  ): void {
    const p = sim.player;
    const w = this.width;
    const h = this.height;
    const boosting = p.boostTimer > 0;
    const dashH = touchRace ? Math.min(64, h * 0.11) : Math.min(92, h * 0.135);
    const dashTop = h - dashH;

    if (isBike) {
      // Motorcycle FPV: windscreen lip, mirrors, tilting handlebars & digital cluster
      const leanShift = -p.lean * Math.min(34, w * 0.05);
      const steerTurn = p.steeringAngle * 0.48;
      ctx.save();
      ctx.translate(w * 0.5 + leanShift, h - dashH * 0.42);
      ctx.rotate(steerTurn);

      // Tinted windscreen visor lip
      const visorW = Math.min(260, w * 0.42);
      const visorH = Math.min(72, h * 0.12);
      const visorGrad = ctx.createLinearGradient(0, -visorH * 1.45, 0, 12);
      visorGrad.addColorStop(0, 'rgba(12, 24, 38, 0.16)');
      visorGrad.addColorStop(1, 'rgba(8, 16, 28, 0.72)');
      ctx.fillStyle = visorGrad;
      ctx.beginPath();
      ctx.moveTo(-visorW * 0.56, 16);
      ctx.quadraticCurveTo(0, -visorH * 1.55, visorW * 0.56, 16);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 238, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Wing mirrors on stalks
      const barSpan = Math.min(340, w * 0.44);
      for (const side of [-1, 1]) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(side * barSpan * 0.48, -4);
        ctx.lineTo(side * barSpan * 0.72, -visorH * 1.05);
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        this.roundRect(ctx, side * barSpan * 0.72 - (side > 0 ? 12 : 42), -visorH * 1.05 - 16, 54, 24, 8);
        ctx.fill();
        ctx.fillStyle = this.night ? '#1e293b' : '#47657a';
        this.roundRect(ctx, side * barSpan * 0.72 - (side > 0 ? 8 : 38), -visorH * 1.05 - 12, 46, 16, 5);
        ctx.fill();
      }

      // Handlebars & grips
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-barSpan, 14);
      ctx.quadraticCurveTo(-barSpan * 0.45, -10, 0, -4);
      ctx.quadraticCurveTo(barSpan * 0.45, -10, barSpan, 14);
      ctx.stroke();

      // Rubber grips
      ctx.strokeStyle = '#0b121e';
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.moveTo(-barSpan, 14);
      ctx.lineTo(-barSpan * 0.68, 2);
      ctx.moveTo(barSpan, 14);
      ctx.lineTo(barSpan * 0.68, 2);
      ctx.stroke();

      // Digital bike instrument pod
      ctx.fillStyle = '#0a1420';
      ctx.strokeStyle = boosting ? '#64ffef' : '#475569';
      ctx.lineWidth = 2;
      this.roundRect(ctx, -46, -34, 92, 34, 8);
      ctx.fill();
      ctx.stroke();
      const rpmW = Math.round(74 * p.rpmNorm);
      ctx.fillStyle = boosting ? '#64ffef' : p.rpmNorm > 0.84 ? '#fb7185' : '#ffd144';
      ctx.fillRect(-37, -26, rpmW, 5);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 12px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(Math.abs(p.vLong) * 3.6)} KM/H`, 0, -8);
      ctx.restore();
    } else {
      // Car FPV: painted bonnet/hood, A-pillars, rain wipers, cracked glass, RHD dashboard & steering wheel
      const hoodTop = dashTop - Math.min(44, h * 0.068);
      const hoodSpan = Math.min(w * 0.78, 760);

      // Painted car bonnet visible through lower windshield
      const hoodGrad = ctx.createLinearGradient(w * 0.5, hoodTop, w * 0.5, dashTop + 8);
      hoodGrad.addColorStop(0, p.paint);
      hoodGrad.addColorStop(1, '#111827');
      ctx.fillStyle = hoodGrad;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - hoodSpan * 0.36, hoodTop);
      ctx.quadraticCurveTo(w * 0.5, hoodTop - 10, w * 0.5 + hoodSpan * 0.36, hoodTop);
      ctx.lineTo(w * 0.5 + hoodSpan * 0.5, dashTop + 8);
      ctx.lineTo(w * 0.5 - hoodSpan * 0.5, dashTop + 8);
      ctx.closePath();
      ctx.fill();

      // Metallic specular reflection + i20 rally stripe on hood
      const sheen = ctx.createLinearGradient(w * 0.5 - hoodSpan * 0.4, hoodTop, w * 0.5 + hoodSpan * 0.4, hoodTop);
      sheen.addColorStop(0, 'rgba(0,0,0,0.34)');
      sheen.addColorStop(0.22, 'rgba(255,255,255,0.22)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0.05)');
      sheen.addColorStop(0.78, 'rgba(255,255,255,0.16)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.36)');
      ctx.fillStyle = sheen;
      ctx.fill();

      if (kind === 'i20') {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
        ctx.beginPath();
        ctx.moveTo(w * 0.5 - hoodSpan * 0.06, hoodTop - 4);
        ctx.lineTo(w * 0.5 + hoodSpan * 0.06, hoodTop - 4);
        ctx.lineTo(w * 0.5 + hoodSpan * 0.085, dashTop + 6);
        ctx.lineTo(w * 0.5 - hoodSpan * 0.085, dashTop + 6);
        ctx.closePath();
        ctx.fill();
      }

      // Animated windshield wipers in rain/storm
      if (this.rainy) {
        const sweep = 0.5 + 0.5 * Math.sin(nowMs * 0.0075);
        const bladeLen = Math.min(250, Math.min(w, h) * 0.36);
        ctx.strokeStyle = '#0b1420e6';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        for (const px of [w * 0.32, w * 0.68]) {
          const ang = -0.18 - sweep * 1.45;
          ctx.beginPath();
          ctx.moveTo(px, dashTop + 4);
          ctx.lineTo(px + Math.cos(ang) * bladeLen, dashTop + 4 + Math.sin(ang) * bladeLen);
          ctx.stroke();
        }
      }

      // Cracked windshield overlay when damaged
      if (this.damage >= 0.45) {
        ctx.save();
        ctx.strokeStyle = 'rgba(220, 244, 255, 0.55)';
        ctx.lineWidth = 1.4;
        const cx = w * 0.22;
        const cy = h * 0.36;
        ctx.beginPath();
        for (let i = 0; i < 9; i++) {
          const a = i * 0.72 + 0.2;
          const len = 28 + (i % 3) * 26 * this.damage;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        }
        ctx.stroke();
        ctx.restore();
      }

      // Subtle windshield A-pillars framing the far left & right edges
      const pillarW = Math.min(34, w * 0.036);
      ctx.fillStyle = '#0b121ce8';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(pillarW * 1.5, 0);
      ctx.lineTo(pillarW * 0.6, dashTop + 10);
      ctx.lineTo(0, dashTop + 10);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(w, 0);
      ctx.lineTo(w - pillarW * 1.5, 0);
      ctx.lineTo(w - pillarW * 0.6, dashTop + 10);
      ctx.lineTo(w, dashTop + 10);
      ctx.closePath();
      ctx.fill();

      // Sleek dark dashboard cowl
      const dashGrad = ctx.createLinearGradient(0, dashTop - 12, 0, h);
      dashGrad.addColorStop(0, '#182230');
      dashGrad.addColorStop(0.28, '#0c131d');
      dashGrad.addColorStop(1, '#060a10');
      ctx.fillStyle = dashGrad;
      ctx.beginPath();
      ctx.moveTo(0, dashTop + 8);
      ctx.quadraticCurveTo(w * 0.5, dashTop - 14, w, dashTop + 8);
      ctx.lineTo(w, h + 10);
      ctx.lineTo(0, h + 10);
      ctx.closePath();
      ctx.fill();

      // Accent trim line along top of dash (glows cyan when boosting)
      ctx.strokeStyle = boosting ? 'rgba(100, 255, 239, 0.85)' : 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = boosting ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(0, dashTop + 8);
      ctx.quadraticCurveTo(w * 0.5, dashTop - 14, w, dashTop + 8);
      ctx.stroke();

      // Rotating steering wheel (Indian RHD right-of-center on desktop, centered on narrow mobile)
      const wheelX = touchRace && w < 640 ? w * 0.5 : w * 0.64;
      const wheelR = touchRace ? Math.min(48, w * 0.12) : Math.min(78, Math.min(w, h) * 0.125);
      const wheelY = h - dashH * 0.16;
      ctx.save();
      ctx.translate(wheelX, wheelY);
      ctx.rotate(p.steeringAngle * 3.1);

      // Wheel spokes
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = Math.max(7, wheelR * 0.15);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-wheelR * 0.85, 0);
      ctx.lineTo(wheelR * 0.85, 0);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, wheelR * 0.85);
      ctx.stroke();

      // Outer steering rim
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = Math.max(10, wheelR * 0.19);
      ctx.beginPath();
      ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, wheelR - Math.max(4, wheelR * 0.08), 0, Math.PI * 2);
      ctx.stroke();

      // Motorsport top-center yellow alignment band
      ctx.strokeStyle = '#ffd144';
      ctx.lineWidth = Math.max(10, wheelR * 0.19);
      ctx.beginPath();
      ctx.arc(0, 0, wheelR, -Math.PI * 0.5 - 0.14, -Math.PI * 0.5 + 0.14);
      ctx.stroke();

      // Center horn boss
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(0, 0, wheelR * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = boosting ? '#64ffef' : '#64748b';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Compact FPV draft / boost meter centered above the dash/handlebars
    if (p.draftCharge > 0.02 || boosting) {
      const progress = boosting ? Math.min(1, p.boostTimer / 5.2) : Math.min(1, p.draftCharge / 0.7);
      const barW = Math.min(140, w * 0.34);
      const bx = w * 0.5 - barW * 0.5;
      const by = dashTop - (isBike ? 48 : 30);
      ctx.fillStyle = 'rgba(7, 22, 37, 0.85)';
      this.roundRect(ctx, bx - 3, by - 3, barW + 6, 12, 6);
      ctx.fill();
      ctx.fillStyle = boosting ? '#64ffef' : progress >= 1 ? '#aaff69' : '#ffcb47';
      this.roundRect(ctx, bx, by, Math.max(4, barW * progress), 6, 3);
      ctx.fill();
    }
  }

  private drawMulaRiver(ctx: CanvasRenderingContext2D, nowMs: number): void {
    const [, yTop] = this.toScreen(0, TD_MULA_END + 10);
    const [, yBot] = this.toScreen(0, TD_MULA_START - 10);
    // Muddy riverbanks
    ctx.fillStyle = '#58513c';
    ctx.fillRect(0, yTop - 18, this.width, yBot - yTop + 36);
    // Deep blue-teal Mula River water
    const grad = ctx.createLinearGradient(0, yTop, 0, yBot);
    grad.addColorStop(0, '#1e4252');
    grad.addColorStop(0.5, '#2b5d70');
    grad.addColorStop(1, '#1c3e4d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, yTop, this.width, yBot - yTop);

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

  private drawRibbon(ctx: CanvasRenderingContext2D, sStart: number, sEnd: number, leftOff: number, rightOff: number, fill: string | CanvasGradient, step = 12): void {
    if (sEnd <= sStart) return;
    ctx.beginPath();
    // Match both edges to the same world grid and keep curves smooth near the car.
    const spacing = Math.min(6,step);
    let first = true;
    for (let s = sStart; s <= sEnd; s = Math.min((Math.floor(s/spacing)+1)*spacing,sEnd)) {
      const cx = this.route.x(s);
      const [sx, sy] = this.toScreen(cx + leftOff, s);
      if (first) { ctx.moveTo(sx, sy); first = false; } else ctx.lineTo(sx, sy);
      if (s === sEnd) break;
    }
    for (let s = sEnd; s >= sStart; s = Math.max((Math.ceil(s/spacing)-1)*spacing,sStart)) {
      const cx = this.route.x(s);
      const [sx, sy] = this.toScreen(cx + rightOff, s);
      ctx.lineTo(sx, sy);
      if (s === sStart) break;
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  private drawHighwaySurface(ctx: CanvasRenderingContext2D, minS: number, maxS: number): void {
    const s0 = Math.max(-40, Math.floor(minS / 10) * 10);
    const s1 = Math.min(this.route.length + 350, Math.ceil(maxS / 10) * 10);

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
    asphalt.addColorStop(0, '#626975');
    asphalt.addColorStop(.48, '#424953');
    asphalt.addColorStop(1, '#353c45');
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

    // Raised median planter with dark-green shrubs
    this.drawRibbon(ctx, s0, s1, -TD_MEDIAN_HALF, TD_MEDIAN_HALF, '#5a4e3e');
    this.drawRibbon(ctx, s0, s1, -TD_MEDIAN_HALF + 0.35, TD_MEDIAN_HALF - 0.35, '#3b5732');

    // Yellow inner lines & white outer shoulder lines
    this.drawRibbon(ctx, s0, s1, -TD_MEDIAN_HALF - 0.36, -TD_MEDIAN_HALF - 0.2, '#d8ab3a');
    this.drawRibbon(ctx, s0, s1, TD_MEDIAN_HALF + 0.2, TD_MEDIAN_HALF + 0.36, '#d8ab3a');

    // Left divider wall between Main NH-48 & Left Service Road (with OPEN slip-ramp aprons!)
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

    // Mula River Bridge concrete side parapets
    const ba = Math.max(s0, TD_MULA_START);
    const bb = Math.min(s1, TD_MULA_END);
    if (bb > ba) {
      this.drawRibbon(ctx, ba, bb, TD_MAIN_LEFT_EDGE - 0.7, TD_MAIN_LEFT_EDGE, '#cbc5b8');
      this.drawRibbon(ctx, ba, bb, -TD_MAIN_LEFT_EDGE, -TD_MAIN_LEFT_EDGE + 0.7, '#cbc5b8');
    }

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
        const [x0, y0] = this.toScreen(cx0 + lx, sA);
        const [x1, y1] = this.toScreen(cx1 + lx, sEnd);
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
      if(this.route===courses.coast && s%14===0){
        const tx=x-24*z;
        ctx.save();ctx.translate(tx,y);ctx.scale(z,z);
        ctx.strokeStyle='#694b31';ctx.lineWidth=.45;
        ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(.3,-3,1.35,-6);ctx.stroke();
        ctx.translate(1.35,-6);
        for(let j=0;j<9;j++){
          ctx.rotate(2.4);
          ctx.beginPath();ctx.moveTo(0,0);ctx.quadraticCurveTo(1.75,-1.2,3.4,.55);
          ctx.quadraticCurveTo(1.1,-.15,0,.4);
          ctx.fillStyle=['#245647','#548342','#96aa4a'][j%3];ctx.fill();
        }
        ctx.restore();
      }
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
          ctx.fillStyle='#09131c66';
          ctx.beginPath();ctx.ellipse(tx+r*.54,y+r*.5,r,r*.95,0,0,Math.PI*2);ctx.fill();
          ctx.drawImage(this.trees[(seed+sign+1)%3],tx-r,y-r,2*r,2*r);
        }
      }

    }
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
      const [x1, y1] = this.toScreen(this.route.x(k.s1) + k.lat1, k.s1);
      const [x2, y2] = this.toScreen(this.route.x(k.s2) + k.lat2, k.s2);
      ctx.strokeStyle = `rgba(14, 15, 18, ${k.alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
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

  private drawRoadStencils(ctx: CanvasRenderingContext2D, minS: number, maxS: number): void {
    const stencils: Array<{ s: number; lat: number; text: string; color?: string }> = [
      { s: 55, lat: TD_FORWARD_LANES[1], text: this.route.code + ' · START' },
      { s: 255, lat: TD_SERVICE_CENTER, text: 'SERVICE MERGE ↗', color: 'rgba(250, 204, 21, 0.65)' },
      { s: 575, lat: TD_FORWARD_LANES[1], text: 'RIVER BRIDGE' },
      { s: 1245, lat: TD_FORWARD_LANES[2], text: '◀ '+this.route.work.toUpperCase(), color: 'rgba(253, 224, 71, 0.78)' },
      { s: 2295, lat: TD_FORWARD_LANES[1], text: 'SPEED CAM · 100', color: 'rgba(253, 224, 71, 0.72)' },
      { s: this.route.length - 8, lat: TD_FORWARD_LANES[1], text: this.route.name.toUpperCase() + ' · FINISH' },
    ];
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
    if (maxS > this.route.length - 15 && minS < this.route.length + 15) {
      const cx = this.route.x(this.route.length);
      const [lx, fy] = this.toScreen(cx + TD_MAIN_LEFT_EDGE, this.route.length);
      const [rx] = this.toScreen(cx - TD_MEDIAN_HALF, this.route.length);
      const sq = 0.8 * this.scaleAt(this.route.length);
      for (let x = lx, idx = 0; x < rx; x += sq, idx++) {
        ctx.fillStyle = idx % 2 === 0 ? '#f8fafc' : '#111827';
        ctx.fillRect(x, fy - sq * 0.5, sq, sq * 0.5);
        ctx.fillStyle = idx % 2 === 1 ? '#f8fafc' : '#111827';
        ctx.fillRect(x, fy, sq, sq * 0.5);
      }
    }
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

      // Metallic shoulders, moulded bonnet and reflective glass.
      const finish=ctx.createLinearGradient(-w*.5,0,w*.5,0);
      finish.addColorStop(0,'#0005');finish.addColorStop(.13,'#fff8');finish.addColorStop(.29,'#fff1');
      finish.addColorStop(.7,'#0001');finish.addColorStop(.88,'#0004');finish.addColorStop(1,'#0009');
      ctx.fillStyle=finish;ctx.fill();
      ctx.fillStyle='#172434';
      for(const side of [-1,1]){
        ctx.fillRect(side*w*.49-w*.09,-l*.17,w*.18,l*.055);
        ctx.fillStyle='#faffff';ctx.fillRect(side*w*.3-w*.1,-l*.46,w*.2,l*.045);
        ctx.fillStyle='#172434';
      }
      ctx.fillRect(-w*.14,-l*.48,w*.28,l*.035);
      const glass=ctx.createLinearGradient(-w*.38,-l*.25,w*.18,l*.25);
      glass.addColorStop(0,'#141e2c');glass.addColorStop(.16,'#658396');glass.addColorStop(.23,'#39526a');
      glass.addColorStop(.52,'#0a1624');glass.addColorStop(1,'#2b475e');
      ctx.fillStyle=glass;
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
      ctx.fillStyle = braking ? '#ff4735' : '#bd1820';
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = this.budget < 1.1 ? 0 : braking ? 10 : 4;
      ctx.fillRect(-w * 0.42, tailY - 2, w * 0.24, 3.5);
      ctx.fillRect(w * 0.18, tailY - 2, w * 0.24, 3.5);
      ctx.shadowBlur = 0;
    } else if (Math.abs(uy)<.35) {
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(-w * 0.4, tailY - 1.5, w * 0.2, 2.5);
      ctx.fillRect(w * 0.2, tailY - 1.5, w * 0.2, 2.5);
    }

    if (blinker !== 0) {
      const bx = blinker < 0 ? -w * 0.46 : w * 0.34;
      ctx.fillStyle = '#fbbf24';
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = this.budget < 1.1 ? 0 : braking ? 10 : 4;
      ctx.fillRect(bx, tailY - 2.5, w * 0.14, 4);
      ctx.fillRect(bx, -l * 0.49, w * 0.14, 4);
      ctx.shadowBlur = 0;
    }

    ctx.restore();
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
    const gantries: Array<{ s: number; label: string; bg?: string }> = [
      { s: 115, label: this.route.code + '  |  ' + this.route.name.toUpperCase() + ' ' + ((this.route.length-115)/1000).toFixed(1) + ' KM' },
      { s: 910, label: this.route.work.toUpperCase()+' AHEAD' },
      { s: 2080, label: this.route.landmark.toUpperCase()+'  |  '+this.route.name.toUpperCase() + ' ' + ((this.route.length-2080)/1000).toFixed(1) + ' KM' },
      { s: this.route.length, label: this.route.name.toUpperCase() + '  |  FINISH', bg: '#0b663a' },
    ];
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

  private drawLandscape(ctx: CanvasRenderingContext2D, min:number, max:number) {
    if(this.route === courses.coast) {
      // Sea and surf follow the coastal bends on the west of the road.
      this.drawRibbon(ctx,min,max,-950,-24,'#187e96');
      this.drawRibbon(ctx,min,max,-37,-25,'#33b4b3');
      this.drawRibbon(ctx,min,max,-29,-26,'#98e2ce');
      for(let s=Math.ceil(max/4)*4;s>min;s-=4){
        const z=this.scaleAt(s);
        const [x,y]=this.toScreen(this.route.x(s)-27-Math.abs(s%7)*1.4,s);
        ctx.fillStyle='#eaffffb8';
        ctx.fillRect(x,y,z*(1.6+Math.sin(s)),Math.max(.6,z*.09));
        ctx.fillRect(x-11*z,y,z*2.7,Math.max(.6,z*.06));
      }
    } else if(this.route === courses.hills){
      for(const sign of [-1,1]){
        for(let j=0;j<3;j++){
          const offset=24+j*6;
          this.drawRibbon(ctx,min,max,sign*offset,sign*(offset+6),['#a79668','#796b53','#394e37'][j]);
        }
        for(let s=Math.floor(max/6)*6;s>=min;s-=6){
          const z=this.scaleAt(s);
          const [x,y]=this.toScreen(this.route.x(s)+sign*(29+Math.sin(s)*2),s);
          if(x+z*9<0||x-z*9>this.width)continue;
          const h=z*(5+Math.sin(s*.44)*3);
          ctx.fillStyle='#414c37';ctx.beginPath();ctx.moveTo(x-6*z,y);
          ctx.lineTo(x-2*z,y-h);ctx.lineTo(x+2*z,y-h*.88);ctx.lineTo(x+6*z,y);ctx.fill();
          ctx.fillStyle='#908672';ctx.beginPath();ctx.moveTo(x-6*z,y);
          ctx.lineTo(x-2*z,y-h);ctx.lineTo(x+z,y);ctx.fill();
          ctx.drawImage(this.trees[Math.abs(s/6)%3],x-z*4,y-h-2*z,z*6,z*5);
        }
      }
    }
  }

  private drawHorizon(ctx:CanvasRenderingContext2D) {
    const h=this.height*this.horizon, w=this.width;
    const city=this.route===courses.city, hills=this.route===courses.hills;
    const drift = this.calm ? 0 : this.camX;
    const fpv = this.cameraMode === 'fpv' && !this.replaying;
    if (fpv) {
      const sky = ctx.createLinearGradient(0, 0, 0, h + 16);
      sky.addColorStop(0, this.night ? '#08122b' : this.rainy ? '#5c7385' : '#65a8cf');
      sky.addColorStop(0.86, this.night ? '#333d68' : this.rainy ? '#8fa5af' : '#ffdfae');
      sky.addColorStop(1, this.night ? '#27365200' : '#e6d7bd00');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h + 16);
      ctx.fillStyle = this.night ? '#eeeaff' : this.rainy ? '#dae4e66b' : '#fff4c9';
      ctx.beginPath();
      ctx.arc(w * 0.68 - drift * 0.45, h * 0.44, Math.min(42, h * 0.16), 0, Math.PI * 2);
      ctx.fill();
      for (let layer = 0; layer < 2; layer++) {
        ctx.fillStyle = this.night ? ['#222b49', '#17273c'][layer] : hills ? ['#7a969c', '#45675e'][layer] : ['#8b98a6', '#5e7386'][layer];
        ctx.beginPath();
        ctx.moveTo(0, h + 2);
        for (let x = 0; x <= w + 8; x += 8) {
          const t = x + drift * (0.8 + layer);
          const wave = 0.45 * Math.sin(t * 0.018 + layer) + 0.15 * Math.cos(t * 0.053 + layer) + 0.4 * Math.sin(t * 0.007);
          const peak = (hills ? 0.34 : 0.14) - layer * 0.05;
          ctx.lineTo(x, h - Math.max(4, h * (peak + wave * (hills ? 0.16 : 0.06))));
        }
        ctx.lineTo(w + 8, h + 2);
        ctx.closePath();
        ctx.fill();
      }
      if (city) {
        const unit = Math.min(44, h * 0.2);
        const first = Math.floor((drift * 1.1) / unit);
        for (let i = first - 1; i < first + w / unit + 2; i++) {
          const x = i * unit - drift * 1.1;
          const bh = h * (0.14 + 0.32 * Math.abs(Math.sin(i * 5.34)));
          const top = h - bh;
          ctx.fillStyle = this.night ? '#111d38' : i % 2 ? '#485f73' : '#6a7781';
          ctx.fillRect(x, top, unit * 0.9, bh + 2);
          ctx.fillStyle = this.night ? '#ffc779' : '#ffd49c';
          ctx.fillRect(x, top, 1, bh + 2);
          for (let j = top + 4; j < h - 3; j += 6) ctx.fillRect(x + unit * 0.18, j, unit * 0.36, 1);
        }
      }
      const haze = ctx.createLinearGradient(0, h - 2, 0, h + 26);
      haze.addColorStop(0, this.night ? '#273652cc' : hills ? '#617c70cc' : city ? '#778392cc' : '#749ca4cc');
      haze.addColorStop(1, this.night ? '#30395a00' : '#c9b8a000');
      ctx.fillStyle = haze;
      ctx.fillRect(0, h - 2, w, 28);
      return;
    }
    const sky=ctx.createLinearGradient(0,0,0,h*2.1);
    sky.addColorStop(0,this.night?'#08122b':this.rainy?'#647b8b':'#72b2d3');
    sky.addColorStop(.44,this.night?'#38406a':this.rainy?'#93a7af':'#ffdfae');
    sky.addColorStop(1,this.night?'#6575a000':'#e6d7bd00');
    ctx.fillStyle=sky;ctx.fillRect(0,0,w,h*2.1);
    ctx.fillStyle=this.night?'#eeeaff':this.rainy?'#dae4e66b':'#fff4c9';
    ctx.beginPath();ctx.arc(w*.65-drift*.45,h*.68,h*.24,0,Math.PI*2);ctx.fill();
    for(let layer=0;layer<2;layer++){
      ctx.fillStyle=this.night?['#222b49','#17273c'][layer]:hills?['#809aa0','#46685f'][layer]:['#909ca9','#627688'][layer];
      ctx.beginPath();
      ctx.moveTo(0,h*1.34);
      for(let x=0;x<=w+8;x+=8){
        const t=x+drift*(.8+layer);
        const wave=.45*Math.sin(t*.018+layer)+.15*Math.cos(t*.053+layer)+.4*Math.sin(t*.007);
        ctx.lineTo(x,h*(1.04+layer*.17+wave*(hills?.42:.11)));
      }
      ctx.lineTo(w+8,h*1.37);ctx.fill();
    }
    if(city){
      const unit=h*.27;
      const first = Math.floor(drift*1.1/unit);
      for(let i=first-1;i<first+w/unit+2;i++){
        const x=i*unit-drift*1.1;
        const top=h*(.35+.82*Math.abs(Math.sin(i*5.34)));
        ctx.fillStyle=this.night?'#111d38':i%2?'#485f73':'#6a7781';
        ctx.fillRect(x,top,unit*.93,h*1.38-top);
        ctx.fillStyle=this.night?'#ffc779':'#ffd49c';
        ctx.fillRect(x,top,1,h*1.38-top);
        for(let j=top+3;j<h*1.3;j+=5)ctx.fillRect(x+unit*.17,j,unit*.37,1);
      }
    }
    const haze=ctx.createLinearGradient(0,h*1.32,0,h*2.08);
    haze.addColorStop(0,this.night?'#273652':hills?'#617c70':city?'#778392':'#749ca4');
    haze.addColorStop(1,this.night?'#30395a00':'#c9b8a000');
    ctx.fillStyle=haze;ctx.fillRect(0,h*1.32,w,h*1.13);
  }

  private drawBuildings25D(ctx:CanvasRenderingContext2D,minS:number,maxS:number) {
    if(this.route!==courses.city)return;
    for(const b of this.buildings){
      if(b.s<minS || b.s>maxS)continue;
      const side=Math.sign(b.offset);
      const near=Math.max(minS,b.s-b.l*.5),far=b.s+b.l*.5;
      const inner=b.offset-side*b.w*.5,outer=b.offset+side*b.w*.5;
      const foot=(s:number,offset:number)=>this.toScreen(this.route.x(s)+offset,s);
      const [x,y]=foot(near,inner),[u,v]=foot(far,inner);
      const [right]=foot(near,outer),[back]=foot(far,outer);
      if(Math.max(x,u,right,back)<0||Math.min(x,u,right,back)>this.width)continue;
      const h=b.h*this.scaleAt(near)*.79,k=b.h*this.scaleAt(far)*.79;
      const glass=b.kind==='it';
      const face=(a:number,t:number,c:number,d:number,e:number,f:number,g:number,j:number,paint:string)=>{
        ctx.fillStyle=paint;ctx.beginPath();ctx.moveTo(a,t);ctx.lineTo(c,d);ctx.lineTo(e,f);ctx.lineTo(g,j);ctx.closePath();ctx.fill();
      };
      face(x,y,u,v,back,v,right,y,'#17243277');
      face(x,y,u,v,u,v-k,x,y-h,glass?'#244253':'#948579');
      ctx.fillStyle=glass?'#456477':b.color;
      ctx.fillRect(x,y-h,right-x,h);
      const floors=Math.max(2,Math.round(b.h/3.5));
      for(let i=0;i<floors;i++){
        const t=(i+.18)/floors, bot=(i+.75)/floors;
        const pane=this.night&&i%3!==0?'#ffd493':glass?'#172f45':'#4b565e';
        face(x,y-h*t,u,v-k*t,u,v-k*bot,x,y-h*bot,pane);
        ctx.fillStyle=pane;
        for(let j=0;j<6;j++)ctx.fillRect(x+(right-x)*(j+.15)/6,y-h*bot,(right-x)*.112,h*(bot-t));
      }
      face(x,y-h,u,v-k,back,v-k,right,y-h,'#d8cfbd');
      ctx.fillStyle='#373f4c';ctx.fillRect(x+(right-x)*.2,y-h-5,(right-x)*.24,5);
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

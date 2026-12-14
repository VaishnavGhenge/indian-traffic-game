import { courses, dark, wet } from './Courses';
import {asphaltGrain,canopy} from './RoadArt';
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
  private grain:CanvasPattern;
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
    this.grain=this.ctx.createPattern(asphaltGrain(),'repeat')!;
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
  }

  /** Converts highway-world (x, s) to screen (sx, sy) where +s goes UP on screen */
  private toScreen(worldX: number, s: number): [number, number] {
    const sx = this.width * 0.5 + (worldX - this.camX) * this.zoom;
    const sy = this.height * this.anchor - (s - this.camS) * this.zoom;
    return [sx, sy];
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
    const focus = this.replaying ? p : peers.find(peer => peer.number === this.spectateTarget)?.pose ?? p;
    const speedNorm = Math.min(1, focus.speed / 44);
    // Fit more traffic ahead at speed. Keep the car clear of the portrait control banks.
    const portrait = touchRace && this.height > this.width;
    const motion = !this.reducedMotion.matches;
    const rush = motion ? Math.max(0, Math.min(1, (focus.speed - 23) / 22)) : 0;
    const boost = focus === p && p.boostTimer > 0;
    const snap = this.resized || Math.abs(this.camS - focus.s) > 30;
    if (snap) this.smoke.length = 0;
    const lead = motion ? 0.048 * rush + (boost ? 0.025 : 0) - (focus.braking ? 0.018 : 0) : 0;
    this.lookAhead += (lead - this.lookAhead) * (snap ? 1 : 1 - Math.exp(-5 * dt));
    const anchor = portrait ? Math.max(.52, Math.min(.71, 1 - 192 / this.height)) : .73;
    this.anchor = Math.min(portrait ? .71 : .80, anchor + (portrait ? Math.min(0, this.lookAhead) : this.lookAhead));
    const sweep = motion && !boost ? this.opening ** 2 : 0;
    const finish = motion && !this.replaying && nowMs >= this.finishAt
      ? Math.sin(Math.PI * Math.min(1, (nowMs - this.finishAt) / 2400)) : 0;
    const targetZoom = (1 + .27 * sweep + .22 * finish) * Math.max(1,Math.min(20 - 6 * speedNorm, this.width / 24, this.height / (27 + 14 * speedNorm)));
    const focusX = this.route.x(focus.s) + focus.lateral;
    this.resized=false;
    this.zoom += (targetZoom * (1 - rush * .055 - (boost && motion ? .045 : 0)) - this.zoom) * (snap ? 1 : 1 - Math.exp(-6 * dt));
    this.camS = focus.s;
    const bend = this.route.x(focus.s + 18) - this.route.x(focus.s);
    // Let the car cross the screen during a lane change. Follow it further
    // onto the service road so the controls stay clear of the vehicle.
    const offset = Math.max(-3, Math.min(3, (focus.lateral - TD_FORWARD_LANES[1]) * .65));
    const sideways = focus.speed * Math.sin(focus === p ? p.heading : focus.heading);
    const anticipate = motion ? Math.max(-1.15, Math.min(1.15, sideways * .19)) : 0;
    this.pan += (anticipate - this.pan) * (snap ? 1 : 1 - Math.exp(-6 * dt));
    const targetX = focusX - offset - 2.6 * sweep - 3 * finish + (touchRace ? 0 : 1.4) + bend * .4 + this.pan;
    this.camX += (targetX - this.camX) * (snap ? 1 : 1 - Math.exp(-9 * dt));

    const shake = motion && focus === p ? p.cameraShake * p.cameraShake * 9 : 0;
    const sxOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;
    const syOff = shake > 0.1 ? (Math.random() - 0.5) * shake : 0;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, sxOff * this.dpr, syOff * this.dpr);

    // 1. Warm West Pune 5:30 PM terracotta/ochre earth background
    ctx.fillStyle = '#73654e';
    ctx.fillRect(-20, -20, this.width + 40, this.height + 40);

    const viewMinS = this.camS - (this.height * 0.4) / this.zoom - 30;
    const viewMaxS = this.camS + (this.height * 0.85) / this.zoom + 40;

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

    // 5. Metro Line 3 barricade squeeze (Lane 2 closure) & Speed Camera lines
    this.drawRoadHazards(ctx, viewMinS, viewMaxS, nowMs);

    // 6. Radha Chowk finish threshold & painted road stencils
    this.drawRoadStencils(ctx, viewMinS, viewMaxS);

    if (this.night || this.rainy) {
      ctx.fillStyle = this.night ? '#020923ad' : '#112d494d';
      ctx.fillRect(-8, -8, this.width + 16, this.height + 16);
    }
    // Warm street lamps with a separate reflected pool on wet asphalt.
    for (let s = Math.floor(viewMinS / 34) * 34; s < viewMaxS; s += 34) {
      const [x,y] = this.toScreen(this.route.x(s) - 1.4, s);
      const z = this.zoom;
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
      ctx.fillStyle = '#293441';
      ctx.fillRect(x-z*1.5,y,z*1.5,z*.13);
      ctx.fillStyle = this.night ? '#fff4bc' : '#c4cbd0';
      ctx.fillRect(x-z*1.9,y-z*.1,z*.74,z*.31);
    }
    // 7. Traffic vehicles + Player vehicle (sorted slightly by S so roofs overlap cleanly)
    const blinkLit = Math.floor(nowMs / 220) % 2 === 0;
    for (let i = 0; i < sim.agents.length; i++) {
      const a = sim.agents[i];
      if (a.s < viewMinS || a.s > viewMaxS) continue;
      this.drawVehicle(ctx, a.kind, a.color, a.s, a.lateral, a.heading, a.steeringAngle, a.direction, a.braking, a.blinker !== 0 && blinkLit ? a.blinker : 0, a.wrongSide, a.wheelPhase, a.helmetColor, a.jacketColor, a.lean, a.headYaw, false);
    }
    const peerColors = ['#d8f28a', '#67dbe8', '#fbc26e', '#f472b6'];
    for (const { number, name, pose, ride, status, kind } of peers) {
      if (!pose || pose.s < viewMinS || pose.s > viewMaxS) continue;
      const [x, y] = this.toScreen(this.route.x(pose.s) + pose.lateral, pose.s);
      const tint = number === 0 ? '#82eefe' : peerColors[(number - 1) % peerColors.length];
      ctx.save();
      ctx.globalAlpha = number === 0 ? .33 : pose === focus || (sim.solidRivals && status === 'racing') ? 1 : 0.64;
      this.drawVehicle(ctx, kind ?? TD_PLAYER_SPECS[ride].kind, tint, pose.s, pose.lateral, pose.heading,
        pose.steeringAngle, 1, pose.braking, 0, false, pose.wheelPhase, tint, '#1e293b', pose.lean ?? 0, 0, false);
      ctx.globalAlpha = 1;
      const tag = number === 0 ? 'PB' : name ? `P${number} · ${name}` : `P${number}`;
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#0c1b16';
      ctx.strokeText(tag, x, y - 3.0 * this.zoom);
      ctx.fillStyle = tint;
      ctx.fillText(tag, x, y - 3.0 * this.zoom);
      ctx.restore();
    }
    this.drawVehicle(
      ctx, p.kind, p.paint, p.s, p.lateral, p.heading + p.spin, p.steeringAngle, 1, p.braking, 0, p.dipperOn,
      p.wheelPhase, '#facc15', '#1e293b', p.lean, p.headYaw, true, p.bodyRoll, p.bodyPitch
    );

    if (p.draftCharge > .02 || p.boostTimer > 0) {
      const [x,y] = this.toScreen(this.route.x(p.s) + p.lateral,p.s);
      const tail=y+TD_VEHICLE_SPECS[p.kind].length*this.zoom*.5;
      const boosting=p.boostTimer>0;
      const progress=boosting?p.boostTimer/2:Math.min(1,p.draftCharge/.7);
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

    // 9. 2.5D Angled Parallax Buildings (Wakad, Balewadi, Mhalunge, Stadium, Hotel Orchid)
    this.drawBuildings25D(ctx, viewMinS, viewMaxS);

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
    // Road-distance driven highlights stay at the periphery, clear of traffic.
    if (rush > 0) {
      ctx.save();
      ctx.strokeStyle = boost ? '#a9f6ff' : '#fff3cc';
      ctx.lineWidth = 1.4;
      const span = this.height + 130;
      for (let i = 0; i < 26; i++) {
        const edge = this.width * (0.015 + ((i * 37) % 19) / 158);
        const x = i % 2 ? edge : this.width - edge;
        const y = (i * 173 + focus.s * (12 + i % 7)) % span - 110;
        ctx.globalAlpha = rush * (boost ? .38 : .2) * (1 - edge / (this.width * .16));
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (i % 2 ? -2 : 2), y + (28 + i % 9 * 8) * rush);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (this.rainy) {
      const count = Math.min(this.budget < 1.1 ? 160 : 440, Math.round(this.width * this.height / 1900));
      const phase = motion ? nowMs : 0;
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
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.restore();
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

  private drawRibbon(ctx: CanvasRenderingContext2D, sStart: number, sEnd: number, leftOff: number, rightOff: number, fill: string, step = 12): void {
    if (sEnd <= sStart) return;
    ctx.beginPath();
    let first = true;
    for (let s = sStart; s <= sEnd; s = Math.min(s + step, sEnd)) {
      const cx = this.route.x(s);
      const [sx, sy] = this.toScreen(cx + leftOff, s);
      if (first) { ctx.moveTo(sx, sy); first = false; } else ctx.lineTo(sx, sy);
      if (s === sEnd) break;
    }
    for (let s = sEnd; s >= sStart; s = Math.max(s - step, sStart)) {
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
    const s1 = Math.min(this.route.length + 120, Math.ceil(maxS / 10) * 10);

    // Parallel Left & Right Service Roads (broken cleanly across Mula River Bridge)
    for (const [segA, segB] of [[s0, Math.min(s1, TD_MULA_START - 12)], [Math.max(s0, TD_MULA_END + 12), s1]] as const) {
      if (segB <= segA) continue;
      this.drawRibbon(ctx, segA, segB, TD_SERVICE_OUTER, TD_DIVIDER_X, '#464a50');
      this.drawRibbon(ctx, segA, segB, -TD_DIVIDER_X, -TD_SERVICE_OUTER, '#464a50');
      // Outer concrete curb of service road
      this.drawRibbon(ctx, segA, segB, TD_SERVICE_OUTER - 0.55, TD_SERVICE_OUTER, '#d6d2c7');
    }

    // Main 6-lane divided NH-48 asphalt + central median
    this.drawRibbon(ctx, s0, s1, TD_MAIN_LEFT_EDGE, -TD_MEDIAN_HALF, '#383d44');
    this.drawRibbon(ctx, s0, s1, TD_MEDIAN_HALF, -TD_MAIN_LEFT_EDGE, '#383d44');

    // Anchor grain to the road so the texture moves with the lane markings.
    const [originX,originY]=this.toScreen(0,0);
    const scale=this.zoom/17;
    this.grain.setTransform(new DOMMatrix().translate(originX,originY).scale(scale));
    ctx.fillStyle=this.grain;
    ctx.fillRect(0,0,this.width,this.height);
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
    ctx.strokeStyle = 'rgba(235, 236, 228, 0.82)';
    ctx.lineWidth = Math.max(1.5, 0.14 * this.zoom);
    const dashStep = 10;
    const dashStart = Math.floor(s0 / dashStep) * dashStep;
    ctx.beginPath();
    for (let s = dashStart; s < s1; s += dashStep) {
      const sEnd = s + 3.8;
      const cx0 = this.route.x(s);
      const cx1 = this.route.x(sEnd);
      for (const lx of [-TD_MEDIAN_HALF - TD_LANE_WIDTH, -TD_MEDIAN_HALF - 2 * TD_LANE_WIDTH, TD_MEDIAN_HALF + TD_LANE_WIDTH, TD_MEDIAN_HALF + 2 * TD_LANE_WIDTH]) {
        const [x0, y0] = this.toScreen(cx0 + lx, s);
        const [x1, y1] = this.toScreen(cx1 + lx, sEnd);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      // Left service road centerline dash
      if (s < TD_MULA_START - 16 || s > TD_MULA_END + 16) {
        const [x0, y0] = this.toScreen(cx0 + TD_SERVICE_CENTER, s);
        const [x1, y1] = this.toScreen(cx1 + TD_SERVICE_CENTER, sEnd);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
    }
    ctx.stroke();

    // Black-and-white Indian kerb stripes along central median & divider
    ctx.strokeStyle = '#1b1d20';
    ctx.lineWidth = Math.max(2, 0.28 * this.zoom);
    ctx.beginPath();
    for (let s = Math.floor(s0 / 6) * 6; s < s1; s += 6) {
      const cx0 = this.route.x(s);
      const cx1 = this.route.x(s + 3);
      for (const mx of [-TD_MEDIAN_HALF, TD_MEDIAN_HALF]) {
        const [x0, y0] = this.toScreen(cx0 + mx, s);
        const [x1, y1] = this.toScreen(cx1 + mx, s + 3);
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
    }
    ctx.stroke();
  }

  private drawVerge(ctx:CanvasRenderingContext2D,minS:number,maxS:number){
    const z=this.zoom;
    for(let s=Math.floor(minS/2)*2;s<maxS;s+=2){
      const [x,y]=this.toScreen(this.route.x(s),s);
      const seed=Math.abs(Math.imul(s,1597334677));
      const span=(1.9+seed%12/20)*z;
      ctx.fillStyle='#09132159';
      ctx.beginPath();ctx.ellipse(x+z*.54,y+z*.42,span*.54,span*.53,0,0,Math.PI*2);ctx.fill();
      ctx.drawImage(this.trees[seed%3],x-span*.5,y-span*.5,span,span);
      if(s%6===0){
        for(const sign of [-1,1]){
          ctx.fillStyle='#ffe79d';
          ctx.fillRect(x+sign*1.72*z-1,y,2,Math.max(2,z*.24));
        }
      }
      if(s%4===0 && (s<TD_MULA_START-12||s>TD_MULA_END+12)){
        for(const sign of [-1,1]){
          const tx=x+sign*(25.7+seed%9*.28)*z;
          const r=z*(2.3+seed%17*.09);
          if(tx+r*2<0||tx-r*2>this.width)continue;
          ctx.fillStyle='#09131c66';
          ctx.beginPath();ctx.ellipse(tx+r*.54,y+r*.5,r,r*.95,0,0,Math.PI*2);ctx.fill();
          ctx.drawImage(this.trees[(seed+sign+1)%3],tx-r,y-r,2*r,2*r);
        }
      }
      if(s%32===0){
        ctx.save();ctx.translate(x,y);ctx.scale(z,z);
        ctx.strokeStyle='#06122138';ctx.lineWidth=.19;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(6,4);ctx.stroke();
        ctx.fillStyle='#323c48';ctx.fillRect(-3.4,-.1,6.8,.2);
        ctx.fillStyle='#bac6cc';ctx.fillRect(-3.4,-.12,6.8,.085);
        for(const sign of [-1,1]){
          ctx.fillStyle='#263445';ctx.fillRect(sign*3.4-.28,-.19,.56,.38);
          ctx.fillStyle='#fff0be';ctx.fillRect(sign*3.4-.2,-.1,.4,.2);
        }
        ctx.restore();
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
    ctx.lineWidth = Math.max(1.5, 0.22 * this.zoom);
    for (let i = 0; i < sim.skids.length; i++) {
      const k = sim.skids[i];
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
        const taper = Math.min(1, (s - TD_METRO_WORK_START) / 26);
        const lat = -TD_MEDIAN_HALF - 0.35 + taper * (lane2Left + TD_MEDIAN_HALF + 0.35);
        const [x, y] = this.toScreen(this.route.x(s) + lat, s);
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(x, y, Math.max(3, 0.32 * this.zoom), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.4, 0.14 * this.zoom), 0, Math.PI * 2);
        ctx.fill();
      }
      // Blue-pink PMRDA Metro Barricade blocks
      for (const bs of [TD_METRO_WORK_START + 30, TD_METRO_WORK_START + 75, TD_METRO_WORK_START + 125]) {
        const [bx, by] = this.toScreen(this.route.x(bs) + TD_FORWARD_LANES[2], bs);
        ctx.fillStyle = '#1d4ed8';
        ctx.fillRect(bx - 1.4 * this.zoom, by - 0.35 * this.zoom, 2.8 * this.zoom, 0.7 * this.zoom);
        ctx.fillStyle = '#ec4899';
        ctx.fillRect(bx - 1.4 * this.zoom, by - 0.35 * this.zoom, 2.8 * this.zoom, 0.2 * this.zoom);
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
        ctx.arc(cx, cy, Math.max(2.5, 0.22 * this.zoom), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawRoadStencils(ctx: CanvasRenderingContext2D, minS: number, maxS: number): void {
    const stencils: Array<{ s: number; lat: number; text: string; color?: string }> = [
      { s: 55, lat: TD_FORWARD_LANES[1], text: this.route.code + ' · START' },
      { s: 255, lat: TD_SERVICE_CENTER, text: 'SERVICE MERGE ↗', color: 'rgba(250, 204, 21, 0.65)' },
      { s: 575, lat: TD_FORWARD_LANES[1], text: 'RIVER BRIDGE' },
      { s: 1245, lat: TD_FORWARD_LANES[2], text: '◀ METRO WORK', color: 'rgba(253, 224, 71, 0.78)' },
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
      ctx.fillText(st.text, x, y);
    }

    // Finish line checkered threshold at Radha Chowk (s = 3200m)
    if (maxS > this.route.length - 15 && minS < this.route.length + 15) {
      const cx = this.route.x(this.route.length);
      const [lx, fy] = this.toScreen(cx + TD_MAIN_LEFT_EDGE, this.route.length);
      const [rx] = this.toScreen(cx - TD_MEDIAN_HALF, this.route.length);
      const sq = Math.max(6, 0.8 * this.zoom);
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
    _wheelPhase: number,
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
    const roadYaw = Math.atan((this.route.x(s+1) - this.route.x(s-1)) * .5);
    const angle = direction === 1 ? roadYaw + heading : roadYaw + Math.PI + heading;

    const w = spec.width * this.zoom;
    const l = spec.length * this.zoom;

    // 2.5D parallax roof shift (subtle perspective offset away from viewport center)
    const parX = ((sx - this.width * 0.5) / this.width) * spec.height * 0.22 * this.zoom;
    const parY = ((sy - this.height * 0.55) / this.height) * spec.height * 0.22 * this.zoom;

    ctx.save();
    ctx.translate(sx, sy);

    // 1. Directional 5:30 PM golden-hour ground shadow (cast slightly down-left / east-southeast)
    ctx.save();
    const lampDistance = ((s % 34) + 34) % 34;
    const lamp = this.night ? Math.cos(lampDistance * Math.PI / 17) : 0;
    ctx.translate(spec.height * (this.night ? -.23 - lamp*.1 : .32) * this.zoom,
      spec.height * (this.night ? Math.sin(lampDistance * Math.PI / 17) * .25 : .18) * this.zoom);
    ctx.rotate(angle);
    ctx.fillStyle = this.night ? 'rgba(2,5,15,' + (.38 + lamp*.16) + ')' : this.rainy ? '#0b192a3b' : '#090d167d';
    this.roundRect(ctx, -w * 0.52, -l * 0.5, w * 1.04, l, Math.min(w * 0.25, 6));
    ctx.fill();
    ctx.restore();

    ctx.rotate(angle);

    // 2. Headlight / Dipper / Wrong-side scooter light cones (-Y is forward in local rotated frame!)
    const broken = isPlayer && this.damage >= .45;
    if (this.rainy) {
      for (const side of [-1, 1]) {
        const trail = ctx.createLinearGradient(0, l * .45, 0, l * 1.55);
        trail.addColorStop(0, braking ? '#ff3838be' : '#ff766275');
        trail.addColorStop(1, '#ff483400');
        ctx.fillStyle = trail;
        ctx.fillRect(side * w * .31 - w * .09, l * .45, w * .18, l * 1.1);
      }
    }
    if (this.night || highBeam || isPlayer || direction === -1) {
      const coneLen = this.night ? this.zoom * (highBeam ? 29 : isPlayer ? 19 : 8) : highBeam ? l * 4.5 : l * 1.7;
      const coneW = this.night ? Math.max(w, this.zoom * 1.5) * (broken ? 2.3 : 4.4) : highBeam ? w * 2.2 : w * 1.1;
      const g = ctx.createLinearGradient(0, -l * 0.48, 0, -l * 0.48 - coneLen);
      g.addColorStop(0, this.night ? (highBeam ? '#fff8cda0' : '#fff2bc69') : highBeam ? 'rgba(255, 248, 210, 0.42)' : 'rgba(255, 246, 214, 0.16)');
      g.addColorStop(1, 'rgba(255, 246, 214, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(broken ? 0 : -w * 0.36, -l * 0.48);
      ctx.lineTo(w * 0.36, -l * 0.48);
      ctx.lineTo(coneW * 0.5, -l * 0.48 - coneLen);
      ctx.lineTo(broken ? -w * .3 : -coneW * 0.5, -l * 0.48 - coneLen);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Turning Front Wheels & Rear Wheels
    if (!spec.isTwoWheeler) {
      const tw = Math.max(2.2, 0.24 * this.zoom);
      const tl = Math.max(4.5, 0.62 * this.zoom);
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
    if (spec.isTwoWheeler) {
      // Two-wheeler chassis + front tire turning + helmeted rider with backpack!
      ctx.save();
      ctx.translate(lean * 0.45 * this.zoom, 0);
      // Front & rear tires
      ctx.fillStyle = '#111317';
      ctx.fillRect(-w * 0.2, -l * 0.5, w * 0.4, l * 0.32);
      ctx.fillRect(-w * 0.22, l * 0.16, w * 0.44, l * 0.34);
      // Body / tank / scooter apron
      ctx.fillStyle = color;
      this.roundRect(ctx, -w * 0.42, -l * 0.36, w * 0.84, l * 0.74, w * 0.32);
      ctx.fill();
      // Handlebars
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1.8, 0.12 * this.zoom);
      ctx.beginPath();
      ctx.moveTo(-w * 0.56, -l * 0.22);
      ctx.lineTo(w * 0.56, -l * 0.22);
      ctx.stroke();
      // Rider shoulders & backpack
      ctx.fillStyle = jacketColor;
      this.roundRect(ctx, -w * 0.52, -l * 0.08, w * 1.04, l * 0.34, w * 0.28);
      ctx.fill();
      ctx.fillStyle = '#18181b';
      this.roundRect(ctx, -w * 0.34, l * 0.04, w * 0.68, l * 0.24, w * 0.18);
      ctx.fill();
      // Helmet with visor (turns with headYaw!)
      ctx.save();
      ctx.translate(0, -l * 0.04);
      ctx.rotate(headYaw);
      ctx.fillStyle = helmetColor;
      ctx.beginPath();
      ctx.arc(0, 0, w * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#090d14';
      ctx.fillRect(-w * 0.24, -w * 0.34, w * 0.48, w * 0.14);
      ctx.restore();
      ctx.restore();
    } else if (kind === 'auto') {
      // Iconic Pune Yellow-and-Black Auto Rickshaw!
      ctx.fillStyle = '#facc15';
      this.roundRect(ctx, -w * 0.48, -l * 0.48, w * 0.96, l * 0.96, w * 0.28);
      ctx.fill();
      // Black canopy top with 2.5D roof shift
      ctx.fillStyle = '#18181b';
      this.roundRect(ctx, -w * 0.44 + parX * 0.3, -l * 0.16 + parY * 0.3, w * 0.88, l * 0.6, w * 0.18);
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
      ctx.fillRect(-w * 0.42 + parX * 0.35, -l * 0.45 + parY * 0.35, w * 0.84, l * 0.2);
      // Mixer drum with diagonal white stripe
      ctx.fillStyle = '#f97316';
      this.roundRect(ctx, -w * 0.44 + parX * 0.4, -l * 0.16 + parY * 0.4, w * 0.88, l * 0.58, w * 0.35);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-w * 0.4 + parX * 0.4, l * 0.04 + parY * 0.4, w * 0.8, l * 0.16);
    } else if (kind === 'tata_truck') {
      // Classic Indian Tata Cargo Truck (saffron/colored cab + tarpaulin/open ribbed cargo bed)
      ctx.fillStyle = '#d97706';
      this.roundRect(ctx, -w * 0.48, -l * 0.49, w * 0.96, l * 0.27, 3);
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.fillRect(-w * 0.4, -l * 0.46, w * 0.8, l * 0.09);
      ctx.fillStyle = color;
      this.roundRect(ctx, -w * 0.49 + parX * 0.35, -l * 0.19 + parY * 0.35, w * 0.98, l * 0.68, 2);
      ctx.fill();
      // Cargo ribs
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.2;
      for (let ry = -l * 0.12; ry < l * 0.44; ry += l * 0.14) {
        ctx.beginPath();
        ctx.moveTo(-w * 0.45 + parX * 0.35, ry + parY * 0.35);
        ctx.lineTo(w * 0.45 + parX * 0.35, ry + parY * 0.35);
        ctx.stroke();
      }
    } else if (kind === 'pmpml_bus' || kind === 'shivneri_bus') {
      // Pune PMPML City Bus / Shivneri AC Volvo Coach
      ctx.fillStyle = color;
      this.roundRect(ctx, -w * 0.49, -l * 0.5, w * 0.98, l, 4);
      ctx.fill();
      // 2.5D roof with AC pods
      const rx = parX * 0.4;
      const ry = parY * 0.4;
      ctx.fillStyle = kind === 'shivneri_bus' ? '#e2e8f0' : color;
      this.roundRect(ctx, -w * 0.46 + rx, -l * 0.47 + ry, w * 0.92, l * 0.94, 3);
      ctx.fill();
      if (kind === 'shivneri_bus') {
        ctx.fillStyle = '#0284c7';
        ctx.fillRect(-w * 0.47 + rx, -l * 0.42 + ry, w * 0.94, l * 0.12);
        ctx.fillStyle = '#cbd5e1';
        this.roundRect(ctx, -w * 0.3 + rx, -l * 0.15 + ry, w * 0.6, l * 0.35, 3);
        ctx.fill();
      } else {
        // White PMPML roof stripe
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-w * 0.34 + rx, -l * 0.36 + ry, w * 0.68, l * 0.72);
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
      const rx = parX * 0.32 + bodyRoll * 0.16 * this.zoom;
      const ry = parY * 0.32 - bodyPitch * 0.14 * this.zoom;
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
      ctx.fillStyle = '#f6eccc';
      ctx.fillRect(-w*.115,l*.42,w*.23,l*.026);
      if (isPlayer || this.budget > 1) {
        const sweep = this.rainy && !this.reducedMotion.matches ? .5+.5*Math.sin(this.clock*.009) : 0;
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

    if (this.night || broken) {
      ctx.fillStyle = broken ? '#160f16' : '#fffbd9';
      ctx.fillRect(-w * .4, -l * .48, w * .26, Math.max(2, this.zoom * .16));
      ctx.fillStyle = '#fffbd9';
      ctx.fillRect(w * .14, -l * .48, w * .26, Math.max(2, this.zoom * .16));
    }
    if (isPlayer && this.damage > .07) {
      ctx.save();
      ctx.lineWidth = Math.max(1, this.zoom * .09);
      for (let i = 0; i < Math.ceil(this.damage * 8); i++) {
        const dx = ((i * 7) % 11 / 13 - .4) * w, dy = ((i * 5) % 13 / 16 - .39) * l;
        ctx.strokeStyle = i % 2 ? '#e2e7efcf' : '#181721de';
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.lineTo(dx + w * .08, dy + l * .06);
        ctx.lineTo(dx - w * .06, dy + l * .13);
        ctx.stroke();
      }
      if (this.damage >= .65 && !this.reducedMotion.matches) {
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
    if (braking || this.night) {
      ctx.fillStyle = braking ? '#ff4735' : '#bd1820';
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = this.budget < 1.1 ? 0 : braking ? 10 : 4;
      ctx.fillRect(-w * 0.42, tailY - 2, w * 0.24, 3.5);
      ctx.fillRect(w * 0.18, tailY - 2, w * 0.24, 3.5);
      ctx.shadowBlur = 0;
    } else if (!spec.isTwoWheeler) {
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
    if (m1 > m0) {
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
      { s: 910, label: 'मैदान  |  METRO LINE 3 WORK AHEAD' },
      { s: 2080, label: 'बाजार चौक  |  ' + this.route.name.toUpperCase() + ' ' + ((this.route.length-2080)/1000).toFixed(1) + ' KM' },
      { s: this.route.length, label: this.route.name.toUpperCase() + '  |  FINISH', bg: '#0b663a' },
    ];
    for (const g of gantries) {
      if (g.s < minS || g.s > maxS) continue;
      const cx = this.route.x(g.s);
      const [lx, sy] = this.toScreen(cx + TD_MAIN_LEFT_EDGE - 0.6, g.s);
      const [rx] = this.toScreen(cx - TD_MEDIAN_HALF + 0.6, g.s);
      ctx.save();
      ctx.globalAlpha = .16 + .84 * Math.min(1,Math.abs(g.s-this.camS)/13);
      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(lx, sy + 6, rx - lx, 14);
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

  private drawBuildings25D(ctx: CanvasRenderingContext2D, minS: number, maxS: number): void {
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (b.s + b.l < minS || b.s - b.l > maxS) continue;
      const cx = this.route.x(b.s) + b.offset;
      const [bx, by] = this.toScreen(cx, b.s);
      const bw = b.w * this.zoom;
      const bl = b.l * this.zoom;

      // 2.5D roof parallax offset
      const px = ((bx - this.width * 0.5) / this.width) * b.h * 0.34 * this.zoom;
      const py = ((by - this.height * 0.55) / this.height) * b.h * 0.34 * this.zoom;

      // Ground shadow
      ctx.fillStyle = 'rgba(18, 20, 24, 0.28)';
      ctx.fillRect(bx - bw * 0.5 + b.h * 0.35 * this.zoom, by - bl * 0.5 + b.h * 0.2 * this.zoom, bw, bl);

      if (b.kind === 'stadium') {
        // Balewadi Stadium curved roof ring + 4 glowing floodlight towers
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.ellipse(bx + px * 0.5, by + py * 0.5, bw * 0.5, bl * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3f6212';
        ctx.beginPath();
        ctx.ellipse(bx + px * 0.3, by + py * 0.3, bw * 0.32, bl * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fef9c3';
        for (const [fx, fy] of [[-0.45, -0.42], [0.45, -0.42], [-0.45, 0.42], [0.45, 0.42]]) {
          ctx.beginPath();
          ctx.arc(bx + fx * bw + px * 0.8, by + fy * bl + py * 0.8, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }

      // Base footprint wall
      ctx.fillStyle = b.kind === 'it' ? '#1e364a' : '#8a8175';
      ctx.fillRect(bx - bw * 0.5, by - bl * 0.5, bw, bl);

      // 2.5D elevated roof slab
      ctx.fillStyle = b.color;
      ctx.fillRect(bx - bw * 0.5 + px, by - bl * 0.5 + py, bw, bl);
      ctx.strokeStyle = b.kind === 'orchid' ? '#d4a024' : 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = b.kind === 'orchid' ? 2.5 : 1.2;
      ctx.strokeRect(bx - bw * 0.5 + px, by - bl * 0.5 + py, bw, bl);

      // Rooftop terrace details (water tank / AC chiller)
      ctx.fillStyle = b.kind === 'it' ? '#64748b' : '#94a3b8';
      ctx.fillRect(bx - bw * 0.22 + px, by - bl * 0.18 + py, bw * 0.44, bl * 0.36);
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

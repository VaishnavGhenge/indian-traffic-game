import type { TDVehicleKind, TDVehicleSpec } from './TopDownTypes';

/** Screen point. */
export type Pt = [number, number];
/** Vehicle-local point to screen. a: metres ahead of the vehicle centre along the
 * camera's forward axis, b: metres to screen right, h: metres above the road. */
export type Project = (a: number, b: number, h: number) => Pt;

type Ctx = CanvasRenderingContext2D;

const toneCache = new Map<string, string>();
/** Scale a #rrggbb paint for night and rain. Lamps and lit glass skip this. */
export function tone(hex: string, k: number): string {
  const q = Math.round(k * 16);
  if (q === 16 || hex.length !== 7 || hex[0] !== '#') return hex;
  const key = hex + q;
  let out = toneCache.get(key);
  if (!out) {
    const n = parseInt(hex.slice(1), 16), f = q / 16, cool = Math.max(0, 1 - f) * 16;
    const ch = (v: number, lift: number) => Math.max(0, Math.min(255, Math.round(v * f + lift)));
    out = `rgb(${ch(n >> 16 & 255, 0)},${ch(n >> 8 & 255, cool * .35)},${ch(n & 255, cool)})`;
    toneCache.set(key, out);
  }
  return out;
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.lineTo(x + w - k, y); ctx.quadraticCurveTo(x + w, y, x + w, y + k);
  ctx.lineTo(x + w, y + h - k); ctx.quadraticCurveTo(x + w, y + h, x + w - k, y + h);
  ctx.lineTo(x + k, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - k);
  ctx.lineTo(x, y + k); ctx.quadraticCurveTo(x, y, x + k, y);
  ctx.closePath();
}

function glow(ctx: Ctx, x: number, y: number, r: number, rgb: string, alpha: number) {
  if (r < 1.5) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

export interface TrafficLook {
  kind: TDVehicleKind;
  spec: TDVehicleSpec;
  color: string;
  /** The end nearest the camera is the vehicle's front (oncoming traffic). */
  facing: boolean;
  braking: boolean;
  /** Lit indicator by screen side: -1 left, 1 right, 0 off. */
  blinker: number;
  night: boolean;
  wet: boolean;
  beam: boolean;
  shade: number;
  helmet: string;
  jacket: string;
  /** Screen-space lean for two-wheelers, + tips the rider to the right. */
  lean: number;
}

interface Face { x: number; y: number; w: number; h: number; vis: number; topInset: number }
interface Part {
  layer: number; a0: number; a1: number; bw: number; topBw: number; h0: number; h1: number;
  side: string; top: string | null; near: string | null;
  detail?: (f: Face) => void;
}

const CAR_SHAPES: Partial<Record<TDVehicleKind, [belt: number, clear: number, cabRear: number, cabFront: number]>> = {
  swift: [.88, .2, -.47, .12],
  i20: [.84, .17, -.46, .1],
  creta: [.98, .24, -.47, .14],
  fortuner: [1.12, .3, -.48, .14],
  nano: [.9, .2, -.48, .3],
  m5: [.92, .16, -.38, .14],
  porsche: [.82, .13, -.42, .16],
  gtr: [.86, .14, -.36, .12],
  ferrari: [.76, .12, -.3, .2],
  lambo: [.74, .11, -.28, .24],
  f1: [.6, .08, -.2, .04],
};

/** Paint one traffic vehicle as seen from the road. */
export function drawTraffic(ctx: Ctx, P: Project, px: number, o: TrafficLook): void {
  if (o.spec.isTwoWheeler) { drawRider(ctx, P, px, o); return; }
  const { spec, kind, facing, night } = o;
  const L = spec.length, hl = L / 2, hw = spec.width / 2, H = spec.height;
  const T = (c: string, k = 1) => tone(c, o.shade * k);
  const A = (v: number) => facing ? -v : v;
  const fill = (c: string, ...pts: Pt[]) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
  };

  // Simple silhouette for distant traffic.
  if (px * spec.width < 13) {
    const [x0, y0] = P(-hl, -hw, 0), [x1, y1] = P(-hl, hw, H);
    ctx.fillStyle = T(o.color);
    ctx.fillRect(x0, y1, x1 - x0, y0 - y1);
    ctx.fillStyle = T('#16202c');
    ctx.fillRect(x0 + (x1 - x0) * .12, y1 + (y0 - y1) * .12, (x1 - x0) * .76, (y0 - y1) * .3);
    if (night || o.braking || facing) {
      ctx.fillStyle = facing ? '#fff6cf' : o.braking ? '#ff4636' : '#c21d24';
      const ly = y1 + (y0 - y1) * .62, lw = Math.max(1, (x1 - x0) * .2);
      ctx.fillRect(x0, ly, lw, lw * .7);
      ctx.fillRect(x1 - lw, ly, lw, lw * .7);
      if (night && facing) glow(ctx, (x0 + x1) / 2, ly, (x1 - x0) * 1.6, '255,244,200', .55);
    }
    return;
  }

  // Contact shadow.
  fill(night ? 'rgba(1,3,9,.5)' : o.wet ? 'rgba(8,16,26,.3)' : 'rgba(6,10,16,.42)',
    P(-hl - .1, -hw - .1, 0), P(-hl - .1, hw + .1, 0), P(hl, hw + .1, 0), P(hl, -hw - .1, 0));

  const parts: Part[] = [];
  const part = (layer: number, v0: number, v1: number, bw: number, h0: number, h1: number,
    side: string, top: string | null, near: string | null, detail?: (f: Face) => void, topBw = bw) => {
    const a = A(v0), b = A(v1);
    parts.push({ layer, a0: Math.min(a, b), a1: Math.max(a, b), bw, topBw, h0, h1, side, top, near, detail });
  };
  // Quad on the visible flank, in vehicle coordinates (supports sloped cabin sides via bw1).
  const flank = (c: string, vis: number, v0: number, v1: number, bw0: number, h0: number, h1: number, bw1 = bw0) =>
    fill(c, P(A(v0), vis * bw0, h0), P(A(v1), vis * bw0, h0), P(A(v1), vis * bw1, h1), P(A(v0), vis * bw1, h1));
  const wheel = (vis: number, v: number, bw: number, r: number) => {
    const c = P(A(v), vis * bw, r), e = P(A(v) + r, vis * bw, r), b = P(A(v) - r, vis * bw, r);
    const ry = (P(A(v), vis * bw, 0)[1] - P(A(v), vis * bw, 2 * r)[1]) / 2;
    const rx = Math.abs(e[0] - b[0]) / 2;
    if (rx < 1.2) return;
    ctx.fillStyle = T('#0c0e12');
    ctx.beginPath(); ctx.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = T('#8d969f');
    ctx.beginPath(); ctx.ellipse(c[0], c[1], rx * .48, ry * .48, 0, 0, Math.PI * 2); ctx.fill();
  };
  // Tyres on the near axle, seen end-on.
  const tyres = (track: number, tw: number, r: number) => {
    for (const sd of [-1, 1]) {
      const [x0, y0] = P(-hl + .2, sd * track - tw / 2, 0), [x1, y1] = P(-hl + .2, sd * track + tw / 2, 2 * r);
      ctx.fillStyle = T('#0a0c10');
      rr(ctx, x0, y1, x1 - x0, y0 - y1, (x1 - x0) * .3); ctx.fill();
    }
  };
  let face: Face = { x: 0, y: 0, w: 1, h: 1, vis: 0, topInset: 0 };
  const u = (c: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = c;
    ctx.fillRect(face.x + face.w * x, face.y + face.h * y, face.w * w, face.h * h);
  };
  const up = (c: string, ...pts: Pt[]) => fill(c, ...pts.map(([x, y]) => [face.x + face.w * x, face.y + face.h * y] as Pt));
  const text = (label: string, cx: number, cy: number, size: number, maxW: number, c: string) => {
    const fs = face.h * size;
    if (fs < 5) return;
    ctx.font = `800 ${fs.toFixed(1)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = c;
    ctx.fillText(label, face.x + face.w * cx, face.y + face.h * cy, face.w * maxW);
  };
  /** Head or tail lamp with indicator and glow. Coordinates are face units. */
  const lamps = (y: number, w: number, h: number, inset = .03) => {
    for (const sd of [-1, 1]) {
      const x = sd < 0 ? inset : 1 - inset - w;
      const cx = face.x + face.w * (x + w / 2), cy = face.y + face.h * (y + h / 2);
      if (facing) {
        u(night ? '#fffbe2' : T('#e9eff3'), x, y, w, h);
        u(night ? '#ffffff' : T('#ffffff'), x + w * .2, y + h * .2, w * .35, h * .5);
        if (night) glow(ctx, cx, cy, px * (o.beam ? 1.5 : 1.05), '255,243,200', .7);
        else if (o.wet) glow(ctx, cx, cy, px * .4, '255,246,214', .45);
      } else {
        u(o.braking ? '#ff3b2c' : night ? '#c81b25' : T('#96151f'), x, y, w, h);
        u(o.braking ? '#ffd9a0' : '#ffffff55', x + w * .15, y + h * .15, w * .7, h * .22);
        if (o.braking) glow(ctx, cx, cy, px * .5, '255,50,36', .6);
        else if (night) glow(ctx, cx, cy, px * .26, '230,30,40', .45);
      }
      if (o.blinker === sd) {
        const bx = sd < 0 ? x : x + w * .55;
        u('#ffb81c', bx, y, w * .45, h);
        glow(ctx, face.x + face.w * (bx + w * .22), cy, px * .34, '255,176,24', .65);
      }
    }
  };
  const plate = (y: number, h: number, commercial: boolean) => {
    u(T(commercial ? '#f6cf3f' : '#f4f2e6'), .37, y, .26, h);
    if (face.w > 64) {
      ctx.font = `800 ${(face.h * h * .78).toFixed(1)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = T('#141d28');
      ctx.fillText('MH 12', face.x + face.w * .5, face.y + face.h * (y + h * .54), face.w * .23);
    }
  };
  const glass = T(night ? '#0c1520' : '#1f3546');
  const trim = T('#12171f');

  if (kind === 'pmpml_bus' || kind === 'shivneri_bus') {
    const volvo = kind === 'shivneri_bus', clear = .42;
    tyres(hw - .32, .34, .5);
    part(0, -hl, hl, hw, clear, H, T(o.color, .74), T(volvo ? '#dce5ee' : o.color, 1.08), T(o.color), f => {
      face = f;
      if (f.vis) {
        if (volvo) flank(T('#0a6aa8', .8), f.vis, -hl, hl, hw, H * .3, H * .44);
        flank(T('#f2bd3a', .8), f.vis, -hl, hl, hw, H * .44, H * .47);
        flank(glass, f.vis, -hl + .5, hl - .6, hw, H * .52, H * .84);
        for (let v = -hl + .5; v < hl - .7; v += 1.45) flank(T(o.color, .68), f.vis, v, v + .12, hw, H * .52, H * .84);
        if (!volvo) flank(T('#101820'), f.vis, hl - 2.2, hl - 1.3, hw, clear + .08, H * .8);
        wheel(f.vis, -hl + L * .26, hw, .5);
        wheel(f.vis, hl - L * .2, hw, .5);
      }
      u('#ffffff14', 0, 0, 1, .03);
      if (facing) {
        u(T('#0b1220'), .18, .025, .64, .075);
        text(volvo ? 'SHIVNERI' : 'PMPML', .5, .064, .058, .58, '#ffc44d');
        u(glass, .05, .12, .9, .42);
        u(night ? '#2a3a4c' : '#52718a', .07, .14, .86, .1);
        u(T(o.color, .8), .492, .12, .016, .42);
        if (volvo) u(T('#0a6aa8'), 0, .58, 1, .08);
        u(trim, .3, .7, .4, .13);
        lamps(.72, .15, .09, .05);
        plate(.86, .06, true);
        u(trim, 0, .93, 1, .07);
      } else {
        u(glass, .1, .08, .8, .3);
        u(night ? '#22303f' : '#3f5a70', .12, .1, .76, .08);
        if (volvo) u(T('#0a6aa8'), 0, .42, 1, .1);
        text(volvo ? 'SHIVNERI' : 'PMPML', .5, .47, .075, .7, volvo ? '#f4f8fb' : '#ffe08a');
        for (let i = 0; i < 5; i++) u('#00000030', .3, .58 + i * .034, .4, .014);
        lamps(.58, .1, .2, .03);
        plate(.82, .07, true);
        u(trim, 0, .92, 1, .08);
      }
    });
  } else if (kind === 'tata_truck' || kind === 'cement_mixer') {
    const mixer = kind === 'cement_mixer';
    const cabV = hl * .32, deck = mixer ? 1.25 : 1.02;
    const cabPaint = mixer ? '#ea580c' : '#d97706';
    tyres(hw - .34, .4, .52);
    // Strict front-to-back layering: when seen from behind (!facing), front cab draws FIRST (0),
    // rear chassis & bumper second (1), cargo/drum last (2). Reversed when oncoming (facing).
    const cabLayer = facing ? 2 : 0;
    const chassisLayer = facing ? 0 : 1;
    const cargoLayer = facing ? 1 : 2;
    part(chassisLayer, -hl, cabV, hw - .12, .5, deck, T('#2a313b'), T('#2f3742'), T('#232a33'), f => {
      face = f;
      if (f.vis) {
        wheel(f.vis, -hl + 1.35, hw - .08, .52);
        if (L > 7.8) wheel(f.vis, -hl + 2.5, hw - .08, .52);
      }
      if (!facing) {
        u(T('#e9b21e'), 0, .02, 1, .2);
        for (let i = 0; i < 8; i++) u(T('#1b1f26'), .02 + i * .125, .02, .06, .2);
        lamps(.34, .11, .34, .04);
        plate(.44, .34, true);
      }
    });
    part(cabLayer, cabV, hl, hw - .08, .55, mixer ? 2.75 : 2.6, T(cabPaint, .72), T(cabPaint, 1.08), facing ? T(cabPaint) : T(cabPaint, .65), f => {
      face = f;
      if (f.vis) {
        flank(glass, f.vis, cabV + .5, hl - .35, hw - .08, 1.55, 2.25);
        wheel(f.vis, hl - 1.25, hw - .06, .52);
      }
      if (!facing) return;
      if (!mixer) u(T('#f2b52a'), .08, 0, .84, .07);
      u(glass, .07, .11, .86, .3);
      u(night ? '#243445' : '#4b6880', .09, .13, .82, .08);
      u(T(cabPaint, .8), .49, .11, .02, .3);
      if (mixer) u(T('#f1f5f9'), 0, .44, 1, .1);
      u(trim, .26, .56, .48, .2);
      for (let i = 0; i < 4; i++) u(T('#59626d'), .28, .585 + i * .045, .44, .015);
      lamps(.6, .15, .12, .05);
      u(T('#d9dee3'), 0, .84, 1, .16);
      plate(.87, .1, true);
    });
    if (mixer) {
      part(cargoLayer, -hl + .35, cabV - .3, hw - .1, deck, H, '', null, null, f => {
        face = f;
        // True 3D cylindrical mixer drum: far ellipse + tapered shaded barrel + near circular face.
        const vNear = facing ? cabV - .3 : -hl + .35;
        const vFar = facing ? -hl + .35 : cabV - .3;
        const aNear = A(vNear), aFar = A(vFar);
        const hMid = (deck + H) * .5;
        const r = Math.min(hw - .1, (H - deck) * .5);
        const rFar = r * (facing ? .96 : .88);
        const nL = P(aNear, -r, hMid), nR = P(aNear, r, hMid);
        const nB = P(aNear, 0, hMid - r), nT = P(aNear, 0, hMid + r);
        const fL = P(aFar, -rFar, hMid), fR = P(aFar, rFar, hMid);
        const fB = P(aFar, 0, hMid - rFar), fT = P(aFar, 0, hMid + rFar);
        const ncx = (nL[0] + nR[0]) * .5, ncy = (nB[1] + nT[1]) * .5;
        const nrx = Math.max(1, (nR[0] - nL[0]) * .5), nry = Math.max(1, (nB[1] - nT[1]) * .5);
        const fcx = (fL[0] + fR[0]) * .5, fcy = (fB[1] + fT[1]) * .5;
        const frx = Math.max(1, (fR[0] - fL[0]) * .5), fry = Math.max(1, (fB[1] - fT[1]) * .5);

        // Support cradle underneath drum
        fill(T('#2d3540'), P(aFar, -hw * .6, deck), P(aNear, -hw * .6, deck), P(aNear, -hw * .45, deck + .35), P(aFar, -hw * .45, deck + .35));
        fill(T('#2d3540'), P(aNear, hw * .6, deck), P(aFar, hw * .6, deck), P(aFar, hw * .45, deck + .35), P(aNear, hw * .45, deck + .35));

        // Cylindrical barrel silhouette (far cap + shaded hull connecting top & bottom tangent edges)
        const barrelGrad = ctx.createLinearGradient(0, Math.min(nT[1], fT[1]), 0, Math.max(nB[1], fB[1]));
        barrelGrad.addColorStop(0, T('#fb923c', 1.05));
        barrelGrad.addColorStop(.45, T('#ea580c', .94));
        barrelGrad.addColorStop(1, T('#9a3412', .82));
        ctx.fillStyle = barrelGrad;
        ctx.beginPath();
        ctx.ellipse(fcx, fcy, frx, fry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(ncx, ncy - nry);
        ctx.lineTo(fcx, fcy - fry);
        ctx.lineTo(fcx, fcy + fry);
        ctx.lineTo(ncx, ncy + nry);
        ctx.closePath();
        ctx.fill();
        // Diagonal white mixer drum bands on the barrel side
        if (Math.abs(fcx - ncx) > 3) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ncx, ncy - nry);
          ctx.lineTo(fcx, fcy - fry);
          ctx.lineTo(fcx, fcy + fry);
          ctx.lineTo(ncx, ncy + nry);
          ctx.closePath();
          ctx.clip();
          ctx.strokeStyle = T('#f8fafc', .85);
          ctx.lineWidth = Math.max(1.5, nrx * .16);
          for (const t of [.25, .62]) {
            const sx0 = ncx + (fcx - ncx) * t, sx1 = ncx + (fcx - ncx) * (t + .22);
            ctx.beginPath();
            ctx.moveTo(sx0, ncy - nry * 1.1);
            ctx.lineTo(sx1, ncy + nry * 1.1);
            ctx.stroke();
          }
          ctx.restore();
        }
        // Near circular drum end + spiral graphic + chute
        ctx.fillStyle = T('#b54a0c');
        ctx.beginPath(); ctx.ellipse(ncx, ncy, nrx, nry, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = T('#f97316');
        ctx.beginPath(); ctx.ellipse(ncx, ncy, nrx * .88, nry * .88, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = T('#f8fafc'); ctx.lineWidth = Math.max(1, nrx * .13);
        ctx.beginPath(); ctx.ellipse(ncx, ncy, nrx * .55, nry * .55, 0, .4, Math.PI * 1.5); ctx.stroke();
        ctx.fillStyle = T('#39424d');
        ctx.beginPath(); ctx.ellipse(ncx, ncy, nrx * .24, nry * .24, 0, 0, Math.PI * 2); ctx.fill();
        if (!facing) { face = f; u(T('#4a5560'), .38, .68, .24, .34); }
      });
    } else {
      part(cargoLayer, -hl, cabV - .25, hw, deck, H, T(o.color, .7), T(o.color, 1.06), T(o.color), f => {
        face = f;
        if (f.vis) {
          for (let v = -hl + .3; v < cabV - .6; v += .95) flank(T(o.color, .88), f.vis, v, v + .1, hw, deck + .1, H - .1);
          flank(T('#f2b52a', .8), f.vis, -hl, cabV - .25, hw, H - .2, H);
        }
        if (facing) return;
        u(T('#f2b52a'), 0, 0, 1, .06);
        u(T('#6d5c3d'), .04, .09, .92, .36);
        for (let i = 0; i < 5; i++) u('#00000026', .04, .14 + i * .07, .92, .012);
        u(T('#145657'), .04, .5, .92, .34);
        u(T('#ffac42'), .04, .5, .92, .045);
        u(T('#ffac42'), .04, .795, .92, .045);
        text('HORN  OK  PLEASE', .5, .675, .16, .84, T('#fff7d2'));
        u(T('#c0392b'), 0, .88, 1, .12);
      });
    }
  } else if (kind === 'auto') {
    tyres(hw - .12, .16, .22);
    part(0, -hl, hl * .5, hw, .22, .84, T('#d9a70c'), T('#f7c81a', 1.05), T('#f4c20d'), f => {
      face = f;
      if (f.vis) { wheel(f.vis, -hl + .5, hw, .22); }
      if (facing) return;
      lamps(.1, .13, .2, .05);
      plate(.38, .3, true);
      u(trim, 0, .8, 1, .2);
    });
    part(0, hl * .5, hl, hw * .5, .22, .92, T('#d9a70c'), T('#f7c81a', 1.05), T('#f4c20d'), f => {
      face = f;
      if (!facing) return;
      const cx = f.x + f.w / 2, cy = f.y + f.h * .3;
      ctx.fillStyle = night ? '#fffbe2' : T('#eef2f4');
      ctx.beginPath(); ctx.arc(cx, cy, f.w * .2, 0, Math.PI * 2); ctx.fill();
      if (night) glow(ctx, cx, cy, px * .9, '255,243,200', .65);
      u(trim, 0, .82, 1, .18);
    });
    part(1, -hl + .04, hl * .46, hw - .03, .84, H, T('#101114'), T('#1c1f26'), T('#17181c'), f => {
      face = f;
      if (f.vis) flank(T('#3b3220'), f.vis, -hl * .25, hl * .4, hw - .03, .84, H - .26, (hw - .03) * .92);
      if (facing) {
        u(glass, .08, .1, .84, .62);
        u(night ? '#1e2b3a' : '#4a6579', .1, .12, .8, .16);
        u(T('#17181c'), .49, .1, .02, .62);
      } else {
        u(glass, .26, .2, .48, .3);
        u(T('#f4c20d'), 0, .9, 1, .1);
      }
    }, (hw - .03) * .9);
  } else {
    const [belt, clear, cabRear, cabFront] = CAR_SHAPES[kind] ?? CAR_SHAPES.swift!;
    const paint = T(o.color), flankPaint = T(o.color, .7);
    tyres(hw - .13, .22, .31);
    // Wing mirrors sit just outside the body at the front of the cabin.
    for (const sd of [-1, 1]) {
      const [mx, my] = P(A(cabFront * L - .15), sd * (hw + .02), belt + .16);
      const [nx, ny] = P(A(cabFront * L - .15), sd * (hw + .2), belt);
      ctx.fillStyle = flankPaint;
      ctx.fillRect(Math.min(mx, nx), my, Math.abs(nx - mx), ny - my);
    }
    part(0, -hl, hl, hw, clear, belt, flankPaint, T(o.color, 1.1), paint, f => {
      face = f;
      if (f.vis) {
        flank('#00000030', f.vis, -hl, hl, hw, clear, clear + .14);
        wheel(f.vis, -spec.wheelbase / 2, hw, .31);
        wheel(f.vis, spec.wheelbase / 2, hw, .31);
      }
      u('#ffffff24', 0, 0, 1, .05);
      u('#00000026', 0, .6, 1, .4);
      if (facing) {
        lamps(.08, .22, .27, .03);
        u(trim, .3, .1, .4, .32);
        for (let i = 0; i < 3; i++) u(T('#566270'), .32, .15 + i * .09, .36, .03);
        plate(.52, .2, false);
        u(trim, .04, .78, .92, .22);
        if (kind === 'i20') u(T('#dc2626'), .44, 0, .12, .1);
      } else {
        lamps(.08, .2, .3, .02);
        if (kind === 'i20') u(T('#dc2626'), .44, 0, .12, .78);
        if (kind === 'fortuner') u(T('#cbd5e1'), .26, .08, .48, .05);
        u('#00000033', .22, .44, .56, .02);
        plate(.5, .22, false);
        u(trim, .03, .78, .94, .22);
        u(T('#7c8691'), .74, .88, .08, .07);
      }
    });
    const cabBw = hw - .06, roofBw = cabBw * .86;
    const roofColor = kind === 'creta' ? '#181c22' : o.color;
    part(1, cabRear * L, cabFront * L, cabBw, belt, H, T(roofColor, .62), T(roofColor, 1.08), null, f => {
      face = f;
      const cabH = H - belt;
      const bwAt = (hVal: number) => cabBw + (roofBw - cabBw) * ((hVal - belt) / cabH);
      if (f.vis) {
        const g0 = belt + .05, g1 = H - .11;
        flank(glass, f.vis, cabRear * L + .26, cabFront * L - .3, bwAt(g0), g0, g1, bwAt(g1));
        const mid = (cabRear + cabFront) * L / 2;
        flank(T(roofColor, .62), f.vis, mid - .06, mid + .06, bwAt(g0), g0, g1, bwAt(g1));
      }
      const roof = T(roofColor);
      const ti = f.topInset;
      up(roof, [0, 1], [ti, 0], [1 - ti, 0], [1, 1]);
      up(glass, [.06, .93], [ti + .06, .13], [1 - ti - .06, .13], [.94, .93]);
      if (!night) up('#ffffff1c', [ti + .08, .2], [ti + .32, .2], [.3, .86], [.09, .86]);
      // Headrests read through the glass.
      for (const x of [.22, .58]) u('#05090e99', x, .5, .2, .43);
      if (facing) {
        up(trim, [.3, .9], [.5, .62], [.52, .64], [.33, .93]);
        up(trim, [.62, .9], [.82, .62], [.84, .64], [.65, .93]);
      } else {
        u(o.braking ? '#ff4a3a' : T('#5c1218'), .4, .04, .2, .055);
        if (o.braking) glow(ctx, f.x + f.w * .5, f.y + f.h * .07, px * .22, '255,60,40', .5);
        if (kind === 'i20') { face = f; u(trim, ti - .03, -.09, 1 - 2 * ti + .06, .085); }
        if (kind === 'fortuner') { u(T('#cbd5e1'), ti + .03, -.05, .04, .06); u(T('#cbd5e1'), 1 - ti - .07, -.05, .04, .06); }
      }
    }, roofBw);
  }

  parts.sort((x, y) => x.layer - y.layer || y.a0 - x.a0);
  for (const p of parts) {
    const nl = P(p.a0, -p.bw, p.h0), nr = P(p.a0, p.bw, p.h0);
    const nlt = P(p.a0, -p.topBw, p.h1), nrt = P(p.a0, p.topBw, p.h1);
    const fl = P(p.a1, -p.bw, p.h0), fr = P(p.a1, p.bw, p.h0);
    const flt = P(p.a1, -p.topBw, p.h1), frt = P(p.a1, p.topBw, p.h1);
    // Always draw roof when its far edge is visible above the near roof edge (or slightly foreshortened).
    if (p.top && flt[1] < nlt[1] + .5) fill(p.top, nlt, nrt, frt, flt);
    let vis = 0;
    if (fl[0] < nl[0] - .4) { if (p.side) fill(p.side, fl, nl, nlt, flt); vis = -1; }
    else if (fr[0] > nr[0] + .4) { if (p.side) fill(p.side, nr, fr, frt, nrt); vis = 1; }
    const faceW = nr[0] - nl[0];
    const topInset = faceW > 1 ? Math.max(0, (nlt[0] - nl[0]) / faceW) : 0;
    const f: Face = { x: nl[0], y: nlt[1], w: faceW, h: nl[1] - nlt[1], vis, topInset };
    if (p.near) {
      if (topInset > .005) fill(p.near, nl, nlt, nrt, nr);
      else { ctx.fillStyle = p.near; ctx.fillRect(f.x, f.y, f.w, f.h); }
    }
    p.detail?.(f);
  }
  // Wet asphalt mirrors the lamps.
  if (o.wet && px > 9) {
    const [x0, y0] = P(-hl, -hw, 0), [x1] = P(-hl, hw, 0);
    const g = ctx.createLinearGradient(0, y0, 0, y0 + px * .9);
    const c = facing ? '255,244,205' : o.braking ? '255,60,44' : '214,40,46';
    g.addColorStop(0, `rgba(${c},${facing || o.braking || night ? .42 : .2})`);
    g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    const lw = (x1 - x0) * .16;
    ctx.fillRect(x0 + lw * .3, y0, lw, px * .9);
    ctx.fillRect(x1 - lw * 1.3, y0, lw, px * .9);
  }
}

function drawRider(ctx: Ctx, P: Project, px: number, o: TrafficLook): void {
  const [gx, gy] = P(0, 0, 0);
  const T = (c: string, k = 1) => tone(c, o.shade * k);
  const scooter = o.kind === 'activa', sport = o.kind === 'pulsar';
  const { facing, night } = o;
  const half = o.spec.wheelbase * 0.5;
  const cosL = Math.cos(o.lean), sinL = Math.sin(o.lean);
  // 3D bike-local projection (f = forward along bike, x = right of bike, h = height) with lean around tyre contact line.
  const Q = (f: number, x: number, h: number): Pt => {
    const a = facing ? -f : f;
    const bx = facing ? -x : x;
    return P(a, bx * cosL + h * sinL, Math.max(0, h * cosL - bx * sinL));
  };

  // Elongated ground contact shadow along the wheelbase.
  const sRear = P(facing ? half : -half, 0, 0);
  const sFront = P(facing ? -half : half, 0, 0);
  ctx.save();
  ctx.strokeStyle = night ? 'rgba(1,3,9,.52)' : 'rgba(6,10,16,.42)';
  ctx.lineWidth = Math.max(2, px * (scooter ? .44 : .38));
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(sRear[0], sRear[1]);
  ctx.lineTo(sFront[0], sFront[1]);
  ctx.stroke();
  ctx.restore();

  if (px < 7) {
    ctx.fillStyle = T(o.jacket);
    ctx.fillRect(gx - px * .22, gy - px * 1.4, px * .44, px * 1.05);
    ctx.fillStyle = T(o.helmet);
    ctx.fillRect(gx - px * .13, gy - px * 1.66, px * .26, px * .27);
    ctx.fillStyle = facing ? '#fff6cf' : o.braking ? '#ff4636' : '#b01c24';
    ctx.fillRect(gx - px * .1, gy - px * .92, px * .2, Math.max(1, px * .1));
    if (facing && night) glow(ctx, gx, gy - px * .92, px * 1.4, '255,244,200', .6);
    return;
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stroke = (c: string, wM: number, ...pts: Pt[]) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = Math.max(1, wM * px);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  };
  const poly = (c: string, ...pts: Pt[]) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
  };
  const disc = (c: string, pt: Pt, rxM: number, ryM: number, rot = o.lean) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.ellipse(pt[0], pt[1], Math.max(.8, rxM * px), Math.max(.8, ryM * px), rot, 0, Math.PI * 2);
    ctx.fill();
  };

  const wheelR = scooter ? .245 : .315;
  const wheelW = scooter ? .12 : sport ? .175 : .13;
  const jacket = T(o.jacket), jacketDark = T(o.jacket, .68), jacketHi = T(o.jacket, 1.18);
  const paint = T(o.color), paintDark = T(o.color, .68), paintHi = T(o.color, 1.15);
  const dark = T('#11161e'), denim = T('#1b2535'), chrome = T('#b8c6d2'), trim = T('#252e3a');
  const reach = sport ? .26 : scooter ? .06 : .14;
  const shH = sport ? 1.26 : 1.37;
  const headH = shH + .21;

  // Draw one 3D wheel (shows real side alloy rim when offset laterally, chunky tread when end-on).
  const drawWheel = (atF: number, isRear: boolean) => {
    const bot = Q(atF, 0, 0), top = Q(atF, 0, wheelR * 2);
    const frontPt = Q(atF + wheelR, 0, wheelR), backPt = Q(atF - wheelR, 0, wheelR);
    const cx = (bot[0] + top[0]) * .5, cy = (bot[1] + top[1]) * .5;
    const ry = Math.max(2, Math.hypot(top[0] - bot[0], top[1] - bot[1]) * .5);
    const sideRx = Math.abs(frontPt[0] - backPt[0]) * .5;
    const treadRx = (isRear && sport ? wheelW * .66 : wheelW * .58) * px;
    const rx = Math.max(treadRx, sideRx);
    ctx.fillStyle = T('#0b0e14');
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, o.lean, 0, Math.PI * 2);
    ctx.fill();
    if (sideRx > treadRx * .9) {
      ctx.fillStyle = T('#36404d');
      ctx.beginPath();
      ctx.ellipse(cx, cy, sideRx * .62, ry * .62, o.lean, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = T('#8592a0');
      ctx.beginPath();
      ctx.ellipse(cx, cy, sideRx * .28, ry * .28, o.lean, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Subtle centre tread sheen
      ctx.fillStyle = T('#1e2530');
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx * .38, ry * .84, o.lean, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const barF = half - .22, barH = scooter ? 1.0 : sport ? .96 : 1.04;
  const gripL = Q(barF, -.33, barH), gripR = Q(barF, .33, barH);

  const drawHandlebars = () => {
    stroke(trim, .036, gripL, gripR);
    for (const sd of [-1, 1]) {
      const mPt = Q(barF + .06, sd * .41, barH + .16);
      stroke(dark, .018, Q(barF, sd * .24, barH), mPt);
      disc(dark, mPt, .062, .036);
      disc(T('#8fa9bc'), mPt, .044, .022);
      if (facing && o.blinker === sd) disc('#ffb81c', Q(half - .02, sd * .19, .88), .04, .036);
    }
  };

  const drawFrontEnd = () => {
    drawWheel(half, false);
    for (const sd of [-1, 1]) stroke(chrome, .038, Q(half, sd * .085, wheelR), Q(half - .14, sd * .095, .96));
    // Front mudguard hugging tyre
    stroke(paint, .165, Q(half + .14, 0, wheelR * 1.85), Q(half - .12, 0, wheelR * 2.02));
    if (scooter) {
      // Wide sculpted Activa legshield apron covering rider's legs cleanly
      poly(paintDark, Q(half - .04, -.24, .34), Q(half - .08, -.21, .94), Q(half - .08, .21, .94), Q(half - .04, .24, .34));
      poly(paint, Q(half - .03, -.2, .38), Q(half - .07, -.17, .91), Q(half - .07, .17, .91), Q(half - .03, .2, .38));
      // Handlebar headlight cowl
      poly(paint, Q(barF + .08, -.16, .95), Q(barF + .06, -.13, 1.12), Q(barF + .06, .13, 1.12), Q(barF + .08, .16, .95));
      if (facing) {
        const lamp = Q(barF + .1, 0, 1.03);
        disc(night ? '#fffbe2' : T('#eef4f8'), lamp, .085, .052);
        disc('#ffffff', lamp, .042, .026);
        for (const sd of [-1, 1]) disc(T('#f59e0b', .85), Q(half - .04, sd * .14, .74), .028, .042);
      }
    } else {
      // Sport fairing / headlamp cowl + smoked windscreen
      poly(paintDark, Q(half - .02, -.18, .72), Q(half - .1, -.15, 1.06), Q(half - .1, .15, 1.06), Q(half - .02, .18, .72));
      poly(paint, Q(half - .01, -.14, .76), Q(half - .08, -.12, 1.03), Q(half - .08, .12, 1.03), Q(half - .01, .14, .76));
      if (sport) {
        poly(night ? '#0f1b28dd' : '#253d52dd', Q(half - .07, -.11, 1.03), Q(half - .14, -.075, 1.22), Q(half - .14, .075, 1.22), Q(half - .07, .11, 1.03));
      }
      if (facing) {
        const lamp = Q(half + .02, 0, .92);
        disc(night ? '#fffbe2' : T('#edf3f7'), lamp, .088, .06);
        disc('#ffffff', lamp, .045, .03);
      }
    }
  };

  const drawRearEnd = () => {
    // Swingarm & wheel closest to camera when !facing
    stroke(dark, .075, Q(-half, 0, wheelR), Q(-.15, 0, .44));
    drawWheel(-half, true);
    if (!scooter) {
      // Upswept sport muffler (Pulsar) or classic chrome exhaust (Splendor)
      if (sport) {
        stroke(T('#1c222b'), .088, Q(-.06, .19, .32), Q(-half - .02, .21, .54));
        stroke(chrome, .026, Q(-.14, .21, .39), Q(-half + .06, .22, .49));
        disc(T('#090c10'), Q(-half - .04, .21, .54), .04, .04);
      } else {
        stroke(chrome, .068, Q(-.04, .19, .28), Q(-half - .04, .21, .38));
        disc(dark, Q(-half - .06, .21, .38), .034, .034);
        for (const sd of [-1, 1]) stroke(chrome, .024, Q(-half + .04, sd * .12, .35), Q(-.36, sd * .12, .68));
      }
    }
    if (!facing) {
      // Compact black rear mudguard + tiny crisp plate
      const fTop = Q(-half - .04, 0, scooter ? .6 : .72);
      const fBot = Q(-half - .09, 0, scooter ? .43 : .52);
      stroke(dark, .145, fTop, fBot);
      const pl = Q(-half - .08, 0, scooter ? .5 : .6);
      ctx.save();
      ctx.translate(pl[0], pl[1]);
      ctx.rotate(o.lean);
      const pw = Math.max(4, px * .15), ph = Math.max(2.5, px * .072);
      ctx.fillStyle = T('#f2efe2');
      ctx.fillRect(-pw * .5, -ph * .5, pw, ph);
      ctx.fillStyle = T('#1e2530');
      ctx.fillRect(-pw * .36, -ph * .12, pw * .72, Math.max(1, ph * .24));
      ctx.restore();
    }
    if (scooter) {
      // Sculpted wide Activa rear body shell + seat cushion + chrome grab rail
      poly(paintDark, Q(-half - .04, -.24, .44), Q(-half - .02, -.26, .79), Q(-half - .02, .26, .79), Q(-half - .04, .24, .44));
      poly(paint, Q(-half - .03, -.21, .5), Q(-.12, -.23, .83), Q(-.12, .23, .83), Q(-half - .03, .21, .5));
      poly(dark, Q(-half + .02, -.2, .81), Q(-.08, -.21, .87), Q(-.08, .21, .87), Q(-half + .02, .2, .81));
      stroke(chrome, .028, Q(-half - .02, -.18, .85), Q(-half - .04, 0, .86), Q(-half - .02, .18, .85));
    } else if (sport) {
      // Sharp tapered sport tail cowl + split grab rails
      poly(paintDark, Q(-half - .05, -.14, .74), Q(-.18, -.2, .88), Q(-.18, .2, .88), Q(-half - .05, .14, .74));
      poly(paint, Q(-half - .05, -.12, .8), Q(-.22, -.17, .91), Q(-.22, .17, .91), Q(-half - .05, .12, .8));
      poly(paintHi, Q(-half - .04, -.09, .86), Q(-.24, -.12, .92), Q(-.24, .12, .92), Q(-half - .04, .09, .86));
      poly(dark, Q(-half + .04, -.11, .89), Q(-.2, -.13, .86), Q(-.2, .13, .86), Q(-half + .04, .11, .89));
    } else {
      // Commuter tail panel + chrome grab rail
      poly(paintDark, Q(-half - .05, -.15, .72), Q(-.18, -.18, .84), Q(-.18, .18, .84), Q(-half - .05, .15, .72));
      poly(paint, Q(-half - .05, -.13, .78), Q(-.22, -.16, .86), Q(-.22, .16, .86), Q(-half - .05, .13, .78));
      stroke(chrome, .025, Q(-half - .03, -.14, .87), Q(-half - .05, 0, .88), Q(-half - .03, .14, .87));
    }
    if (!facing) {
      const lampH = scooter ? .74 : sport ? .83 : .8;
      const tailCol = o.braking ? '#ff3b2c' : night ? '#d91c28' : T('#a81822');
      if (sport) {
        // Signature twin vertical/angled LED tail bars
        for (const sd of [-1, 1]) {
          stroke(tailCol, .036, Q(-half - .06, sd * .05, lampH - .03), Q(-half - .06, sd * .085, lampH + .04));
          if (o.braking) stroke('#ffd8a3', .015, Q(-half - .06, sd * .055, lampH - .02), Q(-half - .06, sd * .08, lampH + .03));
        }
      } else {
        const halfLamp = scooter ? .12 : .075;
        stroke(tailCol, scooter ? .062 : .055, Q(-half - .06, -halfLamp, lampH), Q(-half - .06, halfLamp, lampH));
        if (o.braking) stroke('#ffd8a3', .022, Q(-half - .06, -halfLamp * .6, lampH), Q(-half - .06, halfLamp * .6, lampH));
        if (scooter) {
          for (const sd of [-1, 1]) {
            disc(o.blinker === sd ? '#ffb81c' : T('#b45309'), Q(-half - .05, sd * .175, lampH), .032, .032);
          }
        }
      }
      if (!scooter) {
        for (const sd of [-1, 1]) {
          if (o.blinker === sd) disc('#ffb81c', Q(-half - .06, sd * .16, lampH - .04), .036, .032);
        }
      }
    }
  };

  const drawLegs = () => {
    // On an Activa scooter, legs are tucked inside the legshield behind the wide rear body.
    if (scooter) return;
    const hipL = Q(-.2, -.11, .87), hipR = Q(-.2, .11, .87);
    for (const sd of [-1, 1]) {
      const hip = sd < 0 ? hipL : hipR;
      const knee = Q(.16, sd * .21, .64);
      const boot = Q(-.06, sd * .19, .3);
      stroke(denim, .125, hip, knee, boot);
      stroke(T('#2d3a4f'), .042, Q(-.1, sd * .15, .79), knee);
      disc(dark, boot, .055, .048);
    }
  };

  const drawRiderUpper = () => {
    const shL = Q(reach, -.21, shH), shR = Q(reach, .21, shH);
    const waistL = Q(-.18, -.135, .89), waistR = Q(-.18, .135, .89);
    // Arms reaching from shoulders to handlebar grips
    for (const sd of [-1, 1]) {
      const sh = sd < 0 ? shL : shR;
      const elbow = Q(reach * .45 + .08, sd * .28, shH - .19);
      const grip = sd < 0 ? gripL : gripR;
      stroke(jacketDark, .092, sh, elbow);
      stroke(jacket, .074, sh, elbow);
      stroke(dark, .07, elbow, grip);
      disc(dark, grip, .046, .046);
    }
    // Sculpted athletic jacket torso
    poly(jacketDark, waistL, shL, shR, waistR);
    poly(jacket, Q(-.16, -.12, .91), Q(reach, -.185, shH), Q(reach, .185, shH), Q(-.16, .12, .91));
    disc(jacket, Q(reach, 0, shH), .21, .068);
    // Subtle shoulder yoke highlight & centre jacket line
    stroke(jacketHi, .036, Q(reach - .02, -.15, shH - .03), Q(reach - .02, .15, shH - .03));
    stroke(jacketDark, .022, Q(-.16, 0, .92), Q(reach, 0, shH - .02));

    // Contoured full-face helmet (clean shell from behind — NO horizontal face slit!)
    const neck = Q(reach + .02, 0, shH + .055);
    const head = Q(reach + .04, 0, headH);
    disc(dark, neck, .08, .05);
    // Lower chin/nape dark rim
    disc(T('#0d131c'), [head[0], head[1] + .04 * px], .122, .112);
    // Main aerodynamic helmet shell + shaded lower bevel
    disc(T(o.helmet, .74), [head[0], head[1] + .018 * px], .14, .148);
    disc(T(o.helmet), head, .134, .142);
    if (facing) {
      // Curved wrap-around tinted visor + diagonal sheen
      ctx.save();
      ctx.translate(head[0], head[1]);
      ctx.rotate(o.lean);
      const vr = px * .13;
      ctx.fillStyle = T('#0c1724');
      ctx.beginPath();
      ctx.moveTo(-vr * .84, -vr * .14);
      ctx.quadraticCurveTo(0, -vr * .34, vr * .84, -vr * .14);
      ctx.quadraticCurveTo(vr * .76, vr * .34, 0, vr * .4);
      ctx.quadraticCurveTo(-vr * .76, vr * .34, -vr * .84, -vr * .14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ffffff80';
      ctx.lineWidth = Math.max(1, px * .016);
      ctx.beginPath();
      ctx.moveTo(-vr * .52, -vr * .08);
      ctx.lineTo(vr * .18, -vr * .18);
      ctx.stroke();
      ctx.restore();
    } else {
      // Subtle centre racing stripe + glossy crown specular highlight
      ctx.save();
      ctx.translate(head[0], head[1]);
      ctx.rotate(o.lean);
      const hr = px * .134;
      ctx.fillStyle = T(o.helmet, .84);
      ctx.fillRect(-hr * .14, -hr * .94, hr * .28, hr * 1.65);
      // Glossy highlight arc on top-left crown
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.ellipse(-hr * .32, -hr * .38, hr * .26, hr * .38, -.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  // True 3D back-to-front draw order so near bike body cleanly overlaps rider's lower legs/hips!
  if (facing) {
    drawRearEnd();
    stroke(dark, .22, Q(-.26, 0, .46), Q(.26, 0, .52));
    if (!scooter) {
      poly(paint, Q(-.08, -.16, .78), Q(.26, -.15, .94), Q(.26, .15, .94), Q(-.08, .16, .78));
    }
    drawLegs();
    drawRiderUpper();
    drawHandlebars();
    drawFrontEnd();
  } else {
    drawFrontEnd();
    drawHandlebars();
    stroke(dark, .22, Q(-.26, 0, .46), Q(.26, 0, .52));
    if (!scooter) {
      poly(paint, Q(-.08, -.17, .78), Q(.26, -.16, .95), Q(.26, .16, .95), Q(-.08, .17, .78));
      poly(dark, Q(-.38, -.14, .82), Q(-.04, -.13, .85), Q(-.04, .13, .85), Q(-.38, .14, .82));
    }
    drawLegs();
    drawRearEnd();
    drawRiderUpper();
  }

  ctx.restore();

  const lampPt = Q(facing ? (scooter ? barF + .1 : half + .02) : -half - .06, 0, facing ? (scooter ? 1.03 : .92) : (scooter ? .74 : sport ? .83 : .8));
  if (facing) glow(ctx, lampPt[0], lampPt[1], px * (night ? 1.3 : .35), '255,244,200', night ? .7 : .4);
  else if (o.braking) glow(ctx, lampPt[0], lampPt[1], px * .42, '255,50,36', .6);
  else if (night) glow(ctx, lampPt[0], lampPt[1], px * .24, '230,30,40', .45);
  if (o.wet) {
    const g = ctx.createLinearGradient(0, gy, 0, gy + px * .8);
    const c = facing ? '255,244,205' : '230,44,48';
    g.addColorStop(0, `rgba(${c},.3)`); g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(gx - px * .06, gy, px * .12, px * .8);
  }
}

/** A vehicle seen in the rear-view mirror. */
export interface MirrorItem { x: number; d: number; w: number; h: number; color: string; lamps: boolean; rival?: boolean }

export interface CockpitState {
  kind: TDVehicleKind;
  paint: string;
  /** Front wheel steering angle in radians, + is right. */
  steer: number;
  lean: number;
  speedKmh: number;
  topKmh: number;
  rpm: number;
  gear: string;
  /** Draft charge or remaining boost, 0..1. Negative hides the meter. */
  charge: number;
  boosting: boolean;
  night: boolean;
  wet: boolean;
  damage: number;
  now: number;
  touch: boolean;
  motion: boolean;
  shade: number;
  nav: string;

}

function forearm(ctx: Ctx, hx: number, hy: number, sx: number, sy: number, r: number, grip: number, shade: number) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = tone('#141a24', shade); ctx.lineWidth = r * 2.5;
  ctx.beginPath(); ctx.moveTo(hx + (sx - hx) * .16, hy + (sy - hy) * .16); ctx.lineTo(sx, sy); ctx.stroke();
  ctx.strokeStyle = tone('#27303d', shade); ctx.lineWidth = r * 2.1;
  ctx.beginPath(); ctx.moveTo(hx + (sx - hx) * .2, hy + (sy - hy) * .2); ctx.lineTo(sx, sy); ctx.stroke();
  // Seam highlight along the sleeve, then the glove.
  ctx.strokeStyle = tone('#3b4656', shade); ctx.lineWidth = r * .3;
  ctx.beginPath(); ctx.moveTo(hx + (sx - hx) * .24, hy + (sy - hy) * .24); ctx.lineTo(sx, sy); ctx.stroke();
  ctx.save();
  ctx.translate(hx, hy); ctx.rotate(grip);
  ctx.fillStyle = tone('#1b1f26', shade);
  rr(ctx, -r * 1.25, -r * 1.05, r * 2.5, r * 2.1, r * .8); ctx.fill();
  ctx.fillStyle = tone('#343b46', shade);
  for (let i = 0; i < 4; i++) { rr(ctx, -r * 1.1 + i * r * .58, -r * 1.02, r * .46, r * .8, r * .2); ctx.fill(); }
  ctx.fillStyle = tone('#c9302c', shade);
  ctx.fillRect(-r * 1.1, r * .55, r * 2.2, r * .2);
  ctx.restore();
}

function chargeMeter(ctx: Ctx, cx: number, y: number, width: number, s: CockpitState) {
  if (s.charge < 0) return;
  ctx.fillStyle = 'rgba(6,16,26,.82)';
  rr(ctx, cx - width / 2 - 3, y - 3, width + 6, 12, 6); ctx.fill();
  ctx.fillStyle = s.boosting ? '#64ffef' : s.charge >= 1 ? '#aaff69' : '#ffcb47';
  rr(ctx, cx - width / 2, y, Math.max(4, width * Math.min(1, s.charge)), 6, 3); ctx.fill();
}

/** Driver's seat of a right-hand-drive car: bonnet, wipers, mirror, dash, wheel and hands. */
export function drawCarCockpit(ctx: Ctx, w: number, h: number, s: CockpitState): void {
  const T = (c: string, k = 1) => tone(c, Math.min(1.1, s.shade * k + (s.night ? .04 : 0)));
  const cx = w / 2, portrait = h > w;
  const yB = h * (portrait ? .775 : s.touch ? .74 : .705);
  const yD = h * (portrait ? .85 : s.touch ? .835 : .8);
  const span = Math.min(w, h * 1.9);

  // Bonnet through the glass. The driver sits right of the centreline.
  const bc = cx - span * .13, top = span * .3, base = span * .47;
  ctx.beginPath();
  ctx.moveTo(bc - top, yB + h * .012);
  ctx.quadraticCurveTo(bc, yB - h * .016, bc + top, yB + h * .012);
  ctx.bezierCurveTo(bc + top * 1.2, yB + h * .03, bc + base, yD, bc + base, yD + h * .04);
  ctx.lineTo(bc - base, yD + h * .04);
  ctx.bezierCurveTo(bc - base, yD, bc - top * 1.2, yB + h * .03, bc - top, yB + h * .012);
  ctx.closePath();
  const paint = ctx.createLinearGradient(0, yB - h * .016, 0, yD + h * .04);
  paint.addColorStop(0, T(s.paint, 1.08)); paint.addColorStop(.5, T(s.paint, .86)); paint.addColorStop(1, T(s.paint, .5));
  ctx.fillStyle = paint; ctx.fill();
  const sheen = ctx.createLinearGradient(bc - base, 0, bc + base, 0);
  sheen.addColorStop(0, 'rgba(0,0,0,.34)'); sheen.addColorStop(.24, 'rgba(255,255,255,.16)');
  sheen.addColorStop(.5, 'rgba(255,255,255,.02)'); sheen.addColorStop(.74, 'rgba(255,255,255,.12)');
  sheen.addColorStop(1, 'rgba(0,0,0,.36)');
  ctx.fillStyle = sheen; ctx.fill();
  if (s.kind === 'i20') {
    ctx.fillStyle = T('#dc2626');
    ctx.beginPath();
    ctx.moveTo(bc - top * .16, yB - h * .008); ctx.lineTo(bc + top * .16, yB - h * .008);
    ctx.lineTo(bc + base * .17, yD + h * .04); ctx.lineTo(bc - base * .17, yD + h * .04);
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const sd of [-1, 1]) { ctx.moveTo(bc + sd * top * .46, yB); ctx.lineTo(bc + sd * base * .5, yD + h * .04); }
  ctx.stroke();
  ctx.strokeStyle = s.night ? 'rgba(255,236,190,.18)' : 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(bc - top * .96, yB + h * .01);
  ctx.quadraticCurveTo(bc, yB - h * .016, bc + top * .96, yB + h * .01);
  ctx.stroke();

  // Wipers park low and sweep only in rain.
  const swing = s.wet ? .5 - .5 * Math.cos(s.now * .0068) : 0;
  const blade = span * .22;
  ctx.lineCap = 'round';
  for (const px of [bc - span * .21, bc + span * .12]) {
    const ang = Math.PI - .07 - swing * 1.7, py = yD + h * .012;
    const ex = px + Math.cos(ang) * blade, ey = py - Math.sin(ang) * blade;
    ctx.strokeStyle = '#06090d'; ctx.lineWidth = Math.max(2, h * .004);
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + (ex - px) * .55, py + (ey - py) * .55); ctx.stroke();
    ctx.lineWidth = Math.max(3, h * .007);
    ctx.beginPath(); ctx.moveTo(px + (ex - px) * .22, py + (ey - py) * .22); ctx.lineTo(ex, ey); ctx.stroke();
  }

  if (s.damage >= .45) {
    ctx.strokeStyle = 'rgba(222,244,255,.5)'; ctx.lineWidth = 1.3;
    const kx = w * .24, ky = h * .36;
    ctx.beginPath();
    for (let i = 0; i < 11; i++) {
      const a = i * .62 + .2, len = h * (.04 + (i % 3) * .045 * s.damage);
      ctx.moveTo(kx, ky);
      ctx.lineTo(kx + Math.cos(a) * len * .5, ky + Math.sin(a) * len * .5 + (i % 2 ? 5 : -4));
      ctx.lineTo(kx + Math.cos(a + .12) * len, ky + Math.sin(a + .12) * len);
    }
    ctx.stroke();
  }

  // Pillars and roof header.
  ctx.fillStyle = '#080b10';
  ctx.beginPath(); ctx.moveTo(-2, yD + h * .05); ctx.lineTo(-2, -2); ctx.lineTo(w * .085, -2); ctx.lineTo(w * .022, yD + h * .05); ctx.fill();
  ctx.beginPath(); ctx.moveTo(w + 2, yD + h * .05); ctx.lineTo(w + 2, -2); ctx.lineTo(w * .945, -2); ctx.lineTo(w * .9, yD + h * .05); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-2, -2); ctx.lineTo(w + 2, -2); ctx.lineTo(w + 2, h * .02);
  ctx.quadraticCurveTo(cx, h * .042, -2, h * .02); ctx.fill();

  // Dashboard with a hooded cluster ahead of the driver.
  const R = Math.min(h * (s.touch ? .17 : .2), w * .29);
  const cy = h * (s.touch ? 1.015 : .99);
  const hood = R * 1.18, lift = Math.min(h * .045, R * .3);
  ctx.beginPath();
  ctx.moveTo(-4, yD + h * .04);
  ctx.quadraticCurveTo(cx - hood * 1.7, yD + h * .012, cx - hood * 1.25, yD + h * .012);
  ctx.bezierCurveTo(cx - hood, yD + h * .012, cx - hood * .95, yD - lift, cx - hood * .6, yD - lift);
  ctx.lineTo(cx + hood * .6, yD - lift);
  ctx.bezierCurveTo(cx + hood * .95, yD - lift, cx + hood, yD + h * .012, cx + hood * 1.25, yD + h * .012);
  ctx.quadraticCurveTo(cx + hood * 1.7, yD + h * .012, w + 4, yD + h * .03);
  ctx.lineTo(w + 4, h + 12); ctx.lineTo(-4, h + 12);
  ctx.closePath();
  const dash = ctx.createLinearGradient(0, yD - lift, 0, h);
  dash.addColorStop(0, '#1c2533'); dash.addColorStop(.25, '#0e141d'); dash.addColorStop(1, '#05070b');
  ctx.fillStyle = dash; ctx.fill();
  ctx.strokeStyle = s.boosting ? 'rgba(100,255,239,.9)' : 'rgba(255,255,255,.17)';
  ctx.lineWidth = s.boosting ? 2.5 : 1.5; ctx.stroke();

  // Centre screen with the distance to run.
  const sw = Math.min(170, w * .15), shh = sw * .4, sx = cx - hood * 1.32 - sw, sy = yD + h * .036;
  if (!s.touch && sx > w * .03 && sy + shh < h - 4) {
    ctx.fillStyle = '#04070b'; rr(ctx, sx - 4, sy - 4, sw + 8, shh + 8, 8); ctx.fill();
    const scr = ctx.createLinearGradient(0, sy, 0, sy + shh);
    scr.addColorStop(0, '#12314a'); scr.addColorStop(1, '#0a1c2c');
    ctx.fillStyle = scr; rr(ctx, sx, sy, sw, shh, 5); ctx.fill();
    ctx.strokeStyle = '#ffd144'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(sx + sw * .14, sy + shh * .8); ctx.lineTo(sx + sw * .14, sy + shh * .38);
    ctx.lineTo(sx + sw * .06, sy + shh * .5); ctx.moveTo(sx + sw * .14, sy + shh * .38); ctx.lineTo(sx + sw * .22, sy + shh * .5);
    ctx.stroke();
    ctx.fillStyle = '#e8f3fb'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `800 ${(shh * .34).toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText(s.nav, sx + sw * .32, sy + shh * .42, sw * .64);
    ctx.fillStyle = '#7fa6c0'; ctx.font = `700 ${(shh * .2).toFixed(1)}px system-ui, sans-serif`;
    ctx.fillText('TO FINISH', sx + sw * .32, sy + shh * .76, sw * .64);
  }

  // Dials read through the top of the wheel.
  const dr = R * .3;
  const dial = (dx: number, t: number, hot: boolean) => {
    const x = cx + dx, y = cy - R * .56;
    ctx.fillStyle = '#05080c'; ctx.beginPath(); ctx.arc(x, y, dr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3d4958'; ctx.lineWidth = Math.max(1.5, dr * .07); ctx.stroke();
    ctx.strokeStyle = s.night ? '#9fd8ff' : '#cfd8e0'; ctx.lineWidth = Math.max(1, dr * .05);
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * .75 + i * Math.PI * 1.5 / 8;
      ctx.moveTo(x + Math.cos(a) * dr * .78, y + Math.sin(a) * dr * .78);
      ctx.lineTo(x + Math.cos(a) * dr * .92, y + Math.sin(a) * dr * .92);
    }
    ctx.stroke();
    if (hot) {
      ctx.strokeStyle = '#fb5a4a'; ctx.lineWidth = Math.max(1.5, dr * .09);
      ctx.beginPath(); ctx.arc(x, y, dr * .85, Math.PI * 1.95, Math.PI * 2.25); ctx.stroke();
    }
    const a = Math.PI * .75 + Math.max(0, Math.min(1, t)) * Math.PI * 1.5;
    ctx.strokeStyle = s.boosting ? '#64ffef' : '#ff8a3c'; ctx.lineWidth = Math.max(2, dr * .08);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * dr * .8, y + Math.sin(a) * dr * .8); ctx.stroke();
    ctx.fillStyle = '#1f2833'; ctx.beginPath(); ctx.arc(x, y, dr * .16, 0, Math.PI * 2); ctx.fill();
  };
  dial(-R * .44, s.speedKmh / Math.max(60, s.topKmh * 1.1), false);
  dial(R * .44, s.rpm, true);
  ctx.fillStyle = '#ffd144'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${(dr * .62).toFixed(1)}px system-ui, sans-serif`;
  ctx.fillText(s.gear, cx, cy - R * .5);
  chargeMeter(ctx, cx, yD - lift - 16, Math.min(150, w * .3), s);

  // Wheel, then the hands that turn it.
  const turn = Math.max(-1.75, Math.min(1.75, s.steer * 3.4));
  const rim = R * .16;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(turn);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#161b23'; ctx.lineWidth = rim * .95;
  ctx.beginPath();
  ctx.moveTo(-R * .92, R * .04); ctx.lineTo(-R * .26, R * .06);
  ctx.moveTo(R * .92, R * .04); ctx.lineTo(R * .26, R * .06);
  ctx.moveTo(0, R * .9); ctx.lineTo(0, R * .3);
  ctx.stroke();
  ctx.strokeStyle = '#3a4350'; ctx.lineWidth = rim * .2;
  ctx.beginPath(); ctx.moveTo(-R * .84, R * .0); ctx.lineTo(-R * .3, R * .02); ctx.moveTo(R * .84, R * .0); ctx.lineTo(R * .3, R * .02); ctx.stroke();
  ctx.strokeStyle = '#0b0e13'; ctx.lineWidth = rim;
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = Math.max(1, rim * .12);
  ctx.beginPath(); ctx.arc(0, 0, R + rim * .28, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
  ctx.strokeStyle = '#ffd144'; ctx.lineWidth = rim;
  ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.arc(0, 0, R, -Math.PI / 2 - .07, -Math.PI / 2 + .07); ctx.stroke();
  ctx.fillStyle = '#12161d'; rr(ctx, -R * .3, -R * .2, R * .6, R * .52, R * .16); ctx.fill();
  ctx.strokeStyle = s.boosting ? '#64ffef' : '#4a5563'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#8a96a3'; ctx.beginPath(); ctx.ellipse(0, R * .05, R * .1, R * .06, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  for (const sd of [-1, 1]) {
    const a = turn + sd * 1.02 - Math.PI / 2;
    const hx = cx + Math.cos(a) * R, hy = cy + Math.sin(a) * R;
    forearm(ctx, hx, hy, cx + sd * R * 1.5 + Math.sin(turn) * R * .2, h + R * .9, rim * .78, a + Math.PI / 2, s.night ? .55 : 1);
  }
}

/** Rider's view over the clocks of a sport commuter. */
export function drawBikeCockpit(ctx: Ctx, w: number, h: number, s: CockpitState): void {
  const T = (c: string, k = 1) => tone(c, Math.min(1, s.shade * k + (s.night ? .14 : 0)));
  const cx = w / 2;
  const u = Math.min(w * .78, h * 1.15);
  const drop = !s.touch ? 0 : h > w ? -h * .075 : h * .03;
  ctx.save();
  ctx.translate(cx, h * 1.05);
  ctx.rotate(s.motion ? s.lean * .32 : 0);
  ctx.translate(-cx, -h * 1.05 + drop);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';

  // Tank.
  ctx.beginPath();
  ctx.moveTo(cx - u * .23, h * 1.2);
  ctx.bezierCurveTo(cx - u * .22, h * .95, cx - u * .12, h * .915, cx, h * .915);
  ctx.bezierCurveTo(cx + u * .12, h * .915, cx + u * .22, h * .95, cx + u * .23, h * 1.2);
  ctx.closePath();
  const tank = ctx.createLinearGradient(cx - u * .23, 0, cx + u * .23, 0);
  tank.addColorStop(0, T(s.paint, .45)); tank.addColorStop(.3, T(s.paint, 1.1)); tank.addColorStop(.52, T(s.paint, .8));
  tank.addColorStop(.75, T(s.paint, 1)); tank.addColorStop(1, T(s.paint, .4));
  ctx.fillStyle = tank; ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.16)';
  ctx.beginPath(); ctx.ellipse(cx - u * .07, h * .955, u * .035, h * .022, -.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = T('#aeb8c2'); ctx.beginPath(); ctx.ellipse(cx, h * .972, u * .03, h * .016, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = T('#3a424d'); ctx.beginPath(); ctx.ellipse(cx, h * .972, u * .018, h * .009, 0, 0, Math.PI * 2); ctx.fill();

  // Everything on the yoke turns with the bars.
  ctx.save();
  ctx.translate(cx, h * .93);
  ctx.rotate(s.steer * .55);
  ctx.translate(-cx, -h * .93);
  const barY = h * .875, grip = u * .345;
  // Screen and cowl.
  ctx.beginPath();
  ctx.moveTo(cx - u * .115, h * .805);
  ctx.quadraticCurveTo(cx, h * .7, cx + u * .115, h * .805);
  ctx.closePath();
  const screen = ctx.createLinearGradient(0, h * .72, 0, h * .805);
  screen.addColorStop(0, 'rgba(160,200,225,.1)'); screen.addColorStop(1, 'rgba(10,20,32,.62)');
  ctx.fillStyle = screen; ctx.fill();
  ctx.strokeStyle = 'rgba(225,240,255,.4)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - u * .15, h * .885);
  ctx.bezierCurveTo(cx - u * .16, h * .82, cx - u * .12, h * .795, cx, h * .795);
  ctx.bezierCurveTo(cx + u * .12, h * .795, cx + u * .16, h * .82, cx + u * .15, h * .885);
  ctx.closePath();
  ctx.fillStyle = T(s.paint, .78); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fill();
  // Clocks.
  const pw = u * .2, ph = h * .066, pxl = cx - pw / 2, pyt = h * .806;
  ctx.fillStyle = '#05080c'; rr(ctx, pxl, pyt, pw, ph, ph * .25); ctx.fill();
  ctx.strokeStyle = s.boosting ? '#64ffef' : '#465261'; ctx.lineWidth = 1.5; ctx.stroke();
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const on = i < Math.round(s.rpm * segs);
    ctx.fillStyle = !on ? '#18212b' : s.boosting ? '#64ffef' : i > segs * .8 ? '#fb5a4a' : '#ffd144';
    ctx.fillRect(pxl + pw * .06 + i * pw * .88 / segs, pyt + ph * .12, pw * .88 / segs - 1.5, ph * .14);
  }
  ctx.fillStyle = '#f2f7fb'; ctx.textBaseline = 'middle'; ctx.textAlign = 'right';
  ctx.font = `800 ${(ph * .52).toFixed(1)}px ui-monospace, monospace`;
  ctx.fillText(String(Math.round(s.speedKmh)), pxl + pw * .62, pyt + ph * .64);
  ctx.textAlign = 'left'; ctx.fillStyle = '#8fa3b5';
  ctx.font = `700 ${(ph * .2).toFixed(1)}px system-ui, sans-serif`;
  ctx.fillText('KM/H', pxl + pw * .65, pyt + ph * .76);
  ctx.fillStyle = '#ffd144'; ctx.font = `800 ${(ph * .34).toFixed(1)}px system-ui, sans-serif`;
  ctx.fillText(s.gear, pxl + pw * .68, pyt + ph * .46);
  // Yoke, bars, levers and mirrors.
  ctx.fillStyle = T('#1a2029'); rr(ctx, cx - u * .085, h * .876, u * .17, h * .036, h * .012); ctx.fill();
  ctx.fillStyle = T('#59636e');
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sd * u * .058, h * .894, h * .009, 0, Math.PI * 2); ctx.fill(); }
  for (const sd of [-1, 1]) {
    ctx.strokeStyle = T('#12161d'); ctx.lineWidth = Math.max(2, h * .006);
    ctx.beginPath(); ctx.moveTo(cx + sd * u * .2, barY - h * .004); ctx.lineTo(cx + sd * u * .29, h * .715); ctx.stroke();
    const mx = cx + sd * u * .3, my = h * .7;
    ctx.fillStyle = T('#0d1117'); ctx.beginPath(); ctx.ellipse(mx, my, u * .058, h * .036, sd * .12, 0, Math.PI * 2); ctx.fill();
    const mg = ctx.createLinearGradient(0, my - h * .03, 0, my + h * .03);
    mg.addColorStop(0, s.night ? '#101a33' : s.wet ? '#7c919d' : '#8fc0dc');
    mg.addColorStop(.5, s.night ? '#1d2747' : '#ecd9b5');
    mg.addColorStop(.52, s.night ? '#0b0f15' : '#4b525c');
    mg.addColorStop(1, s.night ? '#07090d' : '#30363e');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.ellipse(mx, my, u * .049, h * .028, sd * .12, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = T('#39414c'); ctx.lineWidth = Math.max(4, h * .015);
    ctx.beginPath(); ctx.moveTo(cx + sd * u * .06, h * .885);
    ctx.quadraticCurveTo(cx + sd * u * .18, h * .858, cx + sd * grip, barY); ctx.stroke();
    ctx.strokeStyle = T('#b8c2cc'); ctx.lineWidth = Math.max(2, h * .005);
    ctx.beginPath(); ctx.moveTo(cx + sd * u * .21, barY - h * .022); ctx.lineTo(cx + sd * (grip + u * .01), barY - h * .03); ctx.stroke();
    ctx.strokeStyle = '#090b0f'; ctx.lineWidth = Math.max(8, h * .034);
    ctx.beginPath(); ctx.moveTo(cx + sd * (grip - u * .075), barY - h * .006); ctx.lineTo(cx + sd * grip, barY); ctx.stroke();
  }
  for (const sd of [-1, 1]) {
    forearm(ctx, cx + sd * (grip - u * .035), barY - h * .004, cx + sd * u * .5, h * 1.12, h * .021, sd * .1, s.night ? .55 : 1);
  }
  ctx.restore();
  ctx.restore();
  chargeMeter(ctx, cx, h * .665 + drop, Math.min(150, w * .3), s);
}

export function drawMirror(ctx: CanvasRenderingContext2D, w:number, h:number, items:MirrorItem[], night:boolean, wet:boolean, compact=false) {
  const portrait = w<h;
  const mw = compact ? Math.min(124, Math.max(76, w * (portrait ? .24 : .14))) : Math.min(204, Math.max(106, w * (portrait ? .34 : .16)));
  const mh = mw * .28;
  const mx = (w - mw) / 2;
  const my = compact ? (portrait || w < 520 ? 76 : 14) : portrait ? 98 : h < 480 ? 68 : 112;
  const closeThreat = items.some(it => it.d < 15);
  ctx.save();
  ctx.fillStyle='#0a121a';
  rr(ctx, mx - 4, my - 4, mw + 8, mh + 8, 9); ctx.fill();
  ctx.strokeStyle = closeThreat ? '#ff6956cc' : 'rgba(255,255,255,.22)';
  ctx.lineWidth = closeThreat ? 1.8 : 1;
  ctx.stroke();
    ctx.save();
    rr(ctx, mx, my, mw, mh, 6); ctx.clip();
    const sky = ctx.createLinearGradient(0, my, 0, my + mh * .5);
    sky.addColorStop(0, night ? '#070d1f' : wet ? '#5f7686' : '#6aa9cf');
    sky.addColorStop(1, night ? '#1d2747' : wet ? '#93a6ae' : '#f3d9ac');
    ctx.fillStyle = sky; ctx.fillRect(mx, my, mw, mh * .5);
    ctx.fillStyle = night ? '#10151d' : wet ? '#343d48' : '#4a515b';
    ctx.fillRect(mx, my + mh * .48, mw, mh * .52);
    const f = mw * .92, hy = my + mh * .48;
    ctx.strokeStyle = 'rgba(236,238,230,.5)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const lane of [-1, 1]) { ctx.moveTo(mx + mw / 2, hy); ctx.lineTo(mx + mw / 2 + lane * mw * .55, my + mh); }
    ctx.stroke();
    for (const it of items.sort((a, b) => b.d - a.d)) {
      const k = f / (it.d + 3.5), x = mx + mw / 2 + it.x * k, yb = hy + 1.15 * k;
      const vw = Math.max(2, it.w * k), vh = Math.max(2, it.h * k);
      ctx.fillStyle = it.color; rr(ctx, x - vw / 2, yb - vh, vw, vh, vw * .15); ctx.fill();
      ctx.fillStyle = '#0c151f'; ctx.fillRect(x - vw * .36, yb - vh * .88, vw * .72, vh * .32);
      if (it.rival) {
        ctx.fillStyle = '#ffda53';
        ctx.fillRect(x-4,Math.max(my+2,yb-vh-4),8,2);
      }
      if (it.lamps) {
        ctx.fillStyle = '#fff7cf';
        ctx.fillRect(x - vw * .46, yb - vh * .42, vw * .2, Math.max(1, vh * .14));
        ctx.fillRect(x + vw * .26, yb - vh * .42, vw * .2, Math.max(1, vh * .14));
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,.07)';
    ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + mw * .4, my); ctx.lineTo(mx + mw * .22, my + mh); ctx.lineTo(mx, my + mh); ctx.fill();
    ctx.restore();
  ctx.restore();
}

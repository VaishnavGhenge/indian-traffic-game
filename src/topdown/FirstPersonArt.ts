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

interface Face { x: number; y: number; w: number; h: number; vis: number }
interface Part {
  layer: number; a0: number; a1: number; bw: number; h0: number; h1: number;
  side: string; top: string | null; near: string | null;
  detail?: (f: Face) => void;
}

const CAR_SHAPES: Partial<Record<TDVehicleKind, [belt: number, clear: number, cabRear: number, cabFront: number]>> = {
  swift: [.88, .2, -.47, .12],
  i20: [.84, .17, -.46, .1],
  creta: [.98, .24, -.47, .14],
  fortuner: [1.12, .3, -.48, .14],
  nano: [.9, .2, -.48, .3],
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
    side: string, top: string | null, near: string | null, detail?: (f: Face) => void) => {
    const a = A(v0), b = A(v1);
    parts.push({ layer, a0: Math.min(a, b), a1: Math.max(a, b), bw, h0, h1, side, top, near, detail });
  };
  // Quad on the visible flank, in vehicle coordinates.
  const flank = (c: string, vis: number, v0: number, v1: number, bw: number, h0: number, h1: number) =>
    fill(c, P(A(v0), vis * bw, h0), P(A(v1), vis * bw, h0), P(A(v1), vis * bw, h1), P(A(v0), vis * bw, h1));
  const wheel = (vis: number, v: number, bw: number, r: number) => {
    const c = P(A(v), vis * bw, r), e = P(A(v) + r, vis * bw, r), b = P(A(v) - r, vis * bw, r);
    const ry = (P(A(v), vis * bw, 0)[1] - P(A(v), vis * bw, 2 * r)[1]) / 2;
    const rx = Math.max(.6, Math.abs(e[0] - b[0]) / 2);
    ctx.fillStyle = T('#0c0e12');
    ctx.beginPath(); ctx.ellipse(c[0], c[1], rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = T('#8d969f');
    ctx.beginPath(); ctx.ellipse(c[0], c[1], rx * .5, ry * .5, 0, 0, Math.PI * 2); ctx.fill();
  };
  // Tyres on the near axle, seen end-on.
  const tyres = (track: number, tw: number, r: number) => {
    for (const sd of [-1, 1]) {
      const [x0, y0] = P(-hl + .2, sd * track - tw / 2, 0), [x1, y1] = P(-hl + .2, sd * track + tw / 2, 2 * r);
      ctx.fillStyle = T('#0a0c10');
      rr(ctx, x0, y1, x1 - x0, y0 - y1, (x1 - x0) * .3); ctx.fill();
    }
  };
  let face: Face = { x: 0, y: 0, w: 1, h: 1, vis: 0 };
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
    part(0, -hl, hl, hw, clear, H, T(o.color, .74), null, T(o.color), f => {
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
    // Chassis rails, mudflaps and tail board.
    part(0, -hl, hl - .3, hw - .12, .5, deck, T('#2a313b'), null, T('#232a33'), f => {
      face = f;
      if (f.vis) {
        wheel(f.vis, -hl + 1.35, hw, .52);
        if (L > 7.8) wheel(f.vis, -hl + 2.5, hw, .52);
        wheel(f.vis, hl - 1.25, hw, .52);
      }
      if (!facing) {
        u(T('#e9b21e'), 0, .02, 1, .2);
        for (let i = 0; i < 8; i++) u(T('#1b1f26'), .02 + i * .125, .02, .06, .2);
        lamps(.34, .11, .34, .04);
        plate(.44, .34, true);
      }
    });
    part(1, cabV, hl, hw - .05, .55, mixer ? 2.75 : 2.6, T(cabPaint, .72), null, T(cabPaint), f => {
      face = f;
      if (f.vis) flank(glass, f.vis, cabV + .5, hl - .35, hw - .05, 1.55, 2.25);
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
      part(1, -hl + .35, cabV - .3, hw - .1, deck, H, T('#c2530f'), null, null, f => {
        face = f;
        if (f.vis) {
          for (let v = -hl + .9; v < cabV - 1; v += 1.5) flank(T('#f8fafc', .8), f.vis, v, v + .42, hw - .1, deck + .15, H - .15);
        }
        const cx = f.x + f.w / 2, cy = f.y + f.h * .52;
        ctx.fillStyle = T('#b54a0c');
        ctx.beginPath(); ctx.ellipse(cx, cy, f.w * .5, f.h * .5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = T('#f97316');
        ctx.beginPath(); ctx.ellipse(cx, cy, f.w * .44, f.h * .44, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = T('#f8fafc'); ctx.lineWidth = Math.max(1, f.w * .07);
        ctx.beginPath(); ctx.ellipse(cx, cy, f.w * .27, f.h * .27, 0, .4, Math.PI * 1.5); ctx.stroke();
        ctx.fillStyle = T('#39424d');
        ctx.beginPath(); ctx.ellipse(cx, cy, f.w * .12, f.h * .12, 0, 0, Math.PI * 2); ctx.fill();
        if (!facing) { face = f; u(T('#4a5560'), .38, .7, .24, .34); }
      });
    } else {
      part(1, -hl, cabV - .25, hw, deck, H, T(o.color, .7), null, T(o.color), f => {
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
    part(1, -hl + .04, hl * .46, hw - .03, .84, H, T('#101114'), null, T('#17181c'), f => {
      face = f;
      if (f.vis) flank(T('#3b3220'), f.vis, -hl * .25, hl * .4, hw - .03, .84, H - .3);
      if (facing) {
        u(glass, .08, .1, .84, .62);
        u(night ? '#1e2b3a' : '#4a6579', .1, .12, .8, .16);
        u(T('#17181c'), .49, .1, .02, .62);
      } else {
        u(glass, .26, .2, .48, .3);
        u(T('#f4c20d'), 0, .9, 1, .1);
      }
    });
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
    part(1, cabRear * L, cabFront * L, hw - .09, belt, H, T(kind === 'creta' ? '#181c22' : o.color, .62), null, null, f => {
      face = f;
      if (f.vis) {
        flank(glass, f.vis, cabRear * L + .28, cabFront * L - .32, hw - .09, belt + .05, H - .13);
        const mid = (cabRear + cabFront) * L / 2;
        flank(T(o.color, .6), f.vis, mid - .06, mid + .06, hw - .09, belt + .05, H - .13);
      }
      const roof = kind === 'creta' ? T('#181c22') : paint;
      up(roof, [0, 1], [.07, 0], [.93, 0], [1, 1]);
      up(glass, [.06, .93], [.13, .13], [.87, .13], [.94, .93]);
      if (!night) up('#ffffff1c', [.15, .2], [.4, .2], [.3, .86], [.09, .86]);
      // Headrests read through the glass.
      for (const x of [.2, .6]) u('#05090e99', x, .5, .2, .43);
      if (facing) {
        up(trim, [.3, .9], [.5, .62], [.52, .64], [.33, .93]);
        up(trim, [.62, .9], [.82, .62], [.84, .64], [.65, .93]);
      } else {
        u(o.braking ? '#ff4a3a' : T('#5c1218'), .4, .04, .2, .055);
        if (o.braking) glow(ctx, f.x + f.w * .5, f.y + f.h * .07, px * .22, '255,60,40', .5);
        if (kind === 'i20') { face = f; u(trim, -.02, -.1, 1.04, .09); }
        if (kind === 'fortuner') { u(T('#cbd5e1'), .1, -.05, .04, .06); u(T('#cbd5e1'), .86, -.05, .04, .06); }
      }
    });
  }

  parts.sort((x, y) => x.layer - y.layer || y.a0 - x.a0);
  for (const p of parts) {
    const nl = P(p.a0, -p.bw, p.h0), nr = P(p.a0, p.bw, p.h0);
    const nlt = P(p.a0, -p.bw, p.h1), nrt = P(p.a0, p.bw, p.h1);
    const fl = P(p.a1, -p.bw, p.h0), fr = P(p.a1, p.bw, p.h0);
    const flt = P(p.a1, -p.bw, p.h1), frt = P(p.a1, p.bw, p.h1);
    if (p.top && flt[1] < nlt[1] - .4) fill(p.top, nlt, nrt, frt, flt);
    let vis = 0;
    if (fl[0] < nl[0] - .4) { fill(p.side, fl, nl, nlt, flt); vis = -1; }
    else if (fr[0] > nr[0] + .4) { fill(p.side, nr, fr, frt, nrt); vis = 1; }
    const f: Face = { x: nl[0], y: nlt[1], w: nr[0] - nl[0], h: nl[1] - nlt[1], vis };
    if (p.near) { ctx.fillStyle = p.near; ctx.fillRect(f.x, f.y, f.w, f.h); }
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
  ctx.fillStyle = night ? 'rgba(1,3,9,.5)' : 'rgba(6,10,16,.4)';
  ctx.beginPath(); ctx.ellipse(gx, gy, px * .4, Math.max(1, px * .07), 0, 0, Math.PI * 2); ctx.fill();
  if (px < 7) {
    ctx.fillStyle = T(o.jacket);
    ctx.fillRect(gx - px * .22, gy - px * 1.4, px * .44, px * 1.1);
    ctx.fillStyle = T(o.helmet);
    ctx.fillRect(gx - px * .14, gy - px * 1.7, px * .28, px * .3);
    ctx.fillStyle = facing ? '#fff6cf' : o.braking ? '#ff4636' : '#b01c24';
    ctx.fillRect(gx - px * .1, gy - px * .95, px * .2, Math.max(1, px * .1));
    if (facing && night) glow(ctx, gx, gy - px * .95, px * 1.4, '255,244,200', .6);
    return;
  }
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(o.lean);
  ctx.scale(px, px);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const box = (c: string, x: number, y: number, w: number, h: number, r = 0) => { ctx.fillStyle = c; rr(ctx, x, y, w, h, r); ctx.fill(); };
  const poly = (c: string, ...pts: Pt[]) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
  };
  const line = (c: string, lw: number, ...pts: Pt[]) => {
    ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  };
  const oval = (c: string, x: number, y: number, rx: number, ry: number) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  };
  const wheelH = scooter ? .5 : .62;
  const sh = sport ? 1.3 : 1.4, head = sh + .18;
  const jacket = T(o.jacket), paint = T(o.color), dark = T('#11161e'), chrome = T('#aab8c5');
  const barY = scooter ? -1.0 : -1.05;
  let lampY: number;
  if (facing) {
    box(T('#0a0c10'), -.055, -wheelH, .11, wheelH, .05);
    for (const sd of [-1, 1]) line(chrome, .035, [sd * .085, -wheelH + .28], [sd * .1, -.98]);
    box(paint, -.09, -wheelH - .05, .18, .11, .04);
    for (const sd of [-1, 1]) line(dark, .14, [sd * .11, -.8], [sd * .28, -.62], [sd * .24, -.28]);
    poly(jacket, [-.2, -.86], [-.25, -sh], [.25, -sh], [.2, -.86]);
    oval(jacket, 0, -sh, .25, .08);
    if (scooter) poly(paint, [-.21, -.34], [-.17, -.9], [.17, -.9], [.21, -.34]);
    else poly(paint, [-.16, -.86], [-.12, -1.1], [.12, -1.1], [.16, -.86]);
    if (sport) poly(night ? '#1a2634aa' : '#9fc1d6aa', [-.11, -1.1], [-.08, -1.24], [.08, -1.24], [.11, -1.1]);
    lampY = scooter ? -.82 : -.97;
    oval(night ? '#fffbe2' : T('#eef3f6'), 0, lampY, .085, .065);
    line(T('#2a2f38'), .04, [-.36, barY], [.36, barY]);
  } else {
    box(T('#0a0c10'), sport ? -.08 : -.06, -wheelH, sport ? .16 : .12, wheelH, .06);
    if (!scooter) { oval(chrome, .2, -.42, .06, .075); oval(dark, .2, -.42, .035, .045); }
    for (const sd of [-1, 1]) line(dark, .14, [sd * .1, -.84], [sd * .27, -.66], [sd * .25, -.3]);
    box(T('#ece9dc'), -.1, -.75, .2, .1, .01);
    if (scooter) poly(paint, [-.21, -.36], [-.19, -.9], [.19, -.9], [.21, -.36]);
    poly(paint, [-.17, -.8], [-.13, -.98], [.13, -.98], [.17, -.8]);
    poly(jacket, [-.19, -.88], [-.25, -sh], [.25, -sh], [.19, -.88]);
    oval(jacket, 0, -sh, .25, .08);
    box(T('#dbe6ed'), -.15, -sh + .2, .3, .03);
    lampY = -.9;
    box(o.braking ? '#ff3b2c' : night ? '#c81b25' : T('#96151f'), -.09, -.93, .18, .055, .02);
    line(T('#2a2f38'), .035, [-.36, barY], [.36, barY]);
  }
  for (const sd of [-1, 1]) {
    line(jacket, .1, [sd * .23, -sh + .04], [sd * .33, -sh + .22], [sd * .36, barY]);
    oval(dark, sd * .36, barY, .06, .06);
    line(dark, .022, [sd * .3, barY], [sd * .42, barY - .15]);
    oval(dark, sd * .42, barY - .17, .075, .05);
    oval(T('#a9c2d2'), sd * .42, barY - .17, .055, .032);
    if (o.blinker === sd) oval('#ffb81c', sd * .2, facing ? -.9 : -.86, .05, .045);
  }
  oval(T('#0a1421'), 0, -head + .03, .16, .17);
  oval(T(o.helmet), 0, -head, .15, .16);
  if (facing) {
    oval(T('#0d1826'), 0, -head + .01, .12, .06);
    line('#ffffff66', .018, [-.08, -head - .01], [.02, -head - .03]);
  } else {
    line(T('#1e2c3b'), .04, [0, -head - .13], [0, -head + .1]);
    oval('#ffffff40', -.06, -head - .05, .035, .05);
  }
  ctx.restore();
  // Lamp glow, drawn unrotated at the leaned position.
  const lx = gx - Math.sin(o.lean) * lampY * px, ly = gy + Math.cos(o.lean) * lampY * px;
  if (facing) glow(ctx, lx, ly, px * (night ? 1.3 : .35), '255,244,200', night ? .7 : .4);
  else if (o.braking) glow(ctx, lx, ly, px * .4, '255,50,36', .6);
  else if (night) glow(ctx, lx, ly, px * .22, '230,30,40', .45);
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

export function drawMirror(ctx: CanvasRenderingContext2D, w:number, h:number, items:MirrorItem[], night:boolean, wet:boolean) {
  const portrait = w<h;
  const mw = Math.min(204, Math.max(106, w * (portrait ? .34 : .16)));
  const mh = mw * .28;
  const mx = (w - mw) / 2;
  const my = portrait ? 98 : h < 480 ? 68 : 112;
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

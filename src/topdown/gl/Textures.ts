import * as THREE from 'three/webgpu';
import { TD_LANE_WIDTH, TD_MAIN_LEFT_EDGE, TD_MEDIAN_HALF, TD_SERVICE_OUTER, TD_DIVIDER_X } from '../TopDownTypes';

/** Deterministic hash noise so every load produces identical textures. */
function rand(seed: number) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function finish(c: HTMLCanvasElement, maxAniso: number, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, seed: number, strength: number) {
  const r = rand(seed);
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - .5) * strength;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Texture repeat length along the road, in metres. */
export const ROAD_V = 10;

/**
 * Forward carriageway: u = 0 at the left kerb (TD_MAIN_LEFT_EDGE), u = 1 at
 * the median kerb. When lanes narrow before a portal the UVs squeeze the
 * whole layout, exactly like the simulation's lane offsets.
 */
export function carriagewayTexture(aniso: number) {
  const W = 512, H = 512;
  const [c, g] = canvas(W, H);
  const left = TD_MAIN_LEFT_EDGE, right = -TD_MEDIAN_HALF;
  const px = (lat: number) => (lat - left) / (right - left) * W;
  const py = (m: number) => m / ROAD_V * H;
  g.fillStyle = '#45474b';
  g.fillRect(0, 0, W, H);
  // Shoulder is a touch lighter and dustier.
  g.fillStyle = '#56575a';
  g.fillRect(0, 0, px(-12.7), H);
  // Wheel-worn tracks in each lane.
  for (let lane = 0; lane < 3; lane++) {
    const centre = -(TD_MEDIAN_HALF + (2.5 - lane) * TD_LANE_WIDTH);
    for (const side of [-1, 1]) {
      const x = px(centre + side * .77);
      const grad = g.createLinearGradient(x - 18, 0, x + 18, 0);
      grad.addColorStop(0, 'rgba(20,22,26,0)');
      grad.addColorStop(.5, 'rgba(20,22,26,.22)');
      grad.addColorStop(1, 'rgba(20,22,26,0)');
      g.fillStyle = grad;
      g.fillRect(x - 18, 0, 36, H);
    }
  }
  grain(g, W, H, 7, 26);
  // Solid white edge line, yellow median line, dashed lane lines.
  g.fillStyle = '#e8e2cc';
  g.fillRect(px(-13.04 - .075), 0, Math.max(3, px(.15) - px(0)), H);
  g.fillStyle = '#d8ab3a';
  g.fillRect(px(-TD_MEDIAN_HALF - .36), 0, px(.16) - px(0), H);
  g.fillStyle = '#ecebe2';
  for (const lat of [-TD_MEDIAN_HALF - TD_LANE_WIDTH, -TD_MEDIAN_HALF - 2 * TD_LANE_WIDTH]) {
    g.fillRect(px(lat - .07), py(0), Math.max(3, px(.14) - px(0)), py(3.8));
  }
  return finish(c, aniso);
}

/** Service road: u = 0 at the outer kerb, u = 1 at the divider. */
export function serviceTexture(aniso: number) {
  const W = 256, H = 512;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#3f4246';
  g.fillRect(0, 0, W, H);
  grain(g, W, H, 11, 30);
  const span = TD_DIVIDER_X - TD_SERVICE_OUTER;
  g.fillStyle = 'rgba(236,235,226,.85)';
  g.fillRect(W / 2 - 3, 0, 6, 3.8 / ROAD_V * H);
  g.fillStyle = 'rgba(0,0,0,.12)';
  g.fillRect(0, 0, W * .5 / span, H);
  return finish(c, aniso);
}

/** Race track: plain tarmac between two white lines. u across the 13 m between the lines' outer edges. */
export function trackTexture(aniso: number) {
  const W = 512, H = 512;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#45474b';
  g.fillRect(0, 0, W, H);
  grain(g, W, H, 23, 22);
  g.fillStyle = '#ecebe4';
  const line = .16 / 13 * W;
  g.fillRect(0, 0, line, H);
  g.fillRect(W - line, 0, line, H);
  const t = finish(c, aniso);
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}

/** Black-and-white kerb paint, 3 m per colour. u across, v along (6 m repeat). */
export function kerbTexture(aniso: number) {
  const [c, g] = canvas(16, 64);
  g.fillStyle = '#e9e6dc'; g.fillRect(0, 0, 16, 32);
  g.fillStyle = '#1d1f22'; g.fillRect(0, 32, 16, 32);
  const t = finish(c, aniso);
  t.magFilter = THREE.NearestFilter;
  return t;
}

/** Ground detail tiled in world space (8 m), multiplied with terrain vertex colours. */
export function groundTexture(aniso: number) {
  const W = 256;
  const [c, g] = canvas(W, W);
  g.fillStyle = '#cfcfcf';
  g.fillRect(0, 0, W, W);
  const r = rand(3);
  for (let i = 0; i < 900; i++) {
    const v = 150 + r() * 105 | 0;
    g.fillStyle = `rgba(${v},${v},${v},.35)`;
    const x = r() * W, y = r() * W, s = 2 + r() * 7;
    g.beginPath(); g.ellipse(x, y, s, s * (.4 + r() * .6), r() * 3, 0, Math.PI * 2); g.fill();
  }
  grain(g, W, W, 5, 34);
  return finish(c, aniso);
}

/** Facade with a 3.5 m floor rhythm and 3 m bays. RGB facade, lit windows in the emissive copy. */
export function facadeTextures(aniso: number) {
  const W = 256, H = 256;
  const [c, g] = canvas(W, H);
  const [e, ge] = canvas(W, H);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  ge.fillStyle = '#000000'; ge.fillRect(0, 0, W, H);
  const r = rand(17);
  // 4 bays × 4 floors per tile → u repeat 12 m, v repeat 14 m.
  for (let fy = 0; fy < 4; fy++) {
    for (let bx = 0; bx < 4; bx++) {
      const x = bx * 64 + 10, y = fy * 64 + 16;
      g.fillStyle = '#4a5966';
      g.fillRect(x, y, 44, 30);
      g.fillStyle = 'rgba(255,255,255,.18)';
      g.fillRect(x, y, 44, 6);
      g.fillStyle = '#c9c2b6';
      g.fillRect(x - 4, y + 32, 52, 5);
      if (r() < .55) {
        ge.fillStyle = r() < .7 ? '#ffd28a' : '#cfe6ff';
        ge.fillRect(x, y, 44, 30);
      }
    }
  }
  return [finish(c, aniso), finish(e, aniso)] as const;
}

/** Radial glow used for lamp heads and the pools they throw on the road. */
export function glowTexture() {
  const [c, g] = canvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(.35, 'rgba(255,255,255,.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Headlight beam footprint: bright near the lamp, fading with distance (v) and to the sides (u). */
export function beamTexture() {
  const [c, g] = canvas(64, 128);
  for (let y = 0; y < 128; y++) {
    // The canvas top is the far end of the footprint.
    const along = 1 - y / 127, rise = Math.min(1, along / .12);
    for (let x = 0; x < 64; x++) {
      const across = Math.abs(x - 31.5) / 32;
      const a = Math.max(0, 1 - across ** 2 * (1.4 - along * .35)) * (1 - along) ** 1.6 * rise;
      g.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      g.fillRect(x, y, 1, 1);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Text panel, e.g. gantry boards and road stencils. */
export function labelTexture(text: string, opts: {
  w: number; h: number; bg?: string; fg?: string; border?: string; font?: string; aniso: number;
}) {
  const [c, g] = canvas(opts.w, opts.h);
  if (opts.bg) { g.fillStyle = opts.bg; g.fillRect(0, 0, opts.w, opts.h); }
  if (opts.border) {
    g.strokeStyle = opts.border; g.lineWidth = Math.max(3, opts.h * .05);
    g.strokeRect(g.lineWidth, g.lineWidth, opts.w - 2 * g.lineWidth, opts.h - 2 * g.lineWidth);
  }
  g.fillStyle = opts.fg ?? '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = opts.font ?? `800 ${Math.round(opts.h * .5)}px system-ui, sans-serif`;
  g.fillText(text, opts.w / 2, opts.h / 2 + opts.h * .03, opts.w * .92);
  return finish(c, opts.aniso, false);
}

export function checkerTexture() {
  const [c, g] = canvas(64, 16);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) {
    g.fillStyle = (i + j) % 2 ? '#111827' : '#f8fafc';
    g.fillRect(i * 4, j * 4, 4, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Soft dark disc for the contact shadow under each vehicle. */
export function contactShadowTexture() {
  const [c, g] = canvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,.62)');
  grad.addColorStop(.6, 'rgba(0,0,0,.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Face of a highway kilometre stone: route code over the kilometre number. */
export function kmStoneTexture(code: string, km: number, aniso: number) {
  const [c, g] = canvas(128, 160);
  g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, 128, 160);
  g.fillStyle = '#1f2937';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 26px system-ui, sans-serif';
  g.fillText(code, 64, 30, 118);
  g.font = '900 72px system-ui, sans-serif';
  g.fillText(String(km), 64, 92, 118);
  g.font = '700 20px system-ui, sans-serif';
  g.fillText('KM', 64, 140, 118);
  return finish(c, aniso, false);
}

/** A generic roadside advert (a made-up tea brand), sized for the billboard's 2:1 board. */
export function billboardTexture(aniso: number) {
  const [c, g] = canvas(1024, 512);
  const sky = g.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#f59e0b'); sky.addColorStop(1, '#b45309');
  g.fillStyle = sky; g.fillRect(0, 0, 1024, 512);
  // Steaming cup.
  g.fillStyle = '#fef3c7';
  g.beginPath(); g.ellipse(800, 300, 120, 34, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(690, 300); g.lineTo(712, 430); g.quadraticCurveTo(800, 470, 888, 430); g.lineTo(910, 300); g.fill();
  g.fillStyle = '#7c2d12';
  g.beginPath(); g.ellipse(800, 300, 106, 26, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 10; g.lineCap = 'round';
  for (const x of [760, 800, 840]) { g.beginPath(); g.moveTo(x, 250); g.bezierCurveTo(x - 30, 200, x + 30, 160, x, 110); g.stroke(); }
  g.fillStyle = '#ffffff';
  g.textBaseline = 'alphabetic';
  g.font = '900 104px system-ui, sans-serif';
  g.fillText('GHAT CHAI', 48, 190, 600);
  g.font = '700 46px system-ui, sans-serif';
  g.fillText('Fresh at every halt', 52, 270, 600);
  g.fillStyle = '#7c2d12'; g.fillRect(48, 330, 420, 92);
  g.fillStyle = '#fef3c7';
  g.font = '800 44px system-ui, sans-serif';
  g.fillText('NEXT DHABA 2 KM', 70, 392, 380);
  return finish(c, aniso, false);
}

/** Invented sponsors, one per row, then brake boards in the last row. */
const SPONSORS: [string, string, string][] = [
  ['CHAI TURBO', '#b3261e', '#fff4d6'], ['MASALA OIL', '#f2b705', '#1c1c1c'], ['DESI TYRES', '#14181f', '#ffd23f'],
  ['RUSH INDIA', '#0b663a', '#ffffff'], ['VADA PAV CO', '#ff7a1a', '#ffffff'], ['NIMBU FIZZ', '#1b7f4b', '#e9ff70'],
  ['JUGAAD WORKS', '#1f3fa8', '#ffffff'],
];
export const BOARD_ROWS = SPONSORS.length + 1;
/** Trackside boards: each sponsor row is 8:1, the last row holds 150, 100, 50 and a plain white cell. */
export function boardsTexture(aniso: number) {
  const W = 1024, R = 128;
  const [c, g] = canvas(W, R * BOARD_ROWS);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  SPONSORS.forEach(([name, bg, fg], i) => {
    g.fillStyle = bg; g.fillRect(0, i * R, W, R);
    g.fillStyle = fg;
    g.font = 'italic 900 92px "Barlow Condensed", system-ui, sans-serif';
    g.fillText(name, W * .28, (i + .54) * R, W * .5);
    g.fillText(name, W * .78, (i + .54) * R, W * .42);
  });
  const y = SPONSORS.length * R;
  g.fillStyle = '#f4f4ef'; g.fillRect(0, y, W, R);
  g.fillStyle = '#15181c';
  g.font = '900 104px "Barlow Condensed", system-ui, sans-serif';
  ['150', '100', '50'].forEach((t, i) => g.fillText(t, (i + .5) * W / 4, y + R * .54, W / 4 - 24));
  return finish(c, aniso, false);
}

/** Rows of seated spectators, 12 m by one row. */
export function crowdTexture(aniso: number) {
  const W = 512, H = 64;
  const [c, g] = canvas(W, H);
  const r = rand(41);
  g.fillStyle = '#5b6a7a'; g.fillRect(0, 0, W, H);
  const shirts = ['#f4f1e8', '#d8402f', '#f2b705', '#2f6fd0', '#1c2733', '#e98a2b', '#5a9e58', '#c9d2da', '#b2437c'];
  const skins = ['#8a5a3c', '#a9734f', '#6f452c', '#c08a62'];
  for (let i = 0; i < 25; i++) {
    if (r() < .14) continue;
    const x = (i + .5) * W / 25 + (r() - .5) * 4, y = 20 + r() * 6;
    g.fillStyle = shirts[r() * shirts.length | 0];
    g.beginPath(); g.roundRect(x - 8, y + 6, 16, H, 6); g.fill();
    g.fillStyle = skins[r() * skins.length | 0];
    g.beginPath(); g.arc(x, y, 6.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = r() < .3 ? shirts[r() * shirts.length | 0] : '#15120f';
    g.beginPath(); g.arc(x, y - 1.5, 6.5, Math.PI, 0); g.fill();
  }
  return finish(c, aniso);
}

/** Debris fence: posts are geometry, this is the wire. */
export function fenceTexture(aniso: number) {
  const [c, g] = canvas(64, 64);
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(176,184,190,.85)'; g.lineWidth = 3;
  g.beginPath();
  for (const k of [16, 48]) { g.moveTo(k, 0); g.lineTo(k, 64); g.moveTo(0, k); g.lineTo(64, k); }
  g.stroke();
  return finish(c, aniso);
}

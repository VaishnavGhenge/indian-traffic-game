#!/usr/bin/env node
// Turns the surveyed centreline (buddh-osm.json) into src/topdown/circuitData.ts:
// an evenly spaced closed curve, its height, the run-off limits and the racing line.
//
//   node art/circuit/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const { latlon } = JSON.parse(readFileSync(here('buddh-osm.json'), 'utf8'));

const STEP = 5;
/** Half the asphalt, and the furthest a car's centre may sit from the middle on the racing line. */
const HALF = 6.5, LINE_HALF = 5.2;
/** Start line, metres after the first surveyed point of the pit straight that is nearest to this spot. */
const START = [28.35122, 77.53426];
/** Grid slots sit before the line, so the line is a little way into the lap. */
const LINE_AT = 22;

const lat0 = 28.3505, lon0 = 77.5335;
const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110850;
const local = ([lat, lon]) => [(lon - lon0) * kx, -(lat - lat0) * ky];

const hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mod = (i, n) => ((i % n) + n) % n;

/** Evenly spaced points on a closed polyline. */
function resample(pts, step, n0) {
  const acc = [0];
  for (let i = 0; i < pts.length; i++) acc.push(acc[i] + hyp(pts[i], pts[(i + 1) % pts.length]));
  const total = acc[pts.length], n = n0 ?? Math.round(total / step);
  const out = [];
  for (let k = 0, i = 0; k < n; k++) {
    const d = total * k / n;
    while (acc[i + 1] < d) i++;
    const t = (d - acc[i]) / (acc[i + 1] - acc[i]), a = pts[i], b = pts[(i + 1) % pts.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { pts: out, total };
}

function blur(values, sigma) {
  const r = Math.ceil(sigma * 3), w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-(((i - r) / sigma) ** 2) / 2));
  const sum = w.reduce((a, b) => a + b, 0), n = values.length;
  return values.map((_, i) => w.reduce((acc, k, j) => acc + k * values[mod(i + j - r, n)], 0) / sum);
}

const raw = latlon.map(local);
let c = resample(raw, 1).pts;
// The survey is straight between nodes: round the kinks off, then put back most of the corner radius that costs.
{
  const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
  const s = (v, k) => { const a = blur(v, k), r = blur(v.map((x, i) => x - a[i]), k); return a.map((x, i) => x + r[i]); };
  const X = s(xs, 13), Y = s(ys, 13);
  c = X.map((x, i) => [x, Y[i]]);
}
{
  const at = local(START);
  let best = 0;
  c.forEach((p, i) => { if (hyp(p, at) < hyp(c[best], at)) best = i; });
  best = mod(best - LINE_AT, c.length);
  c = [...c.slice(best), ...c.slice(0, best)];
}
let { pts, total } = resample(c, STEP);
({ pts, total } = resample(pts, STEP, pts.length));
const n = pts.length, step = total / n;

const headings = (p) => p.map((_, i) => {
  const a = p[mod(i - 1, p.length)], b = p[(i + 1) % p.length];
  return Math.atan2(b[0] - a[0], -(b[1] - a[1]));
});
const curvature = (p) => p.map((q, i) => {
  const a = p[mod(i - 1, p.length)], b = p[(i + 1) % p.length];
  const cross = (q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0]);
  return 2 * cross / (hyp(a, q) * hyp(q, b) * hyp(a, b));
});
const psi = headings(pts), kappa = curvature(pts);
const normal = psi.map(h => [Math.cos(h), Math.sin(h)]);

// ------------------------------------------------------------------ height
// OpenStreetMap has no heights here. The published ones: the lap climbs about 14 m
// from the first corner to turn 3, drops down the back straight and rolls from there.
const HEIGHTS = [[0, 0], [290, 1.5], [430, 6], [640, 13], [760, 13.5], [1050, 6], [1350, 2], [1650, 5], [1850, 8],
  [2150, 6], [2450, 8], [2750, 5], [3100, 2], [3400, 1], [3700, 5], [3950, 6], [4250, 3], [4500, 5], [4750, 2.5], [4950, .5]];
const height = blur(pts.map((_, i) => {
  const s = i * step;
  let k = HEIGHTS.length - 1;
  while (HEIGHTS[k][0] > s) k--;
  const [a, ha] = HEIGHTS[k], [b, hb] = HEIGHTS[k + 1] ?? [total, 0];
  return ha + (hb - ha) * (s - a) / (b - a);
}), 16);

// ------------------------------------------------------------------ run-off
// How far the ground is open on each side before the wall.
const RUNOFF = 17.5;
const near = (p, i, reach) => {
  let d = Infinity;
  for (let j = 0; j < n; j++) {
    const gap = Math.min(mod(i - j, n), mod(j - i, n)) * step;
    if (gap > reach) d = Math.min(d, hyp(p, pts[j]));
  }
  return d;
};
const straight = (s) => s < 235 || s > total - 330;
const limits = [-1, 1].map(side => {
  const w = pts.map((p, i) => {
    let d = HALF + 1.5;
    while (d < RUNOFF) {
      const q = [p[0] + normal[i][0] * side * (d + .5), p[1] + normal[i][1] * side * (d + .5)];
      if (near(q, i, 90) < d + 5) break;
      // The inside of a bend runs out of room at its centre.
      if (kappa[i] * side > 0 && d + .5 > .62 / Math.abs(kappa[i])) break;
      d += .5;
    }
    // Pit wall on the right of the start line, the main stand on the left.
    if (straight(i * step)) d = Math.min(d, side > 0 ? 8.6 : 10.5);
    return d;
  });
  const r = 6;
  const low = w.map((_, i) => Math.min(...Array.from({ length: 2 * r + 1 }, (_, j) => w[mod(i + j - r, n)])));
  return blur(low, 3);
});

// ------------------------------------------------------------------ racing line
// Minimum curvature: the offsets that minimise the integral of curvature squared, kept
// inside the track. Gauss-Newton on the true curvature (point spacing changes with the
// offset, so plain second differences would favour the inside), with the bounds by ADMM.
const offset = new Float64Array(n);
{
  const lim = pts.map((_, i) => Math.min(LINE_HALF, limits[0][i], limits[1][i]));
  const at = (i, o) => [pts[i][0] + normal[i][0] * o, pts[i][1] + normal[i][1] * o];
  const bend = (a, q, b) => {
    const cross = (q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0]);
    const u = hyp(a, q), v = hyp(q, b);
    return 2 * cross / (u * v * hyp(a, b)) * Math.sqrt((u + v) / 2);
  };
  for (let round = 0; round < 14; round++) {
    const H = Array.from({ length: n }, () => new Float64Array(n)), g = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const js = [mod(i - 1, n), i, (i + 1) % n], q = js.map(j => at(j, offset[j]));
      const r = bend(...q), E = 1e-4;
      const J = js.map((j, k) => { const w = [...q]; w[k] = at(j, offset[j] + E); return (bend(...w) - r) / E; });
      js.forEach((j, k) => { g[j] += J[k] * r; js.forEach((m, l) => { H[j][m] += J[k] * J[l]; }); });
    }
    const rho = 4e-6;
    const L = H.map((r, i) => { r[i] += rho; return r; });
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < j; k++) { const v = L[j][k]; if (v) for (let i = j; i < n; i++) L[i][j] -= L[i][k] * v; }
      const d = Math.sqrt(L[j][j]);
      for (let i = j; i < n; i++) L[i][j] /= d;
    }
    const z = new Float64Array(n), u = new Float64Array(n), x = new Float64Array(n);
    for (let it = 0; it < 500; it++) {
      for (let i = 0; i < n; i++) { let v = rho * (z[i] - u[i]) - g[i]; const r = L[i]; for (let k = 0; k < i; k++) v -= r[k] * x[k]; x[i] = v / r[i]; }
      for (let i = n - 1; i >= 0; i--) { x[i] /= L[i][i]; const v = x[i], r = L[i]; for (let k = 0; k < i; k++) x[k] -= r[k] * v; }
      for (let i = 0; i < n; i++) {
        const v = 1.7 * x[i] - .7 * z[i];
        z[i] = Math.max(-lim[i] - offset[i], Math.min(lim[i] - offset[i], v + u[i]));
        u[i] += v - z[i];
      }
    }
    const k = round < 4 ? .5 : .8;
    for (let i = 0; i < n; i++) offset[i] += k * z[i];
  }
}
const line = blur([...offset], 1.2);
const linePts = pts.map((p, i) => [p[0] + normal[i][0] * line[i], p[1] + normal[i][1] * line[i]]);

const list = (v, d) => '[' + v.map(x => Number(x.toFixed(d))).join(',') + ']';
writeFileSync(here('../../src/topdown/circuitData.ts'), `// Generated by art/circuit/build.mjs. Track shape (c) OpenStreetMap contributors, ODbL.
/** Buddh International Circuit, one lap sampled every STEP metres. x east, z south, y up. */
export const LAP_LENGTH = ${total.toFixed(3)};
export const STEP = LAP_LENGTH / ${n};
export const LINE_AT = ${LINE_AT};
export const HALF_WIDTH = ${HALF};
export const x = ${list(pts.map(p => p[0]), 2)};
export const z = ${list(pts.map(p => p[1]), 2)};
export const y = ${list(height, 2)};
/** Metres of open ground from the middle to the wall, left and right. */
export const wallLeft = ${list(limits[0], 1)};
export const wallRight = ${list(limits[1], 1)};
/** Racing line: metres right of the middle. */
export const line = ${list(line, 2)};
`);

const lk = curvature(linePts);
const grip = 14, seconds = (p, k) => p.reduce((acc, q, i) => acc + hyp(q, p[(i + 1) % n]) / Math.min(70, Math.sqrt(grip / Math.max(1e-6, Math.abs(k[i])))), 0);
const peak = (k) => 1 / Math.max(...k.map(Math.abs));
console.log(`lap ${total.toFixed(1)} m, ${n} points; tightest radius ${peak(kappa).toFixed(1)} m, on the racing line ${peak(lk).toFixed(1)} m; ` +
  `corner-limited lap ${seconds(pts, kappa).toFixed(1)} s down the middle, ${seconds(linePts, lk).toFixed(1)} s on the line; walls ${Math.min(...limits[0], ...limits[1]).toFixed(1)} to ${Math.max(...limits[0], ...limits[1]).toFixed(1)} m`);
if (process.argv[2]) {
  const poly = (p, col, w) => `<polygon points="${p.map(q => q.map(v => v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${col}" stroke-width="${w}"/>`;
  const side = (k) => pts.map((p, i) => [p[0] + normal[i][0] * k(i), p[1] + normal[i][1] * k(i)]);
  const marks = pts.map((p, i) => i % 50 ? '' : `<text x="${p[0] + 14}" y="${p[1]}" font-size="22">${Math.round(i * step)}</text>`).join('');
  writeFileSync(process.argv[2], `<body style="margin:0"><svg width="1500" height="1900" viewBox="-300 -700 1000 1620">${poly(side(i => -limits[0][i]), '#999', 1)}${poly(side(i => limits[1][i]), '#999', 1)}
    ${poly(pts, '#444', 13)}${poly(linePts, '#0d0', 1.6)}<circle cx="${pts[4][0]}" cy="${pts[4][1]}" r="8" fill="red"/>${marks}</svg>`);
}

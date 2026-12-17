import * as THREE from 'three/webgpu';

/** One sky from public/hdri: the encoded pair for the visible dome, and a decoded copy for lighting. */
export interface SkyMaps {
  /** sRGB colour divided by the scale (see public/hdri/CREDITS.md). */
  rgb: THREE.Texture;
  /** log2 scale code in R. */
  m: THREE.Texture;
  /** Linear radiance, 1024 x 512, sun clipped and ground below the horizon: for scene.environment. */
  env: THREE.DataTexture;
  /** Multiplier that brings the decoded radiance to unit irradiance on an upward face (E / pi = 1). */
  norm: number;
  /** Azimuth of the brightest point (the sun), as atan2(z, x) in three's equirect convention. */
  sunAzimuth: number;
  logMin: number;
  logRange: number;
}

interface HdriIndex { logMin: number; logMax: number; maps: Record<string, { rgb: string; m: string }> }

const ENV_W = 1024, ENV_H = 512;
/** Radiance above this (after normalising) is the sun disc: the directional light already carries it. */
const SUN_CLIP = 24;
/** Ground below the horizon for lighting: dry earth reflecting the sky and sun. */
const GROUND = [.34, .29, .2];

async function bitmap(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  // No colour conversion: the bytes are codes, not display colours.
  return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

function pixels(img: ImageBitmap, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

function texture(img: ImageBitmap, srgb: boolean) {
  const t = new THREE.Texture(img as unknown as HTMLImageElement);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  // ImageBitmaps are not flipped on upload, so v = 0 is the zenith: the sky shader samples 1 - v.
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

const SRGB = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });

/**
 * Decodes one sky at 1024 x 512 into linear half floats, normalised so that an
 * upward face receives unit irradiance from it, with the sun clipped and the
 * lower hemisphere replaced by sunlit ground so image-based light bounces up
 * from below as it would outdoors.
 */
function decode(rgbImg: ImageBitmap, mImg: ImageBitmap, logMin: number, logRange: number) {
  const rgb = pixels(rgbImg, ENV_W, ENV_H), m = pixels(mImg, ENV_W, ENV_H);
  const scale = new Float32Array(256).map((_, i) => 2 ** (logMin + i / 255 * logRange));
  const lin = new Float32Array(ENV_W * ENV_H * 3);
  let peak = -1, peakAt = 0;
  for (let j = 0; j < ENV_H; j++) {
    // Image row 0 is the zenith; texture row 0 is the nadir.
    const row = ENV_H - 1 - j;
    for (let i = 0; i < ENV_W; i++) {
      const s = (row * ENV_W + i) * 4, k = scale[m[s]];
      const o = (j * ENV_W + i) * 3;
      lin[o] = SRGB[rgb[s]] * k; lin[o + 1] = SRGB[rgb[s + 1]] * k; lin[o + 2] = SRGB[rgb[s + 2]] * k;
      const l = lin[o] + lin[o + 1] + lin[o + 2];
      if (l > peak) { peak = l; peakAt = j * ENV_W + i; }
    }
  }
  // Cosine-weighted mean over the upper hemisphere, clipping outliers so the sun does not count.
  let sum = 0, wsum = 0;
  const rough = new Float32Array(3);
  for (let j = ENV_H / 2; j < ENV_H; j++) {
    const lat = ((j + .5) / ENV_H - .5) * Math.PI;
    const w = Math.sin(lat) * Math.cos(lat);
    for (let i = 0; i < ENV_W; i++) {
      const o = (j * ENV_W + i) * 3;
      const l = Math.min(lin[o] * .2126 + lin[o + 1] * .7152 + lin[o + 2] * .0722, 50);
      sum += l * w; wsum += w;
      rough[0] += lin[o] * w; rough[1] += lin[o + 1] * w; rough[2] += lin[o + 2] * w;
    }
  }
  // Clipping at 50 still leaves a few sun pixels in; a second pass with the first mean as the scale removes them.
  let mean = sum / wsum;
  sum = 0;
  for (let j = ENV_H / 2; j < ENV_H; j++) {
    const lat = ((j + .5) / ENV_H - .5) * Math.PI;
    const w = Math.sin(lat) * Math.cos(lat);
    for (let i = 0; i < ENV_W; i++) {
      const o = (j * ENV_W + i) * 3;
      sum += Math.min(lin[o] * .2126 + lin[o + 1] * .7152 + lin[o + 2] * .0722, mean * 8) * w;
    }
  }
  mean = sum / wsum;
  const norm = 1 / Math.max(mean, 1e-6);
  const sky = [rough[0] / wsum * norm, rough[1] / wsum * norm, rough[2] / wsum * norm];
  const half = THREE.DataUtils.toHalfFloat;
  const data = new Uint16Array(ENV_W * ENV_H * 4);
  for (let j = 0; j < ENV_H; j++) {
    const y = Math.sin(((j + .5) / ENV_H - .5) * Math.PI);
    // Blend to ground over the first 3 degrees below the horizon.
    const g = Math.min(1, Math.max(0, -y / .05));
    for (let i = 0; i < ENV_W; i++) {
      const o = (j * ENV_W + i) * 3, d = (j * ENV_W + i) * 4;
      for (let c = 0; c < 3; c++) {
        const v = Math.min(lin[o + c] * norm, SUN_CLIP);
        data[d + c] = half(v * (1 - g) + GROUND[c] * (Math.min(sky[c], 2) + 1.6) * g);
      }
      data[d + 3] = half(1);
    }
  }
  const env = new THREE.DataTexture(data, ENV_W, ENV_H, THREE.RGBAFormat, THREE.HalfFloatType);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.LinearSRGBColorSpace;
  env.magFilter = env.minFilter = THREE.LinearFilter;
  env.needsUpdate = true;
  const sunU = ((peakAt % ENV_W) + .5) / ENV_W;
  return { env, norm, sunAzimuth: (sunU - .5) * Math.PI * 2 };
}

/** Loads the clear and overcast skies. Rejects if either cannot be read. */
export async function loadSkies(): Promise<Record<'clear' | 'overcast', SkyMaps>> {
  const base = import.meta.env.BASE_URL + 'hdri/';
  const res = await fetch(base + 'hdri.json');
  if (!res.ok) throw new Error(`hdri.json: HTTP ${res.status}`);
  const index: HdriIndex = await res.json();
  const logRange = index.logMax - index.logMin;
  const one = async (name: 'clear' | 'overcast'): Promise<SkyMaps> => {
    const info = index.maps[name];
    if (!info) throw new Error(`hdri.json has no ${name} sky`);
    const [rgbImg, mImg] = await Promise.all([bitmap(base + info.rgb), bitmap(base + info.m)]);
    const { env, norm, sunAzimuth } = decode(rgbImg, mImg, index.logMin, logRange);
    return { rgb: texture(rgbImg, true), m: texture(mImg, false), env, norm, sunAzimuth, logMin: index.logMin, logRange };
  };
  const [clear, overcast] = await Promise.all([one('clear'), one('overcast')]);
  return { clear, overcast };
}

/**
 * Alpha for a painted panorama: 0 over its painted sky, 1 over land and
 * buildings. The sky is grown from the top edge through neighbours of nearly
 * the same colour; painted skies are smooth gradients, silhouettes are edges.
 */
export function skyMask(img: HTMLImageElement | ImageBitmap): HTMLCanvasElement {
  const W = 800, H = 450;
  const d = pixels(img as ImageBitmap, W, H);
  const sky = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  for (let i = 0; i < W; i++) { sky[i] = 1; queue[tail++] = i; }
  const diff = (a: number, b: number) =>
    Math.abs(d[a * 4] - d[b * 4]) + Math.abs(d[a * 4 + 1] - d[b * 4 + 1]) + Math.abs(d[a * 4 + 2] - d[b * 4 + 2]);
  while (head < tail) {
    const p = queue[head++];
    const x = p % W, y = (p - x) / W;
    for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (q < 0 || sky[q]) continue;
      // Downward steps must be smoother than sideways ones: that is where skylines start.
      if (diff(p, q) > (q === p + W ? 9 : 12)) continue;
      sky[q] = 1;
      queue[tail++] = q;
    }
  }
  // Clouds stop the fill at their edges; everything above a column's lowest sky pixel is sky.
  for (let x = 0; x < W; x++) {
    let low = -1;
    for (let y = H - 1; y >= 0; y--) if (sky[y * W + x]) { low = y; break; }
    for (let y = 0; y < low; y++) sky[y * W + x] = 1;
  }
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const out = g.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    // Soften by one pixel: the fraction of land among the 3x3 neighbours.
    const x = i % W, y = (i - x) / W;
    let land = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      n++; if (!sky[yy * W + xx]) land++;
    }
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = 255;
    out.data[i * 4 + 3] = Math.round(land / n * 255);
  }
  g.putImageData(out, 0, 0);
  return c;
}

#!/usr/bin/env node
// Downloads the CC0 PBR textures and HDRIs from Poly Haven and converts them for the game:
//
//   node art/fetch-textures.mjs [--keep]
//
// Every asset is pinned by id, resolution and md5, so a rerun produces the same inputs
// (a changed md5 stops the run). Downloads go into a fresh, empty temporary directory;
// only the converted outputs are copied into public/textures and public/hdri, together
// with CREDITS.md and a manifest. --keep leaves the temporary directory for inspection.
//
// Needs cwebp and dwebp from libwebp 1.4+ on PATH (brew install webp, apt install webp).
//
// Textures: <name>_albedo.webp (sRGB), <name>_normal.webp (OpenGL convention, +Y up, linear),
// <name>_orm.webp (linear: R ambient occlusion, G roughness, B metalness, as glTF expects).
//
// HDRIs ship as an equirectangular pair, because a 2K Radiance .hdr is 4 to 5 MB each:
//   <name>_rgb.webp  lossy, sRGB-encoded colour divided by the pixel's scale
//   <name>_m.webp    lossless, grey: the scale as a log2 code in R
//   linear = srgbToLinear(rgb) * 2 ** (LOG_MIN + m / 255 * (LOG_MAX - LOG_MIN)), m in 0..255
// LOG_MIN and LOG_MAX are written to public/hdri/hdri.json. Sample both maps with
// nearest-or-linear filtering and no mipmaps, decode, then build the PMREM from the result.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const API = 'https://api.polyhaven.com';
const ALLOWED_HOSTS = new Set(['api.polyhaven.com', 'dl.polyhaven.org']);
const BUDGET_BYTES = 8 * 1024 * 1024;

// name: output prefix; id: Poly Haven asset id; md5 of the jpg for Diffuse, nor_gl, arm.
const TEXTURES = [
  // Asphalt albedo stays 2K for crisp cracks; its normal and ORM are downscaled to 1K
  // (3 mm per texel over the 3 m repeat) to stay inside the 8 MB budget.
  { name: 'asphalt', id: 'asphalt_02', res: '2k', resize: { normal: 1024, orm: 1024 }, use: 'road surface: grey, worn, with sealed cracks',
    md5: { Diffuse: '336af399fd98a39ab986d8b3bf73b4ff', nor_gl: '77ebd1cc0b020ccaa1c6b58f103d1f75', arm: '152c0fb79ad6f33040b79779fea98664' } },
  { name: 'concrete', id: 'concrete_wall_008', res: '1k', use: 'barriers, flyover decks, tunnel walls (cast, with form-tie holes)',
    md5: { Diffuse: '6a0f87fbfea261d797661c47e05b25ad', nor_gl: 'ea22029834a78f549981196b3263aa78', arm: 'bebc69f0c73d251023abb9cb57545165' } },
  { name: 'rock', id: 'rock_face_03', res: '1k', use: 'hill cuts and cliff faces',
    md5: { Diffuse: 'e4c34abb1aad5befe12754fad507147a', nor_gl: 'cbd30858439ece391480c5e67e09de89', arm: '351c58daba868568fb5a191194aa5302' } },
  { name: 'grass_dry', id: 'leafy_grass', res: '1k', use: 'dry grass verge and open ground',
    md5: { Diffuse: '0dbc071e91d6905edfcfbe8eb785a1ab', nor_gl: '8279e096e204ea326d57a318869f99df', arm: '44fb4e40ef0f3425a7d1a14bc328e4d8' } },
  { name: 'dirt', id: 'brown_mud_dry', res: '1k', use: 'dry dirt shoulders and dhaba yards',
    md5: { Diffuse: '0c0ad82fec60f091690c69c23657cb74', nor_gl: 'a842517bea5187ccbceb69fd26629d1e', arm: '937b4aa85665324b811deb7a2b787ffd' } },
  { name: 'laterite', id: 'red_laterite_soil_stones', res: '1k', use: 'red laterite soil (coast)',
    md5: { Diffuse: 'f5d483e42da0c704f320b8c159ebca5e', nor_gl: '08737e3b461efa2583c648fbb3472e84', arm: '8f1a8b5d546c87d57ec2718ea072d8b0' } },
  { name: 'plaster', id: 'painted_plaster_wall', res: '1k', use: 'painted plaster walls (light, tintable)',
    md5: { Diffuse: '15ba8c1f63a5ab412b1eabe31728540a', nor_gl: '43fff290583dbdfc9bfa088a2750e840', arm: 'a4c1ff7470669daec9e274d915471246' } },
  { name: 'brick', id: 'red_brick_03', res: '1k', use: 'exposed red brick walls',
    md5: { Diffuse: 'd157c6d6dd774762b4269927a87fe9b5', nor_gl: 'e89ce432d9160edb7c902f901756865f', arm: '1b5472dd06888c7cf7db63e692e03978' } },
];

const HDRIS = [
  { name: 'clear', id: 'kloofendal_43d_clear_puresky', res: '2k', use: 'daytime clear sky, sun at 43 degrees',
    md5: '62f7cb7b1dac5a90a5bbde728606773b' },
  { name: 'overcast', id: 'kloofendal_overcast_puresky', res: '2k', use: 'overcast sky',
    md5: '26462123fc5ce757a331553d05e4db37' },
];

// cwebp settings. Normal maps get a higher quality and sharp RGB->YUV conversion, since
// chroma subsampling otherwise blurs the X and Y slopes.
const WEBP = {
  albedo: ['-q', '82', '-sharp_yuv', '-m', '6'],
  normal: ['-q', '80', '-sharp_yuv', '-m', '6'],
  orm: ['-q', '78', '-m', '6'],
  hdrRgb: ['-q', '88', '-sharp_yuv', '-m', '6'],
  hdrM: ['-lossless', '-z', '9'],
};
const LOG_MIN = -7;
const LOG_MAX = 17;

const keep = process.argv.includes('--keep');
const work = mkdtempSync(join(tmpdir(), 'fetch-textures-'));
if (readdirSync(work).length) throw new Error(`${work} is not empty`);
const dl = join(work, 'downloads');
const out = join(work, 'out');
mkdirSync(dl);
mkdirSync(out);

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: work });
  if (r.error) throw new Error(`${cmd}: ${r.error.message} (install libwebp: brew install webp)`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stderr}`);
  return r.stdout;
}

async function getJson(path) {
  const res = await fetch(API + path, { headers: { 'User-Agent': 'texture-fetch-script' } });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

async function download(url, dest, md5) {
  const host = new URL(url).hostname;
  if (!ALLOWED_HOSTS.has(host)) throw new Error(`refusing to download from ${host}`);
  const res = await fetch(url, { headers: { 'User-Agent': 'texture-fetch-script' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = createHash('md5').update(buf).digest('hex');
  if (got !== md5) throw new Error(`${url}: md5 ${got}, pinned ${md5}. The asset changed upstream; review it and update the pin.`);
  writeFileSync(dest, buf);
  return buf;
}

// ---------------------------------------------------------------- Radiance .hdr

function readHdr(buf) {
  let pos = 0;
  const line = () => {
    const end = buf.indexOf(0x0a, pos);
    const s = buf.subarray(pos, end).toString('latin1');
    pos = end + 1;
    return s;
  };
  if (!line().startsWith('#?')) throw new Error('not a Radiance file');
  for (let l = line(); l !== ''; l = line()) {
    if (l.startsWith('FORMAT=') && l !== 'FORMAT=32-bit_rle_rgbe') throw new Error(`unsupported ${l}`);
  }
  const m = line().match(/^-Y (\d+) \+X (\d+)$/);
  if (!m) throw new Error('unsupported orientation');
  const h = Number(m[1]), w = Number(m[2]);
  const rgbe = new Uint8Array(w * h * 4);
  const scan = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (buf[pos] === 2 && buf[pos + 1] === 2 && ((buf[pos + 2] << 8) | buf[pos + 3]) === w && w >= 8 && w < 32768) {
      pos += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < w) {
          let n = buf[pos++];
          if (n > 128) {
            n -= 128;
            const v = buf[pos++];
            for (let k = 0; k < n; k++) scan[(x++) * 4 + c] = v;
          } else {
            for (let k = 0; k < n; k++) scan[(x++) * 4 + c] = buf[pos++];
          }
        }
      }
    } else {
      for (let i = 0; i < w * 4; i++) scan[i] = buf[pos++];
    }
    rgbe.set(scan, y * w * 4);
  }
  const f = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const e = rgbe[i * 4 + 3];
    const s = e ? 2 ** (e - 136) : 0;
    f[i * 3] = rgbe[i * 4] * s;
    f[i * 3 + 1] = rgbe[i * 4 + 1] * s;
    f[i * 3 + 2] = rgbe[i * 4 + 2] * s;
  }
  return { w, h, f };
}

const toSrgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const fromSrgb = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const scaleOf = (code) => 2 ** (LOG_MIN + (code / 255) * (LOG_MAX - LOG_MIN));

function pnm(w, h, channels, data) {
  const head = channels === 1 ? `P5\n${w} ${h}\n255\n` : `P6\n${w} ${h}\n255\n`;
  return Buffer.concat([Buffer.from(head, 'latin1'), Buffer.from(data.buffer, data.byteOffset, data.byteLength)]);
}

function readPam(path) {
  const buf = readFileSync(path);
  const end = buf.indexOf('ENDHDR\n') + 7;
  const head = buf.subarray(0, end).toString('latin1');
  const num = (k) => Number(head.match(new RegExp(`${k} (\\d+)`))[1]);
  return { w: num('WIDTH'), h: num('HEIGHT'), depth: num('DEPTH'), data: buf.subarray(end) };
}

function encodeHdri(hdr, base) {
  const { w, h, f } = hdr;
  const rgb = new Uint8Array(w * h * 3);
  const m = new Uint8Array(w * h);
  let clipped = 0, peak = 0;
  for (let i = 0; i < w * h; i++) {
    const r = f[i * 3], g = f[i * 3 + 1], b = f[i * 3 + 2];
    const mx = Math.max(r, g, b, 1e-9);
    peak = Math.max(peak, mx);
    let code = Math.ceil(((Math.log2(mx) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 255);
    if (code > 255) { code = 255; clipped++; }
    code = Math.max(0, code);
    const s = scaleOf(code);
    m[i] = code;
    rgb[i * 3] = Math.round(toSrgb(Math.min(1, r / s)) * 255);
    rgb[i * 3 + 1] = Math.round(toSrgb(Math.min(1, g / s)) * 255);
    rgb[i * 3 + 2] = Math.round(toSrgb(Math.min(1, b / s)) * 255);
  }
  writeFileSync(join(out, `${base}_rgb.ppm`), pnm(w, h, 3, rgb));
  writeFileSync(join(out, `${base}_m.pgm`), pnm(w, h, 1, m));
  run('cwebp', ['-quiet', ...WEBP.hdrRgb, join(out, `${base}_rgb.ppm`), '-o', join(out, `${base}_rgb.webp`)]);
  run('cwebp', ['-quiet', ...WEBP.hdrM, join(out, `${base}_m.pgm`), '-o', join(out, `${base}_m.webp`)]);

  // Round trip: decode the shipped WebPs and compare luminance with the source.
  run('dwebp', ['-quiet', join(out, `${base}_rgb.webp`), '-pam', '-o', join(out, `${base}_rgb.pam`)]);
  run('dwebp', ['-quiet', join(out, `${base}_m.webp`), '-pam', '-o', join(out, `${base}_m.pam`)]);
  const dr = readPam(join(out, `${base}_rgb.pam`)), dm = readPam(join(out, `${base}_m.pam`));
  let mExact = true, errSum = 0, n = 0;
  for (let i = 0; i < w * h; i++) {
    const code = dm.data[i * dm.depth];
    if (code !== m[i]) mExact = false;
    const s = scaleOf(code);
    const lum = (k, src) => 0.2126 * src(k, 0) + 0.7152 * src(k, 1) + 0.0722 * src(k, 2);
    const a = lum(i, (k, c) => f[k * 3 + c]);
    const b = lum(i, (k, c) => fromSrgb(dr.data[k * dr.depth + c] / 255) * s);
    if (a > 1e-4) { errSum += Math.abs(b - a) / a; n++; }
  }
  if (!mExact) throw new Error(`${base}: lossless scale map did not round-trip`);
  return { w, h, peak, clipped, meanRelErr: errSum / Math.max(n, 1) };
}

// ---------------------------------------------------------------- main

const credits = { textures: [], hdri: [] };
const manifest = { textures: {}, hdri: {} };
const shipped = [];

for (const t of TEXTURES) {
  const files = await getJson(`/files/${t.id}`);
  const info = await getJson(`/info/${t.id}`);
  const entry = { files: {}, sizeMetres: info.dimensions.map((d) => Math.round(d) / 1000), source: `https://polyhaven.com/a/${t.id}` };
  for (const [map, suffix, preset] of [['Diffuse', 'albedo', 'albedo'], ['nor_gl', 'normal', 'normal'], ['arm', 'orm', 'orm']]) {
    const f = files[map]?.[t.res]?.jpg;
    if (!f) throw new Error(`${t.id}: no ${map} ${t.res} jpg`);
    const src = join(dl, `${t.id}_${map}_${t.res}.jpg`);
    process.stdout.write(`${t.id} ${map} ${t.res}...`);
    await download(f.url, src, t.md5[map]);
    const dest = join(out, `${t.name}_${suffix}.webp`);
    const size = t.resize?.[suffix];
    run('cwebp', ['-quiet', ...WEBP[preset], ...(size ? ['-resize', String(size), String(size)] : []), '-metadata', 'none', src, '-o', dest]);
    shipped.push({ dir: 'textures', file: `${t.name}_${suffix}.webp`, from: dest });
    entry.files[suffix] = { file: `${t.name}_${suffix}.webp`, colorSpace: suffix === 'albedo' ? 'srgb' : 'linear', sourceUrl: f.url,
      px: size ?? Number.parseInt(t.res, 10) * 1024 };
    process.stdout.write(' ok\n');
  }
  manifest.textures[t.name] = { id: t.id, sizeMetres: entry.sizeMetres, use: t.use,
    pixels: Object.fromEntries(Object.entries(entry.files).map(([k, v]) => [k, v.px])),
    maps: Object.fromEntries(Object.entries(entry.files).map(([k, v]) => [k, v.file])) };
  credits.textures.push({ ...t, info, entry });
}

for (const hd of HDRIS) {
  const files = await getJson(`/files/${hd.id}`);
  const info = await getJson(`/info/${hd.id}`);
  const f = files.hdri?.[hd.res]?.hdr;
  if (!f) throw new Error(`${hd.id}: no ${hd.res} hdr`);
  const src = join(dl, `${hd.id}_${hd.res}.hdr`);
  process.stdout.write(`${hd.id} ${hd.res}...`);
  const buf = await download(f.url, src, hd.md5);
  const stats = encodeHdri(readHdr(buf), hd.name);
  for (const s of ['rgb', 'm']) shipped.push({ dir: 'hdri', file: `${hd.name}_${s}.webp`, from: join(out, `${hd.name}_${s}.webp`) });
  manifest.hdri[hd.name] = { id: hd.id, width: stats.w, height: stats.h, use: hd.use,
    rgb: `${hd.name}_rgb.webp`, m: `${hd.name}_m.webp`, peak: Number(stats.peak.toFixed(1)) };
  credits.hdri.push({ ...hd, info, url: f.url, stats });
  process.stdout.write(` ok (peak ${stats.peak.toFixed(0)}, clipped px ${stats.clipped}, mean luminance error ${(stats.meanRelErr * 100).toFixed(2)}%)\n`);
}

// ---------------------------------------------------------------- write public/

const authors = (info) => Object.keys(info.authors).join(', ');
const texDir = join(ROOT, 'public/textures');
const hdriDir = join(ROOT, 'public/hdri');
mkdirSync(texDir, { recursive: true });
mkdirSync(hdriDir, { recursive: true });
for (const s of shipped) copyFileSync(s.from, join(ROOT, 'public', s.dir, s.file));

const texCredits = [
  '# Texture credits',
  '',
  'All textures come from Poly Haven and are licensed CC0 1.0 (public domain dedication):',
  'https://polyhaven.com/license and https://creativecommons.org/publicdomain/zero/1.0/.',
  'Attribution is not required by the licence; it is recorded here so the source of every file is known.',
  '',
  'Generated by `node art/fetch-textures.mjs`, which pins each asset id, resolution and md5.',
  'Each texture ships as `<name>_albedo.webp` (sRGB), `<name>_normal.webp` (OpenGL, +Y up) and',
  '`<name>_orm.webp` (R occlusion, G roughness, B metalness), converted from Poly Haven\'s jpg maps',
  '(Diffuse, nor_gl, arm) with cwebp. Real-world size is what one repeat of the texture covers.',
  '',
  '| Files | Asset | Author | Licence | Pixels (albedo / normal / orm) | Real-world size | Used for |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...credits.textures.map((t) => `| \`${t.name}_*.webp\` | [${t.info.name}](${t.entry.source}) (\`${t.id}\`) | ${authors(t.info)} | CC0 1.0 | ${['albedo', 'normal', 'orm'].map((k) => t.entry.files[k].px).join(' / ')} | ${t.entry.sizeMetres.join(' x ')} m | ${t.use} |`),
  '',
  '## Source files',
  '',
  ...credits.textures.flatMap((t) => Object.values(t.entry.files).map((f) => `- \`${f.file}\` from ${f.sourceUrl}`)),
  '',
];
writeFileSync(join(texDir, 'CREDITS.md'), texCredits.join('\n'));
writeFileSync(join(texDir, 'textures.json'), JSON.stringify(manifest.textures, null, 2) + '\n');

const hdriCredits = [
  '# HDRI credits',
  '',
  'Both HDRIs come from Poly Haven and are licensed CC0 1.0 (public domain dedication):',
  'https://polyhaven.com/license and https://creativecommons.org/publicdomain/zero/1.0/.',
  '',
  'Generated by `node art/fetch-textures.mjs` from the pinned 2K Radiance .hdr files.',
  '',
  '| Files | Asset | Author | Licence | Resolution | Used for | Source file |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...credits.hdri.map((h) => `| \`${h.name}_rgb.webp\`, \`${h.name}_m.webp\` | [${h.info.name}](https://polyhaven.com/a/${h.id}) (\`${h.id}\`) | ${authors(h.info)} | CC0 1.0 | ${h.stats.w} x ${h.stats.h} | ${h.use} | ${h.url} |`),
  '',
  '## Encoding',
  '',
  'A 2K .hdr is 4 to 5 MB, so each HDRI ships as two WebP files (equirectangular, same size):',
  '',
  '- `<name>_rgb.webp`: lossy, sRGB-encoded colour divided by the pixel\'s scale.',
  '- `<name>_m.webp`: lossless, grey; R holds the scale as a log2 code.',
  '',
  `Decode: \`linear = srgbToLinear(rgb) * 2 ** (${LOG_MIN} + m / 255 * ${LOG_MAX - LOG_MIN})\`, with m in 0..255.`,
  'The constants are also in `hdri.json`. Load both without mipmaps, decode into a float texture,',
  'then build the PMREM from it.',
  '',
  ...credits.hdri.map((h) => `- \`${h.name}\`: peak ${h.stats.peak.toFixed(0)}, ${h.stats.clipped} pixels clipped at 2^${LOG_MAX}, mean luminance error after the round trip ${(h.stats.meanRelErr * 100).toFixed(2)} percent.`),
  '',
];
writeFileSync(join(hdriDir, 'CREDITS.md'), hdriCredits.join('\n'));
writeFileSync(join(hdriDir, 'hdri.json'), JSON.stringify({ logMin: LOG_MIN, logMax: LOG_MAX, maps: manifest.hdri }, null, 2) + '\n');

// ---------------------------------------------------------------- report

let total = 0;
console.log('\nfile                              bytes');
for (const dir of ['textures', 'hdri']) {
  for (const f of readdirSync(join(ROOT, 'public', dir)).sort()) {
    const size = statSync(join(ROOT, 'public', dir, f)).size;
    total += size;
    console.log(`${(dir + '/' + f).padEnd(32)} ${String(size).padStart(8)}`);
  }
}
console.log(`total ${(total / 1024 / 1024).toFixed(2)} MB of ${BUDGET_BYTES / 1024 / 1024} MB budget`);
if (keep) console.log(`kept ${work}`);
else rmSync(work, { recursive: true, force: true });
if (total > BUDGET_BYTES) {
  console.error('over budget');
  process.exit(1);
}
if (!existsSync(join(texDir, 'CREDITS.md'))) process.exit(1);

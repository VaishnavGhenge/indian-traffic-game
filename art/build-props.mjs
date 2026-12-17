#!/usr/bin/env node
// Builds roadside props: Blender (headless) -> gltf-transform -> public/models/props/<name>.glb
//
//   node art/build-props.mjs [name ...] [--no-previews] [--samples N] [--fast] [--angles a,b]
//
// The contract is in art/blender/lib/props.py and is checked by tests/art-props.mjs.
// --fast skips the AO bake and only renders previews (nothing is written to public/).
// BLENDER=/path/to/blender overrides the Blender binary.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './specs.mjs';
import { inspect, readGlb, writeGlbJson } from './glb-inspect.mjs';

const GLTF_TRANSFORM = '@gltf-transform/cli@4.5.1';
const BLENDER = process.env.BLENDER || 'blender';
// Alpha-tested card materials (lib/prop_materials.py PROP_SLOTS with alpha_clip).
const ALPHA_CLIP = { slot_foliage: 0.5, slot_bloom: 0.5 };

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const valueOf = (k, d) => (args.indexOf(k) >= 0 ? args[args.indexOf(k) + 1] : d);
const samples = Number(valueOf('--samples', 96));
const angles = valueOf('--angles', '');
const names = args.filter((a, i) => !a.startsWith('--') && !['--samples', '--angles'].includes(args[i - 1]));
const fast = flags.has('--fast');
const previews = !flags.has('--no-previews');

function propNames() {
  return readdirSync(join(ROOT, 'art/blender/props'))
    .filter((f) => f.endsWith('.py') && !f.startsWith('_'))
    .map((f) => f.slice(0, -3))
    .sort();
}

const available = propNames();
const todo = names.length ? names : available;
for (const n of todo) if (!available.includes(n)) throw new Error(`no art/blender/props/${n}.py`);

const tmp = mkdtempSync(join(tmpdir(), 'art-props-'));
const outDir = join(ROOT, 'public/models/props');
const previewDir = join(ROOT, 'art/previews/props');
mkdirSync(outDir, { recursive: true });

function run(cmd, argv, label) {
  const r = spawnSync(cmd, argv, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) {
    process.stderr.write(r.stdout ?? '');
    process.stderr.write(r.stderr ?? '');
    throw new Error(`${label} failed (exit ${r.status})`);
  }
  return r.stdout;
}

const rows = [];
try {
  for (const name of todo) {
    const t0 = Date.now();
    const raw = join(tmp, `${name}.raw.glb`);
    const blenderArgs = [
      '--background', '--factory-startup', '--python-exit-code', '1',
      '--python', join(ROOT, 'art/blender/props/_run.py'), '--',
      '--name', name, '--out', raw, '--samples', String(samples),
    ];
    if (previews || fast) blenderArgs.push('--previews', previewDir);
    if (angles) blenderArgs.push('--angles', angles);
    if (fast) blenderArgs.push('--fast');
    process.stdout.write(`${name}: blender...`);
    const out = run(BLENDER, blenderArgs, `blender ${name}`);
    const statsLine = out.split('\n').find((l) => l.startsWith('STATS '));
    if (!statsLine) throw new Error(`blender ${name}: no STATS line`);
    const stats = JSON.parse(statsLine.slice(6));
    if (fast) {
      process.stdout.write(' previews only (--fast)\n');
      continue;
    }

    process.stdout.write(' gltf-transform...');
    let cur = raw;
    const step = (label, cmd, extra) => {
      const next = join(tmp, `${name}.${label}.glb`);
      run('npx', ['-y', GLTF_TRANSFORM, cmd, cur, next, ...extra], `gltf-transform ${cmd}`);
      cur = next;
    };
    step('dedup', 'dedup', ['--materials', 'false']);
    if ((readGlb(cur).json.images ?? []).length) step('webp', 'webp', ['--quality', '85']);
    step('meshopt', 'meshopt', ['--level', 'medium']);
    const dest = join(outDir, `${name}.glb`);
    copyFileSync(cur, dest);

    // Blender counts include degenerate triangles that the exporter drops, so record the
    // shipped counts. Card materials are forced to alpha test whatever the exporter guessed.
    const { json } = readGlb(dest);
    for (const m of json.materials ?? []) {
      if (m.name in ALPHA_CLIP) {
        m.alphaMode = 'MASK';
        m.alphaCutoff = ALPHA_CLIP[m.name];
        m.doubleSided = true;
      }
    }
    const nodes = inspect(json);
    const tri = (n) => nodes.find((x) => x.name === n)?.triangles ?? 0;
    const root = nodes.find((n) => n.extras.prop === name);
    if (!root) throw new Error(`${name}: no root node with extras.prop`);
    root.node.extras = { ...root.node.extras, triangles: { LOD0: tri('LOD0'), LOD1: tri('LOD1') } };
    writeGlbJson(dest, json);
    const size = statSync(dest).size;
    const b = stats.bounds.size;
    rows.push({
      name, LOD0: tri('LOD0'), LOD1: tri('LOD1'), budget: stats.budget,
      size: `${b[0].toFixed(1)} x ${b[1].toFixed(1)} x ${b[2].toFixed(1)}`,
      kb: Math.round(size / 1024), bakeS: stats.bake_seconds, totalS: Math.round((Date.now() - t0) / 1000),
    });
    process.stdout.write(' done\n');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (rows.length) {
  console.log('\nprop               LOD0 (budget)   LOD1   W x D x H m (Blender)   glb KB   bake s   total s');
  for (const r of rows) {
    console.log(
      `${r.name.padEnd(16)} ${String(r.LOD0).padStart(6)} (${String(r.budget).padStart(4)})  ${String(r.LOD1).padStart(5)}` +
      `   ${r.size.padEnd(20)}   ${String(r.kb).padStart(6)}   ${String(r.bakeS).padStart(6)}   ${String(r.totalS).padStart(7)}`,
    );
  }
}

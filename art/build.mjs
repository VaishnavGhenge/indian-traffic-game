#!/usr/bin/env node
// Builds vehicle models: Blender (headless) -> gltf-transform -> public/models/vehicles/<kind>.glb
//
//   node art/build.mjs [kind ...] [--no-previews] [--samples N] [--fast]
//
// --fast skips the AO bake and only renders previews (nothing is written to public/).
// BLENDER=/path/to/blender overrides the Blender binary.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, budgetFor, modelledKinds, vehicleSpecs } from './specs.mjs';
import { inspect, readGlb, writeGlbJson } from './glb-inspect.mjs';

const GLTF_TRANSFORM = '@gltf-transform/cli@4.5.1';
const BLENDER = process.env.BLENDER || 'blender';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const samplesIdx = args.indexOf('--samples');
const samples = samplesIdx >= 0 ? Number(args[samplesIdx + 1]) : 96;
const kinds = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--samples');
const fast = flags.has('--fast');
const previews = !flags.has('--no-previews');

const specs = vehicleSpecs();
const available = modelledKinds();
const todo = kinds.length ? kinds : available;
for (const k of todo) {
  if (!available.includes(k)) throw new Error(`no art/blender/vehicles/${k}.py`);
  if (!specs[k]) throw new Error(`${k} is not in TD_VEHICLE_SPECS`);
}

const tmp = mkdtempSync(join(tmpdir(), 'art-build-'));
const outDir = join(ROOT, 'public/models/vehicles');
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

function gltfTransform(cmd, input, output, extra = []) {
  run('npx', ['-y', GLTF_TRANSFORM, cmd, input, output, ...extra], `gltf-transform ${cmd}`);
}

const rows = [];
try {
  for (const kind of todo) {
    const t0 = Date.now();
    const raw = join(tmp, `${kind}.raw.glb`);
    const blenderArgs = [
      '--background', '--factory-startup', '--python-exit-code', '1',
      '--python', join(ROOT, 'art/blender/run.py'), '--',
      '--kind', kind, '--out', raw, '--spec', JSON.stringify(specs[kind]), '--samples', String(samples),
    ];
    if (previews || fast) blenderArgs.push('--previews', join(ROOT, 'art/previews'));
    if (fast) blenderArgs.push('--fast');
    process.stdout.write(`${kind}: blender...`);
    const out = run(BLENDER, blenderArgs, `blender ${kind}`);
    const statsLine = out.split('\n').find((l) => l.startsWith('STATS '));
    if (!statsLine) throw new Error(`blender ${kind}: no STATS line`);
    const stats = JSON.parse(statsLine.slice(6));
    if (fast) {
      process.stdout.write(` previews only (--fast)\n`);
      continue;
    }

    process.stdout.write(' gltf-transform...');
    let cur = raw;
    const step = (name, cmd, extra) => {
      const next = join(tmp, `${kind}.${name}.glb`);
      gltfTransform(cmd, cur, next, extra);
      cur = next;
    };
    // keep materials: slot_blinkL and slot_blinkR share PBR values but differ by name
    step('dedup', 'dedup', ['--materials', 'false']);
    if ((readGlb(cur).json.images ?? []).length) step('webp', 'webp', ['--quality', '88']);
    step('meshopt', 'meshopt', ['--level', 'medium']);
    const dest = join(outDir, `${kind}.glb`);
    copyFileSync(cur, dest);

    // Blender counts include degenerate triangles that the exporter drops, so
    // record the counts of the shipped file in the root extras.
    const { json } = readGlb(dest);
    const nodes = inspect(json);
    const tri = (name) => nodes.find((n) => n.name === name)?.triangles ?? 0;
    const wheels = nodes.filter((n) => n.name.startsWith('wheel_')).reduce((s, n) => s + n.triangles, 0);
    const root = nodes.find((n) => n.extras.kind === kind);
    if (!root) throw new Error(`${kind}: no root node with extras.kind`);
    root.node.extras = { ...root.node.extras, triangles: { LOD0: tri('LOD0'), LOD1: tri('LOD1'), wheels } };
    writeGlbJson(dest, json);
    const size = statSync(dest).size;
    rows.push({
      kind, LOD0: tri('LOD0'), LOD1: tri('LOD1'), wheels, budget: budgetFor(specs[kind]),
      kb: Math.round(size / 1024), rawKb: Math.round(statSync(raw).size / 1024),
      bakeS: stats.bake_seconds, totalS: Math.round((Date.now() - t0) / 1000),
    });
    process.stdout.write(' done\n');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (rows.length) {
  console.log('\nkind          LOD0 (budget)    LOD1   wheels   glb KB (raw)   AO bake s   total s');
  for (const r of rows) {
    console.log(
      `${r.kind.padEnd(12)} ${String(r.LOD0).padStart(6)} (${r.budget})  ${String(r.LOD1).padStart(6)}  ${String(r.wheels).padStart(7)}` +
      `   ${String(r.kb).padStart(6)} (${r.rawKb})   ${String(r.bakeS).padStart(9)}   ${String(r.totalS).padStart(7)}`,
    );
  }
}

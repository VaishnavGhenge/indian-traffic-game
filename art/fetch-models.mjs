#!/usr/bin/env node
// Downloads the car models listed in art/sources.json from Sketchfab, for art/build.mjs:
//
//   SKETCHFAB_TOKEN=... node art/fetch-models.mjs [name ...]
//
// Files go to art/studio/models/<name>/, which is not committed. Needs a free Sketchfab
// account's API token. A model whose size or checksum has changed since it was last
// converted is reported, not refused: Sketchfab repacks its files now and then.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './specs.mjs';

const token = process.env.SKETCHFAB_TOKEN;
const all = JSON.parse(readFileSync(join(ROOT, 'art/sources.json'), 'utf8'));
const names = process.argv.slice(2);
const unknown = names.filter(n => !all.some(m => m.name === n));
if (unknown.length) throw new Error('not in art/sources.json: ' + unknown.join(', '));

for (const model of all.filter(m => !names.length || names.includes(m.name))) {
  const dir = join(ROOT, 'art/studio/models', model.name), file = join(dir, model.name + '.glb');
  if (existsSync(file)) { console.log(`${model.name}: already here`); continue; }
  if (!token) throw new Error('set SKETCHFAB_TOKEN to download models');
  const answer = await fetch(`https://api.sketchfab.com/v3/models/${model.uid}/download`, { headers: { Authorization: 'Token ' + token } });
  if (!answer.ok) throw new Error(`${model.name}: Sketchfab answered ${answer.status}`);
  const { glb } = await answer.json();
  if (!glb) throw new Error(`${model.name}: no GLB download offered`);
  const data = Buffer.from(await (await fetch(glb.url)).arrayBuffer());
  if (data.toString('latin1', 0, 4) !== 'glTF') throw new Error(`${model.name}: the download is not a GLB`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, data, { mode: 0o444 });
  const same = createHash('md5').update(data).digest('hex') === model.md5;
  console.log(`${model.name}: ${(data.length / 1e6).toFixed(1)} MB${same ? '' : ', differs from the file the game was built from: check the result'}`);
}

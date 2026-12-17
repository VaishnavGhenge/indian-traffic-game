// Minimal GLB reader (and JSON-chunk rewriter) shared by art/build.mjs and tests/art-models.mjs.
// Reads the JSON chunk only: triangle counts come from accessor counts and
// bounds from accessor min/max, so meshopt-compressed files need no decoder.
import { readFileSync, writeFileSync } from 'node:fs';

export function readGlb(path) {
  const buf = readFileSync(path);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${path}: not a GLB`);
  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error(`${path}: first chunk is not JSON`);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return { json, size: buf.length };
}

// Replaces the JSON chunk and keeps the binary chunk untouched.
export function writeGlbJson(path, json) {
  const buf = readFileSync(path);
  const oldLen = buf.readUInt32LE(12);
  const rest = buf.subarray(20 + oldLen);
  let text = Buffer.from(JSON.stringify(json), 'utf8');
  const pad = (4 - (text.length % 4)) % 4;
  if (pad) text = Buffer.concat([text, Buffer.alloc(pad, 0x20)]);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  writeFileSync(path, Buffer.concat([head, text, rest]));
}

const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

// Accessor min/max as floats (KHR_mesh_quantization stores normalized integers).
export function accessorRange(gltf, index) {
  const a = gltf.accessors[index];
  if (!a.min || !a.max) throw new Error(`accessor ${index} has no min/max`);
  const k = a.normalized ? NORM[a.componentType] : 1;
  const f = (v) => (k === 1 ? v : Math.max(v / k, -1));
  return { min: a.min.map(f), max: a.max.map(f) };
}

function trs(node) {
  if (node.matrix) return node.matrix.slice();
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function apply(m, p) {
  return [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
}

function boxUnion(a, b) {
  if (!a) return b;
  return { min: a.min.map((v, i) => Math.min(v, b.min[i])), max: a.max.map((v, i) => Math.max(v, b.max[i])) };
}

function transformBox(m, box) {
  let out = null;
  for (const x of [box.min[0], box.max[0]]) for (const y of [box.min[1], box.max[1]]) for (const z of [box.min[2], box.max[2]]) {
    const p = apply(m, [x, y, z]);
    out = boxUnion(out, { min: p, max: p });
  }
  return out;
}

// Flattened view of every node: name, extras, world matrix, mesh stats.
export function inspect(gltf) {
  const nodes = [];
  const visit = (i, parent) => {
    const n = gltf.nodes[i];
    const local = trs(n);
    const world = parent ? mul(parent, local) : local;
    const info = { index: i, name: n.name ?? '', extras: n.extras ?? {}, node: n, local, world, parent: parent ? true : false };
    if (n.mesh !== undefined) {
      const mesh = gltf.meshes[n.mesh];
      info.triangles = 0;
      info.materials = [];
      info.primitives = mesh.primitives;
      let localBox = null;
      for (const p of mesh.primitives) {
        const count = p.indices !== undefined ? gltf.accessors[p.indices].count : gltf.accessors[p.attributes.POSITION].count;
        if ((p.mode ?? 4) === 4) info.triangles += count / 3;
        if (p.material !== undefined) info.materials.push(gltf.materials[p.material].name);
        const r = accessorRange(gltf, p.attributes.POSITION);
        localBox = boxUnion(localBox, r);
      }
      info.meshBox = localBox; // mesh space
      info.localBox = transformBox(local, localBox); // parent space
      info.worldBox = transformBox(world, localBox);
    }
    nodes.push(info);
    for (const c of n.children ?? []) visit(c, world);
  };
  const scene = gltf.scenes[gltf.scene ?? 0];
  for (const r of scene.nodes) visit(r, null);
  return nodes;
}

export function materialBox(gltf, nodeInfo, materialName) {
  let box = null;
  for (const p of nodeInfo.primitives ?? []) {
    if (p.material === undefined || gltf.materials[p.material].name !== materialName) continue;
    box = boxUnion(box, transformBox(nodeInfo.world, accessorRange(gltf, p.attributes.POSITION)));
  }
  return box;
}

export function unionBoxes(boxes) {
  return boxes.reduce((acc, b) => (b ? boxUnion(acc, b) : acc), null);
}

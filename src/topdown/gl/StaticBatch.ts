import * as THREE from 'three/webgpu';

/** One stretch of scenery; `order` sorts stretches along the road. */
export interface Piece { geometry: THREE.BufferGeometry; order: number }

/**
 * Scenery of one material along the whole course as a single mesh. Its vertices
 * run in road order, so what the camera sees is close to one contiguous range:
 * each frame draws that range in one call, and the sun's shadow pass draws its
 * own, much shorter range. Submitting a draw costs far more than the few
 * unseen triangles between two visible stretches of a hairpin.
 */
export class StaticBatch {
  readonly mesh: THREE.Mesh;
  private readonly spheres: THREE.Sphere[] = [];
  /** Piece i covers elements ends[i - 1] to ends[i] of the index, or of the vertices without one. */
  private readonly ends: number[] = [];
  private readonly view = { start: 0, count: 0 };
  private readonly shade = { start: 0, count: 0 };
  /** Whether this scenery casts at all: read from the mesh on the first cull. */
  private casts?: boolean;

  constructor(pieces: Piece[], material: THREE.Material) {
    const sorted = [...pieces].sort((a, b) => a.order - b.order);
    const geometry = concat(sorted.map(p => p.geometry));
    let end = 0;
    for (const { geometry: g } of sorted) {
      if (!g.boundingSphere) g.computeBoundingSphere();
      this.spheres.push(g.boundingSphere!.clone());
      this.ends.push(end += (g.index ?? g.attributes.position).count);
      g.dispose();
    }
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.onBeforeShadow = () => geometry.setDrawRange(this.shade.start, this.shade.count);
    this.mesh.onAfterShadow = () => geometry.setDrawRange(this.view.start, this.view.count);
  }

  cull(frustum: THREE.Frustum, shadowCenter: THREE.Vector3, shadowReach: number) {
    const { mesh, view, shade } = this;
    this.casts ??= mesh.castShadow;
    this.range(view, s => frustum.intersectsSphere(s));
    this.range(shade, s => this.casts! && shadowReach > 0 && shadowCenter.distanceTo(s.center) - s.radius <= shadowReach);
    mesh.geometry.setDrawRange(view.start, view.count);
    mesh.visible = view.count > 0;
    mesh.castShadow = shade.count > 0;
  }

  private range(out: { start: number; count: number }, test: (s: THREE.Sphere) => boolean) {
    const n = this.spheres.length;
    let first = 0, last = n - 1;
    while (first < n && !test(this.spheres[first])) first++;
    while (last > first && !test(this.spheres[last])) last--;
    out.start = first ? this.ends[first - 1] : 0;
    out.count = first < n ? this.ends[last] - out.start : 0;
  }
}

function concat(parts: THREE.BufferGeometry[]) {
  const out = new THREE.BufferGeometry();
  const vertices = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  for (const [name, { itemSize }] of Object.entries(parts[0].attributes)) {
    const array = new Float32Array(vertices * itemSize);
    let o = 0;
    for (const g of parts) { array.set(g.attributes[name].array, o); o += g.attributes[name].count * itemSize; }
    out.setAttribute(name, new THREE.BufferAttribute(array, itemSize));
  }
  if (parts[0].index) {
    const index = new Uint32Array(parts.reduce((n, g) => n + g.index!.count, 0));
    let o = 0, base = 0;
    for (const g of parts) {
      const a = g.index!.array;
      for (let i = 0; i < a.length; i++) index[o++] = a[i] + base;
      base += g.attributes.position.count;
    }
    out.setIndex(new THREE.BufferAttribute(index, 1));
  }
  return out;
}

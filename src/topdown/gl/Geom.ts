import * as THREE from 'three/webgpu';

type V3 = ArrayLike<number>;

/**
 * Accumulates flat-shaded triangles (position, normal, colour, uv) and turns
 * them into one BufferGeometry. Static scenery is merged per chunk and per
 * material, so a whole stretch of road costs a handful of draw calls.
 */
export class Geom {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  private c = new THREE.Color();

  get empty() { return this.pos.length === 0; }

  tri(a: V3, b: V3, c: V3, color: THREE.ColorRepresentation | THREE.Color,
      ua: [number, number] = [0, 0], ub: [number, number] = [0, 0], uc: [number, number] = [0, 0]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len; ny /= len; nz /= len;
    const col = color instanceof THREE.Color ? color : this.c.set(color);
    for (const [p, t] of [[a, ua], [b, ub], [c, uc]] as const) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(col.r, col.g, col.b);
      this.uv.push(t[0], t[1]);
    }
  }

  /** Quad a-b-c-d in order around the edge. Normal follows (b-a)×(c-a). */
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.ColorRepresentation | THREE.Color,
       ua: [number, number] = [0, 0], ub: [number, number] = [0, 0],
       uc: [number, number] = [0, 0], ud: [number, number] = [0, 0]) {
    this.tri(a, b, c, color, ua, ub, uc);
    this.tri(a, c, d, color, ua, uc, ud);
  }

  /** Axis-aligned box transformed by a matrix (used for piers, posts, buildings). */
  box(m: THREE.Matrix4, color: THREE.ColorRepresentation | THREE.Color, uvScale?: [number, number, number]) {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m).toArray();
    const p = [
      v(-.5, 0, -.5), v(.5, 0, -.5), v(.5, 0, .5), v(-.5, 0, .5),
      v(-.5, 1, -.5), v(.5, 1, -.5), v(.5, 1, .5), v(-.5, 1, .5),
    ];
    const [sx, sy, sz] = uvScale ?? [1, 1, 1];
    // Sides (outward winding), then top. Bottom is never seen.
    this.quad(p[3], p[2], p[6], p[7], color, [0, 0], [sx, 0], [sx, sy], [0, sy]);
    this.quad(p[2], p[1], p[5], p[6], color, [0, 0], [sz, 0], [sz, sy], [0, sy]);
    this.quad(p[1], p[0], p[4], p[5], color, [0, 0], [sx, 0], [sx, sy], [0, sy]);
    this.quad(p[0], p[3], p[7], p[4], color, [0, 0], [sz, 0], [sz, sy], [0, sy]);
    this.quad(p[7], p[6], p[5], p[4], color);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Geometry buckets keyed by chunk and material. */
export class Buckets {
  private map = new Map<string, Geom>();
  get(chunk: number, material: string) {
    const key = chunk + '|' + material;
    let g = this.map.get(key);
    if (!g) this.map.set(key, g = new Geom());
    return g;
  }
  *entries(): Generator<[number, string, Geom]> {
    for (const [key, g] of this.map) {
      const i = key.indexOf('|');
      yield [Number(key.slice(0, i)), key.slice(i + 1), g];
    }
  }
}

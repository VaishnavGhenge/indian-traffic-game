import * as THREE from 'three/webgpu';
import {
  abs, cameraViewMatrix, clamp, cross, faceDirection, float, luminance, max, mix, normalWorldGeometry, positionWorld, select,
  texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';

/** PBR texture sets in public/textures (see textures.json there). */
export const SURFACES = ['asphalt', 'concrete', 'rock', 'grass_dry', 'dirt', 'laterite', 'plaster', 'brick'] as const;
export type SurfaceName = typeof SURFACES[number];

/** Linear colour each set shows until (or if never) its textures load. */
const FLAT: Record<SurfaceName, [number, number, number]> = {
  asphalt: [.09, .09, .09], concrete: [.42, .41, .38], rock: [.2, .19, .17], grass_dry: [.17, .2, .08],
  dirt: [.27, .19, .12], laterite: [.3, .13, .07], plaster: [.62, .6, .55], brick: [.33, .14, .09],
};

type Vec2Node = THREE.Node<'vec2'>;
type Vec3Node = THREE.Node<'vec3'>;
type FloatNode = THREE.Node<'float'>;

/**
 * One texture set. The textures exist from the start, so materials can be built
 * against them; three binds a default texture until the image arrives. `ready`
 * fades the samples in, so a set that never loads leaves the flat colour.
 */
export class SurfaceSet {
  readonly albedo = new THREE.Texture();
  readonly normal = new THREE.Texture();
  readonly orm = new THREE.Texture();
  readonly ready = uniform(0);
  /** Mean albedo in linear light, so a sample divided by it is a unit-mean detail factor. */
  readonly mean = uniform(new THREE.Vector3(.5, .5, .5));
  /** Texture repeats per metre: 1 / the real-world size of one tile. */
  readonly perMetre = uniform(.5);
  size = 2;
  state: 'idle' | 'loading' | 'done' | 'failed' = 'idle';

  constructor(readonly name: SurfaceName, anisotropy: number) {
    this.mean.value.fromArray(FLAT[name]);
    this.albedo.colorSpace = THREE.SRGBColorSpace;
    for (const t of [this.albedo, this.normal, this.orm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
    }
    // Most of this is ground seen at grazing angles, where anisotropic taps cost the most:
    // the albedo keeps some, normal and ORM detail may blur with distance.
    this.albedo.anisotropy = Math.min(anisotropy, 4);
  }

  /** Albedo at `uv`, the flat mean colour until the set has loaded. */
  color(uv: Vec2Node): Vec3Node {
    return mix(this.mean, texture(this.albedo, uv).rgb, this.ready);
  }

  /**
   * Albedo with the tiling broken up: a very low-frequency copy of the texture
   * modulates brightness by up to 20 percent, so large areas never repeat visibly.
   */
  detiled(uv: Vec2Node): Vec3Node {
    const a = texture(this.albedo, uv).rgb;
    const macro = texture(this.albedo, uv.mul(.043).add(vec2(.5, .2))).g.div(max(this.mean.y, .02));
    return mix(this.mean, a.mul(clamp(mix(1, macro, .45), .8, 1.2)), this.ready);
  }

  /** Unit-mean detail factor: the texture's structure without its overall colour. */
  detail(c: Vec3Node, strength: number | FloatNode = 1): Vec3Node {
    return mix(vec3(1), c.div(max(this.mean, vec3(.02))), (typeof strength === 'number' ? float(strength) : strength).mul(this.ready));
  }

  /** Tangent-space normal in [-1, 1], flat until loaded. */
  tangentNormal(uv: Vec2Node, strength: number | FloatNode = 1): Vec3Node {
    const n = texture(this.normal, uv).xyz.mul(2).sub(1);
    const k = (typeof strength === 'number' ? float(strength) : strength).mul(this.ready);
    return vec3(n.xy.mul(k), n.z);
  }

  /** Occlusion, roughness, metalness. */
  orms(uv: Vec2Node) {
    return texture(this.orm, uv);
  }

  /** UV for a ground surface: world X and -Z, in tiles. */
  groundUV(): Vec2Node {
    return vec2(positionWorld.x, positionWorld.z.negate()).mul(this.perMetre);
  }

  uvFor(proj: BoxProjection): Vec2Node {
    return proj.uv.mul(this.perMetre);
  }
}

/** World-space geometric normal, facing the viewer on double-sided surfaces. */
export function surfaceNormal(): Vec3Node {
  return normalWorldGeometry.mul(faceDirection);
}

/** Tangent frame for ground UVs (world X, -Z) around the surface normal. */
export function groundFrame() {
  const n = surfaceNormal();
  const t = vec3(1, 0, 0).sub(n.mul(n.x)).normalize();
  return { n, t, b: cross(n, t) };
}

export interface BoxProjection { uv: Vec2Node; n: Vec3Node; t: Vec3Node; b: Vec3Node }

/**
 * Box projection in world metres: each face samples the plane it faces most,
 * so walls, decks and piers of any heading get undistorted texture.
 */
export function boxProjection(): BoxProjection {
  const n = surfaceNormal();
  const p = positionWorld;
  const a = abs(n);
  const top = a.y.greaterThan(max(a.x, a.z));
  const side = a.x.greaterThan(a.z);
  const sx = select(n.x.greaterThanEqual(0), float(1), float(-1));
  const sz = select(n.z.greaterThanEqual(0), float(1), float(-1));
  const uv = select(top, vec2(p.x, p.z.negate()), select(side, vec2(p.z.negate().mul(sx), p.y), vec2(p.x.mul(sz), p.y)));
  const axis = select(top, vec3(1, 0, 0), select(side, vec3(0, 0, sx.negate()), vec3(sz, 0, 0)));
  const t = axis.sub(n.mul(n.dot(axis))).normalize();
  return { uv, n, t, b: cross(n, t) };
}

/** View-space normal for normalNode from a tangent-space normal and a world tangent frame. */
export function toViewNormal(tn: Vec3Node, f: { n: Vec3Node; t: Vec3Node; b: Vec3Node }) {
  const w = f.t.mul(tn.x).add(f.b.mul(tn.y)).add(f.n.mul(tn.z)).normalize();
  return cameraViewMatrix.mul(vec4(w, 0)).xyz.normalize();
}

/** Linear luminance of a colour node, for masks. */
export const lum = (c: Vec3Node) => luminance(c);

interface SetInfo { sizeMetres: [number, number]; maps: { albedo: string; normal: string; orm: string } }

/** Every texture set, filled in by load(). */
export class Surfaces {
  readonly sets = {} as Record<SurfaceName, SurfaceSet>;
  /** 0 dry, 1 soaked: darkens and glosses roads and paving. */
  readonly wet = uniform(0);
  state: 'idle' | 'loading' | 'done' = 'idle';

  constructor(anisotropy: number) {
    for (const name of SURFACES) this.sets[name] = new SurfaceSet(name, anisotropy);
  }

  get loaded() { return SURFACES.filter(n => this.sets[n].state === 'done'); }
  get failed() { return SURFACES.filter(n => this.sets[n].state === 'failed'); }

  /** Loads the named sets (all by default). Never rejects: a set that fails stays flat. */
  async load(names: readonly SurfaceName[] = SURFACES) {
    this.state = 'loading';
    const base = import.meta.env.BASE_URL + 'textures/';
    let index: Record<string, SetInfo> | undefined;
    try {
      const res = await fetch(base + 'textures.json');
      if (!res.ok) throw new Error(`textures.json: HTTP ${res.status}`);
      index = await res.json();
    } catch (e) {
      console.warn('Surface textures unavailable, keeping flat colours.', e);
    }
    await Promise.all(names.map(async name => {
      const set = this.sets[name];
      const info = index?.[name];
      if (!info) { set.state = 'failed'; return; }
      if (set.state !== 'idle') return;
      set.state = 'loading';
      try {
        const [albedo, normal, orm] = await Promise.all([info.maps.albedo, info.maps.normal, info.maps.orm].map(f => image(base + f)));
        set.size = info.sizeMetres[0];
        set.perMetre.value = 1 / set.size;
        set.mean.value.copy(meanColor(albedo));
        set.albedo.image = albedo; set.normal.image = normal; set.orm.image = orm;
        for (const t of [set.albedo, set.normal, set.orm]) t.needsUpdate = true;
        set.ready.value = 1;
        set.state = 'done';
      } catch (e) {
        console.warn(`Surface texture ${name} not loaded, keeping its flat colour.`, e);
        set.state = 'failed';
      }
    }));
    this.state = 'done';
  }
}

async function image(url: string) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

const toLinear = (c: number) => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;

/** Mean colour in linear light, from a 64 px copy of the image. */
function meanColor(img: HTMLImageElement) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data;
  let r = 0, gr = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += toLinear(d[i] / 255); gr += toLinear(d[i + 1] / 255); b += toLinear(d[i + 2] / 255); }
  const n = d.length / 4;
  return new THREE.Vector3(r / n, gr / n, b / n);
}

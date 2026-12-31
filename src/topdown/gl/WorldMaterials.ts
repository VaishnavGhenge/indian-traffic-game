import * as THREE from 'three/webgpu';
import { attribute, clamp, float, max, mix, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import type { Course } from '../Courses';
import { boxProjection, groundFrame, lum, toViewNormal, type Surfaces } from './Surfaces';
import * as Tex from './Textures';

export interface WorldMaterials {
  surfaces: Surfaces;
  road: THREE.MeshStandardNodeMaterial;
  /** Asphalt inside bores: unlit, because tunnel lamps light it evenly whatever the sun does. */
  tunnelRoad: THREE.MeshBasicNodeMaterial;
  tunnelInner: THREE.MeshBasicNodeMaterial;
  service: THREE.MeshStandardNodeMaterial;
  /** The race circuit's tarmac and gravel traps. */
  track: THREE.MeshStandardNodeMaterial;
  gravel: THREE.MeshStandardNodeMaterial;
  kerb: THREE.MeshStandardNodeMaterial;
  solid: THREE.MeshStandardNodeMaterial;
  /** Grass on the median and on top of cut-and-cover tunnels. */
  verge: THREE.MeshStandardNodeMaterial;
  facade: THREE.MeshStandardNodeMaterial;
  facadeBrick: THREE.MeshStandardNodeMaterial;
  glow: THREE.MeshBasicMaterial;
  water: THREE.MeshStandardNodeMaterial;
  decal: THREE.MeshBasicMaterial;
  /** Ground per course, near (normal mapped) and far. */
  terrain(course: Course, near: boolean): THREE.MeshStandardNodeMaterial;
}

/** Linear brightness the old flat asphalt had, raised a little towards real asphalt. */
const ASPHALT = .085;

/**
 * Asphalt from the PBR set in world space, with the lane layout from a canvas
 * texture on the geometry UVs: paint where that texture is bright, and its darker
 * wheel tracks and lighter shoulder as a brightness factor on the asphalt.
 */
function roadSurface(s: Surfaces, layout: THREE.Texture, base: number, smoothness = 0) {
  const set = s.sets.asphalt;
  const p = texture(layout).rgb;
  const l = lum(p);
  const paint = smoothstep(.14, .3, l);
  const at = set.groundUV();
  const a = set.detiled(at);
  const tone = mix(a, set.mean, float(smoothness)).div(max(lum(set.mean), .01)).mul(ASPHALT);
  const wear = clamp(l.div(base), .6, 1.6);
  const wet = s.wet;
  const color = mix(tone.mul(wear), p.mul(set.detail(a, .35)), paint).mul(mix(float(1), float(.5), wet.mul(paint.mul(-.4).add(1))));
  const orm = set.orms(at);
  const rough = mix(mix(float(.9), orm.g, set.ready), float(.55), paint);
  // A surface this even would mirror the sun as one hard spot when wet.
  const wetRough = .14 + smoothness * .26;
  return {
    color,
    roughness: mix(rough, float(wetRough), wet),
    ao: mix(float(1), orm.r, set.ready),
    normal: toViewNormal(set.tangentNormal(at, mix(float(1), float(.25), wet).mul(1 - smoothness)), groundFrame()),
  };
}

function standard(o: THREE.MeshStandardNodeMaterialParameters = {}) {
  return new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: THREE.DoubleSide, metalness: 0, ...o });
}

export function createWorldMaterials(aniso: number, surfaces: Surfaces): WorldMaterials {
  const S = surfaces.sets;
  const [facadeMap, lit] = Tex.facadeTextures(aniso);

  const road = standard();
  const carriageway = roadSurface(surfaces, Tex.carriagewayTexture(aniso), .0595);
  road.colorNode = carriageway.color; road.roughnessNode = carriageway.roughness; road.normalNode = carriageway.normal;
  road.aoNode = carriageway.ao;
  const tunnelRoad = new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
  tunnelRoad.colorNode = carriageway.color;

  const service = standard();
  const lane = roadSurface(surfaces, Tex.serviceTexture(aniso), .051);
  service.colorNode = lane.color; service.roughnessNode = lane.roughness; service.normalNode = lane.normal; service.aoNode = lane.ao;

  const track = standard();
  const tarmac = roadSurface(surfaces, Tex.trackTexture(aniso), .0595, .94);
  track.colorNode = tarmac.color; track.roughnessNode = tarmac.roughness; track.normalNode = tarmac.normal; track.aoNode = tarmac.ao;
  const gravel = standard({ roughness: 1 });
  const stones = S.dirt.groundUV().mul(2.2);
  gravel.colorNode = S.dirt.detail(S.dirt.detiled(stones), .8);
  gravel.normalNode = toViewNormal(S.dirt.tangentNormal(stones, 1.3), groundFrame());

  // Cast concrete on every procedural structure; vertex colours keep their paint and tone.
  const box = boxProjection();
  const cuv = S.concrete.uvFor(box);
  const concrete = S.concrete.detail(S.concrete.color(cuv), .85);
  const corm = S.concrete.orms(cuv);
  const concreteNormal = toViewNormal(S.concrete.tangentNormal(cuv, .8), box);
  const concreteRough = mix(float(.85), corm.g, S.concrete.ready);
  const solid = standard();
  solid.colorNode = concrete; solid.roughnessNode = concreteRough; solid.normalNode = concreteNormal;
  const kerb = standard();
  kerb.colorNode = texture(Tex.kerbTexture(aniso)).rgb.mul(concrete); kerb.roughnessNode = concreteRough; kerb.normalNode = concreteNormal;
  const tunnelInner = new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
  tunnelInner.colorNode = concrete;

  const verge = standard();
  const g = S.grass_dry, guv = g.groundUV();
  verge.colorNode = g.detail(g.detiled(guv), .9);
  verge.roughnessNode = float(.95);
  verge.normalNode = toViewNormal(g.tangentNormal(guv), groundFrame());

  // Facade tiles are 12 m by 14 m (see Textures.facadeTextures); walls take plaster or brick inside them.
  // Procedural towers are closed outward-wound boxes (Geom.box), so back-face culling is safe.
  const facade = (set: typeof S.plaster, perTile: [number, number]) => {
    const m = standard({ emissiveMap: lit, emissive: new THREE.Color(0, 0, 0), side: THREE.FrontSide });
    const at = uv().mul(vec2(perTile[0], perTile[1]));
    m.colorNode = texture(facadeMap).rgb.mul(set.detail(set.color(at), .9));
    m.roughnessNode = mix(float(.9), set.orms(at).g, set.ready);
    return m;
  };

  const terrains = new Map<string, THREE.MeshStandardNodeMaterial>();
  const terrain = (course: Course, near: boolean) => {
    const key = course + near;
    let m = terrains.get(key);
    if (m) return m;
    m = terrainMaterial(surfaces, course, near);
    terrains.set(key, m);
    return m;
  };

  return {
    surfaces, road, tunnelRoad, tunnelInner, service, track, gravel, kerb, solid, verge,
    facade: facade(S.plaster, [6, 7]),
    facadeBrick: facade(S.brick, [12, 14]),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    water: new THREE.MeshStandardNodeMaterial({ color: '#3f6f7c', roughness: .16, metalness: 0, transparent: true, opacity: .92, depthWrite: true }),
    // Flat decals sit on the road; polygon offset keeps them in front of the asphalt at any distance.
    decal: new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }),
    terrain,
  };
}

/**
 * Ground: a primary set (dry grass) carrying the course's colour variation from
 * the vertex colours, a soil set (dirt inland, laterite on the coast) and rock on
 * steep cuts, weighted by the `splat` attribute (x rock, y soil). The far layer
 * skips normal maps: at that range they no longer show.
 */
function terrainMaterial(s: Surfaces, course: Course, near: boolean) {
  const P = s.sets.grass_dry, Sl = course === 'coast' ? s.sets.laterite : s.sets.dirt, R = s.sets.rock;
  const tint = attribute<'vec3'>('color', 'vec3');
  const splat = attribute<'vec2'>('splat', 'vec2');
  const rock = splat.x, soil = splat.y;
  const puv = P.groundUV();
  const p = P.detiled(puv);
  const pl = lum(P.mean);
  const tl = lum(tint);
  // Mostly the course's own hue, with the texture's luminance structure and some of its colour.
  const primary = mix(tint.mul(lum(p).div(pl)), p.mul(tl.div(pl)), .35);
  const suv = Sl.groundUV();
  // Soil follows darker tints but never brightens past its own texture (sand tints would turn laterite salmon).
  const soilColor = Sl.color(suv).mul(tl.div(lum(Sl.mean)).clamp(.6, 1));
  const box = boxProjection();
  const ruv = R.uvFor(box);
  const rockColor = R.color(ruv).mul(tl.div(lum(R.mean)));
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: .95 });
  m.colorNode = mix(mix(primary, soilColor, soil), rockColor, rock);
  m.roughnessNode = mix(float(.97), float(.85), rock);
  if (near) {
    // Soil keeps the grass relief: one normal tap fewer on the largest surface in view.
    const n = mix(P.tangentNormal(puv), R.tangentNormal(ruv), rock);
    m.normalNode = toViewNormal(n, groundFrame());
  } else {
    m.polygonOffset = true;
    m.polygonOffsetFactor = 2;
    m.polygonOffsetUnits = 2;
  }
  return m;
}

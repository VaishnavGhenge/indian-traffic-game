import * as THREE from 'three/webgpu';
import {
  cameraPosition, equirectUV, exp2, float, instancedBufferAttribute, min, mix, positionLocal, positionWorld, smoothstep, texture, uniform,
  vec2, vec3, vec4,
} from 'three/tsl';
import type { Course, Sky } from '../Courses';
import { dark, wet } from '../Courses';
import { skyMask, type SkyMaps } from './Sky';
import { glowTexture } from './Textures';
import type { World } from './World';

const PANORAMA: Record<Course, { file: string; horizon: number; sky: string; haze: string }> = {
  city: { file: 'city-skyline', horizon: .78, sky: '#7f9fbd', haze: '#d9b48f' },
  hills: { file: 'sahyadri', horizon: .49, sky: '#95b7cd', haze: '#c9c3a8' },
  coast: { file: 'coast-vista', horizon: .55, sky: '#8eb4cc', haze: '#cdd3c4' },
  circuit: { file: 'city-skyline', horizon: .78, sky: '#7f9fbd', haze: '#d9b48f' },
};

const RADIUS = 1700;
/** Half the side of the square the sun's shadow map covers, in metres. */
const SHADOW = 50;

/**
 * Sky, fog and light for one course and time of day. The painted panoramas
 * that the Canvas game used are wrapped on a cylinder that travels with the
 * camera, so they stay at the horizon however far the car drives.
 */
export class Environment {
  readonly group = new THREE.Group();
  private hemi = new THREE.HemisphereLight('#bcd3e6', '#6f5b43', 1.35);
  private sun = new THREE.DirectionalLight('#ffd6a0', 2.1);
  /**
   * Unit vector from the ground towards the sun: low and warm, so shadows are long.
   * It stands to the right of and slightly behind the starting grid, so the faces
   * of traffic the player sees are lit rather than backlit.
   */
  private sunDir = new THREE.Vector3(.7, .55, .32).normalize();
  private axisX = new THREE.Vector3();
  private axisY = new THREE.Vector3();
  private centre = new THREE.Vector3();
  private look = new THREE.Vector3();
  private cylinder: THREE.Mesh;
  private haze: THREE.Mesh;
  private panoramaMat: THREE.MeshBasicNodeMaterial;
  /** Painted panorama and its sky mask for the current course. */
  private panoramaMap = texture(new THREE.Texture());
  private panoramaMask = texture(new THREE.Texture());
  /** 1 shows the HDRI sky through the painted one; 0 keeps the painting whole (night, or before the HDRI loads). */
  private maskStrength = uniform(0);
  private panoramaTint = uniform(new THREE.Color(1, 1, 1));
  private masks = new Map<string, THREE.Texture>();
  private dome?: THREE.Mesh;
  private skies?: Record<'clear' | 'overcast', SkyMaps>;
  private overcast = uniform(0);
  private skyRotation = uniform(new THREE.Matrix4());
  private skyExposure = uniform(1);
  /** scene.environmentIntensity for the current light. */
  envIntensity = 1;
  private hazeColor = uniform(new THREE.Color());
  private hazeStrength = uniform(1);
  private textures = new Map<string, THREE.Texture>();
  private loader = new THREE.TextureLoader();
  private course?: Course;
  private sky?: Sky;
  private glows?: THREE.Sprite;
  private pools?: THREE.Mesh;
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private rainSeed: Float32Array;
  private glow = glowTexture();
  night = false;
  rainy = false;
  fog = new THREE.Fog('#d9b48f', 140, 820);
  /** Set by the renderer's governor: once off, apply() keeps the sun's shadow off. */
  shadows = true;
  /** World-space centre of the travelling shadow square (updated each frame). */
  get shadowCenter(): THREE.Vector3 { return this.centre; }
  /** Max distance from shadowCenter at which an object can cast into the shadow square. */
  get shadowReach(): number { return this.sun.castShadow ? SHADOW + 22 : 0; }

  constructor(private readonly scene: THREE.Scene, aniso: number) {
    this.sun.position.copy(this.sunDir).multiplyScalar(100);
    // One 100 m shadow square that travels with the camera, centred ahead of it.
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW, right: SHADOW, top: SHADOW, bottom: -SHADOW, near: 1, far: 420 });
    this.sun.shadow.bias = -.0006;
    this.sun.shadow.normalBias = .04;
    this.axisX.crossVectors(new THREE.Vector3(0, 1, 0), this.sunDir).normalize();
    this.axisY.crossVectors(this.sunDir, this.axisX);
    this.group.add(this.hemi, this.sun, this.sun.target);
    this.panoramaMat = new THREE.MeshBasicNodeMaterial({
      fog: false, depthWrite: false, side: THREE.BackSide, toneMapped: false, transparent: true,
    });
    // Apply each texture's repeat, which a bare texture() node ignores.
    this.panoramaMap.updateMatrix = this.panoramaMask.updateMatrix = true;
    this.panoramaMat.colorNode = this.panoramaMap.rgb.mul(this.panoramaTint);
    this.panoramaMat.opacityNode = mix(float(1), this.panoramaMask.a, this.maskStrength);
    const H = 2 * Math.PI * RADIUS / 4 * 9 / 16;
    const cyl = new THREE.CylinderGeometry(RADIUS, RADIUS, H, 96, 1, true);
    this.cylinder = new THREE.Mesh(cyl, this.panoramaMat);
    this.cylinder.renderOrder = -10;
    this.cylinder.frustumCulled = false;
    // A soft band of haze in front of the painting hides where the fogged terrain ends.
    const hazeMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, fog: false });
    // Written to the screen as it is, neither tone mapped nor sRGB encoded (see GLRaceRenderer's scene pass).
    hazeMat.userData.rawOutput = true;
    hazeMat.colorNode = this.hazeColor;
    hazeMat.opacityNode = float(1).sub(smoothstep(-20, 140, positionLocal.y)).mul(this.hazeStrength);
    this.haze = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS * .9, RADIUS * .9, 900, 64, 1, true).translate(0, -300, 0), hazeMat);
    this.haze.renderOrder = -9;
    this.haze.frustumCulled = false;
    this.group.add(this.cylinder, this.haze);
    for (const name of ['city-skyline', 'sahyadri', 'coast-vista']) {
      const t = this.loader.load('/terrain/' + name + '.webp', loaded => {
        try {
          const mask = new THREE.CanvasTexture(skyMask(loaded.image as HTMLImageElement));
          mask.wrapS = THREE.MirroredRepeatWrapping;
          mask.repeat.set(4, 1);
          mask.generateMipmaps = false;
          mask.minFilter = THREE.LinearFilter;
          this.masks.set(name, mask);
          if (this.course && PANORAMA[this.course].file === name) this.set(this.course, this.sky!, true);
        } catch (e) {
          console.warn(`No sky mask for ${name}: the painted sky stays.`, e);
        }
      });
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.MirroredRepeatWrapping;
      t.repeat.set(4, 1);
      t.anisotropy = aniso;
      this.textures.set(name, t);
    }
    // Rain streaks in a box that follows the camera.
    const N = 1400;
    this.rainPos = new Float32Array(N * 6);
    this.rainSeed = new Float32Array(N * 3);
    // Fixed pseudo-random layout: the same storm every run, so screenshots are comparable.
    const r = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
    for (let i = 0; i < N; i++) {
      this.rainSeed[i * 3] = r(i * 3 + 1) * 60 - 30;
      this.rainSeed[i * 3 + 1] = r(i * 3 + 2) * 26;
      this.rainSeed[i * 3 + 2] = r(i * 3 + 3) * 60 - 30;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#cfe6f7', transparent: true, opacity: .45, fog: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.group.add(this.rain);
    scene.add(this.group);
    scene.fog = this.fog;
  }

  /**
   * Shows the HDRI skies: a dome behind the painted horizon (whose own sky is
   * masked out by day) and image-based light for every PBR surface.
   */
  useSkies(skies: Record<'clear' | 'overcast', SkyMaps>) {
    this.skies = skies;
    const { clear, overcast } = skies;
    const dir = this.skyRotation.mul(vec4(positionWorld.sub(cameraPosition).normalize(), 0)).xyz;
    const e = equirectUV(dir);
    const st = vec2(e.x, e.y.oneMinus());
    const radiance = (maps: SkyMaps) =>
      texture(maps.rgb, st).rgb.mul(exp2(texture(maps.m, st).r.mul(maps.logRange).add(maps.logMin))).mul(maps.norm);
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    mat.colorNode = min(mix(radiance(clear), radiance(overcast), this.overcast), vec3(12)).mul(this.skyExposure);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 1.6, 48, 24), mat);
    dome.renderOrder = -11;
    dome.frustumCulled = false;
    if (this.dome) { this.group.remove(this.dome); this.dome.geometry.dispose(); }
    this.dome = dome;
    this.group.add(dome);
    this.skyExposure.value = .55;
    this.apply();
  }

  /** Night glow sprites over each lamp and warm pools on the asphalt below. */
  attach(world: World) {
    if (this.glows) { this.group.remove(this.glows); this.glows.material.dispose(); }
    if (this.pools) { this.group.remove(this.pools); this.pools.geometry.dispose(); }
    this.glows = world.lampHeads.length ? sprites(world.lampHeads.flatMap(v => [v.x, v.y, v.z]), {
      map: this.glow, size: 4, color: '#ffcf7a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }).sprite : undefined;
    const pos: number[] = [], uv: number[] = [];
    const p = [0, 0, 0];
    for (const pool of world.lampPools) {
      // Heads 9.3 m up throw a pool about 12 m long and 10 m across.
      const corners = [[-6, -5], [6, -5], [6, 5], [-6, 5]].map(([a, l]) => world.frame.point(pool.s + a, pool.lat + l, .04, [...p]));
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...corners[k]); uv.push(k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0); }
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.pools = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({
      map: this.glow, color: '#ffbf63', transparent: true, opacity: .42, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    this.pools.renderOrder = 2;
    this.group.add(this.pools);
    if (this.glows) this.group.add(this.glows);
    this.apply();
  }

  set(course: Course, sky: Sky, force = false) {
    if (course === this.course && sky === this.sky && !force) return;
    this.course = course; this.sky = sky;
    this.night = dark(sky);
    this.rainy = wet(sky);
    const pano = PANORAMA[course];
    const tex = this.textures.get(pano.file)!;
    this.panoramaMap.value = tex;
    const mask = this.masks.get(pano.file);
    if (mask) this.panoramaMask.value = mask;
    // Put the painting's own horizon line at eye level.
    const H = (this.cylinder.geometry as THREE.CylinderGeometry).parameters.height;
    this.cylinder.position.y = 0;
    this.cylinder.userData.offset = (pano.horizon - .5) * H;
    this.apply();
  }

  private apply() {
    if (!this.course) return;
    const pano = PANORAMA[this.course];
    const night = this.night, rainy = this.rainy;
    const bg = night ? '#0a1430' : rainy ? '#7d8d99' : pano.sky;
    this.scene.background = displayColor(bg);
    const haze = night ? '#18223f' : rainy ? '#8d9ba4' : pano.haze;
    this.fog.color.set(haze);
    this.fog.near = rainy ? 60 : 180;
    this.fog.far = night ? 620 : rainy ? 520 : 1050;
    this.hazeColor.value.set(haze);
    this.hazeStrength.value = night ? .95 : rainy ? .9 : .75;
    this.panoramaTint.value.set(night ? '#3a4466' : rainy ? '#a4adb4' : '#ffffff');
    const skies = this.skies;
    const mask = this.masks.has(pano.file);
    this.maskStrength.value = skies && mask && !night ? 1 : 0;
    if (this.dome) this.dome.visible = !night;
    this.overcast.value = rainy ? 1 : 0;
    if (skies) {
      const maps = night || rainy ? skies.overcast : skies.clear;
      if (this.scene.environment !== maps.env) this.scene.environment = maps.env;
      // Turn the clear sky so its sun stands where the shadow-casting sun is.
      const turn = skies.clear.sunAzimuth - Math.atan2(this.sunDir.z, this.sunDir.x);
      this.scene.environmentRotation.set(0, maps === skies.clear ? turn : 0, 0);
      this.skyRotation.value.makeRotationY(rainy ? 0 : turn).transpose();
    }
    this.envIntensity = !skies ? (night ? .12 : rainy ? .55 : 1) : night ? .05 : rainy ? .85 : .5;
    // Cool sky fill against a warm low sun: shadowed sides read blue, lit sides gold.
    this.hemi.color.set(night ? '#4a5a86' : rainy ? '#b4c2cc' : '#a9c6e8');
    this.hemi.groundColor.set(night ? '#1a1712' : rainy ? '#4c4a44' : '#5b6b3c');
    // The sky's image-based light carries most of the fill once it has loaded.
    this.hemi.intensity = night ? .55 : !skies ? (rainy ? 1.45 : 1.15) : rainy ? .45 : .35;
    this.sun.color.set(night ? '#8fa6d6' : rainy ? '#e6e9ec' : '#ffe2b8');
    this.sun.intensity = night ? .35 : rainy ? .9 : 2.9;
    // The circuit races under floodlights.
    if (this.course === 'circuit' && night) {
      this.hemi.color.set('#cfdcf2'); this.hemi.groundColor.set('#3a3d42');
      this.hemi.intensity = 1.9;
      this.sun.color.set('#dfe8ff'); this.sun.intensity = .9;
      this.envIntensity = .16;
    }
    const pools = this.pools?.material as THREE.MeshBasicMaterial | undefined;
    pools?.color.set(this.course === 'circuit' ? '#c9d6ee' : '#ffbf63');
    if (pools) pools.opacity = this.course === 'circuit' ? .16 : .42;
    // Night and overcast light is too flat to throw a readable shadow.
    this.sun.castShadow = this.shadows && !night && !rainy;
    if (this.glows) this.glows.visible = night;
    if (this.pools) this.pools.visible = night;
    this.rain.visible = rainy;
  }

  /** Called every frame with the camera, so the backdrop, shadows and rain travel with it. */
  update(camera: THREE.Camera, dt: number, inside: boolean, speed: number) {
    const c = camera.position;
    this.cylinder.position.set(c.x, c.y + (this.cylinder.userData.offset ?? 0), c.z);
    this.dome?.position.copy(c);
    this.haze.position.set(c.x, c.y, c.z);
    // Centre the shadow square 30 m ahead of the camera, snapped to whole shadow
    // texels in light space so edges do not crawl as the camera moves.
    camera.getWorldDirection(this.look);
    this.look.y = 0;
    this.look.normalize();
    this.centre.set(c.x + this.look.x * 30, c.y - 6, c.z + this.look.z * 30);
    if (this.sun.castShadow) {
      const texel = 2 * SHADOW / this.sun.shadow.mapSize.x;
      const u = Math.round(this.centre.dot(this.axisX) / texel) * texel;
      const v = Math.round(this.centre.dot(this.axisY) / texel) * texel;
      const w = this.centre.dot(this.sunDir);
      this.centre.copy(this.axisX).multiplyScalar(u).addScaledVector(this.axisY, v).addScaledVector(this.sunDir, w);
      this.sun.target.position.copy(this.centre);
      this.sun.position.copy(this.centre).addScaledVector(this.sunDir, 200);
    }
    this.rain.visible = this.rainy && !inside;
    if (!this.rain.visible) return;
    const N = this.rainSeed.length / 3;
    const fall = 26 * dt;
    const slant = Math.min(1.4, speed * .03);
    for (let i = 0; i < N; i++) {
      let y = this.rainSeed[i * 3 + 1] - fall * (1 + (i % 5) * .08);
      if (y < -4) y += 30;
      this.rainSeed[i * 3 + 1] = y;
      const x = c.x + this.rainSeed[i * 3], z = c.z + this.rainSeed[i * 3 + 2];
      const top = c.y + y - 8;
      this.rainPos[i * 6] = x; this.rainPos[i * 6 + 1] = top; this.rainPos[i * 6 + 2] = z;
      this.rainPos[i * 6 + 3] = x - .05; this.rainPos[i * 6 + 4] = top - .9 - slant * .4; this.rainPos[i * 6 + 5] = z;
    }
    (this.rain.material as THREE.LineBasicMaterial).opacity = this.night ? .32 : .45;
    this.rain.geometry.attributes.position.needsUpdate = true;
  }
}

/**
 * A clear colour for the scene pass. The pass target holds display (sRGB) values
 * and a clear skips the per-material output transform, so store the sRGB
 * components themselves: the canvas shows exactly `css`, as it did under WebGL.
 */
export function displayColor(css: string) {
  return new THREE.Color(css).convertLinearToSRGB();
}

/**
 * Screen-facing glow quads, one instance per point. WebGPU draws points one
 * pixel wide, so `size` (world units, attenuated like PointsMaterial) is
 * applied by PointsNodeMaterial on an instanced Sprite instead.
 */
export function sprites(positions: number[] | Float32Array, params: THREE.PointsMaterialParameters) {
  const array = positions instanceof Float32Array ? positions : new Float32Array(positions);
  const attr = new THREE.InstancedBufferAttribute(array, 3);
  const material = new THREE.PointsNodeMaterial(params);
  material.positionNode = instancedBufferAttribute(attr);
  const sprite = new THREE.Sprite(material);
  sprite.count = array.length / 3;
  sprite.frustumCulled = false;
  return { sprite, attr };
}

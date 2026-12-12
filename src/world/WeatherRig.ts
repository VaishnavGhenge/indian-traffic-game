import { puddles } from './Puddles';
import * as THREE from 'three';
import type { IndianHighwayWorld } from './IndianHighwayWorld';

export type Weather = 'day' | 'sunset' | 'rain';

// The sky is camera-relative so its geometry never cuts across the road.
export class WeatherRig {
  private sky = new THREE.Mesh(new THREE.SphereGeometry(440, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { night: { value: 0 } },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform float night;
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * vec3(.1031,.103,.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y)*q.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main() {
        vec3 d = normalize(ray);
        float h = pow(clamp(d.y,0.,1.),.55);
        float sun = max(0.,dot(d,normalize(vec3(.115,.112,-1.))));
        vec3 dusk = mix(vec3(1.7,.47,.15),vec3(.07,.055,.23),smoothstep(.0,.85,h));
        dusk += vec3(1.,.49,.15)*(pow(sun,25.)*.9 + pow(sun,560.)*2. + smoothstep(.99968,.99979,sun)*12.);
        vec3 storm = mix(vec3(.056,.096,.165),vec3(.003,.006,.021),h);
        vec2 p = d.xz / max(.045,d.y) * vec2(.52,1.6);
        float cover = noise(p)*.52 + noise(p*2.1)*.26 + noise(p*4.5)*.15 + noise(p*10.)*.07;
        float cloud = smoothstep(.42,.78,cover)*smoothstep(.035,.21,d.y);
        vec3 rim = mix(vec3(1.65,.68,.29),vec3(.23,.11,.23),smoothstep(.46,.74,cover));
        dusk = mix(dusk, rim + vec3(.55,.19,.06)*pow(sun,11.),cloud*.83);
        storm *= 1.2-cloud*.65;
        gl_FragColor = vec4(mix(dusk,storm,night),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  private headlight = new THREE.SpotLight(0xfff2db, 0, 82, 0.48, 0.74, 1.65);
  private lamps = Array.from({length: 2}, () => new THREE.PointLight(0xffba68, 0, 34, 1.65));
  private streaks: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private rain = new Float32Array(1450 * 6);
  private pools = new THREE.Group();
  private mode: Weather = 'day';

  constructor(private scene: THREE.Scene, private world: IndianHighwayWorld) {
    this.sky.layers.enable(2);
    scene.add(this.sky, this.headlight, this.headlight.target, ...this.lamps);
    const geo = new THREE.BufferGeometry();
    for (let i = 0; i < this.rain.length; i += 6) {
      this.rain[i] = Math.random() * 36 - 18;
      this.rain[i+1] = Math.random() * 18 - 5;
      this.rain[i+2] = Math.random() * 42 - 42;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.rain, 3).setUsage(THREE.DynamicDrawUsage));
    this.streaks = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: 0xb2d5ff, opacity: 0.27, transparent: true, depthWrite: false, fog: false,
    }));
    this.streaks.frustumCulled = false;
    scene.add(this.streaks, this.pools);
    const water = new THREE.MeshStandardMaterial({
      color: 0x324760, transparent: true, opacity: .62, roughness: .08, depthWrite: false,
    });
    const outline = new THREE.Shape();
    for (let i=0;i<56;i++){
      const a=i*Math.PI/28;
      const r=.89+.09*Math.cos(5*a)+.07*Math.sin(8*a)+.042*Math.sin(17*a);
      const x=r*Math.cos(a), y=r*Math.sin(a);
      if(i) outline.lineTo(x,y); else outline.moveTo(x,y);
    }
    const shape = new THREE.ShapeGeometry(outline).rotateX(-Math.PI/2);
    for (const pool of puddles) {
      const plane = new THREE.Mesh(shape,water);
      const road = world.road.sampleAtS(pool.s);
      world.road.getWorldPosition(pool.s,pool.lateral,.014,plane.position);
      plane.rotation.set(road.pitch,road.yaw,0,'YXZ');
      plane.scale.set(.62 + pool.s%7*.06,1,1.25 + pool.s%9*.11);
      this.pools.add(plane);
    }
  }

  set(mode: Weather): void {
    this.mode = mode;
    const night = mode === 'rain';
    const day = mode === 'day';
    this.sky.visible = !day;
    this.sky.renderOrder = 100;
    this.sky.material.uniforms.night.value = Number(night);
    this.pools.visible = night;
    this.streaks.visible = night;
    this.scene.fog = new THREE.FogExp2(night ? 0x344865 : day ? 0xd4d3ca : 0xffac76, night ? .009 : day ? .0031 : .004);
    this.scene.environmentIntensity = night ? .14 : day ? .85 : .55;
    this.world.setWeather(mode);
    for (const lamp of this.lamps) lamp.intensity = night ? 155 : 0;
  }

  update(camera: THREE.Camera, s: number, lateral: number, heading: number, speed: number, dipper: boolean, dt: number, lights: boolean): void {
    this.sky.position.copy(camera.position);
    const wet = this.mode === 'rain';
    this.headlight.intensity = dipper ? 1900 : !lights ? 0 : wet ? 980 : 320;
    if (this.headlight.intensity) {
      this.world.road.getWorldPosition(s + 1.9, lateral, .85, this.headlight.position);
      this.world.road.getWorldPosition(s + 23, lateral + 16 * Math.sin(heading), .08, this.headlight.target.position);
    }
    if (!wet) return;
    const anchor = Math.floor((s - 40) / 52) * 52 + 40;
    this.lamps.forEach((light, i) => this.world.road.getWorldPosition(anchor + i * 52, -2, 8.6, light.position));
    this.streaks.position.copy(camera.position);
    const r = this.rain;
    for (let i = 0; i < r.length; i += 6) {
      r[i+1] -= dt * 20;
      r[i+2] += dt * speed;
      if (r[i+1] < -5) r[i+1] += 18;
      if (r[i+2] > 0) r[i+2] -= 42;
      r[i+3] = r[i] + .048;
      r[i+4] = r[i+1] + .33;
      r[i+5] = r[i+2] - speed * .014;
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;
  }
}

import * as THREE from 'three';
import type { TDPlayer } from './TopDownSim';

function panel(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return { texture, ctx: canvas.getContext('2d')! };
}

// A separate close-focus pass keeps the dashboard sharp with a long highway draw distance.
export class Cockpit {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 8);
  private rear = new THREE.PerspectiveCamera(29, 3.8, .25, 500);
  private mirror = new THREE.WebGLRenderTarget(456, 120);
  private lastMirror = -Infinity;
  private wheel = new THREE.Group();
  private dash = new THREE.Group();
  private dials = panel(768, 256);
  private glass = panel(1024, 512);
  private windscreen: THREE.Mesh;
  private rearFrame = new THREE.Group();
  private sweep = 0;
  get wiperPhase(): number { return this.sweep; }
  private lastDial = '';

  constructor() {
    this.camera.position.z = 4;
    const black = new THREE.MeshStandardMaterial({ color: 0x171c24, roughness: .72 });
    const silver = new THREE.MeshStandardMaterial({ color: 0xa1acb7, metalness: .42 });
    const plane = (map: THREE.Texture, w: number, h: number) => new THREE.Mesh(
      new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({map, transparent: true, toneMapped: false}));
    const box = (parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, .06), mat);
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };
    const light = new THREE.DirectionalLight(0xffeed9, 2.8);
    light.position.set(-3, 6, 3);
    this.scene.add(this.dash, this.rearFrame, light, new THREE.HemisphereLight(0xb7d8ff, 0x646982, 1.7));
    this.windscreen = plane(this.glass.texture, 2, 2);
    this.windscreen.position.z = -1;
    this.scene.add(this.windscreen);
    box(this.dash, black, 10, .68, 0, -.97, 0).rotation.x = .3;
    box(this.dash, silver, 10, .015, 0, -.79, .13);
    for (const side of [-1,1]) {
      box(this.dash, black, .48, .145, side * .93, -.73, .14);
      for (let j = 0; j < 5; j++) box(this.dash, silver, .43, .005, side * .93, -.78 + j * .025, .17);
    }
    const binnacle = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 18), black);
    binnacle.scale.set(.61, .34, .16);
    binnacle.position.set(0, -.8, .17);
    this.dash.add(binnacle);
    const cluster = plane(this.dials.texture, .94, .313);
    cluster.position.set(0, -.667, .35);
    this.dash.add(cluster);
    this.dash.add(this.wheel);
    this.wheel.position.set(0, -1.08, .5);
    this.wheel.scale.setScalar(1.12);
    this.wheel.add(new THREE.Mesh(new THREE.TorusGeometry(.64, .055, 16, 80), black));
    const stitch = new THREE.Mesh(new THREE.TorusGeometry(.64, .058, 12, 10, .064),
      new THREE.MeshBasicMaterial({color: 0xf69b45}));
    stitch.rotation.z = Math.PI / 2 - .032;
    this.wheel.add(stitch);
    for (const side of [-1,1]) {
      box(this.wheel, silver, .46, .07, side * .4, .09, .01).rotation.z = side * .25;
      box(this.wheel, black, .42, .065, side * .4, .11, .04).rotation.z = side * .25;
    }
    const hub = new THREE.Mesh(new THREE.SphereGeometry(.255, 30, 16), black);
    hub.scale.set(1, .85, .48);
    this.wheel.add(hub);
    box(this.rearFrame, black, .89, .26, 0, 0, 0);
    const rearGlass = plane(this.mirror.texture, .84, .221);
    rearGlass.rotation.y = Math.PI;
    rearGlass.material.side = THREE.DoubleSide;
    rearGlass.position.z = .05;
    rearGlass.material.toneMapped = true;
    this.rearFrame.add(rearGlass);
  }

  private instruments(p: TDPlayer, signal: number, lights: boolean): void {
    const kmh = Math.round(Math.abs(p.vLong) * 3.6);
    const key = [kmh, p.reverse ? 'R' : p.gear, Math.round(p.rpmNorm * 100),signal,lights,p.dipperOn].join('/');
    if (key === this.lastDial) return;
    this.lastDial = key;
    const c = this.dials.ctx;
    c.clearRect(0,0,768,256);
    c.textAlign = 'center';
    c.fillStyle = '#080e16';
    c.beginPath(); c.roundRect(10, 48, 748, 180, 72); c.fill();
    for (const x of [169,599]) {
      c.save();
      c.translate(x,128);
      c.fillStyle = '#08101b';
      c.strokeStyle = '#8297a9';
      c.lineWidth = 5;
      c.beginPath(); c.arc(0,0,118,0,Math.PI*2); c.fill(); c.stroke();
      for (let i=0;i<=40;i++) {
        c.save(); c.rotate(-2.26 + i * 4.52 / 40);
        c.fillStyle = i>33 ? '#ff6140' : '#d4edff';
        c.fillRect(-1.7,-109,3.4,i%5 ? 8 : 18);
        if (!(i%5)) {
          c.translate(0,-75); c.rotate(2.26 - i * 4.52 / 40);
          c.font = 'bold 19px system-ui';
          c.fillText(String(x < 384 ? i/5 : i*5),0,7);
        }
        c.restore();
      }
      c.font='bold 14px system-ui'; c.fillStyle='#96b3c8';
      c.fillText(x < 384 ? '×1000 RPM' : 'KM/H',0,60);
      c.rotate(-2.26 + Math.min(1,x < 384 ? p.rpmNorm : kmh/200) * 4.52);
      c.fillStyle='#ff552f'; c.fillRect(-3,-102,6,121); c.restore();
    }
    c.fillStyle='#ffffff'; c.font='bold 78px system-ui'; c.fillText(String(kmh),384,140);
    c.fillStyle='#8eccfa'; c.font='bold 21px system-ui'; c.fillText('KM/H',384,171);
    c.fillStyle='#ffb967'; c.fillText(p.reverse ? 'R' : 'D' + p.gear,384,209);
    c.font='bold 32px system-ui';
    c.fillStyle='#51ed95';
    if(signal) c.fillText(signal<0?'◀':'▶',384+signal*69,84);
    if(lights||p.dipperOn){
      c.fillStyle=p.dipperOn?'#7ac2ff':'#70ecad';
      c.font='bold 16px system-ui';
      c.fillText(p.dipperOn?'HIGH':'LOW',384,65);
    }
    this.dials.texture.needsUpdate = true;
  }

  private wipe(dt: number): void {
    const c = this.glass.ctx;
    const previous = this.sweep;
    this.sweep += dt * 5;
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = 'rgba(0,0,0,.045)'; c.fillRect(0,0,1024,512);
    c.globalCompositeOperation = 'source-over';
    for (let i=0;i<dt*510;i++) {
      const x=Math.random()*1024,y=Math.random()*512,r=Math.random()*2.3+.5;
      c.fillStyle='rgba(1,12,28,.35)'; c.beginPath(); c.ellipse(x,y,r,r*1.4,0,0,7); c.fill();
      c.fillStyle='rgba(222,247,255,.6)'; c.fillRect(x-r*.5,y+r*.4,r,1);
    }
    const angle = (t:number) => -1.19 + (1-Math.cos(t))*.85;
    for (const x of [410,920]) {
      c.save(); c.translate(x,413);
      c.globalCompositeOperation='destination-out';
      c.beginPath(); c.moveTo(0,0);
      c.arc(0,0,401,Math.min(angle(previous),angle(this.sweep))-1.6,Math.max(angle(previous),angle(this.sweep))-1.54);
      c.fillStyle='black'; c.fill();
      c.globalCompositeOperation='source-over';
      c.rotate(angle(this.sweep));
      c.fillStyle='#121820'; c.fillRect(-3,-285,6,285);
      c.fillStyle='#060a0e'; c.fillRect(-6,-399,12,243);
      c.restore();
    }
    this.glass.texture.needsUpdate=true;
  }

  render(gl: THREE.WebGLRenderer, world: THREE.Scene, view: THREE.PerspectiveCamera,
         p: TDPlayer, now: number, dt: number, wet: boolean, signal: number, lights: boolean, detail: number): void {
    const aspect = view.aspect;
    this.camera.left = -aspect;
    this.camera.right = aspect;
    this.camera.updateProjectionMatrix();
    this.dash.scale.setScalar(Math.min(1,aspect*1.42));
    // Lift the instrument cluster above the two thumb banks on portrait phones.
    const portrait = aspect < 1 && document.body.classList.contains('touch-active');
    const lift = portrait ? (window.innerHeight < 680 ? .43 : .35) : 0;
    this.dash.position.y = this.dash.scale.x - 1 + lift + p.bodyPitch*.015;
    this.wheel.rotation.z = -p.steeringAngle * 9 - p.steerCmd * .22;
    this.instruments(p, signal, lights);
    this.windscreen.visible = wet;
    if (wet) {
      this.windscreen.scale.x = aspect;
      this.wipe(dt);
    }
    this.rearFrame.position.set(-aspect*.62,window.innerHeight < 440 ? .35 : .55,0);
    this.rearFrame.scale.setScalar(Math.min(.86,aspect*.74));
    if (now - this.lastMirror > (detail < 100 ? 130 : 80)) {
      this.lastMirror = now;
      this.rear.position.copy(view.position);
      this.rear.quaternion.copy(view.quaternion);
      this.rear.rotateY(Math.PI);
      this.rear.rotateX(-.1);
      gl.setRenderTarget(this.mirror);
      gl.render(world,this.rear);
      gl.setRenderTarget(null);
    }
    gl.autoClear = false;
    gl.clearDepth();
    gl.render(this.scene,this.camera);
    gl.autoClear = true;
  }
}

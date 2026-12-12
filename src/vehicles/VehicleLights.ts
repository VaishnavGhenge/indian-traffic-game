import * as THREE from 'three';

// Lamp centres in metres after scale and orientation normalization.
// Zero spacing denotes a single central lamp.
type Mounts = [frontX:number, frontY:number, rearX:number, rearY:number];
export const mounts: Record<string, Mounts> = {
  'suzuki-swift': [.65,.78,.64,.88],
  'tata-nano': [.48,.88,.62,.91],
  'toyota-fortuner': [.72,1.04,.72,1.18],
  'hyundai-creta': [.66,.72,.66,.86],
  'hyundai-i20': [.64,.59,.56,.81],
  'bajaj-pulsar': [0,.99,0,1.01],
  'indian-scooter': [0,1.04,0,.62],
  'auto-rickshaw': [0,.54,.37,.67],
  'tata-truck': [.69,.79,.65,.92],
  'tata-truck-wb': [.78,.76,.74,.93],
  'tata-signa': [.97,.56,.87,.72],
  'cement-mixer': [.75,.89,.89,.52],
  'city-bus': [.92,.95,.81,.74],
  cybertruck: [.67,1.1,.72,1.4],
};

type Direction = -1 | 0 | 1;
const lensPlane = new THREE.PlaneGeometry(1,1);
const lenses = new Map<number, THREE.MeshBasicMaterial>();
function lens(color: number) {
  const cached = lenses.get(color);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const glow = ctx.createRadialGradient(32,32,0,32,32,32);
  glow.addColorStop(0,'#fff');
  glow.addColorStop(.2,'#fffffff0');
  glow.addColorStop(.38,'#ffffff42');
  glow.addColorStop(1,'#ffffff00');
  ctx.fillStyle = glow;
  ctx.fillRect(0,0,64,64);
  const mat = new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas), color,
    transparent:true, depthWrite:false, toneMapped:false});
  lenses.set(color,mat);
  return mat;
}

const positions = new Map<string, THREE.Vector3>();
// Probe the actual shell once per model. The lamps ride with the sprung body.
export function fitLights(key: string, body: THREE.Group, length: number,
  bulbs: THREE.MeshStandardMaterial[], brakes: THREE.MeshStandardMaterial[]) {
  const [fx,fy,rx,ry] = mounts[key];
  const rig = new THREE.Group();
  rig.name = 'vehicle-lights';
  const front: THREE.Mesh[] = [], rear: THREE.Mesh[] = [], reverse: THREE.Mesh[] = [];
  const left: THREE.Mesh[] = [], right: THREE.Mesh[] = [];
  const ray = new THREE.Raycaster();
  function add(list: THREE.Mesh[], color: number, x:number, y:number, end:number, width:number) {
    const id = [key,x,y,end].join('/');
    let mount = positions.get(id);
    if (!mount) {
      ray.set(new THREE.Vector3(x,y,end*(length/2+.3)),new THREE.Vector3(0,0,-end));
      const hit = ray.intersectObject(body,true)[0];
      mount = new THREE.Vector3(x,y,(hit?.point.z ?? end*length/2) + end*.025);
      positions.set(id,mount);
    }
    const lamp = new THREE.Mesh(lensPlane, lens(color));
    if (end === -1) lamp.rotation.y = Math.PI;
    lamp.position.copy(mount);
    lamp.scale.set(width,width*.65,1);
    rig.add(lamp);
    lamp.name = list === left ? 'left' : list === right ? 'right' :
      list === reverse ? 'reverse' : list === front ? 'front' : 'tail';
    list.push(lamp);
  }
  for (const side of [-1,1]) {
    if (fx || side === 1) add(front,0xfff4cf,side*fx,fy,-1,.68);
    if (rx || side === 1) add(rear,0xff2516,side*rx,ry,1,.52);
    if (rx) add(reverse,0xf2f9ff,side*(rx-.1),ry-.065,1,.34);
    const signals = side < 0 ? left : right;
    add(signals,0xff9c00,side*(fx ? fx+.072 : .14),fy-.055,-1,.46);
    add(signals,0xff9c00,side*(rx ? rx+.072 : .14),ry-.065,1,.46);
  }
  body.add(rig);
  let last = -1;
  const update = (running:boolean, high:boolean, braking:boolean, backing:boolean, turn:Direction) => {
    const mask = Number(running) | Number(high) << 1 | Number(braking) << 2 |
      Number(backing) << 3 | (turn + 1) << 4;
    if (mask === last) return;
    last = mask;
    for (const mat of bulbs) mat.emissiveIntensity = high ? 4 : running ? 1.45 : 0;
    for (const mat of brakes) mat.emissiveIntensity = braking ? 3.2 : running ? .55 : .04;
    for (const lamp of front) {
      lamp.visible = running || high;
      lamp.scale.set(high ? 1.18 : .68,high ? .78 : .42,1);
    }
    for (const lamp of rear) {
      lamp.visible = braking || running;
      lamp.scale.set(braking ? .66 : .34,braking ? .38 : .2,1);
    }
    for (const lamp of reverse) lamp.visible = backing;
    for (const lamp of left) lamp.visible = turn === -1;
    for (const lamp of right) lamp.visible = turn === 1;
  };
  update(false, false, false, false, 0);
  return update;
}

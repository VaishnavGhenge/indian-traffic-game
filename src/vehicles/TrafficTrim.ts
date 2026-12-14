import { commuter } from '../world/Commuter';
import * as T from 'three';
import type { VehicleInstance } from './VehicleLibrary';
import type { TDAgent } from '../topdown/TopDownSim';

const materials = new Map<string, T.MeshStandardMaterial>();
const box = new T.BoxGeometry();
const seat = new T.SphereGeometry(0.5, 12, 10);

function finish(color: number, text = '') {
  const id = color + '/' + text;
  let mat = materials.get(id);
  if (mat) return mat;
  mat = new T.MeshStandardMaterial({ color, roughness: 0.47 });
  if (text) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 100;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#131a22';
    ctx.fillRect(0, 0, 512, 100);
    ctx.fillStyle = '#ffba34';
    ctx.textAlign = 'center';
    ctx.font = 'bold 73px monospace';
    ctx.fillText(text, 256, 76, 486);
    const map = new T.CanvasTexture(c);
    map.colorSpace = T.SRGBColorSpace;
    mat.map = mat.emissiveMap = map;
    mat.emissive.setHex(0xffffff);
    mat.emissiveIntensity = 1.13;
  }
  materials.set(id, mat);
  return mat;
}

// Applied once when a vehicle enters the visual pool. Accessories stay within
// its existing footprint and follow the body through suspension and LOD changes.
export function dressTraffic(instance: VehicleInstance, agent: TDAgent, person?: T.Group | null) {
  const body = instance.bodyGroup;
  const block = (
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    text = '',
  ) => {
    const mesh = new T.Mesh(box, finish(color, text));
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    body.add(mesh);
    return mesh;
  };
  if (agent.kind === 'shivneri_bus' || agent.kind === 'pmpml_bus') {
    const coach = agent.kind === 'shivneri_bus';
    const dest = coach ? 'CITY EXPRESS' : agent.id % 2 ? '115  MARKET' : '43  STADIUM';
    for (const side of [-1, 1]) {
      block(coach ? 0x135f9d : 0xffda67, 1.242 * side, 1.171, 0, 0.025, 0.148, 10.42);
      const board = block(0xffffff, 0, coach ? 2.27 : 2.25, 5.604 * side, 1.58, 0.309, 0.035, dest);
      if (side < 0) board.rotation.y = Math.PI;
    }
    block(0x84939d, 0, 2.77, 0.22, 1.72, 0.186, 4.28);
    for (const z of [-1, 0, 1]) block(0x233340, 0, 2.875, z, 1.11, 0.024, 0.45);
  } else if (agent.kind === 'swift' && agent.id % 3 === 0) {
    block(0xffbd31, 0, 1.561, 0.04, 0.375, 0.119, 0.233);
    block(0xffffff, 0, 1.569, 0.161, 0.315, 0.085, 0.015, 'TAXI');
  } else if (agent.kind === 'splendor' || (agent.kind === 'activa' && agent.id % 3 === 0)) {
    const y = agent.kind === 'activa' ? 1.003 : 1.134;
    block(0xb82d1a, 0, y, 0.631, 0.481, 0.392, 0.387);
    block(0x2d3039, 0, y + 0.2, 0.631, 0.489, 0.042, 0.404);
    block(0xffe4ae, 0, y, 0.831, 0.451, 0.067, 0.012);
  } else if (agent.kind === 'auto') {
    if (person) {
      const driver = commuter(person, agent.id + 1, true, true).root;
      driver.position.set(0, 0.721, -0.216);
      instance.interiorMeshes.push(driver);
      body.add(driver);
    }
    if (agent.id % 3 === 0) return;
    if (person) {
      const passenger = commuter(person, agent.id, true).root;
      passenger.position.set(-0.247, 0.849, 0.679);
      instance.interiorMeshes.push(passenger);
      body.add(passenger);
      instance.root.userData.passenger = passenger;
      return;
    }
    const passenger = new T.Group();
    passenger.position.set(-0.263, 0.77, 0.676);
    for (const [x, y, z, w, h, d, c] of [
      [0, 0.264, 0, 0.43, 0.634, 0.307, 0x128591],
      [0, 0.634, -0.04, 0.225, 0.29, 0.24, 0x985438],
      [0, 0.724, -0.021, 0.242, 0.161, 0.256, 0x231d1c],
      [-0.168, 0.227, -0.1, 0.126, 0.429, 0.17, 0x0c7689],
      [0.168, 0.227, -0.1, 0.126, 0.429, 0.17, 0x0c7689],
    ]) {
      const m = new T.Mesh(seat, finish(c));
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      passenger.add(m);
    }
    block(0x233549, -0.263, 0.809, 0.44, 0.356, 0.141, 0.43);
    for (const x of [-0.35, -0.175]) block(0x233549, x, 0.6, 0.254, 0.127, 0.442, 0.148);
    body.add(passenger);
    instance.root.userData.passenger = passenger;
  }
}

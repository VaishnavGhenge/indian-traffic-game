import { PavementCrowd } from './Commuter';
import { Frontages } from './Facades';
import * as T from 'three';
import type { RoadCurve } from './RoadCurve';
import { buildLocalVehicle } from '../vehicles/LocalVehicles';

const districts = [
  4, 154, 220, 259, 383, 490, 814, 941, 1081, 1127, 1190, 1285, 1622, 1888, 1934, 2100, 2186, 2280, 2428,
  2583, 2652, 2825, 2920, 2962, 3016, 3077, 3150, 3180, 3210, 3255,
];
const stores = [
  ['अमृततुल्य चहा', 'CHAI  •  POHA', '#aa311b'],
  ['बालाजी मेडिकल', 'PHARMACY   +', '#057464'],
  ['सह्याद्री टायर्स', 'TYRES  &  SERVICE', '#14385c'],
  ['श्री गणेश भेळ', 'BHEL  •  MISAL', '#ca5523'],
  ['पुणे बेकरी', 'BAKERY  &  CAFE', '#582837'],
  ['कृष्णा फळे', 'FRESH FRUIT', '#367841'],
  ['राज मोटर्स', 'AUTO WORKS', '#164c82'],
  ['माऊली नाश्ता', 'VADA PAV', '#a31936'],
  ['इंधन केंद्र', 'PETROL   •   DIESEL', '#006675'],
];
export function nearShops(s: number) {
  return districts.some((d) => Math.abs(d - s) < 15);
}

function fascia(index: number) {
  const [name, sub, color] = stores[index];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#ffcc57';
  ctx.fillRect(0, 119, 512, 9);
  ctx.fillStyle = 'white';
  ctx.textAlign = 'center';
  ctx.font = '700 67px "Noto Sans Devanagari", sans-serif';
  ctx.fillText(name, 256, 71, 473);
  ctx.font = 'bold 25px Arial';
  ctx.fillText(sub, 256, 106);
  const map = new T.CanvasTexture(canvas);
  map.anisotropy = 4;
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.24 });
}

const cube = new T.BoxGeometry(),
  trunk = new T.CylinderGeometry(0.63, 1, 1, 7);
// Ragged cutout crowns with sunlit leaves and gaps between branches.
function makeCanopy() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  let seed = 774;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 650; i++) {
    const x = rand() * 512,
      y = rand() * 512;
    const shade = 0.55 + rand() * 0.75;
    for (let j = 0; j < 37; j++) {
      const a = rand() * Math.PI * 2,
        r = rand() * 30;
      const v = Math.floor((110 + rand() * 112) * shade);
      ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      ctx.beginPath();
      ctx.ellipse(
        x + Math.cos(a) * r,
        y + Math.sin(a) * r,
        3 + rand() * 6,
        1 + rand() * 3,
        a,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  const map = new T.CanvasTexture(canvas);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.repeat.set(2, 1);
  const g = new T.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const h = 0.97 + 0.17 * Math.sin(x * 32 + y * 61 + z * 44);
    pos.setXYZ(i, x * h, y * h, z * h);
  }
  return {
    g,
    mat: new T.MeshStandardMaterial({ map, alphaTest: 0.45, roughness: 0.95, side: T.DoubleSide }),
  };
}

const matte = new T.MeshStandardMaterial({ roughness: 0.86 });

const pane = new T.PlaneGeometry();
const stone = 0xede2c8,
  iron = 0x333b40,
  glass = 0x294351,
  ochre = 0xf0af40;
type Piece = [T.Matrix4, T.Color];

// One instanced draw per type in each visible block.
class Batch {
  pieces: Piece[] = [];
  dummy = new T.Object3D();
  add(c: number, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0) {
    const obj = this.dummy;
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.rotation.set(angle, 0, 0);
    obj.updateMatrix();
    this.pieces.push([obj.matrix.clone(), new T.Color(c)]);
  }
  bake(parent: T.Group, geo: T.BufferGeometry, material = matte) {
    const mesh = new T.InstancedMesh(geo, material, this.pieces.length);
    this.pieces.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
}

export class Streetscape {
  private frontage: Frontages;
  private walls: T.MeshStandardMaterial;
  crowd?: PavementCrowd;
  private crown = makeCanopy();
  private signs = stores.map((_, i) => fascia(i));
  private blocks: { s: number; group: T.Group; parked: T.Group; walkers: T.InstancedMesh; count: number }[] =
    [];
  private planting: { s: number; group: T.Group }[] = [];
  private pose = new T.Object3D();
  private seed = 2027;
  private random = () => (this.seed = (this.seed * 16807) % 2147483647) / 2147483647;
  constructor(
    private scene: T.Scene,
    private road: RoadCurve,
    atlas: T.Texture,
    concrete: T.Texture,
  ) {
    this.frontage = new Frontages(atlas);
    const plaster = concrete.clone();
    plaster.repeat.set(2, 2);
    plaster.needsUpdate = true;
    this.walls = new T.MeshStandardMaterial({ map: plaster, roughness: 0.89, color: 0xffffff });
    this.landmarks();
    const vehicles = ['indian-scooter', 'auto-rickshaw'].map((key) => buildLocalVehicle(key));
    vehicles[0].traverse((node) => {
      if (node instanceof T.Mesh && node.material.name === 'body_paint') node.material.color.setHex(0xa43428);
    });
    districts.forEach((s, i) => this.shopRow(s, i, vehicles[i % 2]));
    for (let start = 0; start < 3200; start += 80) this.plant(start);
  }
  setNight(night: boolean) {
    this.frontage.setNight(night);
    for (const material of this.signs) material.emissiveIntensity = night ? 1.3 : 0.24;
  }
  private shopRow(s: number, index: number, vehicle: T.Group) {
    const group = new T.Group();
    group.name = 'Pune frontage ' + s;
    group.position.copy(this.road.getWorldPosition(s, -29, -0.05));
    group.rotation.y = this.road.sampleAtS(s).yaw + Math.PI / 2;
    this.scene.add(group);
    const boxes = new Batch(),
      b = boxes.add.bind(boxes);
    b(0xb6ab97, 0, -0.29, 0.45, 23, 0.88, 10.3);
    function board(mat: T.Material, x: number, y: number, z: number, w: number, h: number, angle = 0) {
      const mesh = new T.Mesh(pane, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = angle;
      mesh.receiveShadow = true;
      mesh.scale.set(w, h, 1);
      group.add(mesh);
    }
    const fuel = [383, 941, 1934, 2583].includes(s);
    if (fuel) {
      b(stone, 0, 5.43, 0, 19, 0.65, 8.4);
      b(0x007461, 0, 5.72, 0, 19.1, 0.35, 8.5);
      b(ochre, 0, 5.09, 0, 19.11, 0.1, 8.51);
      for (const x of [-6, 0, 6]) {
        b(iron, x, 0.28, 0, 2, 0.33, 4);
        b(stone, x, 2.71, -0.9, 0.56, 5.4, 0.55);
        b(0x076055, x, 1.18, 0.5, 1.1, 1.78, 0.73);
        b(stone, x, 1.76, 0.5, 1.12, 0.77, 0.76);
        b(iron, x, 1.78, 0.892, 0.88, 0.41, 0.06);
        for (const side of [-1, 1]) b(iron, x + side * 0.6, 1.17, 0.64, 0.09, 1.46, 0.14);
      }
      board(this.signs[8], -9.56, 5.53, 0, 5, 0.92, -Math.PI / 2);
      board(this.signs[8], 0, 5.52, 4.27, 5, 0.95);
    } else {
      const floors = 1 + ((index * 7) % 4);
      const facade = [0xdec19e, 0xd7d3c8, 0xd89771, 0xd3b374, 0xb6c7c1][index % 5];
      b(facade, 0, 2.2 + floors * 1.5, -1.21, 20.6, 4.4 + floors * 3, 5.6);
      b(stone, 0, 4.46 + floors * 3, -1.2, 21, 0.28, 6.2);
      b(iron, 5, 5.35 + floors * 3, -1.2, 2.2, 1.8, 1.8);
      for (let j = 0; j < 3; j++) {
        const x = (j - 1) * 6.8,
          k = (index * 3 + j) % 8;
        const trim = [0xad4021, 0x0f8169, 0x25579e, 0xcf6725, 0x8f4445, 0x649644, 0x1560a1, 0xbd2844][k];
        b(iron, x, 1.74, 1.64, 6.34, 3.17, 0.22);
        if (k !== 2 && k !== 6)
          board(this.frontage.shops[k === 0 || k === 3 ? 1 : 0], x, 1.746, 1.77, 6.25, 3.12);
        for (const side of [-1, 1]) b(iron, x + side * 3.13, 1.7, 1.89, 0.11, 3.12, 0.22);
        b(stone, x, 3.98, 1.79, 6.73, 1.31, 0.28);
        board(this.signs[k], x, 3.98, 1.94, 6.64, 1.25);
        for (let n = 0; n < 14; n++) {
          const c = n % 2 ? trim : stone;
          b(c, x + (n - 6.5) * 0.47, 3.08, 2.47, 0.47, 0.088, 1.7, 0.27);
          b(c, x + (n - 6.5) * 0.47, 2.76, 3.277, 0.47, 0.25, 0.066);
        }
        if (k === 2 || k === 6) {
          for (let t = 0; t < 16; t++) b(0x829092, x, 0.32 + t * 0.158, 1.943, 5.72, 0.144, 0.11);
        } else {
          // Low, projecting plinth and steel trim in front of each shop.
          b(0x706759, x, 0.23, 2.11, 6.1, 0.16, 1.0);
          b(0xb5aba1, x, 0.327, 2.56, 6.1, 0.045, 0.102);
        }
        for (let f = 0; f < floors; f++) {
          const y = 6.07 + 3 * f;
          board(this.frontage.flats[((index + j) % 2) * 4 + ((f + j) % 4)], x, y + 0.04, 1.607, 6.73, 2.99);
          b(stone, x + 3.26, y, 1.91, 0.19, 3, 0.68);
          b(stone, x, y - 1.08, 2.05, 6.72, 0.22, 1.44);
          b(iron, x, y - 0.06, 2.74, 6.64, 0.07, 0.06);
          for (let n = -5; n <= 5; n++) b(iron, x + n * 0.61, y - 0.54, 2.74, 0.046, 0.95, 0.055);
          b(stone, x + 2.69, y + 0.39, 1.93, 0.85, 0.69, 0.54);
          b(iron, x + 2.69, y + 0.39, 2.213, 0.58, 0.5, 0.04);
          b(iron, x + 3.02, y, 1.69, 0.065, 3, 0.065);
        }
      }
      // Projecting sign readable along the direction of travel.
      b(iron, -10.21, 4.52, 2.66, 0.21, 1.31, 4.08);
      board(this.signs[(index * 3) % 8], -10.327, 4.52, 2.66, 4, 1.26, -Math.PI / 2);
      for (let f = 0; f < floors; f++) {
        for (const side of [-1, 1])
          board(
            this.frontage.flats[4 + ((f + index) % 4)],
            side * 10.32,
            5.98 + f * 3,
            -1.21,
            5.59,
            3,
            (side * Math.PI) / 2,
          );
      }
    }
    boxes.bake(group, cube, this.walls).castShadow = true;
    group.traverse((o) => o.layers.enable(2));
    const parked = vehicle.clone();
    parked.position.set(-6.6, 0.16, 4.12);
    parked.rotation.y = -1.35;
    group.add(parked);
    const count = 2 + (index % 3);
    const walkers = new T.InstancedMesh(new T.CapsuleGeometry(0.5, 1, 3, 7), matte, count * 9);
    walkers.frustumCulled = false;
    walkers.castShadow = true;
    const palette = [0xecac42, 0x50889a, 0xcd443e, 0xdee6d3, 0x704b98];
    for (let i = 0; i < count; i++) {
      for (let part = 0; part < 9; part++)
        walkers.setColorAt(
          i * 9 + part,
          new T.Color(
            part === 0
              ? palette[(i + index) % 5]
              : part === 1
                ? 0x814d36
                : part < 4 || part >= 6
                  ? 0x232733
                  : 0x9d6340,
          ),
        );
    }
    group.add(walkers);
    this.blocks.push({ s, group, parked, walkers, count });
  }
  // Visual landmarks based on the corridor photographs. Distances are
  // compressed to suit the existing game route, with all supports off-road.
  private landmarks() {
    const landmark = (s: number) => {
      const group = new T.Group();
      group.position.copy(this.road.getWorldPosition(s, 0));
      group.rotation.y = this.road.sampleAtS(s).yaw;
      this.scene.add(group);
      return group;
    };
    const bridge = landmark(81),
      steelwork = new Batch(),
      beam = steelwork.add.bind(steelwork);
    const cream = 0xe4e2d8;
    beam(0x868480, 0, 7.21, 0, 60, 0.51, 3.75);
    for (const side of [-1, 1]) {
      const z = side * 1.69;
      beam(cream, 0, 10.91, z, 60, 0.225, 0.265);
      beam(cream, 0, 7.65, z, 60, 0.22, 0.28);
      for (let t = 0; t < 20; t++) {
        const x = -28.5 + t * 3;
        beam(cream, x, 9.27, z, 0.193, 4.43, 0.18);
        // Diagonal bracing in the plane of the truss.
        steelwork.pieces[steelwork.pieces.length - 1][0].compose(
          new T.Vector3(x, 9.27, z),
          new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), t % 2 ? 0.75 : -0.75),
          new T.Vector3(0.185, 4.45, 0.2),
        );
        if (t % 2 === 0) beam(cream, x - 1.5, 9.27, z, 0.15, 3.2, 0.18);
      }
      for (let j = 0; j < 4; j++) beam(0x66665e, 0, 7.81 + j * 0.23, z, 60, 0.052, 0.05);
      beam(cream, side * 26.8, 5.8, 0, 4.1, 13.1, 5.6);
      beam(glass, side * 26.8, 6.37, 2.839, 2.81, 10.7, 0.11);
      for (let j = 0; j < 5; j++) beam(cream, side * 26.8, 2 + j * 2.15, 2.91, 3.02, 0.15, 0.19);
    }
    // Long louvred station facade on the flyover approach.
    beam(0x6b5547, -33, 9, 10, 9.6, 12, 68);
    for (let j = 0; j < 144; j++) beam(0xaa7048, -28.03, 9.4, 43.65 - j * 0.47, 0.61, 10.82, 0.155);
    for (const y of [4.1, 9.05, 14.5]) beam(cream, -27.68, y, 10, 0.85, 1.36, 68.6);
    for (let j = 0; j < 9; j++) beam(cream, -27.69, 9.44, 43.65 - j * 8.45, 0.62, 10.56, 0.39);
    for (let j = 0; j < 7; j++) beam(0x827d70, -31, 1.27, 41 - j * 10, 1.27, 6.65, 1.52);
    steelwork.bake(bridge, cube).castShadow = true;

    // Balewadi sports halls with twin vault roofs and a low boundary wall.
    const sport = landmark(1480),
      hall = new Batch();
    const vault = new T.CylinderGeometry(16, 16, 54, 32, 1, true, -Math.PI / 2, Math.PI)
      .rotateX(-Math.PI / 2)
      .rotateY(Math.PI / 2);
    const roof = new T.MeshStandardMaterial({ color: 0xeae1d0, roughness: 0.69, side: T.DoubleSide });
    for (const z of [61, 94]) {
      const mesh = new T.Mesh(vault, roof);
      mesh.position.set(71, 3.7, z);
      mesh.scale.y = 0.72;
      mesh.castShadow = true;
      sport.add(mesh);
      hall.add(0xb5a894, 71, 3.77, z, 53, 9, 31);
      hall.add(glass, 44.27, 5.23, z, 0.64, 5.22, 29);
      for (let j = -3; j <= 3; j++) hall.add(cream, 43.91, 4.4, z + j * 4.52, 0.73, 9, 0.47);
    }
    hall.bake(sport, cube);
    for (let start = 1310; start < 1640; start += 20) {
      const edge = landmark(start),
        wall = new Batch();
      wall.add(0xb7ae9b, 28, 0.7, 0, 0.3, 1.97, 20.25);
      for (let i = -9; i <= 9; i += 3) wall.add(0x847d71, 28, 1, i, 0.49, 2.3, 0.44);
      wall.bake(edge, cube);
    }
    const junction = landmark(3109),
      fence = new Batch();
    fence.add(0x888477, -25, 0.36, 0, 0.53, 1.6, 44);
    fence.add(0x338ab3, -25, 2.31, 0, 0.24, 2.63, 44);
    for (let j = -21; j < 22; j++) {
      fence.add(0x65b0cb, -24.851, 2.33, j, 0.06, 2.62, 0.117);
      if (j % 4 === 0) fence.add(iron, -24.8, 2.14, j, 0.14, 3.17, 0.14);
    }
    for (const j of [-19, 18]) {
      fence.add(iron, -24, 2.82, j, 0.17, 5.9, 0.17);
      fence.add(0x262723, -24, 4.62, j, 0.54, 1.76, 0.47);
      for (let k = 0; k < 3; k++)
        fence.add([0x284d34, 0xffad19, 0x77231f][k], -24, 4.1 + k * 0.51, j + 0.26, 0.32, 0.33, 0.084);
    }
    // Utility poles and bundled local distribution lines behind the hoarding.
    for (let n = 0; n < 5; n++) {
      const z = 61 - n * 35;
      fence.add(0x66665d, -26, 4.1, z, 0.25, 9.45, 0.25);
      fence.add(iron, -26, 8.24, z, 2.5, 0.157, 0.138);
      if (n > 0)
        for (const x of [-27, -26.5, -25.35]) {
          for (let j = 0; j < 6; j++) {
            const sag = (t: number) => 0.71 * Math.sin((Math.PI * t) / 6);
            fence.add(
              iron,
              x,
              8.24 - (sag(j) + sag(j + 1)) / 2,
              z + ((j + 0.5) * 35) / 6,
              0.032,
              0.032,
              5.86,
              Math.atan2(sag(j + 1) - sag(j), 35 / 6),
            );
          }
        }
    }
    fence.bake(junction, cube).castShadow = true;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#09624b';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 5;
    ctx.strokeRect(5, 5, 502, 150);
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.font = '700 77px "Noto Sans Devanagari"';
    ctx.fillText('शहर प्रवेश', 256, 88);
    ctx.font = 'bold 41px Arial';
    ctx.fillText('CITY GATE', 256, 135);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    const sign = new T.Mesh(pane, new T.MeshStandardMaterial({ map }));
    sign.position.set(-24.14, 3.01, 22);
    sign.rotation.y = 0.67;
    sign.scale.set(4.2, 1.32, 1);
    junction.add(sign);
  }

  private plant(start: number) {
    const { g: leaf, mat: foliage } = this.crown;
    const group = new T.Group(),
      canopy = new Batch(),
      wood = new Batch();
    const rand = this.random;
    for (let s = start + 2; s < start + 80; s += 3.6) {
      if ((s > 540 && s < 782) || (s > 1985 && s < 2060)) continue;
      const p = this.road.getWorldPosition(s, 0, 0.48);
      for (let j = 0; j < 3; j++) {
        const h = (s < 1960 ? 0.17 : 0.24) + rand() * 0.32;
        canopy.add(
          [0x435e22, 0x6d8029, 0x3e612c][j],
          p.x + rand() - 0.5,
          p.y + h * 0.34,
          p.z + j * 1.2,
          0.83,
          h,
          1.21,
        );
      }
      for (const side of [-1, 1]) {
        if (
          side === -1 &&
          ((s > 40 && s < 116) || (s > 3085 && s < 3134) || nearShops(s) || (s > 1680 && s < 1850))
        )
          continue;
        const pos = this.road.getWorldPosition(s, side * (25.1 + rand() * 2), -0.27);
        canopy.add(0x737932, pos.x, pos.y + 0.38, pos.z, 1.21, 0.68, 1.39);
        if (rand() > (s > 3030 ? 0.64 : 0.27)) continue;
        const { x, y, z } = pos,
          h = 4.3 + rand() * 3.1;
        wood.add(0x665143, x, y + h * 0.464, z, 0.217, h * 1.07, 0.217);
        const flower = rand() < 0.27;
        for (let i = 0; i < 12; i++) {
          const a = i * 2.4,
            r = i < 9 ? h * 0.5 * rand() : 0.2;
          const cx = x + Math.sin(a) * r,
            cz = z + Math.cos(a) * r;
          const cy = y + h * (1.19 - r * 0.09) + rand() * 0.94;
          if (i % 4 === 0) {
            const angle = (i - 4) * 0.152;
            wood.add(
              0x63503b,
              x,
              y + h * 0.707,
              z + Math.sin(angle) * h * 0.225,
              0.115,
              h * 0.48,
              0.115,
              angle,
            );
          }
          canopy.add(
            [0x305835, 0x446233, 0x607931, 0x77883c][i % 4],
            cx,
            cy,
            cz,
            1.53 + rand(),
            0.83 + rand() * 0.71,
            1.72 + rand(),
          );
          if (flower) canopy.add(i % 2 ? 0xce4224 : 0xff793c, cx, cy + 1, cz, 0.98, 0.54, 1.21);
        }
      }
    }
    if (!canopy.pieces.length) return;
    canopy.bake(group, leaf, foliage).castShadow = true;
    if (wood.pieces.length) wood.bake(group, trunk);
    this.scene.add(group);
    this.planting.push({ s: start + 40, group });
  }
  update(s: number, time: number, range: number) {
    for (const item of this.planting) {
      const d = item.s - s;
      item.group.visible = d > -85 && d < range + 40;
      if (item.group.children[0]) item.group.children[0].castShadow = range > 200 && Math.abs(d) < 85;
    }
    this.crowd?.begin();
    for (const block of this.blocks) {
      const { group, walkers, parked, count } = block;
      const d = block.s - s;
      group.visible = d > -56 && d < range + 28;
      if (!group.visible) continue;
      parked.visible = d < range * 0.41;
      walkers.visible = d < range * 0.46;
      if (!walkers.visible) continue;
      if (this.crowd && Math.abs(d) < (range > 200 ? 43 : 23)) {
        walkers.visible = false;
        this.crowd.place(group, count, time);
        continue;
      }
      const obj = this.pose;
      for (let i = 0; i < count; i++) {
        const phase = time * 0.001 + i * 3.4;
        const x = i === 0 ? 7 - Math.abs(((phase * 1.26) % 28) - 14) : -4.42 + i * 3.3;
        const z = i === 0 ? 5.17 : 3.37;
        const stride = i === 0 ? Math.cos(phase * 0.19) * Math.sin(phase * 6) * 0.6 : 0;
        const y = 0.15 + stride * stride * 0.09;
        function part(id: number, dx: number, dy: number, dz: number, w: number, h: number, angle = 0) {
          obj.position.set(x + dx, y + dy, z + dz);
          obj.rotation.set(0, 0, angle);
          obj.scale.set(w, h / 2, w);
          obj.updateMatrix();
          walkers.setMatrixAt(i * 9 + id, obj.matrix);
        }
        part(0, 0, 1.092, 0, 0.395, 0.72);
        part(1, 0, 1.581, 0, 0.243, 0.32);
        part(6, 0, 1.697, 0, 0.255, 0.17);
        for (const side of [-1, 1]) {
          const a = side * stride;
          part(side < 0 ? 2 : 3, 0.37 * Math.sin(a), 0.429, side * 0.107, 0.16, 0.865, a);
          part(side < 0 ? 7 : 8, 0.37 * Math.sin(a) + 0.026, 0.056, side * 0.107, 0.15, 0.22, 1.57);
          const arm = i === 0 ? -a : 0.19 * Math.sin(phase * 2);
          part(side < 0 ? 4 : 5, 0.319 * Math.sin(arm), 1.061, side * 0.237, 0.105, 0.65, arm);
        }
      }
      walkers.instanceMatrix.needsUpdate = true;
    }
    this.crowd?.end();
  }
}

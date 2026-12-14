import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { axles, buildWheel } from './WheelRig';

const dark = 0x191e26,
  steel = 0xa5b0b9,
  ivory = 0xffedc2,
  gold = 0xffb21b;
const red = 0xba101a,
  glass = 0x20394b,
  teal = 0x03778a;
const paint = -1;
type Point = [number, number, number];
type Ring = [y: number, width: number, depth: number, z: number];

export const localVehicles = ['auto-rickshaw', 'indian-scooter', 'tata-truck', 'tata-truck-wb'];

// Build in metres around the axle rig. Bake stationary parts together once,
// leaving the paint, windows, decals and moving wheels independently editable.
export function buildLocalVehicle(key: string) {
  const root = new T.Group();
  root.name = key;
  const parts = new Map<number, T.BufferGeometry[]>();
  function add(geo: T.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.translate(x, y, z);
    const batch = [paint, glass, steel, 0x364c43].includes(color) ? color : 0;
    if (!batch) {
      const rgb = new T.Color(color);
      const attr = new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
      for (let i = 0; i < attr.count; i++) attr.setXYZ(i, rgb.r, rgb.g, rgb.b);
      g.setAttribute('color', attr);
    }
    if (!parts.has(batch)) parts.set(batch, []);
    parts.get(batch)!.push(g);
  }
  function box(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    angle = 0,
  ) {
    const g = r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d);
    add(g.rotateX(angle), c, x, y, z);
  }
  function rod(c: number, a: Point, b: Point, r: number) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b);
    const g = new T.CylinderGeometry(r, r, start.distanceTo(end), 10);
    g.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), end.clone().sub(start).normalize()),
    );
    start.lerp(end, 0.5);
    add(g, c, start.x, start.y, start.z);
  }
  // Smooth tapered shells from horizontal superellipse sections.
  function shell(c: number, rings: Ring[], power = 0.48) {
    const pos: number[] = [],
      indices: number[] = [];
    const curve = (v: number) => Math.sign(v) * Math.abs(v) ** power;
    rings.forEach(([y, w, d, z], j) => {
      for (let i = 0; i < 40; i++) {
        const a = (i * Math.PI) / 20,
          k = j * 40 + i,
          n = j * 40 + ((i + 1) % 40);
        pos.push(w * 0.5 * curve(Math.sin(a)), y, z + d * 0.5 * curve(Math.cos(a)));
        if (j) indices.push(k - 40, n - 40, k, k, n - 40, n);
      }
    });
    const top = pos.length / 3 - 40;
    for (let i = 1; i < 39; i++) indices.push(0, i + 1, i, top, top + i, top + i + 1);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    add(geo, c);
  }
  function sign(
    text: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    bg: string,
    fg: string,
    front = false,
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);
    ctx.lineWidth = 5;
    ctx.strokeStyle = fg;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.font = '900 86px Arial';
    ctx.textAlign = 'center';
    ctx.fillStyle = fg;
    ctx.fillText(text, 256, 94, 470);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshStandardMaterial({ map }));
    mesh.position.set(x, y, z);
    if (front) mesh.rotation.y = Math.PI;
    root.add(mesh);
  }

  const sides = [-1, 1];
  if (key === 'indian-scooter') {
    // Step-through, pressed metal leg shield, saddle and rear bodywork.
    box(dark, 0, 0.205, -0.165, 0.44, 0.072, 0.68, 0.03);
    shell(paint, [
      [0.23, 0.3, 0.41, 0.21],
      [0.37, 0.44, 0.76, 0.34],
      [0.5, 0.51, 0.95, 0.386],
      [0.63, 0.53, 0.98, 0.373],
      [0.71, 0.47, 0.9, 0.365],
      [0.74, 0.38, 0.82, 0.35],
    ]);
    shell(dark, [
      [0.71, 0.43, 0.86, 0.35],
      [0.76, 0.48, 0.91, 0.35],
      [0.81, 0.44, 0.84, 0.35],
      [0.82, 0.32, 0.72, 0.35],
    ]);
    shell(
      paint,
      [
        [0.17, 0.35, 0.22, -0.43],
        [0.28, 0.43, 0.18, -0.45],
        [0.56, 0.48, 0.22, -0.54],
        [0.79, 0.43, 0.2, -0.495],
        [0.91, 0.22, 0.13, -0.46],
      ],
      0.65,
    );
    shell(paint, [
      [0.36, 0.17, 0.47, -0.666],
      [0.48, 0.17, 0.34, -0.68],
      [0.51, 0.11, 0.24, -0.69],
    ]);
    box(paint, 0, 1.025, -0.46, 0.41, 0.16, 0.21, 0.065);
    box(ivory, 0, 1.04, -0.568, 0.21, 0.103, 0.038, 0.018);
    box(red, 0, 0.62, 0.856, 0.25, 0.087, 0.048, 0.018);
    box(dark, 0, 0.34, 0.82, 0.17, 0.4, 0.035, 0.01, -0.13);
    sign('MH 12', 0, 0.4, 0.852, 0.17, 0.063, 'white', 'black');
    for (const side of sides) rod(dark, [side * 0.145, 1.015, -0.46], [side * 0.32, 0.946, -0.343], 0.023);
    rod(steel, [-0.19, 0.782, 0.83], [0.19, 0.782, 0.83], 0.016);
    for (const s of sides) {
      rod(steel, [s * 0.07, 0.23, -0.692], [s * 0.07, 0.68, -0.52], 0.022);
      rod(steel, [s * 0.19, 1.05, -0.46], [s * 0.282, 1.21, -0.51], 0.008);
      box(dark, s * 0.28, 1.209, -0.51, 0.123, 0.072, 0.044, 0.021);
      box(steel, s * 0.28, 1.209, -0.487, 0.099, 0.052, 0.009, 0.004);
      box(gold, s * 0.157, 0.619, 0.824, 0.062, 0.057, 0.045, 0.02);
      rod(steel, [s * 0.177, 0.718, 0.56], [s * 0.177, 0.782, 0.83], 0.014);
      rod(steel, [s * 0.24, 0.57, 0.23], [s * 0.24, 0.62, 0.61], 0.009);
      rod(dark, [s * 0.115, 0.25, 0.08], [s * 0.115, 0.23, 0.57], 0.044);
    }
    rod(dark, [0.182, 0.251, 0.3], [0.182, 0.297, 0.785], 0.067);
    rod(steel, [0.23, 0.27, 0.39], [0.23, 0.303, 0.739], 0.032);
  } else if (key === 'auto-rickshaw') {
    // Pune black-and-yellow auto with a canvas hood and open passenger sides.
    for (const s of sides) {
      box(dark, s * 0.556, 0.458, 0.873, 0.203, 0.057, 0.538, 0.028);
      rod(steel, [s * 0.567, 0.211, 0.873], [s * 0.344, 0.33, 0.702], 0.037);
    }
    box(dark, 0, 0.335, 0.11, 1.17, 0.12, 2.12, 0.055);
    box(dark, 0, 0.575, 0.835, 1.31, 0.246, 0.86, 0.085);
    box(dark, 0, 0.71, 1.105, 1.28, 0.35, 0.29, 0.065);
    box(gold, 0, 0.864, 1.118, 1.286, 0.09, 0.26, 0.038);
    box(0x593929, 0, 0.722, 0.656, 1.16, 0.124, 0.525, 0.047);
    box(0x593929, 0, 0.923, 0.958, 1.16, 0.41, 0.115, 0.05);
    shell(dark, [
      [0.39, 0.88, 0.36, -0.887],
      [0.52, 1.19, 0.48, -0.904],
      [0.83, 1.22, 0.43, -0.918],
    ]);
    shell(gold, [
      [0.797, 1.24, 0.44, -0.914],
      [0.958, 1.23, 0.39, -0.913],
    ]);
    box(dark, 0, 1.506, -0.89, 1.187, 0.103, 0.22, 0.044);
    box(glass, 0, 1.22, -0.986, 1.08, 0.616, 0.05, 0.02, 0.34);
    shell(
      dark,
      [
        [1.473, 1.285, 2.23, 0.1],
        [1.584, 1.31, 2.21, 0.1],
        [1.681, 1.18, 2, 0.09],
        [1.71, 0.995, 1.8, 0.09],
      ],
      0.34,
    );
    box(dark, 0, 1.19, 1.132, 1.267, 0.673, 0.16, 0.076);
    box(steel, 0, 1.246, 1.214, 0.806, 0.335, 0.019, 0.009);
    box(glass, 0, 1.246, 1.227, 0.772, 0.302, 0.022, 0.01);
    box(gold, 0, 1.501, -0.965, 1.18, 0.115, 0.083, 0.04);
    box(dark, 0, 0.57, -0.22, 0.463, 0.15, 0.427, 0.056);
    box(dark, 0, 0.805, 0.007, 0.45, 0.407, 0.082, 0.04);
    box(gold, 0, 0.457, -1.056, 0.2, 0.063, 0.461, 0.03);
    rod(steel, [0, 0.54, -1.11], [0, 0.54, -1.216], 0.113);
    rod(ivory, [0, 0.54, -1.21], [0, 0.54, -1.225], 0.092);
    rod(steel, [-0.61, 0.421, 1.226], [0.61, 0.421, 1.226], 0.027);
    sign('MH 12 FK 4261', 0, 0.713, 1.256, 0.389, 0.11, '#ffbf17', '#191913');
    sign('CITY', 0, 1.51, -1.01, 0.32, 0.09, '#ffc300', '#121212', true);
    for (let i = 0; i < 4; i++) box(steel, 0, 0.531 + i * 0.031, 1.269, 0.46, 0.012, 0.012);
    for (const s of sides) {
      for (const z of [0.09, 1.04]) rod(steel, [s * 0.591, 0.395, z], [s * 0.591, 1.53, z], 0.023);
      rod(gold, [s * 0.553, 0.89, -1.09], [s * 0.553, 1.52, -0.88], 0.041);
      rod(dark, [s * 0.082, 0.216, -1.053], [s * 0.082, 0.523, -0.97], 0.023);
      box(dark, s * 0.594, 1.204, 0.959, 0.094, 0.636, 0.413, 0.046);
      box(gold, s * 0.608, 0.46, -0.149, 0.077, 0.068, 1.103, 0.025);
      box(red, s * 0.37, 0.67, 1.259, 0.124, 0.115, 0.032, 0.014);
      box(gold, s * 0.463, 0.607, 1.251, 0.06, 0.06, 0.02);
      box(gold, s * 0.458, 0.875, -1.112, 0.13, 0.067, 0.04, 0.018);
      rod(steel, [s * 0.54, 1.078, -0.965], [s * 0.625, 1.22, -0.931], 0.012);
      box(dark, s * 0.624, 1.24, -0.924, 0.086, 0.143, 0.061, 0.027);
    }
    // Occupants attach to moving autos separately so parked cabs remain empty.
    rod(dark, [-0.27, 0.919, -0.663], [0.27, 0.919, -0.663], 0.025);
  } else {
    const long = key === 'tata-truck-wb';
    const end = long ? 3.825 : 2.925;
    const cab = -end + 1.038,
      start = cab + 1.07,
      centre = (start + end) / 2,
      span = end - start;
    const width = long ? 2.39 : 2.25,
      x = width / 2;
    const cargo = long ? 0x19679a : 0xb23d25;
    for (const [z, r, track] of axles[key]) {
      rod(dark, [-track, r, z], [track, r, z], 0.089);
      for (const side of sides) {
        const arch = new T.TorusGeometry(r + 0.07, 0.04, 6, 20, Math.PI);
        add(arch.rotateY(Math.PI / 2), dark, side * (track + 0.13), r, z);
      }
    }
    box(dark, 0, 0.765, 0, 1.21, 0.33, end * 1.91);
    box(paint, 0, 1.524, cab, width, 1.002, 1.94, 0.121);
    box(paint, 0, 0.823, cab - 0.876, width, 0.746, 0.229, 0.073);
    box(glass, 0, 2.256, cab, width - 0.08, 0.94, 1.867, 0.129);
    box(paint, 0, 2.799, cab, width, 0.205, 1.961, 0.085);
    box(teal, 0, 2.697, cab - 0.955, width, 0.067, 0.211, 0.023);
    box(dark, 0, 1.207, cab - 0.969, 1.31, 0.558, 0.078, 0.032);
    for (let i = 0; i < 6; i++) box(steel, 0, 1.005 + i * 0.081, cab - 1.014, 1.231, 0.019, 0.02);
    box(steel, 0, 0.575, cab - 0.996, width, 0.229, 0.075, 0.029);
    box(dark, 0, 2.25, cab - 0.937, 0.048, 0.909, 0.062);
    box(gold, 0, 1.663, cab - 0.977, width, 0.058, 0.029);
    sign('SAHYADRI', 0, 2.803, -end + 0.052, 1.331, 0.174, '#143747', '#ffe9aa', true);
    sign('MH 14 BT 7082', 0, 0.593, -end + 0.001, 0.46, 0.114, '#ffbd19', 'black', true);
    box(dark, 0, 1.086, centre, width, 0.13, span - 0.04);
    box(cargo, 0, 1.874, centre, width - 0.099, 1.54, span - 0.15, 0.049);
    // Raised tailgate frame, reflective bands, tie-down rails and alternating ribs.
    for (const s of sides) {
      const side = x * s;
      for (const z of [-0.864, 0.015, 0.863]) box(paint, side * 0.953, 2.237, cab + z, 0.098, 0.944, 0.092);
      box(dark, side * 0.963, 1.578, cab + 0.521, 0.132, 0.064, 0.263);
      rod(steel, [side * 0.85, 2.492, cab - 0.876], [side, 2.492, cab - 0.962], 0.024);
      box(dark, side, 2.252, cab - 0.964, 0.122, 0.441, 0.113, 0.04);
      box(steel, side, 2.252, cab - 0.902, 0.094, 0.394, 0.014);
      rod(dark, [s * 0.506, 1.911, cab - 0.964], [s * 0.21, 2.144, cab - 0.965], 0.019);
      const lightX = s * (long ? 0.78 : 0.69);
      box(dark, lightX, 0.793, cab - 0.997, 0.483, 0.238, 0.061, 0.03);
      box(ivory, lightX, 0.794, cab - 1.03, 0.329, 0.146, 0.015);
      box(gold, lightX + s * 0.21, 0.792, cab - 1.03, 0.064, 0.131, 0.015);
      box(steel, side * 0.97, 1.119, centre, 0.082, 0.132, span);
      box(gold, side * 0.962, 1.273, centre, 0.021, 0.061, span - 0.1);
      box(ivory, side * 0.962, 2.393, centre, 0.021, 0.056, span - 0.1);
      for (let i = 0; i <= 10; i++) {
        const z = start + 0.064 + ((span - 0.128) * i) / 10;
        box(cargo, side * 0.983, 1.892, z, 0.074, 1.534, 0.061);
        box(steel, side * 0.984, 1.167, z, 0.087, 0.132, 0.076);
      }
      box(cargo, side * 0.973, 2.644, centre, 0.089, 0.117, span);
      for (const z of [0.29, 0.86]) box(dark, side * 0.858, 0.704, z, 0.082, 0.679, 0.071);
      for (let i = 0; i < 3; i++)
        box(steel, side * 0.894, 0.407 + i * 0.173, 0.552, 0.083, 0.06, long ? 0.916 : 0.872);
      box(dark, side * 0.82, 0.463, long ? 3.258 : 2.309, 0.476, 0.593, 0.054);
      box(steel, side * 0.94, 1.889, end - 0.053, 0.123, 1.592, 0.093);
      box(red, s * (long ? 0.74 : 0.65), 0.922, end - 0.049, 0.353, 0.143, 0.059);
      box(gold, s * 0.944, 0.922, end - 0.049, 0.092, 0.143, 0.059);
      for (let i = 0; i < 4; i++)
        box(i % 2 ? gold : dark, s * (i + 0.5) * 0.265, 0.47, end - 0.111, 0.265, 0.172, 0.144);
      for (let i = 0; i < 2; i++) box(steel, s * 0.76, 0.68, end - 0.17, 0.072, 0.56, 0.082);
    }
    box(cargo, 0, 1.88, end - 0.076, width - 0.13, 1.51, 0.071);
    for (const y of [1.208, 1.551, 2.308, 2.566]) box(gold, 0, y, end - 0.025, width - 0.19, 0.044, 0.041);
    sign('HORN   OK   PLEASE', 0, 1.944, end - 0.019, width - 0.35, 0.539, '#0b4553', '#ffe598');
    sign('MH 14 BT 7082', 0, 0.953, end - 0.012, 0.514, 0.145, '#ffbf19', 'black');
    // Canvas load, folded edges and crossed ropes.
    const cover = new RoundedBoxGeometry(width - 0.139, 0.505, span - 0.121, 9, 0.187);
    const pos = cover.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        z = pos.getZ(i),
        y = pos.getY(i);
      const tension = Math.abs(Math.sin((z / (span - 0.46) + 0.5) * Math.PI * 4));
      pos.setY(i, y + tension * (0.046 + 0.017 * Math.sin(x * 9 + z * 19)) - 0.028);
      pos.setX(i, x * (1 + 0.018 * tension * Math.cos(y * 23 + z * 18)));
    }
    cover.computeVertexNormals();
    add(cover, 0x364c43, 0, 2.835, centre);
    for (let i = 0; i < 5; i++) {
      const z = start + 0.23 + ((span - 0.46) * i) / 4;
      rod(0xb5956c, [-x + 0.16, 3.095, z], [x - 0.16, 3.095, z], 0.017);
      for (const s of sides) {
        rod(0xb5956c, [s * (x - 0.16), 3.095, z], [s * x, 2.68, z], 0.017);
        rod(0xb5956c, [s * x, 2.68, z], [s * x, 1.153, z + (i % 2 ? 0.177 : -0.177)], 0.017);
      }
    }
  }

  for (const [batch, geometries] of parts) {
    const mat = new T.MeshStandardMaterial({
      vertexColors: batch === 0,
      color: batch > 0 ? batch : 0xffffff,
      roughness: batch === steel ? 0.32 : batch === glass ? 0.085 : batch === 0x364c43 ? 0.95 : 0.59,
      metalness: batch === steel ? 0.82 : batch === glass ? 0.32 : 0.07,
    });
    if (batch === paint) mat.name = 'body_paint';
    if (batch === glass) mat.envMapIntensity = 1.6;
    const mesh = new T.Mesh(mergeGeometries(geometries), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  }
  axles[key].forEach(([z, r, track, half], i) => {
    const steering = i === 0 || (i === 1 && key === 'tata-truck-wb');
    const wheel = buildWheel(r, half);
    for (const s of track ? sides : [0]) {
      const hub = wheel.clone();
      hub.name = 'wheel_' + (steering ? 'f' : 'r') + (s > 0 ? 'r' : 'l');
      hub.position.set(s * track, r, z);
      hub.userData.fixedAxle = true;
      hub.userData.rollingRadius = r;
      root.add(hub);
    }
  });
  return root;
}

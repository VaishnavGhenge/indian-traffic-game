// Visual check for src/topdown/gl/VehicleModels.ts.
// Query: ?group=all|cars|small|heavy (or a comma list of kinds) &view=chase|front|side|top|quarter
// Optional: &yaw=deg (model yaw) &elev=deg (camera elevation) &paint=#hex
import * as THREE from 'three';
import { buildVehicleModel, buildWheelGeometry, SLOT } from '../../src/topdown/gl/VehicleModels';
import { TD_VEHICLE_SPECS, type TDVehicleKind } from '../../src/topdown/TopDownTypes';

const GROUPS: Record<string, TDVehicleKind[]> = {
  cars: ['swift', 'fortuner', 'creta', 'i20', 'nano'],
  small: ['auto', 'pulsar', 'splendor', 'activa'],
  heavy: ['pmpml_bus', 'shivneri_bus', 'tata_truck', 'cement_mixer'],
};
const VIEWS = ['chase', 'front', 'side', 'top', 'quarter'];

const params = new URLSearchParams(location.search);
const group = params.get('group') ?? 'all';
const view = params.get('view') ?? 'chase';
const rows: TDVehicleKind[][] = group === 'all'
  ? [GROUPS.cars, GROUPS.small, GROUPS.heavy]
  : [GROUPS[group] ?? group.split(',') as TDVehicleKind[]];

const nav = document.getElementById('views')!;
for (const g of ['all', 'cars', 'small', 'heavy']) for (const vw of VIEWS) {
  const a = document.createElement('a');
  a.href = `?group=${g}&view=${vw}`;
  a.textContent = `${g} ${vw}`;
  nav.append(a);
}
if (params.has('clean')) nav.remove();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#b7c4cf');
scene.add(new THREE.HemisphereLight('#e6eef6', '#5d564e', 1.5));
const sun = new THREE.DirectionalLight('#fff4e2', 2.4);
sun.position.set(-30, 50, 25);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 150 });
sun.shadow.bias = -.0004;
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: '#7d8389' }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const SLOT_COLOURS: Record<number, string> = {
  [SLOT.helmet]: '#e8edf2', [SLOT.jacket]: '#1d4ed8', [SLOT.brake]: '#ff3b2c',
  [SLOT.blinkL]: '#ffb81c', [SLOT.blinkR]: '#ffb81c', [SLOT.head]: '#fff6d8',
};
const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const wheelGeo = buildWheelGeometry();

/** Copy of the model geometry with each slot coloured the way the renderer would. */
function coloured(kind: TDVehicleKind): THREE.BufferGeometry {
  const g = buildVehicleModel(kind).geometry.clone();
  const paint = new THREE.Color(params.get('paint') ?? TD_VEHICLE_SPECS[kind].colors[0]);
  const col = g.getAttribute('color') as THREE.BufferAttribute, slot = g.getAttribute('slot');
  const c = new THREE.Color();
  for (let i = 0; i < slot.count; i++) {
    const s = slot.getX(i);
    if (s === SLOT.fixed) continue;
    c.copy(s === SLOT.paint ? paint : new THREE.Color(SLOT_COLOURS[s]));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  return g;
}

const yaw = params.has('yaw') ? THREE.MathUtils.degToRad(Number(params.get('yaw')))
  : view === 'front' ? Math.PI : view === 'side' ? -Math.PI / 2 : view === 'quarter' ? -Math.PI * .75 : 0;
const gap = 1.2;
let rowZ = 0, widest = 0, deepest = 0;
for (const row of rows) {
  const s = Math.abs(Math.sin(yaw)), c = Math.abs(Math.cos(yaw));
  const footprint = (k: TDVehicleKind) => TD_VEHICLE_SPECS[k].length * s + TD_VEHICLE_SPECS[k].width * c;
  const depth = (k: TDVehicleKind) => TD_VEHICLE_SPECS[k].width * s + TD_VEHICLE_SPECS[k].length * c;
  const total = row.reduce((s, k) => s + footprint(k), 0) + gap * (row.length - 1);
  widest = Math.max(widest, total);
  let x = -total / 2;
  const rowDepth = Math.max(...row.map(depth));
  for (const kind of row) {
    const holder = new THREE.Group();
    const body = new THREE.Mesh(coloured(kind), material);
    body.castShadow = body.receiveShadow = true;
    holder.add(body);
    for (const w of buildVehicleModel(kind).wheels) {
      const wheel = new THREE.Mesh(wheelGeo, material);
      wheel.scale.set(w.width, w.radius, w.radius);
      wheel.position.set(w.x, w.y, w.z);
      wheel.castShadow = true;
      holder.add(wheel);
    }
    holder.rotation.y = yaw;
    holder.position.set(x + footprint(kind) / 2, 0, rowZ - rowDepth / 2);
    scene.add(holder);
    x += footprint(kind) + gap;
  }
  rowZ -= rowDepth + 5;
  deepest = Math.max(deepest, rowDepth);
}
const centreZ = (rowZ + 5) / 2;

const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, .1, 500);
const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
const dist = (widest / 2 + 1) / Math.tan(hfov / 2);
const target = new THREE.Vector3(0, 1, centreZ + (group === 'all' ? 4 : 0));
if ((view === 'front' || view === 'side') && !params.has('elev')) {
  const eye = view === 'front' ? 1.2 : 1.5;
  camera.position.set(0, eye, centreZ + dist + deepest / 2);
  target.y = eye * .8;
} else {
  const elev = THREE.MathUtils.degToRad(params.has('elev') ? Number(params.get('elev')) : view === 'top' ? 70 : view === 'quarter' ? 18 : 35);
  const d = dist + (group === 'all' ? -rowZ * .9 : deepest * .6);
  camera.position.set(0, 1 + d * Math.sin(elev), centreZ + d * Math.cos(elev));
}
camera.lookAt(target);

renderer.render(scene, camera);
requestAnimationFrame(() => {
  renderer.render(scene, camera);
  (window as unknown as { __ready: boolean }).__ready = true;
});

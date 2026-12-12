import * as THREE from 'three';

// Metres in normalized vehicle space. Each row describes one physical axle.
// A track of zero means a single wheel. Half-width includes paired rear tyres.
type Axle = [z: number, radius: number, halfTrack: number, halfWidth: number, y?: number];
export const axles: Record<string, Axle[]> = {
  'auto-rickshaw': [[-1.053,.211,0,.064],[.873,.211,.564,.064,.227]],
  'bajaj-pulsar': [[-.709,.321,0,.075],[.651,.321,0,.075]],
  'indian-scooter': [[-.692,.231,0,.066],[.57,.231,0,.068]],
  'tata-truck': [[-1.698,.482,.775,.159],[1.727,.47,.77,.20]],
  'tata-truck-wb': [[-2.396,.503,.92,.164],[-.786,.503,.92,.164],
    [1.593,.493,.828,.214],[2.695,.493,.828,.214]],
  'tata-signa': [[-6.248,.535,1.093,.16,.542],[-4.441,.535,1.098,.16,.542],
    [-3.147,.535,1.098,.16,.542],[5.211,.535,1.083,.18,.542],[6.506,.535,1.083,.18,.542]],
  'cement-mixer': [[-2.159,.559,.911,.14],[.711,.559,.755,.29],[2.194,.559,.755,.29]],
  cybertruck: [[-1.876,.433,.841,.17,.566],[1.686,.433,.841,.17,.566]],
};

// Scanned models have the tyre surface welded to the body. Build complete
// wheels once per template so steering never stretches that shared skin.
export const fused = new Set(['indian-scooter','tata-truck','tata-truck-wb']);
const rubber = new THREE.MeshStandardMaterial({color:0x232327,roughness:.86});
const steel = new THREE.MeshStandardMaterial({color:0xa3a6a4,metalness:.69,roughness:.38});
export function buildWheel(radius: number, half: number) {
  const group = new THREE.Group();
  const profile = [[.54,-.87],[.8,-1],[.94,-.96],[1,-.75],[1,-.42],[.975,-.39],
    [1,-.36],[1,.36],[.975,.39],[1,.42],[1,.75],[.94,.96],[.8,1],[.54,.87],[.54,-.87]];
  const tyre = new THREE.LatheGeometry(profile.map(([r,x])=>new THREE.Vector2(radius*r,half*x)),48);
  tyre.rotateZ(-Math.PI/2);
  group.add(new THREE.Mesh(tyre,rubber));
  const face = new THREE.Shape();
  face.absarc(0,0,radius*.57,0,Math.PI*2,false);
  for(let i=0;i<8;i++){
    const hole = new THREE.Path();
    hole.absarc(Math.cos(i*Math.PI/4)*radius*.39, Math.sin(i*Math.PI/4)*radius*.39,
      radius*.087,0,Math.PI*2,true);
    face.holes.push(hole);
  }
  const rim = new THREE.ExtrudeGeometry(face,{depth:half*1.8,curveSegments:8,
    bevelThickness:.004,bevelSize:.003,bevelSegments:1});
  rim.translate(0,0,-half*.9).rotateY(Math.PI/2);
  group.add(new THREE.Mesh(rim,steel));
  const hub = new THREE.CylinderGeometry(radius*.208,radius*.208,half*2.1,24);
  group.add(new THREE.Mesh(hub.rotateZ(Math.PI/2),rubber));
  return group;
}

// These models pack tyres, forks and mudguards into one material. Find
// connected surfaces across UV seams before classifying a whole part.
export function wheelParts(geo: THREE.BufferGeometry, matrix: THREE.Matrix4,
  wheels: { center: THREE.Vector3; radius: number; halfThick: number }[]) {
  const pos = geo.attributes.position;
  const parent = new Int32Array(pos.count);
  const welded = new Map<string, number>();
  const point = new THREE.Vector3();
  const vertex = (i: number) => geo.index ? geo.index.getX(i) : i;
  function root(i: number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    const key = point.toArray().map(x => Math.round(x * 10000)).join(',');
    parent[i] = welded.get(key) ?? i;
    welded.set(key, parent[i]);
  }
  const count = geo.index?.count ?? pos.count;
  for (let i = 0; i < count; i += 3) {
    const first = root(vertex(i));
    parent[root(vertex(i + 1))] = first;
    parent[root(vertex(i + 2))] = first;
  }
  const bounds = new Map<number, THREE.Box3>();
  for (let i = 0; i < pos.count; i++) {
    const id = root(i);
    if (!bounds.has(id)) bounds.set(id, new THREE.Box3());
    bounds.get(id)!.expandByPoint(point.fromBufferAttribute(pos, i).applyMatrix4(matrix));
  }
  const parts = new Map<number, number>();
  const size = new THREE.Vector3();
  for (const [id, box] of bounds) {
    box.getCenter(point);
    box.getSize(size);
    parts.set(id, wheels.findIndex(({ center, radius, halfThick }) =>
      Math.abs(point.x - center.x) <= halfThick &&
      Math.hypot(point.y - center.y, point.z - center.z) < .012 &&
      Math.abs(size.y - size.z) < .015 && size.y <= radius * 2.03));
  }
  return (triangle: number) => parts.get(root(vertex(triangle * 3)))!;
}

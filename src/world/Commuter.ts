import * as T from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// Rotate relative to the imported bind pose, in the avatar's coordinate frame.
// The rig uses different local axes on the two sides of the body.
function joint(model: T.Object3D, name: string) {
  const bone = model.getObjectByName(name)!;
  const bind = bone.quaternion.clone(),
    basis = bone.getWorldQuaternion(new T.Quaternion());
  const inverse = basis.clone().invert(),
    delta = new T.Quaternion(),
    angles = new T.Euler();
  return (x = 0, y = 0, z = 0) => {
    delta.setFromEuler(angles.set(x, y, z));
    bone.quaternion.copy(bind).multiply(inverse).multiply(delta).multiply(basis);
  };
}
const shirts = [0x957545, 0x3e7088, 0x923b36, 0x62705a, 0x494763, 0xced0bf];
const hairGeometry = new T.SphereGeometry(1, 18, 12, 0, 2 * Math.PI, 0, 1.48);
const hairMaterial = new T.MeshStandardMaterial({ color: 0x211a16, roughness: 0.98 });
let jacket: T.BufferGeometry | undefined;
function shortenCoat(source: T.BufferGeometry) {
  if (jacket) return jacket;
  jacket = source.clone();
  const vertices = jacket.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const y = vertices.getY(i);
    if (y < 1.056) vertices.setY(i, 1.056 + (y - 1.056) * 0.18);
  }
  jacket.computeVertexNormals();
  return jacket;
}
const clothes = new Map<string, T.MeshStandardMaterial>();

export function commuter(template: T.Group, index: number, seated = false, driving = false) {
  const model = clone(template);
  const root = new T.Group();
  root.add(model);
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    if (o.name === 'Wolf3D_Beard') o.visible = index % 3 === 1;
    if (o.name === 'Wolf3D_Headwear') o.visible = false;
    if (o.name === 'Wolf3D_Head' || o.name === 'Wolf3D_Body') {
      const key = o.name + (index % 3);
      if (!clothes.has(key)) {
        const mat = o.material.clone();
        mat.color.setHex([0xc69673, 0xa77859, 0xd1a37d][index % 3]);
        clothes.set(key, mat);
      }
      o.material = clothes.get(key)!;
    }
    if (o.name.startsWith('Eye') || o.name === 'Wolf3D_Teeth') o.castShadow = false;
    const shirt = o.name === 'Wolf3D_Outfit_Top';
    const jeans = o.name === 'Wolf3D_Outfit_Bottom';
    if (shirt) o.geometry = shortenCoat(o.geometry);
    if (shirt || jeans || o.name === 'Wolf3D_Outfit_Footwear') {
      const color = shirt
        ? shirts[index % shirts.length]
        : jeans
          ? [0x202838, 0x65584b, 0x283237][index % 3]
          : index % 2
            ? 0x733e2e
            : 0x242836;
      const key = o.name + color;
      if (!clothes.has(key)) {
        const mat = o.material.clone() as T.MeshStandardMaterial;
        mat.color.setHex(color);
        if (shirt || jeans) {
          mat.map = null;
          mat.normalMap = null;
        }
        mat.roughness = 0.87;
        mat.metalness = 0;
        clothes.set(key, mat);
      }
      o.material = clothes.get(key)!;
    }
  });
  // Attach hair in world space before the pose is applied so it follows the skull.
  const skull = model.getObjectByName('Head')!;
  const hair = new T.Mesh(hairGeometry, hairMaterial);
  skull.getWorldPosition(hair.position);
  hair.position.y += 0.116;
  hair.position.z += 0.007;
  hair.scale.set(0.109, 0.094 + (index % 3) * 0.009, 0.124);
  hair.rotation.x = -0.38;
  skull.attach(hair);
  const head = joint(model, 'Head'),
    spine = joint(model, 'Spine1');
  const limbs = ['Left', 'Right'].map((side, i) => ({
    sign: i === 0 ? 1 : -1,
    arm: joint(model, side + 'Arm'),
    elbow: joint(model, side + 'ForeArm'),
    thigh: joint(model, side + 'UpLeg'),
    knee: joint(model, side + 'Leg'),
    foot: joint(model, side + 'Foot'),
  }));
  model.scale.setScalar(seated ? 0.81 : 0.91 + (index % 4) * 0.027);
  if (seated) {
    model.position.y = -0.82;
    model.rotation.y = Math.PI;
  }
  function pose(t: number, walk: boolean) {
    const phase = t * 6.1;
    const stride = walk ? Math.sin(phase) : 0;
    head(0.035 * Math.sin(t * 1.7), 0.175 * Math.sin(t * 0.79 + index));
    spine(seated ? 0.085 : 0.035, 0.077 * stride, 0.024 * Math.sin(t * 1.8 + index));
    for (const { sign, arm, elbow, thigh, knee, foot } of limbs) {
      const swing = stride * sign;
      const bend = walk ? 0.08 + 0.51 * Math.max(0, -sign * Math.cos(phase)) : 0;
      thigh(seated ? -1.49 : -0.43 * swing - bend * 0.5, 0, -sign * 0.062);
      knee(seated ? 1.46 : bend);
      foot(seated ? 0 : 0.16 * swing - bend * 0.43);
      arm(driving ? -0.72 : seated ? -0.31 : 0.33 * swing, 0, -sign * 0.38);
      elbow(
        driving
          ? -0.64
          : seated
            ? -0.91
            : walk
              ? -0.16
              : (index % 2 === 0 && sign > 0 ? -1.12 : -0.19) + 0.07 * Math.sin(t + index),
        0,
        -sign * 0.14,
      );
    }
  }
  pose(0, false);
  return { root, pose };
}

// Reuse a bounded set of full skeletons as the player passes successive blocks.
export class PavementCrowd {
  private pool: ReturnType<typeof commuter>[] = [];
  private used = 0;
  constructor(private template: T.Group) {}
  begin() {
    this.used = 0;
  }
  place(parent: T.Group, count: number, time: number) {
    for (let i = 0; i < count; i++) {
      const slot = this.used++;
      const person = this.pool[slot] ?? (this.pool[slot] = commuter(this.template, slot));
      const { root, pose } = person;
      if (root.parent !== parent) parent.add(root);
      const t = time * 0.001 + i * 3.4;
      const travel = (t * 1.26) % 28;
      const x = i === 0 ? 7 - Math.abs(travel - 14) : -4.42 + i * 3.3;
      root.position.set(
        x,
        0.151 + (i === 0 ? 0.033 * Math.abs(Math.sin(t * 6.1)) : 0),
        i === 0 ? 5.17 : 3.36 + i * 0.172,
      );
      root.rotation.y =
        i === 0
          ? (Math.PI / 2) * Math.tanh(6 * Math.sin((t * 1.26 * Math.PI) / 14))
          : i === 1
            ? 2.37
            : i === 2
              ? -1.12
              : -2.08;
      pose(t, i === 0);
    }
  }
  end() {
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].root.removeFromParent();
  }
}

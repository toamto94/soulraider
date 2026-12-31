import * as THREE from 'three';
import { BODY, makePose, mixPose, solveLimb, type Pose } from './pose';

export const BONES = [
  'hips', 'spine', 'chest', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
] as const;
export type BoneName = (typeof BONES)[number];
const index = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;

/** Where each joint sits in the rest pose. */
export const JOINT: Record<BoneName, THREE.Vector3> = (() => {
  const B = BODY;
  const chest = B.hip + B.spine + B.chest;
  const o = {} as Record<BoneName, THREE.Vector3>;
  const set = (n: BoneName, x: number, y: number, z = 0) => (o[n] = new THREE.Vector3(x, y, z));
  set('hips', 0, B.hip);
  set('spine', 0, B.hip + B.spine);
  set('chest', 0, chest);
  set('head', 0, chest + B.neck + B.head * 0.3);
  for (const [s, k] of [[1, 'L'], [-1, 'R']] as const) {
    set(`arm${k}`, s * B.shoulderWide, chest + B.shoulderUp);
    set(`fore${k}`, s * B.shoulderWide, chest + B.shoulderUp - B.upper);
    set(`hand${k}`, s * B.shoulderWide, chest + B.shoulderUp - B.upper - B.fore);
    set(`thigh${k}`, s * B.hipWide, B.hip);
    set(`shin${k}`, s * B.hipWide, B.hip - B.thigh);
    set(`foot${k}`, s * B.hipWide, B.hip - B.thigh - B.shin);
  }
  return o;
})();

const PARENT: Partial<Record<BoneName, BoneName>> = {
  spine: 'hips', chest: 'spine', head: 'chest', armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR',
  handR: 'foreR', thighL: 'hips', shinL: 'thighL', footL: 'shinL', thighR: 'hips', shinR: 'thighR', footR: 'shinR',
};

type Weights = [BoneName, number][];
export interface Ring {
  /** Centre of the ring in the rest pose. */
  at: [number, number, number];
  rx: number;
  rz: number;
  bones: Weights;
}

/** Collects skinned shapes, one mesh per material. */
export class BodyBuilder {
  private parts = new Map<THREE.Material, { pos: number[]; col: number[]; si: number[]; sw: number[]; idx: number[]; uv: number[] }>();

  private bucket(m: THREE.Material) {
    if (!this.parts.has(m)) this.parts.set(m, { pos: [], col: [], si: [], sw: [], idx: [], uv: [] });
    return this.parts.get(m)!;
  }

  /** A soft tube through rings; `front` pushes the shape towards +z. */
  tube(m: THREE.Material, color: number, rings: Ring[], segments = 12, shape?: (angle: number, ring: number) => number) {
    const b = this.bucket(m);
    const c = new THREE.Color(color);
    const base = b.pos.length / 3;
    rings.forEach((r, j) => {
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const k = shape ? shape(a, j) : 1;
        b.pos.push(r.at[0] + Math.sin(a) * r.rx * k, r.at[1], r.at[2] + Math.cos(a) * r.rz * k);
        b.col.push(c.r, c.g, c.b);
        b.uv.push((i / segments) * 3, r.at[1] * 6);
        this.weigh(b, r.bones);
      }
    });
    const n = segments + 1;
    const down = rings[rings.length - 1].at[1] < rings[0].at[1];
    for (let j = 0; j < rings.length - 1; j++)
      for (let i = 0; i < segments; i++) {
        const p = base + j * n + i, q = p + n;
        if (down) b.idx.push(p, q, p + 1, p + 1, q, q + 1);
        else b.idx.push(p, p + 1, q, p + 1, q + 1, q);
      }
  }

  /** A rigid shape, given in the rest pose and fixed to one bone. */
  rigid(m: THREE.Material, color: number, bone: BoneName, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0) {
    const b = this.bucket(m);
    const c = new THREE.Color(color);
    const base = b.pos.length / 3;
    const j = JOINT[bone];
    const p = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      b.pos.push(p.getX(i) + j.x + x, p.getY(i) + j.y + y, p.getZ(i) + j.z + z);
      b.col.push(c.r, c.g, c.b);
      b.uv.push(uv ? uv.getX(i) * 4 : 0, uv ? uv.getY(i) * 3 : 0);
      this.weigh(b, [[bone, 1]]);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) b.idx.push(base + geo.index.getX(i));
    else for (let i = 0; i < p.count; i++) b.idx.push(base + i);
  }

  private weigh(b: { si: number[]; sw: number[] }, bones: Weights) {
    for (let k = 0; k < 4; k++) {
      b.si.push(bones[k] ? index[bones[k][0]] : 0);
      b.sw.push(bones[k] ? bones[k][1] : 0);
    }
  }

  build(skeleton: THREE.Skeleton): THREE.SkinnedMesh[] {
    return [...this.parts].map(([material, b]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.si, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(b.sw, 4));
      g.setIndex(b.idx);
      g.computeVertexNormals();
      const mesh = new THREE.SkinnedMesh(g, material);
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    });
  }
}

const DOWN = new THREE.Vector3();
const X = new THREE.Vector3();
const Z = new THREE.Vector3();
const basis = new THREE.Matrix4();

/** A posable human figure: skeleton, blending between moves, limb solving. */
export class Figure {
  /** Position and facing in the world. */
  readonly root = new THREE.Group();
  /** Spins the whole body around its middle, for rolls and flips. */
  readonly spin = new THREE.Group();
  readonly rig = new THREE.Group();
  readonly bones = {} as Record<BoneName, THREE.Bone>;
  pose: Pose = makePose({});
  private from: Pose = this.pose;
  private key = '';
  private blend = 1;
  private blendTime = 0.1;
  private q = {} as Record<BoneName, THREE.Quaternion>;

  constructor(build: (b: BodyBuilder) => void) {
    this.root.add(this.spin);
    this.spin.position.y = 0.72;
    this.spin.add(this.rig);
    this.rig.position.y = -0.72;
    for (const n of BONES) {
      const b = (this.bones[n] = new THREE.Bone());
      const parent = PARENT[n];
      b.position.copy(JOINT[n]);
      if (parent) {
        b.position.sub(JOINT[parent]);
        this.bones[parent].add(b);
      } else this.rig.add(b);
      this.q[n] = new THREE.Quaternion();
    }
    this.bones.hips.updateMatrixWorld(true);
    // Rest matrices are relative to the rig, which is where the meshes live.
    const inverses = BONES.map((n) => new THREE.Matrix4().makeTranslation(JOINT[n].clone().negate()));
    const skeleton = new THREE.Skeleton(BONES.map((n) => this.bones[n]), inverses);
    const builder = new BodyBuilder();
    build(builder);
    this.rig.add(...builder.build(skeleton));
  }

  /** Move towards a pose. A new `key` starts a short blend from the current one. */
  play(key: string, target: Pose, dt: number, blendTime = 0.12) {
    if (key !== this.key) {
      this.from = this.pose;
      this.key = key;
      this.blend = 0;
      this.blendTime = blendTime;
    }
    this.blend = Math.min(1, this.blend + dt / this.blendTime);
    const t = this.blend;
    this.pose = mixPose(this.from, target, t * t * (3 - 2 * t));
    this.apply();
  }

  private apply() {
    const p = this.pose;
    const { bones, q } = this;
    const turn = (n: BoneName, r: number[], i = 0) => bones[n].quaternion.setFromEuler(new THREE.Euler(r[i], r[i + 1], r[i + 2], 'YXZ'));
    bones.hips.position.set(p.hip[0], p.hip[1], p.hip[2]);
    q.hips.copy(turn('hips', p.hip, 3));
    q.spine.copy(q.hips).multiply(turn('spine', p.spine));
    q.chest.copy(q.spine).multiply(turn('chest', p.chest));
    q.head.copy(q.chest).multiply(turn('head', p.head));

    const chestAt = new THREE.Vector3(0, BODY.spine, 0).applyQuaternion(q.hips).add(bones.hips.position);
    chestAt.add(new THREE.Vector3(0, BODY.chest, 0).applyQuaternion(q.spine));
    const upper = new THREE.Vector3(), lower = new THREE.Vector3();
    for (const [s, k] of [[1, 'L'], [-1, 'R']] as const) {
      const h = p[`hand${k}`];
      const shoulder = new THREE.Vector3(s * BODY.shoulderWide, BODY.shoulderUp, 0).applyQuaternion(q.chest).add(chestAt);
      const elbow = new THREE.Vector3(h[3], h[4], h[5]);
      solveLimb(shoulder, new THREE.Vector3(h[0], h[1], h[2]), elbow, BODY.upper, BODY.fore, upper, lower);
      elbow.negate();
      this.aim(`arm${k}`, 'chest', upper, elbow);
      this.aim(`fore${k}`, `arm${k}`, lower, elbow);
      q[`hand${k}`].copy(q[`fore${k}`]);

      const f = p[`foot${k}`];
      const hip = new THREE.Vector3(s * BODY.hipWide, 0, 0).applyQuaternion(q.hips).add(bones.hips.position);
      const knee = new THREE.Vector3(s * 0.12, 0, 1).applyQuaternion(q.hips);
      solveLimb(hip, new THREE.Vector3(f[0], f[1], f[2]), knee, BODY.thigh, BODY.shin, upper, lower);
      this.aim(`thigh${k}`, 'hips', upper, knee);
      this.aim(`shin${k}`, `thigh${k}`, lower, knee);
      const foot = bones[`foot${k}`];
      foot.quaternion.setFromEuler(new THREE.Euler(f[3], p.hip[4] * 0.5, 0, 'YXZ'));
      foot.quaternion.premultiply(q[`shin${k}`].clone().invert());
    }
  }

  /** Point a limb bone along `dir`, with its front side towards `front`. */
  private aim(bone: BoneName, parent: BoneName, dir: THREE.Vector3, front: THREE.Vector3) {
    DOWN.copy(dir).negate();
    Z.copy(front).addScaledVector(DOWN, -front.dot(DOWN));
    if (Z.lengthSq() < 1e-6) Z.set(0, 0, 1);
    Z.normalize();
    X.crossVectors(DOWN, Z);
    basis.makeBasis(X, DOWN, Z);
    this.q[bone].setFromRotationMatrix(basis);
    this.bones[bone].quaternion.copy(this.q[parent]).invert().multiply(this.q[bone]);
  }
}

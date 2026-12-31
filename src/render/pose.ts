import * as THREE from 'three';

/** Body measurements in metres. */
export const BODY = {
  hip: 0.8, hipWide: 0.088, spine: 0.13, chest: 0.16, neck: 0.22, head: 0.07,
  shoulderUp: 0.155, shoulderWide: 0.185, upper: 0.27, fore: 0.27, thigh: 0.385, shin: 0.375, ankle: 0.075,
};
const LEG = BODY.thigh + BODY.shin;

type V3 = [number, number, number];

/**
 * A full body pose. Feet and hands are points in the figure's own space and
 * get solved with inverse kinematics, so they can stay locked to the world.
 */
export interface Pose {
  /** x, y, z, then rotation: lean forward, turn, tilt. */
  hip: number[];
  spine: number[];
  chest: number[];
  head: number[];
  /** Ankle x, y, z and pitch (positive = toes down). */
  footL: number[];
  footR: number[];
  /** Wrist x, y, z and the direction the elbow points. */
  handL: number[];
  handR: number[];
}
export const PARTS = ['hip', 'spine', 'chest', 'head', 'footL', 'footR', 'handL', 'handR'] as const;

/** An arm described by angles: swing forward, out to the side, elbow bend. */
type Arm = V3;

const chestMatrix = new THREE.Matrix4();
const part = new THREE.Matrix4();
const euler = new THREE.Euler();
const v = new THREE.Vector3();

/** Position and rotation of the chest for a pose. */
export function chestOf(p: Pose, out: THREE.Matrix4) {
  const rot = (r: number[], i = 0) => part.makeRotationFromEuler(euler.set(r[i], r[i + 1], r[i + 2], 'YXZ'));
  out.makeTranslation(p.hip[0], p.hip[1], p.hip[2]);
  out.multiply(rot(p.hip, 3));
  out.multiply(part.makeTranslation(0, BODY.spine, 0));
  out.multiply(rot(p.spine));
  out.multiply(part.makeTranslation(0, BODY.chest, 0));
  return out.multiply(rot(p.chest));
}

/** Turn arm angles into a hand point and elbow direction. */
export function freeHand(p: Pose, side: 1 | -1, [swing, out, elbow]: Arm): number[] {
  chestOf(p, chestMatrix);
  const s = new THREE.Vector3(side * BODY.shoulderWide, BODY.shoulderUp, 0);
  const dir = (a: number, o: number) =>
    new THREE.Vector3(side * Math.sin(o), -Math.cos(a) * Math.cos(o), Math.sin(a) * Math.cos(o));
  const e = s.clone().addScaledVector(dir(swing, out), BODY.upper);
  const h = e.clone().addScaledVector(dir(swing + elbow, out * (1 - Math.min(1, elbow / 2.2))), BODY.fore);
  const pole = e.clone().sub(s.clone().add(h).multiplyScalar(0.5));
  if (pole.lengthSq() < 1e-5) pole.set(side * 0.3, -0.1, -1);
  h.applyMatrix4(chestMatrix);
  pole.normalize().transformDirection(chestMatrix);
  return [h.x, h.y, h.z, pole.x, pole.y, pole.z];
}

export interface PoseSpec {
  hip?: Partial<{ x: number; y: number; z: number; lean: number; turn: number; tilt: number }>;
  spine?: V3;
  chest?: V3;
  head?: V3;
  footL?: number[];
  footR?: number[];
  armL?: Arm;
  armR?: Arm;
  /** Fixed hand points; they win over arm angles. */
  handL?: number[];
  handR?: number[];
}

export function makePose(s: PoseSpec): Pose {
  const h = s.hip ?? {};
  const p: Pose = {
    hip: [h.x ?? 0, h.y ?? BODY.hip, h.z ?? 0, h.lean ?? 0, h.turn ?? 0, h.tilt ?? 0],
    spine: s.spine ?? [0, 0, 0],
    chest: s.chest ?? [0, 0, 0],
    head: s.head ?? [0, 0, 0],
    footL: s.footL ?? [BODY.hipWide + 0.02, BODY.ankle, 0, 0],
    footR: s.footR ?? [-BODY.hipWide - 0.02, BODY.ankle, 0, 0],
    handL: [], handR: [],
  };
  const pole = (side: number) => [side * 0.5, -0.4, -0.75];
  const hand = (point: number[] | undefined, arm: Arm | undefined, side: 1 | -1) =>
    point ? [...point.slice(0, 3), ...(point.length > 3 ? point.slice(3) : pole(side))] : freeHand(p, side, arm ?? [0.05, 0.16, 0.3]);
  p.handL = hand(s.handL, s.armL, 1);
  p.handR = hand(s.handR, s.armR, -1);
  return p;
}

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  if (t >= 1) return b;
  const out = {} as Pose;
  for (const k of PARTS) out[k] = a[k].map((x, i) => x + (b[k][i] - x) * t);
  return out;
}

export interface Gait {
  /** Metres covered by one full cycle (two steps). */
  length: number;
  /** Share of the cycle that a foot is on the ground. */
  duty: number;
  lift: number;
}
export const RUN: Gait = { length: 2.15, duty: 0.32, lift: 0.3 };
export const WALK: Gait = { length: 1.12, duty: 0.6, lift: 0.1 };

export const frac = (x: number) => x - Math.floor(x);
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const ease = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/**
 * Where a foot is after walking `distance` metres. While it is on the ground
 * it moves back exactly as fast as the body moves forward, so it never slides.
 */
export function step(distance: number, offset: number, g: Gait) {
  const u = frac(distance / g.length + offset);
  const half = (g.duty * g.length) / 2;
  if (u < g.duty) {
    const t = u / g.duty;
    // Heel lands first, then the heel lifts off again.
    const heel = ease((t - 0.6) / 0.4);
    return { along: half - u * g.length, up: heel * 0.09, pitch: -0.3 * (1 - ease(t / 0.18)) + heel * 0.75, down: true };
  }
  const t = (u - g.duty) / (1 - g.duty);
  // Hermite curve that leaves and lands at ground speed.
  const m = -(1 - g.duty) * g.length;
  const t2 = t * t, t3 = t2 * t;
  const along = (2 * t3 - 3 * t2 + 1) * -half + (t3 - 2 * t2 + t) * m + (-2 * t3 + 3 * t2) * half + (t3 - t2) * m;
  return {
    along,
    up: 0.09 * (1 - ease(t * 2.2)) + Math.sin(Math.PI * Math.pow(t, 0.8)) * g.lift,
    pitch: 0.75 * (1 - ease(t * 1.3)) + 0.35 * Math.sin(Math.PI * t) * (1 - t) - 0.3 * ease((t - 0.6) / 0.4),
    down: false,
  };
}

/** Hip height that lets both feet reach where they need to be. */
export function hipFor(feet: number[][], want: number, x = 0, z = 0) {
  let y = want;
  for (const f of feet) {
    const side = f[0] >= 0 ? 1 : -1;
    const flat = Math.hypot(f[0] - x - side * BODY.hipWide, f[2] - z);
    const reach = LEG * 0.992;
    if (flat < reach) y = Math.min(y, f[1] + Math.sqrt(reach * reach - flat * flat));
  }
  return y;
}

/** Bend a two-part limb so that its end meets a point. */
export function solveLimb(
  from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3, a: number, b: number,
  upper: THREE.Vector3, lower: THREE.Vector3,
) {
  v.subVectors(to, from);
  const d = Math.min(Math.max(v.length(), Math.abs(a - b) + 0.01), (a + b) * 0.999);
  v.normalize();
  const side = pole.clone().addScaledVector(v, -pole.dot(v));
  if (side.lengthSq() < 1e-8) side.set(0, 0, 1).addScaledVector(v, -v.z);
  side.normalize();
  const cos = (a * a + d * d - b * b) / (2 * a * d);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  upper.copy(v).multiplyScalar(cos).addScaledVector(side, sin);
  lower.copy(v).multiplyScalar(d).addScaledVector(upper, -a).normalize();
}

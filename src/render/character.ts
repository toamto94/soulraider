import * as THREE from 'three';
import { HANG } from '../sim/constants';
import type { Player } from '../sim/player';
import { M } from './units';

// Placeholder hero built from simple shapes and posed in code. The final model
// and its animations replace this class; nothing else depends on it.

const THIGH = 0.38;
const SHIN = 0.4;
const HIP = THIGH + SHIN;
const SHOULDER = 0.46;
const ARM = 0.28;
/** How far the model hangs below the simulated feet when the arms are up. */
const HANG_DROP = HANG * M - (HIP + SHOULDER + ARM * 2);

/** Angles in radians. Arms and legs: positive swings forward. */
interface Pose {
  y: number;
  lean: number;
  spin: number;
  spine: number;
  head: number;
  armL: number; armR: number;
  outL: number; outR: number;
  elbowL: number; elbowR: number;
  legL: number; legR: number;
  spreadL: number; spreadR: number;
  kneeL: number; kneeR: number;
}
const rest: Pose = {
  y: 0, lean: 0, spin: 0, spine: 0.04, head: 0, armL: 0.05, armR: 0.05, outL: 0.14, outR: 0.14,
  elbowL: 0.25, elbowR: 0.25, legL: 0.04, legR: -0.04, spreadL: 0.06, spreadR: 0.06, kneeL: 0.05, kneeR: 0.05,
};
const both = (arm: number, elbow: number, leg: number, knee: number): Partial<Pose> => ({
  armL: arm, armR: arm, elbowL: elbow, elbowR: elbow, legL: leg, legR: leg, kneeL: knee, kneeR: knee,
});
const mix = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

export class Character {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private arms: THREE.Group[] = [];
  private elbows: THREE.Group[] = [];
  private legs: THREE.Group[] = [];
  private knees: THREE.Group[] = [];
  private cape: THREE.Group;
  private pose: Pose = { ...rest };

  constructor() {
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b929c, roughness: 0.45, metalness: 0.6, flatShading: true });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x5e2328, roughness: 0.95, flatShading: true, side: THREE.DoubleSide });
    const leather = new THREE.MeshStandardMaterial({ color: 0x3a2f28, roughness: 0.9, flatShading: true });
    const skin = new THREE.MeshStandardMaterial({ color: 0xb98d72, roughness: 0.8, flatShading: true });

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const limb = (top: number, bottom: number, length: number) =>
      new THREE.CylinderGeometry(top, bottom, length, 7).translate(0, -length / 2, 0);

    this.body.position.y = HIP;
    this.root.add(this.body);

    add(this.body, new THREE.CylinderGeometry(0.13, 0.15, 0.16, 8).scale(1, 1, 0.75), leather);
    for (const s of [1, -1]) {
      // Daggers on the hips.
      add(this.body, new THREE.BoxGeometry(0.03, 0.22, 0.05), steel, s * 0.17, -0.08, 0).rotation.x = 0.35;
      add(this.body, new THREE.BoxGeometry(0.035, 0.08, 0.035), leather, s * 0.17, 0.06, -0.05).rotation.x = 0.35;
    }
    add(this.body, new THREE.BoxGeometry(0.15, 0.3, 0.015), cloth, 0, -0.17, 0.12);

    this.body.add(this.torso);
    add(this.torso, new THREE.CylinderGeometry(0.19, 0.125, 0.4, 8).scale(1, 1, 0.68), steel, 0, 0.25, 0);
    add(this.torso, new THREE.CylinderGeometry(0.07, 0.17, 0.09, 8).scale(1, 1, 0.75), cloth, 0, 0.48, 0);

    this.head.position.y = 0.52;
    this.torso.add(this.head);
    add(this.head, new THREE.IcosahedronGeometry(0.095, 1).scale(0.9, 1.12, 1), skin, 0, 0.1, 0.02);
    const hood = add(this.head, new THREE.SphereGeometry(0.14, 9, 7, 0, Math.PI * 2, 0, Math.PI * 0.62), cloth, 0, 0.11, -0.015);
    hood.rotation.x = -0.45;

    this.cape = new THREE.Group();
    this.cape.position.set(0, 0.46, -0.13);
    this.torso.add(this.cape);
    add(this.cape, new THREE.PlaneGeometry(0.36, 0.62, 3, 3).translate(0, -0.31, 0), cloth);

    for (const s of [1, -1]) {
      // +x is the character's left, because it faces +z.
      const arm = new THREE.Group();
      arm.position.set(s * 0.21, SHOULDER, 0);
      this.torso.add(arm);
      add(arm, new THREE.IcosahedronGeometry(0.085, 0), steel);
      add(arm, limb(0.05, 0.042, ARM), cloth);
      const elbow = new THREE.Group();
      elbow.position.y = -ARM;
      arm.add(elbow);
      add(elbow, limb(0.048, 0.036, ARM - 0.05), steel);
      add(elbow, new THREE.IcosahedronGeometry(0.045, 0), leather, 0, -ARM + 0.03, 0);
      this.arms.push(arm);
      this.elbows.push(elbow);

      const leg = new THREE.Group();
      leg.position.set(s * 0.085, 0, 0);
      this.body.add(leg);
      add(leg, limb(0.08, 0.055, THIGH), leather);
      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      leg.add(knee);
      add(knee, new THREE.IcosahedronGeometry(0.06, 0), steel);
      add(knee, limb(0.055, 0.042, SHIN - 0.05), steel);
      add(knee, new THREE.BoxGeometry(0.085, 0.07, 0.2), leather, 0, -SHIN + 0.035, 0.045);
      this.legs.push(leg);
      this.knees.push(knee);
    }
  }

  /** @param alpha fraction of the way from the previous tick to this one */
  update(p: Player, alpha: number, dt: number, time: number) {
    const { pose: target, grounded, rate } = targetPose(p, p.ticks + alpha, time);
    if (grounded) {
      const reach = (leg: number, knee: number) => THIGH * Math.cos(leg) + SHIN * Math.cos(knee - leg);
      target.y += Math.max(reach(target.legL, target.kneeL), reach(target.legR, target.kneeR)) - HIP;
    }
    const k = 1 - Math.exp(-dt * rate);
    const c = this.pose;
    for (const key of Object.keys(c) as (keyof Pose)[]) c[key] += (target[key] - c[key]) * k;
    // A spin is a full turn, so it must never be blended back.
    c.spin = target.spin;

    this.body.position.y = HIP + c.y;
    this.body.rotation.x = c.lean + c.spin;
    this.torso.rotation.x = c.spine;
    this.head.rotation.x = c.head - (c.lean + c.spine) * 0.6;
    const arm = (i: number, swing: number, out: number, elbow: number) => {
      this.arms[i].rotation.set(-swing, 0, i === 0 ? out : -out);
      this.elbows[i].rotation.x = -elbow;
    };
    arm(0, c.armL, c.outL, c.elbowL);
    arm(1, c.armR, c.outR, c.elbowR);
    const leg = (i: number, swing: number, spread: number, knee: number) => {
      this.legs[i].rotation.set(-swing, 0, i === 0 ? spread : -spread);
      this.knees[i].rotation.x = knee;
    };
    leg(0, c.legL, c.spreadL, c.kneeL);
    leg(1, c.legR, c.spreadR, c.kneeR);

    const wind = Math.min(1.1, Math.max(0, p.speed) * 0.011 + Math.max(0, -p.vy) * 0.008);
    this.cape.rotation.x += (0.1 + wind + Math.sin(time * 9) * wind * 0.12 - this.cape.rotation.x) * (1 - Math.exp(-dt * 8));
  }
}

function targetPose(p: Player, t: number, time: number): { pose: Pose; grounded: boolean; rate: number } {
  let grounded = true;
  let rate = 16;
  let o: Partial<Pose> = {};
  const hanging: Partial<Pose> = { ...both(3.05, 0.08, 0.12, 0.3), outL: -0.02, outR: -0.02, y: HANG_DROP, head: -0.3 };

  switch (p.state) {
    case 'stand': {
      const b = Math.sin(time * 1.8);
      o = { spine: 0.04 + b * 0.015, armL: 0.05 + b * 0.02, armR: 0.05 - b * 0.02 };
      break;
    }
    case 'run': case 'walk': case 'walkBack': {
      const run = p.state === 'run';
      const phase = run ? (p.runTicks / 22) * Math.PI * 2 : (t / 34) * Math.PI * 2 * (p.state === 'walkBack' ? -1 : 1);
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const swing = run ? 0.85 : 0.42;
      const lift = run ? 1.45 : 0.6;
      o = {
        lean: run ? 0.2 : 0.05,
        legL: s * swing + (run ? 0.15 : 0), legR: -s * swing + (run ? 0.15 : 0),
        kneeL: 0.15 + Math.max(0, c) * lift, kneeR: 0.15 + Math.max(0, -c) * lift,
        armL: -s * swing * 0.8, armR: s * swing * 0.8,
        elbowL: run ? 1.4 : 0.35, elbowR: run ? 1.4 : 0.35,
        y: run ? Math.abs(c) * 0.05 : 0,
      };
      rate = 24;
      break;
    }
    case 'stepLeft': case 'stepRight': {
      const w = 0.5 + 0.5 * Math.sin((t / 20) * Math.PI * 2);
      o = { spreadL: 0.05 + w * 0.28, spreadR: 0.05 + w * 0.28, kneeL: 0.2, kneeR: 0.2, legL: 0.1, legR: 0.1 };
      break;
    }
    case 'hopBack': {
      const hop = t >= 3 && t <= 12 ? Math.sin(((t - 3) / 9) * Math.PI) : 0;
      o = { ...both(0.3, 0.6, 0.35, 0.6), legR: 0.05 - hop * 0.4, spine: 0.15, y: hop * 0.12 };
      break;
    }
    case 'roll': {
      const k = Math.min(1, t / 13);
      const tuck = Math.sin(Math.min(1, t / 17) * Math.PI);
      o = { ...both(0.8 * tuck, 1.6 * tuck, 1.9 * tuck, 2.2 * tuck), spine: 0.7 * tuck, spin: k * Math.PI * 2, y: -0.42 * tuck };
      grounded = false;
      rate = 26;
      break;
    }
    case 'crouchJump':
      o = { ...both(-0.7, 0.3, 0.85, 1.5), spine: 0.35 };
      rate = 22;
      break;
    case 'land':
      o = { ...both(0.3, 0.6, 0.8, 1.45), spine: 0.35, outL: 0.4, outR: 0.4 };
      rate = 26;
      break;
    case 'jumpForward': {
      grounded = false;
      const falling = p.vy < 0;
      o = falling
        ? { ...both(1.5, 0.3, 0.7, 0.5), legR: 0.25, lean: 0.05, outL: 0.3, outR: 0.3 }
        : { lean: 0.3, armL: 1.9, armR: -0.5, legL: -0.5, legR: 1.2, kneeL: 0.7, kneeR: 1.0, elbowL: 0.3, elbowR: 0.4 };
      if (falling && p.vy < -60) o = { ...o, armL: 2.3, armR: 2.3 };
      break;
    }
    case 'jumpBack': case 'jumpLeft': case 'jumpRight': {
      grounded = false;
      const tuck = Math.min(1, t / 6) * Math.min(1, Math.max(0, (30 - t) / 8));
      o = { ...both(0.7, 0.6, 0.3 + tuck * 0.9, 0.3 + tuck * 1.3), outL: 0.6, outR: 0.6 };
      break;
    }
    case 'jumpUp': {
      grounded = false;
      const up = Math.min(1, t / 8);
      o = { ...hanging, ...both(3.05 * up, 0.1, 0, 0.2), y: HANG_DROP * mix(0, 1, (t - 5) / 14) };
      rate = 20;
      break;
    }
    case 'fall': {
      grounded = false;
      const flail = Math.min(1, Math.max(0, (-p.vy - 60) / 60));
      const s = Math.sin(time * 14) * 0.5 * flail;
      o = { ...both(1.0, 0.4, 0.25, 0.4), armL: 1.0 + s + flail, armR: 1.0 - s + flail, outL: 0.6, outR: 0.6, legL: 0.3 - s, legR: 0.1 + s };
      break;
    }
    case 'hang':
      grounded = false;
      o = { ...hanging, legL: 0.12 + Math.sin(time * 2.2) * 0.05, legR: 0.12 + Math.sin(time * 2.2 + 0.6) * 0.05 };
      break;
    case 'shimmyLeft': case 'shimmyRight': {
      grounded = false;
      const s = Math.sin((t / 22) * Math.PI * 2);
      o = { ...hanging, outL: 0.12 + s * 0.16, outR: 0.12 - s * 0.16, spreadL: 0.08 + s * 0.1, spreadR: 0.08 - s * 0.1 };
      break;
    }
    case 'pullUp': {
      grounded = false;
      const k = t / 34;
      const press = mix(0, 1, (k - 0.1) / 0.55);
      const step = mix(0, 1, (k - 0.5) / 0.25) * mix(1, 0, (k - 0.78) / 0.22);
      o = {
        y: HANG_DROP * (1 - press) - step * 0.25, lean: 0.45 * step + 0.15 * press * (1 - step),
        armL: mix(3.05, 0.2, press), armR: mix(3.05, 0.2, press),
        elbowL: Math.sin(press * Math.PI) * 1.6, elbowR: Math.sin(press * Math.PI) * 1.6,
        legL: 0.1 + step * 1.7, kneeL: 0.2 + step * 1.9, legR: 0.1 + step * 0.5, kneeR: 0.2 + step * 1.4,
      };
      rate = 22;
      break;
    }
    case 'vault': {
      grounded = false;
      const k = Math.sin(Math.min(1, t / 20) * Math.PI);
      o = { ...both(1.2 * k, 0.5 * k, 0.3 * k, 0.5 * k), legL: 1.7 * k, kneeL: 1.9 * k, lean: 0.4 * k };
      break;
    }
    case 'ladder': case 'ladderUp': case 'ladderDown': case 'ladderLeft': case 'ladderRight': {
      grounded = false;
      const s = Math.sin((p.y / 256) * Math.PI * 2);
      const side = p.state === 'ladderLeft' || p.state === 'ladderRight' ? Math.sin((t / 20) * Math.PI * 2) : 0;
      o = {
        y: HANG_DROP * 0.55, armL: 2.45 + s * 0.4, armR: 2.45 - s * 0.4, elbowL: 0.75 - s * 0.6, elbowR: 0.75 + s * 0.6,
        legL: 0.75 - s * 0.5, legR: 0.75 + s * 0.5, kneeL: 1.15 - s * 0.7, kneeR: 1.15 + s * 0.7,
        outL: 0.1 + side * 0.2, outR: 0.1 - side * 0.2, head: -0.25,
      };
      break;
    }
    case 'blockGrab':
      o = { ...both(1.35, 0.35, 0, 0.3), legL: 0.35, legR: -0.35, spine: 0.15, kneeL: 0.6, kneeR: 0.35 };
      break;
    case 'blockPush': case 'blockPull': {
      const push = p.state === 'blockPush';
      const s = Math.sin((t / 22.5) * Math.PI * 2);
      o = {
        ...both(1.5, push ? 0.5 : 0.1, 0, 0.4), lean: push ? 0.45 : -0.3, legL: s * 0.55, legR: -s * 0.55,
        kneeL: 0.6 + s * 0.3, kneeR: 0.6 - s * 0.3,
      };
      break;
    }
    case 'dead':
      grounded = false;
      o = { ...both(0.6, 0.5, 0.3, 0.7), lean: 1.45, y: -0.64, outL: 0.8, outR: 0.5 };
      rate = 9;
  }
  return { pose: { ...rest, ...o }, grounded, rate };
}

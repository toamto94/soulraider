import { HANG, JUMP } from '../sim/constants';
import { THROW_TICKS, type Game } from '../sim/game';
import { PICKUP_TICKS, USE_TICKS, wrapAngle, type Player } from '../sim/player';
import {
  BODY, chestOf, clamp01, ease, hipFor, makePose, RUN, step, WALK, type Gait, type Pose, type PoseSpec,
} from './pose';
import * as THREE from 'three';
import { M } from './units';

export interface Move {
  /** Changes when a new move starts, which triggers a blend. */
  key: string;
  pose: Pose;
  blend: number;
  /** Whole-body rotation: forward flip, sideways flip, height of the pivot. */
  flip: number;
  roll: number;
  pivot: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAll = (a: number[], b: number[], t: number) => a.map((x, i) => x + (b[i] - x) * t);
const TAU = Math.PI * 2;
const WIDE = BODY.hipWide;
const GROUND = BODY.ankle;

export interface Clock {
  /** Ticks into the current state, between ticks included. */
  t: number;
  /** Metres walked. */
  walked: number;
  time: number;
  /** Metres that the feet have turned on the spot. */
  turned: number;
  /** Leaning into a curve. */
  bank: number;
}

/** Legs walking or running over `distance` metres; the feet never slide. */
export function legs(distance: number, g: Gait, width: number, shift = 0) {
  const foot = (offset: number, side: number) => {
    const s = step(distance, offset, g);
    return [side * width, GROUND + s.up, s.along + shift, s.pitch];
  };
  return [foot(0, 1), foot(0.5, -1)];
}

export function heroMove(p: Player, c: Clock): Move {
  const { t, time } = c;
  let s: PoseSpec = {};
  let blend = 0.12;
  let key: string = p.state;
  let flip = 0, roll = 0, pivot = 0.8;
  const breath = Math.sin(time * 1.9);

  switch (p.state) {
    case 'stand': {
      const turning = step(c.turned, 0, { length: 0.5, duty: 0.5, lift: 0.06 });
      const other = step(c.turned, 0.5, { length: 0.5, duty: 0.5, lift: 0.06 });
      const lift = (x: { up: number; down: boolean }) => (x.down ? 0 : Math.max(0, x.up - 0.02) * 0.8);
      s = {
        hip: { y: 0.755 + breath * 0.004, turn: 0.22, lean: 0.03 },
        spine: [0.07 + breath * 0.012, -0.08, 0], chest: [0.05 + breath * 0.018, -0.1, 0], head: [-0.1, -0.03 + Math.sin(time * 0.5) * 0.06, 0],
        footL: [WIDE + 0.05, GROUND + lift(turning), -0.07, 0], footR: [-WIDE - 0.05, GROUND + lift(other), 0.12, 0],
        armL: [0.12 + breath * 0.02, 0.24, 0.55], armR: [0.02 - breath * 0.02, 0.24, 0.5],
      };
      blend = 0.16;
      break;
    }
    case 'run': {
      const [footL, footR] = legs(c.walked, RUN, 0.055, 0.02);
      const f = (c.walked / RUN.length) * TAU;
      const mid = 0.16 * TAU;
      const y = hipFor([footL, footR], 0.765 - 0.03 * Math.cos(2 * (f - mid)));
      s = {
        hip: { y, lean: 0.13, turn: -0.2 * Math.cos(f), tilt: 0.05 * Math.sin(f) - c.bank * 0.6 },
        spine: [0.1, 0.16 * Math.cos(f), -c.bank * 0.3], chest: [0.09, 0.22 * Math.cos(f), -c.bank * 0.2], head: [-0.24, -0.16 * Math.cos(f), c.bank * 0.5],
        footL, footR,
        armL: [-0.1 - 0.8 * Math.cos(f), 0.2, 1.45 - 0.25 * Math.cos(f)], armR: [-0.1 + 0.8 * Math.cos(f), 0.2, 1.45 + 0.25 * Math.cos(f)],
      };
      break;
    }
    case 'walk': case 'walkBack': {
      const back = p.state === 'walkBack';
      const d = back ? -c.walked : c.walked;
      const [footL, footR] = legs(d, WALK, 0.07);
      const f = (d / WALK.length) * TAU;
      const y = hipFor([footL, footR], 0.775 + 0.012 * Math.cos(2 * (f - 0.3 * TAU)));
      s = {
        hip: { y, lean: 0.04, turn: -0.12 * Math.cos(f), tilt: 0.035 * Math.sin(f) },
        spine: [0.08, 0.1 * Math.cos(f), 0], chest: [0.06, 0.12 * Math.cos(f), 0], head: [-0.12, -0.08 * Math.cos(f), 0],
        footL, footR,
        armL: [0.05 - 0.38 * Math.cos(f), 0.18, 0.45], armR: [0.05 + 0.38 * Math.cos(f), 0.18, 0.45],
      };
      blend = 0.18;
      break;
    }
    case 'stepLeft': case 'stepRight': {
      const dir = p.state === 'stepLeft' ? 1 : -1;
      const g = { length: 0.5, duty: 0.55, lift: 0.05 };
      const l = step(c.walked, 0, g), r = step(c.walked, 0.5, g);
      const footL = [WIDE + 0.07 + l.along * dir, GROUND + (l.down ? 0 : l.up * 0.7), 0.02, 0];
      const footR = [-WIDE - 0.07 + r.along * dir, GROUND + (r.down ? 0 : r.up * 0.7), 0.02, 0];
      s = { hip: { y: hipFor([footL, footR], 0.74), lean: 0.05 }, spine: [0.08, 0, 0], footL, footR, armL: [0.2, 0.35, 0.6], armR: [0.2, 0.35, 0.6] };
      break;
    }
    case 'hopBack': {
      const h = t >= 3 && t <= 13 ? Math.sin(((t - 3) / 10) * Math.PI) : 0;
      const low = t < 3 || t > 12 ? 0.12 : 0;
      s = {
        hip: { y: 0.72 - low + h * 0.12, lean: 0.12 }, spine: [0.2, 0, 0], head: [-0.2, 0, 0],
        footL: [0.12, GROUND + h * 0.17, 0.14 + h * 0.06, -h * 0.3], footR: [-0.12, GROUND + h * 0.22, -0.02, h * 0.4],
        armL: [0.5, 0.45, 0.9], armR: [0.5, 0.45, 0.9],
      };
      blend = 0.07;
      break;
    }
    case 'roll': {
      const k = clamp01(t / 14);
      const tuck = ease(t / 4) * (1 - ease((t - 13) / 6));
      flip = ease(k) * TAU;
      pivot = lerp(0.8, 0.36, tuck);
      s = {
        hip: { y: lerp(0.75, 0.3, tuck), lean: 0.5 * tuck }, spine: [0.55 * tuck, 0, 0], chest: [0.5 * tuck, 0, 0], head: [0.5 * tuck, 0, 0],
        footL: [0.1, lerp(GROUND, 0.12, tuck), lerp(0.05, 0.2, tuck), 0.3 * tuck], footR: [-0.1, lerp(GROUND, 0.16, tuck), lerp(-0.02, 0.24, tuck), 0.3 * tuck],
        armL: [1.1 * tuck, 0.3, 1.4], armR: [1.1 * tuck, 0.3, 1.4],
      };
      blend = 0.05;
      break;
    }
    case 'crouchJump': {
      const k = ease(t / 4);
      s = {
        hip: { y: lerp(0.74, 0.52, k), z: -0.05 * k, lean: 0.35 * k }, spine: [0.22 * k, 0, 0], chest: [0.12 * k, 0, 0], head: [-0.4 * k, 0, 0],
        footL: [0.13, GROUND, 0.03, 0], footR: [-0.13, GROUND, -0.03, 0], armL: [-0.9 * k, 0.25, 0.4], armR: [-0.9 * k, 0.25, 0.4],
      };
      blend = 0.06;
      break;
    }
    case 'land': {
      const k = 1 - ease((t - 1) / 6);
      s = {
        hip: { y: lerp(0.74, 0.5, k), z: -0.05 * k, lean: 0.32 * k }, spine: [0.25 * k, 0, 0], head: [-0.3 * k, 0, 0],
        footL: [0.13, GROUND, 0.1, 0], footR: [-0.13, GROUND, -0.04, 0], armL: [0.4 * k, 0.6 * k + 0.2, 0.6], armR: [0.3 * k, 0.6 * k + 0.2, 0.6],
      };
      blend = 0.05;
      break;
    }
    case 'jumpForward': {
      const k = clamp01((JUMP.run.up - p.vy) / (JUMP.run.up * 2));
      const go = ease(k * 2.6), come = ease((k - 0.45) / 0.45);
      const footL = lerpAll(lerpAll([0.08, 0.3, 0.2, 0.2], [0.09, 0.5, 0.36, 0.35], go), [0.1, 0.16, 0.24, -0.25], come);
      const footR = lerpAll(lerpAll([-0.08, 0.1, -0.35, 0.9], [-0.09, 0.4, -0.46, 1.1], go), [-0.1, 0.2, 0.08, 0.1], come);
      s = {
        hip: { y: 0.86, lean: lerp(0.28, 0.08, come), turn: lerp(-0.25, 0, come) }, spine: [0.08, 0.1, 0], chest: [lerp(0, 0.15, come), 0.1 * (1 - come), 0], head: [-0.25, 0, 0],
        footL, footR, armL: [lerp(-0.9, 0.9, come), lerp(0.4, 0.8, come), 0.5], armR: [lerp(1.6, 1.1, come), lerp(0.25, 0.8, come), 0.6],
      };
      if (p.reaching) {
        s.handL = [0.15, lerp(1.35, 1.58, go), 0.42];
        s.handR = [-0.15, lerp(1.4, 1.6, go), 0.42];
      }
      key += p.reaching ? 'Reach' : '';
      blend = 0.1;
      break;
    }
    case 'jumpBack': case 'jumpLeft': case 'jumpRight': {
      const k = ease((t - 1) / 25);
      const tuck = Math.sin(clamp01(t / 27) * Math.PI);
      if (p.state === 'jumpBack') flip = -k * TAU;
      else roll = (p.state === 'jumpLeft' ? -1 : 1) * k * TAU;
      pivot = 0.85;
      s = {
        hip: { y: 0.82, lean: 0.25 * tuck }, spine: [0.3 * tuck, 0, 0], chest: [0.2 * tuck, 0, 0],
        footL: [0.1, lerp(0.12, 0.5, tuck), 0.16 * tuck, 0.5], footR: [-0.1, lerp(0.12, 0.44, tuck), 0.22 * tuck, 0.5],
        armL: [1.0 * tuck + 0.4, 0.5, 1.1], armR: [1.0 * tuck + 0.4, 0.5, 1.1],
      };
      blend = 0.06;
      break;
    }
    case 'jumpUp': {
      const up = ease(t / 6), hang = ease((t - 5) / 10);
      s = {
        hip: { y: lerp(0.8, 0.48, hang) }, chest: [-0.1 * up, 0, 0], head: [-0.4 * up, 0, 0],
        footL: [0.1, lerp(GROUND, -0.24, hang), -0.05, 0.9 * up], footR: [-0.1, lerp(GROUND, -0.2, hang), -0.12, 1.0 * up],
        handL: [0.18, lerp(lerp(0.8, 1.66, up), 1.42, hang), 0.2], handR: [-0.18, lerp(lerp(0.8, 1.66, up), 1.42, hang), 0.2],
      };
      blend = 0.08;
      break;
    }
    case 'fall': {
      const panic = clamp01((-p.vy - 50) / 60);
      const w = Math.sin(time * 13) * panic;
      s = {
        hip: { y: 0.84, lean: 0.12 }, spine: [0.1, 0, 0], head: [0.15 - 0.3 * panic, 0, 0],
        footL: [0.12, 0.2 + w * 0.12, 0.16 + w * 0.14, 0.3], footR: [-0.12, 0.26 - w * 0.12, -0.08 - w * 0.14, 0.5],
        armL: [0.8 + panic * 0.9 + w * 0.5, 0.7, 0.6], armR: [0.8 + panic * 0.9 - w * 0.5, 0.7, 0.6],
      };
      if (p.reaching) { s.handL = [0.17, 1.5, 0.3]; s.handR = [-0.17, 1.5, 0.3]; }
      key += p.reaching ? 'Reach' : '';
      blend = 0.18;
      break;
    }
    case 'hang': case 'shimmyLeft': case 'shimmyRight': {
      const edge = HANG * M;
      const dir = p.state === 'shimmyLeft' ? 1 : p.state === 'shimmyRight' ? -1 : 0;
      const g = { length: 0.5, duty: 0.6, lift: 0.05 };
      const l = step(c.walked, 0, g), r = step(c.walked, 0.5, g);
      const sway = Math.sin(time * 2.1) * (dir ? 0 : 0.03);
      const hop = (x: { down: boolean; up: number }) => (x.down || !dir ? 0 : x.up * 0.6);
      s = {
        hip: { x: sway * 0.6, y: 0.46, z: -0.02, tilt: sway }, chest: [-0.05, 0, 0], head: [-0.35, dir * 0.4, 0],
        handL: [0.17 + l.along * dir, edge + hop(l), 0.225, 0.5, -0.5, -0.4], handR: [-0.17 + r.along * dir, edge + hop(r), 0.225, -0.5, -0.5, -0.4],
        footL: [0.1 + r.along * dir * 0.6 + sway, -0.26, 0.1, 0.4], footR: [-0.1 + l.along * dir * 0.6 + sway, -0.2, 0.12, 0.4],
      };
      break;
    }
    case 'pullUp': case 'vault': {
      const k = clamp01(t / p.climbTicks);
      const ay = (p.anchor.y - p.y) * M;
      const az = ((p.anchor.x - p.x) * Math.sin(p.yaw) + (p.anchor.z - p.z) * Math.cos(p.yaw)) * M;
      const over = ease((k - 0.62) / 0.3);
      const pull = p.state === 'pullUp';
      const start = pull ? 0.46 : 0.76;
      const knee = ease((k - (pull ? 0.42 : 0.2)) / 0.25);
      const stand = ease((k - 0.7) / 0.3);
      const y = lerp(lerp(start, 0.6, ease(k / 0.6)), 0.76, stand);
      const low = pull ? -0.28 : GROUND;
      s = {
        hip: { y, z: lerp(-0.04, 0, stand), lean: 0.6 * Math.sin(clamp01(k * 1.1) * Math.PI) }, spine: [0.2 * Math.sin(k * Math.PI), 0, 0], head: [-0.35 * (1 - stand), 0, 0],
        footL: lerpAll([0.1, low, pull ? 0.08 : 0, 0.5], lerpAll([0.12, ay + GROUND, az + 0.12, 0], [0.11, GROUND, 0.06, 0], stand), knee),
        footR: lerpAll([-0.1, low + 0.05, pull ? 0.08 : -0.05, 0.7], [-0.11, GROUND, -0.04, 0], ease((k - 0.6) / 0.35)),
        handL: [0.19, ay + 0.03, az + 0.05, 0.6, 0.3, -0.7], handR: [-0.19, ay + 0.03, az + 0.05, -0.6, 0.3, -0.7],
      };
      const free = makePose({ ...s, handL: undefined, handR: undefined, armL: [0.2, 0.25, 0.6], armR: [0.2, 0.25, 0.6] });
      s.handL = lerpAll(s.handL!, free.handL, over);
      s.handR = lerpAll(s.handR!, free.handR, over);
      blend = 0.08;
      break;
    }
    case 'ladder': case 'ladderUp': case 'ladderDown': case 'ladderLeft': case 'ladderRight': {
      key = 'ladder';
      const g = { length: 0.62, duty: 0.55, lift: 0.07 };
      const across = p.state === 'ladderLeft' ? 1 : p.state === 'ladderRight' ? -1 : 0;
      const d = across ? c.walked * 1.2 : p.y * M;
      const l = step(d, 0, g), r = step(d, 0.5, g);
      const off = (x: { down: boolean }, v: number) => (x.down ? 0 : v);
      const put = (x: number, yy: number, q: ReturnType<typeof step>, z: number) =>
        [x + (across ? q.along * across : 0), yy + (across ? 0 : q.along), z - off(q, Math.sin(clamp01(q.up * 8)) * 0.05)];
      const sway = Math.sin((d / 0.62) * TAU);
      s = {
        hip: { x: sway * 0.02, y: 0.62, z: -0.13, lean: 0.06, tilt: sway * 0.06 }, spine: [0.04, -sway * 0.08, 0], head: [-0.3, 0, 0],
        handL: [...put(0.17, 1.24, l, 0.15), 0.6, -0.6, -0.3], handR: [...put(-0.17, 1.24, r, 0.15), -0.6, -0.6, -0.3],
        footL: [...put(0.12, 0.16, r, 0.07), 0.15], footR: [...put(-0.12, 0.16, l, 0.07), 0.15],
      };
      break;
    }
    case 'blockGrab': case 'blockPush': case 'blockPull': {
      const pull = p.state === 'blockPull';
      const still = p.state === 'blockGrab';
      const [footL, footR] = legs(pull ? -c.walked : c.walked, { length: 0.8, duty: 0.62, lift: 0.07 }, 0.1, pull ? 0.02 : -0.22);
      s = {
        hip: { y: 0.62, z: pull ? -0.24 : -0.2, lean: pull ? 0.05 : 0.42 }, spine: [pull ? -0.1 : 0.15, 0, 0], head: [-0.4, 0, 0],
        footL: still ? [0.11, GROUND, 0.02, 0] : footL, footR: still ? [-0.11, GROUND, -0.42, 0.45] : footR,
        handL: [0.21, 0.98, 0.17, 0.7, -0.5, -0.2], handR: [-0.21, 0.98, 0.17, -0.7, -0.5, -0.2],
      };
      key = still ? 'blockGrab' : p.state;
      blend = 0.15;
      break;
    }
    case 'useSwitch': {
      const k = t / USE_TICKS;
      const pull = ease((k - 0.35) / 0.25);
      const gone = ease((k - 0.75) / 0.25);
      s = {
        hip: { y: lerp(0.76, 0.66, pull * (1 - gone)), lean: 0.08, turn: 0.15 }, spine: [0.1 * pull, 0.1, 0], head: [-0.1, 0, 0],
        footL: [0.12, GROUND, -0.1, 0], footR: [-0.12, GROUND, 0.1, 0], armL: [0.1, 0.25, 0.5],
      };
      const free = makePose({ ...s, armR: [0.05, 0.25, 0.5] });
      s.handR = lerpAll([-0.02, lerp(1.22, 0.86, pull), 0.27, -0.6, -0.6, -0.2], free.handR, Math.max(gone, 1 - ease(k / 0.25)));
      break;
    }
    case 'pickUp': {
      const k = Math.sin(clamp01(t / PICKUP_TICKS) * Math.PI);
      const down = ease(k * 1.4);
      s = {
        hip: { y: lerp(0.755, 0.42, down), z: -0.06 * down, lean: 0.45 * down }, spine: [0.3 * down, 0, 0], head: [-0.1, 0, 0],
        footL: [0.13, GROUND, -0.18 * down, 0.7 * down], footR: [-0.12, GROUND, 0.16, 0], armL: [0.4, 0.3, 0.6],
      };
      const free = makePose({ ...s, armR: [0.1, 0.25, 0.5] });
      s.handR = lerpAll(free.handR, [-0.05, 0.12, 0.36, -0.6, 0.1, -0.4], down);
      break;
    }
    case 'dead': {
      const k = ease(t / 9), fall = ease((t - 7) / 14);
      s = {
        hip: { y: lerp(lerp(0.72, 0.42, k), 0.13, fall), z: lerp(0, 0.16, fall), lean: lerp(0.15, 1.42, fall), tilt: 0.18 * fall },
        spine: [0.3 * k * (1 - fall), 0.12 * fall, 0], chest: [0.2 * k * (1 - fall), 0, 0], head: [0.4 * k - 0.3 * fall, 0.5 * fall, 0],
        footL: [0.13, GROUND, lerp(-0.08, -0.52, fall), lerp(0.4, 1.5, fall)], footR: [-0.11, GROUND, lerp(-0.2, -0.36, fall), lerp(0.6, 1.4, fall)],
        handL: [0.34, lerp(0.5, 0.06, fall), lerp(0.25, 0.72, fall)], handR: [-0.26, lerp(0.42, 0.06, fall), lerp(0.2, 0.4, fall)],
      };
      blend = 0.1;
    }
  }
  return { key, pose: makePose(s), blend, flip, roll, pivot };
}

/** One hand over a full left-right throwing cycle, relative to the shoulder. */
const THROW_KEYS: [number, [number, number, number]][] = [
  [0, [0.1, 0.16, -0.12]],
  [0.09, [0.13, 0.2, -0.2]], // wound up, blade behind the ear
  [0.2, [0.0, 0.06, 0.5]], // release
  [0.31, [-0.12, -0.16, 0.45]], // follow through
  [0.5, [-0.05, -0.36, 0.24]],
  [0.72, [0.07, -0.46, -0.05]], // draw the next one from the thigh
  [1, [0.1, 0.16, -0.12]],
];
function throwPoint(phase: number) {
  for (let i = 1; i < THROW_KEYS.length; i++) {
    const [b, to] = THROW_KEYS[i];
    if (phase > b) continue;
    const [a, from] = THROW_KEYS[i - 1];
    return lerpAll(from, to, ease((phase - a) / (b - a)));
  }
  return THROW_KEYS[0][1];
}

const chest = new THREE.Matrix4();

/** Lays the throwing motion of the upper body over whatever the legs do. */
export function addThrow(pose: Pose, game: Game, alpha: number, weight: number): { pose: Pose; armed: [boolean, boolean] } {
  if (weight < 0.01) return { pose, armed: [false, false] };
  const u = game.throwTicks >= 0 ? clamp01((game.throwTicks + alpha) / THROW_TICKS) : 1;
  const active = game.throwHand;
  const phase = [0, 1].map((h) => (h === active ? u * 0.5 : 0.5 + u * 0.5));
  const side = active === 0 ? 1 : -1;
  const aim = wrapAngle(game.aimYaw);
  // Wind the body up, then whip it round.
  const whip = u < 0.18 ? 0.42 * ease(u / 0.18) : lerp(0.42, -0.38, ease((u - 0.18) / 0.24)) * (1 - ease((u - 0.6) / 0.4));
  const out: Pose = { ...pose, spine: [...pose.spine], chest: [...pose.chest], head: [...pose.head] };
  const twist = Math.max(-1.1, Math.min(1.1, aim)) - pose.hip[4];
  out.spine[1] = lerp(pose.spine[1], twist * 0.4 + whip * side * 0.4, weight);
  out.chest[1] = lerp(pose.chest[1], twist * 0.5 + whip * side * 0.6, weight);
  out.chest[0] = lerp(pose.chest[0], 0.04 + Math.max(0, -whip) * 0.35 - game.aimPitch * 0.4, weight);
  out.head[1] = lerp(pose.head[1], (aim - twist * 0.9) * 0.7 - whip * side * 0.8, weight);
  chestOf(out, chest);
  const sin = Math.sin(aim), cos = Math.cos(aim), up = Math.sin(game.aimPitch);
  const armed: [boolean, boolean] = [false, false];
  [1, -1].forEach((s, h) => {
    const [x, y, z] = throwPoint(phase[h]);
    const shoulder = new THREE.Vector3(s * BODY.shoulderWide, BODY.shoulderUp, 0).applyMatrix4(chest);
    const px = shoulder.x + x * s * cos + z * sin;
    const pz = shoulder.z - x * s * sin + z * cos;
    const point = [px, shoulder.y + y + up * Math.max(0, z), pz, s * 0.8, -0.35, -0.35];
    out[h === 0 ? 'handL' : 'handR'] = lerpAll(pose[h === 0 ? 'handL' : 'handR'], point, weight);
    armed[h] = phase[h] < 0.2 || phase[h] > 0.74;
  });
  return { pose: out, armed };
}

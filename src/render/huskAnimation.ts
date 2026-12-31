import { ATTACK_TICKS, RISE_TICKS, STRIKE_TICK, type Enemy } from '../sim/enemy';
import { legs } from './heroAnimation';
import { BODY, clamp01, ease, hipFor, makePose, type Pose, type PoseSpec } from './pose';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const G = BODY.ankle;

/** A dragging, uneven walk; also free of sliding, like the hero's. */
const SHAMBLE = { length: 1.05, duty: 0.6, lift: 0.07 };

export function huskMove(e: Enemy, t: number, walked: number, time: number): { key: string; pose: Pose; blend: number } {
  const seed = e.spawn.x * 0.001;
  let s: PoseSpec = {};
  let blend = 0.2;
  switch (e.state) {
    case 'idle': {
      const b = Math.sin(time * 1.1 + seed);
      s = {
        hip: { y: 0.72, lean: 0.12, tilt: 0.05 * b }, spine: [0.3 + b * 0.03, 0, 0.05 * b], chest: [0.2, 0, 0], head: [0.25, Math.sin(time * 0.4 + seed) * 0.3, 0.15],
        footL: [0.14, G, 0.06, 0], footR: [-0.13, G, -0.08, 0], armL: [0.45, 0.1, 0.2], armR: [0.3 + b * 0.04, 0.12, 0.15],
      };
      break;
    }
    case 'buried':
    case 'rising': {
      // Arms first, then the rest heaves itself out.
      const k = ease(t / RISE_TICKS), claw = Math.sin(t * 0.55);
      s = {
        hip: { y: lerp(0.5, 0.72, k), lean: lerp(0.75, 0.15, k), tilt: 0.12 * claw * (1 - k) }, spine: [lerp(0.5, 0.25, k), 0.15 * claw * (1 - k), 0], chest: [lerp(0.3, 0.15, k), 0, 0], head: [lerp(-0.9, -0.2, k), 0.2 * claw * (1 - k), 0.1],
        footL: [0.14, G, lerp(-0.1, 0.1, k), 0], footR: [-0.14, G, -0.1, 0.3 * (1 - k)], armL: [lerp(2.7 + claw * 0.35, 0.6, k), 0.35, lerp(0.35, 0.5, k)], armR: [lerp(2.6 - claw * 0.35, 0.4, k), 0.35, lerp(0.3, 0.4, k)],
      };
      blend = 0.05;
      break;
    }
    case 'chase': {
      const [footL, footR] = legs(walked, SHAMBLE, 0.11);
      const f = (walked / SHAMBLE.length) * Math.PI * 2;
      s = {
        hip: { y: hipFor([footL, footR], 0.73), lean: 0.2, turn: -0.16 * Math.cos(f), tilt: 0.1 * Math.sin(f) },
        spine: [0.2, 0.1 * Math.cos(f), 0.06 * Math.sin(f)], chest: [0.12, 0.12 * Math.cos(f), 0], head: [-0.25, 0, 0.12 * Math.sin(f)],
        footL, footR, armL: [1.0 - 0.2 * Math.cos(f), 0.3, 0.5], armR: [0.25 + 0.25 * Math.cos(f), 0.35, 0.4],
      };
      break;
    }
    case 'attack': {
      const up = ease(t / (STRIKE_TICK - 5));
      const down = ease((t - (STRIKE_TICK - 5)) / 5);
      const back = ease((t - STRIKE_TICK - 8) / (ATTACK_TICKS - STRIKE_TICK - 10));
      const hit = down * (1 - back);
      s = {
        hip: { y: lerp(0.74, 0.62, hit), z: 0.12 * hit, lean: 0.1 + 0.35 * hit, turn: lerp(-0.4 * up, 0.5, down) * (1 - back) },
        spine: [lerp(-0.15 * up, 0.35, hit), lerp(-0.3 * up, 0.35, hit), 0], chest: [lerp(-0.15 * up, 0.2, hit), lerp(-0.25 * up, 0.3, hit), 0], head: [-0.2, 0, 0],
        footL: [0.14, G, lerp(0, 0.34, hit), 0], footR: [-0.14, G, -0.16, 0.5 * hit],
        armL: [0.6, 0.5, 0.7], armR: [lerp(lerp(0.4, 2.9, up), 0.75, down) * (1 - back) + 0.3 * back, lerp(0.35, -0.1, down), lerp(0.9 * up, 0.15, down)],
      };
      blend = 0.12;
      break;
    }
    case 'stagger': {
      const k = Math.sin(clamp01(t / 16) * Math.PI);
      s = {
        hip: { y: 0.7, z: -0.1 * k, lean: -0.25 * k }, spine: [-0.35 * k, 0.4 * k, 0], chest: [-0.2 * k, 0.2 * k, 0], head: [0.3 * k, 0, 0.3 * k],
        footL: [0.14, G, 0.12, 0], footR: [-0.14, G, -0.2 * k, 0.3 * k], armL: [0.8 * k, 0.9 * k + 0.2, 0.5], armR: [0.5 * k, 0.9 * k + 0.2, 0.5],
      };
      blend = 0.06;
      break;
    }
    case 'dying': {
      const k = ease(t / 10), fall = ease((t - 6) / 15);
      s = {
        hip: { y: lerp(lerp(0.72, 0.5, k), 0.13, fall), z: lerp(-0.05, -0.35, fall), lean: lerp(-0.1, -1.45, fall), tilt: 0.15 * fall },
        spine: [-0.2 * k, 0.2, 0], head: [0.4 * k, 0.3, 0], footL: [0.15, G, lerp(0.1, 0.35, fall), -0.9 * fall], footR: [-0.16, lerp(G, 0.12, fall), lerp(-0.05, 0.2, fall), -0.6 * fall],
        armL: [1.6 * k * (1 - fall) + 0.2, 0.9, 0.4], armR: [1.2 * k * (1 - fall) + 0.2, 1.0, 0.3],
      };
      blend = 0.08;
    }
  }
  // A short jolt on every hit.
  const jolt = Math.exp(-e.sinceHit * 0.35);
  if (s.spine) s.spine = [s.spine[0] - jolt * 0.3, s.spine[1] + jolt * 0.25, s.spine[2]];
  return { key: e.state, pose: makePose(s), blend };
}

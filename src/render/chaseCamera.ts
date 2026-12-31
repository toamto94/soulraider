import * as THREE from 'three';
import { CLICK } from '../sim/constants';
import type { Level } from '../sim/level';
import { wrapAngle, type Player } from '../sim/player';
import { M } from './units';

const DISTANCE = 1750;
const HANGING = new Set(['hang', 'shimmyLeft', 'shimmyRight', 'ladder', 'ladderUp', 'ladderDown', 'ladderLeft', 'ladderRight']);

/** Follows behind the player with a slight lag and stays out of walls. */
export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.06, 1600);
  private yaw: number;
  private pitch = 0.2;
  private distance = DISTANCE;
  private target = new THREE.Vector3();
  /** Offset from looking around by hand; eases back once the player moves. */
  private lookYaw = 0;
  private lookPitch = 0;
  private ready = false;
  private jolt = 0;
  private clock = 0;

  constructor(private level: Level, yaw: number) {
    this.yaw = yaw;
  }

  /** Jump straight behind the player, e.g. after a respawn. */
  snap(yaw: number) {
    this.yaw = yaw;
    this.lookYaw = this.lookPitch = 0;
    this.ready = false;
    this.distance = DISTANCE;
  }

  /** A jolt that fades within a second. */
  shake(power: number) {
    this.jolt = Math.max(this.jolt, power);
  }

  look(dx: number, dy: number) {
    this.lookYaw = wrapAngle(this.lookYaw - dx);
    this.lookPitch = Math.max(-0.9, Math.min(1.0, this.lookPitch + dy));
  }

  update(p: Player, pos: THREE.Vector3, looking: boolean, dt: number) {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    const moving = p.speed > 0 || p.airborne;
    if (moving && !looking) {
      this.lookYaw *= 1 - ease(3.5);
      this.lookPitch *= 1 - ease(3.5);
    }
    const hanging = HANGING.has(p.state);
    // Keep the direction through a roll until the turn is done.
    if (p.state !== 'roll') this.yaw = wrapAngle(this.yaw + wrapAngle(p.yaw - this.yaw) * ease(4.2));
    this.pitch += ((hanging ? 0.38 : 0.2) - this.pitch) * ease(3);

    const goal = new THREE.Vector3(pos.x, pos.y + 640, pos.z);
    if (!this.ready || this.target.distanceTo(goal) > 3000) this.target.copy(goal);
    this.ready = true;
    this.target.x += (goal.x - this.target.x) * ease(16);
    this.target.z += (goal.z - this.target.z) * ease(16);
    this.target.y += (goal.y - this.target.y) * ease(p.vy < -100 ? 16 : 8);

    const yaw = this.yaw + this.lookYaw;
    const pitch = Math.max(-0.6, Math.min(1.35, this.pitch + this.lookPitch));
    const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

    // Pull in at once when a wall is in the way, drift back out slowly.
    const free = this.freeDistance(dir);
    this.distance = free < this.distance ? free : this.distance + (free - this.distance) * ease(3);

    this.camera.position.copy(this.target).addScaledVector(dir, this.distance).multiplyScalar(M);
    this.camera.lookAt(this.target.x * M, this.target.y * M, this.target.z * M);
    this.clock += dt;
    this.jolt *= Math.exp(-dt * 3.4);
    if (this.jolt > 0.01) {
      const j = this.jolt * 0.035, t = this.clock * 38;
      this.camera.rotateX(Math.sin(t) * j);
      this.camera.rotateY(Math.sin(t * 1.31 + 2) * j);
      this.camera.rotateZ(Math.sin(t * 0.83 + 4) * j * 0.8);
    }
  }

  private freeDistance(dir: THREE.Vector3) {
    const pad = 110;
    for (let d = 100; d <= DISTANCE; d += 40) {
      const x = this.target.x + dir.x * d;
      const y = this.target.y + dir.y * d;
      const z = this.target.z + dir.z * d;
      for (const [ox, oz] of [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]])
        if (this.level.floorAt(x + ox, z + oz) > y - CLICK * 0.3) return Math.max(260, d - 60);
    }
    return DISTANCE;
  }
}

import * as THREE from 'three';
import type { Enemy } from '../sim/enemy';
import type { Game } from '../sim/game';
import { ABYSS } from '../sim/level';
import { wrapAngle } from '../sim/player';
import { assassin, daggerShape, husk, type Wardrobe } from './bodies';
import { Cape } from './cape';
import { Figure } from './figure';
import { addThrow, heroMove } from './heroAnimation';
import { huskMove } from './huskAnimation';
import { merge } from './props';
import { step, RUN, WALK } from './pose';
import { M } from './units';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Draws the hero from the state of the simulation. */
export class Hero {
  readonly figure: Figure;
  readonly cape: Cape;
  /** Position in metres, smoothed over small steps. */
  readonly at = new THREE.Vector3();
  /** Called whenever a foot comes down. */
  onStep: () => void = () => {};
  private y: number;
  private turned = 0;
  private bank = 0;
  private throwing = 0;
  private flip = 0;
  private roll = 0;
  private knives: THREE.Object3D[] = [];
  private footDown = [true, true];

  constructor(private game: Game, w: Wardrobe) {
    this.figure = new Figure((b) => assassin(b, w));
    this.cape = new Cape(this.figure, w.cloth.clone());
    const cm = this.cape.mesh.material as THREE.MeshStandardMaterial;
    cm.side = THREE.DoubleSide;
    cm.onBeforeCompile = w.cloth.onBeforeCompile;
    cm.customProgramCacheKey = w.cloth.customProgramCacheKey;
    this.y = game.player.y;
    const d = daggerShape();
    for (const hand of ['handL', 'handR'] as const) {
      const g = merge([d.blade, d.guard, d.grip].map((p) => { const f = p.toNonIndexed(); f.deleteAttribute('uv'); f.setAttribute('color', new THREE.BufferAttribute(new Float32Array(f.getAttribute('position').count * 3).fill(0.75), 3)); return f; }));
      const knife = new THREE.Mesh(g, w.steel);
      knife.scale.setScalar(1.35);
      knife.position.set(0, -0.05, 0.02);
      knife.rotation.x = -1.9;
      knife.castShadow = true;
      this.figure.bones[hand].add(knife);
      this.knives.push(knife);
    }
  }

  update(alpha: number, dt: number, time: number) {
    const { game, figure } = this;
    const p = game.player;
    const yaw = p.prevYaw + wrapAngle(p.yaw - p.prevYaw) * alpha;
    const wantY = mix(p.prevY, p.y, alpha);
    // One-click steps are instant in the simulation; the eye sees a smooth rise.
    const small = Math.abs(wantY - this.y) < 400 && ['run', 'walk', 'walkBack', 'stand', 'stepLeft', 'stepRight'].includes(p.state);
    const lost = p.state === 'dead' && game.level.floorAt(p.x, p.z) <= ABYSS;
    if (lost) this.y -= 4200 * dt;
    else this.y = small ? this.y + (wantY - this.y) * (1 - Math.exp(-dt * 18)) : wantY;
    this.at.set(mix(p.prevX, p.x, alpha), this.y, mix(p.prevZ, p.z, alpha)).multiplyScalar(M);
    figure.root.position.copy(this.at);
    figure.root.rotation.y = yaw;

    const turnRate = wrapAngle(p.yaw - p.prevYaw);
    this.turned += Math.abs(turnRate) * 30 * dt * 0.14;
    this.bank += ((p.state === 'run' ? turnRate * 1.9 : 0) - this.bank) * (1 - Math.exp(-dt * 7));
    const walked = mix(p.prevTravelled, p.travelled, alpha) * M;
    const move = heroMove(p, { t: p.ticks + alpha, walked, time, turned: this.turned, bank: this.bank });
    if (lost) Object.assign(move, { key: 'lost' });

    const busy = game.throwTicks >= 0 || game.sinceThrow < 9;
    this.throwing += ((busy ? 1 : 0) - this.throwing) * (1 - Math.exp(-dt * (busy ? 26 : 9)));
    const { pose, armed } = addThrow(move.pose, game, alpha, this.throwing);
    this.knives.forEach((k, i) => (k.visible = armed[i] && this.throwing > 0.4));
    figure.play(move.key, pose, dt, move.blend);

    // A flip that is cut short finishes quickly instead of snapping.
    this.flip = this.finish(this.flip, move.flip, dt);
    this.roll = this.finish(this.roll, move.roll, dt);
    figure.spin.rotation.set(this.flip, 0, this.roll);
    figure.spin.position.y = move.pivot;
    figure.rig.position.y = -move.pivot;
    figure.root.updateMatrixWorld(true);
    this.cape.update(dt, time);

    const gait = p.state === 'run' ? RUN : p.state === 'walk' || p.state === 'walkBack' ? WALK : null;
    [0, 0.5].forEach((o, i) => {
      const down = gait ? step(p.state === 'walkBack' ? -walked : walked, o, gait).down : true;
      if (gait && down && !this.footDown[i]) this.onStep();
      this.footDown[i] = down;
    });
  }

  private finish(now: number, want: number, dt: number) {
    if (want !== 0) return want;
    const full = Math.round(now / (Math.PI * 2)) * Math.PI * 2;
    const next = now + (full - now) * (1 - Math.exp(-dt * 22));
    return Math.abs(next - full) < 0.01 ? 0 : next;
  }
}

/** Draws one Husk. */
export class HuskView {
  readonly figure: Figure;
  private gone = 0;

  constructor(readonly enemy: Enemy, w: Wardrobe) {
    this.figure = new Figure((b) => husk(b, w, enemy.brute));
    this.figure.root.scale.setScalar(enemy.brute ? 1.3 : 1.06);
  }

  update(alpha: number, dt: number, time: number, near: boolean) {
    const e = this.enemy;
    const root = this.figure.root;
    const dead = e.state === 'dying';
    this.gone = dead ? this.gone + dt : 0;
    // The body sinks into the moss after a while.
    root.visible = this.gone < 6 && near;
    if (!root.visible) return;
    root.position.set(mix(e.prevX, e.x, alpha), mix(e.prevY, e.y, alpha), mix(e.prevZ, e.z, alpha)).multiplyScalar(M);
    root.position.y -= Math.max(0, this.gone - 3.5) * 0.18;
    root.rotation.y = e.prevYaw + wrapAngle(e.yaw - e.prevYaw) * alpha;
    const walked = (mix(e.prevTravelled, e.travelled, alpha) * M) / root.scale.x;
    const move = huskMove(e, e.ticks + alpha, walked, time);
    this.figure.play(move.key, move.pose, dt, move.blend);
  }
}

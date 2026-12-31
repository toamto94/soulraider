import { CLICK, SECTOR, STEP } from './constants';
import type { EnemySpawn, Level } from './level';
import { wrapAngle, type Player } from './player';

export type EnemyState = 'buried' | 'rising' | 'idle' | 'chase' | 'attack' | 'stagger' | 'dying';
export type EnemyEvent = 'ambush' | 'notice' | 'swing' | 'hit' | 'die';

const SIGHT = 7.5 * SECTOR;
const REACH = 640;
/** Ticks into the attack at which the blow lands. */
export const STRIKE_TICK = 17;
export const ATTACK_TICKS = 44;
/** Ticks it takes to claw its way out of the ground. */
export const RISE_TICKS = 34;
const AMBUSH_RANGE = 2.4 * SECTOR;

/** A Husk: a dead soldier overgrown by fungus. Slow, but it does not let go. */
export class Enemy {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  prevX = 0;
  prevY = 0;
  prevZ = 0;
  prevYaw = 0;
  state: EnemyState = 'idle';
  ticks = 0;
  health = 0;
  travelled = 0;
  prevTravelled = 0;
  /** Ticks since the last hit taken, for the flinch animation. */
  sinceHit = 999;
  events: EnemyEvent[] = [];
  private stagger = 0;

  constructor(readonly level: Level, readonly spawn: EnemySpawn) {
    this.reset();
  }

  get brute() {
    return !!this.spawn.brute;
  }
  get boss() {
    return !!this.spawn.boss;
  }
  get maxHealth() {
    return this.boss ? 2400 : this.brute ? 1100 : 500;
  }
  get alive() {
    return this.state !== 'dying';
  }
  /** Still under the ground: cannot be seen, hit or aimed at. */
  get buried() {
    return this.state === 'buried';
  }
  /** Radius of the body, and height of the chest above the feet. */
  get radius() {
    return this.boss ? 240 : this.brute ? 190 : 150;
  }
  get chest() {
    return this.boss ? 800 : this.brute ? 640 : 520;
  }

  reset() {
    const s = this.spawn;
    this.x = s.x;
    this.z = s.z;
    this.y = this.level.floorAt(s.x, s.z);
    this.yaw = (s.dir * Math.PI) / 2;
    this.health = this.maxHealth;
    this.stagger = 0;
    this.sinceHit = 999;
    this.set(s.ambush ? 'buried' : 'idle');
    this.savePrevious();
  }

  tick(player: Player) {
    this.savePrevious();
    this.events.length = 0;
    this.ticks++;
    this.sinceHit++;
    if (this.state === 'dying') return;

    const dx = player.x - this.x;
    const dz = player.z - this.z;
    const distance = Math.hypot(dx, dz);
    const level = Math.abs(player.y - this.y) < 3 * CLICK;
    const wanted = Math.atan2(dx, dz);
    const reach = this.boss ? REACH * 1.3 : REACH;
    const off = wrapAngle(wanted - this.yaw);

    switch (this.state) {
      case 'buried':
        if (player.state !== 'dead' && !player.airborne && level && distance < AMBUSH_RANGE) {
          this.yaw = wanted;
          this.set('rising');
          this.events.push('ambush');
        }
        return;
      case 'rising':
        this.turn(off, 3);
        if (this.ticks >= RISE_TICKS) this.set('chase');
        return;
      case 'idle':
        if (
          player.state !== 'dead' && distance < SIGHT && Math.abs(player.y - this.y) < 7 * CLICK &&
          (Math.abs(off) < 1.5 || distance < 2 * SECTOR) &&
          this.level.clearLine(this.x, this.y + 600, this.z, player.x, player.y + 600, player.z)
        ) {
          this.set('chase');
          this.events.push('notice');
        }
        return;
      case 'chase': {
        if (player.state === 'dead' || distance > SIGHT * 1.6) return this.set('idle');
        this.turn(off, 4.5);
        if (distance < reach * 0.85 && level && Math.abs(off) < 0.5) return this.set('attack');
        // Rises slowly from rest, then keeps coming.
        const pace = (this.boss ? 36 : this.brute ? 27 : 31) * Math.min(1, this.ticks / 15) * (Math.abs(off) > 1 ? 0.3 : 1);
        if (distance > 380) this.advance(pace);
        return;
      }
      case 'attack':
        if (this.ticks < STRIKE_TICK - 4) this.turn(off, 3);
        if (this.ticks > STRIKE_TICK - 7 && this.ticks <= STRIKE_TICK) this.advance(26);
        if (this.ticks === STRIKE_TICK - 5) this.events.push('swing');
        if (this.ticks === STRIKE_TICK && distance < reach && Math.abs(off) < 0.9 && level)
          player.hurt(this.boss ? 400 : this.brute ? 340 : 220);
        if (this.ticks >= ATTACK_TICKS) this.set('chase');
        return;
      case 'stagger':
        if (this.ticks >= 16) this.set('chase');
    }
  }

  hit(damage: number) {
    if (!this.alive || this.buried) return;
    this.health -= damage;
    this.stagger += damage;
    this.sinceHit = 0;
    if (this.health <= 0) {
      this.set('dying');
      this.events.push('die');
      return;
    }
    this.events.push('hit');
    // Every few daggers interrupt it.
    if (this.stagger >= (this.boss ? 800 : this.brute ? 500 : 200)) {
      this.stagger = 0;
      this.set('stagger');
    } else if (this.state === 'idle') this.set('chase');
  }

  private turn(off: number, max: number) {
    const m = (max * Math.PI) / 180;
    this.yaw = wrapAngle(this.yaw + Math.max(-m, Math.min(m, off)));
  }

  /** Walk forward, but never over an edge, into a wall or onto spikes. */
  private advance(pace: number) {
    const go = (dx: number, dz: number) => {
      const lead = this.radius + 40;
      const px = this.x + dx + Math.sign(dx) * lead;
      const pz = this.z + dz + Math.sign(dz) * lead;
      const cx = Math.floor((dx ? px : this.x) / SECTOR);
      const cz = Math.floor((dz ? pz : this.z) / SECTOR);
      if (Math.abs(this.level.floor(cx, cz) - this.y) > STEP || this.level.hasSpikes(cx, cz)) return;
      const o = this.level.obstacleAt(this.x + dx, this.y, this.z + dz, this.radius);
      if (o) {
        // Step aside, around the thing in the way.
        const a = dz ? Math.sign(this.x - o.x || 1) * Math.abs(dz) * 0.7 : 0;
        const b = dx ? Math.sign(this.z - o.z || 1) * Math.abs(dx) * 0.7 : 0;
        if (Math.abs(this.level.floorAt(this.x + a + Math.sign(a) * lead, this.z + b + Math.sign(b) * lead) - this.y) > STEP) return;
        if (this.level.obstacleAt(this.x + a, this.y, this.z + b, this.radius)) return;
        this.x += a;
        this.z += b;
        return;
      }
      this.x += dx;
      this.z += dz;
    };
    const fromX = this.x;
    const fromZ = this.z;
    go(Math.sin(this.yaw) * pace, 0);
    go(0, Math.cos(this.yaw) * pace);
    this.y = this.level.floorAt(this.x, this.z);
    this.travelled += Math.hypot(this.x - fromX, this.z - fromZ);
  }

  private savePrevious() {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
    this.prevTravelled = this.travelled;
  }

  private set(state: EnemyState) {
    this.state = state;
    this.ticks = 0;
  }
}

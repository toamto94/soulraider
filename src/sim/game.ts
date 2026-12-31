import { CLICK, SECTOR, STEP } from './constants';
import { Enemy } from './enemy';
import { DX, DZ, type Blade, type Door, type Item, type Level, type Switch } from './level';
import { Player, USE_TICKS, PICKUP_TICKS, wrapAngle, type Input, type State } from './player';

/** Ticks from one throw to the next; the hands alternate. */
export const THROW_TICKS = 13;
/** Ticks into a throw at which the dagger leaves the hand. */
export const RELEASE_TICK = 5;
const DAGGER_SPEED = 330;
const DAGGER_DAMAGE = 100;
const DAGGER_LIFE = 34;
const AIM_RANGE = 8.5 * SECTOR;
const RESPAWN_TICKS = 95;
export const CRUMBLE_TICKS = 45;
/** A hidden slab holds just long enough for someone who keeps running. */
export const TRAP_TICKS = 21;

const CAN_THROW = new Set<State>([
  'stand', 'run', 'walk', 'walkBack', 'stepLeft', 'stepRight', 'hopBack', 'land',
  'jumpForward', 'jumpBack', 'jumpLeft', 'jumpRight', 'jumpUp', 'fall',
]);

export interface Dagger {
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vy: number;
  vz: number;
  /** Ticks in flight, or since it stuck in a wall. */
  ticks: number;
  stuck: boolean;
}

export interface WorldEvent {
  kind:
    | 'throw' | 'daggerWall' | 'daggerFlesh' | 'lever' | 'latch' | 'keyTurn' | 'doorOpen' | 'key' | 'relic'
    | 'crumble' | 'trapCrack' | 'trapFall' | 'bladeHit' | 'locked' | 'complete' | 'respawn';
  x: number;
  y: number;
  z: number;
}

/** Everything in a level that moves, one tick at a time. */
export class Game {
  readonly player: Player;
  readonly enemies: Enemy[];
  daggers: Dagger[] = [];
  events: WorldEvent[] = [];
  time = 0;
  hasKey = false;
  kills = 0;
  complete = false;

  /** The enemy the hero is aiming at. */
  target: Enemy | null = null;
  /** Ticks into the current throw, or -1. */
  throwTicks = -1;
  /** 0 = left hand, 1 = right hand. */
  throwHand = 1;
  /** Ticks since the last throw ended, for lowering the arms again. */
  sinceThrow = 999;
  /** Aim direction relative to the hero's facing. */
  aimYaw = 0;
  aimPitch = 0;

  private pending: { item?: Item; lever?: Switch } | null = null;

  constructor(readonly level: Level) {
    this.player = new Player(level);
    this.enemies = level.spawns.map((s) => new Enemy(level, s));
    this.player.onAction = () => this.interact();
  }

  get relics() {
    return this.level.items.filter((i) => i.kind === 'relic');
  }
  get inCombat() {
    return this.enemies.some((e) => e.alive && !e.buried && e.state !== 'idle');
  }

  tick(input: Input) {
    this.events.length = 0;
    const p = this.player;
    if (this.complete) return p.tick({ ...input, forward: false, back: false, left: false, right: false, jump: false, action: false, roll: false });
    this.time++;
    p.tick(input);

    for (const e of this.enemies) {
      e.tick(p);
      if (e.alive && !e.buried) this.separate(e);
    }
    this.throwing(input);
    this.flyDaggers();
    this.runPending();
    this.watchWards();
    this.moveDoors();
    this.crumble();
    for (const b of this.level.blades) this.swing(b);

    if (p.state === 'dead' && p.ticks > RESPAWN_TICKS) this.respawn();
    const exit = this.level.exit;
    if (exit && !p.airborne && Math.hypot(exit.x - p.x, exit.z - p.z) < 420) {
      this.complete = true;
      this.emit('complete', p.x, p.y, p.z);
    }
  }

  respawn() {
    for (const e of this.enemies) if (e.alive) e.reset();
    for (const c of this.level.crumbles) {
      c.ticks = -1;
      this.level.setFloor(c.cx, c.cz, c.height);
    }
    // A block stuck in a corner goes back to where it started.
    for (const b of this.level.blocks) this.level.resetBlock(b);
    this.daggers = [];
    this.throwTicks = -1;
    this.pending = null;
    this.player.respawn();
    this.emit('respawn', this.player.x, this.player.y, this.player.z);
  }

  bladeAngle(b: Blade, time = this.time) {
    return Math.sin(((time + b.offset) / b.period) * Math.PI * 2) * 0.75;
  }

  // --- Daggers ---------------------------------------------------------------

  private throwing(input: Input) {
    const p = this.player;
    const able = CAN_THROW.has(p.state);
    this.target = able ? this.pickTarget() : null;
    if (this.target) {
      const t = this.target;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      this.aimYaw = wrapAngle(Math.atan2(dx, dz) - p.yaw);
      this.aimPitch = Math.atan2(t.y + t.chest - (p.y + 620), Math.hypot(dx, dz));
    } else if (this.throwTicks < 0) {
      this.aimYaw = 0;
      this.aimPitch = 0;
    }

    if (!able) {
      this.throwTicks = -1;
      this.sinceThrow++;
      return;
    }
    if (this.throwTicks >= 0) {
      this.throwTicks++;
      if (this.throwTicks === RELEASE_TICK) this.release();
      if (this.throwTicks >= THROW_TICKS) {
        this.throwTicks = -1;
        this.sinceThrow = 0;
      }
    } else this.sinceThrow++;
    if (this.throwTicks < 0 && input.throw) {
      this.throwTicks = 0;
      this.throwHand = 1 - this.throwHand;
    }
  }

  /** The nearest visible enemy, preferring the one already aimed at. */
  private pickTarget() {
    const p = this.player;
    let best: Enemy | null = null;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      if (!e.alive || e.buried) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      const off = Math.abs(wrapAngle(Math.atan2(dx, dz) - p.yaw));
      const kept = e === this.target;
      if (d > AIM_RANGE || off > (kept ? 1.9 : 1.35)) continue;
      if (!this.level.clearLine(p.x, p.y + 620, p.z, e.x, e.y + e.chest, e.z)) continue;
      const score = d * (1 + off) * (kept ? 0.6 : 1);
      if (score < bestScore) {
        best = e;
        bestScore = score;
      }
    }
    return best;
  }

  private release() {
    const p = this.player;
    const yaw = p.yaw + this.aimYaw;
    const side = this.throwHand === 0 ? 1 : -1;
    const x = p.x + Math.sin(yaw) * 130 + Math.cos(yaw) * 90 * side;
    const z = p.z + Math.cos(yaw) * 130 - Math.sin(yaw) * 90 * side;
    const y = p.y + 660;
    let dx = Math.sin(yaw) * Math.cos(this.aimPitch);
    let dy = Math.sin(this.aimPitch) + (this.target ? 0 : 0.02);
    let dz = Math.cos(yaw) * Math.cos(this.aimPitch);
    if (this.target) {
      const t = this.target;
      const lead = Math.hypot(t.x - x, t.z - z) / DAGGER_SPEED;
      dx = t.x + (t.x - t.prevX) * lead - x;
      dy = t.y + t.chest - y;
      dz = t.z + (t.z - t.prevZ) * lead - z;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l;
      dy /= l;
      dz /= l;
    }
    this.daggers.push({
      x, y, z, prevX: x, prevY: y, prevZ: z,
      vx: dx * DAGGER_SPEED, vy: dy * DAGGER_SPEED, vz: dz * DAGGER_SPEED, ticks: 0, stuck: false,
    });
    this.emit('throw', x, y, z);
  }

  private flyDaggers() {
    this.daggers = this.daggers.filter((d) => {
      d.ticks++;
      d.prevX = d.x;
      d.prevY = d.y;
      d.prevZ = d.z;
      if (d.stuck) return d.ticks < 240;
      if (d.ticks > DAGGER_LIFE) return false;
      const steps = 6;
      for (let i = 0; i < steps; i++) {
        d.x += d.vx / steps;
        d.y += d.vy / steps;
        d.z += d.vz / steps;
        for (const e of this.enemies) {
          if (!e.alive || e.buried || Math.hypot(e.x - d.x, e.z - d.z) > e.radius + 40) continue;
          if (d.y < e.y || d.y > e.y + e.chest + 330) continue;
          e.hit(DAGGER_DAMAGE);
          if (!e.alive) this.kills++;
          this.emit('daggerFlesh', d.x, d.y, d.z);
          return false;
        }
        if (this.level.floorAt(d.x, d.z) > d.y || this.level.obstacleAt(d.x, d.y, d.z, 0)) {
          // Step back out, so that the blade shows.
          d.x -= (d.vx / DAGGER_SPEED) * 40;
          d.y -= (d.vy / DAGGER_SPEED) * 40;
          d.z -= (d.vz / DAGGER_SPEED) * 40;
          d.stuck = true;
          d.ticks = 0;
          this.emit('daggerWall', d.x, d.y, d.z);
          return true;
        }
      }
      d.vy -= 1.5;
      return true;
    });
  }

  // --- Things to use ---------------------------------------------------------

  private interact(): 'useSwitch' | 'pickUp' | null {
    const p = this.player;
    for (const item of this.level.items) {
      if (item.taken || Math.hypot(item.x - p.x, item.z - p.z) > 420) continue;
      if (Math.abs(this.level.floorAt(item.x, item.z) - p.y) > STEP) continue;
      this.pending = { item };
      return 'pickUp';
    }
    for (const s of this.level.switches) {
      if (s.used) continue;
      const fx = (s.cx + 0.5 - DX[s.dir] * 0.5) * SECTOR;
      const fz = (s.cz + 0.5 - DZ[s.dir] * 0.5) * SECTOR;
      if (Math.hypot(fx - p.x, fz - p.z) > 760) continue;
      if (Math.abs(wrapAngle(p.yaw - (s.dir * Math.PI) / 2)) > 0.9) continue;
      if (Math.abs(this.level.floorAt(fx - DX[s.dir] * 100, fz - DZ[s.dir] * 100) - p.y) > STEP) continue;
      if (s.key && !this.hasKey) {
        this.emit('locked', fx, p.y + 500, fz);
        return null;
      }
      // Line up with the lever.
      p.x = fx - DX[s.dir] * 190;
      p.z = fz - DZ[s.dir] * 190;
      p.yaw = wrapAngle((s.dir * Math.PI) / 2);
      this.pending = { lever: s };
      return 'useSwitch';
    }
    return null;
  }

  private runPending() {
    const p = this.player;
    const { item, lever } = this.pending ?? {};
    if (item && p.state === 'pickUp' && p.ticks >= PICKUP_TICKS / 2) {
      item.taken = true;
      if (item.kind === 'key') this.hasKey = true;
      this.emit(item.kind, item.x, p.y, item.z);
      this.pending = null;
    } else if (lever && p.state === 'useSwitch' && p.ticks >= USE_TICKS * 0.6) {
      lever.used = true;
      if (lever.key) this.hasKey = false;
      this.emit(lever.key ? 'keyTurn' : 'lever', p.x, p.y + 500, p.z);
      const door = this.level.doors[lever.door];
      const left = this.level.switches.some((s) => s.door === lever.door && !s.used);
      if (left) this.emit('latch', p.x, p.y, p.z);
      else this.openDoor(door);
      this.pending = null;
    }
  }

  private openDoor(door: Door) {
    door.opening = true;
    this.emit('doorOpen', (door.cx + 0.5) * SECTOR, door.openHeight, (door.cz + 0.5) * SECTOR);
  }

  /** Some doors open once their guards are dead. */
  private watchWards() {
    this.level.doors.forEach((d, i) => {
      if (d.warded && !d.opening && !this.enemies.some((e) => e.alive && e.spawn.ward === i)) this.openDoor(d);
    });
  }

  private moveDoors() {
    for (const d of this.level.doors) {
      if (!d.opening || d.open >= 1) continue;
      d.open = Math.min(1, d.open + 1 / 75);
      if (d.open > 0.75) this.level.setFloor(d.cx, d.cz, d.openHeight);
    }
  }

  private crumble() {
    const p = this.player;
    for (const c of this.level.crumbles) {
      const on = Math.floor(p.x / SECTOR) === c.cx && Math.floor(p.z / SECTOR) === c.cz;
      if (c.ticks < 0) {
        if (!on || p.airborne || Math.abs(p.y - c.height) > CLICK) continue;
        c.ticks = 0;
        this.emit(c.hidden ? 'trapCrack' : 'crumble', p.x, c.height, p.z);
      }
      c.ticks++;
      if (c.ticks !== (c.hidden ? TRAP_TICKS : CRUMBLE_TICKS)) continue;
      this.level.setFloor(c.cx, c.cz, c.bottom);
      if (c.hidden) this.emit('trapFall', (c.cx + 0.5) * SECTOR, c.height, (c.cz + 0.5) * SECTOR);
    }
  }

  private swing(b: Blade) {
    const p = this.player;
    const across = b.axis === 'z';
    if (Math.abs(across ? p.x - b.x : p.z - b.z) > 150) return;
    const at = (across ? b.z : b.x) + Math.sin(this.bladeAngle(b)) * BLADE_LENGTH;
    const floor = this.level.floorAt(b.x, b.z);
    const y = floor + BLADE_PIVOT - Math.cos(this.bladeAngle(b)) * BLADE_LENGTH;
    if (Math.abs((across ? p.z : p.x) - at) < 330 && p.y + 700 > y - 200 && p.y < y + 300 && p.hurt(330))
      this.emit('bladeHit', p.x, y, p.z);
  }

  private separate(e: Enemy) {
    const p = this.player;
    const dx = p.x - e.x;
    const dz = p.z - e.z;
    const d = Math.hypot(dx, dz) || 1;
    const min = e.radius + 110;
    if (d >= min || Math.abs(p.y - e.y) > 600) return;
    const nx = e.x - (dx / d) * (min - d);
    const nz = e.z - (dz / d) * (min - d);
    if (Math.abs(this.level.floorAt(nx, nz) - e.y) > STEP) return;
    e.x = nx;
    e.z = nz;
  }

  private emit(kind: WorldEvent['kind'], x: number, y: number, z: number) {
    this.events.push({ kind, x, y, z });
  }
}

/** Chain length of a blade, and height of its pivot above the floor. */
export const BLADE_LENGTH = 2150;
export const BLADE_PIVOT = 2400;

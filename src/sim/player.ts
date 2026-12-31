import {
  AIR_STEP, BACKSTEP_SPEED, CLICK, DAMAGE_SPEED, DEATH_SPEED, FAST_FALL, GRAVITY, HANG, JUMP,
  MAX_HEALTH, MAX_JUMP_GRAB, RADIUS, RUNUP_TICKS, RUN_ACCEL, RUN_SPEED, SECTOR, SIDESTEP_SPEED,
  STEP, STRIDE, TAKEOFF_WINDOW, TURN, WALK_SPEED,
} from './constants';
import { ABYSS, DX, DZ, type Block, type Dir, type Level } from './level';

export interface Input {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  walk: boolean;
  jump: boolean;
  action: boolean;
  roll: boolean;
  throw: boolean;
}
export const noInput = (): Input => ({
  forward: false, back: false, left: false, right: false,
  walk: false, jump: false, action: false, roll: false, throw: false,
});

export type State =
  | 'stand' | 'run' | 'walk' | 'walkBack' | 'stepLeft' | 'stepRight' | 'hopBack' | 'roll'
  | 'crouchJump' | 'jumpForward' | 'jumpBack' | 'jumpLeft' | 'jumpRight' | 'jumpUp' | 'fall' | 'land'
  | 'hang' | 'shimmyLeft' | 'shimmyRight' | 'pullUp' | 'vault'
  | 'ladder' | 'ladderUp' | 'ladderDown' | 'ladderLeft' | 'ladderRight'
  | 'blockGrab' | 'blockPush' | 'blockPull' | 'useSwitch' | 'pickUp' | 'dead';

export type GameEvent = 'jump' | 'land' | 'hardLand' | 'grab' | 'step' | 'blockMove' | 'beacon' | 'rest' | 'death' | 'hurt';

const STANDING = new Set<State>(['stand', 'walk', 'walkBack', 'stepLeft', 'stepRight', 'land', 'pickUp', 'useSwitch', 'roll', 'crouchJump']);
const AIRBORNE = new Set<State>(['jumpForward', 'jumpBack', 'jumpLeft', 'jumpRight', 'jumpUp', 'fall']);
const QUARTER = Math.PI / 2;
const DEG = Math.PI / 180;
/** How far in front of the body a wall still counts as "touching". */
const REACH = 110;
/** The same with the arms stretched out in a forward jump. */
const JUMP_REACH = 240;
const PULL_UP_TICKS = 34;
const BLOCK_TICKS = 45;
const ROLL_TICKS = 20;
export const USE_TICKS = 34;
export const PICKUP_TICKS = 30;
/** Falling this far into the abyss is fatal. */
const ABYSS_FALL = 14 * CLICK;

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const cellOf = (v: number) => Math.floor(v / SECTOR);

interface Ledge {
  cx: number;
  cz: number;
  dir: Dir;
  y: number;
  /** False for cracks, which cannot be pulled up onto. */
  top: boolean;
}

export class Player {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  /** Vertical speed, up is positive. */
  vy = 0;
  /** Horizontal speed along `moveYaw`. */
  speed = 0;
  moveYaw = 0;
  state: State = 'stand';
  /** Ticks spent in the current state. */
  ticks = 0;
  /** Ticks of uninterrupted running, for run-up and stride. */
  runTicks = 0;
  health = MAX_HEALTH;
  events: GameEvent[] = [];
  /** Total distance walked along the ground, used to drive the leg animation. */
  travelled = 0;
  prevTravelled = 0;
  /** Action is held: the hands reach out in a jump. */
  reaching = false;
  /** Ticks left during which new hits are ignored. */
  safeTicks = 0;
  /** The point on the edge that the hands hold on to. */
  anchor = { x: 0, y: 0, z: 0 };
  /** How long the current climb over an edge takes. */
  climbTicks = PULL_UP_TICKS;
  /** Asked when Action is pressed; returns what to do, if anything. */
  onAction: (() => 'useSwitch' | 'pickUp' | null) | null = null;
  private groundY = 0;

  prevX = 0;
  prevY = 0;
  prevZ = 0;
  prevYaw = 0;

  private turn = 0;
  /** Ticks for which a short tap on jump is still remembered while running. */
  private jumpMemory = 0;
  private last: Input = noInput();
  private from = { x: 0, y: 0, z: 0, yaw: 0 };
  private to = { x: 0, y: 0, z: 0, yaw: 0 };
  private block: Block | null = null;
  private checkpoint: { x: number; y: number; z: number; yaw: number };

  constructor(readonly level: Level) {
    const s = level.spawn;
    this.checkpoint = { x: s.x, y: level.floorAt(s.x, s.z), z: s.z, yaw: s.dir * QUARTER };
    this.respawn();
  }

  get airborne() {
    return AIRBORNE.has(this.state);
  }

  respawn() {
    const c = this.checkpoint;
    // A block may have been pushed onto the checkpoint, so use the live floor.
    this.place(c.x, c.z, c.yaw, Math.max(c.y, this.level.floorAt(c.x, c.z)));
    this.health = MAX_HEALTH;
  }

  /** Put the player somewhere, standing still. */
  place(x: number, z: number, yaw: number, y = this.level.floorAt(x, z)) {
    Object.assign(this, { x, y, z, yaw, vy: 0, speed: 0, turn: 0, runTicks: 0 });
    this.block = null;
    this.groundY = y;
    this.safeTicks = 0;
    this.set('stand');
    this.savePrevious();
  }

  tick(input: Input) {
    this.savePrevious();
    this.events.length = 0;
    this.ticks++;
    this.reaching = input.action;
    if (this.safeTicks > 0) this.safeTicks--;
    const pressed = {
      jump: input.jump && !this.last.jump,
      action: input.action && !this.last.action,
      roll: input.roll && !this.last.roll,
    };
    this.jumpMemory = pressed.jump ? STRIDE - TAKEOFF_WINDOW + 1 : Math.max(0, this.jumpMemory - 1);
    this.step(input, pressed);
    // The ground itself can break away under someone who stands still.
    if (STANDING.has(this.state) && this.level.floorAt(this.x, this.z) < this.y - STEP) {
      this.vy = 0;
      this.speed = 0;
      this.set('fall');
    }
    this.last = { ...input };
    if (!this.airborne) {
      this.groundY = this.y;
      this.travelled += Math.hypot(this.x - this.prevX, this.z - this.prevZ);
    }
    this.checkHazards();
    this.touchBeacons();
  }

  private step(input: Input, pressed: { jump: boolean; action: boolean; roll: boolean }) {
    switch (this.state) {
      case 'stand': case 'run': case 'walk': case 'walkBack': case 'stepLeft': case 'stepRight':
        return this.ground(input, pressed);
      case 'hopBack': return this.hopBack(input);
      case 'roll': return this.roll();
      case 'crouchJump': return this.crouchJump(input);
      case 'land': return this.land(input);
      case 'jumpForward': case 'jumpBack': case 'jumpLeft': case 'jumpRight': case 'jumpUp': case 'fall':
        return this.air(input);
      case 'hang': case 'shimmyLeft': case 'shimmyRight': return this.hang(input);
      case 'pullUp': case 'vault': return this.climbOver(input);
      case 'ladder': case 'ladderUp': case 'ladderDown': case 'ladderLeft': case 'ladderRight':
        return this.ladder(input, pressed);
      case 'blockGrab': return this.blockGrab(input);
      case 'blockPush': case 'blockPull': return this.blockMove(input);
      case 'useSwitch':
        if (this.ticks >= USE_TICKS) this.set('stand');
        return;
      case 'pickUp':
        if (this.ticks >= PICKUP_TICKS) this.set('stand');
        return;
      case 'dead':
        return;
    }
  }

  // --- On the ground ---------------------------------------------------------

  private ground(input: Input, pressed: { jump: boolean; action: boolean; roll: boolean }) {
    const running = this.state === 'run';

    if (pressed.roll || (input.forward && input.back)) return this.startRoll();

    if (input.action) {
      if (input.forward && this.tryClimb()) return;
      if (!input.forward && pressed.action) {
        const use = this.onAction?.();
        if (use) {
          this.speed = 0;
          this.turn = 0;
          this.runTicks = 0;
          return this.set(use);
        }
        if (this.tryGrabBlock()) return;
      }
    }

    // A tap between two take-off windows waits for the next one.
    const wantsJump = input.jump || this.jumpMemory > 0;
    if (running && wantsJump && this.canTakeOff()) return this.leap('jumpForward', JUMP.run);
    if (!running && input.jump) {
      this.speed = 0;
      this.turn = 0;
      return this.set('crouchJump');
    }

    // Turning. Walk + left/right without moving is a sidestep.
    const side = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const sidestep = side !== 0 && input.walk && !input.forward && !input.back;
    if (!sidestep) this.steer(side, !input.forward && !input.back ? TURN.stand : input.walk ? TURN.walk : TURN.run);
    else this.turn = 0;

    if (input.forward) {
      this.set(input.walk ? 'walk' : 'run', true);
      this.moveYaw = this.yaw;
      const target = input.walk ? WALK_SPEED : RUN_SPEED;
      this.speed = this.speed < target ? Math.min(target, this.speed + RUN_ACCEL) : target;
    } else if (input.back && input.walk) {
      this.set('walkBack', true);
      this.moveYaw = this.yaw + Math.PI;
      this.speed = BACKSTEP_SPEED;
    } else if (input.back) {
      this.set('hopBack');
      return;
    } else if (sidestep) {
      this.set(side > 0 ? 'stepLeft' : 'stepRight', true);
      this.moveYaw = this.yaw + side * QUARTER;
      this.speed = SIDESTEP_SPEED;
    } else {
      this.set('stand', true);
      this.speed = 0;
    }
    if (this.state === 'run') {
      this.runTicks++;
      if (this.runTicks % STRIDE === 1) this.events.push('step');
    } else this.runTicks = 0;

    if (this.speed === 0) return void this.settle();

    // Careful movement never leaves an edge.
    const careful = this.state !== 'run';
    if (careful && this.edgeAhead()) {
      this.speed = 0;
      this.settle();
      return;
    }
    const wasX = this.x;
    const wasZ = this.z;
    this.move(STEP);
    const moved = Math.hypot(this.x - wasX, this.z - wasZ);
    if (this.state === 'run' && this.speed === RUN_SPEED && moved < RUN_SPEED * 0.35) {
      this.speed = 0;
      this.runTicks = 0;
    }
    if (this.settle()) return;

    // Ran off an edge: a held jump still counts, otherwise fall.
    // Without the full run-up it is only the short jump.
    if (running && wantsJump) return this.leap('jumpForward', this.runTicks >= RUNUP_TICKS ? JUMP.run : JUMP.stand);
    this.vy = 0;
    this.set('fall');
  }

  /** Follow the floor. Returns false when there is nothing to stand on. */
  private settle() {
    this.pushOut(STEP);
    const floor = this.level.floorAt(this.x, this.z);
    if (floor < this.y - STEP) return false;
    this.y = floor;
    return true;
  }

  private canTakeOff() {
    return this.runTicks >= RUNUP_TICKS && this.runTicks % STRIDE < TAKEOFF_WINDOW;
  }

  private edgeAhead() {
    const d = this.speed + 60;
    const floor = this.level.floorAt(this.x + Math.sin(this.moveYaw) * d, this.z + Math.cos(this.moveYaw) * d);
    return floor < this.y - STEP;
  }

  /** Turning speeds up while the key is held, up to `max` degrees per tick. */
  private steer(side: number, max: number) {
    const target = side * max;
    this.turn += clamp(target - this.turn, -1.5, 1.5);
    if (side === 0 && Math.abs(this.turn) < 1.5) this.turn = 0;
    this.yaw = wrapAngle(this.yaw + this.turn * DEG);
  }

  private hopBack(input: Input) {
    // A short crouch, then one quick hop of about half a sector.
    this.moveYaw = this.yaw + Math.PI;
    this.speed = this.ticks >= 3 && this.ticks <= 12 ? 48 : 0;
    this.move(STEP);
    if (!this.settle()) {
      // Falling off backwards stays close to the edge, so it can be grabbed.
      this.hugEdge();
      this.vy = 0;
      return this.set('fall');
    }
    if (this.ticks >= 16) {
      this.speed = 0;
      this.set('stand');
      if (input.jump) this.set('crouchJump');
    }
  }

  private hugEdge() {
    this.speed = 0;
    const dir = this.facing(40);
    if (dir === null) return;
    for (let d = 0; d <= 160; d += 10) {
      const cx = cellOf(this.x + DX[dir] * d);
      const cz = cellOf(this.z + DZ[dir] * d);
      if (this.level.floor(cx, cz) >= this.y - STEP) return this.snapToFace(cx, cz, dir);
    }
  }

  private startRoll() {
    this.moveYaw = this.yaw;
    this.speed = 28;
    this.from.yaw = this.yaw;
    this.set('roll');
  }

  private roll() {
    const t = this.ticks / ROLL_TICKS;
    this.yaw = wrapAngle(this.from.yaw + Math.PI * clamp((t - 0.6) / 0.4, 0, 1));
    this.move(STEP);
    if (!this.settle()) {
      this.vy = 0;
      return this.set('fall');
    }
    if (t >= 1) {
      this.speed = 0;
      this.turn = 0;
      this.set('stand');
    }
  }

  private land(input: Input) {
    this.settle();
    if (this.ticks >= 7 || (this.ticks >= 3 && input.forward)) this.set('stand');
  }

  // --- In the air ------------------------------------------------------------

  private crouchJump(input: Input) {
    if (this.ticks < 5) return;
    if (input.forward) return this.leap('jumpForward', JUMP.stand);
    if (input.back) return this.leap('jumpBack', JUMP.back, Math.PI);
    if (input.left) return this.leap('jumpLeft', JUMP.side, QUARTER);
    if (input.right) return this.leap('jumpRight', JUMP.side, -QUARTER);
    this.leap('jumpUp', JUMP.up);
  }

  private leap(state: State, j: { up: number; forward: number }, offset = 0) {
    this.vy = j.up;
    this.speed = j.forward;
    this.moveYaw = this.yaw + offset;
    this.turn = 0;
    this.runTicks = 0;
    this.jumpMemory = 0;
    this.set(state);
    this.events.push('jump');
  }

  private air(input: Input) {
    if (this.state === 'jumpForward') {
      const side = (input.left ? 1 : 0) - (input.right ? 1 : 0);
      this.steer(side, 2.5);
      this.moveYaw = this.yaw;
    }
    const handsBefore = this.y + HANG;
    this.vy -= this.vy > -FAST_FALL ? GRAVITY : 1;

    const before = { x: this.x, z: this.z };
    if (this.speed > 0) {
      this.move(AIR_STEP);
      const moved = Math.hypot(this.x - before.x, this.z - before.z);
      if (moved < this.speed * 0.35) this.speed = 0;
    }
    this.y += this.vy;
    this.pushOut(AIR_STEP);

    if (input.action && this.tryGrab(handsBefore)) return;

    const floor = this.level.floorAt(this.x, this.z);
    if (this.vy <= 0 && this.y <= floor) this.touchDown(floor, input);
  }

  private touchDown(floor: number, input: Input) {
    const impact = -this.vy;
    const running = this.state === 'jumpForward' && input.forward && this.speed > 0;
    this.y = floor;
    this.vy = 0;
    if (impact >= DAMAGE_SPEED) {
      const t = (impact - DAMAGE_SPEED) / (DEATH_SPEED - DAMAGE_SPEED);
      this.health -= Math.ceil(MAX_HEALTH * t * t);
      this.events.push('hardLand');
      if (this.health <= 0 || impact >= DEATH_SPEED) return this.die();
    } else this.events.push('land');
    if (running && impact < DAMAGE_SPEED) {
      this.speed = RUN_SPEED;
      this.runTicks = 1;
      return this.set('run');
    }
    this.speed = 0;
    this.set('land');
  }

  /** Catch a ledge or ladder with the hands. */
  private tryGrab(handsBefore: number): boolean {
    const dir = this.facing(35);
    if (dir === null) return false;
    const wall = this.wallAhead(dir, this.state === 'jumpForward' ? JUMP_REACH : REACH);
    if (!wall) return false;
    const hands = this.y + HANG;
    const ground = this.level.floorAt(this.x, this.z);
    for (const ledge of this.ledges(wall.cx, wall.cz, dir)) {
      const crossed = this.vy <= 0 && handsBefore >= ledge.y && hands <= ledge.y;
      const peaked = this.state === 'jumpUp' && this.vy <= GRAVITY && Math.abs(hands - ledge.y) < 24;
      if ((crossed || peaked) && ledge.y - HANG > ground) {
        this.startHang(ledge);
        return true;
      }
    }
    if (this.level.hasLadder(wall.cx, wall.cz, dir) && hands < this.level.floor(wall.cx, wall.cz)) {
      this.startLadder(wall.cx, wall.cz, dir);
      return true;
    }
    return false;
  }

  // --- Ledges ----------------------------------------------------------------

  private ledges(cx: number, cz: number, dir: Dir): Ledge[] {
    const list: Ledge[] = [];
    const crack = this.level.crackAt(cx, cz, dir);
    if (crack !== undefined) list.push({ cx, cz, dir, y: crack, top: false });
    list.push({ cx, cz, dir, y: this.level.floor(cx, cz), top: true });
    return list;
  }

  /** From the ground: vault 2-3 clicks, or jump up to grab up to 7 clicks. */
  private tryClimb(): boolean {
    const dir = this.facing(35);
    if (dir === null) return false;
    const wall = this.wallAhead(dir);
    if (!wall) return false;

    if (this.level.hasLadder(wall.cx, wall.cz, dir)) {
      this.startLadder(wall.cx, wall.cz, dir);
      return true;
    }
    const ledge = this.ledges(wall.cx, wall.cz, dir).find((l) => {
      const rise = l.y - this.y;
      return rise > STEP && rise <= MAX_JUMP_GRAB && (l.top || rise > HANG);
    });
    if (!ledge) return false;
    this.snapToFace(wall.cx, wall.cz, dir);
    this.yaw = dir * QUARTER;
    const rise = ledge.y - this.y;
    if (rise <= 3.5 * CLICK) {
      this.startClimbOver('vault', ledge);
      return true;
    }
    // Just enough speed for the hands to peak slightly above the ledge.
    const up = Math.sqrt(2 * GRAVITY * (rise - HANG + 20)) + GRAVITY / 2;
    this.leap('jumpUp', { up, forward: 0 });
    return true;
  }

  private startHang(ledge: Ledge) {
    this.snapToFace(ledge.cx, ledge.cz, ledge.dir);
    this.yaw = ledge.dir * QUARTER;
    this.setAnchor(ledge);
    this.y = ledge.y - HANG;
    this.vy = 0;
    this.speed = 0;
    this.set('hang');
    this.events.push('grab');
  }

  private hang(input: Input) {
    if (!input.action) return this.letGo();
    const dir = this.facing(45)!;
    const cx = cellOf(this.x + DX[dir] * (RADIUS + 20));
    const cz = cellOf(this.z + DZ[dir] * (RADIUS + 20));
    const edge = this.y + HANG;
    const ledge = this.ledges(cx, cz, dir).find((l) => l.y === edge);
    if (!ledge) return this.letGo();
    if (this.ticks < 8 && this.state === 'hang') return;

    if (input.forward && ledge.top) return this.startClimbOver('pullUp', ledge);
    if (input.back && this.level.hasLadder(cx, cz, dir)) {
      this.y -= 12;
      return this.set('ladderDown');
    }
    const side = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    if (side !== 0 && this.canShift(dir, side, (c, d) => this.ledges(c, d, dir).some((l) => l.y === edge))) {
      this.shift(dir, side, 13);
      return this.set(side > 0 ? 'shimmyLeft' : 'shimmyRight', true);
    }
    if (this.state !== 'hang') {
      this.set('hang');
      this.ticks = 8;
    }
  }

  private letGo() {
    this.vy = 0;
    this.speed = 0;
    this.set('fall');
  }

  private startClimbOver(state: 'pullUp' | 'vault', ledge: Ledge) {
    const inside = RADIUS * 2 + 10;
    this.from = { x: this.x, y: this.y, z: this.z, yaw: this.yaw };
    this.to = {
      x: this.x + DX[ledge.dir] * inside,
      y: ledge.y,
      z: this.z + DZ[ledge.dir] * inside,
      yaw: this.yaw,
    };
    this.setAnchor(ledge);
    this.climbTicks = state === 'pullUp' ? PULL_UP_TICKS : ledge.y - this.y > 2.5 * CLICK ? 24 : 18;
    this.speed = 0;
    this.set(state);
  }

  private setAnchor(ledge: Ledge) {
    this.anchor = { x: this.x + DX[ledge.dir] * RADIUS, y: ledge.y, z: this.z + DZ[ledge.dir] * RADIUS };
  }

  private climbOver(input: Input) {
    const rise = this.to.y - this.from.y;
    const t = clamp(this.ticks / this.climbTicks, 0, 1);
    const up = smooth(clamp(t / 0.75, 0, 1));
    const over = smooth(clamp((t - 0.5) / 0.5, 0, 1));
    this.y = this.from.y + rise * up;
    this.x = this.from.x + (this.to.x - this.from.x) * over;
    this.z = this.from.z + (this.to.z - this.from.z) * over;
    if (t >= 1) {
      this.turn = 0;
      this.set('stand');
      if (input.forward && !input.walk) this.set('run');
    }
  }

  // --- Ladders ---------------------------------------------------------------

  private startLadder(cx: number, cz: number, dir: Dir) {
    this.snapToFace(cx, cz, dir);
    this.yaw = dir * QUARTER;
    this.vy = 0;
    this.speed = 0;
    this.set('ladder');
    this.events.push('grab');
  }

  private ladder(input: Input, pressed: { jump: boolean }) {
    if (pressed.jump) return this.leap('jumpBack', JUMP.back, Math.PI);
    if (!input.action) return this.letGo();
    const dir = this.facing(45)!;
    const cx = cellOf(this.x + DX[dir] * (RADIUS + 20));
    const cz = cellOf(this.z + DZ[dir] * (RADIUS + 20));
    const top = this.level.floor(cx, cz);
    const side = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    if (input.forward) {
      this.y += 12;
      this.set('ladderUp', true);
      if (this.y + HANG >= top) this.startHang({ cx, cz, dir, y: top, top: true });
    } else if (input.back) {
      this.y -= 12;
      this.set('ladderDown', true);
      const floor = this.level.floorAt(this.x, this.z);
      if (this.y <= floor) {
        this.y = floor;
        this.set('stand');
      }
    } else if (side !== 0 && this.canShift(dir, side, (c, d) => this.level.hasLadder(c, d, dir))) {
      this.shift(dir, side, 10);
      this.set(side > 0 ? 'ladderLeft' : 'ladderRight', true);
    } else this.set('ladder', true);
  }

  /** Can the player slide sideways along a wall while hanging on it? */
  private canShift(dir: Dir, side: number, holds: (cx: number, cz: number) => boolean) {
    const s = ((dir + side + 4) % 4) as Dir;
    const x = this.x + DX[s] * (RADIUS + 14);
    const z = this.z + DZ[s] * (RADIUS + 14);
    if (this.level.floorAt(x, z) > this.y) return false;
    return holds(cellOf(x + DX[dir] * (RADIUS + 20)), cellOf(z + DZ[dir] * (RADIUS + 20)));
  }

  private shift(dir: Dir, side: number, amount: number) {
    const s = (dir + side + 4) % 4;
    this.x += DX[s] * amount;
    this.z += DZ[s] * amount;
  }

  // --- Push blocks -----------------------------------------------------------

  private tryGrabBlock(): boolean {
    const dir = this.facing(35);
    if (dir === null) return false;
    const wall = this.wallAhead(dir);
    const block = wall && this.level.blockAt(wall.cx, wall.cz);
    if (!block || this.level.baseFloor(block.cx, block.cz) !== this.y) return false;
    this.snapToFace(block.cx, block.cz, dir);
    if (dir % 2 === 0) this.x = block.x;
    else this.z = block.z;
    this.yaw = dir * QUARTER;
    this.speed = 0;
    this.block = block;
    this.set('blockGrab');
    return true;
  }

  private blockGrab(input: Input) {
    if (!input.action || !this.block) {
      this.block = null;
      return this.set('stand');
    }
    if (this.ticks < 10) return;
    if (input.forward) this.startBlockMove(1);
    else if (input.back) this.startBlockMove(-1);
  }

  private startBlockMove(sign: 1 | -1) {
    const b = this.block!;
    const dir = this.facing(45)!;
    const dx = DX[dir] * sign;
    const dz = DZ[dir] * sign;
    // Pushing needs a free sector behind the block, pulling one behind us.
    const steps = sign === 1 ? 1 : 2;
    const cx = b.cx + dx * steps;
    const cz = b.cz + dz * steps;
    if (this.level.floor(cx, cz) !== this.y) return;
    this.from = { x: this.x, y: this.y, z: this.z, yaw: this.yaw };
    this.to = { x: this.x + dx * SECTOR, y: this.y, z: this.z + dz * SECTOR, yaw: this.yaw };
    b.cx += dx;
    b.cz += dz;
    this.set(sign === 1 ? 'blockPush' : 'blockPull');
    this.events.push('blockMove');
  }

  private blockMove(input: Input) {
    const b = this.block!;
    const t = smooth(clamp(this.ticks / BLOCK_TICKS, 0, 1));
    const dx = this.to.x - this.from.x;
    const dz = this.to.z - this.from.z;
    this.x = this.from.x + dx * t;
    this.z = this.from.z + dz * t;
    b.x = (b.cx + 0.5) * SECTOR - dx * (1 - t);
    b.z = (b.cz + 0.5) * SECTOR - dz * (1 - t);
    if (this.ticks >= BLOCK_TICKS) {
      if (!input.action) this.block = null;
      this.set(input.action ? 'blockGrab' : 'stand');
    }
  }

  // --- Collision helpers -----------------------------------------------------

  /** The cardinal direction faced, if within `tolerance` degrees of one. */
  private facing(tolerance: number): Dir | null {
    const dir = (((Math.round(this.yaw / QUARTER) % 4) + 4) % 4) as Dir;
    const off = Math.abs(wrapAngle(this.yaw - dir * QUARTER));
    return off <= tolerance * DEG + 1e-6 ? dir : null;
  }

  /** The sector in front, if the player is close to it and it is higher. */
  private wallAhead(dir: Dir, reach = REACH) {
    const cx = cellOf(this.x + DX[dir] * (RADIUS + reach));
    const cz = cellOf(this.z + DZ[dir] * (RADIUS + reach));
    if (cx === cellOf(this.x) && cz === cellOf(this.z)) return null;
    return this.level.floor(cx, cz) > this.y + AIR_STEP ? { cx, cz } : null;
  }

  /** Stand flush against the face of a sector. */
  private snapToFace(cx: number, cz: number, dir: Dir) {
    if (dir === 0) this.z = cz * SECTOR - RADIUS;
    if (dir === 2) this.z = (cz + 1) * SECTOR + RADIUS;
    if (dir === 1) this.x = cx * SECTOR - RADIUS;
    if (dir === 3) this.x = (cx + 1) * SECTOR + RADIUS;
  }

  private solid(x: number, z: number, step: number) {
    return this.level.floorAt(x, z) > this.y + step;
  }

  /** Move along `moveYaw`, sliding along walls. */
  private move(step: number) {
    const dx = Math.sin(this.moveYaw) * this.speed;
    const dz = Math.cos(this.moveYaw) * this.speed;
    const wasX = this.x;
    const wasZ = this.z;
    this.x = this.slide(this.x, dx, (x) => this.solid(x, this.z, step));
    this.z = this.slide(this.z, dz, (z) => this.solid(this.x, z, step));
    this.roundObstacles(wasX, wasZ, step);
  }

  /** Slide around rocks and trees; where that is not possible, stop. */
  private roundObstacles(wasX: number, wasZ: number, step: number) {
    const o = this.level.obstacleAt(this.x, this.y, this.z, RADIUS);
    if (!o) return;
    const d = Math.hypot(this.x - o.x, this.z - o.z) || 1;
    const min = o.r + RADIUS;
    // Someone who is already inside (after a fall) is eased out instead of thrown.
    const out = Math.min(min, Math.max(d, Math.hypot(wasX - o.x, wasZ - o.z)) + 35);
    const x = o.x + ((this.x - o.x) / d) * out;
    const z = o.z + ((this.z - o.z) / d) * out;
    const walled = [0, 1, 2, 3].some((k) => this.solid(x + DX[k] * RADIUS * 0.98, z + DZ[k] * RADIUS * 0.98, step));
    const other = this.level.obstacles.some((p) => p !== o && this.y < p.top && this.y > p.top - 8 * CLICK && Math.hypot(p.x - x, p.z - z) < p.r + RADIUS - 1);
    const inside = Math.hypot(wasX - o.x, wasZ - o.z) < min - 2;
    if ((walled || other) && !inside) {
      this.x = wasX;
      this.z = wasZ;
    } else {
      this.x = x;
      this.z = z;
    }
  }

  private slide(pos: number, delta: number, solid: (v: number) => boolean) {
    if (Math.abs(delta) < 1e-6) return pos;
    const s = Math.sign(delta);
    const next = pos + delta;
    if (!solid(next + s * RADIUS)) return next;
    const cell = cellOf(next + s * RADIUS);
    const limit = s > 0 ? cell * SECTOR - RADIUS : (cell + 1) * SECTOR + RADIUS;
    return s > 0 ? Math.max(pos, Math.min(next, limit)) : Math.min(pos, Math.max(next, limit));
  }

  /** Ease the body out of walls it overlaps, e.g. just after leaving a ledge. */
  private pushOut(step: number) {
    for (let d = 0; d < 4; d++) {
      const px = this.x + DX[d] * RADIUS;
      const pz = this.z + DZ[d] * RADIUS;
      if (!this.solid(px, pz, step)) continue;
      if (cellOf(px) === cellOf(this.x) && cellOf(pz) === cellOf(this.z)) continue;
      const wasX = this.x;
      const wasZ = this.z;
      this.snapToFace(cellOf(px), cellOf(pz), d as Dir);
      this.x = wasX + clamp(this.x - wasX, -35, 35);
      this.z = wasZ + clamp(this.z - wasZ, -35, 35);
    }
  }

  // --- Harm ------------------------------------------------------------------

  /** Take a hit. Returns false when it had no effect. */
  hurt(amount: number) {
    if (this.safeTicks > 0 || this.state === 'dead' || this.state === 'roll') return false;
    this.health -= amount;
    this.safeTicks = 24;
    this.events.push('hurt');
    if (this.health <= 0) this.die();
    return true;
  }

  die() {
    if (this.state === 'dead') return;
    this.health = 0;
    this.speed = 0;
    this.vy = 0;
    this.block = null;
    this.events.push('death');
    this.set('dead');
  }

  private checkHazards() {
    if (this.state === 'dead') return;
    const cx = cellOf(this.x);
    const cz = cellOf(this.z);
    if (this.level.hasSpikes(cx, cz) && this.y <= this.level.floor(cx, cz) + 40) return this.die();
    if (this.airborne && this.y < this.groundY - ABYSS_FALL && this.level.floor(cx, cz) <= ABYSS) this.die();
  }

  // --- Bookkeeping -----------------------------------------------------------

  private touchBeacons() {
    if (this.airborne || this.state === 'dead') return;
    for (const b of this.level.beacons) {
      if (Math.hypot(b.x - this.x, b.z - this.z) > 450) continue;
      const floor = this.level.floorAt(b.x, b.z);
      if (Math.abs(floor - this.y) > STEP) continue;
      if (b.lit && this.health >= MAX_HEALTH) continue;
      this.events.push(b.lit ? 'rest' : 'beacon');
      b.lit = true;
      this.checkpoint = { x: this.x, y: this.y, z: this.z, yaw: this.yaw };
      this.health = MAX_HEALTH;
    }
  }

  private savePrevious() {
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.prevYaw = this.yaw;
    this.prevTravelled = this.travelled;
    for (const b of this.level.blocks) {
      b.prevX = b.x;
      b.prevZ = b.z;
    }
  }

  private set(state: State, keep = false) {
    if (keep && this.state === state) return;
    this.state = state;
    this.ticks = 0;
  }
}

const smooth = (t: number) => t * t * (3 - 2 * t);

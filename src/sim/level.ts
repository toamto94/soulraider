import { CLICK, SECTOR } from './constants';

/** Cardinal direction: 0 = +z, 1 = +x, 2 = -z, 3 = -x. Yaw is dir * 90°. */
export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DZ = [1, 0, -1, 0] as const;

export interface Block {
  cx: number;
  cz: number;
  /** Rendered position in units; differs from the cell while being moved. */
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  /** Where it stands at the beginning. */
  home: [number, number];
}

/** What a sector is made of. Only affects looks and sounds. */
export type Material = 'rock' | 'path' | 'brick' | 'cap';

/** A lever or keyhole on the wall face of a sector, used while facing `dir`. */
export interface Switch {
  cx: number;
  cz: number;
  dir: Dir;
  /** The door it works on; a door opens once all its switches are used. */
  door: number;
  /** A keyhole needs the key, a lever does not. */
  key: boolean;
  used: boolean;
}

export interface Door {
  cx: number;
  cz: number;
  /** Which way someone walks through it. */
  dir: Dir;
  closedHeight: number;
  openHeight: number;
  /** 0 = shut, 1 = fully raised. */
  open: number;
  opening: boolean;
  /** Opens when its guards are dead. */
  warded: boolean;
}

export interface Item {
  kind: 'key' | 'relic';
  x: number;
  z: number;
  taken: boolean;
}

/** A blade swinging along the x axis on a long chain. */
export interface Blade {
  x: number;
  z: number;
  /** The direction it swings in; x unless set. */
  axis?: 'x' | 'z';
  /** Ticks for a full swing there and back. */
  period: number;
  offset: number;
}

/** Ground that gives way shortly after someone steps on it. */
export interface Crumble {
  cx: number;
  cz: number;
  height: number;
  /** What lies below once it has fallen. */
  bottom: number;
  /** A slab in the floor that looks almost like its neighbours. */
  hidden: boolean;
  /** Ticks since it was first stepped on, or -1. */
  ticks: number;
}

export interface EnemySpawn {
  x: number;
  z: number;
  dir: Dir;
  brute?: boolean;
  /** The last enemy of the level: bigger, tougher, faster. */
  boss?: boolean;
  /** A door that stays shut until every enemy with its number is dead. */
  ward?: number;
  /** Lies buried until the player comes close. */
  ambush?: boolean;
}

/** A sound out of the dark, heard once when the player first gets here. */
export interface Cue {
  x: number;
  z: number;
  radius: number;
  sound: 'whisper' | 'scream' | 'chains' | 'horn' | 'breath';
}

export interface Hint {
  x: number;
  z: number;
  radius: number;
  text: string;
}

export type ObstacleKind = 'rock' | 'stump' | 'tree' | 'gibbet' | 'brazier';

/** Something solid that stands on the ground. Nobody walks through it. */
export interface Obstacle {
  kind: ObstacleKind;
  x: number;
  z: number;
  /** Radius of the solid part, and height of its top (absolute). */
  r: number;
  top: number;
  turn: number;
}

export interface Beacon {
  x: number;
  z: number;
  lit: boolean;
}

export interface Label {
  x: number;
  z: number;
  /** Height above the floor, in clicks. */
  up: number;
  text: string;
}

export const BLOCK_HEIGHT = 4 * CLICK;
/** Floor height of sectors that are bottomless. */
export const ABYSS = -200 * CLICK;

/** A grid of sectors, each with one floor height. */
export class Level {
  private base: Int32Array;
  private materials: Material[];
  private ladders = new Set<string>();
  private cracks = new Map<string, number>();
  blocks: Block[] = [];
  obstacles: Obstacle[] = [];
  private clear = new Set<number>();
  private wild = new Set<number>();
  private reach: Set<number> | null = null;
  beacons: Beacon[] = [];
  labels: Label[] = [];
  switches: Switch[] = [];
  doors: Door[] = [];
  items: Item[] = [];
  blades: Blade[] = [];
  crumbles: Crumble[] = [];
  spawns: EnemySpawn[] = [];
  hints: Hint[] = [];
  cues: Cue[] = [];
  /** Wall torches: position, height above the floor, and the wall they hang on. */
  torches: { x: number; z: number; dir: Dir }[] = [];
  /** Reaching this spot finishes the level. */
  exit: { x: number; z: number } | null = null;
  private spikes = new Set<number>();
  spawn = { x: SECTOR * 1.5, z: SECTOR * 1.5, dir: 0 as Dir };

  constructor(
    readonly width: number,
    readonly depth: number,
    readonly wallHeight = 28 * CLICK,
  ) {
    this.base = new Int32Array(width * depth);
    this.materials = new Array(width * depth).fill('rock');
    this.rect(0, 0, width - 1, 0, wallHeight / CLICK);
    this.rect(0, depth - 1, width - 1, depth - 1, wallHeight / CLICK);
    this.rect(0, 0, 0, depth - 1, wallHeight / CLICK);
    this.rect(width - 1, 0, width - 1, depth - 1, wallHeight / CLICK);
  }

  /** Set the floor height of a rectangle of sectors (inclusive), in clicks. */
  rect(x0: number, z0: number, x1: number, z1: number, clicks: number) {
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        this.base[z * this.width + x] = clicks * CLICK;
        this.wild.delete(z * this.width + x);
      }
  }
  /** Overgrown cliff that nobody ever gets to. */
  markWild(cx: number, cz: number) {
    this.wild.add(cz * this.width + cx);
  }
  isWild(cx: number, cz: number) {
    return this.wild.has(cz * this.width + cx);
  }
  /** Sectors that must stay free of rocks, e.g. where a block is pushed. */
  keepClear(x0: number, z0: number, x1: number, z1: number) {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.clear.add(z * this.width + x);
  }
  isClear(cx: number, cz: number) {
    return this.clear.has(cz * this.width + cx);
  }

  addObstacle(kind: ObstacleKind, x: number, z: number, r: number, height: number, turn = 0) {
    this.obstacles.push({ kind, x, z, r, top: this.floorAt(x, z) + height, turn });
  }
  /** The solid thing that a body of radius `r` at this place would overlap. */
  obstacleAt(x: number, y: number, z: number, r: number) {
    return this.obstacles.find((o) => {
      const dx = o.x - x, dz = o.z - z, d = o.r + r;
      return Math.abs(dx) < d && Math.abs(dz) < d && dx * dx + dz * dz < d * d - 1 && y < o.top && y > o.top - 8 * CLICK;
    });
  }

  /** Could anyone ever stand on this sector? Worked out once, when the level is complete. */
  reachable(cx: number, cz: number) {
    if (!this.reach) {
      this.reach = new Set();
      const open: [number, number][] = [];
      const height = (x: number, z: number) => this.doors.find((d) => d.cx === x && d.cz === z)?.openHeight ?? this.baseFloor(x, z);
      const add = (x: number, z: number) => {
        const k = z * this.width + x;
        if (this.reach!.has(k)) return;
        this.reach!.add(k);
        open.push([x, z]);
      };
      add(Math.floor(this.spawn.x / SECTOR), Math.floor(this.spawn.z / SECTOR));
      // Reached in ways the search below does not know, such as over a block.
      for (const i of this.items) add(Math.floor(i.x / SECTOR), Math.floor(i.z / SECTOR));
      for (const s of this.switches) add(s.cx - DX[s.dir], s.cz - DZ[s.dir]);
      while (open.length) {
        const [x, z] = open.pop()!;
        const h = height(x, z);
        for (let d = 0; d < 4; d++)
          for (let n = 1; n <= 4; n++) {
            const a = x + DX[d] * n, b = z + DZ[d] * n;
            if (a < 0 || b < 0 || a >= this.width || b >= this.depth) break;
            const g = height(a, b);
            if (g > ABYSS && (g - h <= 7 * CLICK || (n <= 2 && this.hasLadder(a, b, d as Dir)))) add(a, b);
            // Beyond this one only if there is a gap to leap over.
            if (g > h - 2 * CLICK) break;
          }
      }
    }
    return this.reach.has(cz * this.width + cx);
  }

  setFloor(cx: number, cz: number, height: number) {
    this.base[cz * this.width + cx] = height;
  }

  paint(x0: number, z0: number, x1: number, z1: number, material: Material) {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.materials[z * this.width + x] = material;
  }
  material(cx: number, cz: number): Material {
    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) return 'rock';
    return this.materials[cz * this.width + cx];
  }

  addSpikes(x0: number, z0: number, x1: number, z1: number) {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.spikes.add(z * this.width + x);
  }
  hasSpikes(cx: number, cz: number) {
    return this.spikes.has(cz * this.width + cx);
  }

  /** Close an opening in a wall. Its sector must already have the open height. */
  addDoor(cx: number, cz: number, dir: Dir, clicks: number, warded = false) {
    const openHeight = this.baseFloor(cx, cz);
    const closedHeight = openHeight + clicks * CLICK;
    this.doors.push({ cx, cz, dir, openHeight, closedHeight, open: 0, opening: false, warded });
    this.setFloor(cx, cz, closedHeight);
    return this.doors.length - 1;
  }

  addCrumble(cx: number, cz: number) {
    this.crumbles.push({ cx, cz, height: this.baseFloor(cx, cz), bottom: ABYSS, hidden: false, ticks: -1 });
  }
  /** A slab that breaks away into a pit; `clicks` is the height of its bottom. */
  addTrap(cx: number, cz: number, clicks: number) {
    this.crumbles.push({ cx, cz, height: this.baseFloor(cx, cz), bottom: clicks * CLICK, hidden: true, ticks: -1 });
  }
  trapAt(cx: number, cz: number) {
    return this.crumbles.find((c) => c.hidden && c.cx === cx && c.cz === cz);
  }

  /** True when nothing solid is between two points. */
  clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 128);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.floorAt(ax + (bx - ax) * t, az + (bz - az) * t) > ay + (by - ay) * t) return false;
    }
    return true;
  }

  /** Make the face of a sector climbable for someone facing `dir`. */
  addLadder(cx: number, cz: number, dir: Dir) {
    this.ladders.add(`${cx},${cz},${dir}`);
  }
  hasLadder(cx: number, cz: number, dir: Dir) {
    return this.ladders.has(`${cx},${cz},${dir}`);
  }
  allLadders() {
    return [...this.ladders].map((k) => k.split(',').map(Number) as [number, number, Dir]);
  }

  /** A crack in a wall face that can be hung from, but not pulled up onto. */
  addCrack(cx: number, cz: number, dir: Dir, clicks: number) {
    this.cracks.set(`${cx},${cz},${dir}`, clicks * CLICK);
  }
  crackAt(cx: number, cz: number, dir: Dir) {
    return this.cracks.get(`${cx},${cz},${dir}`);
  }
  allCracks() {
    return [...this.cracks].map(([k, y]) => {
      const [cx, cz, dir] = k.split(',').map(Number);
      return { cx, cz, dir: dir as Dir, y };
    });
  }

  addBlock(cx: number, cz: number) {
    const x = (cx + 0.5) * SECTOR;
    const z = (cz + 0.5) * SECTOR;
    this.blocks.push({ cx, cz, x, z, prevX: x, prevZ: z, home: [cx, cz] });
  }
  resetBlock(b: Block) {
    [b.cx, b.cz] = b.home;
    b.x = b.prevX = (b.cx + 0.5) * SECTOR;
    b.z = b.prevZ = (b.cz + 0.5) * SECTOR;
  }
  blockAt(cx: number, cz: number) {
    return this.blocks.find((b) => b.cx === cx && b.cz === cz);
  }

  baseFloor(cx: number, cz: number) {
    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) return this.wallHeight;
    return this.base[cz * this.width + cx];
  }
  /** Floor height of a sector including a push block standing on it. */
  floor(cx: number, cz: number) {
    return this.baseFloor(cx, cz) + (this.blockAt(cx, cz) ? BLOCK_HEIGHT : 0);
  }
  floorAt(x: number, z: number) {
    return this.floor(Math.floor(x / SECTOR), Math.floor(z / SECTOR));
  }
}

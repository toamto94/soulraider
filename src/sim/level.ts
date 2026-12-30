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

/** A grid of sectors, each with one floor height. */
export class Level {
  private base: Int32Array;
  private ladders = new Set<string>();
  private cracks = new Map<string, number>();
  blocks: Block[] = [];
  beacons: Beacon[] = [];
  labels: Label[] = [];
  spawn = { x: SECTOR * 1.5, z: SECTOR * 1.5, dir: 0 as Dir };

  constructor(
    readonly width: number,
    readonly depth: number,
    readonly wallHeight = 28 * CLICK,
  ) {
    this.base = new Int32Array(width * depth);
    this.rect(0, 0, width - 1, 0, wallHeight / CLICK);
    this.rect(0, depth - 1, width - 1, depth - 1, wallHeight / CLICK);
    this.rect(0, 0, 0, depth - 1, wallHeight / CLICK);
    this.rect(width - 1, 0, width - 1, depth - 1, wallHeight / CLICK);
  }

  /** Set the floor height of a rectangle of sectors (inclusive), in clicks. */
  rect(x0: number, z0: number, x1: number, z1: number, clicks: number) {
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) this.base[z * this.width + x] = clicks * CLICK;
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
    this.blocks.push({ cx, cz, x, z, prevX: x, prevZ: z });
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

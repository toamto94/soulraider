import { CLICK, SECTOR } from './constants';
import { ABYSS, DX, DZ, type Level, type ObstacleKind } from './level';

/** Small seeded generator, so that every rock is in the same place each time. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Walls lower than this can be climbed, so their foot stays clear. */
const TOO_HIGH = 8 * CLICK;

/**
 * Lays fallen rocks and stumps at the foot of walls nobody can climb. All of
 * them are solid: the simulation decides where they are, the picture follows.
 */
export function furnish(l: Level, seed = 5) {
  const r = random(seed);
  for (const b of l.beacons) l.addObstacle('brazier', b.x, b.z, 270, 500);
  const things = [
    ...l.switches.map((s) => [(s.cx + 0.5 - DX[s.dir]) * SECTOR, (s.cz + 0.5 - DZ[s.dir]) * SECTOR]),
    ...l.items.map((i) => [i.x, i.z]),
    ...l.beacons.map((b) => [b.x, b.z]),
    ...l.spawns.map((e) => [e.x, e.z]),
    ...l.doors.map((d) => [(d.cx + 0.5) * SECTOR, (d.cz + 0.5) * SECTOR]),
    ...l.obstacles.filter((o) => o.kind !== 'brazier').map((o) => [o.x, o.z]),
    [l.spawn.x, l.spawn.z],
  ];
  for (let cz = 0; cz < l.depth; cz++)
    for (let cx = 0; cx < l.width; cx++) {
      const h = l.baseFloor(cx, cz);
      const mat = l.material(cx, cz);
      if (h <= ABYSS || !l.reachable(cx, cz) || l.isClear(cx, cz) || mat === 'cap' || l.hasSpikes(cx, cz)) continue;
      if (l.crumbles.some((c) => c.cx === cx && c.cz === cz)) continue;
      for (let d = 0 as 0 | 1 | 2 | 3; d < 4; d++) {
        const nx = cx + DX[d], nz = cz + DZ[d];
        if (l.baseFloor(nx, nz) < h + TOO_HIGH || l.hasLadder(nx, nz, d) || l.crackAt(nx, nz, d) !== undefined) continue;
        // Only where plenty of room is left to walk past.
        if ([1, 2, 3].some((n) => l.baseFloor(cx - DX[d] * n, cz - DZ[d] * n) !== h || l.hasSpikes(cx - DX[d] * n, cz - DZ[d] * n))) continue;
        if (r() > 0.62) continue;
        const size = 90 + r() * 110;
        const along = (r() - 0.5) * (SECTOR - size * 2 - 60);
        const out = SECTOR / 2 - size * 0.55;
        const x = (cx + 0.5) * SECTOR + DX[d] * out + DZ[d] * along;
        const z = (cz + 0.5) * SECTOR + DZ[d] * out + DX[d] * along;
        if (things.some(([a, b]) => Math.hypot(a - x, b - z) < 0.95 * SECTOR)) continue;
        const kind: ObstacleKind = size > 150 && r() < 0.25 ? 'stump' : 'rock';
        l.addObstacle(kind, x, z, size, size * 1.5, r() * 6.28);
      }
    }
}

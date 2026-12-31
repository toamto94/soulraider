import { CLICK, SECTOR } from './constants';
import { furnish } from './furnish';
import { ABYSS, Level } from './level';

const mid = (c: number) => (c + 0.5) * SECTOR;

/** Repeatable noise per sector, for uneven cliffs. */
const rough = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Level 1, "Mooncap Ledge". The way leads along a cliff towards +z: the cliff
 * rises on the right (low x), the abyss opens on the left (high x).
 */
export function createMooncap(): Level {
  const l = new Level(26, 146, 60 * CLICK);
  l.rect(0, 0, 25, 145, ABYSS / CLICK);
  l.spawn = { x: mid(8), z: mid(3), dir: 0 };

  // The cliff that carries the path.
  const pathHeight = (z: number) => (z < 14 ? 0 : z < 17 ? 3 : z < 42 ? 9 : z < 100 ? 23 : z < 118 ? 42 : 24);
  for (let z = 0; z < 146; z++)
    for (let x = 0; x <= 5; x++) {
      const rise = [40, 34, 27, 20, 15, 12][x] + Math.floor(rough(x, z) * 4);
      l.rect(x, z, x, z, pathHeight(z) + rise);
      l.markWild(x, z);
    }

  // 1. The ledge where the climb begins.
  l.rect(6, 0, 11, 0, 22);
  l.rect(6, 1, 11, 1, 13);
  l.rect(6, 2, 11, 9, 0);
  l.paint(8, 2, 9, 9, 'path');
  l.beacons.push({ x: mid(10), z: mid(4), lit: false });
  l.rect(12, 6, 12, 7, -6); // Secret: only visible from the edge.
  l.items.push({ kind: 'relic', x: mid(12), z: mid(7), taken: false });

  // 2. First jump, then up two steps.
  l.rect(6, 11, 11, 13, 0);
  l.rect(6, 14, 11, 16, 3);
  l.paint(8, 11, 9, 16, 'path');

  // 3. Ruined court with a shut gate. The lever is out on the spire.
  l.rect(6, 17, 12, 24, 9);
  l.paint(6, 18, 12, 24, 'path');
  l.rect(6, 25, 12, 25, 19);
  l.rect(9, 25, 9, 25, 9);
  l.rect(6, 26, 7, 33, 19);
  l.rect(11, 26, 12, 33, 19);
  l.paint(6, 25, 12, 33, 'brick');
  l.addTrap(8, 19, 4);
  const gate = l.addDoor(9, 25, 0, 10);
  l.spawns.push({ x: mid(9), z: mid(22), dir: 2 });

  for (const [x, z] of [[14, 20], [16, 20], [16, 22]]) {
    l.rect(x, z, x, z, 9);
    l.paint(x, z, x, z, 'cap');
  }
  l.rect(16, 24, 18, 26, 10);
  l.rect(17, 26, 17, 26, 15);
  l.paint(17, 26, 17, 26, 'brick');
  l.switches.push({ cx: 17, cz: 26, dir: 0, door: gate, key: false, used: false });

  // 4. Passage with swinging blades.
  l.rect(8, 26, 10, 33, 9);
  l.paint(8, 26, 10, 33, 'path');
  l.blades.push({ x: mid(9), z: mid(28), period: 84, offset: 0 });
  l.blades.push({ x: mid(9), z: mid(31), period: 72, offset: 30 });

  for (const z of [27, 30, 33]) l.torches.push({ x: 8 * SECTOR, z: z * SECTOR, dir: 3 }, { x: 11 * SECTOR, z: z * SECTOR, dir: 1 });
  for (const x of [7.6, 11.4]) l.torches.push({ x: x * SECTOR, z: 25 * SECTOR, dir: 0 }, { x: x * SECTOR, z: 51 * SECTOR, dir: 0 }, { x: x * SECTOR, z: 58 * SECTOR, dir: 0 });

  // 5. Terrace with a pit of thorns; vines lead up the rock face.
  l.rect(6, 34, 12, 41, 9);
  l.rect(6, 37, 12, 38, 4);
  l.addSpikes(6, 37, 12, 38);
  l.paint(8, 34, 9, 36, 'path');
  l.beacons.push({ x: mid(11), z: mid(34), lit: false });
  l.spawns.push({ x: mid(7), z: mid(40), dir: 2 });
  l.spawns.push({ x: mid(10), z: mid(40), dir: 2, ambush: true });

  // 6. The village square.
  l.rect(6, 42, 12, 50, 23);
  l.paint(7, 43, 11, 50, 'path');
  l.addLadder(8, 42, 0);
  l.addLadder(9, 42, 0);
  l.beacons.push({ x: mid(7), z: mid(43), lit: false });
  l.spawns.push({ x: mid(9), z: mid(47), dir: 2 });
  l.spawns.push({ x: mid(11), z: mid(48), dir: 3, ambush: true });
  l.addBlock(7, 45);
  l.rect(6, 49, 6, 49, 32); // Secret: needs the block.
  l.items.push({ kind: 'relic', x: mid(6), z: mid(49), taken: false });

  // The key: out over cracked pillars, back over sound ones.
  for (const [x, z, h] of [[14, 45, 23], [16, 45, 23], [19, 48, 21], [17, 48, 20], [15, 48, 20], [13, 48, 20]]) {
    l.rect(x, z, x, z, h);
    l.paint(x, z, x, z, 'cap');
  }
  l.addCrumble(14, 45);
  l.addCrumble(16, 45);
  l.rect(18, 44, 20, 46, 23);
  l.items.push({ kind: 'key', x: mid(19), z: mid(45), taken: false });

  l.addTrap(9, 46, 17);

  l.keepClear(6, 43, 8, 49);

  // 7. The locked gate and the first big guard. The way out opens when it falls.
  l.rect(6, 51, 12, 51, 33);
  l.rect(9, 51, 9, 51, 23);
  l.paint(6, 51, 12, 51, 'brick');
  const lock = l.addDoor(9, 51, 0, 10);
  l.switches.push({ cx: 10, cz: 51, dir: 0, door: lock, key: true, used: false });
  l.rect(6, 52, 12, 57, 23);
  l.paint(7, 52, 11, 57, 'path');
  l.rect(6, 58, 12, 58, 34);
  l.rect(9, 58, 9, 58, 24);
  l.paint(6, 58, 12, 58, 'brick');
  const guard = l.addDoor(9, 58, 0, 10, true);
  l.spawns.push({ x: mid(9), z: mid(55), dir: 2, brute: true, ward: guard });
  l.spawns.push({ x: mid(7), z: mid(53), dir: 1, ambush: true });

  // 8. The sunken stair: down again, over a break in the rock.
  l.rect(6, 59, 12, 61, 24);
  l.beacons.push({ x: mid(11), z: mid(60), lit: false });
  l.rect(6, 62, 12, 64, 21);
  l.rect(6, 65, 12, 67, 18);
  l.rect(6, 70, 12, 73, 18);
  l.paint(8, 59, 9, 67, 'path');
  l.paint(8, 70, 9, 73, 'path');
  l.addTrap(9, 63, 13);
  l.spawns.push({ x: mid(8), z: mid(66), dir: 2 });
  l.spawns.push({ x: mid(11), z: mid(66), dir: 3, ambush: true });
  for (const x of [7.6, 11.4]) l.torches.push({ x: x * SECTOR, z: 74 * SECTOR, dir: 0 });

  // 9. The bone house. Its north gate has two levers: one on a gallery that
  // needs the block, one beyond blades and thorn pits, with a short way back.
  const plan = [
    '###.###########', // z 74
    '#.....#.......#',
    '#.....#.......#',
    '#........###..#',
    '#.....#..###ss#',
    '#.....#..###ss#',
    '#GG...#.####..#',
    '#GG...#.####..#',
    '#GG...#.####ss#',
    '####.##.####ss#', // z 83
    '#.....#.#eeeee#',
    '#.....#.Leeeee#',
    '#.....#.#eeeee#',
    '#.....#.#eeeee#',
    '#.....#######n#',
    '##.############', // z 89
  ];
  const heights: Record<string, number> = { '#': 36, '.': 18, G: 28, s: 13, e: 21, L: 27, n: 28 };
  plan.forEach((row, j) => [...row].forEach((c, i) => {
    const x = 6 + i, z = 74 + j;
    l.rect(x, z, x, z, heights[c]);
    l.paint(x, z, x, z, c === '#' || c === 'L' ? 'brick' : 'path');
    if (c === 's') l.addSpikes(x, z, x, z);
  }));
  const bones = l.addDoor(10, 83, 0, 10);
  l.paint(10, 83, 10, 83, 'brick');
  l.addBlock(10, 77);
  l.keepClear(7, 75, 11, 82);
  l.switches.push({ cx: 6, cz: 81, dir: 3, door: bones, key: false, used: false });
  l.switches.push({ cx: 20, cz: 86, dir: 1, door: bones, key: false, used: false });
  l.items.push({ kind: 'relic', x: mid(19), z: mid(88), taken: false }); // Secret: a niche above the thorns' end.
  l.blades.push({ x: mid(15), z: 76 * SECTOR, axis: 'z', period: 80, offset: 0 });
  l.blades.push({ x: mid(17), z: 76 * SECTOR, axis: 'z', period: 68, offset: 25 });
  l.beacons.push({ x: mid(7), z: mid(76), lit: false });
  l.spawns.push({ x: mid(9), z: mid(79), dir: 2 });
  l.spawns.push({ x: mid(11), z: mid(81), dir: 2, ambush: true });
  l.spawns.push({ x: mid(16), z: mid(85), dir: 1, ambush: true });
  l.spawns.push({ x: mid(17), z: mid(87), dir: 2 });
  l.spawns.push({ x: mid(9), z: mid(87), dir: 0 });
  for (const z of [78, 80]) l.torches.push({ x: 12 * SECTOR, z: z * SECTOR, dir: 1 });
  l.torches.push(
    { x: 7 * SECTOR, z: 78.5 * SECTOR, dir: 3 }, { x: 16 * SECTOR, z: 75 * SECTOR, dir: 2 }, { x: 20 * SECTOR, z: 77 * SECTOR, dir: 1 },
    { x: 20 * SECTOR, z: 81 * SECTOR, dir: 1 }, { x: 13 * SECTOR, z: 82 * SECTOR, dir: 3 }, { x: 17 * SECTOR, z: 88 * SECTOR, dir: 0 },
    { x: 7 * SECTOR, z: 86 * SECTOR, dir: 3 }, { x: 12 * SECTOR, z: 86 * SECTOR, dir: 1 },
  );
  l.beacons.push({ x: mid(11), z: mid(87), lit: false });

  // 10. The broken aqueduct, far out over the abyss.
  l.rect(7, 90, 9, 91, 18);
  l.paint(7, 90, 9, 91, 'path');
  for (const [x, z, h, cracked] of [[8, 94, 18, 0], [8, 95, 18, 0], [8, 97, 18, 1], [10, 97, 18, 0], [21, 106, 28, 0], [19, 106, 28, 1], [17, 106, 27, 1], [15, 106, 26, 0]]) {
    l.rect(x, z, x, z, h);
    l.paint(x, z, x, z, 'cap');
    if (cracked) l.addCrumble(x, z);
  }
  l.rect(12, 97, 15, 101, 30);
  l.addLadder(12, 97, 1);
  l.beacons.push({ x: mid(13), z: mid(100), lit: false });
  l.spawns.push({ x: mid(14), z: mid(98), dir: 0, ambush: true });
  l.rect(14, 102, 20, 104, 46);
  for (let x = 14; x <= 20; x++) l.addCrack(x, 102, 0, 35);
  l.rect(20, 99, 22, 101, 30);
  l.rect(21, 102, 22, 104, 30);
  l.spawns.push({ x: mid(21), z: mid(103), dir: 2 });

  // 11. The court below the bell. The key hangs high up on the cliff.
  l.rect(6, 106, 13, 112, 24);
  l.paint(7, 107, 12, 112, 'path');
  l.rect(4, 105, 5, 112, 40);
  l.addLadder(5, 108, 3);
  l.rect(5, 112, 5, 112, 32);
  l.items.push({ kind: 'key', x: mid(4), z: mid(105), taken: false });
  l.spawns.push({ x: mid(5), z: mid(106), dir: 0 });
  l.spawns.push({ x: mid(9), z: mid(109), dir: 1 });
  l.spawns.push({ x: mid(8), z: mid(111), dir: 1 });
  l.beacons.push({ x: mid(12), z: mid(111), lit: false });
  l.addTrap(10, 108, 19);
  l.rect(6, 113, 13, 113, 38);
  l.rect(9, 113, 9, 113, 24);
  l.paint(6, 113, 13, 113, 'brick');
  const bell = l.addDoor(9, 113, 0, 10);
  l.switches.push({ cx: 10, cz: 113, dir: 0, door: bell, key: true, used: false });
  for (const x of [7.6, 12.4]) l.torches.push({ x: x * SECTOR, z: 113 * SECTOR, dir: 0 });

  // 12. The butcher's walk: blades and thorns take turns.
  l.rect(6, 114, 13, 123, 38);
  l.rect(8, 114, 10, 123, 24);
  l.paint(6, 114, 13, 123, 'brick');
  l.paint(8, 114, 10, 123, 'path');
  for (const [a, b] of [[117, 118]]) {
    l.rect(8, a, 10, b, 19);
    l.addSpikes(8, a, 10, b);
  }
  l.blades.push({ x: mid(9), z: mid(115), period: 72, offset: 0 });
  l.blades.push({ x: mid(9), z: mid(120), period: 80, offset: 20 });
  l.blades.push({ x: mid(9), z: mid(122), period: 64, offset: 45 });
  for (const z of [116, 119, 121]) l.torches.push({ x: 8 * SECTOR, z: z * SECTOR, dir: 3 }, { x: 11 * SECTOR, z: z * SECTOR, dir: 1 });
  l.rect(6, 124, 12, 126, 24);
  l.paint(8, 124, 10, 126, 'path');
  l.beacons.push({ x: mid(7), z: mid(125), lit: false });

  // 13. The arena. Nobody leaves before the Gravewarden is dead.
  l.rect(6, 127, 17, 137, 21);
  l.paint(7, 127, 16, 137, 'path');
  for (const [x, z] of [[8, 130], [14, 130], [8, 135], [14, 135]]) {
    l.rect(x, z, x, z, 31);
    l.paint(x, z, x, z, 'brick');
  }
  l.rect(6, 138, 17, 138, 33);
  l.rect(11, 138, 11, 138, 21);
  l.paint(6, 138, 17, 138, 'brick');
  const last = l.addDoor(11, 138, 0, 10, true);
  l.spawns.push({ x: mid(11), z: mid(135), dir: 2, boss: true, brute: true, ward: last });
  l.spawns.push({ x: mid(9), z: mid(133), dir: 2, ambush: true, ward: last });
  l.spawns.push({ x: mid(15), z: mid(132), dir: 2, ambush: true, ward: last });
  for (const x of [9, 10.6, 12.4, 14]) l.torches.push({ x: x * SECTOR, z: 138 * SECTOR, dir: 0 });
  l.rect(10, 139, 12, 140, 21);
  l.paint(10, 139, 12, 140, 'path');
  l.rect(6, 139, 9, 145, 36);
  l.rect(13, 139, 17, 145, 36);
  l.rect(10, 141, 12, 141, 34);
  l.rect(11, 141, 11, 141, 21);
  l.paint(10, 141, 12, 141, 'brick');
  l.rect(10, 142, 12, 145, 36);
  l.exit = { x: mid(11), z: mid(141) };

  // Dead trees and gibbets on the ground people walk on; more stand on the cliff.
  for (const [x, z] of [[11.8, 9.6], [18.6, 46.7], [18.7, 24.3], [12.7, 56.6], [12.6, 43.3], [12.6, 72.6], [6.5, 72.7], [22.6, 99.5], [15.4, 97.6], [13.6, 109.5], [17.5, 128], [17.5, 136.6]])
    l.addObstacle('tree', x * SECTOR, z * SECTOR, 150, 6 * CLICK, x * 7 + z);
  for (const [x, z, turn] of [[12.75, 18.4, 2.6], [12.75, 40.8, 2.9], [6.3, 52.4, 0.4], [6.3, 9.6, 0.3], [12.75, 65.4, 2.8], [13.7, 112.5, 2.6], [17.6, 132.5, 3.1]])
    l.addObstacle('gibbet', x * SECTOR, z * SECTOR, 90, 7 * CLICK, turn);

  l.cues.push(
    { x: mid(8), z: mid(12), radius: 1400, sound: 'scream' },
    { x: mid(9), z: mid(24), radius: 1300, sound: 'chains' },
    { x: mid(9), z: mid(29), radius: 900, sound: 'breath' },
    { x: mid(8), z: mid(44), radius: 1300, sound: 'whisper' },
    { x: mid(9), z: mid(52), radius: 900, sound: 'horn' },
    { x: mid(9), z: mid(61), radius: 1300, sound: 'breath' },
    { x: mid(9), z: mid(72), radius: 1100, sound: 'chains' },
    { x: mid(13), z: mid(79), radius: 900, sound: 'whisper' },
    { x: mid(17), z: mid(84), radius: 1500, sound: 'scream' },
    { x: mid(8), z: mid(90), radius: 1200, sound: 'breath' },
    { x: mid(20), z: mid(100), radius: 1500, sound: 'whisper' },
    { x: mid(11), z: mid(107), radius: 1800, sound: 'chains' },
    { x: mid(9), z: mid(124), radius: 1000, sound: 'whisper' },
    { x: mid(10), z: mid(128), radius: 2200, sound: 'horn' },
  );
  l.hints.push(
    { x: mid(8), z: mid(3), radius: 1500, text: 'W A S D to move, Shift to walk. Touch the brazier to rest.' },
    { x: mid(8), z: mid(8), radius: 1500, text: 'Hold W and press Space to leap the gap.' },
    { x: mid(8), z: mid(13), radius: 1100, text: 'Hold E and press W to climb.' },
    { x: mid(8), z: mid(16), radius: 1000, text: 'Hold E and press W to jump up and grab the ledge.' },
    { x: mid(8), z: mid(19), radius: 1500, text: 'Hold F to throw daggers. They find their target.' },
    { x: mid(10), z: mid(24), radius: 1100, text: 'The gate is shut. Something moves out on the spire.' },
    { x: mid(17), z: mid(25), radius: 1200, text: 'Press E in front of the lever.' },
    { x: mid(9), z: mid(26), radius: 900, text: 'Wait for the blade, then run. Q rolls under blows.' },
    { x: mid(9), z: mid(36), radius: 1100, text: 'Take a run-up. Hold E to catch the far edge.' },
    { x: mid(8), z: mid(41), radius: 1100, text: 'Hold E and W to climb the vines.' },
    { x: mid(7), z: mid(44), radius: 900, text: 'Hold E at the block, then W or S to move it.' },
    { x: mid(10), z: mid(50), radius: 1100, text: 'Locked. The key glints out over the abyss.' },
    { x: mid(12), z: mid(45), radius: 1000, text: 'Cracked pillars will not hold you for long.' },
    { x: mid(9), z: mid(57), radius: 900, text: 'This gate opens when its guard is dead.' },
    { x: mid(10), z: mid(82), radius: 1100, text: 'Two levers hold this gate. One waits up on the gallery.' },
    { x: mid(10), z: mid(76), radius: 1000, text: 'The block can be a step. If it gets stuck, press R.' },
    { x: mid(17), z: mid(86), radius: 1300, text: 'Climb the low wall in the west for a short way back.' },
    { x: mid(10), z: mid(97), radius: 700, text: 'Jump and hold E to catch the vines.' },
    { x: mid(14), z: mid(101), radius: 800, text: 'Face the cracked wall, hold E and press W to jump. Then A or D to move along it.' },
    { x: mid(10), z: mid(112), radius: 1000, text: 'Locked. The key is up on the cliff, where the vines lead.' },
    { x: mid(9), z: mid(126), radius: 1000, text: 'The Gravewarden waits below. Keep moving, use the pillars.' },
  );
  furnish(l);
  return l;
}

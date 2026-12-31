import { CLICK, SECTOR } from './constants';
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
  const l = new Level(22, 64, 60 * CLICK);
  l.rect(0, 0, 21, 63, ABYSS / CLICK);
  l.spawn = { x: mid(8), z: mid(3), dir: 0 };

  // The cliff that carries the path.
  const pathHeight = (z: number) => (z < 14 ? 0 : z < 17 ? 3 : z < 42 ? 9 : 23);
  for (let z = 0; z < 64; z++)
    for (let x = 0; x <= 5; x++) {
      const rise = [40, 34, 27, 20, 15, 12][x] + Math.floor(rough(x, z) * 4);
      l.rect(x, z, x, z, pathHeight(z) + rise);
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

  // 7. The locked gate, the last guard and the mist.
  l.rect(6, 51, 12, 51, 33);
  l.rect(9, 51, 9, 51, 23);
  l.paint(6, 51, 12, 51, 'brick');
  const lock = l.addDoor(9, 51, 0, 10);
  l.switches.push({ cx: 10, cz: 51, dir: 0, door: lock, key: true, used: false });
  l.rect(6, 52, 12, 57, 23);
  l.rect(8, 56, 10, 57, 24);
  l.paint(7, 52, 11, 57, 'path');
  l.spawns.push({ x: mid(9), z: mid(55), dir: 2, brute: true });
  l.spawns.push({ x: mid(7), z: mid(53), dir: 1, ambush: true });
  l.rect(6, 58, 12, 58, 34);
  l.rect(9, 58, 9, 58, 24);
  l.paint(6, 58, 12, 58, 'brick');
  l.paint(9, 58, 9, 58, 'path');
  l.rect(6, 59, 12, 63, 36);
  l.exit = { x: mid(9), z: mid(58) };

  l.cues.push(
    { x: mid(8), z: mid(12), radius: 1400, sound: 'scream' },
    { x: mid(9), z: mid(24), radius: 1300, sound: 'chains' },
    { x: mid(9), z: mid(29), radius: 900, sound: 'breath' },
    { x: mid(8), z: mid(44), radius: 1300, sound: 'whisper' },
    { x: mid(9), z: mid(52), radius: 900, sound: 'horn' },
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
  );
  return l;
}

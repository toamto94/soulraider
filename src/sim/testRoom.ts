import { SECTOR } from './constants';
import { Level } from './level';

const mid = (c: number) => (c + 0.5) * SECTOR;

/** The movement test room: one station per move, all in plain grey blocks. */
export function createTestRoom(): Level {
  const l = new Level(30, 24);
  l.spawn = { x: mid(10), z: mid(3), dir: 0 };

  // West wall: ledges from 1 to 8 clicks.
  for (let i = 0; i < 8; i++) {
    l.rect(1, 2 + i * 2, 2, 3 + i * 2, i + 1);
    l.labels.push({ x: SECTOR * 2.98, z: SECTOR * (3 + i * 2), up: i + 1.9, text: `${i + 1}` });
  }
  l.labels.push({ x: mid(4), z: mid(8), up: 9, text: 'Ledges, 1 to 8 clicks\nForward + Action' });

  // Centre: gaps of 1, 2 and 3 sectors.
  l.rect(6, 9, 7, 9, -6);
  l.rect(9, 9, 10, 10, -6);
  l.rect(12, 9, 13, 11, -6);
  l.labels.push({ x: SECTOR * 7, z: mid(9), up: 6, text: 'Gap 1\nStanding jump' });
  l.labels.push({ x: SECTOR * 10, z: SECTOR * 10, up: 6, text: 'Gap 2\nRunning jump' });
  l.labels.push({ x: SECTOR * 13, z: mid(10), up: 6, text: 'Gap 3\nRunning jump, hold Action' });

  // North: a ladder up to a high walkway that has a gap in it.
  l.rect(6, 19, 22, 22, 14);
  l.rect(18, 19, 19, 22, 0);
  l.addLadder(14, 19, 0);
  l.addLadder(15, 19, 0);
  l.labels.push({ x: SECTOR * 15, z: mid(17), up: 8, text: 'Ladder\nForward + hold Action' });
  l.beacons.push({ x: mid(21), z: mid(20), lit: false });

  // South-east: push the block to the tower to get up.
  l.rect(20, 11, 21, 12, 10);
  l.addBlock(20, 6);
  l.labels.push({ x: mid(20), z: mid(6), up: 7, text: 'Push block\nHold Action, then Forward or Back' });
  l.beacons.push({ x: mid(21), z: mid(12), lit: false });

  // East: shimmy along a crack across a pit into a closed alcove.
  l.rect(24, 6, 24, 17, 28);
  l.rect(25, 17, 28, 17, 28);
  l.rect(25, 8, 28, 13, -7);
  for (let z = 6; z <= 15; z++) l.addCrack(29, z, 1, 6);
  l.labels.push({ x: mid(27), z: mid(7), up: 7, text: 'Crack\nHang on and shimmy' });
  l.beacons.push({ x: mid(26), z: mid(15), lit: false });

  return l;
}

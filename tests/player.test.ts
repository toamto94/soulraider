import { describe, expect, it } from 'vitest';
import { CLICK, HANG, JUMP, MAX_HEALTH, RUNUP_TICKS, SECTOR } from '../src/sim/constants';
import { Level } from '../src/sim/level';
import { noInput, Player, type Input } from '../src/sim/player';
import { createTestRoom } from '../src/sim/testRoom';

const mid = (c: number) => (c + 0.5) * SECTOR;
const hold = (p: Player, keys: Partial<Input>, ticks: number) => {
  for (let i = 0; i < ticks; i++) p.tick({ ...noInput(), ...keys });
};
const until = (p: Player, keys: Partial<Input>, done: () => boolean, max = 300) => {
  for (let i = 0; i < max; i++) {
    if (done()) return true;
    p.tick({ ...noInput(), ...keys });
  }
  return done();
};

/** A corridor along +z whose floor drops away for `gap` sectors after z = 5. */
function gapLevel(gap: number) {
  const l = new Level(5, 16);
  l.rect(1, 5, 3, 5 + gap - 1, -20);
  return l;
}
function cross(gap: number, how: 'stand' | 'run', grab: boolean) {
  const p = new Player(gapLevel(gap));
  if (how === 'stand') {
    p.place(mid(2), 5 * SECTOR - 20, 0);
    hold(p, { jump: true, forward: true, action: grab }, 8);
  } else {
    p.place(mid(2), SECTOR * 2.5, 0);
    until(p, { forward: true }, () => p.z > SECTOR * 4.6);
    until(p, { forward: true, jump: true, action: grab }, () => p.airborne);
    expect(p.state).toBe('jumpForward');
  }
  until(p, { forward: true, action: grab }, () => p.z > SECTOR * (5 + gap) && p.y >= 0 && !p.airborne, 120);
  return p.z > SECTOR * (5 + gap) && p.y === 0;
}

describe('jump distances', () => {
  it.each([
    [1, 'stand', false, true],
    [2, 'stand', false, false],
    [2, 'stand', true, true],
    [2, 'run', false, true],
    [3, 'run', false, false],
    [3, 'run', true, true],
    [4, 'run', true, false],
  ] as const)('gap %i, %s, grab=%s -> %s', (gap, how, grab, ok) => {
    expect(cross(gap, how, grab)).toBe(ok);
  });

  it('a one-sector run-up from a standstill is enough for a running jump', () => {
    const p = new Player(gapLevel(2));
    p.place(mid(2), 4 * SECTOR + 30, 0);
    until(p, { forward: true, jump: false }, () => p.runTicks > 0);
    until(p, { forward: true, jump: true }, () => p.airborne);
    expect(p.speed).toBe(JUMP.run.forward);
    until(p, { forward: true }, () => !p.airborne);
    expect(p.y).toBe(0);
  });

  it.each([[2, false], [3, true]] as const)('running gap %i forgives an early jump, grab=%s', (gap, grab) => {
    // Every take-off in the last 300 units before the edge must make it, and
    // one more sector must stay out of reach from anywhere.
    for (let d = 10; d <= 300; d += 10)
      for (const g of [gap, gap + 1]) {
        const p = new Player(gapLevel(g));
        p.place(mid(2), 5 * SECTOR - d, 0);
        Object.assign(p, { state: 'run', speed: 53, runTicks: 22 });
        const far = SECTOR * (5 + g);
        const done = () => p.z > far && p.y >= 0 && !p.airborne;
        expect([d, g, until(p, { forward: true, jump: true, action: grab }, done, 110)]).toEqual([d, g, g === gap]);
      }
  });

  it('holding jump from the start of a one-sector run-up clears every running gap', () => {
    for (const [gap, action] of [[2, false], [3, true]] as const) {
      const p = new Player(gapLevel(gap));
      p.place(mid(2), 4 * SECTOR + 30, 0);
      hold(p, { forward: true, action }, 1);
      let ticks = 1;
      while (!p.airborne) hold(p, { forward: true, jump: true, action }, 1), ticks++;
      expect(ticks).toBe(RUNUP_TICKS + 1); // 0.4 s of running, then the leap
      const far = SECTOR * (5 + gap);
      expect([gap, until(p, { forward: true, action }, () => p.z > far && p.y >= 0 && !p.airborne, 110)]).toEqual([gap, true]);
    }
  });

  it('a short tap on jump while running always jumps after the run-up', () => {
    for (let at = 12; at < 48; at++) {
      const p = new Player(new Level(5, 40));
      p.place(mid(2), 2000, 0);
      hold(p, { forward: true }, at);
      hold(p, { forward: true, jump: true }, 1);
      expect([at, until(p, { forward: true }, () => p.airborne, 7)]).toEqual([at, true]);
    }
  });

  it('is deterministic', () => {
    const run = () => {
      const p = new Player(gapLevel(2));
      p.place(mid(2), SECTOR * 2.5, 0.05);
      hold(p, { forward: true }, 30);
      hold(p, { forward: true, jump: true, action: true }, 60);
      return [p.x, p.y, p.z, p.yaw, p.state];
    };
    expect(run()).toEqual(run());
  });
});

describe('climbing', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('ledge of %i clicks', (clicks) => {
    const l = new Level(5, 12);
    l.rect(1, 6, 3, 10, clicks);
    const p = new Player(l);
    p.place(mid(2), 5 * SECTOR, 0);
    until(p, { forward: true, action: true }, () => p.y === clicks * CLICK && p.state !== 'pullUp' && p.state !== 'vault', 200);
    expect(p.y === clicks * CLICK).toBe(clicks <= 7);
  });

  it('hops back off a ledge and catches it', () => {
    const l = new Level(5, 12);
    l.rect(1, 6, 3, 10, 10);
    const p = new Player(l);
    p.place(mid(2), 6 * SECTOR + 150, 0);
    hold(p, { back: true }, 1);
    expect(until(p, { action: true }, () => p.state === 'hang', 60)).toBe(true);
    expect(p.y).toBe(10 * CLICK - HANG);
    hold(p, {}, 60);
    expect(p.y).toBe(0);
  });

  it('climbs a ladder and pulls up at the top', () => {
    const p = new Player(createTestRoom());
    p.place(mid(14), 18.5 * SECTOR, 0);
    expect(until(p, { forward: true, action: true }, () => p.y === 14 * CLICK && p.state === 'run', 500)).toBe(true);
  });

  it('shimmies along the crack to the alcove and lights the beacon', () => {
    const l = createTestRoom();
    const p = new Player(l);
    p.place(mid(28), mid(7), Math.PI / 2);
    expect(until(p, { forward: true, action: true }, () => p.state === 'hang', 100)).toBe(true);
    // Facing +x, the alcove (+z) is on the right.
    until(p, { action: true, right: true }, () => p.z > 14.4 * SECTOR, 1500);
    expect(p.z).toBeGreaterThan(14.4 * SECTOR);
    until(p, {}, () => p.state === 'stand');
    expect(p.y).toBe(0);
  });
});

describe('ground', () => {
  it('walking stops at an edge, running does not', () => {
    const p = new Player(gapLevel(2));
    p.place(mid(2), SECTOR * 4.2, 0);
    hold(p, { forward: true, walk: true }, 200);
    expect(p.z).toBeLessThan(5 * SECTOR);
    expect(p.y).toBe(0);
    hold(p, { forward: true }, 30);
    expect(p.y).toBeLessThan(0);
  });

  it('left and right turn and sidestep the way the player faces', () => {
    const p = new Player(gapLevel(1));
    p.place(mid(2), SECTOR * 2.5, 0);
    hold(p, { walk: true, right: true }, 20);
    expect(p.x).toBeLessThan(mid(2)); // facing +z, right is -x
    hold(p, { right: true }, 10);
    expect(p.yaw).toBeLessThan(0);
  });

  it('rolls to face the other way', () => {
    const p = new Player(gapLevel(1));
    p.place(mid(2), SECTOR * 2.5, 0);
    hold(p, { roll: true }, 1);
    hold(p, {}, 30);
    expect(Math.abs(p.yaw)).toBeCloseTo(Math.PI);
  });

  it('survives 14 clicks with damage and dies from 24', () => {
    for (const [clicks, dead] of [[8, false], [14, false], [24, true]] as const) {
      const l = new Level(5, 12);
      l.rect(1, 6, 3, 10, clicks);
      const p = new Player(l);
      p.place(mid(2), mid(7), Math.PI);
      until(p, { forward: true }, () => p.airborne);
      until(p, {}, () => !p.airborne);
      expect(p.state === 'dead').toBe(dead);
      if (clicks === 8) expect(p.health).toBe(MAX_HEALTH);
      if (clicks === 14) expect(p.health).toBeLessThan(MAX_HEALTH);
    }
  });
});

describe('push block', () => {
  it('goes to the tower and makes it climbable', () => {
    const l = createTestRoom();
    const p = new Player(l);
    p.place(mid(20), 6 * SECTOR - 120, 0);
    hold(p, { action: true }, 12);
    expect(p.state).toBe('blockGrab');
    until(p, { action: true, forward: true }, () => l.blocks[0].cz === 10 && p.state === 'blockGrab', 400);
    expect(l.blocks[0].cz).toBe(10);
    hold(p, { action: true, forward: true }, 60); // blocked by the tower
    expect(l.blocks[0].cz).toBe(10);
    hold(p, {}, 5);
    until(p, { action: true, forward: true }, () => p.y === 10 * CLICK, 400);
    expect(p.y).toBe(10 * CLICK);
  });

  it('can be pulled', () => {
    const l = createTestRoom();
    const p = new Player(l);
    p.place(mid(20), 6 * SECTOR - 120, 0);
    hold(p, { action: true }, 12);
    hold(p, { action: true, back: true }, 46);
    expect(l.blocks[0].cz).toBe(5);
    expect(p.z).toBeCloseTo(5 * SECTOR - 100);
  });
});

it('never ends up inside a wall under random input', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const l = createTestRoom();
  const p = new Player(l);
  const keys = Object.keys(noInput()) as (keyof Input)[];
  let input = noInput();
  for (let i = 0; i < 100000; i++) {
    if (i % 12 === 0) for (const k of keys) input[k] = rnd() < (k === 'forward' ? 0.6 : 0.25);
    p.tick(input);
    if (p.state === 'dead') p.respawn();
    if (p.state === 'pullUp' || p.state === 'vault' || p.state.startsWith('block')) continue;
    if (p.y < l.floorAt(p.x, p.z) - 65) throw new Error(`inside a wall: tick ${i} ${p.state} ${p.x} ${p.y} ${p.z}`);
  }
});

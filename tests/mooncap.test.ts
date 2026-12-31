import { describe, expect, it } from 'vitest';
import { CLICK, SECTOR, STEP } from '../src/sim/constants';
import { Game, THROW_TICKS } from '../src/sim/game';
import { createMooncap } from '../src/sim/mooncap';
import { noInput, type Input } from '../src/sim/player';

const mid = (c: number) => (c + 0.5) * SECTOR;

/** Plays the level with the same inputs a person has, except perfect aim. */
class Bot {
  game: Game;
  constructor(enemies: boolean) {
    const level = createMooncap();
    if (!enemies) level.spawns = [];
    this.game = new Game(level);
  }
  get p() {
    return this.game.player;
  }
  tick(keys: Partial<Input> = {}) {
    this.game.tick({ ...noInput(), ...keys });
    if (this.p.state === 'dead') throw new Error(`died at ${this.where()}`);
  }
  hold(keys: Partial<Input>, ticks: number) {
    for (let i = 0; i < ticks; i++) this.tick(keys);
  }
  until(keys: Partial<Input>, done: () => boolean, what: string, max = 500) {
    for (let i = 0; i < max; i++) {
      if (done()) return;
      this.tick(keys);
    }
    throw new Error(`stuck: ${what} at ${this.where()}`);
  }
  where() {
    const p = this.p;
    return `${p.state} ${(p.x / SECTOR).toFixed(2)},${(p.z / SECTOR).toFixed(2)} h${(p.y / CLICK).toFixed(1)}`;
  }
  /** Go to a sector, leaping gaps and climbing ledges on the way. */
  go(cx: number, cz: number, climb = false) {
    const p = this.p;
    const near = () => Math.hypot(p.x - mid(cx), p.z - mid(cz)) < 170 && !p.airborne && p.state !== 'hang';
    const floor = (d: number) => this.game.level.floorAt(p.x + Math.sin(p.yaw) * d, p.z + Math.cos(p.yaw) * d);
    for (let i = 0; i < 900; i++) {
      if (near()) return this.hold({}, 4);
      const free = ['stand', 'run', 'walk', 'land'].includes(p.state);
      if (free) p.yaw = Math.atan2(mid(cx) - p.x, mid(cz) - p.z);
      if (!free) this.tick({ forward: true, action: true });
      else if (floor(160) >= p.y - STEP) {
        // Slow down near edges that only need the short jump.
        const short = floor(500) < p.y - STEP && floor(500 + SECTOR) >= p.y - 4 * CLICK;
        this.tick({ forward: true, walk: short, action: climb });
      } else if (floor(160 + SECTOR) >= p.y - 4 * CLICK) {
        this.hold({}, 3);
        this.tick({ forward: true, jump: true, action: true });
      } else this.tick({ forward: true, jump: true, action: true });
    }
    throw new Error(`cannot reach ${cx},${cz}: ${this.where()}`);
  }
}

describe('Mooncap Ledge', () => {
  it('can be finished, with both secrets', () => {
    const b = new Bot(false);
    const { game } = b;
    const { level } = game;
    b.go(10, 4);
    expect(level.beacons[0].lit).toBe(true);

    // Secret 1: hop back off the edge, hang, drop.
    b.go(11, 7);
    b.p.yaw = -Math.PI / 2;
    b.until({ back: true }, () => b.p.airborne || b.p.y < 0, 'leave the edge', 60);
    b.until({ action: true }, () => b.p.state === 'hang', 'hang over the secret', 60);
    b.until({}, () => b.p.state === 'stand', 'drop to the secret');
    b.go(12, 7);
    b.hold({ action: true }, 1);
    b.hold({}, 40);
    expect(game.relics[0].taken).toBe(true);
    b.p.yaw = -Math.PI / 2;
    b.until({ forward: true, action: true }, () => b.p.y === 0 && b.p.state === 'run', 'climb back');

    b.go(8, 8);
    b.go(8, 12);
    b.go(8, 15, true);
    b.go(8, 18, true);
    b.go(12, 20);
    b.go(14, 20);
    b.go(16, 20);
    b.go(16, 22);
    b.go(17, 25);
    b.p.yaw = 0;
    b.hold({ forward: true, walk: true }, 15);
    b.hold({ action: true }, 1);
    b.hold({}, 130);
    expect(level.doors[0].open).toBe(1);
    b.go(16, 24);
    b.go(16, 22);
    b.go(16, 20);
    b.go(14, 20);
    b.go(12, 20);
    b.go(9, 23);
    b.go(9, 26);
    for (const z of [28, 31]) {
      const blade = level.blades.find((x) => x.z === mid(z))!;
      b.go(9, z - 1);
      // Leave as the blade passes the middle.
      b.until({}, () => Math.abs(game.bladeAngle(blade)) < 0.05, 'blade');
      b.go(9, z + 1);
    }
    expect(b.p.health).toBe(1000);
    b.go(9, 36);
    b.go(9, 35);
    b.go(8, 40);
    b.p.yaw = 0;
    b.go(8, 41);
    b.p.yaw = 0;
    b.until({ forward: true, action: true }, () => b.p.y === 23 * CLICK && b.p.state === 'run', 'climb the vines');

    // Secret 2: push the block under the high ledge.
    b.go(7, 44);
    b.p.yaw = 0;
    b.until({ forward: true }, () => b.p.z > 45 * SECTOR - 130, 'walk to the block', 40);
    b.hold({}, 3);
    b.until({ action: true }, () => b.p.state === 'blockGrab', 'grab the block', 20);
    b.until({ action: true, forward: true }, () => level.blocks[0].cz === 49 && b.p.state === 'blockGrab', 'push');
    b.hold({}, 5);
    b.until({ action: true, forward: true }, () => b.p.y === 27 * CLICK && !b.p.airborne, 'climb the block');
    b.hold({}, 10);
    b.p.yaw = -Math.PI / 2;
    b.until({ action: true, forward: true }, () => b.p.y === 32 * CLICK && b.p.state === 'run', 'climb to the relic');
    b.go(6, 49);
    b.hold({ action: true }, 1);
    b.hold({}, 40);
    expect(game.relics[1].taken).toBe(true);
    b.p.yaw = Math.PI;
    b.until({ forward: true }, () => b.p.y === 23 * CLICK, 'get down');

    b.go(11, 45);
    b.go(12, 45);
    b.go(14, 45);
    b.go(16, 45);
    b.go(19, 45);
    b.hold({ action: true }, 1);
    b.hold({}, 40);
    expect(game.hasKey).toBe(true);
    b.go(19, 48);
    b.go(17, 48);
    b.go(15, 48);
    b.go(13, 48);
    b.go(11, 48, true);
    b.go(10, 50);
    b.p.yaw = 0;
    b.hold({ forward: true, walk: true }, 15);
    b.hold({ action: true }, 1);
    b.hold({}, 130);
    expect(level.doors[1].open).toBe(1);
    b.go(9, 50);
    b.go(9, 55);
    b.until({ forward: true }, () => game.complete, 'reach the mist', 200);
  });

  it('daggers alternate hands, find their target and kill', () => {
    const b = new Bot(true);
    const husk = b.game.enemies[0];
    b.p.place(mid(9), mid(18), 0.5);
    const hands = new Set<number>();
    let throws = 0;
    for (let i = 0; i < 200 && husk.alive; i++) {
      b.tick({ throw: true });
      hands.add(b.game.throwHand);
      throws += b.game.events.filter((e) => e.kind === 'throw').length;
    }
    expect(husk.alive).toBe(false);
    expect(hands.size).toBe(2);
    expect(throws).toBeLessThanOrEqual(7);
    expect(THROW_TICKS).toBe(10);
  });

  it('husks attack, stay on their ground, and return after a death', () => {
    const b = new Bot(true);
    const husk = b.game.enemies[0];
    b.p.place(mid(9), mid(19), 0);
    let died = false;
    for (let i = 0; i < 900 && !died; i++) {
      b.game.tick(noInput());
      expect(husk.y).toBe(9 * CLICK);
      died = b.p.state === 'dead';
    }
    expect(died).toBe(true);
    for (let i = 0; i < 120; i++) b.game.tick(noInput());
    expect(b.p.state).toBe('stand');
    expect(husk.state).toBe('idle');
  });

  it('thorns and the abyss kill, and nothing can be aimed at through walls', () => {
    for (const [x, z] of [[9, 37], [15, 30]]) {
      const b = new Bot(false);
      b.p.place(mid(x), mid(z), 0, 9 * CLICK);
      b.p.state = 'fall';
      expect(() => b.hold({}, 100)).toThrow('died');
    }
    const b = new Bot(true);
    b.p.place(mid(9), mid(24), 0);
    b.game.enemies[0].hit(9999);
    b.hold({ throw: true }, 20);
    expect(b.game.target).toBe(null);
  });

  it('hidden slabs break under someone who stops, not under a runner', () => {
    const run = new Bot(false);
    run.p.place(mid(8), mid(18), 0);
    run.hold({ forward: true }, 50);
    expect(run.p.y).toBe(9 * CLICK);
    const b = new Bot(false);
    b.p.place(mid(8), mid(19), 0);
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      b.tick();
      seen.push(...b.game.events.map((e) => e.kind));
    }
    expect(seen).toEqual(['trapCrack', 'trapFall']);
    expect(b.p.y).toBe(4 * CLICK);
    expect(b.p.health).toBe(1000);
    b.p.yaw = 0;
    b.until({ forward: true, action: true }, () => b.p.y === 9 * CLICK && !b.p.airborne, 'climb out');
  });

  it('buried husks stay unseen until someone comes close', () => {
    const b = new Bot(true);
    const husk = b.game.enemies.find((e) => e.spawn.ambush)!;
    b.p.place(husk.x, husk.z - 2.9 * SECTOR, 0, husk.y);
    husk.hit(9999);
    expect(husk.buried).toBe(true);
    b.p.place(husk.x, husk.z - 1.25 * SECTOR, 0);
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
      b.tick();
      seen.push(...husk.events);
    }
    expect(seen[0]).toBe('ambush');
    expect(husk.state).toBe('chase');
  });
});

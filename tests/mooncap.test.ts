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
  /** Walk up to a brazier until it burns. */
  rest(i: number) {
    const f = this.game.level.beacons[i];
    this.until({ forward: true, walk: true }, () => {
      this.p.yaw = Math.atan2(f.x - this.p.x, f.z - this.p.z);
      return f.lit;
    }, `rest at fire ${i}`, 200);
    this.hold({}, 4);
  }
  use(dir: number) {
    this.p.yaw = (dir * Math.PI) / 2;
    this.hold({ forward: true, walk: true }, 15);
    this.hold({ action: true }, 1);
    this.hold({}, 40);
  }
  /** Go past blades, leaving as each one passes the middle. */
  blade(i: number, x: number, z: number) {
    const blade = this.game.level.blades[i];
    this.until({}, () => Math.abs(this.game.bladeAngle(blade)) < 0.05, 'blade');
    this.go(x, z);
  }
  climb(dir: number, clicks: number) {
    this.p.yaw = (dir * Math.PI) / 2;
    this.until({ forward: true, action: true }, () => this.p.y === clicks * CLICK && !this.p.airborne && ['run', 'stand'].includes(this.p.state), `climb to ${clicks}`);
    this.hold({}, 4);
  }
  /** Push the block we stand in front of by `n` sectors. */
  push(dir: number, n: number) {
    const block = this.game.level.blocks[1];
    const goal = [block.cx + [0, 1, 0, -1][dir] * n, block.cz + [1, 0, -1, 0][dir] * n];
    this.p.yaw = (dir * Math.PI) / 2;
    this.hold({ forward: true }, 14);
    this.hold({}, 3);
    this.until({ action: true }, () => this.p.state === 'blockGrab', 'grab the block', 20);
    this.until({ action: true, forward: true }, () => block.cx === goal[0] && block.cz === goal[1] && this.p.state === 'blockGrab', 'push');
    this.hold({}, 5);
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
    b.rest(0);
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

    // The sunken stair.
    b.go(9, 60);
    b.rest(3);
    b.go(8, 60);
    b.go(8, 63);
    b.go(8, 66);
    b.go(8, 71);

    // The bone house: block, gallery and first lever.
    b.go(9, 73);
    b.go(9, 75);
    b.rest(4);
    b.go(9, 75);
    b.go(10, 76);
    b.push(0, 2);
    b.go(11, 77);
    b.go(11, 79);
    b.push(3, 2);
    b.climb(3, 22);
    b.climb(0, 28);
    b.go(7, 81);
    b.use(3);
    expect(level.doors[3].opening).toBe(false);
    b.go(9, 81);
    b.go(11, 78);
    b.go(11, 77);
    b.go(13, 77);
    b.go(13, 76);
    b.blade(2, 16, 75);
    b.blade(3, 18, 75);
    b.go(18, 77);
    b.go(18, 81);
    b.go(18, 80);
    b.go(18, 85, true);
    b.go(19, 87);
    b.climb(0, 28);
    b.go(19, 88);
    b.hold({ action: true }, 1);
    b.hold({}, 40);
    expect(game.relics[2].taken).toBe(true);
    b.go(19, 86);
    b.use(1);
    b.hold({}, 90);
    expect(level.doors[3].open).toBe(1);
    b.go(15, 85);
    b.climb(3, 27);
    b.go(13, 85);
    b.go(13, 78);
    b.go(13, 77);
    b.go(10, 77);
    b.go(10, 84);
    b.rest(5);
    b.go(8, 87);
    b.go(8, 91);

    // The aqueduct and the shimmy.
    for (const [x, z] of [[8, 95], [8, 97], [10, 97]]) b.go(x, z);
    b.p.yaw = Math.PI / 2;
    b.hold({}, 2);
    b.hold({ jump: true, forward: true }, 6);
    b.until({ action: true }, () => b.p.state === 'ladder', 'catch the vines', 60);
    b.climb(1, 30);
    b.rest(6);
    b.go(14, 100);
    b.go(14, 101);
    b.p.yaw = 0;
    b.hold({ forward: true }, 12);
    b.until({ action: true, forward: true }, () => b.p.state === 'hang', 'grab the crack');
    b.until({ action: true, left: true }, () => b.p.x > mid(20), 'shimmy');
    b.hold({}, 30);
    expect(b.p.y).toBe(30 * CLICK);
    for (const [x, z] of [[21, 100], [21, 104], [21, 106], [19, 106], [17, 106], [15, 106], [12, 107]]) b.go(x, z);

    // The key on the cliff.
    b.go(12, 110);
    b.rest(7);
    b.go(7, 108);
    b.climb(3, 40);
    b.go(4, 105);
    b.hold({ action: true }, 1);
    b.hold({}, 40);
    expect(game.hasKey).toBe(true);
    b.go(4, 110);
    b.go(5, 111);
    b.go(5, 112);
    b.go(7, 112);
    b.go(10, 112);
    b.use(0);
    b.hold({}, 90);
    b.go(9, 112);
    b.go(9, 114);
    b.blade(4, 9, 116);
    b.go(9, 115.9);
    b.go(9, 119);
    b.blade(5, 9, 121);
    b.blade(6, 9, 123);
    expect(b.p.health).toBeGreaterThan(900); // Only a hard landing, no blade.
    b.go(9, 125);
    b.rest(8);
    b.go(9, 126);
    b.go(11, 133);
    b.go(11, 139);
    b.until({ forward: true }, () => game.complete, 'reach the mist', 200);
    // Six minutes without a fight or a wrong turn: about ten for a person.
    expect(game.time / 1800).toBeGreaterThan(5.5);
    expect(game.time / 1800).toBeLessThan(7);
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
    expect(THROW_TICKS).toBe(13);
  });

  it('rocks, trees and braziers are solid and never block the way', () => {
    const b = new Bot(false);
    const { level } = b.game;
    expect(level.obstacles.length).toBeGreaterThan(50);
    for (const o of level.obstacles) {
      const y = level.floorAt(o.x, o.z);
      for (let a = 0; a < 6.28; a += 0.7) {
        // Run at it from every side where there is ground to stand on.
        const x = o.x - Math.sin(a) * (o.r + 260), z = o.z - Math.cos(a) * (o.r + 260);
        if (level.floorAt(x, z) !== y || level.obstacleAt(x, y, z, 100)) continue;
        b.p.place(x, z, a);
        for (let i = 0; i < 25 && b.p.y === y && !b.p.airborne; i++) {
          b.game.tick({ ...noInput(), forward: true });
          if (Math.hypot(b.p.x - o.x, b.p.z - o.z) <= o.r + 85) throw new Error([o.kind, o.x / 1024, o.z / 1024, o.r, a, i, b.p.x / 1024, b.p.z / 1024, b.p.state].join(" "));
        }
      }
    }
  });

  it('the Gravewarden can be beaten, and only then the last gate opens', () => {
    const b = new Bot(true);
    const { game } = b;
    const boss = game.enemies.find((e) => e.boss)!;
    const gate = game.level.doors[boss.spawn.ward!];
    b.p.place(mid(11), mid(128), 0);
    const corners = [[7, 128], [16, 128], [16, 137], [7, 137]].map(([x, z]) => [mid(x), mid(z)]);
    let goal = -1;
    for (let i = 0; i < 6000 && !gate.opening; i++) {
      const threat = game.enemies.filter((e) => e.alive && !e.buried && e.spawn.ward === boss.spawn.ward).sort((m, n) => Math.hypot(m.x - b.p.x, m.z - b.p.z) - Math.hypot(n.x - b.p.x, n.z - b.p.z))[0] ?? boss;
      const d = Math.hypot(threat.x - b.p.x, threat.z - b.p.z);
      if (goal < 0 && d < 1900) goal = corners.map((c, k) => [Math.hypot(c[0] - threat.x, c[1] - threat.z) - Math.hypot(c[0] - b.p.x, c[1] - b.p.z) * 0.6, k]).sort((m, n) => n[0] - m[0])[0][1];
      if (goal >= 0) {
        const [x, z] = corners[goal];
        b.p.yaw = Math.atan2(x - b.p.x, z - b.p.z);
        b.tick({ forward: true });
        if (Math.hypot(x - b.p.x, z - b.p.z) < 300) goal = -1;
      } else {
        b.p.yaw = Math.atan2(threat.x - b.p.x, threat.z - b.p.z);
        b.tick({ throw: true });
      }
      if (boss.alive) expect(gate.opening).toBe(false);
    }
    expect(gate.opening).toBe(true);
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
    expect(seen.filter((e) => e !== 'doorOpen')).toEqual(['trapCrack', 'trapFall']);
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

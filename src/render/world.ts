import * as THREE from 'three';
import { CLICK, SECTOR } from '../sim/constants';
import { BLADE_LENGTH, BLADE_PIVOT, CRUMBLE_TICKS, TRAP_TICKS, type Game } from '../sim/game';
import { ABYSS, DX, DZ, type Level } from '../sim/level';
import { mistGate } from './effects';
import { centred, cliffFace, place, type Models, type Piece } from './models';
import { fbm, noise, random } from './noise';
import { brazier, deadTree, dye, flame, gibbet, merge, ruinTower, pillar, slabPieces, solid, type PropMaterials } from './props';
import { buildTerrain } from './terrain';
import { M } from './units';

const S = SECTOR * M;
const mid = (c: number) => (c + 0.5) * S;

interface Lamp { pos: THREE.Vector3; color: THREE.Color; power: number; reach: number; flicker?: number }

/** Everything in the level that is not alive. */
export class World {
  readonly group = new THREE.Group();
  /** Places that give off light; the nearest ones get a real light source. */
  private lamps: Lamp[] = [];
  readonly lights: { light: THREE.PointLight; lamp: Lamp | null }[] = [];
  private fires: { flame: ReturnType<typeof flame>; lamp: Lamp; glow: number }[] = [];
  private blocks: THREE.Object3D[] = [];
  private doors: THREE.Object3D[] = [];
  private blades: THREE.Object3D[] = [];
  private items: { node: THREE.Object3D; lamp: Lamp }[] = [];
  private levers: (THREE.Object3D | null)[] = [];
  /** Ground that can fall, in the order of the level's list. */
  private falling: THREE.Object3D[] = [];
  private cages: THREE.Object3D[] = [];
  private daggers: THREE.InstancedMesh[] = [];
  private crowds: { z: number; reach: number; near: THREE.InstancedMesh; far: THREE.InstancedMesh | null }[] = [];

  constructor(private level: Level, private game: Game, private m: PropMaterials, private models: Models) {
    const parts: [string, () => void][] = [
      ['terrain', () => this.group.add(buildTerrain(level, m.stone))],
      ['pillars', () => this.buildPillars()],
      ['towers', () => this.buildTowers()],
      ['dead', () => this.buildDead()],
      ['fires', () => this.buildFires()],
      ['torches', () => this.buildTorches()],
      ['doors', () => this.buildDoors()],
      ['blades', () => this.buildBlades()],
      ['blocks', () => this.buildBlocks()],
      ['items', () => this.buildItems()],
      ['switches', () => this.buildSwitches()],
      ['merlons', () => this.buildMerlons()],
      ['vines', () => this.buildVines()],
      ['thorns', () => this.buildThorns()],
      ['scatter', () => this.scatter()],
      ['cliffs', () => this.buildCliffs()],
      ['relics', () => this.buildRelics()],
    ];
    for (const [name, build] of parts) {
      const before = this.group.children.length;
      build();
      for (const o of this.group.children.slice(before)) o.traverse((n) => (n.name ||= name));
    }
    if (level.exit) {
      const cx = Math.floor(level.exit.x / SECTOR), cz = Math.floor(level.exit.z / SECTOR);
      const gate = mistGate(S, 3.1);
      gate.position.set(mid(cx), level.floor(cx, cz) * M, cz * S + 0.35);
      this.group.add(gate);
      this.lintel(cx, cz, level.floor(cx, cz), 3);
      this.lamps.push({ pos: new THREE.Vector3(mid(cx), level.floor(cx, cz) * M + 1.5, cz * S - 0.9), color: new THREE.Color(0x9fb0c8), power: 7, reach: 11 });
    }
    for (let i = 0; i < 6; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 12, 1.7);
      this.lights.push({ light, lamp: null });
      this.group.add(light);
    }
    // Daggers in flight point along -y.
    const knife = models.dagger[0];
    const mesh = new THREE.InstancedMesh(knife.geometry.clone().rotateX(Math.PI).scale(0.95, 0.95, 0.95), knife.material, 64);
    mesh.frustumCulled = false;
    this.daggers.push(mesh);
    this.group.add(mesh);
  }

  update(alpha: number, dt: number, time: number, hero: THREE.Vector3) {
    const { level, game } = this;
    level.blocks.forEach((b, i) => this.blocks[i].position.set((b.prevX + (b.x - b.prevX) * alpha) * M, this.blocks[i].position.y, (b.prevZ + (b.z - b.prevZ) * alpha) * M));
    level.doors.forEach((d, i) => {
      const shake = d.opening && d.open < 1 ? Math.sin(time * 60) * 0.008 : 0;
      this.doors[i].position.y = d.openHeight * M + d.open * 2.75;
      this.doors[i].position.x = mid(d.cx) + shake;
    });
    level.blades.forEach((b, i) => (this.blades[i].children[0].rotation.z = game.bladeAngle(b, game.time + alpha - 1)));
    level.beacons.forEach((b, i) => {
      const f = this.fires[i];
      f.glow += ((b.lit ? 1 : 0) - f.glow) * (1 - Math.exp(-dt * 3));
      const flick = 0.86 + Math.sin(time * 11 + i) * 0.07 + Math.sin(time * 17.3 + i * 2) * 0.07;
      f.flame.visible = f.glow > 0.02;
      f.flame.material.uniforms.power.value = f.glow;
      f.lamp.power = 30 * f.glow * flick;
    });
    level.items.forEach((it, i) => {
      const { node, lamp } = this.items[i];
      node.visible = !it.taken;
      node.children[0].rotation.y = time * 1.1;
      node.children[0].position.y = 0.55 + Math.sin(time * 1.8 + i) * 0.06;
      lamp.power = it.taken ? 0 : 2.2;
    });
    level.switches.forEach((s, i) => {
      const lever = this.levers[i];
      if (lever) lever.rotation.x += ((s.used ? 0.85 : -0.7) - lever.rotation.x) * (1 - Math.exp(-dt * 9));
    });
    level.crumbles.forEach((c, i) => {
      const node = this.falling[i];
      const t = c.ticks < 0 ? -1 : c.ticks + alpha;
      const k = Math.max(0, t - (c.hidden ? TRAP_TICKS : CRUMBLE_TICKS)) / 30;
      const shake = t > 0 && k === 0 ? 0.016 : 0;
      node.visible = k < 3;
      if (c.hidden) {
        // Every piece tips over on its own.
        node.children.forEach((n, j) => {
          const late = Math.max(0, k - (j * 7 % 9) * 0.022);
          const h = n.userData.home as THREE.Vector3;
          n.position.set(h.x, h.y - late * late * 9 - (t > 0 ? 0.012 * ((j * 5) % 4) : 0) + Math.sin(time * 55 + j) * shake * 0.6, h.z);
          n.rotation.set(late * (1.5 - (j % 4)), 0, late * (((j * 3) % 5) - 2));
        });
        return;
      }
      node.position.set(mid(c.cx) + Math.sin(time * 70) * shake, c.height * M - k * k * 9 - (t > 0 ? Math.min(0.08, t * 0.002) : 0), mid(c.cz) + Math.cos(time * 63) * shake);
      node.rotation.set(Math.sin(time * 40) * shake * 0.4 + k * 0.22, 0, k * 0.13);
    });
    this.cages.forEach((c, i) => c.rotation.set(Math.sin(time * 0.7 + i * 2) * 0.05, Math.sin(time * 0.23 + i) * 0.6, Math.sin(time * 0.9 + i) * 0.06));
    // Flames never burn evenly.
    this.lamps.forEach((l, i) => { if (l.flicker) l.power = l.flicker * (0.84 + noise(time * 7 + i * 9, i, 0) * 0.32); });
    for (const c of this.crowds) {
      const d = Math.abs(c.z - hero.z);
      c.near.visible = d < (c.far ? 10 : c.reach);
      if (c.far) c.far.visible = !c.near.visible && d < c.reach;
    }
    this.placeDaggers(alpha);
    this.placeLights(dt, hero);
  }

  private placeDaggers(alpha: number) {
    const o = new THREE.Object3D();
    const list = this.game.daggers.slice(-64);
    const dir = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    list.forEach((d, i) => {
      const t = d.stuck ? 1 : alpha;
      o.position.set((d.prevX + (d.x - d.prevX) * t) * M, (d.prevY + (d.y - d.prevY) * t) * M, (d.prevZ + (d.z - d.prevZ) * t) * M);
      dir.set(d.vx, d.vy, d.vz).normalize();
      o.quaternion.setFromUnitVectors(down, dir);
      // One tumble on the way out, then point first.
      if (!d.stuck) o.rotateX(Math.min(0, (d.ticks + alpha) / 7 - 1) * Math.PI * 2);
      o.updateMatrix();
      for (const m of this.daggers) m.setMatrixAt(i, o.matrix);
    });
    for (const m of this.daggers) {
      m.count = list.length;
      m.instanceMatrix.needsUpdate = true;
    }
  }

  /** Hand the few real lights to the nearest lamps, fading at every change. */
  private placeLights(dt: number, hero: THREE.Vector3) {
    const near = this.lamps
      .filter((l) => l.power > 0.05)
      .map((l) => ({ l, d: l.pos.distanceTo(hero) }))
      .filter((x) => x.d < 30)
      // Strong flames win over faint ones that are a little closer.
      .map((x) => ({ l: x.l, d: x.d / Math.sqrt(x.l.flicker ?? x.l.power) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lights.length)
      .map((x) => x.l);
    const free = near.filter((l) => !this.lights.some((x) => x.lamp === l));
    for (const x of this.lights) {
      const keep = x.lamp && near.includes(x.lamp);
      const goal = keep ? x.lamp!.power : 0;
      x.light.intensity += (goal - x.light.intensity) * (1 - Math.exp(-dt * 8));
      if (!keep && x.light.intensity < 0.1) {
        x.lamp = free.shift() ?? null;
        if (x.lamp) {
          x.light.position.copy(x.lamp.pos);
          x.light.color.copy(x.lamp.color);
          x.light.distance = x.lamp.reach;
        }
      }
    }
  }

  // --- Building ----------------------------------------------------------------

  private buildPillars() {
    const r = random(21);
    const { level } = this;
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        if (level.material(cx, cz) !== 'cap' || level.crumbles.some((c) => c.cx === cx && c.cz === cz)) continue;
        const g = solid(pillar(r), this.m.stone.rock);
        g.position.set(mid(cx), level.baseFloor(cx, cz) * M, mid(cz));
        this.group.add(g);
      }
    for (const c of level.crumbles) {
      const g = new THREE.Group();
      if (c.hidden) {
        // Slightly darker and lower than the rest: a hint for sharp eyes.
        for (const p of slabPieces(S, r)) {
          const n = stoneMesh(p.geo, this.m.stone.path, 0.66);
          n.userData.home = new THREE.Vector3(mid(c.cx) + p.x, c.height * M - 0.125, mid(c.cz) + p.z);
          n.position.copy(n.userData.home);
          g.add(n);
        }
        const bones: THREE.BufferGeometry[] = [];
        for (let i = 0; i < 9; i++) bones.push(dye(new THREE.CylinderGeometry(0.018, 0.024, 0.2 + r() * 0.3, 5).rotateZ(1.57).rotateY(r() * 6).translate((r() - 0.5) * 1.4, 0.04, (r() - 0.5) * 1.4), 0x8c8068));
        for (let i = 0; i < 3; i++) bones.push(dye(new THREE.SphereGeometry(0.1, 10, 8).scale(0.85, 0.95, 1.1).translate((r() - 0.5) * 1.3, 0.08, (r() - 0.5) * 1.3), 0x968a70));
        const heap = solid(merge(bones), this.m.wood);
        heap.position.set(mid(c.cx), c.bottom * M, mid(c.cz));
        this.group.add(heap);
      } else {
        // Broken masonry: courses with gaps between them.
        let y = 0;
        for (let i = 0; i < 9; i++) {
          const h = 0.42 + r() * 0.5, w = 1.94 - (i ? 0.12 + r() * 0.3 : 0);
          const b = new THREE.BoxGeometry(w, h - 0.05, w, 5, 2, 5).toNonIndexed();
          const p = b.getAttribute('position');
          for (let j = 0; j < p.count; j++) {
            const f = 1 + (fbm(p.getX(j) * 1.7 + i * 5, p.getY(j) * 2 + i, p.getZ(j) * 1.7, 3) - 0.5) * (i ? 0.3 : 0.1);
            p.setXYZ(j, p.getX(j) * f, p.getY(j), p.getZ(j) * f);
          }
          b.computeVertexNormals();
          const n = stoneMesh(plain(b), this.m.stone.brick, 0.75);
          n.position.set(i ? (r() - 0.5) * 0.2 : 0, y - h / 2, i ? (r() - 0.5) * 0.2 : 0);
          n.rotation.y = i ? (r() - 0.5) * 0.25 : 0;
          y -= h;
          g.add(n);
        }
        const foot = solid(pillar(r), this.m.stone.rock);
        foot.scale.set(0.8, 1, 0.8);
        foot.position.y = y;
        g.add(foot);
      }
      this.falling.push(g);
      this.group.add(g);
    }
  }

  /** Dead trees and hanging cages: this place has been given up. */
  private buildDead() {
    const { level } = this;
    const r = random(53);
    const kinds = [0, 1, 2].map(() => deadTree(r, 3.4 + r() * 1.6));
    // Beside the way the lowest branches are above everyone's head.
    const tall = [0, 1].map(() => deadTree(r, 5, 2.3));
    const plant = (tree: THREE.BufferGeometry, x: number, z: number, k: number) => {
      const t = solid(tree, this.m.wood);
      t.position.set(x * S, level.floorAt(x * SECTOR, z * SECTOR) * M - 0.05, z * S);
      t.rotation.y = r() * 6.3;
      t.scale.setScalar(k);
      this.group.add(t);
    };
    // On the cliff, out of reach.
    [[4.7, 12.4], [5.2, 17.8], [3.8, 29], [5.2, 34.6], [4.4, 40.2], [5.3, 46.2], [4.2, 51.5], [5.1, 57], [5.3, 63.4], [4.6, 69], [4.5, 94.4], [5.2, 98.2], [5.3, 120.5], [4.7, 126.5], [5.2, 131.4], [4.4, 136.2]]
      .forEach(([x, z], i) => level.isWild(Math.floor(x), Math.floor(z)) && plant(kinds[i % 3], x, z, 1 + r() * 0.5));
    level.obstacles.forEach((o, i) => {
      if (o.kind === 'tree') plant(tall[i % 2], o.x / SECTOR, o.z / SECTOR, 1);
      if (o.kind !== 'gibbet') return;
      const { node, cage } = gibbet(this.m);
      node.position.set(o.x * M, level.floorAt(o.x, o.z) * M - 0.05, o.z * M);
      node.rotation.y = o.turn;
      this.cages.push(cage);
      this.group.add(node);
    });
  }

  private buildTowers() {
    const r = random(8);
    const { level } = this;
    // [sector x, sector z, height, radius]; they stand on cliffs out of reach.
    const spots: [number, number, number, number][] = [
      [4.6, 6.5, 3.4, 1.35], [3.2, 9.5, 5, 1.6], [4.4, 21.5, 3.6, 1.4], [3.0, 24.5, 5.4, 1.7], [4.5, 36.5, 3.2, 1.3],
      [4.3, 44.6, 4.2, 1.5], [3.4, 47.4, 5.6, 1.8], [4.5, 54.2, 3.8, 1.45], [6.6, 0.3, 3.4, 1.3], [9.2, 0.2, 4.4, 1.5],
      [4.4, 61.5, 4.4, 1.5], [3.3, 67.5, 5.4, 1.8], [4.5, 77, 6.5, 1.6], [3.4, 86, 7.5, 1.9], [4.4, 92, 4.2, 1.5], [3.2, 97, 5.6, 1.7],
      [16.6, 103.4, 4.6, 1.2], [3.6, 119.5, 4.6, 1.6], [4.4, 124.4, 3.6, 1.4], [3.2, 129.5, 5.4, 1.8], [4.4, 134.4, 4.2, 1.5],
      [7.8, 141.5, 5.2, 1.7], [15.3, 141.5, 4.6, 1.6], [11.5, 143.6, 11, 2.3],
    ];
    for (const [x, z, h, rad] of spots) {
      if (z > level.depth) continue;
      const t = ruinTower(this.m, r, h, rad);
      let y = Infinity;
      for (const [a, b] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) y = Math.min(y, level.floorAt((x + a) * SECTOR, (z + b) * SECTOR));
      t.position.set(x * S, y * M - 0.2, z * S);
      this.group.add(t);
    }
  }

  private buildFires() {
    for (const b of this.level.beacons) {
      const g = brazier(this.m);
      const y = this.level.floorAt(b.x, b.z) * M;
      g.position.set(b.x * M, y, b.z * M);
      const f = flame();
      f.position.y = 0.62;
      g.add(f);
      this.group.add(g);
      const lamp: Lamp = { pos: new THREE.Vector3(b.x * M, y + 1.35, b.z * M), color: new THREE.Color(0xff9446), power: 0, reach: 15 };
      this.lamps.push(lamp);
      this.fires.push({ flame: f, lamp, glow: 0 });
    }
  }

  private buildTorches() {
    for (const t of this.level.torches) {
      const g = new THREE.Group();
      const floor = this.level.floorAt(t.x - DX[t.dir] * 200, t.z - DZ[t.dir] * 200) * M;
      g.position.set(t.x * M - DX[t.dir] * 0.06, floor + 1.75, t.z * M - DZ[t.dir] * 0.06);
      g.rotation.y = (t.dir * Math.PI) / 2 + Math.PI;
      const parts = [new THREE.BoxGeometry(0.12, 0.3, 0.05), new THREE.CylinderGeometry(0.03, 0.02, 0.42, 6).rotateX(0.5).translate(0, 0.05, 0.12), new THREE.CylinderGeometry(0.075, 0.045, 0.12, 8, 1, true).translate(0, 0.27, 0.22)];
      g.add(solid(merge(parts.map(plain)), this.m.iron));
      const f = flame(0.55);
      f.position.set(0, 0.26, 0.22);
      g.add(f);
      this.group.add(g);
      this.lamps.push({ pos: g.position.clone().add(new THREE.Vector3(-DX[t.dir] * 0.5, 0.55, -DZ[t.dir] * 0.5)), color: new THREE.Color(0xff9446), power: 13, flicker: 13, reach: 11 });
    }
  }

  /** The stretch of wall above a doorway, with an arch of heavy stones. */
  private lintel(cx: number, cz: number, floor: number, open: number) {
    const top = Math.max(this.level.baseFloor(cx - 1, cz), this.level.baseFloor(cx + 1, cz)) * M;
    const y = floor * M + open;
    const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(S + 0.1, top - y, S * 0.98, 4, 4, 4).translate(mid(cx), (top + y) / 2, mid(cz))];
    for (const side of [-1, 1])
      for (let i = 0; i < 9; i++) {
        const a = (i / 8) * Math.PI;
        parts.push(new THREE.BoxGeometry(0.42, 0.34, 0.3).rotateZ(a).translate(mid(cx) + Math.cos(a) * 1.08, y - 0.15 + Math.sin(a) * 0.55, mid(cz) + side * (S / 2 - 0.06)));
      }
    for (const side of [-1, 1])
      for (const s of [-1, 1])
        for (let i = 0; i < 6; i++)
          parts.push(new THREE.BoxGeometry(0.4 + (i % 2) * 0.1, 0.46, 0.28).translate(mid(cx) + s * 1.17, floor * M + 0.22 + i * 0.47, mid(cz) + side * (S / 2 - 0.07)));
    this.group.add(stoneMesh(merge(parts.map(plain)), this.m.stone.brick, 0.95));
  }

  private buildDoors() {
    for (const d of this.level.doors) {
      const bars: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 7; i++) {
        const x = (i - 3) * 0.29;
        bars.push(new THREE.BoxGeometry(0.06, 3, 0.06).translate(x, 1.5, 0), new THREE.ConeGeometry(0.05, 0.16, 4).rotateX(Math.PI).translate(x, 0.04, 0));
      }
      for (let i = 0; i < 6; i++) bars.push(new THREE.BoxGeometry(S, 0.07, 0.045).translate(0, 0.35 + i * 0.5, 0));
      const g = new THREE.Group();
      g.add(solid(merge(bars.map(plain)), this.m.iron));
      g.position.set(mid(d.cx), d.openHeight * M, mid(d.cz) - 0.55);
      this.doors.push(g);
      this.group.add(g);
      this.lintel(d.cx, d.cz, d.openHeight, 3);
    }
  }

  private buildBlades() {
    for (const b of this.level.blades) {
      const g = new THREE.Group();
      const floor = this.level.floorAt(b.x, b.z);
      g.position.set(b.x * M, (floor + BLADE_PIVOT) * M, b.z * M);
      const L = BLADE_LENGTH * M;
      const shape = new THREE.Shape();
      shape.moveTo(-0.72, 0.12);
      shape.quadraticCurveTo(0, -0.95, 0.72, 0.12);
      shape.quadraticCurveTo(0, -0.28, -0.72, 0.12);
      const parts = [
        new THREE.CylinderGeometry(0.035, 0.035, L - 0.2, 6).translate(0, -L / 2, 0),
        new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelThickness: 0.025, bevelSize: 0.03, bevelSegments: 1, curveSegments: 14 }).translate(0, -L + 0.12, -0.015),
        new THREE.BoxGeometry(0.16, 0.5, 0.12).translate(0, -L + 0.15, 0),
        new THREE.CylinderGeometry(0.09, 0.09, 0.3, 8).rotateX(Math.PI / 2),
      ];
      g.add(solid(merge(parts.map(plain)), this.m.iron));
      if (b.axis === 'z') g.rotation.y = -Math.PI / 2;
      this.blades.push(g);
      this.group.add(g);
      const beam = solid(dye(new THREE.BoxGeometry(S * 3.3, 0.26, 0.26), 0x3b3129), this.m.wood);
      beam.position.copy(g.position);
      beam.rotation.y = g.rotation.y;
      this.group.add(beam);
    }
  }

  private buildBlocks() {
    for (const b of this.level.blocks) {
      const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(S * 0.93, S * 0.96, S * 0.93, 14, 14, 14)];
      const e = S * 0.47;
      for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(new THREE.BoxGeometry(0.22, S * 0.985, 0.22).translate(x * (e - 0.08), 0, z * (e - 0.08)));
      for (const y of [-1, 1]) for (const [w, d, x, z] of [[S * 0.98, 0.2, 0, 1], [S * 0.98, 0.2, 0, -1], [0.2, S * 0.98, 1, 0], [0.2, S * 0.98, -1, 0]])
        parts.push(new THREE.BoxGeometry(w, 0.22, d).translate(x * (e - 0.08), y * (S * 0.492 - 0.11), z * (e - 0.08)));
      const g = new THREE.Group();
      g.add(solid(dye(merge(parts.map(plain)), 0x6f695f), this.m.block));
      const rings: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) rings.push(new THREE.TorusGeometry(0.2, 0.032, 7, 22).rotateX(0.18).translate(0, -0.12, S * 0.485).rotateY((i * Math.PI) / 2), new THREE.BoxGeometry(0.16, 0.16, 0.09).translate(0, 0.1, S * 0.475).rotateY((i * Math.PI) / 2));
      g.add(solid(merge(rings.map(plain)), this.m.iron));
      g.position.set(b.x * M, this.level.baseFloor(b.cx, b.cz) * M + S / 2, b.z * M);
      this.blocks.push(g);
      this.group.add(g);
    }
  }

  private buildItems() {
    for (const it of this.level.items) {
      const node = new THREE.Group();
      const spin = new THREE.Group();
      node.add(spin);
      const gold = new THREE.MeshStandardMaterial({ color: 0xa88445, metalness: 0.9, roughness: 0.35, emissive: 0x3a2408, emissiveIntensity: 0.6 });
      if (it.kind === 'key') {
        const parts = [new THREE.TorusGeometry(0.1, 0.026, 8, 18).translate(0, 0.2, 0), new THREE.CylinderGeometry(0.02, 0.02, 0.36, 8), new THREE.BoxGeometry(0.1, 0.035, 0.03).translate(0.05, -0.15, 0), new THREE.BoxGeometry(0.075, 0.035, 0.03).translate(0.04, -0.08, 0)];
        spin.add(solid(merge(parts.map(plain)), gold));
      } else {
        const relic = place(this.models.dagger.slice(0, 1));
        relic.scale.setScalar(1.5);
        relic.position.y = -0.1;
        spin.add(relic);
      }
      const y = this.level.floorAt(it.x, it.z) * M;
      node.position.set(it.x * M, y, it.z * M);
      this.group.add(node);
      const lamp: Lamp = { pos: new THREE.Vector3(it.x * M, y + 0.9, it.z * M), color: new THREE.Color(it.kind === 'key' ? 0xffc35a : 0xd9c39a), power: 2.2, reach: 6 };
      this.lamps.push(lamp);
      this.items.push({ node, lamp });
    }
  }

  private buildSwitches() {
    for (const s of this.level.switches) {
      const g = new THREE.Group();
      const floor = this.level.baseFloor(s.cx - DX[s.dir], s.cz - DZ[s.dir]);
      g.position.set(mid(s.cx) - DX[s.dir] * (S / 2 + 0.02), floor * M + 1.05, mid(s.cz) - DZ[s.dir] * (S / 2 + 0.02));
      g.rotation.y = (s.dir * Math.PI) / 2 + Math.PI;
      const plate = [new THREE.BoxGeometry(0.34, 0.6, 0.08), new THREE.TorusGeometry(0.13, 0.03, 6, 16).translate(0, 0, 0.05)];
      g.add(solid(merge(plate.map(plain)), this.m.iron));
      if (s.key) {
        g.add(new THREE.Mesh(merge([dye(new THREE.CircleGeometry(0.045, 12).translate(0, 0.03, 0.1), 0xffa040, 0.7), dye(new THREE.BoxGeometry(0.03, 0.1, 0.002).translate(0, -0.04, 0.1), 0xffa040, 0.7)].map((x) => tinted(x))), this.m.glow));
        this.levers.push(null);
      } else {
        const lever = new THREE.Group();
        lever.add(solid(merge([new THREE.CylinderGeometry(0.02, 0.025, 0.34, 8).rotateX(Math.PI / 2).translate(0, 0, 0.17), new THREE.SphereGeometry(0.045, 10, 8).translate(0, 0, 0.34)].map(plain)), this.m.iron));
        lever.rotation.x = -0.7;
        g.add(lever);
        this.levers.push(lever);
      }
      this.group.add(g);
      this.lamps.push({ pos: g.position.clone().add(new THREE.Vector3(-DX[s.dir] * 0.6, 0.6, -DZ[s.dir] * 0.6)), color: new THREE.Color(0xff9a50), power: 3.5, reach: 6 });
    }
  }

  /** Broken battlements along the tops of the ruined walls. */
  private buildMerlons() {
    const r = random(41);
    const { level } = this;
    const parts: THREE.BufferGeometry[] = [];
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        const h = level.baseFloor(cx, cz);
        if (level.material(cx, cz) !== 'brick' || level.reachable(cx, cz)) continue;
        for (let d = 0; d < 4; d++) {
          if (level.baseFloor(cx + DX[d], cz + DZ[d]) > h - 7 * CLICK) continue;
          for (const k of [-0.62, 0.02, 0.62]) {
            const high = 0.25 + r() * 0.75;
            if (r() < 0.22) continue;
            const w = 0.42 + r() * 0.1;
            const g = new THREE.BoxGeometry(w, high, 0.34, 3, 3, 2);
            const p = g.getAttribute('position');
            // Crumbled upper edge.
            for (let i = 0; i < p.count; i++) if (p.getY(i) > high * 0.3) p.setY(i, p.getY(i) - fbm(p.getX(i) * 3 + cx * 7, p.getZ(i) * 3 + cz * 5, k + d, 2) * high * 0.45);
            g.computeVertexNormals();
            parts.push(plain(g.translate(k, high / 2 - 0.02, S * 0.5 - 0.17).rotateY((d * Math.PI) / 2).translate(mid(cx), h * M, mid(cz))));
          }
        }
      }
    if (parts.length) this.group.add(stoneMesh(merge(parts), this.m.stone.brick, 0.95));
  }

  private buildVines() {
    const r = random(31);
    const tubes: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = [];
    for (const [cx, cz, dir] of this.level.allLadders()) {
      const lo = this.level.baseFloor(cx - DX[dir], cz - DZ[dir]) * M, hi = this.level.baseFloor(cx, cz) * M;
      const face = new THREE.Vector3(mid(cx) - DX[dir] * (S / 2 + 0.05), 0, mid(cz) - DZ[dir] * (S / 2 + 0.05));
      const side = new THREE.Vector3(DZ[dir], 0, -DX[dir]);
      const out = new THREE.Vector3(-DX[dir], 0, -DZ[dir]);
      for (let k = 0; k < 6; k++) {
        const x0 = -0.85 + k * 0.34, ph = r() * 9;
        const pts: THREE.Vector3[] = [];
        for (let y = lo; y <= hi + 0.05; y += 0.35)
          pts.push(face.clone().addScaledVector(side, x0 + Math.sin(y * 1.3 + ph) * 0.13).addScaledVector(out, 0.02 + Math.sin(y * 2.1 + ph) * 0.03).setY(y));
        tubes.push(dye(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.028 + r() * 0.02, 5), k % 2 ? 0x2e2a1c : 0x3a3027));
        for (let y = lo + 0.2; y < hi; y += 0.075) {
          const leaf = new THREE.CircleGeometry(0.045 + r() * 0.03, 7).scale(0.6, 1.25, 1).rotateX(-0.5 + r()).rotateY(Math.atan2(out.x, out.z) + (r() - 0.5) * 1.5).rotateZ(r() - 0.5);
          const p = face.clone().addScaledVector(side, x0 + Math.sin(y * 1.3 + ph) * 0.13 + (r() - 0.5) * 0.18).addScaledVector(out, 0.06);
          leaves.push(dye(leaf.translate(p.x, y, p.z), r() > 0.75 ? 0x4a3420 : r() > 0.5 ? 0x34401f : 0x232c17));
        }
      }
    }
    if (tubes.length) this.group.add(solid(merge(tubes.map((t) => tinted(t))), this.m.wood), solid(merge(leaves.map((t) => tinted(t))), this.m.leaf));
    // Cracks for hanging, if the level has any.
    for (const c of this.level.allCracks()) {
      const g = solid(dye(new THREE.BoxGeometry(S, 0.07, 0.09), 0x8a8478), this.m.wood);
      g.position.set(mid(c.cx) - DX[c.dir] * S * 0.5, c.y * M - 0.035, mid(c.cz) - DZ[c.dir] * S * 0.5);
      g.rotation.y = (c.dir * Math.PI) / 2;
      this.group.add(g);
    }
  }

  private buildThorns() {
    const r = random(17);
    const parts: THREE.BufferGeometry[] = [];
    const { level } = this;
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        if (!level.hasSpikes(cx, cz)) continue;
        for (let i = 0; i < 13; i++) {
          const h = 0.6 + r() * 0.95;
          const g = new THREE.ConeGeometry(0.05 + r() * 0.04, h, 5, 3).translate(0, h / 2, 0);
          const p = g.getAttribute('position');
          const col = new Float32Array(p.count * 3);
          for (let j = 0; j < p.count; j++) {
            const t = p.getY(j) / h;
            p.setX(j, p.getX(j) + t * t * 0.1);
            col.set([0.10 + t * 0.16, 0.075 + t * 0.09, 0.06 + t * 0.05], j * 3);
          }
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
          g.rotateX((r() - 0.5) * 0.6).rotateY(r() * 6.3).translate((cx + r()) * S, level.baseFloor(cx, cz) * M - 0.05, (cz + r()) * S);
          parts.push(g);
        }
      }
    if (parts.length) this.group.add(solid(merge(parts.map((p) => tinted(p))), this.m.wood));
  }

  /** Dead grass and thorn bushes. */
  private scatter() {
    const r = random(77);
    const { level } = this;
    const blade = () => {
      const list: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 7; i++) {
        const h = 0.12 + r() * 0.3;
        const g = new THREE.PlaneGeometry(0.013, h, 1, 2).translate(0, h / 2, 0);
        const p = g.getAttribute('position');
        const col = new Float32Array(p.count * 3);
        for (let j = 0; j < p.count; j++) {
          const t = p.getY(j) / h;
          p.setX(j, p.getX(j) * (1 - t * 0.9));
          p.setZ(j, t * t * 0.16);
          col.set([0.022 + t * 0.125, 0.020 + t * 0.105, 0.012 + t * 0.055], j * 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        list.push(tinted(g.rotateY(r() * 6.3).translate((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3)));
      }
      return merge(list);
    };
    const shrub = () => {
      const list: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 10; i++) {
        // A bent twig with a few side shoots.
        let at = new THREE.Vector3((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25);
        const a = r() * 6.3;
        const d = new THREE.Vector3(Math.sin(a) * 0.8, 0.7 + r() * 0.7, Math.cos(a) * 0.8).normalize();
        for (let k = 0; k < 4; k++) {
          const l = 0.2 * (1.2 - k * 0.2), w = 0.011 * (1 - k * 0.2);
          const add = (dir: THREE.Vector3, len: number, thick: number) => list.push(tinted(dye(new THREE.CylinderGeometry(thick * 0.55, thick, len, 3, 1, true).translate(0, len / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)).translate(at.x, at.y, at.z), 0x2f2620)));
          add(d, l, w);
          at = at.clone().addScaledVector(d, l);
          add(new THREE.Vector3(r() - 0.5, r() * 0.7, r() - 0.5).normalize(), 0.09, w * 0.6);
          d.add(new THREE.Vector3((r() - 0.5) * 0.7, (r() - 0.6) * 0.6, (r() - 0.5) * 0.7)).normalize();
        }
      }
      return merge(list);
    };
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, spots: [number, number, number, number][], shadow: boolean) => {
      // In slices along the level, so that far-away ones are skipped.
      for (let z0 = 0; z0 < level.depth * S; z0 += 24) {
        const part = spots.filter((s) => s[2] >= z0 && s[2] < z0 + 24);
        if (!part.length) continue;
        const mesh = new THREE.InstancedMesh(geo, mat, part.length);
        const o = new THREE.Object3D();
        part.forEach(([x, y, z, k], i) => {
          o.position.set(x, y, z);
          o.rotation.set((r() - 0.5) * 0.25, r() * 6.3, (r() - 0.5) * 0.25);
          o.scale.setScalar(k);
          o.updateMatrix();
          mesh.setMatrixAt(i, o.matrix);
        });
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    };
    const grass: [number, number, number, number][] = [], shrubs: typeof grass = [];
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        const h = level.baseFloor(cx, cz);
        const mat = level.material(cx, cz);
        if (h <= ABYSS || level.trapAt(cx, cz) || mat === 'cap' || mat === 'brick' || level.hasSpikes(cx, cz)) continue;
        const high = level.isWild(cx, cz), walked = level.reachable(cx, cz);
        const spot = (margin = 0.06): [number, number, number] => [(cx + margin + r() * (1 - margin * 2)) * S, h * M - 0.02, (cz + margin + r() * (1 - margin * 2)) * S];
        const wall = [0, 1, 2, 3].filter((d) => level.baseFloor(cx + DX[d], cz + DZ[d]) > h + 3 * CLICK);
        for (let i = 0; i < (high ? 4 : mat === 'path' ? 5 : 16); i++) grass.push([...spot(), 0.7 + r() * 0.8]);
        if (high && r() < 0.75) shrubs.push([...spot(0.1), 0.8 + r() * 1.3]);
        for (const d of wall) {
          // Things gather at the foot of walls, where nobody walks.
          const off = 0.44;
          const p = (k: number): [number, number, number] => [mid(cx) + DX[d] * off * S + DZ[d] * (k - 0.5) * S, h * M - 0.02, mid(cz) + DZ[d] * off * S + DX[d] * (k - 0.5) * S];
          if (r() < 0.4 && mat !== 'path' && !walked) shrubs.push([...p(r()), 0.45 + r() * 0.35]);
        }
      }
    put(blade(), this.m.leaf, grass, false);
    put(shrub(), this.m.leaf, shrubs, false);
  }

  /** Many copies of a scanned piece, in slices along the level: detailed close by, simple further off, then none. */
  private many(p: Piece, spots: THREE.Matrix4[], reach: number, shadow: boolean) {
    const size = 12;
    const slices = new Map<number, THREE.Matrix4[]>();
    for (const m of spots) {
      const k = Math.floor(m.elements[14] / size);
      if (!slices.has(k)) slices.set(k, []);
      slices.get(k)!.push(m);
    }
    for (const [k, list] of slices) {
      const copy = (q: Piece, casts: boolean) => {
        const mesh = new THREE.InstancedMesh(q.geometry, q.material, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, m));
        mesh.name = q.name;
        mesh.castShadow = casts;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        return mesh;
      };
      this.crowds.push({ z: (k + 0.5) * size, reach, near: copy(p, shadow), far: p.low ? copy(p.low, shadow) : null });
    }
  }

  /** Scanned rock over the bare walls, boulders along every brink and at the foot of every wall. */
  private buildCliffs() {
    const r = random(63);
    const { level, models } = this;
    const faces = [cliffFace(models.faceA[0], 0.42), cliffFace(models.faceB[0], 0.5)];
    const rocks = models.rocks.map((p) => centred(p));
    // Small stones never need the detailed shape.
    const rubble = rocks.map((p) => ({ ...p.low! }));
    const branches = models.branches.map((p) => centred(p, true)), ferns = models.fern.map((p) => centred(p, true));
    const spots = new Map<Piece, THREE.Matrix4[]>();
    const o = new THREE.Object3D();
    const add = (p: Piece, x: number, y: number, z: number, turn: [number, number, number], sx: number, sy = sx, sz = sx) => {
      o.position.set(x, y, z);
      o.rotation.set(turn[0], turn[1], turn[2], 'YXZ');
      o.scale.set(sx, sy, sz);
      o.updateMatrix();
      if (!spots.has(p)) spots.set(p, []);
      spots.get(p)!.push(o.matrix.clone());
    };
    const pick = <T>(l: T[]) => l[Math.floor(r() * l.length) % l.length];
    const height = (cx: number, cz: number) => (level.material(cx, cz) === 'cap' ? ABYSS : level.trapAt(cx, cz)?.height ?? level.baseFloor(cx, cz));
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        const h = height(cx, cz), mat = level.material(cx, cz);
        if (h <= ABYSS) continue;
        for (let d = 0; d < 4; d++) {
          const nx = cx + DX[d], nz = cz + DZ[d];
          const nh = height(nx, nz), drop = (h - nh) / CLICK;
          const back = ((d + 2) % 4) as 0;
          // Points on this side of the sector: `out` metres beyond the edge, `along` it.
          const at = (out: number, along: number): [number, number] => [mid(cx) + DX[d] * (S / 2 + out) + DZ[d] * along, mid(cz) + DZ[d] * (S / 2 + out) + DX[d] * along];
          const facing = Math.atan2(DX[d], DZ[d]);
          const climb = level.hasLadder(cx, cz, back) || level.crackAt(cx, cz, back) !== undefined;
          // Where people stand, hang or climb, nothing may stick out of the wall.
          const walked = level.reachable(cx, cz), below = level.reachable(nx, nz);
          if (drop >= 6 && mat !== 'brick' && !climb) {
            // At outer corners the stone ends with the wall instead of reaching round it.
            const ends = [-1, 1].map((s) => {
              const ax = cx + DZ[d] * s, az = cz + DX[d] * s;
              const goesOn = height(ax, az) >= h - 2 * CLICK && height(ax + DX[d], az + DZ[d]) <= nh + 2 * CLICK;
              const inner = height(ax + DX[d], az + DZ[d]) >= h - 2 * CLICK;
              return s * (goesOn || inner ? S * (0.62 + r() * 0.14) : S * 0.47);
            });
            // Cover the wall from its foot (or from the brink down into the mist).
            const foot = nh <= ABYSS ? h * M - 7 : nh * M;
            for (let y = h * M; y > foot + 0.6; y -= 2.3) {
              const p = faces[r() < 0.6 ? 1 : 0], box = p.geometry.boundingBox!;
              const w = box.max.x - box.min.x, t = box.max.y - box.min.y;
              const sy = Math.min(1.25, (y - foot + 0.5) / t + 0.1), sx = (ends[1] - ends[0]) / w;
              const flush = (walked && y > h * M - 2.4) || (below && y - t * sy < nh * M + 2.1);
              const deep = 0.85;
              const [x, z] = at(flush ? 0.02 - box.max.z * deep : 0.02, (ends[0] + ends[1]) / 2);
              add(p, x, y - (t * sy) / 2 + 0.05, z, [0, facing, 0], sx, sy, deep);
            }
          }
          if (drop >= 3 && mat !== 'brick' && !climb) {
            // The brink itself: stones flush with the ground, so that the edge can still be judged.
            for (let i = 0; i < 3; i++) {
              const p = pick(rocks), box = p.geometry.boundingBox!;
              const k = 0.24 + r() * 0.22, half = Math.max(box.max.x, box.max.z) * k * 1.15;
              const free = !walked && !(below && drop < 5);
              const along = (i - 1 + (r() - 0.5) * 0.7) * 0.66, room = S / 2 - half;
              const [x, z] = at(free ? -0.1 - r() * 0.12 : -half - 0.05, free ? along : Math.max(-room, Math.min(room, along)));
              const tilt = free ? 0.3 : 0.1;
              add(p, x, h * M - box.max.y * k * 0.9 + (free ? 0.03 + r() * 0.03 : -0.03), z, [(r() - 0.5) * tilt, r() * 6.3, (r() - 0.5) * tilt], k);
            }
          }
          if (drop <= -3 && !level.hasLadder(nx, nz, d as 0) && !level.trapAt(cx, cz) && !level.hasSpikes(cx, cz)) {
            // The foot of a wall. Where people walk there are only pebbles; bigger stones are solid and come from the level.
            if (walked) for (let i = 0; i < 7; i++) {
              const p = pick(rubble), box = p.geometry.boundingBox!, k = (0.03 + r() * 0.035) / Math.max(box.max.x, box.max.y, box.max.z);
              const [x, z] = at(-0.06 - r() * 0.4, (r() - 0.5) * 1.9);
              add(p, x, h * M + 0.015, z, [r() * 6.3, r() * 6.3, 0], k);
            } else {
              for (let i = 0; i < 4; i++) if (r() < 0.75) {
                const big = r() < 0.2;
                const [x, z] = at(-0.05 - r() * (big ? 0.05 : 0.3), (r() - 0.5) * 1.9);
                add(pick(big ? rocks : rubble), x, h * M + 0.02, z, [r() * 6.3, r() * 6.3, 0], big ? 0.4 + r() * 0.25 : 0.1 + r() * 0.2);
              }
              if (mat !== 'path' && r() < 0.5) { const [x, z] = at(-0.25, (r() - 0.5) * 1.6); add(pick(ferns), x, h * M - 0.02, z, [0, r() * 6.3, 0], 0.7 + r() * 0.5); }
              if (r() < 0.3) { const [x, z] = at(-0.35, (r() - 0.5) * 1.2); add(pick(branches), x, h * M, z, [0, facing + 1.57 + (r() - 0.5), 0], 0.8 + r() * 0.5); }
            }
          }
        }
        if (level.isWild(cx, cz)) {
          // Out of reach: wild ground.
          for (let i = 0; i < 2; i++) if (r() < 0.55) add(pick(rocks), (cx + r()) * S, h * M - 0.05, (cz + r()) * S, [r() * 0.6, r() * 6.3, 0], 0.5 + r() * 0.9);
          if (r() < 0.6) add(pick(ferns), (cx + r()) * S, h * M - 0.03, (cz + r()) * S, [0, r() * 6.3, 0], 0.9 + r() * 0.8);
          if (r() < 0.4) add(pick(branches), (cx + r()) * S, h * M, (cz + r()) * S, [0, r() * 6.3, 0], 1 + r());
          if (r() < 0.12) add(centredOnce(models.stump[0]), (cx + r()) * S, h * M - 0.1, (cz + r()) * S, [0, r() * 6.3, 0], 0.9 + r() * 0.4);
          if (r() < 0.12) add(centredOnce(pick([models.trunkA[0], models.trunkB[0]])), (cx + r()) * S, h * M - 0.06, (cz + r()) * S, [0, r() * 6.3, 0.05], 1 + r() * 0.5);
        }
      }
    // The solid rocks and stumps of the level, scaled to fill exactly the space that is blocked.
    for (const o of level.obstacles) {
      if (o.kind !== 'rock' && o.kind !== 'stump') continue;
      const p = o.kind === 'rock' ? pick(rocks) : centredOnce(models.stump[0]);
      const k = (o.r * M - 0.02) / girth(p), box = p.geometry.boundingBox!;
      const y = level.floorAt(o.x, o.z) * M, tall = (box.max.y - box.min.y) * k;
      const sy = o.kind === 'rock' ? Math.max(k, Math.min(k * 2.4, (o.r * M * 1.1) / (box.max.y * 1.45))) : Math.min(k, (0.55 * k) / tall);
      add(p, o.x * M, o.kind === 'rock' ? y + box.max.y * sy * 0.45 : y - 0.04, o.z * M, [0, o.turn, 0], k, sy, k);
      // A few splinters and a fern in its shelter.
      if (o.kind === 'rock') for (let i = 0; i < 2; i++) {
        const q = pick(ferns), a = o.turn + i * 2.4;
        add(q, o.x * M + Math.sin(a) * o.r * M * 0.3, y - 0.02, o.z * M + Math.cos(a) * o.r * M * 0.3, [0, a, 0], (o.r * M * 0.65) / girth(q));
      }
    }
    const pebbles = new Set(rubble);
    for (const [p, list] of spots) this.many(p, list, pebbles.has(p) || ferns.includes(p) ? 26 : branches.includes(p) ? 34 : faces.includes(p) ? 80 : 60, !pebbles.has(p) && !ferns.includes(p));
  }

  /** Crowned stone queens watch the way; nobody remembers their names. */
  private buildRelics() {
    const { level, models } = this;
    for (const [x, z, turn, k] of [[5.45, 5.2, 1.9, 1.9], [5.45, 15.4, 1.4, 1.7], [5.4, 31.5, 1.7, 2.0], [5.45, 43.2, 1.5, 1.8], [5.45, 49.6, 1.3, 1.9], [5.4, 58.4, 0.9, 2.2], [5.45, 65.5, 1.5, 2], [5.45, 71.5, 1.3, 1.9], [5.45, 91.5, 1.4, 2.1], [5.45, 125.4, 1.5, 2], [5.45, 129.5, 1.6, 2.2], [5.45, 134.6, 1.7, 2.2], [9.4, 139.6, 2.6, 2.4], [13.6, 139.6, 3.7, 2.4]]) {
      if (z > level.depth) continue;
      const y = level.floorAt(x * SECTOR, z * SECTOR);
      if (y <= ABYSS) continue;
      const s = place(models.statue);
      s.scale.setScalar(k);
      s.position.set(x * S, y * M + 1.15 * k, z * S);
      s.rotation.y = turn;
      this.group.add(s);
    }
    for (const b of level.beacons) {
      const pit = place(models.firePit);
      pit.scale.set(0.74, 0.7, 0.74);
      pit.position.set(b.x * M, level.floorAt(b.x, b.z) * M + 0.06, b.z * M);
      this.group.add(pit);
    }
  }
}

/** How far a piece reaches from its middle, seen from above. */
const girths = new Map<Piece, number>();
function girth(p: Piece) {
  if (!girths.has(p)) {
    const a = p.geometry.getAttribute('position');
    let g = 0;
    for (let i = 0; i < a.count; i++) g = Math.max(g, Math.hypot(a.getX(i), a.getZ(i)));
    girths.set(p, g);
  }
  return girths.get(p)!;
}

const footed = new Map<Piece, Piece>();
function centredOnce(p: Piece) {
  if (!footed.has(p)) footed.set(p, centred(p, true));
  return footed.get(p)!;
}

/** Strip a geometry to what merging needs, but keep its colours. */
function tinted(g: THREE.BufferGeometry) {
  const f = g.index ? g.toNonIndexed() : g.clone();
  f.deleteAttribute('uv');
  if (!f.getAttribute('normal')) f.computeVertexNormals();
  return f;
}
/** Shape only, without colours. */
function plain(g: THREE.BufferGeometry) {
  const f = tinted(g);
  f.deleteAttribute('color');
  return f;
}
function stoneMesh(g: THREE.BufferGeometry, m: THREE.Material, shade: number) {
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(shade), 3));
  return solid(g, m);
}

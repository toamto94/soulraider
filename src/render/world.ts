import * as THREE from 'three';
import { CLICK, SECTOR } from '../sim/constants';
import { BLADE_LENGTH, BLADE_PIVOT, CRUMBLE_TICKS, type Game } from '../sim/game';
import { ABYSS, DX, DZ, type Level } from '../sim/level';
import { daggerShape } from './bodies';
import { mistGate } from './effects';
import { fbm, random } from './noise';
import { brazier, capPlatform, capShape, dye, flame, merge, mushroomTower, solid, type PropMaterials } from './props';
import { buildTerrain } from './terrain';
import { M } from './units';

const S = SECTOR * M;
const mid = (c: number) => (c + 0.5) * S;

interface Lamp { pos: THREE.Vector3; color: THREE.Color; power: number; reach: number }

/** Everything in the level that is not alive. */
export class World {
  readonly group = new THREE.Group();
  /** Places that give off light; the nearest ones get a real light source. */
  private lamps: Lamp[] = [];
  private lights: { light: THREE.PointLight; lamp: Lamp | null }[] = [];
  private fires: { flame: ReturnType<typeof flame>; lamp: Lamp; glow: number }[] = [];
  private blocks: THREE.Object3D[] = [];
  private doors: THREE.Object3D[] = [];
  private blades: THREE.Object3D[] = [];
  private items: { node: THREE.Object3D; lamp: Lamp }[] = [];
  private levers: (THREE.Object3D | null)[] = [];
  private caps: THREE.Object3D[] = [];
  private daggers: THREE.InstancedMesh[] = [];

  constructor(private level: Level, private game: Game, private m: PropMaterials) {
    this.group.add(buildTerrain(level, m.stone));
    this.buildCaps();
    this.buildTowers();
    this.buildFires();
    this.buildTorches();
    this.buildDoors();
    this.buildBlades();
    this.buildBlocks();
    this.buildItems();
    this.buildSwitches();
    this.buildMerlons();
    this.buildVines();
    this.buildThorns();
    this.scatter();
    if (level.exit) {
      const cx = Math.floor(level.exit.x / SECTOR), cz = Math.floor(level.exit.z / SECTOR);
      const gate = mistGate(S, 3.1);
      gate.position.set(mid(cx), level.floor(cx, cz) * M, cz * S + 0.35);
      this.group.add(gate);
      this.lintel(cx, cz, level.floor(cx, cz), 3);
      this.lamps.push({ pos: new THREE.Vector3(mid(cx), level.floor(cx, cz) * M + 1.5, cz * S - 0.9), color: new THREE.Color(0x9f8cff), power: 14, reach: 11 });
    }
    for (let i = 0; i < 5; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 12, 1.7);
      this.lights.push({ light, lamp: null });
      this.group.add(light);
    }
    const d = daggerShape();
    for (const [g, mat] of [[merge([d.blade, d.guard].map(plain)), m.iron], [plain(d.grip), m.iron]] as const) {
      const mesh = new THREE.InstancedMesh(g.clone().scale(1.5, 1.5, 1.5), mat, 64);
      mesh.frustumCulled = false;
      this.daggers.push(mesh);
      this.group.add(mesh);
    }
  }

  update(alpha: number, dt: number, time: number, hero: THREE.Vector3) {
    const { level, game } = this;
    level.blocks.forEach((b, i) => this.blocks[i].position.set((b.prevX + (b.x - b.prevX) * alpha) * M, this.blocks[i].position.y, (b.prevZ + (b.z - b.prevZ) * alpha) * M));
    level.doors.forEach((d, i) => {
      const shake = d.opening && d.open < 1 ? Math.sin(time * 60) * 0.008 : 0;
      this.doors[i].position.y = d.openHeight * M + d.open * 2.75;
      this.doors[i].position.x = mid(d.cx) + shake;
    });
    level.blades.forEach((b, i) => (this.blades[i].rotation.z = game.bladeAngle(b, game.time + alpha - 1)));
    level.beacons.forEach((b, i) => {
      const f = this.fires[i];
      f.glow += ((b.lit ? 1 : 0) - f.glow) * (1 - Math.exp(-dt * 3));
      const flick = 0.86 + Math.sin(time * 11 + i) * 0.07 + Math.sin(time * 17.3 + i * 2) * 0.07;
      f.flame.visible = f.glow > 0.02;
      f.flame.material.uniforms.power.value = f.glow;
      f.lamp.power = 34 * f.glow * flick;
    });
    level.items.forEach((it, i) => {
      const { node, lamp } = this.items[i];
      node.visible = !it.taken;
      node.children[0].rotation.y = time * 1.1;
      node.children[0].position.y = 0.55 + Math.sin(time * 1.8 + i) * 0.06;
      lamp.power = it.taken ? 0 : 5;
    });
    level.switches.forEach((s, i) => {
      const lever = this.levers[i];
      if (lever) lever.rotation.x += ((s.used ? 0.85 : -0.7) - lever.rotation.x) * (1 - Math.exp(-dt * 9));
    });
    level.crumbles.forEach((c, i) => {
      const cap = this.caps[i];
      const t = c.ticks < 0 ? -1 : c.ticks + alpha;
      const k = Math.max(0, t - CRUMBLE_TICKS) / 30;
      const shake = t > 0 && k === 0 ? 0.02 : 0;
      cap.position.set(mid(c.cx) + Math.sin(time * 70) * shake, c.height * M - k * k * 9 - (t > 0 ? Math.min(0.06, t * 0.004) : 0), mid(c.cz) + Math.cos(time * 63) * shake);
      cap.rotation.set(Math.sin(time * 40) * shake + k * 0.7, cap.rotation.y, k * 0.4);
      cap.visible = k < 3;
    });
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

  private buildCaps() {
    const r = random(21);
    const { level } = this;
    const rotten = (cx: number, cz: number) => level.crumbles.some((c) => c.cx === cx && c.cz === cz);
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        if (level.material(cx, cz) !== 'cap' || rotten(cx, cz)) continue;
        const g = capPlatform(this.m, r, false);
        g.position.set(mid(cx), level.baseFloor(cx, cz) * M, mid(cz));
        this.group.add(g);
      }
    for (let i = 0; i < level.crumbles.length; i++) {
      const g = capPlatform(this.m, r, true);
      this.caps.push(g);
      this.group.add(g);
    }
  }

  private buildTowers() {
    const r = random(8);
    const { level } = this;
    // [sector x, sector z, height, radius]; they stand on cliffs out of reach.
    const spots: [number, number, number, number][] = [
      [4.6, 6.5, 3.4, 1.35], [3.2, 9.5, 5, 1.6], [4.4, 21.5, 3.6, 1.4], [3.0, 24.5, 5.4, 1.7], [4.5, 36.5, 3.2, 1.3],
      [4.3, 44.6, 4.2, 1.5], [3.4, 47.4, 5.6, 1.8], [4.5, 54.2, 3.8, 1.45], [6.6, 0.3, 3.4, 1.3], [9.2, 0.2, 4.4, 1.5],
      [6.9, 60.6, 5.2, 1.7], [11.4, 60.8, 4.2, 1.5], [9.3, 61.6, 9.5, 2.5],
    ];
    if (level.depth < 60) return;
    for (const [x, z, h, rad] of spots) {
      const t = mushroomTower(this.m, r, h, rad);
      let y = Infinity;
      for (const [a, b] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) y = Math.min(y, level.floorAt((x + a) * SECTOR, (z + b) * SECTOR));
      t.position.set(x * S, y * M - 0.2, z * S);
      this.group.add(t);
      this.lamps.push({ pos: new THREE.Vector3(x * S + rad * 1.6, y * M + h * 0.55, z * S), color: new THREE.Color(0xff9348), power: 9, reach: 9 });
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
      const lamp: Lamp = { pos: new THREE.Vector3(b.x * M, y + 1.35, b.z * M), color: new THREE.Color(0xff8436), power: 0, reach: 15 };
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
      this.lamps.push({ pos: g.position.clone().add(new THREE.Vector3(-DX[t.dir] * 0.5, 0.55, -DZ[t.dir] * 0.5)), color: new THREE.Color(0xff8436), power: 11, reach: 10 });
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
        parts.push(new THREE.BoxGeometry(0.42, 0.34, 0.3).rotateZ(a).translate(mid(cx) + Math.cos(a) * 1.08, y - 0.15 + Math.sin(a) * 0.55, mid(cz) + side * (S / 2 + 0.04)));
      }
    for (const side of [-1, 1])
      for (const s of [-1, 1])
        for (let i = 0; i < 6; i++)
          parts.push(new THREE.BoxGeometry(0.4 + (i % 2) * 0.1, 0.46, 0.28).translate(mid(cx) + s * 1.17, floor * M + 0.22 + i * 0.47, mid(cz) + side * (S / 2 + 0.03)));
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
      this.blades.push(g);
      this.group.add(g);
      const beam = solid(dye(new THREE.BoxGeometry(S * 3.3, 0.26, 0.26), 0x33241c), this.m.wood);
      beam.position.copy(g.position);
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
      const body = dye(merge(parts.map(plain)), 0x807aa0);
      const bp = body.getAttribute('position'), bc = body.getAttribute('color');
      for (let i = 0; i < bp.count; i++) {
        // Stains and moss, so that it looks as old as the rest.
        const [x, y, z] = [bp.getX(i), bp.getY(i), bp.getZ(i)];
        const k = 0.45 + fbm(x * 2.6, y * 2.6, z * 2.6, 4) * 1.1;
        const moss = Math.max(0, fbm(x * 1.4 + 5, y * 1.4, z * 1.4, 3) - 0.5) * 3;
        bc.setXYZ(i, bc.getX(i) * k * (1 - moss * 0.6), bc.getY(i) * k * (1 + moss * 0.5), bc.getZ(i) * k * (1 - moss * 0.3));
      }
      g.add(solid(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })));
      const signs: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) signs.push(dye(new THREE.TorusGeometry(0.36, 0.022, 5, 24).translate(0, 0, S * 0.47).rotateY((i * Math.PI) / 2), 0x5fe0d0, 1.1),
        dye(new THREE.CircleGeometry(0.12, 12).translate(0, 0, S * 0.472).rotateY((i * Math.PI) / 2), 0x5fe0d0, 1.1));
      g.add(new THREE.Mesh(merge(signs.map((s) => tinted(s))), this.m.glow));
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
      const gold = new THREE.MeshStandardMaterial({ color: 0xe6b34a, metalness: 0.85, roughness: 0.25, emissive: 0x6b3c08, emissiveIntensity: 0.9 });
      if (it.kind === 'key') {
        const parts = [new THREE.TorusGeometry(0.1, 0.026, 8, 18).translate(0, 0.2, 0), new THREE.CylinderGeometry(0.02, 0.02, 0.36, 8), new THREE.BoxGeometry(0.1, 0.035, 0.03).translate(0.05, -0.15, 0), new THREE.BoxGeometry(0.075, 0.035, 0.03).translate(0.04, -0.08, 0)];
        spin.add(solid(merge(parts.map(plain)), gold));
      } else {
        const r = random(4);
        spin.add(solid(capShape(0.17, 0.12, r).cap, new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x7a2cff, emissiveIntensity: 0.7, roughness: 0.3 })));
        spin.add(solid(new THREE.CylinderGeometry(0.035, 0.06, 0.24, 8).translate(0, -0.1, 0), gold));
      }
      const y = this.level.floorAt(it.x, it.z) * M;
      node.position.set(it.x * M, y, it.z * M);
      this.group.add(node);
      const lamp: Lamp = { pos: new THREE.Vector3(it.x * M, y + 0.9, it.z * M), color: new THREE.Color(it.kind === 'key' ? 0xffc35a : 0xb06bff), power: 5, reach: 6 };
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
        g.add(new THREE.Mesh(merge([dye(new THREE.CircleGeometry(0.045, 12).translate(0, 0.03, 0.1), 0xffb347, 1.6), dye(new THREE.BoxGeometry(0.03, 0.1, 0.002).translate(0, -0.04, 0.1), 0xffb347, 1.6)].map((x) => tinted(x))), this.m.glow));
        this.levers.push(null);
      } else {
        const lever = new THREE.Group();
        lever.add(solid(merge([new THREE.CylinderGeometry(0.02, 0.025, 0.34, 8).rotateX(Math.PI / 2).translate(0, 0, 0.17), new THREE.SphereGeometry(0.045, 10, 8).translate(0, 0, 0.34)].map(plain)), this.m.iron));
        lever.rotation.x = -0.7;
        g.add(lever);
        this.levers.push(lever);
      }
      this.group.add(g);
      this.lamps.push({ pos: g.position.clone().add(new THREE.Vector3(-DX[s.dir] * 0.6, 0.6, -DZ[s.dir] * 0.6)), color: new THREE.Color(0xffa552), power: 5, reach: 6 });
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
        if (level.material(cx, cz) !== 'brick') continue;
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
        tubes.push(dye(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.028 + r() * 0.02, 5), k % 2 ? 0x2d4a38 : 0x3d3630));
        for (let y = lo + 0.2; y < hi; y += 0.075) {
          const leaf = new THREE.CircleGeometry(0.045 + r() * 0.03, 7).scale(0.6, 1.25, 1).rotateX(-0.5 + r()).rotateY(Math.atan2(out.x, out.z) + (r() - 0.5) * 1.5).rotateZ(r() - 0.5);
          const p = face.clone().addScaledVector(side, x0 + Math.sin(y * 1.3 + ph) * 0.13 + (r() - 0.5) * 0.18).addScaledVector(out, 0.06);
          leaves.push(dye(leaf.translate(p.x, y, p.z), r() > 0.75 ? 0x9a2f56 : r() > 0.5 ? 0x2f8a6a : 0x1f5a4a));
        }
      }
    }
    if (tubes.length) this.group.add(solid(merge(tubes.map((t) => tinted(t))), this.m.wood), solid(merge(leaves.map((t) => tinted(t))), this.m.leaf));
    // Cracks for hanging, if the level has any.
    for (const c of this.level.allCracks()) {
      const g = solid(dye(new THREE.BoxGeometry(S, 0.07, 0.09), 0x8d88a5), this.m.wood);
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
            p.setX(j, p.getX(j) + t * t * 0.18);
            col.set([0.05 + t * 0.55, 0.03 + t * 0.03, 0.08 + t * 0.14], j * 3);
          }
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
          g.rotateX((r() - 0.5) * 0.6).rotateY(r() * 6.3).translate((cx + r()) * S, level.baseFloor(cx, cz) * M - 0.05, (cz + r()) * S);
          parts.push(g);
        }
      }
    if (parts.length) this.group.add(solid(merge(parts.map((p) => tinted(p))), this.m.cap));
  }

  /** Grass, shrubs, rubble and small glowing mushrooms. */
  private scatter() {
    const r = random(77);
    const { level } = this;
    const blade = () => {
      const list: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 7; i++) {
        const h = 0.1 + r() * 0.17;
        const g = new THREE.PlaneGeometry(0.022, h, 1, 2).translate(0, h / 2, 0);
        const p = g.getAttribute('position');
        const col = new Float32Array(p.count * 3);
        for (let j = 0; j < p.count; j++) {
          const t = p.getY(j) / h;
          p.setX(j, p.getX(j) * (1 - t * 0.9));
          p.setZ(j, t * t * 0.07);
          col.set([0.03 + t * 0.09, 0.12 + t * 0.3, 0.1 + t * 0.2], j * 3);
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        list.push(tinted(g.rotateY(r() * 6.3).translate((r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3)));
      }
      return merge(list);
    };
    const shrub = () => {
      const list: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 80; i++) {
        const a = r() * 6.3, e = r() * 1.5, d = 0.25 + r() * 0.5;
        const g = new THREE.PlaneGeometry(0.1 + r() * 0.05, 0.08 + r() * 0.05).rotateX(r() * 6).rotateY(r() * 6);
        list.push(tinted(dye(g.translate(Math.cos(a) * Math.cos(e) * d, 0.12 + Math.sin(e) * d * 0.9, Math.sin(a) * Math.cos(e) * d), r() > 0.5 ? 0x7a1b3a : r() > 0.4 ? 0x431433 : 0xa8384a)));
      }
      return merge(list);
    };
    const glower = () => {
      const list: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 5; i++) {
        const h = 0.08 + r() * 0.16, x = (r() - 0.5) * 0.32, z = (r() - 0.5) * 0.32, k = 0.035 + r() * 0.05;
        list.push(tinted(dye(new THREE.CylinderGeometry(0.008, 0.012, h, 4, 1, true).translate(x, h / 2, z), 0x4f7f9f)));
        list.push(tinted(dye(new THREE.SphereGeometry(k, 7, 3, 0, 6.3, 0, 1.5).translate(x, h, z), 0x17c4b4, 1.0)));
      }
      return merge(list);
    };
    const stone = () => {
      const g = new THREE.IcosahedronGeometry(0.2, 1);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const k = 0.75 + fbm(p.getX(i) * 6 + 3, p.getY(i) * 6, p.getZ(i) * 6, 2) * 0.6;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      return tinted(dye(g, 0x4a4c62));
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
    const grass: [number, number, number, number][] = [], shrubs: typeof grass = [], glows: typeof grass = [], stones: typeof grass = [];
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        const h = level.baseFloor(cx, cz);
        const mat = level.material(cx, cz);
        if (h <= ABYSS || mat === 'cap' || mat === 'brick' || level.hasSpikes(cx, cz)) continue;
        const high = cx <= 5;
        const spot = (margin = 0.06): [number, number, number] => [(cx + margin + r() * (1 - margin * 2)) * S, h * M - 0.02, (cz + margin + r() * (1 - margin * 2)) * S];
        const wall = [0, 1, 2, 3].filter((d) => level.baseFloor(cx + DX[d], cz + DZ[d]) > h + 3 * CLICK);
        for (let i = 0; i < (high ? 4 : mat === 'path' ? 5 : 16); i++) grass.push([...spot(), 0.7 + r() * 0.8]);
        if (high && r() < 0.75) shrubs.push([...spot(0.1), 0.8 + r() * 1.3]);
        for (const d of wall) {
          // Things gather at the foot of walls, where nobody walks.
          const along = r(), off = 0.44;
          const p = (k: number): [number, number, number] => [mid(cx) + DX[d] * off * S + DZ[d] * (k - 0.5) * S, h * M - 0.02, mid(cz) + DZ[d] * off * S + DX[d] * (k - 0.5) * S];
          if (r() < 0.5) glows.push([...p(along), 0.9 + r() * 0.9]);
          if (r() < 0.4 && mat !== 'path') shrubs.push([...p(r()), 0.45 + r() * 0.35]);
          for (let i = 0; i < 2; i++) if (r() < 0.6) stones.push([...p(r()), 0.4 + r() * 0.9]);
        }
        if (high && r() < 0.35) glows.push([...spot(), 1.2 + r()]);
      }
    put(blade(), this.m.leaf, grass, false);
    put(shrub(), this.m.leaf, shrubs, false);
    put(glower(), this.m.glow, glows, false);
    put(stone(), this.m.wood, stones, false);
    // Bigger clusters light their surroundings.
    glows.forEach((g, i) => { if (i % 5 === 0) this.lamps.push({ pos: new THREE.Vector3(g[0], g[1] + 0.5, g[2]), color: new THREE.Color(0x37e0d8), power: 2.6, reach: 5 }); });
  }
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

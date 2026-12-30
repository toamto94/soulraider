import * as THREE from 'three';
import { CLICK, SECTOR } from '../sim/constants';
import { BLOCK_HEIGHT, DX, DZ, type Level } from '../sim/level';
import { M } from './units';

const S = SECTOR * M;

/** Builds the meshes for a level: greybox walls and floors with a measuring grid. */
export class Room {
  readonly group = new THREE.Group();
  private blocks: THREE.Mesh[] = [];
  private labels: THREE.Sprite[] = [];
  private fires: { flame: THREE.Mesh; light: THREE.PointLight; glow: number }[] = [];

  constructor(private level: Level) {
    this.buildCells();
    this.buildLadders();
    this.buildCracks();
    this.buildBlocks();
    this.buildBeacons();
    for (const l of level.labels) {
      const sprite = label(l.text);
      const y = Math.min(level.floorAt(l.x, l.z), 0) + l.up * CLICK;
      sprite.position.set(l.x * M, Math.max(y, l.up * CLICK) * M, l.z * M);
      this.labels.push(sprite);
      this.group.add(sprite);
    }
  }

  update(alpha: number, dt: number, time: number, eye: THREE.Vector3) {
    // Fade signs out before the camera flies through them.
    for (const s of this.labels) {
      s.material.opacity = Math.max(0, Math.min(1, (eye.distanceTo(s.position) - 3.5) / 1.5));
      s.visible = s.material.opacity > 0;
    }
    this.level.blocks.forEach((b, i) => {
      this.blocks[i].position.x = (b.prevX + (b.x - b.prevX) * alpha) * M;
      this.blocks[i].position.z = (b.prevZ + (b.z - b.prevZ) * alpha) * M;
    });
    this.level.beacons.forEach((b, i) => {
      const f = this.fires[i];
      f.glow += ((b.lit ? 1 : 0) - f.glow) * (1 - Math.exp(-dt * 3));
      const flicker = 0.85 + Math.sin(time * 11 + i) * 0.08 + Math.sin(time * 17.3 + i * 2) * 0.07;
      f.light.intensity = f.glow * flicker * 26;
      f.flame.visible = f.glow > 0.02;
      f.flame.scale.set(f.glow, f.glow * flicker * 1.15, f.glow);
      f.flame.rotation.y = time * 2;
    });
  }

  private buildCells() {
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const quad = (p: number[][], n: number[], t: number[][], shade: THREE.Color) => {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...p[i]);
        nor.push(...n);
        uv.push(...t[i]);
        col.push(shade.r, shade.g, shade.b);
      }
    };
    const { level } = this;
    const tint = (h: number) => {
      const k = Math.max(0, Math.min(1, (h / CLICK + 7) / 21));
      return new THREE.Color().setHSL(0.6 - k * 0.5, 0.06, 0.34 + k * 0.2);
    };
    for (let cz = 0; cz < level.depth; cz++)
      for (let cx = 0; cx < level.width; cx++) {
        const h = level.baseFloor(cx, cz);
        const x = cx * S;
        const z = cz * S;
        const y = h * M;
        quad(
          [[x, y, z], [x, y, z + S], [x + S, y, z + S], [x + S, y, z]],
          [0, 1, 0], [[0, 0], [0, 1], [1, 1], [1, 0]], tint(h),
        );
        // Side faces, seen from the lower neighbour.
        for (let d = 0; d < 4; d++) {
          const nh = level.baseFloor(cx + DX[d], cz + DZ[d]);
          const outside = cx + DX[d] < 0 || cz + DZ[d] < 0 || cx + DX[d] >= level.width || cz + DZ[d] >= level.depth;
          if (outside || nh >= h) continue;
          const mx = x + S / 2 + (DX[d] * S) / 2;
          const mz = z + S / 2 + (DZ[d] * S) / 2;
          const rx = (DZ[d] * S) / 2;
          const rz = (-DX[d] * S) / 2;
          const lo = nh * M;
          const v0 = nh / SECTOR;
          const v1 = h / SECTOR;
          quad(
            [[mx - rx, y, mz - rz], [mx - rx, lo, mz - rz], [mx + rx, lo, mz + rz], [mx + rx, y, mz + rz]],
            [DX[d], 0, DZ[d]], [[0, v1], [0, v0], [1, v0], [1, v1]], tint(h).multiplyScalar(0.8),
          );
        }
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: gridTexture(), vertexColors: true, roughness: 0.95 }));
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  private buildLadders() {
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.9 });
    const rungs: THREE.Matrix4[] = [];
    for (const [cx, cz, dir] of this.level.allLadders()) {
      const lo = this.level.baseFloor(cx - DX[dir], cz - DZ[dir]);
      const hi = this.level.baseFloor(cx, cz);
      const x = (cx + 0.5 - DX[dir] * 0.52) * S;
      const z = (cz + 0.5 - DZ[dir] * 0.52) * S;
      for (let y = lo + CLICK / 2; y < hi; y += CLICK / 2)
        rungs.push(new THREE.Matrix4().makeRotationY((dir * Math.PI) / 2).setPosition(x, y * M, z));
    }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(S * 0.94, 0.06, 0.07), wood, rungs.length);
    rungs.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  private buildCracks() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 1 });
    const lip = new THREE.MeshStandardMaterial({ color: 0xa9a294, roughness: 0.9 });
    for (const c of this.level.allCracks()) {
      const place = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set((c.cx + 0.5 - DX[c.dir] * 0.5) * S, y, (c.cz + 0.5 - DZ[c.dir] * 0.5) * S);
        m.rotation.y = (c.dir * Math.PI) / 2;
        this.group.add(m);
      };
      place(new THREE.BoxGeometry(S, 0.12, 0.02), dark, c.y * M + 0.06);
      place(new THREE.BoxGeometry(S, 0.05, 0.06), lip, c.y * M - 0.025);
    }
  }

  private buildBlocks() {
    const size = BLOCK_HEIGHT * M;
    for (const b of this.level.blocks) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(S * 0.985, size, S * 0.985),
        new THREE.MeshStandardMaterial({ map: blockTexture(), roughness: 0.85 }),
      );
      mesh.position.set(b.x * M, this.level.baseFloor(b.cx, b.cz) * M + size / 2, b.z * M);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.blocks.push(mesh);
      this.group.add(mesh);
    }
  }

  private buildBeacons() {
    const iron = new THREE.MeshStandardMaterial({ color: 0x2b2a2c, roughness: 0.7, metalness: 0.5 });
    const fire = new THREE.MeshBasicMaterial({ color: 0xff9a3c, fog: false });
    for (const b of this.level.beacons) {
      const g = new THREE.Group();
      g.position.set(b.x * M, this.level.floorAt(b.x, b.z) * M, b.z * M);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.16, 0.2, 9), iron);
      bowl.position.y = 0.42;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.16, 0.36, 7), iron);
      stem.position.y = 0.18;
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.55, 6).translate(0, 0.27, 0), fire);
      flame.position.y = 0.5;
      const light = new THREE.PointLight(0xff8a3a, 0, 14, 1.8);
      light.position.y = 1.2;
      bowl.castShadow = stem.castShadow = true;
      g.add(bowl, stem, flame, light);
      this.group.add(g);
      this.fires.push({ flame, light, glow: 0 });
    }
  }
}

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** One sector per repeat, with a thin line at every click. */
function gridTexture() {
  const t = canvas(512, 512, (c) => {
    c.fillStyle = '#d4d4d4';
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.06})`;
      const s = 2 + Math.random() * 9;
      c.fillRect(Math.random() * 512, Math.random() * 512, s, s);
    }
    c.fillStyle = 'rgba(0,0,0,.16)';
    for (let i = 1; i < 4; i++) c.fillRect(0, i * 128 - 1, 512, 2);
    c.strokeStyle = 'rgba(0,0,0,.5)';
    c.lineWidth = 8;
    c.strokeRect(0, 0, 512, 512);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function blockTexture() {
  return canvas(256, 256, (c) => {
    c.fillStyle = '#7d6a4c';
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#4a3c28';
    c.lineWidth = 22;
    c.strokeRect(0, 0, 256, 256);
    c.lineWidth = 9;
    c.strokeRect(44, 44, 168, 168);
    c.beginPath();
    c.moveTo(128, 64); c.lineTo(192, 128); c.lineTo(128, 192); c.lineTo(64, 128); c.closePath();
    c.stroke();
  });
}

function label(text: string) {
  const lines = text.split('\n');
  const w = lines.length === 1 && text.length < 3 ? 128 : 640;
  const h = 40 + lines.length * 62;
  const map = canvas(w, h, (c) => {
    c.fillStyle = 'rgba(14,13,15,.72)';
    c.fillRect(0, 0, w, h);
    c.textAlign = 'center';
    lines.forEach((line, i) => {
      c.fillStyle = i ? '#b9b2a3' : '#f1e8d6';
      c.font = i ? '36px Georgia, serif' : '600 50px Georgia, serif';
      c.fillText(line, w / 2, 66 + i * 58, w - 30);
    });
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  s.scale.set(w / 300, h / 300, 1);
  return s;
}

import * as THREE from 'three';
import { BODY } from './pose';
import type { Figure } from './figure';

const COLS = 15;
const ROWS = 15;
const LENGTH = 0.9;

/** A torn cape: particles joined by threads, pushed away by the body. */
export class Cape {
  readonly mesh: THREE.Mesh;
  private now = new Float32Array(COLS * ROWS * 3);
  private old = new Float32Array(COLS * ROWS * 3);
  private rest: number[] = [];
  private carry = 0;
  private started = false;

  constructor(private body: Figure, material: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.now, 3));
    const uv: number[] = [], idx: number[] = [], col: number[] = [];
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        uv.push((c / (COLS - 1)) * 3, r / 2.2);
        const k = 1 - (r / ROWS) * 0.35;
        col.push(k, k, k);
      }
    for (let r = 0; r < ROWS - 1; r++)
      for (let c = 0; c < COLS - 1; c++) {
        const a = r * COLS + c, b = a + COLS;
        // Tears at the hem and a slit up the middle.
        if (r >= ROWS - 2 && (c === 1 || c === 4 || c === 11)) continue;
        if (r >= ROWS - 5 && c === 7) continue;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    // Threads are longer in some columns, which makes the hem uneven.
    for (let c = 0; c < COLS; c++) this.rest.push((LENGTH / (ROWS - 1)) * (0.9 + 0.2 * Math.abs(Math.sin(c * 2.3))));
    g.setIndex(idx);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  reset() {
    this.started = false;
  }

  update(dt: number, time: number) {
    const chest = this.body.bones.chest.matrixWorld;
    const pins: THREE.Vector3[] = [];
    for (let c = 0; c < COLS; c++) {
      const t = (c / (COLS - 1)) * 2 - 1;
      // Pleats at the collar run down the cloth as folds.
      pins.push(new THREE.Vector3(t * 0.19, BODY.shoulderUp - 0.045 - t * t * 0.02, -0.118 + t * t * 0.07 + (c % 2 ? 0.012 : -0.006)).applyMatrix4(chest));
    }
    const { now, old } = this;
    const last = now.length - 3;
    const reach = Math.hypot(now[last] - pins[0].x, now[last + 1] - pins[0].y, now[last + 2] - pins[0].z);
    // Start over after a teleport or if the threads ever get tangled up.
    if (!this.started || !(reach < 1.6)) {
      this.started = true;
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          const i = (r * COLS + c) * 3;
          now[i] = old[i] = pins[c].x;
          now[i + 1] = old[i + 1] = pins[c].y - r * this.rest[c];
          now[i + 2] = old[i + 2] = pins[c].z;
        }
    }

    const at = (n: 'hips' | 'spine' | 'chest' | 'thighL' | 'thighR' | 'shinL' | 'shinR' | 'footL' | 'footR', dy = 0) =>
      new THREE.Vector3(0, dy, 0).applyMatrix4(this.body.bones[n].matrixWorld);
    const balls: [THREE.Vector3, number][] = [
      [at('chest', 0.09), 0.142], [at('chest', 0), 0.148], [at('spine', 0.03), 0.15], [at('hips', 0), 0.17],
      [at('thighL', -0.12), 0.122], [at('thighR', -0.12), 0.122], [at('thighL', -0.26), 0.107], [at('thighR', -0.26), 0.107],
      [at('shinL', -0.03), 0.100], [at('shinR', -0.03), 0.100], [at('shinL', -0.2), 0.092], [at('shinR', -0.2), 0.092],
    ];
    const q = this.body.bones.chest.getWorldQuaternion(new THREE.Quaternion());
    const back = new THREE.Vector3(0, 0, -1).applyQuaternion(q);

    const H = 1 / 90;
    this.carry = Math.min(this.carry + dt, 0.05);
    let first = true;
    while (this.carry >= H) {
      this.carry -= H;
      for (let r = 1; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          const i = (r * COLS + c) * 3;
          const gust = Math.sin(time * 1.7 + c * 0.35 + r * 0.25) * 0.6 + Math.sin(time * 4.3 + r * 0.7) * 0.35;
          const wind = [-1.0 + gust * 0.9, -14, gust * 0.8];
          for (let k = 0; k < 3; k++) {
            const x = now[i + k];
            const vel = (x - old[i + k]) * 0.955;
            now[i + k] = x + Math.max(-0.12, Math.min(0.12, vel)) + wind[k] * H * H;
            old[i + k] = x;
          }
        }
      for (let c = 0; c < COLS; c++) {
        now[c * 3] = pins[c].x;
        now[c * 3 + 1] = pins[c].y;
        now[c * 3 + 2] = pins[c].z;
      }
      for (let it = 0; it < 4; it++) {
        for (let r = 0; r < ROWS; r++)
          for (let c = 0; c < COLS; c++) {
            if (r > 0) this.pull((r - 1) * COLS + c, r * COLS + c, this.rest[c], r === 1);
            if (c > 0 && r > 0) this.pull(r * COLS + c - 1, r * COLS + c, 0.034 + r * 0.0026, false);
          }
        if (it % 2) this.pushOut(balls, back);
      }
      first = false;
    }
    if (first) return;
    const g = this.mesh.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.computeVertexNormals();
  }

  private pull(a: number, b: number, rest: number, pinned: boolean) {
    const p = this.now;
    a *= 3; b *= 3;
    const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    const k = (d - rest) / d;
    const wa = pinned ? 0 : 0.5, wb = pinned ? 1 : 0.5;
    p[a] += dx * k * wa; p[a + 1] += dy * k * wa; p[a + 2] += dz * k * wa;
    p[b] -= dx * k * wb; p[b + 1] -= dy * k * wb; p[b + 2] -= dz * k * wb;
  }

  private pushOut(balls: [THREE.Vector3, number][], back: THREE.Vector3) {
    const p = this.now;
    for (let i = COLS * 3; i < p.length; i += 3)
      for (const [o, r] of balls) {
        const dx = p[i] - o.x, dy = p[i + 1] - o.y, dz = p[i + 2] - o.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        // Always leave towards the back, never through the body.
        const along = dx * back.x + dy * back.y + dz * back.z;
        const out = -along + Math.sqrt(Math.max(0, along * along - d2 + r * r));
        const k = Math.min(out, 0.05);
        p[i] += back.x * k; p[i + 1] += back.y * k; p[i + 2] += back.z * k;
      }
  }
}

import * as THREE from 'three';
import { CLICK, SECTOR } from '../sim/constants';
import { ABYSS, DX, DZ, type Level } from '../sim/level';
import { fbm } from './noise';
import type { StoneMaterials } from './materials';
import { M } from './units';

/** Mesh lattice: half a metre, which is a quarter sector and exactly one click. */
const CELL = 0.5;
const N = 4;
/** How far below the lowest ground the cliffs are drawn before the mist hides them. */
const DEPTH = 44;

interface Vert { flush: boolean; index: number; amp: number; shade: number; count: number }

/**
 * Turns the sector grid into natural stone. Every vertex is pushed around by
 * noise, less so near walkable edges, so that what you see is what you grab.
 */
export function buildTerrain(level: Level, materials: StoneMaterials): THREE.Group {
  const group = new THREE.Group();
  const kinds = ['rock', 'brick', 'path'] as const;
  const out = Object.fromEntries(kinds.map((k) => [k, { pos: [] as number[], nor: [] as number[], col: [] as number[] }])) as
    Record<(typeof kinds)[number], { pos: number[]; nor: number[]; col: number[] }>;

  const doors = new Map(level.doors.map((d) => [`${d.cx},${d.cz}`, d.openHeight]));
  const height = (cx: number, cz: number) => doors.get(`${cx},${cz}`) ?? level.trapAt(cx, cz)?.bottom ?? level.baseFloor(cx, cz);
  const isCap = (cx: number, cz: number) => level.material(cx, cz) === 'cap';
  const solid = (cx: number, cz: number) => height(cx, cz) > ABYSS && !isCap(cx, cz);

  // First pass: collect quads and find out how much each lattice point may move.
  const verts = new Map<string, Vert & { n: THREE.Vector3 }>();
  interface Quad { kind: (typeof kinds)[number]; keys: string[]; p: number[][]; n: number[]; hard: boolean }
  const quads: Quad[] = [];
  const use = (p: number[], n: number[], amp: number, shade: number, flush = false) => {
    const key = p.map((v) => Math.round(v / CELL)).join();
    let v = verts.get(key);
    if (!v) verts.set(key, (v = { flush, index: 0, amp, shade: 0, count: 0, n: new THREE.Vector3() }));
    v.amp = Math.min(v.amp, amp);
    v.flush ||= flush;
    v.shade += shade;
    v.count++;
    v.n.x += n[0]; v.n.y += n[1]; v.n.z += n[2];
    return key;
  };

  for (let cz = 0; cz < level.depth; cz++)
    for (let cx = 0; cx < level.width; cx++) {
      if (!solid(cx, cz)) continue;
      const h = height(cx, cz) / CLICK;
      const mat = level.material(cx, cz);
      const kind = mat === 'cap' ? 'rock' : mat;
      const walkable = [0, 1, 2, 3].some((d) => solid(cx + DX[d], cz + DZ[d]) && Math.abs(height(cx + DX[d], cz + DZ[d]) / CLICK - h) <= 7) || !level.isWild(cx, cz);
      const topAmp = walkable ? 0.035 : 0.32;
      const near = [0, 1, 2, 3].map((d) => height(cx + DX[d], cz + DZ[d]) / CLICK);
      // Top face. Darker right next to higher walls.
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const p = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]].map(([a, b]) => [cx * 2 + a * CELL, h * CELL, cz * 2 + b * CELL]);
          const shade = (a: number, b: number) => {
            let s = 1;
            const edge = [N - b, N - a, b, a];
            near.forEach((nh, d) => { if (nh > h + 1 && edge[d] <= 1) s = Math.min(s, 0.5 + edge[d] * 0.3); });
            return s;
          };
          const n = [0, 1, 0];
          const ij = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]];
          quads.push({ kind, p, n, hard: kind !== 'rock', keys: p.map((q, k) => use(q, n, topAmp, shade(ij[k][0], ij[k][1]))) });
        }
      // Side faces towards lower neighbours.
      for (let d = 0; d < 4; d++) {
        const nx = cx + DX[d], nz = cz + DZ[d];
        const outside = nx < 0 || nz < 0 || nx >= level.width || nz >= level.depth;
        const open = outside || !solid(nx, nz);
        const nh = open ? -DEPTH : near[d];
        // Next to where people stand or hang, walls only ever recede.
        const touched = level.reachable(cx, cz) || (!open && level.reachable(nx, nz));
        if (nh >= h) continue;
        const n = [DX[d], 0, DZ[d]];
        const ox = cx * 2 + 1 + DX[d] - DZ[d];
        const oz = cz * 2 + 1 + DZ[d] + DX[d];
        const at = (i: number, y: number) => [ox + DZ[d] * i * CELL, y * CELL, oz - DX[d] * i * CELL];
        const climbs = level.hasLadder(cx, cz, ((d + 2) % 4) as 0) || level.crackAt(cx, cz, ((d + 2) % 4) as 0) !== undefined;
        for (let y = nh; y < h; y++)
          for (let i = 0; i < N; i++) {
            const p = [at(i, y + 1), at(i, y), at(i + 1, y), at(i + 1, y + 1)];
            const keys = p.map((q, k) => {
              const below = h - q[1] / CELL;
              const amp = kind !== 'rock' || climbs ? 0.03 : walkable ? 0.05 + Math.min(1, below / 5) * 0.26 : 0.42;
              const foot = open ? 1 : Math.min(1, 0.45 + (q[1] / CELL - nh) * 0.28);
              void k;
              return use(q, n, amp, foot * (0.97 - Math.min(0.45, below * 0.012)), touched);
            });
            // Where a wall is built of brick but stands on rock, the rock shows below.
            const k2 = kind === 'path' ? 'rock' : kind === 'brick' && open && y < h - 14 ? 'rock' : kind;
            quads.push({ kind: k2, p, n, hard: k2 !== 'rock', keys });
          }
      }
    }

  // Second pass: move the points and write the triangles.
  const moved = new Map<string, number[]>();
  const place = (key: string, p: number[]) => {
    let m = moved.get(key);
    if (!m) {
      const { amp, n, flush } = verts.get(key)!;
      const [x, y, z] = p;
      const l = n.length() || 1;
      const big = (fbm(x * 0.55, y * 0.42, z * 0.55 + 40, 3) - 0.5) * 2;
      const small = (fbm(x * 1.7 + 9, y * 1.5, z * 1.7, 2) - 0.5) * 2;
      const push = (big * 1.25 + small * 0.6) * amp;
      const out = flush ? -Math.abs(push) : push;
      const jitter = (s: number) => flush && s !== 17 ? 0 : (fbm(x * 1.9 + s, y * 1.9 + s * 3, z * 1.9, 2) - 0.5) * amp * 1.1;
      // Ground stays level; walls bulge in and out.
      m = [x + (n.x / l) * out + jitter(3), y + (n.y / l) * out * 0.8 + jitter(17) * (amp > 0.1 ? 1 : 0.25), z + (n.z / l) * out + jitter(31)];
      moved.set(key, m);
    }
    return m;
  };
  const smoothN = new Map<string, THREE.Vector3>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const faces = quads.map((q) => {
    const p = q.keys.map((k, i) => place(k, q.p[i]));
    a.fromArray(p[1]).sub(b.fromArray(p[0]));
    c.fromArray(p[2]).sub(b.fromArray(p[0]));
    const n = new THREE.Vector3().crossVectors(a, c).normalize();
    for (const k of q.keys) {
      const s = smoothN.get(k);
      if (s) s.add(n); else smoothN.set(k, n.clone());
    }
    return { q, p, n };
  });
  const lowest = quads.reduce((y, q) => Math.min(y, q.p[1][1]), 0);
  for (const { q, p, n } of faces) {
    const o = out[q.kind];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      o.pos.push(...p[i]);
      const s = smoothN.get(q.keys[i])!;
      // Rock is rounded off, masonry keeps its edges.
      const m = q.hard ? n : a.copy(s).normalize().lerp(n, 0.3).normalize();
      o.nor.push(m.x, m.y, m.z);
      const v = verts.get(q.keys[i])!;
      const deep = Math.max(0.3, Math.min(1, (p[i][1] - lowest) / 12));
      const k = (v.shade / v.count) * deep;
      o.col.push(k, k, k * 1.04);
    }
  }
  for (const kind of kinds) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out[kind].pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(out[kind].nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(out[kind].col, 3));
    // Split along the way, so that parts out of view are skipped.
    for (const chunk of split(g, 16)) {
      const mesh = new THREE.Mesh(chunk, materials[kind]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  return group;
}

/** Cut a triangle soup into slices of `size` metres along z. */
function split(g: THREE.BufferGeometry, size: number) {
  const names = ['position', 'normal', 'color'] as const;
  const src = names.map((n) => g.getAttribute(n).array as Float32Array);
  const parts = new Map<number, number[]>();
  for (let t = 0; t < src[0].length / 9; t++) {
    const k = Math.floor(src[0][t * 9 + 2] / size);
    if (!parts.has(k)) parts.set(k, []);
    parts.get(k)!.push(t);
  }
  return [...parts.values()].map((tris) => {
    const o = new THREE.BufferGeometry();
    names.forEach((n, i) => {
      const arr = new Float32Array(tris.length * 9);
      tris.forEach((t, j) => arr.set(src[i].subarray(t * 9, t * 9 + 9), j * 9));
      o.setAttribute(n, new THREE.BufferAttribute(arr, 3));
    });
    return o;
  });
}

export const metres = (sectors: number) => sectors * SECTOR * M;

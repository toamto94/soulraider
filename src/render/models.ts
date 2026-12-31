import * as THREE from 'three';
import { drain } from './materials';
import { fetched, loadTexture } from './surfaces';

/** Real objects, scanned: see tools/models.mjs for where they come from. */
const FILES = {
  faceA: 'rock_face_01', faceB: 'rock_face_02', rocks: 'rock_moss_set_01', stump: 'tree_stump_01', trunkA: 'dead_tree_trunk', trunkB: 'dead_tree_trunk_02',
  snag: 'dead_quiver_trunk', branches: 'dry_branches_medium_01', fern: 'fern_02', statue: 'gothic_statue', lantern: 'wooden_lantern_01',
  dagger: 'ornate_medieval_dagger', sword: 'antique_estoc', firePit: 'stone_fire_pit',
} as const;

export interface Piece { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; name: string; low?: Piece }
export type Models = Record<keyof typeof FILES, Piece[]>;

/** How much colour is left in each scan, and how bright it is: night and rot take their share. */
const MOOD: Partial<Record<keyof typeof FILES, [number, number]>> = {
  faceA: [0.18, 0.42], faceB: [0.22, 0.46], rocks: [0.3, 0.5], stump: [0.35, 0.55], trunkA: [0.4, 0.8], trunkB: [0.4, 0.7], snag: [0.3, 0.35],
  branches: [0.5, 0.8], fern: [0.35, 0.4], statue: [0.4, 0.3], firePit: [0.4, 0.7], lantern: [0.8, 0.6],
};

/** How the numbers of a shape are stored: see tools/models.mjs. */
export interface Packed { lo: number; hi: number; data: string }
export const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
export function unpack(p: Packed): Float32Array {
  const a = new Uint16Array(bytes(p.data).buffer), k = (p.hi - p.lo) / 65535;
  return Float32Array.from(a, (v) => p.lo + v * k);
}
interface Entry { model: string; low: boolean; material: string; cut: boolean; glass: boolean; maps: { color?: string; normal?: string; arm?: string }; pos: Packed; nor: string; uv: Packed; idx: string }

/** A material from up to three pictures. */
export async function photographed(folder: string, maps: Entry['maps'], o: THREE.MeshStandardMaterialParameters = {}) {
  const get = (f: string | undefined, srgb = false) => (f ? loadTexture(`${folder}/${f}`, srgb, false) : null);
  const [map, normalMap, arm] = await Promise.all([get(maps.color, true), get(maps.normal), get(maps.arm)]);
  return new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: arm, metalnessMap: arm, metalness: arm ? 1 : 0, ...o });
}

export async function loadModels(): Promise<Models> {
  const entries = JSON.parse(await (await fetched('models/models.json')).text()) as Entry[];
  const materials = new Map<string, Promise<THREE.MeshStandardMaterial>>();
  const wanted = Object.entries(FILES) as [keyof typeof FILES, string][];
  for (const e of entries) {
    if (materials.has(e.material)) continue;
    const kind = wanted.find((w) => w[1] === e.model)![0];
    materials.set(e.material, photographed('models', e.maps, { ...(e.cut && { alphaTest: 0.5, side: THREE.DoubleSide }), ...(e.glass && { transparent: true, opacity: 0.5 }) }).then((m) => {
      const mood = MOOD[kind];
      return mood ? drain(m, ...mood) : m;
    }));
  }
  const out = Object.fromEntries(wanted.map(([k]) => [k, [] as Piece[]])) as Models;
  for (const e of entries) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(unpack(e.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(new Int8Array(bytes(e.nor).buffer), (v) => v / 127), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(unpack(e.uv), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(e.idx).buffer), 1));
    const list = out[wanted.find((w) => w[1] === e.model)![0]];
    const piece = { geometry: g, material: await materials.get(e.material)!, name: e.model };
    // The far-away versions come after all the close ones, in the same order.
    if (e.low) list.find((p) => !p.low)!.low = piece;
    else list.push(piece);
  }
  return out;
}

/** Move a piece so that its middle (or its foot) is at the origin. */
export function centred(p: Piece, foot = false): Piece {
  const g = p.geometry.clone();
  g.computeBoundingBox();
  const c = g.boundingBox!.getCenter(new THREE.Vector3());
  g.translate(-c.x, foot ? -g.boundingBox!.min.y : -c.y, -c.z);
  g.computeBoundingBox();
  return { ...p, geometry: g, low: p.low && centred(p.low, foot) };
}

/** All pieces of a model as one group of meshes. */
export function place(pieces: Piece[]): THREE.Group {
  const g = new THREE.Group();
  for (const p of pieces) {
    const m = new THREE.Mesh(p.geometry, p.material);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/**
 * Turn a scanned stretch of cliff upright, facing +z, with its middle at the
 * origin and its borders bent back so that they sink into the wall behind.
 */
export function cliffFace(p: Piece, depth: number): Piece {
  const g = p.geometry.clone();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const idx = g.index!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), sum = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i));
    b.fromBufferAttribute(pos, idx.getX(i + 1)).sub(a);
    c.fromBufferAttribute(pos, idx.getX(i + 2)).sub(a);
    sum.add(b.cross(c));
  }
  sum.normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(sum, new THREE.Vector3(0, 0, 1)));
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const zs = Array.from({ length: pos.count }, (_, i) => pos.getZ(i)).sort((x, y) => x - y);
  const level = zs[Math.floor(zs.length * 0.4)];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - mid.x, y = pos.getY(i) - mid.y;
    const rim = Math.max(Math.abs(x) / size.x, Math.abs(y) / size.y) * 2;
    pos.setXYZ(i, x, y, (pos.getZ(i) - level) * depth - Math.pow(Math.max(0, rim - 0.62) / 0.38, 2) * 0.7);
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  return { ...p, geometry: g, low: p.low && cliffFace(p.low, depth) };
}

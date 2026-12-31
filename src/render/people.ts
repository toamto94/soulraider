import * as THREE from 'three';
import { BONES } from './figure';
import { drain, weathered } from './materials';
import { bytes, unpack, type Packed } from './models';
import { fetched, loadTexture, type Surfaces } from './surfaces';

/** A real human shape for the game's skeleton: see tools/figures.py. */
interface Entry { figure: Who; material: string; pos: Packed; nor: string; uv: Packed; idx: string; bones: string; weights: string; shade?: string }
export type Who = 'hero' | 'husk' | 'brute';
type Cloth = 'face' | 'dead' | 'eyes' | 'deadEyes' | 'teeth' | 'garment' | 'trousers' | 'jerkin' | 'gloves' | 'boots' | 'mask' | 'cloak' | 'coat' | 'straps' | 'steel' | 'rags' | 'ropes' | 'cape';
export type Wardrobe = Record<Cloth, THREE.MeshStandardMaterial>;

export interface People {
  wardrobe: Wardrobe;
  /** Skinned meshes for one person, sharing their shapes with everybody of the same kind. */
  dress(who: Who, skeleton: THREE.Skeleton): THREE.SkinnedMesh[];
}

async function sew(ready: Promise<Surfaces>): Promise<Wardrobe> {
  const names = ['face_color', 'dead_color', 'eyes_color', 'teeth_color', 'boots_color', 'face_normal', 'dead_normal', 'garment_normal', 'boots_normal'] as const;
  const t = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await loadTexture(`figures/${n}.webp`, n.endsWith('color'), false)]))) as Record<(typeof names)[number], THREE.Texture>;
  const s = await ready;
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const both = { side: THREE.DoubleSide } as const;
  const cloth = (color: number, o: THREE.MeshStandardMaterialParameters = {}, scale = 4.5) => weathered(std({ color, roughness: 1, ...o }), s.cloth, { scale, bump: 0.9, stain: 0.85, rim: 0.05, worn: true });
  const leather = (color: number, o: THREE.MeshStandardMaterialParameters = {}, scale = 2.4) => weathered(std({ color, roughness: 0.72, ...o }), s.leather, { scale, bump: 1.1, stain: 0.9, rim: 0.045, worn: true });
  return {
    face: drain(std({ map: t.face_color, normalMap: t.face_normal, roughness: 0.62 }), 0.7, 0.42),
    dead: std({ map: t.dead_color, normalMap: t.dead_normal, normalScale: new THREE.Vector2(1, 1), roughness: 0.62, color: 0x9d9484 }),
    eyes: std({ map: t.eyes_color, roughness: 0.15, color: 0x8a8a8a }),
    // Clouded, and just bright enough to be seen in the dark.
    deadEyes: std({ map: t.eyes_color, roughness: 0.2, color: 0xc8c4b8, emissive: 0x9aa8ac, emissiveIntensity: 0.28 }),
    teeth: drain(std({ map: t.teeth_color, roughness: 0.4 }), 0.55, 0.35),
    garment: cloth(0x211e1b, { normalMap: t.garment_normal, normalScale: new THREE.Vector2(1.5, 1.5) }),
    trousers: cloth(0x2e271f, { normalMap: t.garment_normal, normalScale: new THREE.Vector2(1.7, 1.7), ...both }),
    jerkin: leather(0x3d2a1e),
    gloves: leather(0x241a14, {}, 3.4),
    boots: drain(std({ map: t.boots_color, normalMap: t.boots_normal, roughness: 0.6 }), 0.5, 0.22),
    mask: cloth(0x1c1815, {}, 6),
    cloak: cloth(0x35302a, both),
    coat: cloth(0x302720, both, 4),
    straps: leather(0x4a311f, {}, 4),
    steel: weathered(std({ color: 0x8c857a, roughness: 0.5, metalness: 0.9 }), s.iron, { scale: 3, bump: 0.4, stain: 0.8 }),
    rags: cloth(0x3d3428, both, 3.4),
    ropes: cloth(0x57462f, {}, 9),
    cape: weathered(std({ color: 0x2d2823, roughness: 1, ...both }), s.cloth, { scale: 4.5, bump: 0.9, stain: 0.85, rim: 0.05, sheet: [0.14, 0.14], worn: true }),
  };
}

export async function loadPeople(surfaces: Promise<Surfaces>): Promise<People> {
  const [wardrobe, text] = await Promise.all([sew(surfaces), fetched('figures/figures.json').then((b) => b.text())]);
  const cutOf = (e: Entry): Cloth => {
    if (e.figure === 'hero') return e.material === 'skin' ? 'face' : (e.material as Cloth);
    return ({ skin: 'dead', eyes: 'deadEyes', garment: 'trousers', straps: 'ropes' } as Record<string, Cloth>)[e.material] ?? (e.material as Cloth);
  };
  const shapes = (JSON.parse(text) as Entry[]).map((e) => {
    const g = new THREE.BufferGeometry();
    const at = unpack(e.pos), n = at.length / 3;
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(padded(bytes(e.nor), 3).buffer), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(unpack(e.uv), 2));
    const grey = e.shade ? bytes(e.shade) : new Uint8Array(n).fill(255);
    const col = new Uint8Array(n * 4).fill(255);
    for (let i = 0; i < n; i++) col.fill(grey[i], i * 4, i * 4 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(bytes(e.bones), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(bytes(e.weights), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(e.idx).buffer), 1));
    return { who: e.figure, material: wardrobe[cutOf(e)], geometry: g };
  });
  if (BONES.length !== 16) throw new Error('figures.json was made for another skeleton');
  return {
    wardrobe,
    dress: (who, skeleton) => shapes.filter((x) => x.who === who).map((x) => {
      const mesh = new THREE.SkinnedMesh(x.geometry, x.material);
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.castShadow = mesh.receiveShadow = true;
      // Arms and legs swing about, so one generous ball around the whole body decides what is in view.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 1.7);
      return mesh;
    }),
  };
}

/** Attributes are read fastest in groups of four bytes. */
function padded(a: Uint8Array, size: number) {
  const n = a.length / size, o = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) o.set(a.subarray(i * size, (i + 1) * size), i * 4);
  return o;
}

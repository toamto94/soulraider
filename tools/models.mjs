// Shrinks CC0 scans from polyhaven.com to what a browser game can carry.
// usage: node models.mjs <folder with one glTF folder per scan> <output folder>
// Writes one models.json (a record per piece, numbers packed as base64) and the pictures beside it.
// Needs: @gltf-transform/core, functions, extensions, meshoptimizer, sharp.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';

const [src, out] = process.argv.slice(2);
// name: [share of triangles kept close up, share kept far away (0 for none), texture size]
const LIST = {
  rock_face_01: [0.07, 0.02, 1024], rock_face_02: [0.05, 0.015, 1024], rock_moss_set_01: [0.04, 0.008, 1024], tree_stump_01: [0.05, 0, 512],
  dead_tree_trunk: [0.02, 0, 512], dead_tree_trunk_02: [0.02, 0, 512], dead_quiver_trunk: [0.1, 0, 512], dry_branches_medium_01: [0.04, 0, 512],
  fern_02: [0.25, 0, 512], gothic_statue: [0.15, 0, 1024], wooden_lantern_01: [0.3, 0, 512],
  ornate_medieval_dagger: [0.4, 0, 512], antique_estoc: [0.3, 0, 512], stone_fire_pit: [0.6, 0, 512],
};
await MeshoptSimplifier.ready;
mkdirSync(out, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
/** Numbers squeezed into 16 bits each, with the range needed to unpack them. */
const pack = (a) => {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const k = 65535 / (hi - lo || 1);
  return { lo, hi, data: b64(Uint16Array.from(a, (v) => Math.round((v - lo) * k))) };
};
const records = [];
for (const [name, [near, far, size]] of Object.entries(LIST)) for (const ratio of [near, far]) {
  if (!ratio) continue;
  const doc = await io.read(`${src}/${name}/${name}.gltf`);
  await doc.transform(dedup(), flatten(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.5 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 78 }), prune());
  let count = 0;
  for (const node of doc.getRoot().listNodes()) for (const p of node.getMesh()?.listPrimitives() ?? []) {
    const m = node.getWorldMatrix(), n = p.getAttribute('POSITION').getCount();
    const pos = [], nor = new Int8Array(n * 3), uv = [];
    const v = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      p.getAttribute('POSITION').getElement(i, v);
      for (let k = 0; k < 3; k++) pos.push(m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]);
      p.getAttribute('NORMAL').getElement(i, v);
      const w = [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2]), l = Math.hypot(...w) || 1;
      w.forEach((x, k) => (nor[i * 3 + k] = Math.round((x / l) * 127)));
      uv.push(...p.getAttribute('TEXCOORD_0').getElement(i, []));
    }
    const mat = p.getMaterial();
    const maps = {};
    for (const [k, t] of [['color', mat.getBaseColorTexture()], ['normal', mat.getNormalTexture()], ['arm', mat.getMetallicRoughnessTexture()]]) if (t) {
      maps[k] = `${mat.getName()}_${k}.webp`;
      writeFileSync(`${out}/${maps[k]}`, t.getImage());
    }
    records.push({ model: name, low: ratio === far, material: mat.getName(), cut: mat.getAlphaMode() === 'MASK', glass: mat.getAlphaMode() === 'BLEND', maps, pos: pack(pos), nor: b64(nor), uv: pack(uv), idx: b64(Uint16Array.from(p.getIndices().getArray())) });
    count += p.getIndices().getCount() / 3;
  }
  console.log(name, count, 'triangles');
}
writeFileSync(`${out}/models.json`, '[\n' + records.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n');

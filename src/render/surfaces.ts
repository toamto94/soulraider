import * as THREE from 'three';

/**
 * Photographed stone, mud, wood, metal and cloth. Every surface tiles without
 * a seam and comes as two textures: colour (stored as its square root) with
 * height, and normal with roughness and cavity. Made by tools/textures.py.
 */
export interface Surface {
  color: THREE.Texture;
  relief: THREE.Texture;
  /** Average brightness, so that a dye can keep its tone. */
  mean: number;
}

const MEANS = { rock: 0.105, brick: 0.1, path: 0.105, ground: 0.042, wood: 0.09, bark: 0.09, iron: 0.1, leather: 0.09, cloth: 0.09 };
export type Surfaces = Record<keyof typeof MEANS, Surface>;

/** Less detail for automated checks on machines without a graphics card. */
export const FAST = location.hash === '#fast';

/** Counts what has arrived, for the loading bar. */
export const loading = { done: 0, total: 0, onChange: () => {} };
export async function fetched(path: string): Promise<Blob> {
  loading.total++;
  const r = await fetch(`./assets/${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const b = await r.blob();
  loading.done++;
  loading.onChange();
  return b;
}

export async function loadTexture(path: string, srgb = false, flip = true): Promise<THREE.Texture> {
  const blob = await fetched(path);
  const options: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: flip ? 'flipY' : 'from-image' };
  let image = await createImageBitmap(blob, options);
  if (FAST && image.width > 1024) {
    const size = { resizeWidth: image.width / 4, resizeHeight: image.height / 4 };
    image = await createImageBitmap(blob, { ...options, ...size });
  }
  const t = new THREE.Texture(image);
  t.flipY = false;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export async function loadSurfaces(): Promise<Surfaces> {
  const list = await Promise.all((Object.keys(MEANS) as (keyof typeof MEANS)[]).map(async (k) => {
    const [color, relief] = await Promise.all([loadTexture(`tex/${k}_color.webp`), loadTexture(`tex/${k}_relief.webp`)]);
    return [k, { color, relief, mean: MEANS[k] }] as const;
  }));
  return Object.fromEntries(list) as unknown as Surfaces;
}

/** Small seeded random generator (mulberry32). */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const fade = (t: number) => t * t * (3 - 2 * t);

/** Value noise in 0..1. With a `period` it repeats, for seamless textures. */
export function noise(x: number, y: number, z = 0, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = fade(x - xi), fy = fade(y - yi), fz = fade(z - zi);
  const w = (v: number) => (period ? ((v % period) + period) % period : v);
  const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const layer = (zz: number) =>
    mix(mix(hash(x0, y0, zz), hash(x1, y0, zz), fx), mix(hash(x0, y1, zz), hash(x1, y1, zz), fx), fy);
  return fz === 0 ? layer(zi) : mix(layer(zi), layer(zi + 1), fz);
}

export function fbm(x: number, y: number, z = 0, octaves = 4, period = 0) {
  let sum = 0, amp = 0.5, total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, z + i * 17, period) * amp;
    total += amp;
    amp *= 0.5;
    x *= 2; y *= 2; z *= 2; period *= 2;
  }
  return sum / total;
}

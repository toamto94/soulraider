import * as THREE from 'three';

/**
 * Stone, mud and metal, painted by the graphics card once at start. Every
 * surface tiles without a seam and comes as two textures: colour with height,
 * and normal with roughness and cavity.
 */
export interface Surface {
  color: THREE.Texture;
  relief: THREE.Texture;
}

/** Half the detail for automated checks on machines without a graphics card. */
const SIZE = location.hash === '#fast' ? 512 : 1024;

const COMMON = `
  precision highp float; precision highp int;
  varying vec2 vUv;
  uint mixBits(uint h){ h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; h ^= h >> 16; return h; }
  float hash(ivec2 p, int s){ return float(mixBits(uint(p.x) * 0x9e3779b1u ^ mixBits(uint(p.y) + uint(s) * 0x85ebca77u)) >> 8) / 16777216.0; }
  ivec2 wrap(ivec2 p, ivec2 n){ return ((p % n) + n) % n; }
  float vnoise(vec2 p, ivec2 per, int s){
    ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f*f*f*(f*(f*6.0-15.0)+10.0);
    return mix(mix(hash(wrap(i, per), s), hash(wrap(i+ivec2(1,0), per), s), f.x),
               mix(hash(wrap(i+ivec2(0,1), per), s), hash(wrap(i+ivec2(1,1), per), s), f.x), f.y); }
  float fbm(vec2 uv, int n, int oct, int s){ float a = 0.5, t = 0.0, w = 0.0;
    for (int i = 0; i < oct; i++) { t += a * vnoise(uv * float(n), ivec2(n), s + i * 7); w += a; a *= 0.52; n *= 2; } return t / w; }
  float ridge(vec2 uv, int n, int oct, int s){ float a = 0.5, t = 0.0, w = 0.0;
    for (int i = 0; i < oct; i++) { float v = 1.0 - abs(vnoise(uv * float(n), ivec2(n), s + i * 7) * 2.0 - 1.0); t += a * v * v; w += a; a *= 0.5; n *= 2; } return t / w; }
  // Distance to the border between scattered cells, and a number per cell.
  vec2 cells(vec2 uv, ivec2 n, int s){ vec2 p = uv * vec2(n); ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
    float a = 9.0, b = 9.0, id = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 o = ivec2(x, y); ivec2 c = wrap(i + o, n);
      float d = length(vec2(o) + vec2(hash(c, s), hash(c, s + 1)) - f);
      if (d < a) { b = a; a = d; id = hash(c, s + 2); } else if (d < b) b = d; }
    return vec2(b - a, id); }
  // Uneven courses of cut stone: distance to the joint, and a number per stone.
  vec2 courses(vec2 uv, int rows, int cols, float wob, int s){
    vec2 q = uv + (vec2(fbm(uv, 6, 3, s), fbm(uv, 6, 3, s + 50)) - 0.5) * wob;
    float y = q.y * float(rows); int row = int(floor(y)); int wr = ((row % rows) + rows) % rows;
    float x = q.x * float(cols) + hash(ivec2(wr, 3), s) ;
    int c = int(floor(x)); float left = float(c), right = left + 1.0;
    left += (hash(ivec2(((c % cols) + cols) % cols, wr), s + 1) - 0.5) * 0.5;
    right += (hash(ivec2((((c + 1) % cols) + cols) % cols, wr), s + 1) - 0.5) * 0.5;
    if (x < left) { c -= 1; right = left; left = float(c) + (hash(ivec2(((c % cols) + cols) % cols, wr), s + 1) - 0.5) * 0.5; }
    else if (x > right) { c += 1; left = right; right = float(c) + 1.0 + (hash(ivec2((((c + 1) % cols) + cols) % cols, wr), s + 1) - 0.5) * 0.5; }
    float dx = min(x - left, right - x) * float(rows) / float(cols), dy = min(fract(y), 1.0 - fract(y));
    float corner = length(max(vec2(0.16) - vec2(dx, dy), 0.0));
    return vec2(min(min(dx, dy), 0.16 - corner), hash(ivec2(((c % cols) + cols) % cols, wr), s + 2)); }
`;

/** Each writes height, colour and roughness for a point of the tile. */
const RECIPES = {
  rock: `void surf(vec2 uv, out float h, out vec3 c, out float r){
    vec2 w = uv + (vec2(fbm(uv, 3, 4, 1), fbm(uv, 3, 4, 2)) - 0.5) * 0.22;
    float big = fbm(w, 3, 7, 10), ledge = ridge(vec2(w.x, w.y * 2.0), 3, 5, 20), fine = fbm(uv, 24, 5, 30);
    float layers = fbm(vec2(w.x, w.y * 5.0), 2, 5, 33);
    vec2 sh = cells(w + (vec2(fbm(uv, 9, 4, 41), fbm(uv, 9, 4, 42)) - 0.5) * 0.12, ivec2(3, 5), 40);
    float split = (1.0 - smoothstep(0.0, 0.05, sh.x)) * smoothstep(0.48, 0.66, fbm(uv, 4, 4, 44)); big += (sh.y - 0.5) * 0.14 * smoothstep(0.0, 0.3, sh.x);
    h = big * 0.62 + ledge * 0.16 + layers * 0.22 + fine * 0.22 - split * 0.13;
    float tone = fbm(uv, 5, 5, 50), dust = fbm(uv, 40, 3, 55);
    c = mix(vec3(0.085, 0.080, 0.074), vec3(0.235, 0.222, 0.200), smoothstep(0.28, 0.75, h * 0.75 + tone * 0.35));
    c = mix(c, vec3(0.150, 0.118, 0.085), smoothstep(0.55, 0.75, fbm(uv, 4, 5, 60)) * 0.55);
    c = mix(c, vec3(0.30, 0.30, 0.26), smoothstep(0.63, 0.72, fbm(uv, 9, 5, 70)) * 0.4);
    c *= (0.78 + dust * 0.44) * (1.0 - split * 0.55);
    r = 0.80 + fine * 0.2; }`,
  brick: `void surf(vec2 uv, out float h, out vec3 c, out float r){
    vec2 b = courses(uv, 6, 4, 0.018, 3);
    float fine = fbm(uv, 24, 5, 30), pit = fbm(uv, 12, 5, 34);
    float chip = smoothstep(0.52, 0.78, fbm(uv, 14, 4, 36)) * 0.10;
    float body = smoothstep(0.012, 0.085 + chip, b.x - chip * 0.6);
    h = body * (0.50 + b.y * 0.15) + pit * 0.20 * body + fine * 0.15;
    vec3 stone = mix(vec3(0.115, 0.108, 0.100), vec3(0.225, 0.210, 0.188), b.y);
    stone = mix(stone, vec3(0.165, 0.128, 0.095), step(0.8, fract(b.y * 7.3)) * 0.5);
    stone *= 0.62 + pit * 0.72;
    c = mix(vec3(0.052, 0.047, 0.041) * (0.7 + fine * 0.7), stone, body);
    c = mix(c, vec3(0.035, 0.033, 0.031), smoothstep(0.5, 0.75, fbm(uv, 3, 5, 80)) * 0.6);
    r = 0.72 + fine * 0.25; }`,
  path: `void surf(vec2 uv, out float h, out vec3 c, out float r){
    vec2 b = courses(uv, 5, 4, 0.05, 11);
    float fine = fbm(uv, 26, 5, 31), worn = fbm(uv, 7, 5, 35), dirt = fbm(uv, 4, 6, 37);
    float body = smoothstep(0.02, 0.12, b.x - (worn - 0.5) * 0.09);
    float buried = smoothstep(0.50, 0.68, dirt);
    h = max(body * (0.38 + b.y * 0.22 + worn * 0.14), buried * 0.55 * dirt + 0.12) + fine * 0.11;
    vec3 stone = mix(vec3(0.105, 0.100, 0.094), vec3(0.205, 0.194, 0.176), b.y) * (0.6 + worn * 0.75);
    vec3 mud = mix(vec3(0.048, 0.038, 0.028), vec3(0.095, 0.076, 0.055), fine);
    c = mix(mud, stone, body * (1.0 - buried * 0.85));
    r = mix(0.88, 0.62 + fine * 0.2, body); }`,
  ground: `void surf(vec2 uv, out float h, out vec3 c, out float r){
    float lump = fbm(uv, 6, 6, 5), fine = fbm(uv, 40, 4, 15);
    vec2 leaf = cells(uv + (vec2(fbm(uv, 12, 2, 7), fbm(uv, 12, 2, 8)) - 0.5) * 0.05, ivec2(34, 26), 90);
    float litter = smoothstep(0.03, 0.2, leaf.x) * step(0.62, leaf.y) * smoothstep(0.42, 0.6, fbm(uv, 5, 4, 95));
    vec2 peb = cells(uv, ivec2(46), 120); float pebble = smoothstep(0.25, 0.5, peb.x) * step(0.8, peb.y);
    h = lump * 0.6 + fine * 0.2 + litter * 0.11 + pebble * 0.16;
    c = mix(vec3(0.036, 0.029, 0.021), vec3(0.088, 0.072, 0.050), lump * 0.7 + fine * 0.4);
    c = mix(c, vec3(0.040, 0.050, 0.022), smoothstep(0.46, 0.66, fbm(uv, 7, 5, 130)) * 0.75);
    c = mix(c, mix(vec3(0.105, 0.062, 0.030), vec3(0.072, 0.058, 0.036), fract(leaf.y * 9.0)), litter * 0.75);
    c = mix(c, vec3(0.13, 0.125, 0.115), pebble * 0.7);
    r = 0.93 - litter * 0.12; }`,
} as const;

function bakeOne(renderer: THREE.WebGLRenderer, recipe: string, depth: number): Surface {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const camera = new THREE.Camera();
  const pass = (main: string, raw: THREE.Texture | null, paint: boolean) => {
    const target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: raw ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      generateMipmaps: !!raw, depthBuffer: false, anisotropy: 8, type: raw ? THREE.UnsignedByteType : THREE.HalfFloatType,
    });
    const m = new THREE.ShaderMaterial({
      uniforms: { raw: { value: raw } }, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: paint ? `${COMMON}uniform sampler2D raw;\n${recipe}\nvoid main(){ float h, r; vec3 c; surf(vUv, h, c, r);${main} }` : `varying vec2 vUv; uniform sampler2D raw; void main(){${main} }`,
    });
    quad.material = m;
    renderer.setRenderTarget(target);
    renderer.render(quad, camera);
    renderer.setRenderTarget(null);
    m.dispose();
    return target;
  };
  const first = pass('gl_FragColor = vec4(c, h);', null, true);
  const raw = first.texture;
  // Colours are stored as square roots, which keeps the dark tones smooth.
  const color = pass('gl_FragColor = clamp(texture2D(raw, vUv), 0.0, 1.0); gl_FragColor.rgb = sqrt(gl_FragColor.rgb);', raw, false).texture;
  const relief = pass(`
    float e = 1.0 / ${SIZE}.0, wide = 0.0;
    h = texture2D(raw, vUv).a;
    float hx = texture2D(raw, vUv + vec2(e, 0.0)).a, hy = texture2D(raw, vUv + vec2(0.0, e)).a;
    for (int i = 0; i < 8; i++) { float a = float(i) * 0.785; wide += texture2D(raw, vUv + vec2(cos(a), sin(a)) * 0.009).a / 8.0; }
    vec3 n = normalize(vec3((h - hx) * ${(depth * SIZE / 1024).toFixed(1)}, (h - hy) * ${(depth * SIZE / 1024).toFixed(1)}, 1.0));
    gl_FragColor = vec4(n.xy * 0.5 + 0.5, r, clamp(1.0 + (h - wide) * 5.0, 0.15, 1.0));`, raw, true).texture;
  first.dispose();
  return { color, relief };
}

export type Surfaces = Record<keyof typeof RECIPES, Surface>;
export function bakeSurfaces(renderer: THREE.WebGLRenderer): Surfaces {
  const depth = { rock: 40, brick: 58, path: 56, ground: 40 };
  return Object.fromEntries(Object.entries(RECIPES).map(([k, r]) => [k, bakeOne(renderer, r, depth[k as keyof typeof RECIPES])])) as Surfaces;
}

import * as THREE from 'three';
import { cells, fbm, noise } from './noise';

/** Shared clock and mist settings, used by several shaders. */
export const uniforms = {
  time: { value: 0 },
  mistLow: { value: new THREE.Color(0x141a55) },
  mistHigh: { value: new THREE.Color(0x3a1b63) },
};

/**
 * Replaces the standard fog: distance haze plus a sea of mist that fills the
 * abyss. Must run before any material is compiled.
 */
export function installMist() {
  const c = THREE.ShaderChunk as Record<string, string>;
  c.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogWorld;\n#endif';
  c.fog_vertex = '#ifdef USE_FOG\n vFogDepth = -mvPosition.z;\n vFogWorld = (inverse(viewMatrix) * mvPosition).xyz;\n#endif';
  c.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorld;
    uniform float fogNear; uniform float fogFar;
  #endif`;
  c.fog_fragment = `#ifdef USE_FOG
    float haze = 1.0 - exp(-pow(vFogDepth / fogFar, 1.35) * 1.9);
    // The mist lies relative to the camera, so it follows the climb.
    float deep = smoothstep(5.0, 24.0, cameraPosition.y - vFogWorld.y) * smoothstep(2.0, 22.0, vFogDepth);
    vec3 mist = mix(fogColor, vec3(0.012, 0.028, 0.13), deep);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mist, clamp(max(haze, deep * 0.97), 0.0, 1.0));
  #endif`;
}

const SIZE = 512;

/** Packs shade, cavity and a normal into one seamless texture. */
function surface(height: (u: number, v: number) => number, shade: (u: number, v: number, h: number) => number, depth: number) {
  const h = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) h[y * SIZE + x] = height(x / SIZE, y / SIZE);
  const data = new Uint8Array(SIZE * SIZE * 4);
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * depth;
      const ny = (at(x, y - 1) - at(x, y + 1)) * depth;
      const l = Math.hypot(nx, ny, 1);
      const i = (y * SIZE + x) * 4;
      const c = at(x, y);
      data[i] = Math.max(0, Math.min(255, shade(x / SIZE, y / SIZE, c) * 255));
      data[i + 1] = Math.max(0, Math.min(255, c * 255));
      data[i + 2] = (nx / l) * 127 + 128;
      data[i + 3] = (ny / l) * 127 + 128;
    }
  const t = new THREE.DataTexture(data, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function rockTexture() {
  return surface(
    (u, v) => {
      const warp = fbm(u * 4, v * 4, 1, 3, 4) * 0.7;
      const [a, b] = cells(u * 5 + warp, v * 7 + warp, 1000);
      const [c, d] = cells(u * 8, v * 8, 8);
      const crack = smooth(0, 0.16, d - c);
      const edge = Math.min(Math.min(u, 1 - u), Math.min(v, 1 - v)) * 8;
      const big = smooth(0, 0.3, b - a) * Math.min(1, edge) + (1 - Math.min(1, edge));
      return 0.2 + fbm(u * 6, v * 6, 4, 6, 6) * 0.5 + crack * 0.16 + big * 0.14;
    },
    (u, v, h) => 0.35 + h * 0.55 + (fbm(u * 3, v * 3, 9, 3, 3) - 0.5) * 0.3,
    9,
  );
}
function brickTexture() {
  const brick = (u: number, v: number) => {
    const wob = (fbm(u * 8, v * 8, 2, 3, 8) - 0.5) * 0.1;
    const row = Math.floor(v * 7);
    const x = u * 4 + (row % 2) * 0.5 + (row === 6 ? 0.25 : 0) + wob;
    const col = ((Math.floor(x) % 4) + 4) % 4;
    const fx = x - Math.floor(x);
    const fy = v * 7 - row + wob * 0.6;
    const gap = Math.min(Math.min(fx, 1 - fx) * 1.7, Math.min(fy, 1 - fy));
    return { gap, tone: noise(col * 7 + 0.5, row * 3 + 0.5, 2) };
  };
  return surface(
    (u, v) => {
      const { gap, tone } = brick(u, v);
      return smooth(0.02, 0.16, gap) * (0.52 + tone * 0.16) + fbm(u * 10, v * 10, 6, 5, 10) * 0.26;
    },
    (u, v, h) => 0.22 + h * 0.45 + brick(u, v).tone * 0.25,
    10,
  );
}
function slabTexture() {
  const slab = (u: number, v: number) => cells(u * 5 + (fbm(u * 6, v * 6, 3, 2, 6) - 0.5) * 0.35, v * 5, 5);
  return surface(
    (u, v) => {
      const [a, b, id] = slab(u, v);
      return smooth(0.02, 0.14, b - a) * (0.5 + id * 0.2) + fbm(u * 12, v * 12, 8, 4, 12) * 0.22;
    },
    (u, v, h) => 0.25 + h * 0.45 + slab(u, v)[2] * 0.22,
    8,
  );
}
function mossTexture() {
  return surface(
    (u, v) => fbm(u * 24, v * 24, 1, 3, 24) * 0.6 + fbm(u * 5, v * 5, 2, 3, 5) * 0.4,
    (u, v, h) => 0.3 + h * 0.6 + (fbm(u * 4, v * 4, 5, 3, 4) - 0.5) * 0.35,
    6,
  );
}

export interface StoneMaterials {
  rock: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  path: THREE.MeshStandardMaterial;
}

/** Stone that is textured by world position, with moss on top. */
export function stoneMaterials(): StoneMaterials {
  const moss = mossTexture();
  const make = (base: THREE.Texture, tint: number, mossiness: number, scale: number) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    m.customProgramCacheKey = () => 'stone';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        baseTex: { value: base }, mossTex: { value: moss }, tint: { value: new THREE.Color(tint) },
        mossiness: { value: mossiness }, texScale: { value: scale },
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPos;\nvarying vec3 vNor;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvNor = mat3(modelMatrix) * objectNormal;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vPos; varying vec3 vNor;
          uniform sampler2D baseTex; uniform sampler2D mossTex;
          uniform vec3 tint; uniform float mossiness; uniform float texScale;
          vec4 triplanar(sampler2D t, vec3 p, vec3 n, vec3 w, out vec3 bump) {
            vec4 x = texture2D(t, p.zy); vec4 y = texture2D(t, p.xz); vec4 z = texture2D(t, p.xy);
            vec2 bx = x.ba * 2.0 - 1.0, by = y.ba * 2.0 - 1.0, bz = z.ba * 2.0 - 1.0;
            bump = vec3(0.0, bx.y, bx.x) * w.x + vec3(by.x, 0.0, by.y) * w.y + vec3(bz.x, bz.y, 0.0) * w.z;
            return x * w.x + y * w.y + z * w.z;
          }`)
        .replace('#include <map_fragment>', `
          vec3 wn = normalize(vNor);
          vec3 tw = pow(abs(wn), vec3(5.0)); tw /= tw.x + tw.y + tw.z;
          vec3 bumpA, bumpB;
          vec4 st = triplanar(baseTex, vPos * texScale, wn, tw, bumpA);
          vec4 ms = triplanar(mossTex, vPos * 0.42, wn, tw, bumpB);
          float wide = texture2D(mossTex, (vPos.xz + vPos.yy * vec2(0.7, 0.4)) * 0.045).g;
          float patchy = ms.g * 0.9 + (0.5 - st.g) * 0.7 + (wide - 0.47) * 2.2;
          float mossy = smoothstep(0.42, 0.72, wn.y * 0.62 + patchy * 0.72 - (1.0 - mossiness) * 0.75);
          vec3 stoneCol = tint * (0.12 + st.r * st.r * 2.1);
          vec3 mossCol = mix(vec3(0.014, 0.060, 0.050), vec3(0.085, 0.30, 0.19), ms.r * (0.55 + wide * 0.9));
          diffuseColor.rgb *= mix(stoneCol, mossCol, mossy);`)
        .replace('#include <roughnessmap_fragment>', `
          float roughnessFactor = mix(mix(0.95, 0.55, st.g), 0.98, mossy);`)
        .replace('#include <normal_fragment_maps>', `
          vec3 bumped = normalize(wn + mix(bumpA, bumpB * 0.8, mossy) * 0.95);
          normal = normalize((viewMatrix * vec4(bumped, 0.0)).xyz);`);
    };
    return m;
  };
  return {
    rock: make(rockTexture(), 0x4c5468, 1.0, 0.36),
    brick: make(brickTexture(), 0x625f70, 0.4, 0.5),
    path: make(slabTexture(), 0x5c5f70, 0.55, 0.5),
  };
}

/** Adds a soft moonlit edge, so dark figures stand out at night. */
export function rimLight<T extends THREE.MeshStandardMaterial>(m: T, color: number, strength: number): T {
  const rim = new THREE.Color(color).multiplyScalar(strength);
  m.customProgramCacheKey = () => 'rim';
  m.onBeforeCompile = (s) => {
    s.uniforms.rim = { value: rim };
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rim;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        totalEmissiveRadiance += rim * edge * (0.45 + 0.55 * saturate(dot(normal, up) + 0.3));`);
  };
  return m;
}

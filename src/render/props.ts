import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm } from './noise';
import { rimLight, uniforms, type StoneMaterials } from './materials';

export interface PropMaterials {
  stone: StoneMaterials;
  cap: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
}

export function propMaterials(stone: StoneMaterials): PropMaterials {
  return {
    stone,
    cap: rimLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }), 0xb27dff, 0.4),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    iron: rimLight(new THREE.MeshStandardMaterial({ color: 0x4a4d5c, roughness: 0.42, metalness: 0.75 }), 0x8aa4ff, 0.35),
    leaf: rimLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), 0x6fd8ff, 0.12),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
}

/** Give a geometry one flat colour, ready for merging. */
export function dye(g: THREE.BufferGeometry, color: number, boost = 1) {
  const flat = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color).multiplyScalar(boost);
  const n = flat.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(a, 3));
  flat.deleteAttribute('uv');
  return flat;
}
export const merge = (list: THREE.BufferGeometry[]) => mergeGeometries(list)!;
export function solid(g: THREE.BufferGeometry, m: THREE.Material) {
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The red, white-spotted cap with pale gills, as one coloured geometry. */
export function capShape(r: number, high: number, rand: () => number, opts: { flat?: boolean; rotten?: boolean } = {}) {
  const parts: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const square = (a: number) => (opts.flat ? Math.pow(Math.pow(Math.abs(Math.cos(a)), 5) + Math.pow(Math.abs(Math.sin(a)), 5), -0.2) : 1);
  const segs = 40;
  // Outline from the middle of the top to the rim and back under to the stem.
  const top = opts.flat
    ? [[0, 0], [0.5, 0], [0.86, -0.01], [0.97, -0.06], [1.03, -0.16], [1.02, -0.27], [0.96, -0.32]]
    : [[0, 1], [0.2, 0.97], [0.42, 0.86], [0.62, 0.68], [0.8, 0.44], [0.93, 0.18], [1.0, -0.02], [0.99, -0.12], [0.94, -0.13]];
  const under = opts.flat ? [[0.96, -0.32], [0.6, -0.36], [0.2, -0.62]] : [[0.94, -0.13], [0.6, 0.02], [0.24, 0.02]];
  const lathe = (line: number[][], color: (a: number, k: number) => THREE.Color) => {
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      line.forEach(([x, y], j) => {
        const wob = opts.flat ? 1 : 1 + (fbm(Math.cos(a) * 1.5 + r, Math.sin(a) * 1.5, high, 2) - 0.5) * 0.18;
        const k = x * r * square(a) * wob;
        pos.push(Math.sin(a) * k, y * high - (opts.flat ? 0 : x * x * high * 0.05), Math.cos(a) * k);
        const c = color(a, j / (line.length - 1));
        col.push(c.r, c.g, c.b);
      });
    }
    const n = line.length;
    for (let i = 0; i < segs; i++) for (let j = 0; j < n - 1; j++) {
      const p = i * n + j, q = p + n;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g.toNonIndexed();
  };
  const red = new THREE.Color(opts.rotten ? 0x3c2a3a : 0x8c1430), dark = new THREE.Color(opts.rotten ? 0x1f1722 : 0x3b0722);
  parts.push(lathe(top, (a, k) => red.clone().lerp(dark, Math.min(1, k * 0.75 + (fbm(Math.cos(a) * 3, Math.sin(a) * 3, k * 4, 3) - 0.5) * 0.7))));
  const gill = new THREE.Color(opts.rotten ? 0x4b3d52 : 0x8d6bb0), gap = new THREE.Color(0x2a1740);
  parts.push(lathe(under, (a, k) => gill.clone().lerp(gap, (Math.sin(a * 36) > 0 ? 0.6 : 0) + k * 0.35)));
  // Spots sit on the skin of the cap.
  const spots = opts.rotten ? 5 : Math.round(16 + r * 4);
  for (let i = 0; i < spots; i++) {
    const a = i * 2.399 + rand() * 0.6;
    const k = Math.sqrt((i + 0.6) / spots) * 0.93;
    let y = 0;
    for (let j = 1; j < top.length; j++) if (k <= top[j][0]) {
      const t = (k - top[j - 1][0]) / (top[j][0] - top[j - 1][0]);
      y = top[j - 1][1] + (top[j][1] - top[j - 1][1]) * t;
      break;
    }
    const size = r * (0.045 + rand() * 0.07);
    const g = new THREE.SphereGeometry(size, 9, 5).scale(1, 0.3, 1);
    g.rotateX(opts.flat ? 0 : k * 1.05).rotateY(a);
    g.translate(Math.sin(a) * k * r * (opts.flat ? 0.88 : 1), y * high - (opts.flat ? 0 : k * k * high * 0.05), Math.cos(a) * k * r * (opts.flat ? 0.88 : 1));
    parts.push(dye(g, opts.rotten ? 0x6d6272 : 0xe9d7ee));
  }
  return { cap: merge(parts), glow };
}

/** A round stone house under a mushroom roof, with lit windows. */
export function mushroomTower(m: PropMaterials, rand: () => number, high: number, r: number) {
  const g = new THREE.Group();
  const rows = 9, segs = 22;
  const wall = new THREE.CylinderGeometry(r * 0.88, r * 1.12, high, segs, rows, true).toNonIndexed();
  const p = wall.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + (fbm(x * 2.2 + high, y * 2.2, z * 2.2, 2) - 0.5) * 0.16;
    p.setXYZ(i, x * k, y + high / 2 - 0.15, z * k);
  }
  wall.computeVertexNormals();
  wall.deleteAttribute('uv');
  wall.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(0.95), 3));
  g.add(solid(wall, m.stone.brick));

  const roof = capShape(r * 1.95, r * 1.15, rand);
  const cap = solid(roof.cap, m.cap);
  cap.position.y = high + r * 0.05;
  cap.rotation.set((rand() - 0.5) * 0.16, rand() * 6, (rand() - 0.5) * 0.16);
  g.add(cap);

  const wood: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = [], stone: THREE.BufferGeometry[] = [];
  const at = (geo: THREE.BufferGeometry, a: number, y: number, out: number) =>
    geo.translate(0, y, r * (1.1 - (y / high) * 0.24) * 0.985 + out).rotateY(a);
  const door = rand() * 6.3;
  wood.push(dye(at(new THREE.BoxGeometry(0.62, 1.25, 0.12), door, 0.62, 0), 0x2c1d17));
  for (let i = -1; i <= 1; i++) wood.push(dye(at(new THREE.BoxGeometry(0.03, 1.2, 0.03).translate(i * 0.17, 0, 0), door, 0.62, 0.06), 0x0e0806));
  for (let i = 0; i < 9; i++) {
    const t = (i / 8) * Math.PI;
    stone.push(at(new THREE.BoxGeometry(0.19, 0.17, 0.24).translate(Math.cos(t) * 0.42, Math.sin(t) * 0.42 + 0.58, 0), door, 0.62, 0));
  }
  const count = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < count; i++) {
    const a = door + 1.1 + (i / count) * 5 + rand() * 0.4;
    const y = high * (0.42 + rand() * 0.38);
    light.push(dye(at(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 12, 1).rotateX(Math.PI / 2).scale(1, 1.5, 1), a, y, 0.03), 0xff9a4a, 2.1));
    wood.push(dye(at(new THREE.BoxGeometry(0.03, 0.52, 0.04), a, y, 0.07), 0x120b08), dye(at(new THREE.BoxGeometry(0.36, 0.03, 0.04), a, y, 0.07), 0x120b08));
    for (let j = 0; j < 8; j++) {
      const t = (j / 8) * Math.PI * 2;
      stone.push(at(new THREE.BoxGeometry(0.13, 0.13, 0.17).rotateZ(t).translate(Math.cos(t) * 0.24, Math.sin(t) * 0.33, 0), a, y, 0));
    }
  }
  g.add(solid(merge(wood), m.wood), new THREE.Mesh(merge(light), m.glow));
  const s = merge(stone.map((x) => { const f = x.toNonIndexed(); f.deleteAttribute('uv'); return f; }));
  s.setAttribute('color', new THREE.BufferAttribute(new Float32Array(s.getAttribute('position').count * 3).fill(1.15), 3));
  g.add(solid(s, m.stone.brick));
  return g;
}

/** A giant mushroom whose flat cap fills one sector. */
export function capPlatform(m: PropMaterials, rand: () => number, rotten: boolean) {
  const g = new THREE.Group();
  const shape = capShape(1.0, 1.05, rand, { flat: true, rotten });
  g.add(solid(shape.cap, m.cap));
  const line: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    line.push(new THREE.Vector2(0.24 + t * t * 0.55 + Math.sin(t * 9) * 0.03, -0.55 - t * 22));
  }
  const stem = new THREE.LatheGeometry(line.reverse(), 12);
  const p = stem.getAttribute('position');
  const bend = rand() * 6;
  for (let i = 0; i < p.count; i++) {
    const d = Math.max(0, -p.getY(i) - 0.6);
    p.setX(i, p.getX(i) + Math.sin(d * 0.16) * Math.sin(bend) * 1.2);
    p.setZ(i, p.getZ(i) + Math.sin(d * 0.16) * Math.cos(bend) * 1.2);
  }
  stem.computeVertexNormals();
  g.add(solid(dye(stem, rotten ? 0x3a3344 : 0x8f86a8), m.cap));
  // A frill under the cap.
  g.add(solid(dye(new THREE.CylinderGeometry(0.27, 0.42, 0.22, 14, 1, true).translate(0, -1.0, 0), rotten ? 0x4a3f52 : 0xb7a6cc), m.cap));
  return g;
}

/** An iron brazier; the flame is added by the fire effect. */
export function brazier(m: PropMaterials) {
  const g = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.3, 0.17, 0.2, 10, 1, true).translate(0, 0.62, 0),
    new THREE.TorusGeometry(0.3, 0.022, 6, 18).rotateX(Math.PI / 2).translate(0, 0.72, 0),
    new THREE.CylinderGeometry(0.17, 0.1, 0.05, 10).translate(0, 0.52, 0),
  ];
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.CylinderGeometry(0.018, 0.024, 0.75, 6).rotateX(0.42).translate(0, 0.35, 0.16).rotateY((i / 3) * Math.PI * 2);
    parts.push(leg);
  }
  for (let i = 0; i < 8; i++) parts.push(new THREE.ConeGeometry(0.02, 0.12, 4).translate(0, 0.78, 0.3).rotateY((i / 8) * Math.PI * 2));
  g.add(solid(merge(parts.map((p) => { const f = p.index ? p.toNonIndexed() : p; f.deleteAttribute('uv'); return f; })), m.iron));
  const logs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) logs.push(dye(new THREE.CylinderGeometry(0.035, 0.04, 0.4, 6).rotateX(1.2).translate(0, 0.72, 0.06).rotateY(i * 1.3), 0x1a100c));
  g.add(solid(merge(logs), m.wood));
  return g;
}

/** A stack of crossed, camera-facing flame sheets. */
export function flame(size = 1) {
  const material = new THREE.ShaderMaterial({
    uniforms: { time: uniforms.time, power: { value: 1 }, seed: { value: Math.random() * 20 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; uniform float power;
      void main(){ vUv = uv; vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec2 s = vec2(${(0.95 * size).toFixed(2)}, ${(1.35 * size).toFixed(2)}) * power;
        gl_Position = projectionMatrix * vec4(c.xyz + vec3(1.0, 0.0, 0.0) * position.x * s.x + up * (position.y + 0.5) * s.y, 1.0); }`,
    fragmentShader: `varying vec2 vUv; uniform float time; uniform float power; uniform float seed;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
        float t = time * 1.9 + seed;
        float w = n(vec2(p.x * 2.5, p.y * 2.6 - t)) * 0.6 + n(vec2(p.x * 6.0, p.y * 5.0 - t * 1.8)) * 0.4;
        p.x += (w - 0.5) * p.y * 1.1;
        float body = 1.0 - abs(p.x) / (0.52 * pow(max(0.0, 1.0 - p.y), 0.7) * (0.35 + smoothstep(0.0, 0.16, p.y) * 0.65) + 0.001);
        float f = clamp(body * 1.4 - p.y * 0.7 * w, 0.0, 1.0) * smoothstep(0.0, 0.07, p.y);
        vec3 c = mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.48, 0.10), smoothstep(0.1, 0.5, f));
        c = mix(c, vec3(1.0, 0.86, 0.5), smoothstep(0.45, 0.95, f));
        gl_FragColor = vec4(c * f * 1.55 * power, 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.frustumCulled = false;
  return mesh;
}

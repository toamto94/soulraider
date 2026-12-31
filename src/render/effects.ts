import * as THREE from 'three';
import { random } from './noise';
import { uniforms } from './materials';

const MAX = 700;

/** One pool for all short-lived sparks, dust and spores. */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private size = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private span = new Float32Array(MAX);
  private fall = new Float32Array(MAX);
  private next = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { scale: { value: 800 } },
      vertexShader: `attribute vec4 tint; attribute float size; varying vec4 vC; uniform float scale;
        void main(){ vC = tint; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = size * scale / max(0.3, -p.z); }`,
      fragmentShader: `varying vec4 vC; void main(){ float d = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0); d = d * d * (3.0 - 2.0 * d);
        gl_FragColor = vec4(vC.rgb * d, vC.a * d); }`,
    }));
    this.points.frustumCulled = false;
  }

  /** `solid` is how much a particle covers what is behind it: 0 for light, 1 for dust. */
  burst(x: number, y: number, z: number, n: number, o: { color: number; bright?: number; solid?: number; size: number; speed: number; up?: number; life: number; fall?: number; spread?: number }) {
    const c = new THREE.Color(o.color).multiplyScalar(o.bright ?? 1);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % MAX;
      const a = Math.random() * 6.283, e = Math.random() * 2 - 1, s = Math.random() * o.speed, r = o.spread ?? 0;
      const h = Math.sqrt(1 - e * e);
      this.pos.set([x + Math.cos(a) * r * Math.random(), y + e * r * 0.5, z + Math.sin(a) * r * Math.random()], i * 3);
      this.vel.set([Math.cos(a) * h * s, e * s + (o.up ?? 0), Math.sin(a) * h * s], i * 3);
      this.col.set([c.r, c.g, c.b, o.solid ?? 0], i * 4);
      this.size[i] = o.size * (0.5 + Math.random());
      this.life[i] = this.span[i] = o.life * (0.6 + Math.random() * 0.7);
      this.fall[i] = o.fall ?? 0;
    }
  }

  update(dt: number) {
    const drag = Math.exp(-dt * 2.2);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) { this.size[i] = 0; continue; }
      const before = this.life[i] / this.span[i];
      this.life[i] -= dt;
      const after = Math.max(0, this.life[i] / this.span[i]);
      const k = before > 0 ? after / before : 0;
      for (let c = 0; c < 4; c++) this.col[i * 4 + c] *= k;
      this.vel[i * 3 + 1] -= this.fall[i] * dt;
      for (let c = 0; c < 3; c++) {
        this.vel[i * 3 + c] *= drag;
        this.pos[i * 3 + c] += this.vel[i * 3 + c] * dt;
      }
    }
    for (const n of ['position', 'tint', 'size']) this.points.geometry.getAttribute(n).needsUpdate = true;
  }
}

/** Glowing spores that drift around the camera wherever it goes. */
export function spores() {
  const n = 420;
  const r = random(3);
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos.set([r() * 30, r() * 16, r() * 30], i * 3);
    seed[i] = r();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { time: uniforms.time, scale: { value: 800 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float seed; varying vec3 vC; uniform float time; uniform float scale;
      void main(){ vec3 q = position + vec3(sin(time * 0.3 + seed * 40.0) * 1.2 - time * 0.25, time * (0.1 + seed * 0.16), cos(time * 0.23 + seed * 60.0) * 1.2);
        vec3 box = vec3(30.0, 16.0, 30.0);
        q = mod(q - cameraPosition + box * 0.5, box) - box * 0.5;
        float edge = 1.0 - smoothstep(9.0, 15.0, length(q.xz));
        vec4 v = viewMatrix * vec4(q + cameraPosition, 1.0);
        float blink = 0.5 + 0.5 * sin(time * (0.8 + seed) + seed * 90.0);
        vC = mix(vec3(0.25, 0.9, 0.85), vec3(0.85, 0.35, 1.0), step(0.55, seed)) * edge * (0.25 + blink * 0.9) * smoothstep(0.4, 1.8, -v.z);
        gl_Position = projectionMatrix * v; gl_PointSize = (0.022 + seed * 0.028) * scale / max(0.4, -v.z); }`,
    fragmentShader: 'varying vec3 vC; void main(){ float d = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0); gl_FragColor = vec4(vC * (pow(d, 2.0) + pow(d, 8.0) * 2.5), 1.0); }',
  }));
  p.frustumCulled = false;
  return p;
}

/** Slow banks of mist lying in the abyss. */
export function mistSea() {
  const m = new THREE.ShaderMaterial({
    uniforms: { time: uniforms.time }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vW; uniform float time;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n(p); p = p * 2.1 + 3.0; a *= 0.5; } return s; }
      void main(){ vec2 p = vW.xz * 0.035; float f = fbm(p + vec2(time * 0.02, 0.0) + fbm(p * 1.7 - time * 0.015));
        float d = distance(vW.xz, cameraPosition.xz);
        float a = smoothstep(0.32, 0.78, f) * smoothstep(5.0, 26.0, d) * (1.0 - smoothstep(170.0, 330.0, d)) * 0.62;
        gl_FragColor = vec4(mix(vec3(0.045, 0.06, 0.30), vec3(0.20, 0.12, 0.52), f), a); }`,
  });
  const g = new THREE.Group();
  for (const y of [-9, -14, -20]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), m);
    p.position.y = y;
    p.renderOrder = 2;
    g.add(p);
  }
  return g;
}

/** The curtain of mist that ends the level. */
export function mistGate(w: number, h: number) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), new THREE.ShaderMaterial({
    uniforms: { time: uniforms.time }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float time;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){ vec2 p = vUv * vec2(3.0, 5.0); float t = time * 0.35;
        float f = n(p + vec2(0.0, -t)) * 0.5 + n(p * 2.3 + vec2(t, -t * 1.6)) * 0.3 + n(p * 5.0 - vec2(t, t * 2.0)) * 0.2;
        gl_FragColor = vec4(mix(vec3(0.35, 0.2, 0.9), vec3(0.9, 0.85, 1.35), f) * (0.5 + f), 0.55 + f * 0.45); }`,
  }));
}

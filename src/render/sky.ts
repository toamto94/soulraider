import * as THREE from 'three';
import { fbm, noise, random } from './noise';
import { uniforms } from './materials';
import { mushroomTower, type PropMaterials } from './props';

const NEBULA = `
  float h(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
  void main(){
    vec3 d = normalize(vDir);
    float w = fbm(d * 2.2 + 3.0);
    float a = fbm(d * 3.1 + w * 1.9);
    float b = fbm(d * 5.2 - w * 1.6 + 11.0);
    // A bright band across the sky, like the arm of a galaxy.
    float band = exp(-pow(dot(d, normalize(vec3(0.55, 0.62, -0.52))) * 2.2 + (w - 0.5) * 1.1, 2.0));
    vec3 deep = vec3(0.018, 0.010, 0.060);
    vec3 violet = vec3(0.21, 0.045, 0.42);
    vec3 pink = vec3(0.62, 0.17, 0.62);
    float cloud = smoothstep(0.32, 0.78, a) * (0.35 + band * 1.1);
    vec3 c = deep + violet * cloud + pink * pow(smoothstep(0.45, 0.85, b), 2.0) * band * 0.95;
    c *= 1.0 - smoothstep(0.5, 0.72, fbm(d * 7.0 + 21.0)) * 0.45 * band; // dust lanes
    float low = 1.0 - smoothstep(-0.02, 0.42, d.y);
    c = mix(c, vec3(0.30, 0.075, 0.50), low * 0.62);
    c = mix(c, vec3(0.055, 0.045, 0.24), smoothstep(0.02, -0.22, d.y));
    gl_FragColor = vec4(c, 1.0);
  }`;

/** Nebula, stars, ranges of misty mountains and far-off mushroom towers. */
export class Sky {
  readonly group = new THREE.Group();
  /** Moves along with the camera, so that it never comes closer. */
  readonly far = new THREE.Group();

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, props: PropMaterials) {
    scene.background = this.bake(renderer);
    this.group.add(this.far);
    this.far.add(this.stars(), ...this.mountains());
    this.islands(props);
  }

  private bake(renderer: THREE.WebGLRenderer) {
    const target = new THREE.WebGLCubeRenderTarget(768, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vDir;${NEBULA}`,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), material);
    const scene = new THREE.Scene();
    scene.add(box);
    new THREE.CubeCamera(0.1, 20, target).update(renderer, scene);
    box.geometry.dispose();
    material.dispose();
    return target.texture;
  }

  private stars() {
    const r = random(5);
    const pos: number[] = [], col: number[] = [], size: number[] = [];
    const axis = new THREE.Vector3(0.55, 0.62, -0.52).normalize();
    const v = new THREE.Vector3();
    while (size.length < 5200) {
      v.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
      if (v.lengthSq() > 1 || v.y < -0.1) continue;
      v.normalize();
      // Denser along the band.
      if (r() > 0.3 + Math.exp(-Math.pow(v.dot(axis) * 2.6, 2)) * 0.7) continue;
      pos.push(v.x * 900, v.y * 900, v.z * 900);
      const warm = r();
      const b = 0.55 + r() * 0.9;
      col.push((warm > 0.6 ? 1.25 : 0.85) * b, (warm > 0.6 ? 0.78 : 0.85) * b, (warm > 0.8 ? 0.8 : 1.25) * b);
      size.push(1.1 + Math.pow(r(), 9) * 5.5 + r() * 1.2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { time: uniforms.time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float size; attribute vec3 color; varying vec3 vC; uniform float time;
        void main(){ vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p;
          float tw = 0.72 + 0.28 * sin(time * (1.0 + fract(position.x) * 2.5) + position.y);
          vC = color * tw; gl_PointSize = size * (projectionMatrix[1][1] * 0.75); }`,
      fragmentShader: `varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vC * pow(max(0.0, 1.0 - d), 1.6) * 1.7, 1.0); }`,
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  }

  /** A real height field around the level, lit and hazed once at start. */
  private mountains() {
    const rings = 90, spokes = 512;
    const near = 240, far = 880;
    const pos: number[] = [], idx: number[] = [];
    const height = (x: number, z: number, d: number) => {
      const f = 0.0041;
      const wx = x * f + fbm(x * f * 0.8, z * f * 0.8, 9, 3) * 1.4, wz = z * f + fbm(x * f * 0.8 + 7, z * f * 0.8, 4, 3) * 1.4;
      let h = 0, amp = 0.55, k = 1, prev = 1;
      for (let o = 0; o < 6; o++) {
        const r = 1 - Math.abs(noise(wx * k + o * 9, wz * k, o * 3) * 2 - 1);
        h += r * r * amp * prev;
        prev = 0.35 + r * 0.75;
        amp *= 0.5;
        k *= 2.07;
      }
      const t = (d - near) / (far - near);
      return -165 + Math.pow(h, 1.35) * (105 + t * 300) + t * 45;
    };
    for (let i = 0; i <= rings; i++) {
      const d = near + (far - near) * Math.pow(i / rings, 1.35);
      for (let j = 0; j <= spokes; j++) {
        const a = (j / spokes) * Math.PI * 2;
        const x = Math.sin(a) * d, z = Math.cos(a) * d;
        pos.push(x, height(x, z, d), z);
      }
    }
    const n = spokes + 1;
    for (let i = 0; i < rings; i++) for (let j = 0; j < spokes; j++) {
      const p = i * n + j, q = p + n;
      idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const nor = g.getAttribute('normal');
    const col = new Float32Array(pos.length);
    const moon = new THREE.Vector3(24, 27, -13).normalize();
    const v = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < nor.count; i++) {
      v.fromBufferAttribute(nor, i);
      if (v.y < 0) v.negate();
      const y = pos[i * 3 + 1], d = Math.hypot(pos[i * 3], pos[i * 3 + 2]);
      const lit = Math.max(0, v.dot(moon));
      c.setRGB(0.008, 0.014, 0.075).lerp(new THREE.Color(0.05, 0.13, 0.52), Math.pow(lit, 1.6) * 0.95);
      const haze = Math.min(1, Math.max(0, (d - near) / (far - near)) * 0.62 + Math.max(0, (-20 - y) / 150) * 0.75);
      c.lerp(new THREE.Color(0.075, 0.055, 0.30), haze);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // Slices around the level share the vertices; those out of view are skipped.
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    const slices = 16, out: THREE.Mesh[] = [];
    for (let s = 0; s < slices; s++) {
      const part: number[] = [];
      const box = new THREE.Box3();
      for (let i = 0; i < rings; i++) {
        const at = (i * spokes + (s * spokes) / slices) * 6;
        for (let k = at; k < at + (spokes / slices) * 6; k++) {
          part.push(idx[k]);
          box.expandByPoint(v.fromArray(pos, idx[k] * 3));
        }
      }
      const piece = new THREE.BufferGeometry();
      piece.setAttribute('position', g.getAttribute('position'));
      piece.setAttribute('color', g.getAttribute('color'));
      piece.setIndex(part);
      piece.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      out.push(new THREE.Mesh(piece, mat));
    }
    return out;
  }

  /** Rock needles in the abyss that carry more mushroom towers. */
  private islands(props: PropMaterials) {
    const r = random(11);
    const spots: [number, number, number, number][] = [
      [78, -2, 52, 1.5], [112, 9, 96, 2.1], [66, -10, 118, 1.3], [140, 4, 20, 2.3], [96, 16, 150, 1.9], [54, -14, -6, 1.1], [170, 22, 118, 2.8],
    ];
    for (const [x, y, z, s] of spots) {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const rock = new THREE.CylinderGeometry(6, 13, 70, 44, 70, false);
      const p = rock.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
        const k = 1 + (fbm(px * 0.2 + x, py * 0.11, pz * 0.2 + z, 5) - 0.5) * 1.5;
        p.setXYZ(i, px * k, py - 35 + (py > 34 ? fbm(px * 0.4, pz * 0.4, x, 2) * 1.5 : 0), pz * k);
      }
      rock.computeVertexNormals();
      const col = new Float32Array(p.count * 3).fill(1);
      rock.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.add(new THREE.Mesh(rock, props.stone.rock));
      for (let i = 0; i < 2 + Math.floor(r() * 2); i++) {
        const t = mushroomTower(props, r, 3.2 + r() * 2.5, 1.3 + r() * 0.6);
        const a = r() * 6.3;
        t.position.set(Math.sin(a) * 3.2, 0.2, Math.cos(a) * 3.2);
        g.add(t);
      }
      g.scale.setScalar(s * 0.75);
      this.group.add(g);
    }
  }
}

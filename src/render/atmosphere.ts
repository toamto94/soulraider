import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { MOON, uniforms } from './materials';

const LAMPS = 7;
const VERTEX = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/**
 * Light in the air: moonbeams cut by the shadows of walls, halos around
 * flames, and soft darkness in corners. Worked out at half size, then laid
 * over the picture along the edges of things.
 */
export class Atmosphere extends Pass {
  private half = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private air: THREE.ShaderMaterial;
  private lay: THREE.ShaderMaterial;
  private quad = new FullScreenQuad();

  constructor(private camera: THREE.PerspectiveCamera, private moon: THREE.DirectionalLight, private lights: THREE.PointLight[]) {
    super();
    const at = Array.from({ length: LAMPS }, () => new THREE.Vector3());
    const glow = Array.from({ length: LAMPS }, () => new THREE.Vector3());
    this.air = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        depthTex: { value: null }, shadowTex: { value: null }, shadowMat: { value: new THREE.Matrix4() },
        toView: { value: new THREE.Matrix4() }, toWorld: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() },
        lampAt: { value: at }, lampGlow: { value: glow }, size: { value: new THREE.Vector2() }, zoom: { value: 1 }, time: uniforms.time,
      },
      vertexShader: VERTEX,
      fragmentShader: `
        precision highp sampler2DShadow;
        varying vec2 vUv; uniform sampler2D depthTex; uniform sampler2DShadow shadowTex;
        uniform mat4 shadowMat, toView, toWorld; uniform vec3 eye; uniform vec3 lampAt[${LAMPS}]; uniform vec3 lampGlow[${LAMPS}];
        uniform vec2 size; uniform float zoom; uniform float time;
        vec3 viewAt(vec2 uv){ vec4 p = toView * vec4(vec3(uv, texture2D(depthTex, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
        float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
        void main(){
          vec3 p = viewAt(vUv);
          float far = length(p);
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

          // Corners: how much of the space around this point is blocked.
          float shade = 1.0;
          if (-p.z < 60.0) {
            vec2 px = 1.0 / size;
            vec3 r = viewAt(vUv + vec2(px.x, 0.0)) - p, l = p - viewAt(vUv - vec2(px.x, 0.0));
            vec3 u = viewAt(vUv + vec2(0.0, px.y)) - p, d = p - viewAt(vUv - vec2(0.0, px.y));
            vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
            float sum = 0.0, reach = min(0.28, 0.75 * zoom / -p.z);
            for (int i = 0; i < 10; i++) {
              float k = (float(i) + grain) / 10.0, a = float(i) * 2.399 + grain * 6.283;
              vec3 v = viewAt(vUv + vec2(cos(a) * size.y / size.x, sin(a)) * k * reach) - p;
              float vv = dot(v, v);
              sum += max(0.0, dot(v, n) - 0.012 * -p.z * 0.25 - 0.01) / (vv + 0.06) * smoothstep(1.7, 0.4, sqrt(vv));
            }
            shade = clamp(1.0 - sum * 0.21, 0.12, 1.0);
          }

          vec3 dir = normalize(mat3(toWorld) * p);
          vec3 light = vec3(0.0);
          // Moonbeams.
          const int STEPS = 14;
          float len = min(far, 30.0), part = len / float(STEPS), beam = 0.0;
          for (int i = 0; i < STEPS; i++) {
            vec3 w = eye + dir * part * (float(i) + grain);
            vec4 s = shadowMat * vec4(w, 1.0);
            float open = all(greaterThan(s.xyz, vec3(0.0))) && all(lessThan(s.xyz, vec3(1.0))) ? texture(shadowTex, s.xyz) : 1.0;
            float mist = smoothstep(0.25, 0.8, n3(w * 0.34 + vec3(time * 0.09, -time * 0.02, time * 0.06)));
            beam += open * (0.12 + mist * 1.5);
          }
          float c = dot(dir, vec3(${MOON.x.toFixed(4)}, ${MOON.y.toFixed(4)}, ${MOON.z.toFixed(4)}));
          light += vec3(0.50, 0.60, 0.76) * beam * part * 0.00036 * (1.0 + 13.0 * pow(max(0.0, c), 5.0));
          // Halos: the exact sum of lamp light scattered along the line of sight.
          for (int i = 0; i < ${LAMPS}; i++) {
            vec3 o = eye - lampAt[i];
            float b = dot(dir, o), q = 1.0 / sqrt(max(0.05, dot(o, o) - b * b));
            light += lampGlow[i] * q * (atan((min(far, 90.0) + b) * q) - atan(b * q));
          }
          gl_FragColor = vec4(light, shade);
        }`,
    });
    this.lay = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { sceneTex: { value: null }, airTex: { value: this.half.texture }, depthTex: { value: null }, size: { value: new THREE.Vector2() }, nearFar: { value: new THREE.Vector2() } },
      vertexShader: VERTEX,
      fragmentShader: `
        varying vec2 vUv; uniform sampler2D sceneTex; uniform sampler2D airTex; uniform sampler2D depthTex; uniform vec2 size; uniform vec2 nearFar;
        float away(vec2 uv){ float d = texture2D(depthTex, uv).r; return nearFar.x * nearFar.y / (nearFar.y - d * (nearFar.y - nearFar.x)); }
        void main(){
          vec4 c = texture2D(sceneTex, vUv);
          float z = away(vUv), total = 0.0; vec4 air = vec4(0.0);
          for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
            vec2 uv = vUv + (vec2(x, y) - 1.0) * 1.35 / size;
            float w = 1.0 / (0.02 + abs(away(uv) - z) / z);
            air += texture2D(airTex, uv) * w; total += w;
          }
          air /= total;
          gl_FragColor = vec4(min(c.rgb, vec3(3.0)) * air.a + air.rgb, 1.0);
        }`,
    });
  }

  override setSize(w: number, h: number) {
    const [a, b] = [Math.max(2, Math.round(w / 2)), Math.max(2, Math.round(h / 2))];
    this.half.setSize(a, b);
    this.air.uniforms.size.value.set(a, b);
    this.lay.uniforms.size.value.set(a, b);
  }

  override render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const { camera } = this;
    const a = this.air.uniforms;
    a.depthTex.value = this.lay.uniforms.depthTex.value = read.depthTexture;
    a.shadowTex.value = this.moon.shadow.map?.depthTexture ?? null;
    a.shadowMat.value = this.moon.shadow.matrix;
    a.toView.value = camera.projectionMatrixInverse;
    a.toWorld.value = camera.matrixWorld;
    a.eye.value.setFromMatrixPosition(camera.matrixWorld);
    a.zoom.value = camera.projectionMatrix.elements[5] * 0.5;
    for (let i = 0; i < LAMPS; i++) {
      const l = this.lights[i];
      if (l) {
        a.lampAt.value[i].setFromMatrixPosition(l.matrixWorld);
        a.lampGlow.value[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity * (i ? 0.0014 : 0.0006));
      } else a.lampGlow.value[i].set(0, 0, 0);
    }
    this.quad.material = this.air;
    renderer.setRenderTarget(this.half);
    this.quad.render(renderer);
    const l = this.lay.uniforms;
    l.sceneTex.value = read.texture;
    l.nearFar.value.set(camera.near, camera.far);
    this.quad.material = this.lay;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }
}

/** The last touch: less colour, cooler shadows, dark edges and film grain. */
export const GRADE = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: VERTEX,
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float time;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 0.86);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.5);
      c += vec3(-0.004, 0.0, 0.007) * (1.0 - smoothstep(0.0, 0.4, l));
      vec2 e = vUv - 0.5;
      c *= 1.0 - smoothstep(0.12, 0.62, dot(e, e) * 1.5) * 0.78;
      c += (h(gl_FragCoord.xy + fract(time) * 371.0) - 0.5) * (0.03 - 0.012 * l);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

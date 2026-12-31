import * as THREE from 'three';
import type { Surface, Surfaces } from './surfaces';

/** Shared clock, used by several shaders. */
export const uniforms = { time: { value: 0 }, heroBack: { value: new THREE.Vector3(0, 0, -1) } };

/** Where the moonlight comes from: ahead of the player and out over the abyss. */
export const MOON = new THREE.Vector3(19, 21, 27).normalize();
export const FOG = 0x0e1217;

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
    float haze = 1.0 - exp(-pow(vFogDepth / fogFar, 1.25) * 1.9);
    // The mist lies relative to the camera, so it follows the climb.
    float deep = smoothstep(4.0, 20.0, cameraPosition.y - vFogWorld.y) * smoothstep(2.0, 18.0, vFogDepth);
    vec3 toEye = normalize(vFogWorld - cameraPosition);
    // Mist glows where it lies in front of the moon.
    float glow = pow(max(0.0, dot(toEye, vec3(${MOON.x.toFixed(3)}, ${MOON.y.toFixed(3)}, ${MOON.z.toFixed(3)}))), 4.0);
    vec3 mist = fogColor * (1.0 + glow * 2.6) * (1.0 - deep * 0.35);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mist, clamp(max(haze, deep * 0.97), 0.0, 1.0));
  #endif`;
}

export interface StoneMaterials {
  rock: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  path: THREE.MeshStandardMaterial;
}

/** Stone that is textured by world position, with wet mud and moss on top. */
export function stoneMaterials(surfaces: Surfaces): StoneMaterials {
  const make = (base: Surface, tint: number, earth: number, scale: number) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    m.customProgramCacheKey = () => 'stone';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        baseCol: { value: base.color }, baseRel: { value: base.relief },
        mudCol: { value: surfaces.ground.color }, mudRel: { value: surfaces.ground.relief },
        tint: { value: new THREE.Color(tint) }, earth: { value: earth }, texScale: { value: scale },
      });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPos;\nvarying vec3 vNor;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvNor = mat3(modelMatrix) * objectNormal;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vPos; varying vec3 vNor;
          uniform sampler2D baseCol; uniform sampler2D baseRel; uniform sampler2D mudCol; uniform sampler2D mudRel;
          uniform vec3 tint; uniform float earth; uniform float texScale;`)
        .replace('#include <map_fragment>', `
          vec3 wn = normalize(vNor);
          vec3 tw = pow(abs(wn), vec3(6.0)); tw /= tw.x + tw.y + tw.z;
          vec3 tp = vPos * texScale;
          vec4 cx = texture2D(baseCol, tp.zy), cy = texture2D(baseCol, tp.xz + 0.37), cz = texture2D(baseCol, tp.xy + 0.71);
          vec4 rx = texture2D(baseRel, tp.zy), ry = texture2D(baseRel, tp.xz + 0.37), rz = texture2D(baseRel, tp.xy + 0.71);
          vec4 st = cx * tw.x + cy * tw.y + cz * tw.z;
          vec4 re = rx * tw.x + ry * tw.y + rz * tw.z;
          vec3 bump = vec3(0.0, rx.y * 2.0 - 1.0, rx.x * 2.0 - 1.0) * tw.x + vec3(ry.x * 2.0 - 1.0, 0.0, ry.y * 2.0 - 1.0) * tw.y
            + vec3(rz.x * 2.0 - 1.0, rz.y * 2.0 - 1.0, 0.0) * tw.z;
          // Slow changes over many metres hide the repetition.
          float wideA = texture2D(mudCol, (vPos.xz + vPos.yy * vec2(0.7, 0.4)) * 0.043).a;
          float wideB = texture2D(baseCol, (vPos.zx - vPos.yy * vec2(0.3, 0.9)) * 0.061 + 0.2).a;
          vec4 gc = texture2D(mudCol, vPos.xz * 0.38 + 0.13), gr = texture2D(mudRel, vPos.xz * 0.38 + 0.13);
          float flatness = smoothstep(0.55, 0.9, wn.y);
          float soil = flatness * smoothstep(-0.12, 0.16, gc.a * 0.5 - st.a * 0.55 + (wideA - 0.42) * 1.5 + earth - 0.35);
          vec3 stone = st.rgb * st.rgb * tint * (0.62 + wideB * 0.85);
          // Water has run down the walls for centuries.
          float run = texture2D(baseCol, vec2((vPos.x + vPos.z) * 0.33, vPos.y * 0.035)).a;
          float streak = smoothstep(0.40, 0.78, run) * (1.0 - flatness);
          float moss = smoothstep(0.56, 0.80, wideA * 0.8 + (1.0 - re.a) * 0.35 + wn.y * 0.12 + gc.a * 0.2) * (1.0 - flatness * 0.6);
          stone = mix(stone, vec3(0.026, 0.032, 0.014) * (0.5 + gc.a * 1.4), moss * 0.75);
          stone *= 1.0 - streak * 0.5;
          vec3 land = gc.rgb * gc.rgb * (0.7 + wideB * 0.8);
          float puddle = flatness * smoothstep(0.05, 0.13, 0.50 - wideA - (mix(st.a, gc.a, soil) - 0.5) * 0.30);
          float cavity = mix(re.a, gr.a, soil);
          diffuseColor.rgb *= mix(stone, land, soil) * mix(0.55, 1.0, cavity) * (1.0 - puddle * 0.55);
          bump = mix(bump, vec3(gr.x * 2.0 - 1.0, 0.0, gr.y * 2.0 - 1.0), soil) * (1.0 - puddle * 0.94);`)
        .replace('#include <roughnessmap_fragment>', `
          float roughnessFactor = mix(re.b, gr.b, soil);
          roughnessFactor = mix(roughnessFactor, 0.6, streak * 0.6);
          roughnessFactor = mix(roughnessFactor, 0.13, puddle);`)
        .replace('#include <normal_fragment_maps>', `
          normal = normalize((viewMatrix * vec4(normalize(wn + bump * 1.15), 0.0)).xyz);`);
    };
    return m;
  };
  return {
    rock: make(surfaces.rock, 0xffffff, 0.42, 0.3),
    brick: make(surfaces.brick, 0xffffff, 0.12, 0.3),
    path: make(surfaces.path, 0xffffff, 0.12, 0.33),
  };
}

/** Grain, stains and dents for single objects, fixed to the object itself. */
export function weathered<T extends THREE.MeshStandardMaterial>(m: T, s: Surface, o: { scale: number; bump: number; stain?: number; rim?: number; sheet?: [number, number]; worn?: boolean }): T {
  // A sheet of moving cloth takes its grain from its own surface, not from where it hangs.
  m.customProgramCacheKey = () => `weathered${o.sheet ?? ''}${o.worn ?? ''}`;
  m.onBeforeCompile = (p) => {
    Object.assign(p.uniforms, {
      wearCol: { value: s.color }, wearRel: { value: s.relief },
      wear: { value: new THREE.Vector4(o.scale, o.bump, o.stain ?? 1, o.rim ?? 0) }, wearMean: { value: s.mean }, heroBack: uniforms.heroBack,
    });
    p.vertexShader = p.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;\nvarying vec3 vObjN;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nvObjN = ${o.sheet ? 'vec3(0.0, 0.0, 1.0)' : 'objectNormal'};`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvObj = ${o.sheet ? `vec3(uv * vec2(${o.sheet.map((x) => x.toFixed(3)).join()}), 0.0)` : 'position'};`);
    p.fragmentShader = p.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying vec3 vObjN; uniform mat3 normalMatrix;
        uniform sampler2D wearCol; uniform sampler2D wearRel; uniform vec4 wear; uniform float wearMean;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 wn = normalize(vObjN);
        vec3 tw = pow(abs(wn), vec3(4.0)); tw /= tw.x + tw.y + tw.z;
        vec3 tp = vObj * wear.x;
        vec4 rx = texture2D(wearRel, tp.zy), ry = texture2D(wearRel, tp.xz), rz = texture2D(wearRel, tp.xy);
        vec4 re = rx * tw.x + ry * tw.y + rz * tw.z;
        vec4 photo = texture2D(wearCol, tp.zy) * tw.x + texture2D(wearCol, tp.xz) * tw.y + texture2D(wearCol, tp.xy) * tw.z;
        // The photo keeps its grain and stains, the dye sets the tone.
        diffuseColor.rgb *= mix(vec3(1.0), photo.rgb * photo.rgb / wearMean * re.a, wear.z);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * (0.45 + re.b * 0.75), 0.08, 1.0);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 dent = vec3(0.0, rx.y * 2.0 - 1.0, rx.x * 2.0 - 1.0) * tw.x + vec3(ry.x * 2.0 - 1.0, 0.0, ry.y * 2.0 - 1.0) * tw.y + vec3(rz.x * 2.0 - 1.0, rz.y * 2.0 - 1.0, 0.0) * tw.z;
        normal = normalize(normal + normalMatrix * dent * wear.y);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.5, 0.6, 0.75) * wear.w * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);`);
    if (o.worn) {
      // Small lights cast no shadows, so the body itself decides what they can reach: nothing in front of the hero lights the cloak behind.
      p.vertexShader = p.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOut; uniform vec3 heroBack;')
        .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
          #ifdef USE_SKINNING
            vOut = normalMatrix * mat3(skinMatrix) * vec3(position.x, 0.0, position.z);
          #else
            vOut = (viewMatrix * vec4(heroBack, 0.0)).xyz;
          #endif`);
      p.fragmentShader = p.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOut;')
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
          'getPointLightInfo( pointLight, geometryPosition, directLight );\n directLight.color *= smoothstep(-0.2, 0.4, dot(normalize(vOut), directLight.direction));'));
    }
  };
  return m;
}

/** Drains colour from a photographed material. */
export function drain<T extends THREE.MeshStandardMaterial>(m: T, keep: number, bright: number): T {
  m.customProgramCacheKey = () => 'drained';
  m.onBeforeCompile = (s) => {
    s.uniforms.mood = { value: new THREE.Vector2(keep, bright) };
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 mood;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, mood.x) * mood.y;`);
  };
  return m;
}

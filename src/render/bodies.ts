import * as THREE from 'three';
import { JOINT, type BodyBuilder, type BoneName, type Ring } from './figure';
import { fbm } from './noise';
import { weathered } from './materials';
import type { Surfaces } from './surfaces';
import { BODY } from './pose';

const y = (n: BoneName) => JOINT[n].y;

/** Woven or worn look: a tiling bump texture. */
function weave(kind: 'cloth' | 'leather') {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const v = kind === 'cloth'
        ? 0.5 + 0.25 * Math.sin(i * 1.571) * Math.sin(j * 1.571) * 0.6 + (fbm(i / 16, j / 16, 1, 3, 8) - 0.5) * 0.7
        : fbm(i / 8, j / 8, 3, 4, 16);
      data.fill(Math.max(0, Math.min(255, v * 255)), (j * n + i) * 4, (j * n + i) * 4 + 3);
      data[(j * n + i) * 4 + 3] = 255;
    }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function wardrobe(s: Surfaces) {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    cloth: weathered(std({ roughness: 0.97 }), s.ground, { scale: 2.6, bump: 0.55, stain: 0.75, rim: 0.05 }),
    leather: weathered(std({ roughness: 0.6 }), s.rock, { scale: 2.2, bump: 0.6, stain: 0.8, rim: 0.05 }),
    steel: weathered(std({ roughness: 0.4, metalness: 0.9 }), s.rock, { scale: 1.9, bump: 0.3, stain: 0.7 }),
    flesh: weathered(std({ roughness: 0.55 }), s.rock, { scale: 1.6, bump: 0.9, stain: 0.9, rim: 0.03 }),
    cape: std({ roughness: 0.96, bumpMap: weave('cloth'), bumpScale: 0.8, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
}
export type Wardrobe = ReturnType<typeof wardrobe>;

const ring = (x: number, yy: number, z: number, rx: number, rz: number, ...bones: [BoneName, number][]): Ring => ({ at: [x, yy, z], rx, rz, bones });

function limbs(b: BodyBuilder, sleeve: THREE.Material, sleeveCol: number, trouser: THREE.Material, trouserCol: number, bulk = 1) {
  for (const [s, k] of [[1, 'L'], [-1, 'R']] as const) {
    const ax = s * BODY.shoulderWide, lx = s * BODY.hipWide;
    const [arm, fore, hand] = [`arm${k}`, `fore${k}`, `hand${k}`] as BoneName[];
    const [thigh, shin, foot] = [`thigh${k}`, `shin${k}`, `foot${k}`] as BoneName[];
    const sy = y(arm), ey = y(fore), wy = y(hand);
    b.tube(sleeve, sleeveCol, [
      ring(ax - s * 0.05, sy + 0.05, 0, 0.03, 0.045, ['chest', 0.8], [arm, 0.2]),
      ring(ax - s * 0.01, sy + 0.035, 0, 0.055 * bulk, 0.062 * bulk, ['chest', 0.35], [arm, 0.65]),
      ring(ax + s * 0.006, sy - 0.03, 0, 0.057 * bulk, 0.06 * bulk, [arm, 1]),
      ring(ax, sy - 0.13, 0.002, 0.049 * bulk, 0.052 * bulk, [arm, 1]),
      ring(ax, ey + 0.035, 0, 0.041 * bulk, 0.042 * bulk, [arm, 0.85], [fore, 0.15]),
      ring(ax, ey, 0, 0.04 * bulk, 0.041 * bulk, [arm, 0.5], [fore, 0.5]),
      ring(ax, ey - 0.04, 0, 0.041 * bulk, 0.041 * bulk, [arm, 0.12], [fore, 0.88]),
      ring(ax, wy + 0.05, 0, 0.029 * bulk, 0.032 * bulk, [fore, 1]),
      ring(ax, wy, 0, 0.026, 0.028, [fore, 1]),
    ], 10);
    const hy = y(thigh), ky = y(shin), fy = y(foot);
    b.tube(trouser, trouserCol, [
      ring(lx, hy + 0.05, 0, 0.07, 0.085, ['hips', 0.85], [thigh, 0.15]),
      ring(lx + s * 0.004, hy - 0.03, -0.004, 0.083 * bulk, 0.095 * bulk, ['hips', 0.35], [thigh, 0.65]),
      ring(lx + s * 0.002, hy - 0.13, 0, 0.075 * bulk, 0.083 * bulk, [thigh, 1]),
      ring(lx, ky + 0.09, 0.004, 0.056 * bulk, 0.06 * bulk, [thigh, 0.95], [shin, 0.05]),
      ring(lx, ky + 0.03, 0.006, 0.05 * bulk, 0.053 * bulk, [thigh, 0.75], [shin, 0.25]),
      ring(lx, ky - 0.02, 0.004, 0.048 * bulk, 0.051 * bulk, [thigh, 0.35], [shin, 0.65]),
      ring(lx, ky - 0.1, -0.012, 0.05 * bulk, 0.058 * bulk, [shin, 1]),
      ring(lx, fy + 0.05, -0.004, 0.034, 0.04, [shin, 1]),
      ring(lx, fy - 0.02, 0, 0.034, 0.04, [shin, 0.4], [foot, 0.6]),
    ], 10);
  }
}

/** A dagger pointing down: blade, guard and grip. */
export function daggerShape() {
  const blade = new THREE.CylinderGeometry(0.017, 0.002, 0.17, 4).scale(1, 1, 0.32).translate(0, -0.115, 0);
  const guard = new THREE.BoxGeometry(0.055, 0.012, 0.018).translate(0, -0.024, 0);
  const grip = new THREE.CylinderGeometry(0.009, 0.011, 0.07, 6).translate(0, 0.016, 0);
  return { blade, guard, grip };
}

const boot = () => {
  const g = new THREE.SphereGeometry(1, 12, 8);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
    const toe = (pz + 1) / 2;
    p.setXYZ(i, px * (0.04 + 0.006 * toe), Math.max(-1, py * 1.3) * (0.055 - 0.022 * toe) - 0.02, pz * 0.115 + 0.045);
  }
  return g;
};

/** The hero: a hooded assassin in dark leather, with knives everywhere. */
export function assassin(b: BodyBuilder, w: Wardrobe) {
  const dark = 0x1f1d1c, cloth = 0x2b2826, leather = 0x35281f, strap = 0x4b3626, sash = 0x451414;
  const hy = y('hips'), cy = y('chest');
  limbs(b, w.cloth, cloth, w.cloth, 0x24211f);

  // Torso, waisted, with broad shoulders.
  b.tube(w.leather, leather, [
    ring(0, hy - 0.07, 0, 0.12, 0.1, ['hips', 1]),
    ring(0, hy + 0.02, 0, 0.135, 0.107, ['hips', 1]),
    ring(0, hy + 0.1, 0, 0.115, 0.092, ['hips', 0.6], ['spine', 0.4]),
    ring(0, hy + 0.17, 0.002, 0.112, 0.09, ['spine', 0.9], ['chest', 0.1]),
    ring(0, cy + 0.0, 0.006, 0.135, 0.103, ['spine', 0.35], ['chest', 0.65]),
    ring(0, cy + 0.08, 0.006, 0.158, 0.112, ['chest', 1]),
    ring(0, cy + 0.15, 0, 0.152, 0.098, ['chest', 1]),
    ring(0, cy + 0.2, -0.004, 0.095, 0.075, ['chest', 1]),
    ring(0, cy + 0.24, 0, 0.05, 0.052, ['chest', 0.6], ['head', 0.4]),
  ], 16);
  // Skirts of the coat: front and back panels, open at the sides.
  const flap = (z: number, len: number) => {
    const g = new THREE.CylinderGeometry(0.128, 0.165, len, 9, 4, true, z > 0 ? -0.75 : Math.PI - 0.75, 1.5);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -len / 2 + 0.01) p.setY(i, p.getY(i) - Math.abs(Math.sin(p.getX(i) * 60)) * 0.035);
    return g.scale(1, 1, 0.86).translate(0, -len / 2 - 0.02, 0);
  };
  b.rigid(w.cloth, dark, 'hips', flap(1, 0.24));
  // Sash and belts.
  b.rigid(w.cloth, sash, 'hips', new THREE.TorusGeometry(0.128, 0.024, 6, 20).rotateX(Math.PI / 2).scale(1, 1.3, 0.84), 0, 0.055);
  b.rigid(w.cloth, sash, 'hips', new THREE.BoxGeometry(0.05, 0.3, 0.012).rotateZ(0.1), 0.1, -0.11, 0.075);
  b.rigid(w.leather, strap, 'hips', new THREE.TorusGeometry(0.142, 0.013, 5, 20).rotateX(Math.PI / 2).scale(1, 1.6, 0.83), 0, 0.012);
  for (const [x, z] of [[0.13, 0.05], [-0.13, 0.05], [0.09, 0.09]])
    b.rigid(w.leather, strap, 'hips', new THREE.BoxGeometry(0.05, 0.06, 0.035), x, -0.01, z);
  // A shuttered lantern at the hip.
  for (const [py, r1] of [[-0.075, 0.034], [-0.185, 0.038]]) b.rigid(w.steel, 0x5b4a35, 'hips', new THREE.CylinderGeometry(r1 * 0.85, r1, 0.018, 8), 0.165, py, 0.03);
  for (let i = 0; i < 4; i++) b.rigid(w.steel, 0x5b4a35, 'hips', new THREE.CylinderGeometry(0.0035, 0.0035, 0.11, 4).translate(Math.sin(i * 1.571 + 0.78) * 0.031, 0, Math.cos(i * 1.571 + 0.78) * 0.031), 0.165, -0.13, 0.03);
  b.rigid(w.glow, 0xff8a35, 'hips', new THREE.SphereGeometry(0.016, 8, 6).scale(1, 1.7, 1), 0.165, -0.135, 0.03);
  b.rigid(w.steel, 0x5b4a35, 'hips', new THREE.TorusGeometry(0.02, 0.003, 4, 10), 0.165, -0.052, 0.03);
  // Bandolier across chest and back, with a row of throwing knives.
  b.rigid(w.leather, strap, 'chest', new THREE.TorusGeometry(0.165, 0.013, 5, 24).scale(1, 1, 1.9).rotateX(Math.PI / 2).scale(1, 1, 0.74).rotateZ(0.72), 0, 0.045, 0.004);
  const knife = daggerShape();
  const knives = (bone: BoneName, x: number, yy: number, z: number, rx: number, rz: number, k = 0.75) => {
    for (const [part, m, c] of [[knife.blade, w.steel, 0xb9c4d6], [knife.guard, w.steel, 0x8a7a55], [knife.grip, w.leather, 0x17120f]] as const)
      b.rigid(m, c, bone, part.clone().scale(k, k, k).rotateX(rx).rotateZ(rz), x, yy, z);
  };
  for (let i = 0; i < 4; i++) knives('chest', -0.075 + i * 0.05, 0.115 - i * 0.044, 0.118, 0, 0.72);
  // Two long daggers across the small of the back.
  knives('hips', 0.075, 0.1, -0.115, 0, 1.15, 1.35);
  knives('hips', -0.075, 0.1, -0.125, 0, -1.15, 1.35);
  for (const [s, k] of [[1, 'L'], [-1, 'R']] as const) {
    const [arm, fore, hand, thigh, shin, foot] = ['arm', 'fore', 'hand', 'thigh', 'shin', 'foot'].map((n) => (n + k) as BoneName);
    // Layered shoulder guards.
    for (let i = 0; i < 3; i++)
      b.rigid(w.leather, i ? leather : strap, arm,
        new THREE.SphereGeometry(0.082 - i * 0.006, 12, 5, 0, Math.PI * 2, 0, 1.25).scale(0.95, 0.75, 1).rotateZ(-s * (0.35 + i * 0.16)), s * (0.008 + i * 0.008), 0.012 - i * 0.034);
    // Bracers with a blade along the forearm.
    b.rigid(w.leather, leather, fore, new THREE.CylinderGeometry(0.05, 0.036, 0.17, 10).translate(0, -0.155, 0));
    for (let i = 0; i < 3; i++) b.rigid(w.leather, strap, fore, new THREE.TorusGeometry(0.047 - i * 0.0045, 0.006, 4, 12).rotateX(Math.PI / 2), 0, -0.09 - i * 0.055);
    b.rigid(w.steel, 0x9aa6bb, fore, new THREE.BoxGeometry(0.02, 0.14, 0.008), s * 0.046, -0.15, 0);
    b.rigid(w.leather, 0x17120f, hand, new THREE.SphereGeometry(0.036, 8, 6).scale(0.75, 1.35, 1), 0, -0.035, 0.004);
    // Knives strapped to the thighs.
    b.rigid(w.leather, strap, thigh, new THREE.TorusGeometry(0.08, 0.009, 4, 14).rotateX(Math.PI / 2), 0, -0.13);
    b.rigid(w.leather, strap, thigh, new THREE.TorusGeometry(0.073, 0.009, 4, 14).rotateX(Math.PI / 2), 0, -0.2);
    knives(thigh, s * 0.088, -0.12, -0.012, 0, 0, 0.9);
    knives(thigh, s * 0.076, -0.12, -0.05, 0, 0, 0.9);
    // Tall boots.
    b.tube(w.leather, 0x1a1513, [
      ring(s * BODY.hipWide, y(shin) - 0.05, -0.004, 0.06, 0.066, [shin, 1]),
      ring(s * BODY.hipWide, y(shin) - 0.075, -0.006, 0.056, 0.063, [shin, 1]),
      ring(s * BODY.hipWide, y(shin) - 0.18, -0.01, 0.05, 0.057, [shin, 1]),
      ring(s * BODY.hipWide, y(foot) + 0.04, -0.002, 0.041, 0.048, [shin, 1]),
      ring(s * BODY.hipWide, y(foot) - 0.03, 0.002, 0.042, 0.05, [shin, 0.3], [foot, 0.7]),
    ], 10);
    b.rigid(w.leather, 0x1a1513, foot, boot());
    b.rigid(w.leather, strap, shin, new THREE.TorusGeometry(0.057, 0.008, 4, 12).rotateX(Math.PI / 2), 0, -0.13, -0.008);
    b.rigid(w.steel, 0x77839a, shin, new THREE.SphereGeometry(0.05, 8, 5, 0, Math.PI * 2, 0, 1.2).rotateX(Math.PI / 2).scale(0.85, 1.2, 0.7), 0, 0.0, 0.03);
  }
  // Face: a mask in the shadow of the hood, two faint eyes.
  b.rigid(w.cloth, 0x0b0a10, 'head', new THREE.SphereGeometry(0.085, 14, 10).scale(0.88, 1.15, 0.98), 0, 0.09, 0.012);
  b.rigid(w.leather, 0x241a18, 'head', new THREE.SphereGeometry(0.083, 12, 6, 0, Math.PI * 2, 1.5, 0.95).scale(0.9, 1.25, 1.08), 0, 0.085, 0.018);
  for (const s of [1, -1]) b.rigid(w.glow, 0x3c4650, 'head', new THREE.SphereGeometry(0.0075, 6, 4).scale(1.6, 0.7, 1), s * 0.03, 0.105, 0.093);
  // Hood: a peaked shell, open at the front, with a soft point behind.
  const hood = new THREE.SphereGeometry(0.128, 22, 16);
  const p = hood.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    let [px, py, pz] = [p.getX(i), p.getY(i), p.getZ(i)];
    const front = Math.max(0, pz / 0.128);
    const low = Math.max(0, -py / 0.128);
    // Fold the front inwards to leave an opening around the face.
    const open = Math.hypot(px / 0.062, (py + 0.012) / 0.092);
    if (pz > 0 && open < 1) pz = 0.035;
    else pz *= 1 + front * 0.12;
    if (py > 0) pz += py * 0.12;
    if (py > 0) {
      // A ridge that runs out into a soft point behind.
      px *= 1 - (py / 0.128) * 0.28;
      if (pz < 0) { pz *= 1 + (py / 0.128) * 0.75; py -= pz * 0.12; }
    }
    px *= 1 + low * 0.35;
    const flare = Math.max(0, low - 0.35);
    px *= 1 + flare * 0.35; pz *= 1 + flare * 0.2; py -= flare * 0.05;
    p.setXYZ(i, px, py * 1.16, pz);
  }
  b.rigid(w.cloth, dark, 'head', hood, 0, 0.1, -0.008);
  // Cowl around the neck.
  b.tube(w.cloth, dark, [
    ring(0, cy + 0.265, -0.006, 0.085, 0.085, ['chest', 0.6], ['head', 0.4]),
    ring(0, cy + 0.235, 0, 0.112, 0.105, ['chest', 1]),
    ring(0, cy + 0.19, 0, 0.165, 0.122, ['chest', 1]),
    ring(0, cy + 0.145, 0.004, 0.19, 0.13, ['chest', 1]),
    ring(0, cy + 0.12, 0.004, 0.186, 0.126, ['chest', 1]),
  ], 18, (a, j) => 1 + Math.sin(a * 5 + j) * 0.03);
}

/** A Husk: a dead soldier in rags and rust, overgrown with fungus. */
export function husk(b: BodyBuilder, w: Wardrobe, brute: boolean) {
  const flesh = 0x6b6153, rag = 0x2c2621, rust = 0x5a4030, cap = 0x4a3d2f, gill = 0x766650;
  const hy = y('hips'), cy = y('chest');
  const bulk = brute ? 1.25 : 0.88;
  limbs(b, w.flesh, flesh, w.cloth, rag, bulk);
  b.tube(w.cloth, rag, [
    ring(0, hy - 0.08, 0, 0.125 * bulk, 0.1 * bulk, ['hips', 1]),
    ring(0, hy + 0.03, 0, 0.13 * bulk, 0.1 * bulk, ['hips', 1]),
    ring(0, hy + 0.14, 0.004, 0.1 * bulk, 0.08 * bulk, ['hips', 0.3], ['spine', 0.7]),
    ring(0, cy + 0.0, 0, 0.13 * bulk, 0.1 * bulk, ['spine', 0.4], ['chest', 0.6]),
    ring(0, cy + 0.1, 0, 0.155 * bulk, 0.112 * bulk, ['chest', 1]),
    ring(0, cy + 0.17, 0, 0.13 * bulk, 0.09 * bulk, ['chest', 1]),
    ring(0, cy + 0.25, 0.01, 0.045, 0.048, ['chest', 0.6], ['head', 0.4]),
  ], 14, (a, j) => 1 + Math.sin(a * 7 + j * 2) * 0.05);
  b.rigid(w.steel, rust, 'chest', new THREE.SphereGeometry(0.165, 12, 8, 0, Math.PI).scale(bulk, 1.05, 0.72 * bulk), 0, 0.07, 0.01);
  const skirt = new THREE.CylinderGeometry(0.13 * bulk, 0.19 * bulk, 0.3, 14, 3, true);
  const sp = skirt.getAttribute('position');
  for (let i = 0; i < sp.count; i++) if (sp.getY(i) < 0) sp.setY(i, sp.getY(i) + Math.sin(i * 12.9) * 0.05);
  b.rigid(w.cloth, 0x231d19, 'hips', skirt.translate(0, -0.12, 0));
  b.rigid(w.leather, 0x5d4632, 'hips', new THREE.TorusGeometry(0.135 * bulk, 0.016, 5, 16).rotateX(Math.PI / 2).scale(1, 1.6, 0.8), 0, 0.02);
  // Skull-like head with glowing eyes.
  b.rigid(w.flesh, 0x8f8470, 'head', new THREE.SphereGeometry(0.09, 12, 10).scale(0.88, 1.12, 1), 0, 0.09, 0.015);
  b.rigid(w.flesh, 0x74695a, 'head', new THREE.BoxGeometry(0.075, 0.05, 0.08), 0, 0.005, 0.045);
  for (const s of [1, -1]) {
    b.rigid(w.cloth, 0x08070a, 'head', new THREE.SphereGeometry(0.022, 8, 6), s * 0.034, 0.1, 0.086);
    b.rigid(w.glow, brute ? 0xff5a20 : 0xc8d4d8, 'head', new THREE.SphereGeometry(0.0065, 6, 5), s * 0.034, 0.1, 0.105);
  }
  // The fungus: a big cap instead of a scalp, more on the shoulders.
  const mushroom = (bone: BoneName, r: number, x: number, yy: number, z: number, tx: number, tz: number) => {
    const turn = (g: THREE.BufferGeometry) => g.rotateX(tx).rotateZ(tz);
    b.rigid(w.flesh, cap, bone, turn(new THREE.SphereGeometry(r, 16, 6, 0, Math.PI * 2, 0, 1.45).scale(1, 0.62, 1)), x, yy, z);
    b.rigid(w.flesh, gill, bone, turn(new THREE.CylinderGeometry(r * 0.98, r * 0.25, r * 0.25, 16, 1, true).translate(0, -r * 0.05, 0)), x, yy, z);
  };
  mushroom('head', 0.075, 0.065, 0.14, -0.04, -0.4, -0.95);
  mushroom('head', 0.05, 0.05, 0.19, -0.03, -0.3, -0.5);
  mushroom('head', 0.055, -0.02, 0.15, -0.085, -1.1, 0.1);
  mushroom('chest', 0.1, 0.15, 0.2, -0.05, -0.3, -0.7);
  mushroom('chest', 0.07, 0.19, 0.13, -0.03, -0.2, -1.1);
  mushroom('chest', 0.065, -0.1, 0.19, -0.09, -0.8, 0.4);
  mushroom('chest', 0.09, 0.03, 0.12, -0.13, -1.3, 0);
  // Teeth, a caved-in nose and strands of what was hair.
  for (let i = 0; i < 7; i++) b.rigid(w.flesh, 0xa89a7c, 'head', new THREE.BoxGeometry(0.0075, 0.02, 0.008), (i - 3) * 0.0098, 0.032, 0.088 - Math.abs(i - 3) * 0.004);
  b.rigid(w.cloth, 0x070605, 'head', new THREE.ConeGeometry(0.012, 0.03, 3), 0, 0.066, 0.1);
  for (let i = 0; i < 16; i++) {
    const a = 1.2 + (i / 15) * 3.9;
    b.rigid(w.cloth, 0x1d1814, 'head', new THREE.CylinderGeometry(0.008, 0.002, 0.2 + (i % 4) * 0.05, 3).translate(0, -0.1, 0), Math.sin(a) * 0.078, 0.12, Math.cos(a) * 0.082);
  }
  // Ribs show through the rags.
  for (let i = 0; i < 4; i++) b.rigid(w.flesh, 0x857a64, 'spine', new THREE.TorusGeometry(0.115 * bulk, 0.009, 4, 14, 2.6).rotateX(Math.PI / 2).rotateY(-0.27).scale(1, 1, 0.82), 0, 0.02 + i * 0.036, 0.006);
  for (const k of ['L', 'R'] as const) {
    b.rigid(w.leather, 0x2b2320, `foot${k}` as BoneName, boot());
    b.rigid(w.leather, flesh, `hand${k}` as BoneName, new THREE.SphereGeometry(0.04, 8, 6).scale(0.8, 1.3, 1), 0, -0.03, 0);
  }
  b.rigid(w.steel, rust, 'armL', new THREE.SphereGeometry(0.09 * bulk, 10, 5, 0, Math.PI * 2, 0, 1.4), 0, 0.01, 0);
  // A notched, rusty blade in the right hand.
  const len = brute ? 1.05 : 0.7;
  const blade = new THREE.BoxGeometry(brute ? 0.12 : 0.06, len, 0.014, 1, 9);
  const bp = blade.getAttribute('position');
  for (let i = 0; i < bp.count; i++) bp.setX(i, bp.getX(i) * (1 - Math.abs(Math.sin(i * 7.7)) * 0.25) * (bp.getY(i) < -len / 2 + 0.05 ? 0.2 : 1));
  b.rigid(w.steel, 0x8a7468, 'handR', blade.translate(0, -len / 2 - 0.06, 0).rotateX(-1.45), 0, -0.045, 0.02);
  b.rigid(w.steel, rust, 'handR', new THREE.BoxGeometry(0.15, 0.025, 0.03).translate(0, -0.07, 0).rotateX(-1.45), 0, -0.045, 0.02);
}

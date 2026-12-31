import * as THREE from 'three';
import type { Figure } from './figure';
import { drain } from './materials';
import { place, type Models } from './models';

/** Things people carry, fixed to their bones. */
export function dagger(models: Models): THREE.Group {
  const g = place(models.dagger.slice(0, 1));
  // The scan stands on its pommel; in the game a blade points down.
  g.children[0].rotation.x = Math.PI;
  return g;
}

/** Knives on the bandolier, two more behind the belt, and a lantern at the hip. */
export function armAssassin(f: Figure, models: Models) {
  for (let i = 0; i < 3; i++) {
    const k = dagger(models);
    k.scale.setScalar(0.5);
    k.position.set(0.012 + i * 0.046, 0.002 - i * 0.045, 0.142 - i * 0.006);
    k.rotation.set(0.05, 0.15 * i, 0.78);
    f.bones.chest.add(k);
  }
  for (const s of [1, -1]) {
    const k = dagger(models);
    k.scale.setScalar(0.8);
    k.position.set(s * 0.13, 0.05, -0.02);
    k.rotation.set(0.35, 0, s * 0.12);
    if (s < 0) f.bones.hips.add(k);
  }
  const lamp = place(models.lantern.filter((p) => !p.material.transparent));
  lamp.scale.setScalar(0.36);
  lamp.position.set(0.205, -0.145, 0.06);
  lamp.rotation.y = 0.5;
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8).scale(1, 2.2, 1), new THREE.MeshBasicMaterial({ color: 0xff8a35 }));
  glow.position.y = 0.02;
  lamp.add(glow);
  f.bones.hips.add(lamp);
}

const rusty = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();
/** A sword that has lain in wet earth for a hundred years. */
export function armHusk(f: Figure, models: Models, brute: boolean) {
  const g = place(models.sword);
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const was = m.material as THREE.MeshStandardMaterial;
    if (!rusty.has(was)) rusty.set(was, drain(Object.assign(was.clone(), { color: new THREE.Color(0xb07a55), roughness: 1, metalness: 0.7 }), 0.8, 0.5));
    m.material = rusty.get(was)!;
  });
  const hold = new THREE.Group();
  g.rotation.y = Math.PI;
  g.scale.set(brute ? 2.6 : 1.7, brute ? 1.6 : 1.2, brute ? 1.05 : 0.72);
  g.position.z = brute ? 0.06 : 0.04;
  hold.add(g);
  hold.position.set(0, -0.085, 0.01);
  hold.rotation.x = 0.12;
  f.bones.handR.add(hold);
}

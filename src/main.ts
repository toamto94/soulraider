import * as THREE from 'three';
import { Controls } from './controls';
import { ChaseCamera } from './render/chaseCamera';
import { Character } from './render/character';
import { Room } from './render/room';
import { M } from './render/units';
import { MAX_HEALTH, TICK_RATE } from './sim/constants';
import { Player, wrapAngle, noInput } from './sim/player';
import { createTestRoom } from './sim/testRoom';
import './style.css';

const $ = (id: string) => document.getElementById(id)!;
const canvas = $('view') as HTMLCanvasElement;

const level = createTestRoom();
const player = new Player(level);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1d1f25);
scene.fog = new THREE.Fog(0x1d1f25, 16, 62);
scene.add(new THREE.HemisphereLight(0xb9c4d8, 0x4a4038, 1.5));
const sun = new THREE.DirectionalLight(0xffe9cc, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 });
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

const room = new Room(level);
const hero = new Character();
scene.add(room.group, hero.root);
const chase = new ChaseCamera(level, player.yaw);

let playing = false;
const setPlaying = (on: boolean) => {
  playing = on;
  document.body.classList.toggle('playing', on);
  if (on) canvas.focus();
};
$('start').addEventListener('click', () => setPlaying(true));
addEventListener('blur', () => setPlaying(false));
const controls = new Controls(canvas, (code) => {
  if (!playing && (code === 'Enter' || code === 'Space')) setPlaying(true);
  else if (code === 'Escape') setPlaying(false);
  else if (code === 'KeyH') document.body.classList.toggle('nohelp');
  else if (code === 'KeyR' && playing) player.respawn();
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  chase.camera.aspect = innerWidth / innerHeight;
  chase.camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const STEP_TIME = 1 / TICK_RATE;
let carry = 0;
let then = performance.now();
let visualY = player.y;
const pos = new THREE.Vector3();

function frame(now: number) {
  const dt = Math.min(0.1, (now - then) / 1000);
  then = now;
  if (playing) {
    carry += dt;
    while (carry >= STEP_TIME) {
      player.tick(controls.read());
      carry -= STEP_TIME;
    }
  } else controls.read();
  draw(carry / STEP_TIME, dt, now / 1000);
  requestAnimationFrame(frame);
}

function draw(alpha: number, dt: number, time: number) {
  const lerp = (a: number, b: number) => a + (b - a) * alpha;
  pos.set(lerp(player.prevX, player.x), lerp(player.prevY, player.y), lerp(player.prevZ, player.z));
  // Small steps are instant in the simulation; smooth them for the eye.
  const small = Math.abs(pos.y - visualY) < 400 && ['run', 'walk', 'walkBack', 'stand'].includes(player.state);
  visualY = small ? visualY + (pos.y - visualY) * (1 - Math.exp(-dt * 18)) : pos.y;
  pos.y = visualY;

  hero.root.position.copy(pos).multiplyScalar(M);
  hero.root.rotation.y = player.prevYaw + wrapAngle(player.yaw - player.prevYaw) * alpha;
  hero.update(player, alpha, dt, time);
  room.update(alpha, dt, time, chase.camera.position);

  const look = controls.look(dt);
  if (look.x || look.y) chase.look(look.x, look.y);
  chase.update(player, pos, look.active, dt);

  sun.target.position.copy(hero.root.position);
  sun.position.copy(hero.root.position).add(new THREE.Vector3(-9, 26, -13));
  renderer.render(scene, chase.camera);

  const health = player.health / MAX_HEALTH;
  $('health').style.width = `${health * 100}%`;
  $('bar').classList.toggle('show', health < 1);
  $('fires').textContent = `${level.beacons.filter((b) => b.lit).length} of ${level.beacons.length}`;
}
requestAnimationFrame(frame);

// For automated browser checks.
Object.assign(window, { soulraider: { player, level, noInput, renderer } });

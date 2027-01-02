import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { NORMAL_VOLUME, Sound, type Channel } from './audio';
import { Controls } from './controls';
import { Hero, HuskView } from './render/actors';
import { ChaseCamera } from './render/chaseCamera';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Atmosphere, GRADE } from './render/atmosphere';
import { mistSea, Particles, spores } from './render/effects';
import { FOG, installMist, MOON, stoneMaterials, uniforms } from './render/materials';
import { propMaterials } from './render/props';
import { loading, loadSurfaces } from './render/surfaces';
import { Sky } from './render/sky';
import { M } from './render/units';
import { loadModels } from './render/models';
import { loadPeople } from './render/people';
import { World } from './render/world';
import { MAX_HEALTH, SECTOR, TICK_RATE } from './sim/constants';
import { Game } from './sim/game';
import { createMooncap } from './sim/mooncap';
import { noInput, type Input } from './sim/player';
import './style.css';

const $ = (id: string) => document.getElementById(id)!;
const canvas = $('view') as HTMLCanvasElement;

// The scans take a moment to arrive; the start screen says how far they are.
loading.onChange = () => ($('call').textContent = `Loading ${Math.round((loading.done / loading.total) * 100)}%`);
const scans = loadSurfaces();
const [surfaces, models, people] = await Promise.all([scans, loadModels(), loadPeople(scans)]).catch((e) => {
  $('call').textContent = 'The game could not be loaded. Please reload the page.';
  throw e;
});
$('call').textContent = 'Click to play';

const level = createMooncap();
const game = new Game(level);
const { player } = game;
const sound = new Sound();

// --- Picture ---------------------------------------------------------------------

installMist();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.9;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(FOG, 1, 85);
scene.add(new THREE.HemisphereLight(0x5f6b7c, 0x1c1814, 0.42));
const moon = new THREE.DirectionalLight(0xa9bcd8, 2.3);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 90 });
moon.shadow.normalBias = 0.05;
moon.shadow.bias = -0.0004;
scene.add(moon, moon.target);
// The lantern on the hero's belt: enough for the next few steps, no more.
const lantern = new THREE.PointLight(0xff9c50, 0, 10, 1.7);
scene.add(lantern);
// A breath of cold light from behind the camera, so that backs are more than a black shape.
const fill = new THREE.PointLight(0x9fb2cc, 5, 7.5, 1.4);
scene.add(fill);

const props = propMaterials(stoneMaterials(surfaces), surfaces);
const sky = new Sky(renderer, scene, props);
scene.environment = scene.background as THREE.Texture;
scene.environmentIntensity = 0.7;
const world = new World(level, game, props, models);
const mist = mistSea();
const particles = new Particles();
const drifting = spores();
scene.add(sky.group, world.group, mist, particles.points, drifting);

const hero = new Hero(game, people, models);
const husks = game.enemies.map((e) => new HuskView(e, people, models));
scene.add(hero.figure.root, hero.cape.mesh, ...husks.map((h) => h.figure.root));

const chase = new ChaseCamera(level, player.yaw);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) }));
composer.addPass(new RenderPass(scene, chase.camera));
composer.addPass(new Atmosphere(chase.camera, moon, [lantern, ...world.lights.map((l) => l.light)]));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.5, 0.95));
composer.addPass(new OutputPass());
const grade = new ShaderPass(GRADE);
composer.addPass(grade);

// The resolution adapts, so that slower machines keep a steady frame rate.
let quality = Math.min(devicePixelRatio, 1.75);
function resize() {
  composer.setPixelRatio(quality);
  composer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(quality);
  renderer.setSize(innerWidth, innerHeight, false);
  chase.camera.aspect = innerWidth / innerHeight;
  chase.camera.updateProjectionMatrix();
  const scale = (innerHeight * quality) / (2 * Math.tan((chase.camera.fov * Math.PI) / 360));
  for (const p of [particles.points, drifting]) (p.material as THREE.ShaderMaterial).uniforms.scale.value = scale;
}
addEventListener('resize', resize);
resize();
let slow = 0, fast = 0;
function adapt(ms: number) {
  if (ms > 100) return; // The tab was hidden or something was loading.
  slow = ms > 19.5 ? slow + 1 : Math.max(0, slow - 2);
  fast = ms < 17.5 ? fast + 1 : 0;
  const best = Math.min(devicePixelRatio, 1.75);
  if (slow > 45 && quality > 0.6) quality = Math.max(0.6, quality * 0.84);
  else if (fast > 900 && quality < best) quality = Math.min(best, quality * 1.12);
  else return;
  slow = fast = 0;
  resize();
}

// --- Start, pause, messages ----------------------------------------------------------

let playing = false;
let started = false;
const setPlaying = (on: boolean) => {
  if (on && game.complete) return;
  playing = on;
  document.body.classList.toggle('playing', on);
  if (on) {
    if (started) $('call').textContent = 'Click to continue';
    started = true;
    sound.start();
    canvas.focus();
  }
  sound.pause(!on);
};
$('start').addEventListener('click', () => setPlaying(true));

// Volumes: sliders on the start and pause screen, number keys while playing.
let volumeTimer = 0;
function setVolume(channel: Channel, volume: number) {
  sound.setVolume(channel, volume);
  const now = sound.volume[channel];
  ($(channel) as HTMLInputElement).value = String(now);
  $(`${channel}-now`).textContent = String(now);
  try { localStorage.setItem(`soulraider-${channel}`, String(now)); } catch { /* Storage may be blocked; then it lasts until the page closes. */ }
}
for (const channel of ['music', 'effects'] as const) {
  let saved: string | null = null;
  try { saved = localStorage.getItem(`soulraider-${channel}`); } catch { /* as above */ }
  setVolume(channel, saved !== null && Number.isFinite(Number(saved)) ? Number(saved) : NORMAL_VOLUME);
  const slider = $(channel) as HTMLInputElement;
  slider.addEventListener('input', () => { setVolume(channel, slider.valueAsNumber); showVolume(); });
  // Back to the game once the slider is let go.
  slider.addEventListener('change', () => { if (playing) canvas.focus(); });
}
function showVolume() {
  if (sound.muted) sound.toggle();
  $('volume').classList.add('show');
  clearTimeout(volumeTimer);
  volumeTimer = window.setTimeout(() => $('volume').classList.remove('show'), 2500);
}
const VOLUME_KEYS: Record<string, [Channel, number]> = { Digit1: ['music', -10], Digit2: ['music', 10], Digit3: ['effects', -10], Digit4: ['effects', 10] };
addEventListener('blur', () => { if (!game.complete) setPlaying(false); });
const controls = new Controls(canvas, (code) => {
  if (!playing && (code === 'Enter' || code === 'Space')) setPlaying(true);
  else if (code === 'Escape') { $('call').textContent = 'Click to continue'; setPlaying(false); }
  else if (code === 'KeyH') document.body.classList.toggle('nohelp');
  else if (VOLUME_KEYS[code]) { const [c, by] = VOLUME_KEYS[code]; setVolume(c, sound.volume[c] + by); showVolume(); }
  else if (code === 'KeyM') say(sound.toggle() ? 'Sound off' : 'Sound on');
  else if (code === 'KeyR' && playing && !game.complete) game.respawn();
});

let sayTimer = 0;
function say(text: string, big = false) {
  $('message').textContent = text;
  $('message').className = big ? 'show big' : 'show';
  sayTimer = big ? 3.4 : 2.4;
}

// --- Turning events into sound, sparks and messages --------------------------------------

const heard = (x: number, y: number, z: number, range = 11) =>
  Math.pow(Math.max(0, 1 - Math.hypot(x - player.x, y - player.y, z - player.z) / (range * SECTOR)), 1.6);
const RED = 0x3d0508;
const DUST = 0x24211d;
const heardCues = new Set<object>();

function react() {
  const { x, y, z } = player;
  const [px, py, pz] = [x * M, y * M, z * M];
  const dust = (n: number, speed: number) => particles.burst(px, py + 0.05, pz, n, { color: DUST, solid: 0.35, size: 0.34, speed, up: 0.25, life: 0.7, spread: 0.2 });
  for (const e of player.events) {
    if (e === 'jump' || e === 'grab') sound.play(e);
    if (e === 'jump' ) dust(4, 0.7);
    if (e === 'land' || e === 'hardLand') { sound.play(e); dust(e === 'land' ? 8 : 18, 1.5); }
    if (e === 'blockMove') { sound.play('block'); dust(12, 1.2); }
    if (e === 'hurt') { sound.play('hurt'); flash(); particles.burst(px, py + 0.95, pz, 14, { color: RED, solid: 0.8, size: 0.1, speed: 2.4, up: 1, life: 0.6, fall: 7 }); }
    if (e === 'death') { sound.play('death'); say('You perished', true); }
    if (e === 'beacon') { sound.play('beacon'); say('Fire kindled', true); particles.burst(px, py + 0.9, pz, 40, { color: 0xff8a3a, bright: 2, size: 0.08, speed: 2.6, up: 1.8, life: 1.3 }); }
    if (e === 'rest') sound.play('rest');
  }
  for (const e of game.events) {
    const near = heard(e.x, e.y, e.z);
    const at = [e.x * M, e.y * M, e.z * M] as const;
    switch (e.kind) {
      case 'throw': case 'crumble': sound.play(e.kind, e.kind === 'throw' ? 1 : near); break;
      case 'daggerWall': sound.play('daggerWall', near); particles.burst(...at, 9, { color: 0xffc98a, bright: 2.4, size: 0.05, speed: 3, life: 0.28, fall: 6 }); break;
      case 'daggerFlesh':
        sound.play('daggerFlesh', near);
        particles.burst(...at, 10, { color: 0x2a0709, solid: 0.7, size: 0.09, speed: 2.2, up: 0.5, life: 0.7, fall: 3 });
        particles.burst(...at, 6, { color: 0x16100e, solid: 0.7, size: 0.28, speed: 1, life: 0.6 });
        break;
      case 'trapCrack': sound.play('trapCrack'); chase.shake(0.25); particles.burst(px, py + 0.05, pz, 14, { color: DUST, solid: 0.5, size: 0.4, speed: 1.4, up: 0.3, life: 1, spread: 0.8 }); break;
      case 'trapFall': sound.play('trapFall'); chase.shake(1); particles.burst(...at, 34, { color: DUST, solid: 0.6, size: 0.8, speed: 1.8, up: 0.8, life: 1.9, spread: 1 }); break;
      case 'lever': sound.play('lever'); break;
      case 'latch': say('Something gives way. One lever is left.'); break;
      case 'keyTurn': sound.play('lever'); break;
      case 'doorOpen': sound.play('gate', Math.max(0.35, near)); say('A gate opens'); break;
      case 'key': sound.play('key'); say('You found a rusted key'); break;
      case 'relic': sound.play('relic'); say('Secret found', true); particles.burst(...at, 40, { color: 0xc9c2ae, bright: 1, size: 0.07, speed: 2, up: 1.4, life: 1.4 }); break;
      case 'locked': sound.play('locked'); say('Locked. It needs a key.'); break;
      case 'respawn': chase.snap(player.yaw); hero.cape.reset(); document.body.classList.remove('dead'); break;
      case 'complete': finish(); break;
    }
  }
  for (const h of game.enemies)
    for (const e of h.events) {
      const near = heard(h.x, h.y, h.z);
      if (e === 'ambush') {
        sound.play('ambush');
        chase.shake(1);
        particles.burst(h.x * M, h.y * M + 0.1, h.z * M, 40, { color: DUST, solid: 0.7, size: 0.5, speed: 2.4, up: 1.6, life: 1.3, fall: 4, spread: 0.5 });
      }
      if (e === 'notice') sound.play('huskNotice', near);
      if (e === 'swing') sound.play('huskSwing', near);
      if (e === 'hit') sound.play('huskHurt', near);
      if (e === 'die') {
        sound.play('huskDie', near);
        particles.burst(h.x * M, (h.y + h.chest) * M, h.z * M, 36, { color: 0x4a4438, solid: 0.3, size: 0.07, speed: 2.2, up: 0.9, life: 1.8, spread: 0.4 });
        particles.burst(h.x * M, (h.y + h.chest) * M, h.z * M, 16, { color: 0x1a1714, solid: 0.5, size: 0.6, speed: 1, up: 0.4, life: 1.4, spread: 0.3 });
      }
    }
  for (const c of level.cues)
    if (!heardCues.has(c) && Math.hypot(c.x - x, c.z - z) < c.radius && Math.abs(level.floorAt(c.x, c.z) - y) < 4 * 256) {
      heardCues.add(c);
      sound.play(c.sound, 1);
    }
  for (const b of level.blades) {
    // A swoosh each time the blade passes the middle.
    if (Math.sign(game.bladeAngle(b)) !== Math.sign(game.bladeAngle(b, game.time - 1))) sound.play('blade', heard(b.x, y, b.z, 5));
  }
}
hero.onStep = () => sound.play('step', player.state === 'run' ? 1 : 0.35);

function flash() {
  const f = $('hurt');
  f.classList.remove('on');
  void f.offsetWidth;
  f.classList.add('on');
}

function finish() {
  sound.play('complete');
  const s = Math.floor(game.time / TICK_RATE);
  const relics = game.relics;
  $('stats').textContent = `Time ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}. Husks slain: ${game.kills} of ${game.enemies.length}. Secrets: ${relics.filter((r) => r.taken).length} of ${relics.length}.`;
  document.body.classList.add('complete');
}
$('again').addEventListener('click', () => location.reload());

function showHud(dt: number) {
  const health = Math.max(0, player.health / MAX_HEALTH);
  $('health').style.width = `${health * 100}%`;
  $('key').hidden = !game.hasKey;
  $('secrets').textContent = `Secrets ${game.relics.filter((r) => r.taken).length} of ${game.relics.length}`;
  if (player.state === 'dead') document.body.classList.add('dead');
  if (sayTimer > 0 && (sayTimer -= dt) <= 0) $('message').className = '';
  const hint = level.hints.find((h) => Math.hypot(h.x - player.x, h.z - player.z) < h.radius);
  const box = $('hint');
  if (hint && player.state !== 'dead') box.textContent = hint.text;
  box.classList.toggle('show', !!hint && player.state !== 'dead');

  const mark = $('target');
  const t = game.target;
  mark.hidden = !t || !(game.throwTicks >= 0 || game.sinceThrow < 40);
  if (t && !mark.hidden) {
    const v = new THREE.Vector3(t.x, t.y + t.chest, t.z).multiplyScalar(M).project(chase.camera);
    if (v.z > 1) mark.hidden = true;
    mark.style.transform = `translate(${((v.x + 1) / 2) * innerWidth}px, ${((1 - v.y) / 2) * innerHeight}px)`;
    $('wound').style.width = `${(Math.max(0, t.health) / t.maxHealth) * 100}%`;
  }
}

// --- Main loop ---------------------------------------------------------------------------

const STEP_TIME = 1 / TICK_RATE;
let carry = 0;
let then = performance.now();
let clock = 0;
const eyeTarget = new THREE.Vector3();

function tick(input: Input) {
  game.tick(input);
  react();
}

function frame(now: number) {
  const ms = now - then;
  const dt = Math.max(0, Math.min(0.1, ms / 1000));
  then = now;
  if (playing) {
    adapt(ms);
    carry += dt;
    while (carry >= STEP_TIME) {
      tick(controls.read());
      carry -= STEP_TIME;
    }
  } else controls.read();
  draw(playing ? dt : Math.min(dt, 0.033));
  requestAnimationFrame(frame);
}

function draw(dt: number) {
  const alpha = carry / STEP_TIME;
  clock += dt;
  uniforms.time.value = clock;
  hero.update(alpha, dt, clock);
  for (const h of husks) h.update(alpha, dt, clock, Math.hypot(h.enemy.x - player.x, h.enemy.z - player.z) < 26 * SECTOR);
  world.update(alpha, dt, clock, hero.at);
  particles.update(dt);
  for (const b of level.beacons)
    if (b.lit && Math.random() < dt * 14 && Math.hypot(b.x - player.x, b.z - player.z) < 14 * SECTOR)
      particles.burst(b.x * M, level.floorAt(b.x, b.z) * M + 1.1, b.z * M, 1, { color: 0xff8030, bright: 2.2, size: 0.035, speed: 0.5, up: 1.5, life: 1.3, spread: 0.2 });

  const look = controls.look(dt);
  if (look.x || look.y) chase.look(look.x, look.y);
  chase.update(player, eyeTarget.copy(hero.at).divideScalar(M), look.active, dt);

  const eye = chase.camera.position;
  sky.far.position.copy(eye);
  fill.position.set(eye.x, eye.y + 0.9, eye.z);
  mist.position.set(eye.x, Math.min(0, eye.y - 14), eye.z);
  // Move the shadow in whole texels, so that its edges do not crawl.
  const texel = 34 / 2048;
  moon.target.position.set(Math.round(hero.at.x / texel) * texel, Math.round(hero.at.y / texel) * texel, Math.round((hero.at.z + 4) / texel) * texel);
  moon.position.copy(moon.target.position).add(MOON.clone().multiplyScalar(42));

  const flick = 0.88 + Math.sin(clock * 9.1) * 0.05 + Math.sin(clock * 14.7 + 1) * 0.07;
  const side = hero.figure.root.rotation.y;
  lantern.intensity = 3.4 * flick;
  lantern.position.set(hero.at.x + Math.sin(side) * 0.55 + Math.cos(side) * 0.4, hero.at.y + 1.05, hero.at.z + Math.cos(side) * 0.55 - Math.sin(side) * 0.4);
  grade.uniforms.time.value = clock;

  let fire = 99;
  for (const b of level.beacons) if (b.lit) fire = Math.min(fire, hero.at.distanceTo(new THREE.Vector3(b.x * M, level.floorAt(b.x, b.z) * M, b.z * M)));
  sound.update(dt, game.inCombat && player.state !== 'dead', fire, player.health / MAX_HEALTH);
  composer.render(dt);
  showHud(dt);
}
requestAnimationFrame(frame);
document.body.classList.add('ready');

// For automated browser checks.
Object.assign(window, { soulraider: { game, player, level, noInput, renderer, chase, scene, world, hero, sound, tick, draw, THREE, quality: () => quality, freeze: () => (playing = false) } });

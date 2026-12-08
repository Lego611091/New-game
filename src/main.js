// Entry point: renderer, scene, match flow and the frame loop.
import * as THREE from 'three';
import { BOTS } from './config.js';
import { G, aliveCount } from './state.js';
import { initTerrain, buildTerrain } from './world/terrain.js';
import { initStructures, flushStructures, updateBuilds, clearWorld, makeGhost } from './world/structures.js';
import { generateWorld, spawnLoot } from './world/mapgen.js';
import { Actor } from './entities/actor.js';
import { initCharacters, assignLook, drawCharacters } from './entities/characters.js';
import { initLoot, clearLoot, updateLoot, resetChestColors, rollGun, ammoFor } from './items.js';
import { initFx, updateFx, clearFx } from './fx.js';
import { initAudio, sfx } from './audio.js';
import { initStorm, resetStorm, updateStorm, updateDrops, clearDrops } from './storm.js';
import { initBus, resetBus, updateBus, hideBus } from './bus.js';
import { initBot, updateBot } from './bots.js';
import { updateRockets } from './combat.js';
import { initInput, requestLock, updatePlayer, updateCamera, ctl } from './player.js';
import { initHud, updateHud, toast, feed, flashHurt, hitMarker, showHud, showMap } from './ui/hud.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
G.scene = scene;
const SKY = new THREE.Color('#8fd3ff');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 180, 720);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 2000);

scene.add(new THREE.HemisphereLight(0xd8f0ff, 0x6a8a4a, 1.6));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(0.45, 1, 0.3).normalize();

// Sky dome with a soft gradient and a few clouds.
{
  const geo = new THREE.SphereGeometry(1500, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#3f9be8') }, mid: { value: new THREE.Color('#8fd3ff') }, low: { value: new THREE.Color('#d9f1ff') } },
    vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vp; void main(){ float h = vp.y; vec3 c = h > 0. ? mix(mid, top, smoothstep(0., .6, h)) : mix(mid, low, smoothstep(0., -.2, h)); gl_FragColor = vec4(c, 1.); }',
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.renderOrder = -1;
  scene.add(dome);
  G.dome = dome;
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8899aa, flatShading: true });
  const puff = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 40; i++) {
    const g = new THREE.Group();
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(puff, cloudMat);
      m.position.set(k * 14 - 28 + Math.random() * 6, Math.random() * 6, Math.random() * 12);
      m.scale.setScalar(10 + Math.random() * 10);
      g.add(m);
    }
    const a = Math.random() * 6.28, r = 200 + Math.random() * 500;
    g.position.set(Math.cos(a) * r, 230 + Math.random() * 80, Math.sin(a) * r);
    scene.add(g);
  }
}

let world = null;
const actors = [];
G.actors = actors;

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- setup ----------
function boot() {
  initTerrain();
  buildTerrain(scene);
  initStructures(scene);
  initCharacters(scene);
  initLoot(scene);
  initStorm(scene);
  initBus(scene);
  initFx(scene, camera, $('dmgnums'));
  initInput(canvas);
  ctl.ghost = makeGhost(scene);
  ctl.onMap = (on) => showMap(on && G.phase !== 'menu');
  initHud();
  for (let i = 0; i <= BOTS; i++) {
    const a = new Actor(i === 0, i === 0 ? 'You' : null);
    assignLook(a, i);
    actors.push(a);
  }
  G.player = actors[0];
  world = generateWorld();
  G.hooks = true;
  G.onKill = onKill;
  G.onToast = (t, cls) => toast(t, cls);
  G.onPlayerHit = (head) => hitMarker(head);
  G.onPlayerHurt = () => flashHurt();
  // Idle camera for the menu.
  camera.position.set(120, 90, 160);
  camera.lookAt(0, 0, -40);
}

function startMatch(quick) {
  initAudio();
  G.quick = quick;
  clearWorld();
  world = generateWorld();
  clearLoot();
  resetChestColors();
  spawnLoot(world);
  clearDrops();
  clearFx();
  for (const r of G.rockets) scene.remove(r.mesh);
  G.rockets.length = 0;
  G.time = 0;
  G.spectate = null;
  resetBus();
  resetStorm();
  for (const a of actors) { a.reset(); if (!a.isPlayer) initBot(a); }
  G.player.yaw = G.bus.yaw;
  G.phase = 'play';
  G.ended = false;
  $('menu').hidden = true;
  $('end').hidden = true;
  showHud(true);
  requestLock();
  toast('Board the blimp: press Space to jump', 'warn');
}

function onKill(victim, killer, kind) {
  feed(victim, killer, kind);
  if (killer && killer.isPlayer && !victim.isPlayer) { toast(`Eliminated ${victim.name}`, 'elim'); sfx.elim(); }
  if (victim.isPlayer) { G.spectate = killer && killer.alive ? killer : null; setTimeout(() => endMatch(false), 1600); }
}

function endMatch(won) {
  if (G.ended) return;
  G.ended = true;
  G.phase = 'over';
  const p = G.player;
  const place = won ? 1 : p.place;
  let rec = { wins: 0, games: 0, kills: 0, best: 100 };
  try { rec = { ...rec, ...JSON.parse(localStorage.getItem('stormfall3d-rec') || '{}') }; } catch { /* storage unavailable */ }
  rec.games++; rec.kills += p.kills; if (won) rec.wins++; rec.best = Math.min(rec.best, place);
  try { localStorage.setItem('stormfall3d-rec', JSON.stringify(rec)); } catch { /* ignore */ }
  $('endTitle').textContent = won ? 'Victory Royale!' : `#${place}`;
  $('endSub').textContent = won
    ? `Last one standing with ${p.kills} elimination${p.kills === 1 ? '' : 's'}.`
    : `You placed ${place} of 100 with ${p.kills} elimination${p.kills === 1 ? '' : 's'}.`;
  $('end').hidden = false;
  document.exitPointerLock?.();
  showRecord(rec);
}

function showRecord(rec) {
  if (!rec) { try { rec = JSON.parse(localStorage.getItem('stormfall3d-rec') || 'null'); } catch { rec = null; } }
  $('record').textContent = rec && rec.games ? `Your record: ${rec.wins} win${rec.wins === 1 ? '' : 's'} in ${rec.games} game${rec.games === 1 ? '' : 's'}, ${rec.kills} eliminations, best place #${rec.best}.` : '';
}

$('playClassic').onclick = () => startMatch(false);
$('playQuick').onclick = () => startMatch(true);
$('again').onclick = () => startMatch(G.quick);
$('toMenu').onclick = () => { $('end').hidden = true; $('menu').hidden = false; showHud(false); G.phase = 'menu'; hideBus(); showRecord(); };
$('paused').onclick = () => requestLock();
canvas.addEventListener('click', () => { if (G.phase === 'play' && !ctl.locked) requestLock(); });
document.addEventListener('pointerlockerror', () => { ctl.fallback = true; });

// ---------- loop ----------
let last = performance.now(), menuT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const p = G.player;
  const paused = G.phase === 'play' && !ctl.locked && !ctl.fallback && !G.noPause;
  $('paused').hidden = !paused;
  if (G.phase === 'play' && !paused) step(dt);
  else if (G.phase === 'menu') {
    menuT += dt * 0.05;
    camera.position.set(Math.cos(menuT) * 260, 110, Math.sin(menuT) * 260);
    camera.lookAt(0, 0, 0);
  }
  if (G.phase !== 'menu') updateCamera(camera, dt);
  drawCharacters(actors, camera.position, false);
  updateLoot(now / 1000, camera.position);
  updateFx(G.phase === 'play' && !paused ? dt : 0);
  if (G.phase !== 'menu') updateHud(dt);
  // Sun shadows follow the camera's focus.
  const focus = G.phase === 'menu' ? new THREE.Vector3() : p.state === 'bus' ? G.bus.pos : p.pos;
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(SUN_DIR, 200);
  G.dome.position.copy(camera.position);
  flushStructures();
  renderer.render(scene, camera);
}

export function step(dt) {
  G.time += dt;
  updateBus(dt);
  updatePlayer(dt, camera);
  for (let i = 1; i < actors.length; i++) updateBot(actors[i], dt);
  // Anyone still aboard when the blimp leaves is dropped.
  if (G.bus.done) for (const a of actors) if (a.state === 'bus') { a.state = 'sky'; a.pos.copy(G.bus.to); a.pos.y -= 10; }
  updateBuilds(dt);
  updateRockets(dt);
  updateStorm(dt);
  updateDrops(dt);
  if (!G.ended && p().state !== 'dead' && aliveCount() === 1) endMatch(true);
}
const p = () => G.player;

boot();
$('loading').hidden = true;
for (const b of ['playClassic', 'playQuick']) $(b).disabled = false;
showRecord();
requestAnimationFrame(frame);

// Test hooks for automated checks.
window.__stormfall = { G, step, startMatch, rollGun, ammoFor, ctl, camera };

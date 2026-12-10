// Entry point: renderer, scene, match flow and the frame loop.
import * as THREE from 'three';
import { BOTS, MATS } from './config.js';
import { G, aliveCount } from './state.js';
import { initTerrain, buildTerrain, updateWater } from './world/terrain.js';
import { LOOKS as LOOKS_N, nearby as nearbyT } from './world/structures.js';
import { initStructures, flushStructures, updateBuilds, clearWorld, makeGhost, onBreak, pieceCenter } from './world/structures.js';
import { generateWorld, spawnLoot } from './world/mapgen.js';
import { Actor } from './entities/actor.js';
import { initCharacters, assignLook, drawCharacters } from './entities/characters.js';
import { initLoot, clearLoot, updateLoot, resetChestColors, rollGun, ammoFor, getChests } from './items.js';
import { initFx, updateFx, clearFx, debris, burst } from './fx.js';
import { updateVending, spillPinata } from './world/vending.js';
import { initAudio, sfx } from './audio.js';
import { initStorm, resetStorm, updateStorm, updateDrops, clearDrops, inStorm } from './storm.js';
import { initBus, resetBus, updateBus, hideBus } from './bus.js';
import { initBot, updateBot } from './bots.js';
import { updateRockets } from './combat.js';
import { updateThrowables, clearThrowables } from './throwables.js';
import { initGrass, updateGrass, resetGrass } from './world/grass.js';
import { initInput, requestLock, updatePlayer, updateCamera, ctl } from './player.js';
import { initHud, updateHud, toast, feed, flashHurt, hitMarker, showHud, showMap } from './ui/hud.js';
import { initLobby, updateLobby, showLobby, getLook, setLobbyReady } from './ui/lobby.js';
import { randomLook } from './entities/characters.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
G.scene = scene;
const SKY = new THREE.Color('#8fd3ff');
scene.background = SKY;
scene.fog = new THREE.Fog(new THREE.Color('#cde9fb'), 240, 1050);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 2000);

scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x7a8a5a, 1.7));
const sun = new THREE.DirectionalLight(0xffeccc, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 400 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(0.45, 1, 0.3).normalize();

// Sky dome with a soft gradient and a few clouds.
{
  const geo = new THREE.SphereGeometry(1500, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#2f86e0') }, mid: { value: new THREE.Color('#9ad8ff') }, low: { value: new THREE.Color('#e3f4ff') }, sunDir: { value: new THREE.Vector3(0.45, 1, 0.3).normalize() } },
    vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 sunDir; varying vec3 vp; void main(){ float h = vp.y; vec3 c = h > 0. ? mix(mid, top, smoothstep(0., .6, h)) : mix(mid, low, smoothstep(0., -.2, h)); float s = max(dot(normalize(vp), sunDir), 0.); c += vec3(1., .93, .75) * (pow(s, 900.) * 3. + pow(s, 12.) * .25); gl_FragColor = vec4(c, 1.);\n#include <colorspace_fragment>\n}',
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.renderOrder = -1;
  scene.add(dome);
  G.dome = dome;
  // Soft clouds: clusters of camera-facing puffs.
  const pc = document.createElement('canvas'); pc.width = pc.height = 128;
  const pg = pc.getContext('2d');
  const gr = pg.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  pg.fillStyle = gr; pg.fillRect(0, 0, 128, 128);
  const puffTex = new THREE.CanvasTexture(pc); puffTex.colorSpace = THREE.SRGBColorSpace;
  const puffMats = [new THREE.SpriteMaterial({ map: puffTex, fog: false, depthWrite: false, color: 0xffffff }), new THREE.SpriteMaterial({ map: puffTex, fog: false, depthWrite: false, color: 0xdfe8f2 })];
  for (let i = 0; i < 46; i++) {
    const g = new THREE.Group();
    const n = 6 + (Math.random() * 6 | 0);
    for (let k = 0; k < n; k++) {
      const m = new THREE.Sprite(puffMats[k < n / 2 ? 1 : 0]);
      const sz = 30 + Math.random() * 35;
      m.scale.set(sz * 1.5, sz, 1);
      m.position.set((k - n / 2) * 13 + Math.random() * 10, (k < n / 2 ? 0 : 6) + Math.random() * 8, Math.random() * 24 - 12);
      g.add(m);
    }
    const a = Math.random() * 6.28, r = 150 + Math.random() * 650;
    g.position.set(Math.cos(a) * r, 240 + Math.random() * 90, Math.sin(a) * r);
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
  initGrass(scene);
  initCharacters(scene);
  initLoot(scene);
  initStorm(scene);
  initBus(scene);
  initFx(scene, camera, $('dmgnums'));
  initInput(canvas);
  ctl.ghost = makeGhost(scene);
  ctl.onMap = (on) => showMap(on && G.phase !== 'menu');
  ctl.onWheel = (open, sel) => {
    $('wheel').hidden = !open;
    [...$('wheel').querySelectorAll('.seg')].forEach((e, i) => e.classList.toggle('on', i === sel));
  };
  G.onShieldBreak = () => { const f = $('shieldFlash'); f.style.transition = 'none'; f.style.opacity = 1; requestAnimationFrame(() => { f.style.transition = ''; f.style.opacity = 0; }); };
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
  initLobby((quick) => startMatch(quick));
  // Everything that breaks throws chunks; piñatas spill their loot.
  const LOOK_COL = { siding: 0xeeeeee, sidingWin: 0xeeeeee, brickWall: 0xb5655a, brickWin: 0xb5655a, stone: 0x9a948a, stoneWin: 0x9a948a, shingle: 0x8a3a32, corr: 0x6d8fa5, corrWin: 0x6d8fa5, floorWood: 0x9a6a3c, concrete: 0xa6a6a2, shop: 0xe9e2d4 };
  const PROP_COL = { tree: 0x6b4a2b, deadtree: 0x4d4136, cactus: 0x3f8f4a, rock: 0x9a9a92, car: 0x8a8a8a, vending: 0x2b3440, pinata: 0xffd23f };
  onBreak((o) => {
    if (G.phase !== 'play' && G.phase !== 'spectate') return;
    if (o.kind === 'prop' && o.type === 'pinata') spillPinata(o);
    const at = o.kind === 'piece' ? pieceCenter(o) : new THREE.Vector3(o.x, o.y + 1.2, o.z);
    if (!G.player || at.distanceTo(camera.position) > 120) return;
    if (o.kind === 'piece') {
      const col = (o.col && o.col.getHex()) || LOOK_COL[LOOKS_N[o.look]] || MATS[o.mat].color;
      debris(at, col, o.type === 'wall' ? 12 : 10, 0.38, 2.2);
    } else {
      debris(at, PROP_COL[o.type] || 0x888888, o.type === 'tree' ? 10 : 8, 0.4, 1.4);
      if (o.type === 'tree') debris(at.setY(o.y + 4), 0x3f8f3a, 10, 0.5, 2.5);
      if (o.type === 'pinata') debris(at, 0xff4f6d, 14, 0.25, 1.2);
    }
  });
}

function startMatch(quick) {
  initAudio();
  G.quick = quick;
  clearWorld();
  world = generateWorld();
  resetGrass();
  clearLoot();
  resetChestColors();
  spawnLoot(world);
  clearDrops();
  clearFx();
  for (const r of G.rockets) scene.remove(r.mesh);
  G.rockets.length = 0;
  clearThrowables();
  G.time = 0;
  G.spectate = null;
  resetBus();
  resetStorm();
  actors.forEach((a, i) => { a.reset(); assignLook(a, i, a.isPlayer ? getLook() : randomLook()); if (!a.isPlayer) initBot(a); });
  G.player.yaw = G.bus.yaw;
  G.phase = 'play';
  G.ended = false;
  G.winShown = false;
  $('spec').hidden = true;
  showLobby(false);
  $('end').hidden = true;
  showHud(true);
  requestLock();
  toast('Board the blimp: press Space to jump', 'warn');
}

function onKill(victim, killer, kind) {
  feed(victim, killer, kind);
  if (killer && killer.isPlayer && !victim.isPlayer) { toast(`Eliminated ${victim.name}`, 'elim'); sfx.elim(); }
  if (victim.isPlayer) { G.spectate = killer && killer.alive && killer !== victim ? killer : null; setTimeout(() => endMatch(false), 1600); }
  else if (G.spectate === victim) setTimeout(() => { if (G.spectate === victim) pickSpectate(killer && killer.alive ? killer : null, 0); }, 1200);
}

// ---------- spectating ----------
function alive() { return actors.filter((a) => a.alive && !a.isPlayer); }
function pickSpectate(pref, dir) {
  const list = alive();
  if (!list.length) { G.spectate = null; return; }
  if (pref && pref.alive) { G.spectate = pref; return; }
  const cur = G.spectate;
  let i = list.indexOf(cur);
  if (i < 0) {
    // Nearest survivor to where the camera was.
    let bd = 1e18;
    const from = (cur || G.player).pos;
    list.forEach((a, k) => { const d = a.pos.distanceToSquared(from); if (d < bd) { bd = d; i = k; } });
    G.spectate = list[i];
    return;
  }
  G.spectate = list[(i + dir + list.length) % list.length];
}
function updateSpectate() {
  const bar = $('spec');
  const on = G.phase === 'spectate';
  bar.hidden = !on;
  document.body.classList.toggle('spectating', on);
  if (!on) return;
  if (!G.spectate || !G.spectate.alive) pickSpectate(null, 0);
  const t = G.spectate;
  if (!t) return;
  $('specName').textContent = t.name;
  $('specInfo').textContent = `${Math.ceil(t.hp)} HP · ${Math.ceil(t.sh)} shield · ${t.kills} elim${t.kills === 1 ? '' : 's'} · ${aliveCount()} left`;
  if (aliveCount() <= 1 && !G.winShown) {
    G.winShown = true;
    toast(`${t.name} is the last one standing`, 'elim');
    setTimeout(showResults, 3500);
  }
}
$('specPrev').onclick = () => pickSpectate(null, -1);
$('specNext').onclick = () => pickSpectate(null, 1);
$('specLeave').onclick = () => showResults();
addEventListener('keydown', (e) => {
  if (G.phase !== 'spectate') return;
  if (['ArrowLeft', 'KeyA', 'KeyQ'].includes(e.code)) pickSpectate(null, -1);
  if (['ArrowRight', 'KeyD', 'KeyE', 'Space'].includes(e.code)) { pickSpectate(null, 1); e.preventDefault(); }
  if (e.code === 'Enter' || e.code === 'Escape') showResults();
});
canvas.addEventListener('mousedown', (e) => { if (G.phase === 'spectate') pickSpectate(null, e.button === 2 ? -1 : 1); });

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
  $('endTitle').textContent = won ? 'Last One Standing!' : `#${place}`;
  $('endSub').textContent = won
    ? `Last one standing with ${p.kills} elimination${p.kills === 1 ? '' : 's'}.`
    : `You placed ${place} of 100 with ${p.kills} elimination${p.kills === 1 ? '' : 's'}.`;
  document.exitPointerLock?.();
  if (won) showResults();
  else { G.phase = 'spectate'; G.winShown = false; pickSpectate(G.spectate, 0); toast('Spectating: ← → or click to switch players', 'warn'); }
}
function showResults() {
  G.phase = 'over';
  $('spec').hidden = true;
  $('end').hidden = false;
}

$('again').onclick = () => startMatch(G.quick);
$('toMenu').onclick = () => { $('end').hidden = true; showHud(false); showMap(false); G.phase = 'menu'; hideBus(); showLobby(true); };
$('paused').onclick = () => requestLock();
canvas.addEventListener('click', () => { if (G.phase === 'play' && G.player.alive && !ctl.locked) requestLock(); });
document.addEventListener('pointerlockerror', () => { ctl.fallback = true; });

// ---------- loop ----------
let last = performance.now();
let stormMix = 0;
const sparkle = new THREE.Vector3();
const FOG_CLEAR = new THREE.Color('#cde9fb'), FOG_STORM = new THREE.Color('#6a2fb8');
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const p = G.player;
  const paused = G.phase === 'play' && !ctl.locked && !ctl.fallback && !G.noPause;
  $('paused').hidden = !paused;
  renderer.toneMapping = G.phase === 'menu' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  if (G.phase === 'menu') { updateLobby(renderer, dt, now / 1000); return; }
  if ((G.phase === 'play' && !paused) || G.phase === 'spectate') step(dt);
  updateSpectate();
  updateCamera(camera, dt);
  drawCharacters(actors, camera.position, now / 1000);
  updateLoot(now / 1000, camera.position);
  updateFx(G.phase === 'play' && !paused ? dt : 0);
  updateWater(now / 1000);
  // Unopened chests nearby glitter gold.
  if (G.phase !== 'menu') for (const c of getChests()) {
    if (c.open || c.ammo) continue;
    const dx = c.pos.x - camera.position.x, dz = c.pos.z - camera.position.z;
    if (dx * dx + dz * dz > 1600 || Math.random() > dt * 6) continue;
    sparkle.set(c.pos.x + (Math.random() - 0.5) * 1.2, c.pos.y + 0.5 + Math.random() * 0.6, c.pos.z + (Math.random() - 0.5) * 0.8);
    burst(sparkle, Math.random() < 0.5 ? 0xffe27a : 0xfff6c8, 1, 0.4, 1.6);
  }
  updateGrass(camera.position, now / 1000, camera.position.y < 90);
  updateHud(dt);
  // Sun shadows follow the camera's focus.
  const focus = p.state === 'bus' ? G.bus.pos : p.pos;
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(SUN_DIR, 200);
  G.dome.position.copy(camera.position);
  // Inside the storm: purple haze closes in.
  const storming = (G.phase === 'play' || G.phase === 'spectate') && G.storm && G.storm.phase >= 0 && inStorm(camera.position);
  stormMix += ((storming ? 1 : 0) - stormMix) * Math.min(1, dt * 3);
  $('stormTint').style.opacity = stormMix.toFixed(2);
  scene.fog.color.copy(FOG_CLEAR).lerp(FOG_STORM, stormMix);
  scene.fog.near = 240 - stormMix * 220; scene.fog.far = 1050 - stormMix * 900;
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
  updateVending();
  updateRockets(dt);
  updateThrowables(dt);
  updateStorm(dt);
  updateDrops(dt);
  if (!G.ended && p().state !== 'dead' && aliveCount() === 1) endMatch(true);
}
const p = () => G.player;

G.phase = 'menu';
boot();
setLobbyReady();
requestAnimationFrame(frame);

// Test hooks for automated checks.
window.__stormfall = { G, step, startMatch, rollGun, ammoFor, ctl, camera, nearby: (x, z, r, f) => nearbyT(x, z, r, f) };

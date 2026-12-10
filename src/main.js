// Entry point: renderer, scene, match flow and the frame loop.
import * as THREE from 'three';
import { BOTS, MATS } from './config.js';
import { G, aliveCount } from './state.js';
import { initTerrain, buildTerrain, updateWater, noReflect } from './world/terrain.js';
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
import { initLeaves, updateLeaves } from './world/leaves.js';
import { leafTime } from './world/structures.js';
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
const SKY = new THREE.Color('#78bff5');
scene.background = SKY;
scene.fog = new THREE.Fog(new THREE.Color('#c6defa'), 260, 1150);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 2000);

scene.add(new THREE.HemisphereLight(0xc4e0ff, 0x6f7f4a, 1.55));
// Late-afternoon sun: warm, fairly low, long shadows.
const sun = new THREE.DirectionalLight(0xffd7a0, 3.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 400 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(0.62, 0.58, 0.34).normalize();
G.sunDir = SUN_DIR;
// Soft fill from the opposite side so shadowed faces stay cool and readable.
const fill = new THREE.DirectionalLight(0x9ec4ff, 0.55);
fill.position.set(-0.6, 0.4, -0.4);
scene.add(fill);

// Sky dome: deep blue overhead, a warm glow on the horizon toward the sun.
{
  const geo = new THREE.SphereGeometry(1500, 48, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color('#1f63d6') }, mid: { value: new THREE.Color('#78bff5') }, low: { value: new THREE.Color('#d9ecff') },
      warm: { value: new THREE.Color('#ffc98f') }, sunDir: { value: SUN_DIR },
    },
    vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 warm; uniform vec3 sunDir; varying vec3 vp;
      void main(){
        vec3 d = normalize(vp); float h = d.y;
        vec3 c = h > 0. ? mix(mid, top, pow(smoothstep(0., .75, h), .8)) : mix(mid, low, smoothstep(0., -.25, h));
        vec2 sh = normalize(sunDir.xz + 1e-4); float toward = max(dot(normalize(d.xz + 1e-4), sh), 0.);
        float band = exp(-abs(h) * 7.);
        c = mix(c, warm, band * (.25 + .55 * pow(toward, 3.)));
        float s = max(dot(d, sunDir), 0.);
        c += vec3(1., .9, .7) * (pow(s, 1200.) * 4. + pow(s, 60.) * .35 + pow(s, 8.) * .18);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.renderOrder = -1;
  scene.add(dome);
  G.dome = dome;
  // Big cumulus clouds: puffs drawn bright on top and shaded blue-grey
  // underneath, stacked into towering clusters with flat bases.
  const puffTex = (seed, shade) => {
    const n = 256, pc = document.createElement('canvas'); pc.width = pc.height = n;
    const g = pc.getContext('2d');
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 26; i++) {
      const a = r() * 6.28, d = r() * 60, x = n / 2 + Math.cos(a) * d * 1.2, y = n / 2 + Math.sin(a) * d * 0.7, rad = 34 + r() * 40;
      const gr = g.createRadialGradient(x, y, rad * 0.2, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(0.6, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    }
    // Light from above: darken lower half, keep alpha.
    g.globalCompositeOperation = 'source-atop';
    const v = g.createLinearGradient(0, n * 0.25, 0, n * 0.85);
    v.addColorStop(0, 'rgba(255,250,240,0)'); v.addColorStop(1, shade);
    g.fillStyle = v; g.fillRect(0, 0, n, n);
    const t = new THREE.CanvasTexture(pc); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const texes = [puffTex(3, 'rgba(150,165,195,.9)'), puffTex(11, 'rgba(160,172,200,.85)'), puffTex(29, 'rgba(140,155,190,.9)')];
  const mats = [];
  for (const t of texes) for (const col of [0xffffff, 0xfff0dc, 0xffdcc0]) mats.push(new THREE.SpriteMaterial({ map: t, fog: false, depthWrite: false, color: col }));
  const sunXZ = new THREE.Vector2(SUN_DIR.x, SUN_DIR.z).normalize();
  for (let i = 0; i < 34; i++) {
    const g = new THREE.Group();
    const a = Math.random() * 6.28, r = 250 + Math.random() * 750;
    // Clouds on the sun's side catch warmer light.
    const warmth = Math.max(0, Math.cos(a) * sunXZ.x + Math.sin(a) * sunXZ.y);
    const n = 9 + (Math.random() * 8 | 0), wide = 1 + Math.random();
    for (let k = 0; k < n; k++) {
      const tier = k / n;
      const tone = warmth > 0.6 && tier > 0.4 ? 2 : warmth > 0.3 ? 1 : 0;
      const m = new THREE.Sprite(mats[(k % 3) * 3 + tone]);
      const sz = (55 + Math.random() * 45) * (1.15 - tier * 0.45);
      m.scale.set(sz * 1.4, sz, 1);
      m.position.set((Math.random() - 0.5) * 90 * wide * (1 - tier * 0.6), tier * 70 + Math.random() * 12, (Math.random() - 0.5) * 50);
      g.add(m);
    }
    g.position.set(Math.cos(a) * r, 190 + Math.random() * 110, Math.sin(a) * r);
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
  buildTerrain(scene, SUN_DIR);
  initStructures(scene);
  noReflect.push(initGrass(scene), initLeaves(scene));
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
const FOG_CLEAR = new THREE.Color('#c6defa'), FOG_STORM = new THREE.Color('#6a2fb8');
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
  leafTime.value = now / 1000;
  if (G.phase !== 'menu') updateLeaves(camera, dt, now / 1000);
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
  scene.fog.near = 260 - stormMix * 240; scene.fog.far = 1150 - stormMix * 1000;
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

// Entry point: renderer, scene, match flow and the frame loop.
import * as THREE from 'three';
import { BOTS, MATS } from './config.js';
import { G, aliveCount, teamsLeft, teamSize, teamed, teamName } from './state.js';
import { initTerrain, buildTerrain, updateWater, noReflect, setWaterSun, setWaterMirror } from './world/terrain.js';
import { initSquad, resetSquadMatch, updateSquad } from './squad.js';
import { initSky, updateSky, SUN_DIR, FOG_BASE } from './sky.js';
import { onGfxChange, cycleGfx, gfxChoice, watchFps } from './quality.js';
import { STORM, QUICK_SCALE, BUS_TIME } from './config.js';
import { LOOKS as LOOKS_N, nearby as nearbyT } from './world/structures.js';
import { lodProps, initStructures, flushStructures, updateBuilds, clearWorld, makeGhost, onBreak, pieceCenter } from './world/structures.js';
import { generateWorld, spawnLoot } from './world/mapgen.js';
import { height as heightT } from './world/terrain.js';
import { Actor } from './entities/actor.js';
import { initCharacters, assignLook, drawCharacters } from './entities/characters.js';
import { initLoot, clearLoot, updateLoot, resetChestColors, rollGun, ammoFor, getChests } from './items.js';
import { initFx, updateFx, clearFx, debris, burst } from './fx.js';
import { updateVending, spillPinata } from './world/vending.js';
import { initAudio, sfx } from './audio.js';
import { initStorm, resetStorm, updateStorm, updateDrops, clearDrops, inStorm } from './storm.js';
import { initBus, resetBus, updateBus, hideBus } from './bus.js';
import { initBot, updateBot } from './bots.js';
import { updateRockets, damageActor, explode, castRay } from './combat.js';
import { initVehicles, resetVehicles, updateVehicles, drawVehicles, getVehicles } from './vehicles.js';
import { updateThrowables, clearThrowables } from './throwables.js';
import { initGrass, updateGrass, resetGrass, setGrassRange } from './world/grass.js';
import { initLeaves, updateLeaves, setLeaves } from './world/leaves.js';
import { leafTime } from './world/structures.js';
import { initInput, requestLock, updatePlayer, updateCamera, ctl } from './player.js';
import { setupSquadHud, updateSquadHud, initHud, updateHud, toast, feed, flashHurt, hitMarker, showHud, showMap } from './ui/hud.js';
import { initLobby, updateLobby, showLobby, getLook, setLobbyReady } from './ui/lobby.js';
import { randomLook } from './entities/characters.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Filmic tone mapping with a saturation boost, done in the shader (a CSS
// filter on the canvas costs a full-screen pass every frame).
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  'vec3 CustomToneMapping( vec3 color ) { vec3 c = ACESFilmicToneMapping( color ); float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); c = mix( vec3( l ), c, 1.16 ); c = ( c - 0.5 ) * 1.04 + 0.5; return clamp( c, 0.0, 1.0 ); }');
renderer.toneMapping = THREE.CustomToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
G.scene = scene;
scene.background = new THREE.Color('#78bff5');
scene.fog = new THREE.Fog(new THREE.Color('#c6defa'), 260, 1150);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 2000);
const { sun, envMap } = initSky(scene, renderer);
G.sunDir = SUN_DIR;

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

// How far through the match's day we are: 0 afternoon, 1 sunset.
const STORM_TOTAL = STORM.reduce((n, [w, s]) => n + w + s, 0);
function dayT() {
  if (G.phase === 'menu') return 0;
  return Math.min(1, G.time / (BUS_TIME + STORM_TOTAL * (G.quick ? QUICK_SCALE : 1)));
}

function applyGfx(level) {
  const hi = level === 'high', lo = level === 'low';
  renderer.setPixelRatio(hi ? Math.min(devicePixelRatio, 1.5) : lo ? 0.75 : 1);
  resize();
  sun.castShadow = !lo;
  const sz = hi ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== sz) { sun.shadow.mapSize.set(sz, sz); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  setWaterMirror(hi);
  setGrassRange(hi ? 34 : lo ? 0 : 24);
  setLeaves(!lo);
  const b = $('gfxBtn');
  if (b) b.textContent = 'Graphics: ' + gfxChoice()[0].toUpperCase() + gfxChoice().slice(1) + (gfxChoice() === 'auto' ? ` (${level})` : '');
}

// ---------- setup ----------
function boot() {
  initTerrain();
  buildTerrain(scene, SUN_DIR, envMap);
  initStructures(scene);
  noReflect.push(initGrass(scene), initLeaves(scene));
  initCharacters(scene);
  initLoot(scene);
  initStorm(scene);
  initSquad(scene);
  initBus(scene);
  initVehicles(scene);
  G.damage = damageActor;
  G.explode = explode;
  initFx(scene, camera, $('dmgnums'));
  initInput(canvas);
  ctl.ghost = makeGhost(scene);
  onGfxChange(applyGfx);
  $('gfxBtn').onclick = () => cycleGfx();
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
  resetVehicles();
  clearDrops();
  clearFx();
  for (const r of G.rockets) scene.remove(r.mesh);
  G.rockets.length = 0;
  clearThrowables();
  G.time = 0;
  G.spectate = null;
  resetBus();
  resetStorm();
  // Teams of 1–4 in join order: you are always on team 0 with bot teammates.
  const size = teamSize();
  actors.forEach((a, i) => {
    a.reset();
    a.team = Math.floor(i / size);
    a.mate = a.team === 0 && !a.isPlayer;
    assignLook(a, i, a.isPlayer ? getLook() : randomLook());
    if (!a.isPlayer) initBot(a);
  });
  G.teamWon = false;
  resetSquadMatch();
  setupSquadHud();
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

G.onKnock = (t, by) => {
  feed(t, by, 'knock');
  if (t.isPlayer) toast('You were knocked down! Crawl to your squad', 'warn');
  else if (t.mate) toast(`${t.name} is down. Hold E next to them to revive`, 'warn');
  else if (by?.isPlayer) { toast(`Knocked ${t.name}`, 'elim'); sfx.elim(); }
};
G.onRevive = (t, by) => {
  if (t.isPlayer) toast(`${by.name} revived you!`, 'loot');
  else toast(by.isPlayer ? `You revived ${t.name}` : `${by.name} revived ${t.name}`, 'loot');
};
G.onCard = (c, by) => {
  if (by.isPlayer) toast(`Got ${c.owner.name}'s reboot card. Take it to a Reboot Van (blue on the map)`, 'loot');
  else if (c.owner.isPlayer) toast(`${by.name} grabbed your reboot card`, 'loot');
};
G.onReboot = (o) => {
  if (o.isPlayer) {
    G.phase = 'play'; G.ended = false; G.spectate = null;
    $('spec').hidden = true; $('end').hidden = true;
    showHud(true); requestLock();
    toast('You were rebooted! Glide down and get back in the fight', 'elim');
  } else toast(`${o.name} was rebooted`, 'loot');
};

function onKill(victim, killer, kind) {
  feed(victim, killer, kind);
  if (killer && killer.isPlayer && !victim.isPlayer) { toast(`Eliminated ${victim.name}`, 'elim'); sfx.elim(); }
  if (victim.mate) toast(`${victim.name} is down`, 'warn');
  if (victim.isPlayer) {
    const mate = actors.find((a) => a.mate && a.alive);
    G.spectate = mate || (killer && killer.alive && killer !== victim ? killer : null);
    if (mate) {
      // Your squad can still bring you back.
      G.phase = 'spectate';
      toast('Eliminated. A teammate can grab your reboot card and reboot you at a Reboot Van', 'warn');
    } else setTimeout(() => endMatch(false), 1600);
  }
  else if (G.spectate === victim) setTimeout(() => { if (G.spectate === victim) pickSpectate(killer && killer.alive ? killer : null, 0); }, 1200);
}

// ---------- spectating ----------
function alive() { return actors.filter((a) => a.alive && !a.isPlayer); }
function pickSpectate(pref, dir) {
  const list = alive();
  if (!list.length) { G.spectate = null; return; }
  if (pref && pref.alive) { G.spectate = pref; return; }
  // Watch your squad while any of them are alive.
  const mate = list.find((a) => a.mate);
  if (mate && !dir && !(G.spectate && G.spectate.alive && G.spectate.mate)) { G.spectate = mate; return; }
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
  if (teamsLeft().size <= 1 && !G.winShown && !G.teamWon) {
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
  const squad = teamed(), tn = teamName();
  $('endTitle').textContent = won ? (squad ? `${tn} Victory!` : 'Last One Standing!') : `#${place}`;
  $('endSub').textContent = won
    ? `${squad ? `Your ${tn.toLowerCase()} won` : 'Last one standing'} with ${p.kills} elimination${p.kills === 1 ? '' : 's'}.`
    : `You placed ${place} of 100 with ${p.kills} elimination${p.kills === 1 ? '' : 's'}.` + (squad && actors.some((a) => a.mate && a.alive) ? ` Your ${teamName().toLowerCase()} is still fighting.` : '');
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
const FOG_CLEAR = FOG_BASE, FOG_STORM = new THREE.Color('#6a2fb8');
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const p = G.player;
  const paused = G.phase === 'play' && !ctl.locked && !ctl.fallback && !G.noPause;
  $('paused').hidden = !paused;
  renderer.toneMapping = G.phase === 'menu' ? THREE.NoToneMapping : THREE.CustomToneMapping;
  if (G.phase === 'menu') { updateLobby(renderer, dt, now / 1000); return; }
  if ((G.phase === 'play' && !paused) || G.phase === 'spectate') step(dt);
  updateSpectate();
  updateCamera(camera, dt);
  drawVehicles();
  drawCharacters(actors, camera.position, now / 1000, camera);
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
  updateSquadHud(camera);
  // Sun shadows follow the camera's focus.
  const focus = p.state === 'bus' ? G.bus.pos : p.pos;
  updateSky(dayT(), focus, camera.position, dt);
  setWaterSun(sun.color);
  if (G.phase === 'play' && !paused && watchFps(dt)) toast('Graphics lowered for smoother play', 'warn');
  // Inside the storm: purple haze closes in.
  const storming = (G.phase === 'play' || G.phase === 'spectate') && G.storm && G.storm.phase >= 0 && inStorm(camera.position);
  stormMix += ((storming ? 1 : 0) - stormMix) * Math.min(1, dt * 3);
  $('stormTint').style.opacity = stormMix.toFixed(2);
  scene.fog.color.copy(FOG_CLEAR).lerp(FOG_STORM, stormMix);
  scene.fog.near = 260 - stormMix * 240; scene.fog.far = 1150 - stormMix * 1000;
  lodProps(camera.position);
  flushStructures();
  renderer.render(scene, camera);
}

export function step(dt) {
  G.time += dt;
  updateBus(dt);
  updatePlayer(dt, camera);
  for (let i = 1; i < actors.length; i++) updateBot(actors[i], dt);
  updateVehicles(dt);
  // Anyone still aboard when the blimp leaves is dropped.
  if (G.bus.done) for (const a of actors) if (a.state === 'bus') { a.state = 'sky'; a.pos.copy(G.bus.to); a.pos.y -= 10; }
  updateBuilds(dt);
  updateVending();
  updateRockets(dt);
  updateThrowables(dt);
  updateStorm(dt);
  updateDrops(dt);
  updateSquad(dt);
  // Whole squad gone while you were waiting on a reboot.
  if (teamed() && p().state === 'dead' && !G.ended && !actors.some((a) => a.mate && a.alive) && !G.teamWon) endMatch(false);
  const teams = teamsLeft();
  if (teams.size === 1 && teams.has(p().team) && !G.teamWon && G.bus.done) {
    G.teamWon = true;
    if (p().state !== 'dead') endMatch(true);
    else { // You fell but your squad finished it.
      $('endTitle').textContent = `${teamName()} Victory!`;
      $('endSub').textContent = `Your ${teamName().toLowerCase()} won. You had ${p().kills} elimination${p().kills === 1 ? '' : 's'}.`;
      toast(`Your ${teamName().toLowerCase()} won!`, 'elim');
      saveWin();
      setTimeout(showResults, 3000);
    }
  }
}
function saveWin() {
  try { const r = JSON.parse(localStorage.getItem('stormfall3d-rec') || '{}'); r.wins = (r.wins || 0) + 1; r.best = 1; localStorage.setItem('stormfall3d-rec', JSON.stringify(r)); } catch { /* ignore */ }
}
const p = () => G.player;

G.phase = 'menu';
boot();
setLobbyReady();
requestAnimationFrame(frame);

// Test hooks for automated checks.
window.__stormfall = { G, step, castRay, vehicles: getVehicles, H: (x, z) => heightT(x, z), startMatch, rollGun, ammoFor, ctl, camera, renderer, nearby: (x, z, r, f) => nearbyT(x, z, r, f) };

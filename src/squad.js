// Squad rules: getting knocked down instead of eliminated, reviving,
// reboot cards and reboot vans. Only active in Squad matches.
//
// Knocked: you crawl slowly, can't shoot or build, and bleed out over about
// 30 seconds. A teammate holding E next to you for 5 seconds stands you back
// up. If your whole squad is down, everyone down is eliminated.
// Eliminated: you drop a reboot card. A teammate who picks it up (walk over
// it within 90 seconds) and holds E at a reboot van for 4 seconds brings you
// back, dropping from the sky above the van with a pistol.
import * as THREE from 'three';
import { G, sameTeam } from './state.js';
import { height, isLand } from './world/terrain.js';
import { POIS } from './world/pois.js';
import { WEAPONS } from './config.js';
import { kill } from './combat.js';

export const REVIVE_T = 5, REBOOT_T = 4, CARD_LIFE = 90, VAN_CD = 45;
const BLEED = 3.2;
let scene = null, vans = [], cards = [];
let vanGeo, mats, cardGeo, cardMat, beamGeo, beamMat;

export const getVans = () => vans;
export const getCards = () => cards;

export function initSquad(sc) {
  scene = sc;
  vanGeo = new THREE.BoxGeometry(1, 1, 1);
  mats = {
    body: new THREE.MeshLambertMaterial({ color: 0xe9eef3 }),
    stripe: new THREE.MeshLambertMaterial({ color: 0x2b78d6 }),
    dark: new THREE.MeshLambertMaterial({ color: 0x2b3440 }),
    glass: new THREE.MeshLambertMaterial({ color: 0x9fd4f2, emissive: 0x1b3550 }),
    glow: new THREE.MeshBasicMaterial({ color: 0x5cc8ff, toneMapped: false }),
    off: new THREE.MeshBasicMaterial({ color: 0x55606a }),
  };
  cardGeo = new THREE.BoxGeometry(0.55, 0.36, 0.04);
  cardMat = new THREE.MeshBasicMaterial({ color: 0x6fd0ff, toneMapped: false });
  beamGeo = new THREE.CylinderGeometry(0.5, 0.9, 1, 10, 1, true).translate(0, 0.5, 0);
  beamMat = new THREE.MeshBasicMaterial({ color: 0x4fb8ff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
}

function box(g, mat, x, y, z, sx, sy, sz) {
  const m = new THREE.Mesh(vanGeo, mat);
  m.position.set(x, y, z); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
  return m;
}

// A boxy van with a dish on the roof and a light that glows when it's ready.
function makeVan(x, z, yaw) {
  const g = new THREE.Group();
  box(g, mats.body, 0, 1.45, 0.4, 2.3, 2.1, 3.6);
  box(g, mats.body, 0, 1.05, -2, 2.2, 1.3, 1.4);
  box(g, mats.glass, 0, 1.55, -2.45, 1.9, 0.6, 0.5);
  box(g, mats.stripe, 0, 1.25, 0.4, 2.34, 0.28, 3.64);
  for (const [wx, wz] of [[-1.05, -1.8], [1.05, -1.8], [-1.05, 1.5], [1.05, 1.5]]) box(g, mats.dark, wx, 0.42, wz, 0.3, 0.8, 0.8);
  box(g, mats.dark, 0, 2.65, 0.8, 0.25, 0.4, 0.25);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mats.body);
  dish.position.set(0, 3.05, 0.8); dish.rotation.x = -0.6; dish.castShadow = true;
  g.add(dish);
  const light = box(g, mats.glow, 0, 2.6, -0.6, 0.5, 0.25, 0.5);
  const panel = box(g, mats.glow, 1.17, 1.7, 0.6, 0.02, 0.7, 1.4);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.scale.set(1, 60, 1); beam.position.y = 3;
  g.add(beam);
  g.position.set(x, height(x, z), z);
  g.rotation.y = yaw;
  scene.add(g);
  return { x, z, y: g.position.y, g, light, panel, beam, cd: 0, t: 0, tick: 0 };
}

export function resetSquadMatch() {
  for (const v of vans) scene.remove(v.g);
  for (const c of cards) scene.remove(c.mesh);
  vans = []; cards = [];
  if (!G.settings.squad) return;
  // One van on the edge of most named places.
  for (const p of POIS) {
    if (p.base > 0) continue;
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * 6.28, r = p.r + 10 + Math.random() * 10;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (!isLand(x, z) || Math.abs(height(x + 3, z) - height(x - 3, z)) > 1.5 || Math.abs(height(x, z + 3) - height(x, z - 3)) > 1.5) continue;
      vans.push(makeVan(x, z, Math.random() * 6.28));
      break;
    }
  }
}

const standing = (o) => o.alive && !o.down;
const mateUp = (a) => G.actors.some((o) => o !== a && sameTeam(o, a) && standing(o));

// Called when someone's health runs out. Returns true if they were knocked
// down instead of eliminated.
export function tryKnock(t, from) {
  if (!G.settings.squad || t.down || !mateUp(t)) return false;
  t.down = true; t.hp = 100; t.sh = 0;
  t.heal = null; t.reloadT = 0; t.emoteT = 0; t.reviveT = 0; t.burstLeft = 0;
  t.downBy = from && from !== t ? from : t.lastShooter;
  G.onKnock?.(t, t.downBy);
  return true;
}

// Called from kill(): leave a reboot card if a teammate could use it.
export function onEliminated(t) {
  t.down = false;
  if (!G.settings.squad || !G.actors.some((o) => o !== t && sameTeam(o, t) && o.alive)) return;
  const mesh = new THREE.Mesh(cardGeo, cardMat);
  mesh.position.set(t.pos.x, t.pos.y + 1, t.pos.z);
  scene.add(mesh);
  cards.push({ owner: t, x: t.pos.x, y: t.pos.y, z: t.pos.z, t: G.time, holder: null, mesh });
}

export function downedMateNear(a, r) {
  let best = null, bd = r * r;
  for (const o of G.actors) {
    if (o === a || !o.down || !o.alive || !sameTeam(o, a)) continue;
    const d = o.pos.distanceToSquared(a.pos);
    if (d < bd && Math.abs(o.pos.y - a.pos.y) < 2) { bd = d; best = o; }
  }
  return best;
}

// One frame of holding revive on `t`. Returns progress 0..1.
export function reviveTick(a, t, dt) {
  t.reviveTick = G.time;
  t.reviveT = (t.reviveT || 0) + dt;
  a.reviving = G.time;
  if (t.reviveT >= REVIVE_T) {
    t.down = false; t.hp = 30; t.sh = 0; t.reviveT = 0;
    G.onRevive?.(t, a);
    return 1;
  }
  return t.reviveT / REVIVE_T;
}

export const heldCards = (a) => cards.filter((c) => c.holder === a);
export function vanNear(a, r) {
  for (const v of vans) if (v.cd <= 0 && Math.hypot(v.x - a.pos.x, v.z - a.pos.z) < r && Math.abs(v.y - a.pos.y) < 3) return v;
  return null;
}
export function nearestVan(a) {
  let best = null, bd = 1e18;
  for (const v of vans) { if (v.cd > 0) continue; const d = (v.x - a.pos.x) ** 2 + (v.z - a.pos.z) ** 2; if (d < bd) { bd = d; best = v; } }
  return best;
}

// One frame of holding E at a van with cards. Returns progress 0..1.
export function rebootTick(a, v, dt) {
  v.tick = G.time;
  v.t += dt;
  if (v.t < REBOOT_T) return v.t / REBOOT_T;
  v.t = 0; v.cd = VAN_CD;
  for (const c of heldCards(a)) { respawn(c.owner, v); dropCard(c); }
  return 1;
}

function respawn(o, v) {
  o.reset();
  o.down = false;
  o.state = 'sky';
  o.pos.set(v.x, v.y + 70, v.z);
  const pi = WEAPONS.findIndex((w) => w.name === 'Pistol');
  if (pi >= 0) { o.slots[0] = { kind: 'gun', w: pi, rarity: 0, mag: WEAPONS[pi].mag }; o.ammo.L = 48; }
  if (o.ai) { o.ai.dropX = v.x + (Math.random() - 0.5) * 8; o.ai.dropZ = v.z + (Math.random() - 0.5) * 8; o.ai.enemy = null; o.ai.goal = null; }
  G.onReboot?.(o);
}

function dropCard(c) { scene.remove(c.mesh); cards = cards.filter((x) => x !== c); }

export function updateSquad(dt) {
  if (!G.settings.squad) return;
  for (const a of G.actors) {
    if (!a.down || !a.alive) continue;
    // A revive in progress stops when the reviver lets go.
    if (a.reviveT && G.time - (a.reviveTick || 0) > 0.25) a.reviveT = 0;
    if (!(a.reviveT > 0) && !(a.isPlayer && G.god)) a.hp -= BLEED * dt;
    if (a.hp <= 0 || !mateUp(a)) kill(a, a.downBy, a.hp <= 0 ? 'bleed' : null);
  }
  for (const c of [...cards]) {
    if (c.holder) { if (!c.holder.alive) dropCard(c); continue; }
    if (G.time - c.t > CARD_LIFE || !G.actors.some((o) => o.alive && sameTeam(o, c.owner))) { dropCard(c); continue; }
    c.mesh.position.y = c.y + 1 + Math.sin(G.time * 3) * 0.15;
    c.mesh.rotation.y += dt * 2.5;
    for (const o of G.actors) {
      if (!standing(o) || !sameTeam(o, c.owner) || o.state !== 'ground') continue;
      if (Math.hypot(o.pos.x - c.x, o.pos.z - c.z) < 1.7 && Math.abs(o.pos.y - c.y) < 2.2) {
        c.holder = o; c.mesh.visible = false;
        G.onCard?.(c, o);
        break;
      }
    }
  }
  for (const v of vans) {
    if (v.t > 0 && G.time - v.tick > 0.25) v.t = 0;
    if (v.cd > 0) v.cd -= dt;
    const ready = v.cd <= 0;
    v.light.material = v.panel.material = ready ? mats.glow : mats.off;
    v.beam.visible = ready && cards.some((c) => c.holder);
  }
}

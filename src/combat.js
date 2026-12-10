// Shooting, melee, damage, eliminations, rockets.
import * as THREE from 'three';
import { WEAPONS, CONSUMABLES } from './config.js';
import { G, aliveCount, sameTeam } from './state.js';
import { tryKnock, onEliminated } from './squad.js';
import { rayStructures, damagePiece, damageProp, nearby, pieceCenter } from './world/structures.js';
import { rayTerrain } from './world/terrain.js';
import { dropLoot } from './items.js';
import { tracer, burst, explosion, damageNumber, muzzle, poof, shieldBreak } from './fx.js';
import { sfx } from './audio.js';
import { rayVehicles, damageVehicle, getVehicles } from './vehicles.js';

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
const SPHERES = [[0.5, 0.36, 0], [1.15, 0.42, 0], [1.78, 0.27, 1]]; // [y, r, head]

// Nearest actor hit along a ray: { t, actor, head } or null.
export function rayActors(o, d, max, skip) {
  let best = null, bt = max;
  for (const a of G.actors) {
    if (a === skip || !a.alive || a.state === 'bus') continue;
    // Coarse reject: distance from the ray to the actor's middle.
    v1.set(a.pos.x - o.x, a.pos.y + 1 - o.y, a.pos.z - o.z);
    const along = v1.dot(d);
    if (along < -1 || along > bt + 1) continue;
    if (v1.lengthSq() - along * along > 4) continue;
    for (const [y, r, head] of SPHERES) {
      v1.set(o.x - a.pos.x, o.y - a.pos.y - y, o.z - a.pos.z);
      const b = v1.dot(d), c = v1.lengthSq() - r * r, disc = b * b - c;
      if (disc < 0) continue;
      const t = -b - Math.sqrt(disc);
      if (t > 0 && t < bt) { bt = t; best = { t, actor: a, head: !!head }; }
    }
  }
  return best;
}

// Everything along a ray. Returns { t, point, actor?, head?, obj?, ground? }.
export function castRay(o, d, max, skip) {
  let t = max, res = { t: max };
  const s = rayStructures(o, d, max);
  if (s && s.t < t) { t = s.t; res = { t, obj: s.obj }; }
  const g = rayTerrain(o, d, t);
  if (g < t) { t = g; res = { t, ground: true }; }
  const v = rayVehicles(o, d, t, skip?.vehicle);
  if (v && v.t < t) { t = v.t; res = { t, vehicle: v.vehicle }; }
  const a = rayActors(o, d, t, skip);
  if (a) { t = a.t; res = { t, actor: a.actor, head: a.head }; }
  res.point = new THREE.Vector3().copy(o).addScaledVector(d, res.t);
  return res;
}

export function losClear(a, b) {
  v2.subVectors(b, a); const len = v2.length(); v2.divideScalar(len);
  if (rayStructures(a, v2, len - 0.5)) return false;
  return rayTerrain(a, v2, len - 0.5) === Infinity;
}

// Tracer colours by rarity: white, green, blue, purple, gold.
const TRACER = [0xfff6d0, 0x9dff7a, 0x7fc8ff, 0xd9a0ff, 0xffd060];
const HITCOLOR = [0xd8a868, 0xc0705f, 0xc7d0da];
function hitObject(obj, dmg, point, attacker, harvest) {
  if (obj.kind === 'piece') {
    burst(point, HITCOLOR[obj.mat], 5, 3, 2);
    if (harvest && !obj.owner) attacker.addMat(obj.mat, obj.mat === 2 ? 6 : 8);
    damagePiece(obj, dmg, (p) => burst(pieceCenter(p), HITCOLOR[p.mat], 6, 4, 3));
  } else {
    burst(point, obj.type === 'tree' ? 0x8b5a2b : obj.type === 'rock' ? 0x999999 : 0xcccccc, 5, 3, 2);
    if (harvest) attacker.addMat(obj.mat, obj.type === 'tree' ? 7 : obj.type === 'rock' ? 7 : 10);
    damageProp(obj, dmg);
  }
  if (harvest && attacker.isPlayer) sfx.pickaxe();
}

export function damageActor(t, dmg, from, head, kind) {
  if (!t.alive || dmg <= 0) return;
  if (t.isPlayer && G.god) return;
  // No friendly fire; bot damage scales with difficulty (and teammates hit harder).
  if (from && from !== t && kind !== 'storm') {
    if (sameTeam(from, t)) return;
    if (from.dmgMul && (from.mate || t.team === G.player.team)) dmg *= from.dmgMul;
  }
  let shieldHit = false;
  if (kind !== 'storm' && t.sh > 0) {
    const s = Math.min(t.sh, dmg); t.sh -= s; dmg -= s; shieldHit = true;
    if (t.sh <= 0 && (from?.isPlayer || t.isPlayer || G.player.pos.distanceTo(t.pos) < 60)) { shieldBreak(t.chest(v3)); if (from?.isPlayer || t.isPlayer) sfx.shieldBreak(); if (t.isPlayer) G.onShieldBreak?.(); }
    if (from && from.isPlayer) damageNumber(t.chest(v3), Math.round(s), head, true);
  }
  t.hp -= dmg;
  if (from && from.isPlayer && dmg > 0) damageNumber(t.chest(v3), Math.round(dmg), head, false);
  if (from && from.isPlayer) { (shieldHit && t.sh > 0 ? sfx.shieldHit : () => sfx.hit(head))(); G.onPlayerHit(head); }
  if (t.isPlayer) G.onPlayerHurt(from);
  t.onHurt?.(from);
  t.lastHit = G.time;
  if (from && from !== t) t.lastShooter = from;
  t.heal = null;
  if (t.hp <= 0) { if (!t.down && kind !== 'bleed' && tryKnock(t, from)) return; kill(t, from, kind); }
}

export function kill(t, from, kind) {
  if (t.state === 'dead') return;
  t.place = aliveCount();
  t.state = 'dead';
  onEliminated(t);
  t.hp = 0;
  const { x, y, z } = t.pos;
  for (const s of t.slots) if (s) dropLoot(s, x, y, z, 1.6);
  for (const k in t.ammo) if (t.ammo[k] > 0) dropLoot({ kind: 'ammo', a: k, n: t.ammo[k] }, x, y, z, 1.6);
  t.mats.forEach((n, m) => { if (n > 0) dropLoot({ kind: 'mat', m, n: Math.min(n, 300) }, x, y, z, 1.6); });
  t.slots = [null, null, null, null, null];
  poof(v3.set(x, y + 1, z));
  const killer = from && from !== t ? from : t.lastShooter && G.time - t.lastHit < 10 ? t.lastShooter : null;
  if (killer) killer.kills++;
  G.onKill(t, killer, kind);
}

export function startReload(a) {
  const it = a.item;
  if (!it || it.kind !== 'gun' || a.reloadT > 0) return;
  const W = WEAPONS[it.w];
  if (it.mag >= W.mag || a.ammo[W.ammo] <= 0) return;
  a.reloadT = W.reload;
  if (a.isPlayer) sfx.reload();
}

export function finishReload(a) {
  const it = a.item;
  if (!it || it.kind !== 'gun') return;
  const W = WEAPONS[it.w];
  const n = Math.min(W.mag - it.mag, a.ammo[W.ammo]);
  it.mag += n; a.ammo[W.ammo] -= n;
}

// Select a slot, applying the swap delay (double-pump rule included).
export function select(a, sel) {
  if (sel === a.sel) return;
  const prev = a.item, next = sel ? a.slots[sel - 1] : null;
  a.sel = sel;
  a.reloadT = 0; a.heal = null; a.burstLeft = 0;
  let delay = 0.25;
  if (prev && next && prev.kind === 'gun' && next.kind === 'gun' && WEAPONS[prev.w].kind === 'sg' && WEAPONS[next.w].kind === 'sg') delay = Math.max(delay, a.fireCd + 0.5);
  a.swapCd = delay;
}

const dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3();
function jitter(base, spread, out) {
  side.crossVectors(base, up);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0); else side.normalize();
  const up2 = v1.crossVectors(side, base).normalize();
  const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
  return out.copy(base).addScaledVector(side, Math.cos(a) * r).addScaledVector(up2, Math.sin(a) * r).normalize();
}

// Fires the held gun from origin toward aimDir (unit). Returns true if fired.
export function fire(a, origin, aimDir) {
  if (a.down) return;
  const it = a.item;
  if (!it || it.kind !== 'gun') return false;
  const W = WEAPONS[it.w];
  // Spin-up (minigun): holding fire winds it up; it fires once wound up and
  // winds down when you let go. Bots skip the wind-up.
  if (W.spin && a.isPlayer) {
    const now = G.time, e = now - (a.spinLast ?? -9), was = a.spin || 0;
    a.spinLast = now;
    a.spin = e < 0.15 ? Math.min(W.spin, was + e) : Math.max(0, was - (e - 0.15) * 0.8);
    if (e >= 0.15 && a.spin < W.spin * 0.5) sfx.spin();
    if (a.spin < W.spin) return false;
  }
  if (a.fireCd > 0 || a.swapCd > 0 || a.reloadT > 0) return false;
  if (it.mag <= 0) { startReload(a); return false; }
  if (W.burst && a.burstLeft <= 0) a.burstLeft = W.burst;
  if (W.slow) { a.fireSlow = W.slow; a.fireSlowT = 0.25; }
  shootOnce(a, origin, aimDir, it, W);
  if (W.burst) { a.burstLeft--; a.fireCd = a.burstLeft > 0 ? 0.07 : 1 / W.rof; }
  else a.fireCd = 1 / W.rof;
  return true;
}

function shootOnce(a, origin, aimDir, it, W) {
  it.mag--;
  const base = W.d[it.rarity];
  const moving = a.moving > 1 ? 1.5 : 1;
  const air = a.grounded ? 1 : 2;
  const spread = (W.spread + a.bloom) * (a.ads ? 0.55 : 1) * moving * air * (a.isPlayer ? 1 : 1.35);
  a.bloom = Math.min(W.maxSpread, a.bloom + W.bloom);
  const dist = a.isPlayer ? 0 : G.player ? G.player.pos.distanceTo(a.pos) : 999;
  sfx.shot(W.kind, dist);
  if (dist < 250) {
    const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), len = { sn: 1.05, sg: 0.95, ar: 0.9, rl: 0.95, smg: 0.6, pi: 0.45, mg: 1.0 }[W.kind] || 0.8;
    muzzle(v3.set(a.pos.x + fx * len + Math.cos(a.yaw) * 0.12, a.pos.y + 1.35 + aimDir.y * len, a.pos.z + fz * len - Math.sin(a.yaw) * 0.12), W.kind === 'sg' || W.kind === 'rl');
  }
  if (W.kind === 'rl') {
    jitter(aimDir, spread, dir);
    G.rockets.push({ pos: origin.clone(), vel: dir.clone().multiplyScalar(W.speed), owner: a, dmg: base, life: 8, mesh: null });
    return;
  }
  const n = W.pellets || 1;
  for (let k = 0; k < n; k++) {
    jitter(aimDir, spread, dir);
    const hit = castRay(origin, dir, W.range, a);
    if (dist < 300 || a.isPlayer) tracer(v1.copy(origin).addScaledVector(dir, 0.8), hit.point, TRACER[it.rarity], W.kind === 'sn' ? 0.25 : 0.08);
    const per = base / n;
    const fall = hit.t < W.fall ? 1 : Math.max(0.5, 1 - ((hit.t - W.fall) / Math.max(1, W.range - W.fall)) * 0.6);
    if (hit.actor) damageActor(hit.actor, per * fall * (hit.head ? W.hs : 1), a, hit.head, 'gun');
    else if (hit.obj) hitObject(hit.obj, per * (W.structMul || 1), hit.point, a, false);
    else if (hit.vehicle) { damageVehicle(hit.vehicle, per * Math.min(2, W.structMul || 1), a); burst(hit.point, 0xffd9a0, 4, 3, 2); }
    else if (hit.ground) burst(hit.point, 0x9b8b6b, 2, 2, 1);
  }
}

// Melee swing with the pickaxe.
export function swing(a, origin, aimDir, structuresOnly = false) {
  if (a.down) return;
  if (a.fireCd > 0 || a.swapCd > 0) return false;
  a.fireCd = 0.45; a.swingT = 0.25;
  const hit = castRay(origin, aimDir, a.isPlayer ? 4.2 : 3.4, a);
  if (structuresOnly && hit.actor) return true;
  if (hit.t >= (a.isPlayer ? 4.2 : 3.4)) return true;
  if (hit.actor) damageActor(hit.actor, 20, a, false, 'melee');
  else if (hit.vehicle) { damageVehicle(hit.vehicle, 25, a); burst(hit.point, 0xcccccc, 5, 3, 2); if (a.isPlayer) sfx.pickaxe(); }
  else if (hit.obj) hitObject(hit.obj, hit.obj.kind === 'piece' && hit.obj.owner ? 50 : 34, hit.point, a, true);
  return true;
}

// Consumables: start using the item in the selected slot.
export function canUse(a, it) {
  const C = CONSUMABLES[it.c];
  if (C.throw) return false;
  if (C.hp && a.hp < C.hpCap) return true;
  if (C.sh && a.sh < C.shCap) return true;
  return false;
}
export function startHeal(a) {
  if (a.down) return;
  const it = a.item;
  if (!it || it.kind !== 'cons' || a.heal || a.swapCd > 0) return false;
  if (!canUse(a, it)) return false;
  a.heal = { t: CONSUMABLES[it.c].t, slot: a.sel };
  if (a.isPlayer) sfx.heal();
  return true;
}
export function tickHeal(a, dt) {
  if (!a.heal) return;
  if (a.sel !== a.heal.slot) { a.heal = null; return; }
  a.heal.t -= dt;
  if (a.heal.t > 0) return;
  const it = a.item;
  const C = CONSUMABLES[it.c];
  if (C.hp) a.hp = Math.max(a.hp, Math.min(C.hpCap, a.hp + C.hp));
  if (C.sh) a.sh = Math.max(a.sh, Math.min(C.shCap, a.sh + C.sh));
  it.n--;
  if (it.n <= 0) { a.slots[a.sel - 1] = null; a.sel = 0; }
  a.heal = null;
}

export function updateRockets(dt) {
  for (let i = G.rockets.length - 1; i >= 0; i--) {
    const r = G.rockets[i];
    if (!r.mesh) {
      r.mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.8, 8).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x556b2f }));
      G.scene.add(r.mesh);
    }
    const step = r.vel.length() * dt;
    dir.copy(r.vel).normalize();
    const hit = castRay(r.pos, dir, step, r.owner);
    r.life -= dt;
    if (hit.t < step || r.life <= 0) {
      explode(hit.t < step ? hit.point : r.pos, r.owner, r.dmg);
      G.scene.remove(r.mesh); r.mesh.geometry.dispose();
      G.rockets.splice(i, 1);
      continue;
    }
    burst(r.pos, 0xaaaaaa, 1, 0.5, 0.5);
    r.pos.addScaledVector(r.vel, dt);
    r.mesh.position.copy(r.pos);
    r.mesh.lookAt(v1.copy(r.pos).add(r.vel));
  }
}

export function explode(p, owner, dmg, radius = 5) {
  explosion(p, radius);
  sfx.boom(G.player ? G.player.pos.distanceTo(p) : 0);
  const hits = [];
  nearby(p.x, p.z, radius + 2, (o) => {
    if (o.kind === 'piece') { if (pieceCenter(o).distanceTo(p) < radius + 1.5) hits.push(o); }
    else if (Math.hypot(o.x - p.x, o.z - p.z) < radius) hits.push(o);
  });
  for (const o of hits) o.kind === 'piece' ? damagePiece(o, 600) : damageProp(o, 600);
  for (const v of getVehicles()) {
    const d = v.pos.distanceTo(p);
    if (d < radius + 2) damageVehicle(v, 600 * (1 - Math.max(0, d - 2) / radius * 0.7), owner);
  }
  for (const a of G.actors) {
    if (!a.alive) continue;
    const d = a.chest(v2).distanceTo(p);
    if (d < radius) damageActor(a, dmg * (1 - (d / radius) * 0.6), owner, false, 'blast');
  }
}


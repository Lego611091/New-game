// Offline opponents: drop, loot, rotate with the storm, fight, wall off.
import * as THREE from 'three';
import { WEAPONS, ISLAND_R, CONSUMABLES } from './config.js';
import { G, sameTeam, teamed, teamSize } from './state.js';
import { getCards, heldCards, nearestVan, reviveTick, rebootTick } from './squad.js';
import { rand, weighted } from './rng.js';
import { POIS } from './world/pois.js';
import { isLand, height } from './world/terrain.js';
import { moveActor } from './entities/actor.js';
import { routeT, jumpFromBus } from './bus.js';
import { fire, swing, select, startReload, finishReload, startHeal, tickHeal, canUse, losClear, damageActor } from './combat.js';
import { lootNear, removeLoot, giveItem, getChests, openChest, dropLoot } from './items.js';
import { rayStructures } from './world/structures.js';
import { buildSpec, build } from './building.js';
import { isThrowable, useThrowable, lobDir } from './throwables.js';
import { findPath, levelOf } from './nav.js';

const TIER_W = { S: 3.5, A: 3, B: 2.4, C: 2 };
// How sharp enemy bots are at each difficulty; teammates use MATE.
//   skill: aim error, react: seconds before first shot, sight: metres,
//   build: chance to wall up when shot, dmg: damage against your team.
const DIFF = {
  easy: { skill: [0.45, 0.75], react: [1.4, 2.4], sight: 55, build: 0.2, dmg: 0.55, burst: [0.3, 0.7], rest: [0.8, 1.7] },
  normal: { skill: [0.25, 0.45], react: [0.9, 1.7], sight: 75, build: 0.4, dmg: 0.8, burst: [0.4, 1], rest: [0.5, 1.3] },
  hard: { skill: [0.1, 0.32], react: [0.6, 1.4], sight: 90, build: 0.55, dmg: 1, burst: [0.5, 1.2], rest: [0.4, 1.1] },
};
const MATE = { skill: [0, 0.05], react: [0.2, 0.4], sight: 70, build: 0.75, dmg: 1.3, burst: [0.9, 1.6], rest: [0.12, 0.35] };
const eye = new THREE.Vector3(), tgt = new THREE.Vector3(), d = new THREE.Vector3();

export function initBot(b) {
  const cfg = b.mate ? MATE : DIFF[G.settings.diff] || DIFF.easy;
  b.dmgMul = cfg.dmg;
  const p = Math.random() < 0.72 ? POIS[weighted(POIS.map((q) => TIER_W[q.tier]))] : null;
  let tx, tz;
  if (p) { const a = Math.random() * 6.28, r = Math.random() * p.r * 0.9; tx = p.x + Math.cos(a) * r; tz = p.z + Math.sin(a) * r; }
  else { do { tx = rand(-ISLAND_R, ISLAND_R) * 0.8; tz = rand(-ISLAND_R, ISLAND_R) * 0.8; } while (!isLand(tx, tz)); }
  b.ai = {
    dropX: tx, dropZ: tz,
    jumpAt: Math.max(0.03, Math.min(0.95, routeT(tx, tz) + rand(-0.12, 0.05))),
    think: rand(0, 0.3), goal: null, enemy: null, seen: 0,
    cfg, skill: rand(...cfg.skill), react: rand(...cfg.react), burst: 0, rest: 0, strafe: 1, strafeT: 0,
    ox: rand(-5, 5), oz: rand(-5, 5), jumpDelay: rand(0.2, 1.2),
    stuck: 0, last: new THREE.Vector3(), buildCd: 0, wander: null, digT: 0,
  };
  // Enemy teams drop together: everyone copies their team leader's spot.
  const L = !b.mate && G.actors[b.team * teamSize()];
  if (L && L !== b && L.ai) {
    const x = L.ai.dropX + b.ai.ox * 1.5, z = L.ai.dropZ + b.ai.oz * 1.5, land = isLand(x, z);
    b.ai.dropX = land ? x : L.ai.dropX; b.ai.dropZ = land ? z : L.ai.dropZ;
    b.ai.jumpAt = Math.min(0.97, L.ai.jumpAt + rand(0.005, 0.02));
  }
  b.onHurt = (from) => hurt(b, from);
}

// Teammates land ready to fight: a rare rifle and pump, ammo, mats, shield.
const wi = (name) => WEAPONS.findIndex((w) => w.name === name);
function loadout(b) {
  for (const [name, r] of [['Assault Rifle', 2], ['Pump Shotgun', 2]]) {
    const w = wi(name), i = b.slots.indexOf(null);
    if (w >= 0 && i >= 0) b.slots[i] = { kind: 'gun', w, rarity: r, mag: WEAPONS[w].mag };
  }
  b.ammo.M += 150; b.ammo.S += 30;
  b.mats = [Math.max(b.mats[0], 150), Math.max(b.mats[1], 100), Math.max(b.mats[2], 50)];
  b.sh = Math.max(b.sh, 50);
}

function hurt(b, from) {
  const ai = b.ai;
  if (!from || from === b || sameTeam(from, b)) return;
  if (!ai.enemy || !ai.enemy.alive) { ai.enemy = from; ai.seen = G.time; }
  // Panic wall toward the shooter.
  if (ai.buildCd <= 0 && b.mats.some((m) => m >= 10) && Math.random() < ai.cfg.build && b.state === 'ground') {
    const yaw = Math.atan2(-(from.pos.x - b.pos.x), -(from.pos.z - b.pos.z));
    const mat = b.mats[1] >= 10 ? 1 : b.mats[0] >= 10 ? 0 : 2;
    build(b, buildSpec({ pos: b.pos, yaw, pitch: 0 }, 'wall'), mat);
    if (Math.random() < 0.35) build(b, buildSpec({ pos: b.pos, yaw, pitch: 0 }, 'ramp'), mat);
    ai.buildCd = rand(1.5, 3);
  }
}

function bestWeaponFor(b, dist) {
  let best = -1, score = -1;
  b.slots.forEach((s, i) => {
    if (!s || s.kind !== 'gun') return;
    const W = WEAPONS[s.w];
    if (s.mag <= 0 && b.ammo[W.ammo] <= 0) return;
    let sc = W.d[s.rarity] * (W.pellets ? 0.7 : 1) * Math.min(W.rof, 4);
    if (W.kind === 'sg') sc *= dist < 12 ? 2.2 : dist < 25 ? 0.6 : 0.05;
    if (W.kind === 'sn') sc *= dist > 50 ? 1.5 : 0.25;
    if (W.kind === 'smg' || W.kind === 'pi') sc *= dist < 35 ? 1.2 : 0.5;
    if (W.kind === 'mg') sc *= dist < 45 ? 1.25 : 0.6;
    if (W.kind === 'rl') sc *= dist > 12 ? 0.8 : 0.01;
    if (s.mag <= 0) sc *= 0.3;
    if (sc > score) { score = sc; best = i; }
  });
  return best;
}

function think(b) {
  const ai = b.ai, s = G.storm;
  b.eye(eye);
  // Enemy: keep the current one while visible, otherwise look for the nearest.
  const hasGun = b.slots.some((x) => x && x.kind === 'gun' && (x.mag > 0 || b.ammo[WEAPONS[x.w].ammo] > 0));
  const landed = G.time - (b.landedAt ?? G.time);
  const sight = hasGun ? (landed < 20 ? Math.min(45, ai.cfg.sight) : ai.cfg.sight) : 0;
  const lead = leaderOf(b);
  // Teammates go after whoever is shooting at you.
  if (lead && lead.lastShooter && lead.lastShooter.alive && G.time - lead.lastHit < 5 && !sameTeam(lead.lastShooter, b) &&
    lead.lastShooter.pos.distanceTo(b.pos) < sight && ai.enemy !== lead.lastShooter) { ai.enemy = lead.lastShooter; ai.seen = G.time; ai.acquired = G.time; }
  if (ai.enemy && (!ai.enemy.alive || ai.enemy.pos.distanceTo(b.pos) > Math.max(sight * 1.3, hasGun ? 0 : 6))) ai.enemy = null;
  if (ai.enemy && !hasGun && ai.enemy.item?.kind === 'gun' && ai.enemy.pos.distanceTo(b.pos) > 3) ai.enemy = null;
  if (ai.enemy && !losClear(eye, ai.enemy.chest(tgt))) { if (G.time - ai.seen > 3) ai.enemy = null; }
  else if (ai.enemy) ai.seen = G.time;
  if (!ai.enemy) {
    let best = null, bd = sight * sight;
    for (const o of G.actors) {
      if (o === b || !o.alive || o.state !== 'ground' || sameTeam(o, b)) continue;
      const dd = o.pos.distanceToSquared(b.pos);
      if (dd < bd && losClear(eye, o.chest(tgt))) { bd = dd; best = o; }
    }
    if (best) { ai.enemy = best; ai.seen = G.time; ai.acquired = G.time; }
  }
  // Lob a grenade now and then at someone mid-range, or light a campfire when hurt and alone.
  const gi = b.slots.findIndex((x) => isThrowable(x) && CONSUMABLES[x.c].throw === 'grenade');
  if (ai.enemy && gi >= 0 && b.fireCd <= 0 && Math.random() < 0.06) {
    const dd = ai.enemy.pos.distanceTo(b.pos);
    if (dd > 7 && dd < 22) { b.sel = gi + 1; b.swapCd = 0; useThrowable(b, eye, lobDir(b.pos, ai.enemy.pos, d)); }
  }
  const fi = b.slots.findIndex((x) => isThrowable(x) && CONSUMABLES[x.c].throw === 'campfire');
  if (!ai.enemy && fi >= 0 && b.hp < 60 && b.fireCd <= 0) { b.sel = fi + 1; b.swapCd = 0; useThrowable(b, eye, d); }
  // Weapon choice.
  if (ai.enemy) {
    const w = bestWeaponFor(b, ai.enemy.pos.distanceTo(b.pos));
    if (w >= 0 && b.sel !== w + 1 && !b.burstLeft) select(b, w + 1);
    if (w < 0 && b.sel !== 0) select(b, 0);
  } else {
    const it = b.item;
    if (b.heal) return;
    const needHeal = b.slots.findIndex((x) => x && x.kind === 'cons' && canUse(b, x));
    if (needHeal >= 0 && (b.hp < 75 || b.sh < 50)) { if (b.sel !== needHeal + 1) select(b, needHeal + 1); else startHeal(b); }
    else if (it && it.kind === 'gun' && it.mag < WEAPONS[it.w].mag) startReload(b);
    else if (!it || it.kind === 'cons') { const w = bestWeaponFor(b, 20); if (w >= 0) select(b, w + 1); }
  }
  // Goal: storm first, then loot, then wander toward safety.
  ai.goal = null;
  const out = Math.hypot(b.pos.x - s.cx, b.pos.z - s.cz) > s.r - 8;
  const nextOut = s.phase >= 0 && Math.hypot(b.pos.x - s.nx, b.pos.z - s.nz) > s.nr - 6;
  if (out || (nextOut && (s.state === 'shrink' || s.t < 40))) {
    const tx = s.phase >= 0 ? s.nx : s.cx, tz = s.phase >= 0 ? s.nz : s.cz;
    ai.goal = { x: tx + rand(-0.4, 0.4) * Math.max(4, s.nr), z: tz + rand(-0.4, 0.4) * Math.max(4, s.nr), storm: true };
    if (ai.enemy && !out) ai.goal = null;
  }
  // Squad jobs come before looting: revive, grab reboot cards, reboot.
  // Reviving someone close by even beats running from the storm.
  if (ai.goal && ai.goal.storm && teamed()) {
    const sq = squadGoal(b);
    if (sq && sq.revive && sq.revive.pos.distanceTo(b.pos) < 25) { ai.goal = sq; ai.enemy = null; }
  }
  if (!ai.goal && teamed() && (!ai.enemy || ai.enemy.pos.distanceTo(b.pos) > 30)) {
    const sq = squadGoal(b);
    if (sq) { ai.goal = sq; ai.enemy = null; }
  }
  if (!ai.goal && !ai.enemy) {
    const guns = b.slots.filter((x) => x && x.kind === 'gun').length;
    const free = b.slots.includes(null);
    let best = null, bd = 1e9;
    lootNear(b.pos.x, b.pos.z, 40, (l, dist) => {
      if (Math.abs(l.pos.y - b.pos.y) > 2.5 || l.skipUntil > G.time || height(l.pos.x, l.pos.z) < -0.8) return;
      if (lead && Math.hypot(l.pos.x - lead.pos.x, l.pos.z - lead.pos.z) > 40) return;
      const it = l.item;
      let want = it.kind === 'mat' ? 0.5 : it.kind === 'ammo' ? (hasGun ? 0.6 : 2) : it.kind === 'gun' ? (guns < 3 && free ? 3 : 0) : free ? 1 : 0;
      if (!want) return;
      const sc = dist / want;
      if (sc < bd) { bd = sc; best = l; }
    });
    for (const c of getChests()) {
      if (c.open || Math.abs(c.pos.y - b.pos.y) > 2.5 || c.skipUntil > G.time) continue;
      if (lead && Math.hypot(c.pos.x - lead.pos.x, c.pos.z - lead.pos.z) > 40) continue;
      const dist = Math.hypot(c.pos.x - b.pos.x, c.pos.z - b.pos.z);
      if (dist < 35 && dist / 3 < bd) { bd = dist / 3; best = c; }
    }
    if (best) ai.goal = { x: best.pos.x, z: best.pos.z, loot: best };
  }
  // Stay with the leader: catch up when far, otherwise hover nearby.
  if (lead && !ai.enemy && !(ai.goal && (ai.goal.storm || ai.goal.squad))) {
    const far = Math.hypot(lead.pos.x - b.pos.x, lead.pos.z - b.pos.z);
    const near = b.mate ? 13 : 24;
    if (far > near || (!ai.goal && far > near * 0.5)) ai.goal = { x: lead.pos.x + ai.ox, z: lead.pos.z + ai.oz, y: lead.pos.y, follow: true };
    if (!ai.goal) return;
  }
  if (!ai.goal && !ai.enemy) {
    if (!ai.wander || Math.hypot(ai.wander.x - b.pos.x, ai.wander.z - b.pos.z) < 4 || Math.random() < 0.02) {
      const cx = s.phase >= 0 ? s.nx : 0, cz = s.phase >= 0 ? s.nz : 0, r = s.phase >= 0 ? s.nr * 0.8 : ISLAND_R * 0.6;
      for (let k = 0; k < 10; k++) {
        const a = Math.random() * 6.28, rr = Math.random() * r;
        const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
        if (isLand(x, z)) { ai.wander = { x, z }; break; }
      }
    }
    ai.goal = ai.wander;
  }
}

// Steering: the direction toward the goal if it's clear, else the nearest
// clear angle, preferring the side the bot has been going round on so it
// follows a wall to its end (and finds the door) instead of dithering.
const STEER = [0, 0.5, 1.0, 1.5, 2.0, 2.6];
const sdir = new THREE.Vector3();
function wallAhead(o, dx, dz, max) {
  sdir.set(dx, 0, dz);
  let ignore = null;
  for (let k = 0; k < 3; k++) {
    const hit = rayStructures(o, sdir, max, ignore);
    if (!hit) return false;
    const t = hit.obj;
    // Floors and ramps are walked on, not into.
    if (t.kind === 'piece' && (t.type === 'floor' || t.type === 'ramp')) { ignore = t; continue; }
    return true;
  }
  return false;
}
function pickSteer(b, wx, wz) {
  const ai = b.ai, n = Math.hypot(wx, wz);
  if (n < 1e-6) return 0;
  const ux = wx / n, uz = wz / n;
  b.chest(eye); eye.y -= 0.35;
  const side = ai.side || 1;
  for (const a of STEER) {
    for (const sgn of a ? [side, -side] : [1]) {
      const ang = a * sgn, c = Math.cos(ang), sn = Math.sin(ang);
      if (!wallAhead(eye, ux * c - uz * sn, ux * sn + uz * c, a ? 1.6 : 1.9)) {
        if (a) ai.side = sgn;
        return ang;
      }
    }
  }
  return 0;
}

// Next waypoint toward the goal, or null to head straight for it. Plans a
// route when a wall is in the way or the goal is on another floor.
function navTarget(b, g, dist) {
  const ai = b.ai;
  if (g.storm || !ai.goal) { ai.path = null; return null; }
  // Replan when the goal changes, when a route runs out, now and then on a
  // long route, or when stuck; keep following a route until it's done.
  const left = ai.path?.length || 0;
  // (Goals are rebuilt every think, so "same goal" means the same spot.)
  const moved = !ai.pathFor || Math.hypot(g.x - ai.pathFor.x, g.z - ai.pathFor.z) > 3;
  if (moved || G.time > ai.pathAt + (left ? 6 : 2.5) || (ai.stuck > 1 && G.time > ai.pathAt + 0.8)) {
    ai.pathFor = { x: g.x, z: g.z }; ai.pathAt = G.time; ai.path = null;
    const dx = (g.x - b.pos.x) / dist, dz = (g.z - b.pos.z) / dist;
    // Far goals: plan to a point on the way there (enough to get out of a building).
    const far = dist > 40;
    const tx = far ? b.pos.x + dx * 32 : g.x, tz = far ? b.pos.z + dz * 32 : g.z;
    const gy = far ? height(tx, tz) : g.loot ? g.loot.pos.y : g.revive ? g.revive.pos.y : g.y ?? height(g.x, g.z);
    const indoors = b.pos.y > height(b.pos.x, b.pos.z) + 1.2;
    b.chest(eye);
    if (levelOf(b.pos.y) !== levelOf(gy) || indoors || wallAhead(eye, dx, dz, Math.min(dist, 32))) {
      const path = findPath(b.pos.x, b.pos.y, b.pos.z, tx, gy, tz);
      if (path === null && !far) {
        // No way there: give up on it for a while.
        if (g.loot) g.loot.skipUntil = G.time + 45;
        if (!g.follow && !g.squad) { ai.goal = null; ai.think = 0; }
        return null;
      }
      ai.path = path && path.length ? path : null;
      ai.pathFar = far; ai.wpAt = G.time;
    }
  }
  const p = ai.path;
  // Cut corners: skip a waypoint when the next one is in plain view on the
  // same floor, so routes curve naturally instead of zigzagging cell to cell.
  if (p && p.length > 1 && G.time > (ai.pullAt || 0)) {
    ai.pullAt = G.time + 0.3;
    b.chest(eye);
    while (p.length > 1 && !p[0].ramp && !p[1].ramp) {
      const dx = p[1].x - b.pos.x, dz = p[1].z - b.pos.z, l = Math.hypot(dx, dz);
      // Only shortcut along one floor: never skip a climb or a drop.
      const lv = levelOf(b.pos.y);
      // (Open ground on a hillside spans levels; that's fine to cut across.)
      const outside = p[0].ground && p[1].ground && b.pos.y < height(b.pos.x, b.pos.z) + 0.5;
      if ((!outside && (p[0].lv !== lv || p[1].lv !== lv)) || l < 0.5 || l > 14 || wallAhead(eye, dx / l, dz / l, l)) break;
      p.shift();
    }
  }
  // A waypoint is reached on getting near it, or (for plain cell waypoints)
  // on entering its cell: its centre may be taken by a tree or a crate.
  const reached = (q) => Math.hypot(q.x - b.pos.x, q.z - b.pos.z) < (q.ramp ? 1.4 : 0.9) ||
    (!q.ramp && Math.floor(q.x / 4) === Math.floor(b.pos.x / 4) && Math.floor(q.z / 4) === Math.floor(b.pos.z / 4) &&
      Math.abs(q.lv - levelOf(b.pos.y)) <= (b.pos.y < height(b.pos.x, b.pos.z) + 0.5 ? 1 : 0));
  while (p && (p.length > 1 || ai.pathFar) && p.length && reached(p[0])) { p.shift(); ai.wpAt = G.time; }
  // Watchdog: no waypoint reached for a while means the route isn't working.
  if (p && p.length && G.time - (ai.wpAt ?? G.time) > 5) {
    ai.wpAt = G.time; ai.path = null;
    if (g.loot) g.loot.skipUntil = G.time + 45;
    if (!g.follow && !g.squad) { ai.goal = null; ai.think = 0; ai.wander = null; }
    return null;
  }
  if (p && !p.length) { ai.path = null; ai.pathAt = -1e9; }
  return p && p.length ? p[0] : null;
}

// Who a bot sticks with: you for your teammates; for enemy teams, the
// first teammate still standing (the leader follows nobody).
function leaderOf(b) {
  if (b.mate) return G.player.alive && !G.player.down ? G.player : null;
  if (!teamed()) return null;
  for (const o of G.actors) {
    if (o.team !== b.team || !o.alive || o.down) continue;
    return o === b ? null : o;
  }
  return null;
}

function squadGoal(b) {
  let best = null, bd = 80 * 80;
  for (const o of G.actors) {
    if (o === b || !o.down || !o.alive || !sameTeam(o, b)) continue;
    const dd = o.pos.distanceToSquared(b.pos);
    if (dd < bd) { bd = dd; best = o; }
  }
  if (best) return { x: best.pos.x, z: best.pos.z, squad: true, revive: best };
  for (const c of getCards()) {
    if (c.holder || !sameTeam(c.owner, b)) continue;
    if (Math.hypot(c.x - b.pos.x, c.z - b.pos.z) < 160) return { x: c.x, z: c.z, y: c.y, squad: true };
  }
  if (heldCards(b).length) { const v = nearestVan(b); if (v) return { x: v.x, z: v.z, y: v.y, squad: true, van: v }; }
  return null;
}

// Knocked: crawl toward the nearest teammate still standing.
function crawl(b, dt) {
  let best = null, bd = 1e18;
  for (const o of G.actors) {
    if (o === b || !o.alive || o.down || !sameTeam(o, b)) continue;
    const dd = o.pos.distanceToSquared(b.pos);
    if (dd < bd) { bd = dd; best = o; }
  }
  let wx = 0, wz = 0;
  if (best && bd > 4) {
    d.set(best.pos.x - b.pos.x, 0, best.pos.z - b.pos.z).normalize();
    wx = d.x; wz = d.z; b.yaw = Math.atan2(-d.x, -d.z);
  }
  b.pitch = 0;
  moveActor(b, wx, wz, false, dt);
}

function tryLoot(b, l) {
  if (l.open !== undefined) { openChest(l, b); return; }
  const it = l.item;
  if (it.kind === 'gun' && !b.slots.includes(null)) return;
  removeLoot(l);
  const left = giveItem(b, it);
  if (left) dropLoot(left, l.pos.x, l.pos.y, l.pos.z);
}

export function updateBot(b, dt) {
  const ai = b.ai;
  if (b.state === 'dead' || b.frozen || b.vehicle) return;
  if (b.state === 'bus') {
    const f = G.bus.t / G.bus.time;
    if (b.mate) {
      // Jump right after you do.
      if (G.player.state !== 'bus') { ai.jumpDelay -= dt; if (ai.jumpDelay <= 0) jumpFromBus(b); }
      else if (G.bus.done) jumpFromBus(b);
      return;
    }
    if (f >= ai.jumpAt || G.bus.done) jumpFromBus(b);
    return;
  }
  if (b.state === 'sky' || b.state === 'glide') {
    // Teammates steer to land next to you.
    if (b.mate && G.player.state !== 'bus' && G.player.state !== 'dead') { ai.dropX = G.player.pos.x + ai.ox; ai.dropZ = G.player.pos.z + ai.oz; }
    d.set(ai.dropX - b.pos.x, 0, ai.dropZ - b.pos.z);
    const len = d.length();
    if (len > 1) d.divideScalar(len); else d.set(0, 0, 0);
    b.yaw = Math.atan2(-d.x, -d.z);
    moveActor(b, d.x * Math.min(1, len / 10), d.z * Math.min(1, len / 10), false, dt);
    if (b.state === 'ground') { b.landedAt = G.time; if (b.mate) loadout(b); }
    return;
  }
  b.fireCd -= dt; b.swapCd -= dt; ai.buildCd -= dt;
  if (b.swingT > 0) b.swingT -= dt;
  if (b.reloadT > 0) { b.reloadT -= dt; if (b.reloadT <= 0) { b.reloadT = 0; finishReload(b); } }
  b.bloom = Math.max(0, b.bloom - dt * 0.12);
  tickHeal(b, dt);
  // Teammates patch themselves up between fights.
  if (b.mate && !b.down && !ai.enemy && G.time - b.lastHit > 6) { b.hp = Math.min(100, b.hp + 4 * dt); b.sh = Math.min(50, Math.max(b.sh, b.sh + 3 * dt)); }
  if (b.down) { crawl(b, dt); return; }
  ai.think -= dt;
  if (ai.think <= 0) { ai.think = rand(0.18, 0.32); think(b); }
  const yaw0 = b.yaw;

  let wx = 0, wz = 0, jump = false;
  const e = ai.enemy;
  if (e && e.alive) {
    b.chest(eye); e.chest(tgt);
    d.subVectors(tgt, eye);
    const dist = d.length();
    d.divideScalar(dist);
    b.yaw = Math.atan2(-d.x, -d.z);
    b.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    const it = b.item;
    const W = it && it.kind === 'gun' ? WEAPONS[it.w] : null;
    const want = !W ? 1.6 : W.kind === 'sg' ? 5 : W.kind === 'sn' ? 60 : W.kind === 'smg' || W.kind === 'pi' ? 14 : W.kind === 'mg' ? 18 : 25;
    ai.strafeT -= dt;
    if (ai.strafeT <= 0) { ai.strafe = Math.random() < 0.5 ? -1 : 1; ai.strafeT = rand(0.5, 1.4); }
    const fwd = dist > want * 1.2 ? 1 : dist < want * 0.6 ? -0.7 : 0;
    wx = d.x * fwd + -d.z * ai.strafe * 0.8; wz = d.z * fwd + d.x * ai.strafe * 0.8;
    if (Math.random() < dt * 0.12) jump = true;
    if (G.time - ai.acquired > ai.react) {
      b.eye(eye);
      if (W) {
        if (dist < W.range) {
          // Fire in bursts with pauses, like someone re-acquiring a target.
          ai.burst -= dt;
          if (ai.burst <= -ai.rest) { ai.burst = rand(...ai.cfg.burst); ai.rest = rand(...ai.cfg.rest); }
          const err = (0.03 + ai.skill * 0.12) * (1 + Math.min(1, e.moving / 6)) * (dist > 40 ? 1.3 : 1);
          tgt.x += (Math.random() - 0.5) * 2 * err * dist; tgt.y += (Math.random() - 0.4) * 2 * err * dist; tgt.z += (Math.random() - 0.5) * 2 * err * dist;
          d.subVectors(tgt, eye).normalize();
          if (W.kind === 'rl' && dist < 12) select(b, 0);
          else if (ai.burst > 0 && !(W.kind === 'sn' && Math.random() < 0.6)) fire(b, eye, d);
          if (it.mag <= 0) startReload(b);
        }
      } else if (dist < 3.2) swing(b, eye, d);
    }
  } else if (ai.goal) {
    const rv = ai.goal.revive;
    if (rv) { ai.goal.x = rv.pos.x; ai.goal.z = rv.pos.z; if (!rv.down || !rv.alive) ai.goal = null; }
  }
  if (!(e && e.alive) && ai.goal) {
    d.set(ai.goal.x - b.pos.x, 0, ai.goal.z - b.pos.z);
    const dist = d.length();
    const stop = ai.goal.revive ? 1.5 : ai.goal.van ? 2.4 : 0.6;
    if (dist > stop) {
      // Through doors and up stairs when the goal is inside (or outside) a building.
      const wp = navTarget(b, ai.goal, dist);
      if (wp) d.set(wp.x - b.pos.x, 0, wp.z - b.pos.z).normalize(); else d.divideScalar(dist);
      wx = d.x; wz = d.z; b.yaw = Math.atan2(-d.x, -d.z); b.pitch = 0;
    }
    else if (ai.goal.revive) { b.yaw = Math.atan2(-(ai.goal.x - b.pos.x), -(ai.goal.z - b.pos.z)); reviveTick(b, ai.goal.revive, dt); }
    else if (ai.goal.van) { if (ai.goal.van.cd > 0 || !heldCards(b).length) ai.goal = null; else rebootTick(b, ai.goal.van, dt); }
    if (ai.goal?.loot && dist < 1.8) { tryLoot(b, ai.goal.loot); ai.goal = null; ai.think = 0; }
    // Don't wade out to sea for loot or a stroll: pick something else.
    // (Following a teammate or fleeing the storm may swim.)
    const g = ai.goal;
    if (g && !g.storm && !g.follow && !g.squad && height(b.pos.x + wx * 3, b.pos.z + wz * 3) < -1.2) {
      if (g.loot) g.loot.skipUntil = G.time + 60;
      ai.goal = null; ai.wander = null; ai.think = 0; wx = wz = 0;
    }
    // Walk around walls and trees instead of into them.
    if ((wx || wz) && !ai.path?.length) {
      ai.steerT = (ai.steerT || 0) - dt;
      if (ai.steerT <= 0) { ai.steerT = 0.15; ai.steer = pickSteer(b, wx, wz); }
      if (ai.steer) { const c = Math.cos(ai.steer), sn = Math.sin(ai.steer); [wx, wz] = [wx * c - wz * sn, wx * sn + wz * c]; }
    }
  }
  // Pick up ammo and mats walked over.
  lootNear(b.pos.x, b.pos.z, 1.4, (l) => { if (l.item.kind === 'ammo' || l.item.kind === 'mat') { removeLoot(l); giveItem(b, l.item); } });

  // Detour: after hitting a cliff, walk at an angle for a moment.
  if (ai.detour > 0) {
    ai.detour -= dt;
    const c = Math.cos(1.1 * ai.side), sn = Math.sin(1.1 * ai.side);
    [wx, wz] = [wx * c - wz * sn, wx * sn + wz * c];
  }
  // Stuck: dig through with the pickaxe, or hop, or go around.
  const want = Math.hypot(wx, wz) > 0.3;
  if (want && b.moving < 1) ai.stuck += dt; else ai.stuck = Math.max(0, ai.stuck - dt * 2);
  if (ai.stuck > 0.6) {
    b.chest(eye);
    d.set(wx, 0, wz).normalize();
    const hit = rayStructures(eye, d, 2.2);
    if (hit) { if (b.sel !== 0) select(b, 0); b.yaw = Math.atan2(-d.x, -d.z); swing(b, eye, d, true); }
    else if (ai.stuck > 1.2 && !(ai.detour > 0)) { ai.detour = rand(1.2, 2.2); ai.side = ai.side === 1 ? -1 : 1; }
    else jump = true;
    if (ai.stuck > 4) {
      if (ai.goal?.loot) ai.goal.loot.skipUntil = G.time + 40; // give up on it for a while
      ai.wander = null; ai.goal = null; ai.stuck = 0;
    }
  }
  let n = Math.hypot(wx, wz);
  if (n > 1) { wx /= n; wz /= n; }
  // Ease into direction changes instead of snapping, so turns are rounded.
  // (Quicker in a fight, where dodging needs to stay sharp.)
  const ease = Math.min(1, dt * (e && e.alive ? 9 : 5.5));
  ai.mx = (ai.mx ?? wx) + (wx - (ai.mx ?? wx)) * ease;
  ai.mz = (ai.mz ?? wz) + (wz - (ai.mz ?? wz)) * ease;
  n = Math.hypot(ai.mx, ai.mz);
  if (n > 1) { ai.mx /= n; ai.mz /= n; }
  // Turn the body at a human rate toward wherever the logic wants to face.
  let dy = b.yaw - yaw0;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  const turn = (e && e.alive ? 11 : 6.5) * dt;
  b.yaw = yaw0 + Math.max(-turn, Math.min(turn, dy));
  moveActor(b, ai.mx, ai.mz, jump, dt);
  if (b.fallDamage) { damageActor(b, b.fallDamage, null, false, 'fall'); b.fallDamage = 0; }
}

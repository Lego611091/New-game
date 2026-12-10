// Keyboard and mouse controls, third-person camera, player actions.
import * as THREE from 'three';
import { isThrowable, useThrowable } from './throwables.js';
import { WEAPONS, PLAYER } from './config.js';
import { G } from './state.js';
import { moveActor, groundAt } from './entities/actor.js';
import { fire, swing, select, startReload, finishReload, startHeal, tickHeal, castRay, damageActor } from './combat.js';
import { lootNear, removeLoot, giveItem, getChests, openChest, dropLoot, itemName } from './items.js';
import { rayStructures, editPiece, EDIT_ORDER, pieceCenter } from './world/structures.js';
import { rayTerrain } from './world/terrain.js';
import { buildSpec, canBuild, build, BUILD_TYPES } from './building.js';
import { jumpFromBus } from './bus.js';
import { sfx } from './audio.js';
import { vehicleNear, enterVehicle, exitVehicle, VEH } from './vehicles.js';
import { nearMachine, nearPinata, buy, offerText, openPinata } from './world/vending.js';
import { downedMateNear, reviveTick, heldCards, vanNear, rebootTick } from './squad.js';

const keys = new Set();
const mouse = { left: false, right: false, dx: 0, dy: 0 };
export const ctl = {
  buildType: -1, mat: 0, prompt: null, aimPoint: new THREE.Vector3(), mapOpen: false,
  sens: 0.0022, locked: false, buildRepeat: 0, onMap: () => {}, onWheel: () => {}, aimObj: null,
};
let canvas;
// Emote wheel: hold B, move the mouse toward an emote, release.
export const EMOTES = [
  { id: 'dance', name: 'Groove', t: 6 },
  { id: 'wave', name: 'Wave', t: 2.6 },
  { id: 'cheer', name: 'Cheer', t: 3 },
  { id: 'robot', name: 'Robot', t: 5 },
];
const wheel = { open: false, x: 0, y: 0, t: 0 };
// Sectors clockwise from the top.
function wheelSector() { const a = Math.atan2(wheel.x, -wheel.y); return ((Math.round(a / (Math.PI / 2)) % 4) + 4) % 4; }
const canEdit = (p, o) => o.kind === 'piece' && o.owner === p && (o.type === 'wall' || o.type === 'ramp') && pieceCenter(o).distanceTo(p.pos) < 7;

export function initInput(cv) {
  canvas = cv;
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    keys.add(e.code);
    onKey(e.code);
    if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyB' && wheel.open) {
      wheel.open = false;
      const p = G.player;
      const pick = Math.hypot(wheel.x, wheel.y) > 40 ? wheelSector() : performance.now() - wheel.t < 350 ? 0 : -1;
      ctl.onWheel(false, pick);
      if (pick >= 0 && p && p.state === 'ground' && p.grounded) { p.emote = EMOTES[pick].id; p.emoteT = EMOTES[pick].t; ctl.buildType = -1; p.heal = null; }
    }
  });
  addEventListener('blur', () => { keys.clear(); mouse.left = mouse.right = false; });
  cv.addEventListener('mousedown', (e) => {
    if (!ctl.locked) { requestLock(); return; }
    if (e.button === 0) { mouse.left = true; ctl.buildRepeat = 0; }
    if (e.button === 2) {
      mouse.right = true;
      if (ctl.buildType >= 0) ctl.mat = (ctl.mat + 1) % 3;
    }
  });
  addEventListener('mouseup', (e) => { if (e.button === 0) mouse.left = false; if (e.button === 2) mouse.right = false; });
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousemove', (e) => {
    // Some browsers report a huge jump on the first locked move; ignore it.
    if (!(ctl.locked || ctl.fallback) || Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
    if (wheel.open) {
      wheel.x += e.movementX; wheel.y += e.movementY;
      const l = Math.hypot(wheel.x, wheel.y); if (l > 120) { wheel.x *= 120 / l; wheel.y *= 120 / l; }
      if (l > 40) ctl.onWheel(true, wheelSector());
      return;
    }
    mouse.dx += e.movementX; mouse.dy += e.movementY;
  });
  addEventListener('wheel', (e) => {
    const p = G.player;
    if (!p || !ctl.locked || p.state !== 'ground') return;
    ctl.buildType = -1;
    select(p, (p.sel + (e.deltaY > 0 ? 1 : 5)) % 6);
  }, { passive: true });
  document.addEventListener('pointerlockchange', () => { ctl.locked = document.pointerLockElement === canvas; });
}

export function requestLock() {
  try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch { /* sandboxed frames may refuse */ }
}

function onKey(code) {
  const p = G.player;
  if (code === 'KeyM') { ctl.mapOpen = !ctl.mapOpen; ctl.onMap(ctl.mapOpen); return; }
  if (!p || G.phase === 'over' || G.phase === 'menu') return;
  if (code === 'Space' && p.state === 'bus' && G.bus.t > 1.5) { jumpFromBus(p); return; }
  // Skydiving: open the glider whenever you like. Gliding high up: fold it
  // and skydive again.
  if (code === 'Space' && p.state === 'sky') { p.state = 'glide'; return; }
  if (code === 'Space' && p.state === 'glide' && p.pos.y - groundAt(p.pos.x, p.pos.z, p.pos.y) > PLAYER.autoGlide + 8) { p.state = 'sky'; return; }
  // Redeploy the glider when falling from high enough.
  if (code === 'Space' && p.state === 'ground' && !p.grounded && p.vel.y < -4 && p.pos.y - groundAt(p.pos.x, p.pos.z, p.pos.y) > 9) {
    p.state = 'glide'; p.vel.set(0, 0, 0); G.onToast('Glider deployed', 'loot'); return;
  }
  if (p.vehicle) { if (code === 'KeyE') { exitVehicle(p); sfx.pickup(); } return; }
  if (p.state !== 'ground' || p.down) return;
  const slot = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, KeyF: 0, Digit0: 0 }[code];
  if (slot !== undefined) { ctl.buildType = -1; select(p, slot); return; }
  const bt = { KeyQ: 0, KeyC: 1, KeyV: 2, KeyZ: 0 }[code];
  if (bt !== undefined) { ctl.buildType = ctl.buildType === bt ? -1 : bt; p.heal = null; p.reloadT = 0; return; }
  if (code === 'KeyR') startReload(p);
  if (code === 'KeyE') interact(p);
  if (code === 'KeyG') dropSelected(p);
  if (code === 'KeyB' && p.grounded) { wheel.open = true; wheel.t = performance.now(); wheel.x = wheel.y = 0; ctl.onWheel(true, -1); }
  if (code === 'KeyT' && ctl.aimObj && canEdit(p, ctl.aimObj)) {
    const o = ctl.aimObj;
    const next = o.type === 'ramp' ? null : EDIT_ORDER[(EDIT_ORDER.indexOf(o.edit || 'none') + 1) % EDIT_ORDER.length];
    if (editPiece(o, next)) { sfx.build(); G.onToast(o.type === 'ramp' ? 'Ramp turned' : next === 'none' ? 'Wall reset' : `Edited: ${next === 'half' ? 'half wall' : next}`, 'loot'); }
  }
}

function dropSelected(p) {
  const it = p.item;
  if (!it) return;
  p.slots[p.sel - 1] = null;
  const f = fwd(p.yaw);
  dropLoot(it, p.pos.x + f.x * 1.5, p.pos.y, p.pos.z + f.z * 1.5);
  select(p, 0);
}

const fv = new THREE.Vector3();
const fwd = (yaw) => fv.set(-Math.sin(yaw), 0, -Math.cos(yaw));

// Closest thing to pick up or open, favouring what the player faces.
function findInteract(p) {
  let best = null, bs = 1e9;
  const f = fwd(p.yaw), fx = f.x, fz = f.z;
  lootNear(p.pos.x, p.pos.z, 2.6, (l, d) => {
    if (Math.abs(l.pos.y - p.pos.y) > 1.6) return;
    const dot = ((l.pos.x - p.pos.x) * fx + (l.pos.z - p.pos.z) * fz) / Math.max(d, 0.01);
    const sc = d - dot * 0.8;
    if (sc < bs) { bs = sc; best = { loot: l }; }
  });
  for (const c of getChests()) {
    if (c.open) continue;
    const d = Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z);
    if (d < 2.8 && Math.abs(c.pos.y - p.pos.y) < 1.6 && d - 0.5 < bs) { bs = d - 0.5; best = { chest: c }; }
  }
  const pin = nearPinata(p);
  if (pin) return { pinata: pin };
  if (!best) { const m = nearMachine(p); if (m) return { machine: m }; }
  if (!best) { const v = vehicleNear(p); if (v) return { vehicle: v }; }
  return best;
}

function interact(p) {
  if (downedMateNear(p, 2.6) || (heldCards(p).length && vanNear(p, 3.6))) return;
  const t = findInteract(p);
  if (!t) return;
  if (t.chest) { openChest(t.chest, p); sfx.chest(); return; }
  if (t.pinata) { openPinata(t.pinata); sfx.chest(); return; }
  if (t.machine) { if (buy(t.machine, p)) { sfx.chest(); G.onToast('Purchased!', 'loot'); } return; }
  if (t.vehicle) { if (enterVehicle(p, t.vehicle)) { ctl.buildType = -1; ctl.ghost.hide(); sfx.pickup(); } return; }
  const l = t.loot, it = l.item;
  if (it.kind === 'gun' && !p.slots.includes(null)) {
    const i = p.sel > 0 ? p.sel - 1 : 0;
    const old = p.slots[i];
    p.slots[i] = null;
    dropLoot(old, p.pos.x, p.pos.y, p.pos.z);
    removeLoot(l);
    p.slots[i] = it;
    select(p, i + 1);
  } else {
    removeLoot(l);
    const left = giveItem(p, it);
    if (left) dropLoot(left, l.pos.x, l.pos.y, l.pos.z);
  }
  sfx.pickup();
  G.onToast(itemName(it), 'loot');
}

const camDir = new THREE.Vector3(), origin = new THREE.Vector3(), aim = new THREE.Vector3();

// At the wheel: W/S throttle and reverse, A/D steer, Space handbrake, E out.
let mouseIdle = 0;
function driveVehicle(p, dt) {
  const v = p.vehicle;
  const inp = v.input;
  inp.t = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  inp.s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  inp.hb = keys.has('Space');
  p.ads = false; p.heal = null; p.reloadT = 0; p.emoteT = 0;
  ctl.buildType = -1; ctl.ghost.hide(); ctl.aimObj = null;
  // Leave the mouse alone for a moment and the camera swings back behind.
  if (mouseIdle > 0.9 && Math.abs(v.speed) > 3) {
    let d = (v.speed < 0 ? v.yaw + Math.PI : v.yaw) - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    p.yaw += d * Math.min(1, dt * 2.2);
    p.pitch += (-0.12 - p.pitch) * Math.min(1, dt * 1.5);
  }
  ctl.prompt = null;
  ctl.promptRarity = null;
}

export function updatePlayer(dt, camera) {
  const p = G.player;
  const adsSens = p.ads ? (p.item && WEAPONS[p.item.w]?.scope ? 0.3 : 0.65) : 1;
  p.yaw -= mouse.dx * ctl.sens * adsSens;
  p.pitch = Math.max(-1.35, Math.min(1.35, p.pitch - mouse.dy * ctl.sens * adsSens));
  mouseIdle = mouse.dx || mouse.dy ? 0 : mouseIdle + dt;
  mouse.dx = mouse.dy = 0;
  if (p.state === 'dead' || p.state === 'bus') return;
  if (p.vehicle) { driveVehicle(p, dt); return; }

  let mx = 0, mz = 0;
  if (keys.has('KeyW')) mz -= 1;
  if (keys.has('KeyS')) mz += 1;
  if (keys.has('KeyA')) mx -= 1;
  if (keys.has('KeyD')) mx += 1;
  const n = Math.hypot(mx, mz) || 1;
  mx /= n; mz /= n;
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  const wx = mx * c + mz * s, wz = -mx * s + mz * c;
  if (p.emoteT > 0) { p.emoteT -= dt; if (Math.hypot(mx, mz) > 0 && (keys.has('KeyW') || keys.has('KeyA') || keys.has('KeyS') || keys.has('KeyD')) || mouse.left || keys.has('Space')) p.emoteT = 0; }
  moveActor(p, wx, wz, keys.has('Space'), dt);
  if (p.fallDamage) { damageActor(p, p.fallDamage, null, false, 'fall'); p.fallDamage = 0; }
  if (p.state !== 'ground') { ctl.prompt = null; return; }
  if (p.down) {
    ctl.buildType = -1; ctl.ghost.hide(); p.ads = false; ctl.promptRarity = null;
    ctl.prompt = `Knocked down! Crawl to cover. Teammates can revive you`;
    return;
  }

  p.fireCd -= dt; p.swapCd -= dt;
  if (p.swingT > 0) p.swingT -= dt;
  if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) { p.reloadT = 0; finishReload(p); } }
  p.bloom = Math.max(0, p.bloom - dt * (p.moving > 1 ? 0.06 : 0.14));
  tickHeal(p, dt);
  const it = p.item;
  p.ads = mouse.right && ctl.buildType < 0 && it && it.kind === 'gun';

  // Aim: what the crosshair is on, from the camera.
  camera.getWorldDirection(camDir);
  const hit = castRay(camera.position, camDir, 900, p);
  ctl.aimPoint.copy(hit.point);
  ctl.aimObj = hit.obj && hit.t < 10 ? hit.obj : null;
  p.eye(origin);
  origin.x += Math.cos(p.yaw) * 0.25; origin.z -= Math.sin(p.yaw) * 0.25;
  aim.subVectors(ctl.aimPoint, origin);
  if (aim.dot(camDir) < 0.5 || aim.length() < 1) aim.copy(camDir);
  aim.normalize();

  if (ctl.buildType >= 0) {
    const spec = buildSpec(p, BUILD_TYPES[ctl.buildType]);
    ctl.ghost.show({ ...spec, mat: ctl.mat }, canBuild(p, spec, ctl.mat));
    ctl.buildRepeat -= dt;
    if (mouse.left && ctl.buildRepeat <= 0) {
      if (build(p, spec, ctl.mat)) sfx.build();
      ctl.buildRepeat = 0.12;
    }
  } else {
    ctl.ghost.hide();
    if (mouse.left) {
      if (!it) swing(p, origin, camDir);
      else if (it.kind === 'gun') {
        const W = WEAPONS[it.w];
        if (W.auto || !p._held || p.burstLeft > 0) fire(p, origin, aim);
        if (it.mag <= 0 && p.reloadT <= 0) startReload(p);
      } else if (it.kind === 'cons') { if (isThrowable(it)) { if (!p._held) useThrowable(p, origin, aim); } else startHeal(p); }
      p._held = true;
    } else {
      p._held = false;
      if (p.burstLeft > 0 && it && it.kind === 'gun') fire(p, origin, aim);
    }
  }

  // Walk-over pickups for ammo and materials.
  lootNear(p.pos.x, p.pos.z, 1.3, (l) => {
    if (l.item.kind !== 'ammo' && l.item.kind !== 'mat') return;
    if (Math.abs(l.pos.y - p.pos.y) > 1.5) return;
    removeLoot(l); giveItem(p, l.item); sfx.pickup();
  });
  // Squad: hold E to revive a downed teammate, or to reboot at a van.
  const dm = downedMateNear(p, 2.6);
  const van = heldCards(p).length ? vanNear(p, 3.6) : null;
  if (dm || van) {
    const holding = keys.has('KeyE');
    if (dm) ctl.prompt = holding ? `Reviving ${dm.name}… ${Math.round(reviveTick(p, dm, dt) * 100)}%` : `Hold E  Revive ${dm.name}`;
    else ctl.prompt = holding ? `Rebooting… ${Math.round(rebootTick(p, van, dt) * 100)}%` : `Hold E  Reboot ${heldCards(p).map((c) => c.owner.name).join(', ')}`;
    ctl.promptRarity = null;
    return;
  }
  const t = findInteract(p);
  if (t && t.machine) {
    const o = offerText(t.machine, p);
    ctl.prompt = o.text + (o.can ? '' : ' (not enough)');
    ctl.promptRarity = { kind: 'gun', rarity: o.rarity };
  } else {
    ctl.prompt = t ? (t.vehicle ? `Drive ${VEH[t.vehicle.type].name}` : t.pinata ? 'Smash piñata' : t.chest ? (t.chest.ammo ? 'Open ammo box' : 'Open chest') : (t.loot.item.kind === 'gun' && !p.slots.includes(null) ? 'Swap for ' : 'Pick up ') + itemName(t.loot.item)) : null;
    ctl.promptRarity = t && t.loot ? t.loot.item : null;
    if (t && t.vehicle) ctl.promptRarity = null;
  }
  if (!ctl.prompt && ctl.aimObj && canEdit(p, ctl.aimObj)) ctl.prompt = ctl.aimObj.type === 'ramp' ? 'T  Turn ramp' : 'T  Edit wall';
}

// ---------- camera ----------
const pivot = new THREE.Vector3(), want = new THREE.Vector3(), dirv = new THREE.Vector3();
let camDist = 3, specYaw = 0;
export function updateCamera(camera, dt) {
  const p = G.player;
  if (p.state === 'bus' || (p.state === 'dead' && !G.spectate)) {
    if (p.state === 'bus') {
      const b = G.bus;
      camera.position.set(b.pos.x + Math.sin(p.yaw) * 60 * Math.cos(p.pitch), b.pos.y + 10 - Math.sin(p.pitch) * 60, b.pos.z + Math.cos(p.yaw) * 60 * Math.cos(p.pitch));
      camera.lookAt(b.pos);
    }
    return;
  }
  const target = p.state === 'dead' && G.spectate ? G.spectate : p;
  const air = target.state === 'sky' || target.state === 'glide';
  const it = p.item;
  const scope = p.ads && it && WEAPONS[it.w]?.scope;
  const fov = scope ? WEAPONS[it.w].scope : p.ads ? 52 : 75;
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 14);
  camera.updateProjectionMatrix();
  const spec = target !== p;
  const car = target.vehicle;
  const back = car ? (car.type === 'boat' ? 7.5 : 7.8) : air ? 7 : spec ? 3.4 : p.ads ? 1.55 : 2.55, right = air || car ? 0 : p.ads ? 0.62 : 0.78, upOff = car ? 1.6 : air ? 2 : 0.18;
  camDist += (back - camDist) * Math.min(1, dt * 10);
  if (car) pivot.set(car.pos.x, car.pos.y + 2.2, car.pos.z);
  else pivot.set(target.pos.x, target.pos.y + PLAYER.eye + 0.05, target.pos.z);
  if (spec) {
    // Ease toward the spectated player's facing so cuts aren't jarring.
    let d = target.yaw - specYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    specYaw += d * Math.min(1, dt * 4);
  } else specYaw = p.yaw;
  const yaw = spec ? specYaw : p.yaw, pitch = spec ? -0.18 : p.pitch;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fx = -Math.sin(yaw) * cp, fy = sp, fz = -Math.cos(yaw) * cp;
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  want.set(pivot.x - fx * camDist + rx * right, pivot.y - fy * camDist + upOff, pivot.z - fz * camDist + rz * right);
  // Keep the camera out of walls and hills.
  dirv.subVectors(want, pivot);
  const len = dirv.length();
  dirv.divideScalar(len);
  let t = len;
  const s = rayStructures(pivot, dirv, len);
  if (s) t = Math.min(t, s.t - 0.25);
  const g = rayTerrain(pivot, dirv, len);
  if (g < t) t = g - 0.3;
  t = Math.max(0.3, t);
  camera.position.copy(pivot).addScaledVector(dirv, t);
  camera.lookAt(camera.position.x + fx, camera.position.y + fy, camera.position.z + fz);
}

export function isFiring() { return mouse.left; }

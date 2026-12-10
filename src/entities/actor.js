import * as THREE from 'three';
import { PLAYER, MAT_CAP, WATER_Y } from '../config.js';
import { height, onIce } from '../world/terrain.js';
import { supportAt, ceilingAt, collideCylinder } from '../world/structures.js';
import { pushOutOfVehicles } from '../vehicles.js';

const OUTFITS = [0xe94f37, 0x3f88c5, 0xf6ae2d, 0x44bba4, 0x8e5cd9, 0xff7eb6, 0x2e4057, 0xd0e562, 0xf26419, 0x86bbd8, 0x33658a, 0xa4243b];
const NAMES = 'Ash Birch Cobalt Dune Ember Fable Gale Hazel Indigo Juniper Kestrel Lark Moss Nova Onyx Pike Quill Rook Sable Tansy Umber Vale Wren Yarrow Zephyr'.split(' ');
const SUFFIX = ['', 'X', '99', 'TV', 'Jr', '_7', 'Pro', '42', 'GG', 'zz', '_', '3'];

let nextId = 1;

export class Actor {
  constructor(isPlayer, name) {
    this.id = nextId++;
    this.isPlayer = isPlayer;
    this.name = name || NAMES[(Math.random() * NAMES.length) | 0] + SUFFIX[(Math.random() * SUFFIX.length) | 0];
    this.outfit = isPlayer ? 0x2f80ed : OUTFITS[(Math.random() * OUTFITS.length) | 0];
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.reset();
  }

  reset() {
    this.pos.set(0, 0, 0);
    this.spin = 0; this.spinLast = -9; this.fireSlowT = 0;
    this.vel.set(0, 0, 0);
    this.yaw = 0; this.pitch = 0;
    this.hp = 100; this.sh = 0;
    this.state = 'bus';          // bus | sky | glide | ground | dead
    this.grounded = false;
    this.slots = [null, null, null, null, null];
    this.sel = 0;                // 0 pickaxe, 1..5 slots
    this.ammo = { L: 0, M: 0, H: 0, S: 0, R: 0 };
    this.mats = [0, 0, 0];
    this.fireCd = 0; this.swapCd = 0; this.reloadT = 0; this.bloom = 0; this.burstLeft = 0;
    this.heal = null;            // { slot, t }
    this.walk = 0; this.moving = 0;
    this.kills = 0; this.place = 0;
    this.lastHit = 0; this.lastShooter = null;
    this.ads = false;
    this.emoteT = 0;
    this.down = false; this.reviveT = 0;
    this.vehicle = null; this.seat = 0;
  }

  get alive() { return this.state !== 'dead' && this.state !== 'bus'; }
  get item() { return this.sel ? this.slots[this.sel - 1] : null; }
  eye(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + PLAYER.eye, this.pos.z); }
  chest(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + 1.15, this.pos.z); }
  addMat(m, n) { this.mats[m] = Math.min(MAT_CAP, this.mats[m] + n); }
}

const prev = new THREE.Vector3();

// Moves an actor on the ground or in the air. wish is a unit-ish XZ vector.
export function moveActor(a, wishX, wishZ, jump, dt) {
  const P = PLAYER;
  if (a.state === 'sky' || a.state === 'glide') {
    const sky = a.state === 'sky';
    // Skydiving: look down and push forward to dive faster.
    const dive = sky ? Math.min(1, Math.max(0, -(a.pitch || 0) - 0.25)) * Math.min(1, Math.hypot(wishX, wishZ)) : 0;
    const sp = (sky ? P.skySpeed : P.glideSpeed) * (1 - dive * 0.35);
    prev.copy(a.pos);
    a.pos.x += wishX * sp * dt;
    a.pos.z += wishZ * sp * dt;
    a.pos.y -= (sky ? P.skyFall * (1 + dive * 0.6) : P.glideFall) * dt;
    // Buildings and trees are solid in the air too.
    collideCylinder(a.pos, P.radius + 0.1, a.pos.y + 0.2, a.pos.y + P.height + (sky ? 0 : 1));
    const g = groundAt(a.pos.x, a.pos.z, Math.max(prev.y, a.pos.y) + 0.1);
    // The glider opens by itself near the ground (you can open it any time
    // before that with Space; bots open theirs at the usual height).
    if (sky && a.pos.y - g < (a.isPlayer ? P.autoGlide : P.glideAt)) a.state = 'glide';
    if (a.pos.y <= g) { a.pos.y = g; a.state = 'ground'; a.vel.set(0, 0, 0); }
    a.moving = 0;
    return;
  }
  prev.copy(a.pos);
  // Ice is slippery: you keep sliding and turn slowly.
  const ctl = a.grounded ? (onIce(a.pos.x, a.pos.z, a.pos.y) ? 0.08 : 1) : P.airControl;
  if (a.fireSlowT > 0) a.fireSlowT -= dt;
  const sp = P.run * (a.fireSlowT > 0 ? a.fireSlow : 1) * (a.down ? 0.3 : 1) * (a.heal ? 0.45 : 1) * (a.ads ? 0.65 : 1) * (inWater(a) ? 0.55 : 1);
  a.vel.x += (wishX * sp - a.vel.x) * Math.min(1, 14 * ctl * dt);
  a.vel.z += (wishZ * sp - a.vel.z) * Math.min(1, 14 * ctl * dt);
  if (jump && a.grounded && !a.down && !inWater(a)) { a.vel.y = P.jump; a.grounded = false; }
  a.vel.y -= P.gravity * dt;
  a.pos.x += a.vel.x * dt;
  a.pos.z += a.vel.z * dt;
  // Cliffs: the ground can't be walked up where it rises steeper than ~48°.
  // Each axis is checked on its own so you slide along the face instead of sticking.
  // (Swimmers can always climb out onto a bank.)
  if (a.pos.y < height(prev.x, prev.z) + 0.3 && a.pos.y > WATER_Y - 0.05) {
    if (tooSteep(prev.x, prev.z, a.pos.x, prev.z, a.pos.y)) { a.pos.x = prev.x; a.vel.x = 0; }
    if (tooSteep(a.pos.x, prev.z, a.pos.x, a.pos.z, a.pos.y)) { a.pos.z = prev.z; a.vel.z = 0; }
    // Standing on a cliff face: slide down it.
    const e = 0.6, gx = height(a.pos.x + e, a.pos.z) - height(a.pos.x - e, a.pos.z), gz = height(a.pos.x, a.pos.z + e) - height(a.pos.x, a.pos.z - e);
    const s = Math.hypot(gx, gz) / (2 * e);
    if (s > STEEP && a.grounded) { const k = Math.min(9, (s - STEEP) * 10) * dt / Math.hypot(gx, gz); a.pos.x -= gx * k; a.pos.z -= gz * k; }
  }
  collideCylinder(a.pos, P.radius, a.pos.y + 0.3, a.pos.y + P.height);
  pushOutOfVehicles(a, P.radius);
  const fallFrom = a.vel.y;
  a.pos.y += a.vel.y * dt;
  // Head against a floor above.
  if (a.vel.y > 0) {
    const ceil = ceilingAt(a.pos.x, a.pos.z, prev.y + P.height - 0.1);
    if (a.pos.y + P.height > ceil) { a.pos.y = ceil - P.height; a.vel.y = 0; }
  }
  const g = groundAt(a.pos.x, a.pos.z, Math.max(prev.y, a.pos.y) + P.stepUp);
  if (a.pos.y <= g) {
    if (!a.grounded && fallFrom < -21) a.fallDamage = Math.round((-fallFrom - 21) * 6);
    a.pos.y = g; a.vel.y = 0; a.grounded = true;
  } else if (a.pos.y - g > 0.12 || a.vel.y > 0) a.grounded = false;
  else { a.pos.y = g; a.vel.y = 0; }
  const dx = a.pos.x - prev.x, dz = a.pos.z - prev.z;
  a.moving = Math.hypot(dx, dz) / Math.max(dt, 1e-4);
  a.walk += a.moving * dt * 1.6;
}

const STEEP = 1.1;
function tooSteep(x0, z0, x1, z1, feet) {
  const d = Math.hypot(x1 - x0, z1 - z0);
  if (d < 1e-5) return false;
  const h1 = height(x1, z1);
  if (h1 < feet + 0.02 || supportAt(x1, z1, feet + PLAYER.stepUp) > h1 + 0.05) return false;
  // Measure the slope over a short stride so tiny steps can't sneak up.
  const ux = (x1 - x0) / d, uz = (z1 - z0) / d;
  return height(x0 + ux * 0.5, z0 + uz * 0.5) - height(x0, z0) > 0.5 * STEEP;
}

export function groundAt(x, z, maxY) {
  return Math.max(height(x, z), WATER_Y - 1.1, supportAt(x, z, maxY));
}

export function inWater(a) { return a.pos.y < WATER_Y - 0.2; }

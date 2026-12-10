import * as THREE from 'three';
import { PLAYER, MAT_CAP, WATER_Y } from '../config.js';
import { height, onIce } from '../world/terrain.js';
import { supportAt, ceilingAt, collideCylinder } from '../world/structures.js';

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
    const sp = a.state === 'sky' ? P.skySpeed : P.glideSpeed;
    a.pos.x += wishX * sp * dt;
    a.pos.z += wishZ * sp * dt;
    a.pos.y -= (a.state === 'sky' ? P.skyFall : P.glideFall) * dt;
    const g = groundAt(a.pos.x, a.pos.z, a.pos.y + 0.1);
    if (a.state === 'sky' && a.pos.y - g < P.glideAt) a.state = 'glide';
    if (a.pos.y <= g) { a.pos.y = g; a.state = 'ground'; a.vel.set(0, 0, 0); }
    a.moving = 0;
    return;
  }
  prev.copy(a.pos);
  // Ice is slippery: you keep sliding and turn slowly.
  const ctl = a.grounded ? (onIce(a.pos.x, a.pos.z, a.pos.y) ? 0.08 : 1) : P.airControl;
  const sp = P.run * (a.down ? 0.3 : 1) * (a.heal ? 0.45 : 1) * (a.ads ? 0.65 : 1) * (inWater(a) ? 0.55 : 1);
  a.vel.x += (wishX * sp - a.vel.x) * Math.min(1, 14 * ctl * dt);
  a.vel.z += (wishZ * sp - a.vel.z) * Math.min(1, 14 * ctl * dt);
  if (jump && a.grounded && !a.down && !inWater(a)) { a.vel.y = P.jump; a.grounded = false; }
  a.vel.y -= P.gravity * dt;
  a.pos.x += a.vel.x * dt;
  a.pos.z += a.vel.z * dt;
  collideCylinder(a.pos, P.radius, a.pos.y + 0.3, a.pos.y + P.height);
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

export function groundAt(x, z, maxY) {
  return Math.max(height(x, z), WATER_Y - 1.1, supportAt(x, z, maxY));
}

export function inWater(a) { return a.pos.y < WATER_Y - 0.2; }

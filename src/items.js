// Items, floor loot, chests, ammo boxes and inventory rules.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WEAPONS, CONSUMABLES, AMMO, ODDS, RARITY, MATS } from './config.js';
import { weighted, rand, pick } from './rng.js';

// ---------- item factories ----------
export function rollGun(odds) {
  for (let tries = 0; tries < 40; tries++) {
    const w = weighted(WEAPONS.map((x) => x.weight));
    const r = weighted(odds);
    if (WEAPONS[w].d[r]) return { kind: 'gun', w, rarity: r, mag: WEAPONS[w].mag };
  }
  return { kind: 'gun', w: 0, rarity: 0, mag: WEAPONS[0].mag };
}
export function rollCons() {
  const c = weighted(CONSUMABLES.map((x) => x.weight));
  return { kind: 'cons', c, n: CONSUMABLES[c].q };
}
export function ammoFor(w) { return { kind: 'ammo', a: WEAPONS[w].ammo, n: AMMO[WEAPONS[w].ammo].drop }; }
export function rollAmmo() { const a = pick('LLMMMHSSR'.split('')); return { kind: 'ammo', a, n: AMMO[a].drop }; }
export function itemName(it) {
  if (it.kind === 'gun') return `${RARITY[it.rarity].name} ${WEAPONS[it.w].name}`;
  if (it.kind === 'cons') return `${CONSUMABLES[it.c].name}${it.n > 1 ? ' ×' + it.n : ''}`;
  if (it.kind === 'ammo') return `${AMMO[it.a].name} ammo ×${it.n}`;
  return `${MATS[it.m].name} ×${it.n}`;
}
export function itemRarity(it) {
  if (it.kind === 'gun') return it.rarity;
  if (it.kind === 'cons') return CONSUMABLES[it.c].rarity;
  return 0;
}

// Adds an item to an actor. Returns whatever did not fit (or null).
export function giveItem(a, it) {
  if (it.kind === 'ammo') { a.ammo[it.a] = Math.min(999, a.ammo[it.a] + it.n); return null; }
  if (it.kind === 'mat') { a.addMat(it.m, it.n); return null; }
  if (it.kind === 'cons') {
    const max = CONSUMABLES[it.c].max;
    for (const s of a.slots) if (s && s.kind === 'cons' && s.c === it.c && s.n < max) {
      const take = Math.min(max - s.n, it.n); s.n += take; it.n -= take;
      if (!it.n) return null;
    }
  }
  const i = a.slots.indexOf(null);
  if (i < 0) return it;
  a.slots[i] = it;
  if (a.isPlayer && a.sel === 0 && it.kind === 'gun') a.sel = i + 1;
  return null;
}

// ---------- world loot ----------
const loot = new Set();
const buckets = new Map();
const BK = 16;
const bk = (x, z) => Math.floor(x / BK) * 7919 + Math.floor(z / BK);
let boxMesh, beamMesh, chestMesh, lidMesh, ammoMesh;
const chests = [];
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const obj = new THREE.Object3D(), col = new THREE.Color();
let free = [], beamFree = [], used = 0, beamUsed = 0;
const LCAP = 4500;

export function initLoot(scene) {
  const mk = (geo, mat, cap, shadow) => {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.castShadow = shadow;
    for (let i = 0; i < cap; i++) { m.setMatrixAt(i, ZERO); m.setColorAt(i, col.set(0xffffff)); }
    scene.add(m);
    return m;
  };
  boxMesh = mk(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x222222 }), LCAP, true);
  beamMesh = mk(new THREE.CylinderGeometry(0.12, 0.35, 1, 8, 1, true).translate(0, 0.5, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), LCAP, false);
  const chestMat = new THREE.MeshLambertMaterial({ map: plankTex(), vertexColors: true, emissive: 0x3a2400 });
  chestMesh = mk(chestBodyGeo(), chestMat, 900, true);
  lidMesh = mk(chestLidGeo(), chestMat, 900, true);
  ammoMesh = mk(new THREE.BoxGeometry(0.9, 0.5, 0.55), new THREE.MeshLambertMaterial({ color: 0x5d6b3a }), 900, true);
}

// ---------- chest model ----------
// A wooden treasure chest: plank body with gold bands, rim and lock plate,
// and a rounded lid on a hinge along the back edge. Origin: bottom centre.
const CW = 1.1, CH = 0.6, CD = 0.7, WOOD = 0x9a5f2c, GOLD = 0xf2c230, DARK = 0x2a1606;
function plankTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#d9d9d9'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = `hsl(0,0%,${78 + (i % 2) * 8}%)`; g.fillRect(0, i * 32 + 2, 128, 28);
    g.strokeStyle = 'rgba(0,0,0,.18)';
    for (let k = 0; k < 6; k++) { g.beginPath(); const y = i * 32 + 6 + k * 4; g.moveTo(0, y); g.bezierCurveTo(40, y + 2, 80, y - 2, 128, y + 1); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function tinted(geo, hex, faceHex) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new THREE.Color(hex), arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  if (faceHex !== undefined) { const f = new THREE.Color(faceHex); for (let i = 12; i < 18; i++) f.toArray(arr, i * 3); } // BoxGeometry +y face
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
const boxAt = (w, h, d, x, y, z, hex, face) => tinted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex, face);
function chestBodyGeo() {
  const parts = [boxAt(CW, CH, CD, 0, CH / 2, 0, WOOD, DARK)]; // dark inside, seen when open
  for (const x of [-0.38, 0.38]) parts.push(boxAt(0.09, CH + 0.02, CD + 0.03, x, CH / 2, 0, GOLD));
  parts.push(boxAt(CW + 0.04, 0.07, CD + 0.04, 0, 0.035, 0, GOLD), boxAt(CW + 0.03, 0.05, CD + 0.03, 0, CH - 0.03, 0, GOLD));
  for (const x of [-CW / 2, CW / 2]) for (const z of [-CD / 2, CD / 2]) parts.push(boxAt(0.1, CH + 0.03, 0.1, x * 0.97, CH / 2, z * 0.97, GOLD));
  parts.push(boxAt(0.2, 0.22, 0.05, 0, CH - 0.12, CD / 2 + 0.02, GOLD), boxAt(0.05, 0.08, 0.02, 0, CH - 0.14, CD / 2 + 0.05, DARK));
  return mergeGeometries(parts.map((g) => { g.deleteAttribute('normal'); g.computeVertexNormals(); return g; }));
}
// Lid geometry has its hinge at the origin: it sits forward (+z) of the hinge.
function chestLidGeo() {
  const half = (r, len, x, hex) => tinted(new THREE.CylinderGeometry(r, r, len, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(x, 0, CD / 2), hex);
  const parts = [half(CD / 2, CW, 0, WOOD)];
  for (const x of [-0.38, 0.38]) parts.push(half(CD / 2 + 0.02, 0.09, x, GOLD));
  for (const x of [-CW / 2 + 0.03, CW / 2 - 0.03]) parts.push(half(CD / 2 + 0.015, 0.07, x, GOLD));
  parts.push(boxAt(0.2, 0.12, 0.05, 0, -0.02, CD + 0.02, GOLD));
  parts.push(boxAt(CW - 0.02, 0.02, CD - 0.02, 0, 0.01, CD / 2, 0x5a3412));
  return mergeGeometries(parts.map((g) => { if (g.index) g = g.toNonIndexed(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); return g; }));
}
const opening = new Set();
function placeLid(c, ang) {
  obj.position.set(c.pos.x - Math.sin(c.yaw) * CD / 2, c.pos.y + CH, c.pos.z - Math.cos(c.yaw) * CD / 2);
  obj.rotation.set(0, 0, 0); obj.rotation.order = 'YXZ'; obj.rotation.y = c.yaw; obj.rotation.x = ang; obj.scale.set(1, 1, 1);
  obj.updateMatrix(); lidMesh.setMatrixAt(c.inst, obj.matrix); obj.rotation.order = 'XYZ';
}

export function clearLoot() {
  for (const l of loot) removeLoot(l);
  for (const c of chests) { chestMesh.setMatrixAt(c.inst, ZERO); lidMesh.setMatrixAt(c.inst, ZERO); (c.ammo ? ammoMesh : chestMesh).setMatrixAt(c.inst, ZERO); }
  chests.length = 0; chestN = 0; ammoN = 0; opening.clear();
  free = []; beamFree = []; used = 0; beamUsed = 0;
}

export function dropLoot(it, x, y, z, scatter = 0) {
  if (used >= LCAP && !free.length) return null;
  const l = { item: it, pos: new THREE.Vector3(x, y, z), inst: free.length ? free.pop() : used++, beam: -1, t: Math.random() * 6 };
  if (scatter) { const a = Math.random() * 6.28, d = rand(0.3, scatter); l.pos.x += Math.cos(a) * d; l.pos.z += Math.sin(a) * d; }
  const r = itemRarity(it);
  boxMesh.setColorAt(l.inst, col.set(it.kind === 'ammo' ? 0x7e8a5a : it.kind === 'mat' ? MATS[it.m].color : RARITY[r].color));
  boxMesh.instanceColor.needsUpdate = true;
  if (it.kind === 'gun' && r >= 1) {
    l.beam = beamFree.length ? beamFree.pop() : beamUsed++;
    beamMesh.setColorAt(l.beam, col.set(RARITY[r].color));
    beamMesh.instanceColor.needsUpdate = true;
  }
  loot.add(l);
  const k = bk(l.pos.x, l.pos.z);
  if (!buckets.has(k)) buckets.set(k, new Set());
  buckets.get(k).add(l);
  l.bucket = k;
  return l;
}

export function removeLoot(l) {
  if (!loot.delete(l)) return;
  buckets.get(l.bucket)?.delete(l);
  boxMesh.setMatrixAt(l.inst, ZERO); free.push(l.inst);
  if (l.beam >= 0) { beamMesh.setMatrixAt(l.beam, ZERO); beamFree.push(l.beam); }
}

export function lootNear(x, z, r, fn) {
  const r2 = r * r;
  for (let i = Math.floor((x - r) / BK); i <= Math.floor((x + r) / BK); i++)
    for (let j = Math.floor((z - r) / BK); j <= Math.floor((z + r) / BK); j++) {
      const s = buckets.get(i * 7919 + j);
      if (s) for (const l of s) { const dx = l.pos.x - x, dz = l.pos.z - z; if (dx * dx + dz * dz < r2) fn(l, Math.sqrt(dx * dx + dz * dz)); }
    }
}

let chestN = 0, ammoN = 0;
export function addChest(x, y, z, yaw, ammo = false) {
  if ((ammo ? ammoN : chestN) >= 900) return { pos: new THREE.Vector3(x, y, z), open: true, ammo, inst: 0 };
  const c = { pos: new THREE.Vector3(x, y, z), yaw, open: false, ammo, inst: ammo ? ammoN++ : chestN++ };
  obj.position.set(x, y + (ammo ? 0.25 : 0), z); obj.rotation.set(0, yaw, 0); obj.scale.set(1, 1, 1); obj.updateMatrix();
  (ammo ? ammoMesh : chestMesh).setMatrixAt(c.inst, obj.matrix);
  if (!ammo) placeLid(c, 0);
  chests.push(c);
  return c;
}
export function getChests() { return chests; }

export function openChest(c, opener) {
  if (c.open) return;
  c.open = true;
  // Ammo boxes vanish; chests swing their lid open and stay, empty.
  if (c.ammo) ammoMesh.setMatrixAt(c.inst, ZERO);
  else { c.openT = 0; opening.add(c); }
  const { x, y, z } = c.pos;
  if (c.ammo) { dropLoot(rollAmmo(), x, y, z, 1); dropLoot(rollAmmo(), x, y, z, 1); return; }
  const g = rollGun(c.drop ? ODDS.drop : ODDS.chest);
  dropLoot(g, x, y, z, 1.2);
  dropLoot(ammoFor(g.w), x, y, z, 1.2);
  dropLoot(Math.random() < 0.6 ? rollCons() : rollAmmo(), x, y, z, 1.2);
  dropLoot({ kind: 'mat', m: (Math.random() * 3) | 0, n: 30 }, x, y, z, 1.2);
  if (c.drop) { dropLoot(rollCons(), x, y, z, 1.4); dropLoot({ kind: 'mat', m: 2, n: 100 }, x, y, z, 1.4); }
}

export function updateLoot(time, camPos) {
  // Draw only as many instances as have ever been handed out.
  boxMesh.count = used; beamMesh.count = beamUsed;
  for (const l of loot) {
    const dx = l.pos.x - camPos.x, dz = l.pos.z - camPos.z;
    if (dx * dx + dz * dz > 260 * 260) { boxMesh.setMatrixAt(l.inst, ZERO); if (l.beam >= 0) beamMesh.setMatrixAt(l.beam, ZERO); continue; }
    const it = l.item;
    const s = it.kind === 'gun' ? [0.22, 0.22, 0.9] : it.kind === 'cons' ? [0.42, 0.42, 0.42] : [0.4, 0.28, 0.3];
    obj.position.set(l.pos.x, l.pos.y + 0.45 + Math.sin(time * 2 + l.t) * 0.08, l.pos.z);
    obj.rotation.set(0, time * 0.9 + l.t, 0);
    obj.scale.set(s[0], s[1], s[2]);
    obj.updateMatrix();
    boxMesh.setMatrixAt(l.inst, obj.matrix);
    if (l.beam >= 0) {
      obj.position.y = l.pos.y; obj.scale.set(1, 3 + itemRarity(it), 1); obj.updateMatrix();
      beamMesh.setMatrixAt(l.beam, obj.matrix);
    }
  }
  for (const c of opening) {
    c.openT += 1 / 60;
    const k = Math.min(1, c.openT / 0.35);
    placeLid(c, -1.95 * (1 - (1 - k) * (1 - k)));
    if (k === 1) opening.delete(c);
  }
  for (const m of [boxMesh, beamMesh, chestMesh, lidMesh, ammoMesh]) m.instanceMatrix.needsUpdate = true;
}

export function supplyChest(x, y, z) {
  const c = addChest(x, y, z, 0);
  c.drop = true;
  for (const m of [chestMesh, lidMesh]) { m.setColorAt(c.inst, col.set(0x8fdcff)); m.instanceColor.needsUpdate = true; }
  return c;
}
export function resetChestColors() {
  for (const m of [chestMesh, lidMesh]) { for (let i = 0; i < 900; i++) m.setColorAt(i, col.set(0xffffff)); m.instanceColor.needsUpdate = true; }
}

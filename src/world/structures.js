// Grid-snapped build pieces (walls, floors, ramps) and world props (trees,
// rocks, cars). Everything is drawn with InstancedMesh, so the whole island's
// buildings cost a handful of draw calls. Also owns spatial lookups, ray
// casts, and structural collapse.
import * as THREE from 'three';
import { CELL, LEVEL_H, PIECE_T, MATS } from '../config.js';
import { height } from './terrain.js';

const W = CELL, H = LEVEL_H, T = PIECE_T;
const RAMP_LEN = Math.hypot(W, H), RAMP_ANG = Math.atan2(H, W);
const CAP = 9000;

const cells = new Map();                 // "ix,iz" -> Set of pieces/props
const pieces = new Map();                // key -> piece
let nextId = 1, stamp = 0;
const ck = (ix, iz) => ix * 100003 + iz;
const cellOf = (v) => Math.floor(v / W);

function addToCell(ix, iz, o) {
  const k = ck(ix, iz);
  let s = cells.get(k);
  if (!s) cells.set(k, (s = new Set()));
  s.add(o);
}
function removeFromCells(o) { for (const k of o.cells) cells.get(k)?.delete(o); }

// ---------- textures ----------
function makeTex(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const TEX = [
  () => makeTex((g) => {
    g.fillStyle = '#c99a5b'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      g.fillStyle = y % 32 ? '#b8874b' : '#d4a768'; g.fillRect(0, y, 128, 14);
      g.fillStyle = '#7a5530'; g.fillRect(0, y + 14, 128, 2);
    }
    g.strokeStyle = '#6b4627'; g.lineWidth = 6; g.strokeRect(3, 3, 122, 122);
  }),
  () => makeTex((g) => {
    g.fillStyle = '#8f4c42'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) for (let x = (y / 16) % 2 ? -16 : 0; x < 128; x += 32) {
      g.fillStyle = ['#b5655a', '#a85a4f', '#bf7064'][(x * 7 + y) % 3 & 3] || '#b5655a';
      g.fillRect(x + 1, y + 1, 30, 14);
    }
  }),
  () => makeTex((g) => {
    const gr = g.createLinearGradient(0, 0, 128, 128);
    gr.addColorStop(0, '#b9c4cf'); gr.addColorStop(1, '#8592a0');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#6f7b88';
    for (let x = 0; x < 128; x += 21) g.fillRect(x, 0, 3, 128);
    g.fillStyle = '#dfe6ec';
    for (const [x, y] of [[8, 8], [116, 8], [8, 116], [116, 116]]) g.fillRect(x - 3, y - 3, 6, 6);
  }),
];

// ---------- instanced pools ----------
class Pool {
  constructor(scene, geo, mat, cap, shadows = true) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = shadows; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.free = [];
    this.used = 0;
    this.cap = cap;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.dirty = true;
  }
  alloc() {
    if (this.free.length) return this.free.pop();
    if (this.used >= this.cap) return -1;
    this.mesh.count = ++this.used;
    return this.used - 1;
  }
  release(i) { if (i < 0) return; this.set(i, ZERO); this.free.push(i); }
  set(i, m) { this.mesh.setMatrixAt(i, m); this.dirty = true; }
  color(i, c) { this.mesh.setColorAt(i, c); this.mesh.instanceColor.needsUpdate = true; }
  flush() { if (this.dirty) { this.mesh.instanceMatrix.needsUpdate = true; this.dirty = false; } }
}
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

let piecePools = [], propPools = {};
const tmpObj = new THREE.Object3D();
const tmpCol = new THREE.Color();

export function initStructures(scene) {
  const box = new THREE.BoxGeometry(1, 1, 1);
  piecePools = MATS.map((m, i) => {
    const p = new Pool(scene, box, new THREE.MeshLambertMaterial({ map: TEX[i]() }), CAP);
    p.color(0, tmpCol.set(1, 1, 1));
    return p;
  });
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 1, 6).translate(0, 0.5, 0);
  const pineGeo = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
  const roundGeo = new THREE.IcosahedronGeometry(1, 0);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const carGeo = new THREE.BoxGeometry(1, 1, 1);
  const flat = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  propPools = {
    trunk: new Pool(scene, trunkGeo, flat(0x7a5232), 5200),
    pine: new Pool(scene, pineGeo, flat(0x2f7d3b), 3200),
    pineSnow: new Pool(scene, pineGeo, flat(0xe6eef2), 900),
    round: new Pool(scene, roundGeo, flat(0x58a43a), 2400),
    roundDark: new Pool(scene, roundGeo, flat(0x3f6430), 700),
    deadTrunk: new Pool(scene, trunkGeo, flat(0x4d4136), 500),
    cactus: new Pool(scene, new THREE.CylinderGeometry(0.32, 0.36, 1, 8).translate(0, 0.5, 0), flat(0x3f8f4a), 1800),
    rock: new Pool(scene, rockGeo, flat(0x9a9a92), 1100),
    car: new Pool(scene, carGeo, flat(0xffffff), 400),
    carTop: new Pool(scene, carGeo, flat(0xffffff), 400),
  };
  propPools.car.color(0, tmpCol.set(1, 1, 1));
  propPools.carTop.color(0, tmpCol.set(1, 1, 1));
}

export function flushStructures() {
  for (const p of piecePools) p.flush();
  for (const k in propPools) propPools[k].flush();
}

// ---------- piece geometry ----------
export function pieceKey(type, ix, iz, lv, axis) {
  return type === 'wall' ? `w${axis}${ix},${iz},${lv}` : `${type[0]}${ix},${iz},${lv}`;
}

function pieceBox(p) {
  const x0 = p.ix * W, z0 = p.iz * W, y0 = p.lv * H;
  if (p.type === 'wall') {
    return p.axis === 'x'
      ? { x0: x0 - T / 2, x1: x0 + T / 2, y0, y1: y0 + H, z0, z1: z0 + W }
      : { x0, x1: x0 + W, y0, y1: y0 + H, z0: z0 - T / 2, z1: z0 + T / 2 };
  }
  if (p.type === 'floor') return { x0, x1: x0 + W, y0: y0 - T, y1: y0, z0, z1: z0 + W };
  return { x0, x1: x0 + W, y0, y1: y0 + H, z0, z1: z0 + W };
}

function pieceMatrix(p, scale = 1) {
  const b = p.box;
  tmpObj.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
  tmpObj.rotation.set(0, 0, 0);
  if (p.type === 'ramp') {
    tmpObj.rotation.order = 'YZX';
    tmpObj.rotation.set(0, [0, -Math.PI / 2, Math.PI, Math.PI / 2][p.dir], RAMP_ANG);
    tmpObj.scale.set(RAMP_LEN, T, W);
  } else {
    tmpObj.rotation.order = 'XYZ';
    tmpObj.scale.set(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
  }
  if (scale !== 1) tmpObj.scale.multiplyScalar(scale);
  tmpObj.updateMatrix();
  return tmpObj.matrix;
}

// Ramp progress 0..1 along its rise direction at (x, z).
function rampT(p, x, z) {
  const u = (x - p.ix * W) / W, v = (z - p.iz * W) / W;
  return [u, v, 1 - u, 1 - v][p.dir];
}
export function rampSurface(p, x, z) {
  return p.lv * H + Math.max(0, Math.min(1, rampT(p, x, z))) * H + 0.12;
}

export function getPiece(key) { return pieces.get(key); }
export function allPieces() { return pieces.values(); }

export function canPlace(type, ix, iz, lv, axis) {
  if (lv < -1 || lv > 40) return false;
  return !pieces.has(pieceKey(type, ix, iz, lv, axis));
}

// Places a piece. built=true means it grows to full hp over the material's
// build time (player builds); static map pieces spawn finished.
export function placePiece({ type, ix, iz, lv, axis = 'x', dir = 0, mat = 0, built = false, owner = null }) {
  const key = pieceKey(type, ix, iz, lv, axis);
  if (pieces.has(key)) return null;
  const pool = piecePools[mat];
  const inst = pool.alloc();
  if (inst < 0) return null;
  const maxHp = MATS[mat].hp;
  const p = {
    id: nextId++, kind: 'piece', type, ix, iz, lv, axis, dir, mat, key, inst, owner,
    maxHp, hp: built ? maxHp * 0.1 : maxHp, building: built ? MATS[mat].time : 0, buildLeft: 0,
    built, cells: [], stamp: 0,
  };
  p.buildLeft = p.building;
  p.box = pieceBox(p);
  pieces.set(key, p);
  if (type === 'wall') {
    const a = axis === 'x' ? [[ix - 1, iz], [ix, iz]] : [[ix, iz - 1], [ix, iz]];
    for (const [cx, cz] of a) { addToCell(cx, cz, p); p.cells.push(ck(cx, cz)); }
  } else { addToCell(ix, iz, p); p.cells.push(ck(ix, iz)); }
  pool.set(inst, pieceMatrix(p, built ? 0.35 : 1));
  tint(p);
  return p;
}

function tint(p) {
  const f = p.hp / p.maxHp;
  if (p.buildLeft > 0) tmpCol.setRGB(0.55, 0.75, 1.25);
  else tmpCol.setRGB(0.55 + 0.45 * f, 0.55 + 0.45 * f, 0.55 + 0.45 * f);
  piecePools[p.mat].color(p.inst, tmpCol);
}

export function removePiece(p) {
  if (!pieces.has(p.key)) return;
  pieces.delete(p.key);
  removeFromCells(p);
  piecePools[p.mat].release(p.inst);
  p.dead = true;
}

// Advances in-progress builds: hp and size grow over the build time.
const building = new Set();
export function trackBuild(p) { if (p) building.add(p); }
export function updateBuilds(dt) {
  for (const p of building) {
    if (p.dead) { building.delete(p); continue; }
    const step = Math.min(dt, p.buildLeft);
    p.buildLeft -= step;
    p.hp = Math.min(p.maxHp, p.hp + (p.maxHp * 0.9 * step) / p.building);
    const s = 0.35 + 0.65 * (1 - p.buildLeft / p.building);
    piecePools[p.mat].set(p.inst, pieceMatrix(p, s));
    tint(p);
    if (p.buildLeft <= 0) building.delete(p);
  }
}

// Returns true if the piece was destroyed.
export function damagePiece(p, dmg, onCollapse) {
  if (p.dead) return false;
  p.hp -= dmg;
  if (p.hp <= 0) {
    removePiece(p);
    collapseAround(p, onCollapse);
    return true;
  }
  tint(p);
  return false;
}

// ---------- props ----------
const props = [];
export function addProp(kind, x, z, s, opt = {}) {
  const y = height(x, z);
  const pr = { id: nextId++, kind: 'prop', type: kind, x, z, y, s, cells: [], stamp: 0, insts: [] };
  if (kind === 'tree') {
    const pine = opt.pine, crown = pine ? (opt.snow ? 'pineSnow' : 'pine') : (opt.dark ? 'roundDark' : 'round');
    pr.r = 0.45 * s; pr.h = 9 * s; pr.maxHp = pr.hp = 160; pr.mat = 0;
    const ti = propPools.trunk.alloc();
    tmpObj.rotation.set(0, 0, 0); tmpObj.rotation.order = 'XYZ';
    tmpObj.position.set(x, y - 0.3, z); tmpObj.scale.set(s, pine ? 3.2 * s : 3.6 * s, s); tmpObj.updateMatrix();
    propPools.trunk.set(ti, tmpObj.matrix); pr.insts.push(['trunk', ti]);
    const ci = propPools[crown].alloc();
    if (pine) { tmpObj.position.set(x, y + 1.8 * s, z); tmpObj.scale.set(2.6 * s, 7.5 * s, 2.6 * s); }
    else { tmpObj.position.set(x, y + 4.6 * s, z); tmpObj.scale.set(2.9 * s, 2.5 * s, 2.9 * s); tmpObj.rotation.y = x; }
    tmpObj.updateMatrix();
    propPools[crown].set(ci, tmpObj.matrix); pr.insts.push([crown, ci]);
  } else if (kind === 'deadtree') {
    pr.r = 0.4 * s; pr.h = 7 * s; pr.maxHp = pr.hp = 100; pr.mat = 0;
    for (const [ox, oy, sx, sy, rz] of [[0, -0.3, 0.8, 5.5, 0], [0.5, 3, 0.4, 2.2, -0.7], [-0.4, 3.6, 0.35, 1.8, 0.8]]) {
      const ti = propPools.deadTrunk.alloc();
      tmpObj.rotation.set(0, x, rz); tmpObj.position.set(x + ox * s, y + oy * s, z); tmpObj.scale.set(sx * s, sy * s, sx * s); tmpObj.updateMatrix();
      propPools.deadTrunk.set(ti, tmpObj.matrix); pr.insts.push(['deadTrunk', ti]);
    }
  } else if (kind === 'cactus') {
    pr.r = 0.45 * s; pr.h = 4 * s; pr.maxHp = pr.hp = 120; pr.mat = 0;
    const yaw = x * 1.7;
    for (const [ox, oy, h, rz] of [[0, -0.2, 3.8, 0], [0.55, 1.4, 1.3, 0], [-0.5, 1.9, 1.1, 0], [0.3, 1.4, 0.6, -Math.PI / 2], [-0.25, 1.9, 0.5, Math.PI / 2]]) {
      const ci = propPools.cactus.alloc();
      tmpObj.rotation.set(0, yaw, rz);
      tmpObj.position.set(x + Math.cos(yaw) * ox * s, y + oy * s, z - Math.sin(yaw) * ox * s);
      tmpObj.scale.set(rz ? 0.7 * s : (oy > 0 ? 0.75 : 1) * s, h * s, rz ? 0.7 * s : (oy > 0 ? 0.75 : 1) * s);
      tmpObj.updateMatrix();
      propPools.cactus.set(ci, tmpObj.matrix); pr.insts.push(['cactus', ci]);
    }
  } else if (kind === 'rock') {
    pr.r = 1.3 * s; pr.h = 1.7 * s; pr.maxHp = pr.hp = 300; pr.mat = 1;
    const ri = propPools.rock.alloc();
    tmpObj.position.set(x, y + 0.3 * s, z); tmpObj.rotation.set(x * 3, z * 2, 0); tmpObj.scale.set(1.6 * s, 1.2 * s, 1.4 * s); tmpObj.updateMatrix();
    propPools.rock.set(ri, tmpObj.matrix); pr.insts.push(['rock', ri]);
  } else if (kind === 'car') {
    pr.r = 1.5; pr.h = 1.6; pr.maxHp = pr.hp = 400; pr.mat = 2;
    const yaw = opt.yaw || 0;
    const bi = propPools.car.alloc(), ti = propPools.carTop.alloc();
    tmpObj.rotation.set(0, yaw, 0);
    tmpObj.position.set(x, y + 0.65, z); tmpObj.scale.set(4.2, 0.9, 1.9); tmpObj.updateMatrix();
    propPools.car.set(bi, tmpObj.matrix); propPools.car.color(bi, tmpCol.set(opt.color || 0xcc3333));
    tmpObj.position.set(x, y + 1.35, z); tmpObj.scale.set(2.2, 0.6, 1.7); tmpObj.updateMatrix();
    propPools.carTop.set(ti, tmpObj.matrix); propPools.carTop.color(ti, tmpCol.set(0x2b3440));
    pr.insts.push(['car', bi], ['carTop', ti]);
  }
  const c0x = cellOf(x - pr.r), c1x = cellOf(x + pr.r), c0z = cellOf(z - pr.r), c1z = cellOf(z + pr.r);
  for (let i = c0x; i <= c1x; i++) for (let j = c0z; j <= c1z; j++) { addToCell(i, j, pr); pr.cells.push(ck(i, j)); }
  props.push(pr);
  return pr;
}

export function damageProp(pr, dmg) {
  if (pr.dead) return false;
  pr.hp -= dmg;
  if (pr.hp <= 0) {
    pr.dead = true;
    removeFromCells(pr);
    for (const [k, i] of pr.insts) propPools[k].release(i);
    return true;
  }
  return false;
}

export function clearWorld() {
  for (const p of [...pieces.values()]) removePiece(p);
  for (const pr of props) if (!pr.dead) { removeFromCells(pr); for (const [k, i] of pr.insts) propPools[k].release(i); }
  props.length = 0;
  building.clear();
  cells.clear();
}

// ---------- queries ----------
export function nearby(x, z, r, fn) {
  const s = ++stamp;
  const c0x = cellOf(x - r), c1x = cellOf(x + r), c0z = cellOf(z - r), c1z = cellOf(z + r);
  for (let i = c0x; i <= c1x; i++) for (let j = c0z; j <= c1z; j++) {
    const set = cells.get(ck(i, j));
    if (!set) continue;
    for (const o of set) { if (o.stamp === s) continue; o.stamp = s; fn(o); }
  }
}

// Highest walkable surface under (x, z) that is no higher than maxY.
export function supportAt(x, z, maxY) {
  let best = -Infinity;
  const set = cells.get(ck(cellOf(x), cellOf(z)));
  if (set) for (const o of set) {
    if (o.kind !== 'piece') continue;
    let y;
    if (o.type === 'floor') y = o.box.y1;
    else if (o.type === 'ramp') y = rampSurface(o, x, z);
    else continue;
    if (y <= maxY && y > best) best = y;
  }
  return best;
}

// Lowest ceiling (floor underside) above y at (x, z).
export function ceilingAt(x, z, y) {
  let best = Infinity;
  const set = cells.get(ck(cellOf(x), cellOf(z)));
  if (set) for (const o of set) if (o.kind === 'piece' && o.type === 'floor' && o.box.y0 >= y - 0.05 && o.box.y0 < best) best = o.box.y0;
  return best;
}

// Push a vertical cylinder (feet y0..y1) out of walls and props.
export function collideCylinder(pos, r, y0, y1) {
  let hit = false;
  nearby(pos.x, pos.z, r + 1, (o) => {
    if (o.kind === 'piece') {
      if (o.type !== 'wall') return;
      const b = o.box;
      if (y1 <= b.y0 + 0.05 || y0 >= b.y1 - 0.05) return;
      const cx = Math.max(b.x0, Math.min(pos.x, b.x1)), cz = Math.max(b.z0, Math.min(pos.z, b.z1));
      const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) return;
      hit = true;
      if (d2 > 1e-8) { const d = Math.sqrt(d2), push = r - d; pos.x += (dx / d) * push; pos.z += (dz / d) * push; }
      else if (o.axis === 'x') pos.x += pos.x < (b.x0 + b.x1) / 2 ? -(pos.x - b.x0 + r) : b.x1 - pos.x + r;
      else pos.z += pos.z < (b.z0 + b.z1) / 2 ? -(pos.z - b.z0 + r) : b.z1 - pos.z + r;
    } else {
      if (y0 > o.y + o.h || y1 < o.y - 1) return;
      const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), m = r + o.r;
      if (d >= m) return;
      hit = true;
      if (d > 1e-6) { pos.x = o.x + (dx / d) * m; pos.z = o.z + (dz / d) * m; } else pos.x += m;
    }
  });
  return hit;
}

function rayBox(o, d, b, max) {
  let t0 = 0, t1 = max;
  for (const [oa, da, lo, hi] of [[o.x, d.x, b.x0, b.x1], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.z0, b.z1]]) {
    if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) return Infinity; continue; }
    let a = (lo - oa) / da, c = (hi - oa) / da;
    if (a > c) [a, c] = [c, a];
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

function rayRamp(o, d, p, max) {
  // Surface: y = lv*H + t(x,z)*H. Linear along the ray, so solve directly.
  const dt = [d.x, d.z, -d.x, -d.z][p.dir] / W;
  const f0 = o.y - (p.lv * H + rampT(p, o.x, o.z) * H);
  const df = d.y - dt * H;
  if (Math.abs(df) < 1e-9) return Infinity;
  const s = -f0 / df;
  if (s < 0 || s > max) return Infinity;
  const x = o.x + d.x * s, z = o.z + d.z * s, b = p.box;
  if (x < b.x0 - 0.01 || x > b.x1 + 0.01 || z < b.z0 - 0.01 || z > b.z1 + 0.01) return Infinity;
  return s;
}

function rayProp(o, d, pr, max) {
  const ox = o.x - pr.x, oz = o.z - pr.z;
  const a = d.x * d.x + d.z * d.z;
  let t;
  if (a < 1e-9) { if (ox * ox + oz * oz > pr.r * pr.r) return Infinity; t = 0; }
  else {
    const b = ox * d.x + oz * d.z, c = ox * ox + oz * oz - pr.r * pr.r, disc = b * b - a * c;
    if (disc < 0) return Infinity;
    t = (-b - Math.sqrt(disc)) / a;
    if (t < 0) t = c < 0 ? 0 : Infinity;
  }
  if (t > max) return Infinity;
  const y = o.y + d.y * t;
  const top = pr.type === 'tree' ? pr.y + 4 : pr.y + pr.h;
  if (y < pr.y - 0.5 || y > top) return Infinity;
  return t;
}

// Walks the build grid along the ray (2D DDA) and returns the nearest hit
// piece or prop: { t, obj } or null.
export function rayStructures(o, d, max, ignore = null) {
  const s = ++stamp;
  let ix = cellOf(o.x), iz = cellOf(o.z);
  const stepX = d.x > 0 ? 1 : -1, stepZ = d.z > 0 ? 1 : -1;
  const tdx = Math.abs(d.x) < 1e-9 ? Infinity : W / Math.abs(d.x);
  const tdz = Math.abs(d.z) < 1e-9 ? Infinity : W / Math.abs(d.z);
  let tmx = Math.abs(d.x) < 1e-9 ? Infinity : ((d.x > 0 ? (ix + 1) * W - o.x : o.x - ix * W) / Math.abs(d.x));
  let tmz = Math.abs(d.z) < 1e-9 ? Infinity : ((d.z > 0 ? (iz + 1) * W - o.z : o.z - iz * W) / Math.abs(d.z));
  let best = null, bt = max, tCell = 0;
  for (let n = 0; n < 4000 && tCell <= bt; n++) {
    const set = cells.get(ck(ix, iz));
    if (set) for (const obj of set) {
      if (obj.stamp === s || obj === ignore) continue;
      obj.stamp = s;
      let t;
      if (obj.kind === 'prop') t = rayProp(o, d, obj, bt);
      else if (obj.type === 'ramp') t = rayRamp(o, d, obj, bt);
      else t = rayBox(o, d, obj.box, bt);
      if (t < bt) { bt = t; best = obj; }
    }
    if (tmx < tmz) { tCell = tmx; tmx += tdx; ix += stepX; } else { tCell = tmz; tmz += tdz; iz += stepZ; }
    if (tCell > max) break;
  }
  return best ? { t: bt, obj: best } : null;
}

// ---------- structural collapse ----------
function touching(a, b) {
  const e = 0.15, A = a.box, B = b.box;
  return A.x0 <= B.x1 + e && B.x0 <= A.x1 + e && A.y0 <= B.y1 + e && B.y0 <= A.y1 + e && A.z0 <= B.z1 + e && B.z0 <= A.z1 + e;
}
function grounded(p) {
  const b = p.box;
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  return b.y0 <= height(cx, cz) + 0.35 || b.y0 <= 0.05 && p.lv <= 0;
}
function neighbours(p) {
  const out = [];
  const b = p.box;
  nearby((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, W, (o) => { if (o.kind === 'piece' && o !== p && touching(p, o)) out.push(o); });
  return out;
}

// After `gone` is removed, drop any connected group that no longer reaches
// the ground. Large groups (over the search cap) are assumed supported.
export function collapseAround(gone, onCollapse) {
  const checked = new Set();
  for (const start of neighbours(gone)) {
    if (checked.has(start) || start.dead) continue;
    const comp = [start], seen = new Set([start]);
    let supported = false;
    for (let i = 0; i < comp.length && !supported; i++) {
      const p = comp[i];
      if (grounded(p) || comp.length > 700) { supported = true; break; }
      for (const nb of neighbours(p)) if (!seen.has(nb)) { seen.add(nb); comp.push(nb); }
    }
    for (const p of comp) checked.add(p);
    if (!supported) for (const p of comp) { removePiece(p); onCollapse?.(p); }
  }
}

export function pieceCenter(p) {
  const b = p.box;
  return new THREE.Vector3((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
}

export function makeGhost(scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x5ab8ff, transparent: true, opacity: 0.38, depthWrite: false }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xbfe6ff }));
  m.add(edges);
  m.visible = false;
  scene.add(m);
  return {
    mesh: m,
    show(spec, ok) {
      const p = { ...spec };
      p.box = pieceBox(p);
      m.matrixAutoUpdate = false;
      m.matrix.copy(pieceMatrix(p));
      m.material.color.set(ok ? 0x5ab8ff : 0xff5a5a);
      m.visible = true;
    },
    hide() { m.visible = false; },
  };
}

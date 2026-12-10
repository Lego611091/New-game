// Grid-snapped build pieces (walls, floors, ramps) and world props (trees,
// rocks, cars). Everything is drawn with InstancedMesh, so the whole island's
// buildings cost a handful of draw calls. Also owns spatial lookups, ray
// casts, and structural collapse.
import * as THREE from 'three';
import { CELL, LEVEL_H, PIECE_T, MATS } from '../config.js';
import { height } from './terrain.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
let TS = 256;
function makeTex(draw, size = 256) {
  TS = size;
  const c = document.createElement('canvas');
  c.width = c.height = TS;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  TS = 256;
  return t;
}
// Seeded noise speckle so surfaces don't look flat.
function grain(g, amt, seed = 1) {
  let s = seed * 9301;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600 * (TS / 256) ** 2; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${amt * r()})` : `rgba(255,255,255,${amt * r()})`;
    g.fillRect(r() * TS, r() * TS, 2 + r() * 3, 1 + r() * 2);
  }
}
function planks(g, base, dark, light, rows = 8) {
  g.fillStyle = base; g.fillRect(0, 0, TS, TS);
  const h = TS / rows;
  for (let y = 0; y < rows; y++) {
    g.fillStyle = y % 2 ? dark : light; g.fillRect(0, y * h, TS, h - 3);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y * h + h - 3, TS, 3);
    const off = (y * 97) % TS;
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(off, y * h, 3, h - 3);
  }
  grain(g, 0.12, rows);
}
function bricks(g, base, mortar, tones) {
  g.fillStyle = mortar; g.fillRect(0, 0, TS, TS);
  const bh = 20, bw = 52;
  for (let y = 0, r = 0; y < TS; y += bh, r++) for (let x = r % 2 ? -bw / 2 : 0; x < TS; x += bw) {
    g.fillStyle = tones[(x * 7 + y * 3 + r) % tones.length | 0] || base;
    g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
  }
  grain(g, 0.14, 3);
}
function siding(g) {
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, TS, TS);
  for (let y = 0; y < TS; y += 21) {
    const gr = g.createLinearGradient(0, y, 0, y + 21);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.85, '#e4e4e4'); gr.addColorStop(1, '#b9b9b9');
    g.fillStyle = gr; g.fillRect(0, y, TS, 21);
  }
  grain(g, 0.05, 5);
  g.fillStyle = '#fbfbfb'; g.fillRect(0, 0, 12, TS); g.fillRect(TS - 12, 0, 12, TS); // corner trim
}
function windowPane(g, x, y, w, h, frame = '#ffffff', glass = ['#9fd4f2', '#3f7fae']) {
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x - 4, y + h + 2, w + 8, 8); // sill shadow
  g.fillStyle = frame; g.fillRect(x - 8, y - 8, w + 16, h + 16);
  const gr = g.createLinearGradient(x, y, x + w, y + h);
  gr.addColorStop(0, glass[0]); gr.addColorStop(1, glass[1]);
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,.45)';
  g.beginPath(); g.moveTo(x + w * 0.15, y + h); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.75, y); g.lineTo(x + w * 0.35, y + h); g.fill();
  g.fillStyle = frame; g.fillRect(x + w / 2 - 3, y, 6, h); g.fillRect(x, y + h / 2 - 3, w, 6);
}
function stone(g) {
  g.fillStyle = '#6f6a62'; g.fillRect(0, 0, TS, TS);
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0, row = 0; y < TS; y += 32, row++) for (let x = -(row % 2) * 30; x < TS; ) {
    const w = 44 + r() * 36, v = 130 + r() * 40 | 0;
    g.fillStyle = `rgb(${v},${v - 6},${v - 16})`; g.fillRect(x + 3, y + 3, w - 6, 26);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + 3, y + 3, w - 6, 4);
    x += w;
  }
  grain(g, 0.16, 9);
}
function corrugated(g, col) {
  for (let x = 0; x < TS; x += 16) {
    const gr = g.createLinearGradient(x, 0, x + 16, 0);
    gr.addColorStop(0, col[0]); gr.addColorStop(0.5, col[1]); gr.addColorStop(1, col[0]);
    g.fillStyle = gr; g.fillRect(x, 0, 16, TS);
  }
  g.fillStyle = 'rgba(80,40,20,.18)';
  for (let i = 0; i < 30; i++) g.fillRect((i * 53) % TS, TS - 20 - (i * 17) % 40, 3, 20 + (i * 7) % 30); // rust streaks
  grain(g, 0.08, 11);
}
// Rough vertical boards lashed to cross beams: the classic build-wall look.
function woodWall(g) {
  const n = TS, u = n / 256;
  let sd = 41; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#3d2614'; g.fillRect(0, 0, n, n);
  const tones = ['#b9824a', '#c99456', '#a8733f', '#d1a066', '#9d6836', '#bf8a50'];
  for (let x = 0; x < n;) {
    const w = (30 + r() * 14) * u, top = r() * 10 * u, c = tones[(r() * tones.length) | 0];
    g.fillStyle = c; g.fillRect(x + 2 * u, top, w - 4 * u, n - top - r() * 8 * u);
    const lg = g.createLinearGradient(x, 0, x + w, 0);
    lg.addColorStop(0, 'rgba(255,235,200,.35)'); lg.addColorStop(0.18, 'rgba(255,235,200,0)'); lg.addColorStop(0.8, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(40,20,5,.45)');
    g.fillStyle = lg; g.fillRect(x + 2 * u, top, w - 4 * u, n);
    for (let k = 0; k < 7; k++) { g.fillStyle = `rgba(70,40,15,${0.15 + r() * 0.2})`; g.fillRect(x + 4 * u + r() * (w - 10 * u), top, 1.2 * u, n); }
    if (r() < 0.6) { g.fillStyle = 'rgba(70,40,15,.55)'; g.beginPath(); g.ellipse(x + w / 2, r() * n, 3 * u, 6 * u, 0, 0, 7); g.fill(); }
    x += w;
  }
  const beam = (y, h) => {
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y + h, n, 6 * u);
    g.fillStyle = '#8c5a2c'; g.fillRect(0, y, n, h);
    g.fillStyle = 'rgba(255,225,170,.35)'; g.fillRect(0, y, n, 3 * u);
    g.fillStyle = 'rgba(40,20,5,.4)'; g.fillRect(0, y + h - 3 * u, n, 3 * u);
    for (let k = 0; k < 10; k++) { g.fillStyle = 'rgba(60,30,10,.25)'; g.fillRect(r() * n, y + 4 * u + r() * (h - 8 * u), 30 * u, 1.2 * u); }
    // Rope lashings.
    for (const lx of [n * 0.12, n * 0.5, n * 0.88]) {
      g.fillStyle = '#d9c08a'; g.fillRect(lx - 7 * u, y - 3 * u, 14 * u, h + 6 * u);
      g.fillStyle = 'rgba(90,60,20,.55)';
      for (let k = 0; k < h + 6 * u; k += 4 * u) g.fillRect(lx - 7 * u, y - 3 * u + k, 14 * u, 1.4 * u);
    }
  };
  beam(14 * u, 22 * u); beam(n - 40 * u, 22 * u);
  g.strokeStyle = '#5a3a1c'; g.lineWidth = 8 * u; g.strokeRect(4 * u, 4 * u, n - 8 * u, n - 8 * u);
  grain(g, 0.08, 3);
}
// Cream plaster between dark oak beams, with an X brace in the lower panels.
function timber(g, win) {
  const n = TS;
  g.fillStyle = '#efe1c2'; g.fillRect(0, 0, n, n);
  grain(g, 0.07, 23);
  const beam = (x0, y0, x1, y1, w = 14) => {
    g.strokeStyle = '#3f2a1b'; g.lineWidth = w; g.lineCap = 'square';
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = 'rgba(255,220,170,.18)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x0 - 3, y0 - 3); g.lineTo(x1 - 3, y1 - 3); g.stroke();
  };
  beam(0, 8, n, 8, 18); beam(0, n - 8, n, n - 8, 18); beam(8, 0, 8, n, 16); beam(n - 8, 0, n - 8, n, 16);
  beam(0, n * 0.56, n, n * 0.56, 12);
  if (win) {
    // Warm-lit window with dark mullions.
    const x = 70, y = 54, w = 116, h = 74;
    g.fillStyle = '#3f2a1b'; g.fillRect(x - 10, y - 10, w + 20, h + 20);
    const gr = g.createLinearGradient(x, y, x, y + h);
    gr.addColorStop(0, '#ffe7a6'); gr.addColorStop(1, '#f0a24a');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = '#3f2a1b'; g.fillRect(x + w / 2 - 4, y, 8, h); g.fillRect(x, y + h / 2 - 3, w, 6);
    g.fillStyle = '#6b4a2e'; g.fillRect(x - 14, y + h + 8, w + 28, 10);
    beam(28, n * 0.56, 128, n - 8, 10); beam(228, n * 0.56, 128, n - 8, 10);
  } else {
    beam(n * 0.5, 0, n * 0.5, n, 12);
    beam(16, n * 0.56, n * 0.5, n - 8, 10); beam(n - 16, n * 0.56, n * 0.5, n - 8, 10);
    beam(16, 16, n * 0.5, n * 0.56, 10);
  }
  // Grime near the bottom.
  const dg = g.createLinearGradient(0, n * 0.7, 0, n);
  dg.addColorStop(0, 'rgba(80,60,40,0)'); dg.addColorStop(1, 'rgba(80,60,40,.25)');
  g.fillStyle = dg; g.fillRect(0, 0, n, n);
}
const LOOK_TEX = {
  wood: (g) => woodWall(g),
  brick: (g) => { bricks(g, '#b5655a', '#7c4a40', ['#b5655a', '#a85a4f', '#bf7064', '#9c5247']); g.strokeStyle = '#5e3a33'; g.lineWidth = 10; g.strokeRect(5, 5, TS - 10, TS - 10); },
  metal: (g) => { corrugated(g, ['#8592a0', '#c3ccd6']); g.strokeStyle = '#59636e'; g.lineWidth = 12; g.strokeRect(6, 6, TS - 12, TS - 12); for (const [x, y] of [[18, 18], [TS - 18, 18], [18, TS - 18], [TS - 18, TS - 18]]) { g.fillStyle = '#e6ebf0'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); } },
  siding: (g) => siding(g),
  sidingWin: (g) => { siding(g); windowPane(g, 76, 70, 104, 100); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(48, 62, 18, 116); g.fillRect(190, 62, 18, 116); },
  brickWall: (g) => bricks(g, '#b5655a', '#cdbfae', ['#b5655a', '#a85a4f', '#bf7064', '#9c5247', '#ad6a52']),
  brickWin: (g) => { bricks(g, '#b5655a', '#cdbfae', ['#b5655a', '#a85a4f', '#bf7064', '#9c5247', '#ad6a52']); g.fillStyle = '#d8cfc2'; g.fillRect(64, 52, 128, 14); windowPane(g, 78, 72, 100, 110, '#efe9df', ['#a9d3ea', '#2f5f86']); },
  shop: (g) => { g.fillStyle = '#e9e2d4'; g.fillRect(0, 0, TS, TS); grain(g, 0.06, 13); g.fillStyle = '#3a4048'; g.fillRect(0, 70, TS, 186); windowPane(g, 18, 84, TS - 36, 150, '#3a4048', ['#bfe6f7', '#3d7aa3']); g.fillStyle = '#d64545'; g.fillRect(0, 34, TS, 30); g.fillStyle = '#fff'; for (let x = 0; x < TS; x += 32) g.fillRect(x, 34, 16, 30); },
  stone: (g) => stone(g),
  stoneWin: (g) => { stone(g); g.fillStyle = '#4c4842'; g.fillRect(112, 40, 32, 150); g.fillStyle = '#16181c'; g.fillRect(118, 46, 20, 138); g.beginPath(); g.arc(128, 46, 10, Math.PI, 0); g.fill(); },
  floorWood: (g) => planks(g, '#8a5f36', '#94673b', '#a37444', 10),
  shingle: (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, TS, TS); for (let y = 0, r = 0; y < TS; y += 24, r++) for (let x = r % 2 ? -16 : 0; x < TS; x += 32) { const v = 190 + ((x * 13 + y * 7) % 50); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 1, y, 30, 22); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 1, y + 20, 30, 4); } grain(g, 0.1, 17); },
  concrete: (g) => { g.fillStyle = '#a6a6a2'; g.fillRect(0, 0, TS, TS); grain(g, 0.2, 19); g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 3; g.strokeRect(2, 2, TS - 4, TS - 4); },
  corr: (g) => corrugated(g, ['#5d7f95', '#8fb0c4']),
  corrWin: (g) => { corrugated(g, ['#5d7f95', '#8fb0c4']); windowPane(g, 30, 30, TS - 60, 50, '#3d4c57', ['#cfe9f6', '#5d8fb0']); },
  timber: (g) => timber(g, false),
  timberWin: (g) => timber(g, true),
};
// Look index -> name. 0..2 match build materials (player builds).
export const LOOKS = Object.keys(LOOK_TEX);
export const LOOK = Object.fromEntries(LOOKS.map((k, i) => [k, i]));

// ---------- instanced pools ----------
// An old parked sedan (scenery you can harvest for metal), long axis along x.
function sedanGeo() {
  const parts = [];
  const add = (geo, hex) => {
    const g = geo.toNonIndexed(), n = g.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
    parts.push(g);
  };
  const box = (w, h, d, x, y, z, hex) => add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
  const glass = 0x2a3846, dark = 0x232427;
  box(4.2, 0.62, 1.86, 0, 0.72, 0, 0xffffff);          // body
  box(2.1, 0.12, 1.62, -0.15, 1.62, 0, 0xffffff);      // roof
  box(2.3, 0.5, 1.7, -0.15, 1.3, 0, glass);            // glass band
  box(0.1, 0.5, 1.72, 0.82, 1.3, 0, 0xffffff);         // pillars
  box(0.1, 0.5, 1.72, -1.12, 1.3, 0, 0xffffff);
  box(0.24, 0.22, 2.0, 2.1, 0.55, 0, dark);            // bumpers
  box(0.24, 0.22, 2.0, -2.1, 0.55, 0, dark);
  box(0.05, 0.14, 0.34, 2.11, 0.86, 0.6, 0xfff1b0);    // lights
  box(0.05, 0.14, 0.34, 2.11, 0.86, -0.6, 0xfff1b0);
  box(0.05, 0.14, 0.3, -2.11, 0.86, 0.62, 0xd83a2e);
  box(0.05, 0.14, 0.3, -2.11, 0.86, -0.62, 0xd83a2e);
  for (const x of [-1.35, 1.35]) for (const z of [-0.84, 0.84]) {
    add(new THREE.CylinderGeometry(0.38, 0.38, 0.3, 12).rotateX(Math.PI / 2).translate(x, 0.38, z), 0x1c1d1f);
    add(new THREE.CylinderGeometry(0.18, 0.18, 0.32, 8).rotateX(Math.PI / 2).translate(x, 0.38, z), 0xaab0b6);
  }
  return mergeGeometries(parts);
}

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

// Props split into square chunks of the island, one InstancedMesh per chunk,
// so whole chunks off screen (or outside the shadow camera) are skipped.
// Callers use it like a Pool: alloc() hands out a token, and the chunk is
// picked from the position in the first set().
const CH = 240;
class ChunkPool {
  constructor(scene, geo, mat, cap, opt = {}) {
    Object.assign(this, { scene, geo, mat, cap, lo: opt.lo, colored: opt.colored });
    this.chunks = new Map(); this.tok = []; this.freeTok = [];
  }
  sub(x, z) {
    const ix = Math.floor(x / CH), iz = Math.floor(z / CH), k = ix * 1000 + iz;
    let p = this.chunks.get(k);
    if (!p) {
      p = new Pool(this.scene, this.geo, this.mat, this.cap);
      p.mesh.frustumCulled = true;
      p.center = new THREE.Vector3((ix + 0.5) * CH, 25, (iz + 0.5) * CH);
      p.mesh.boundingSphere = new THREE.Sphere(p.center, CH * 0.72 + 45);
      if (this.colored) p.color(0, tmpCol.set(1, 1, 1));
      this.chunks.set(k, p);
    }
    return p;
  }
  alloc() { const t = this.freeTok.length ? this.freeTok.pop() : this.tok.length; this.tok[t] = null; return t; }
  set(t, m) {
    let e = this.tok[t];
    if (!e) { const p = this.sub(m.elements[12], m.elements[14]), i = p.alloc(); if (i < 0) return; e = this.tok[t] = [p, i]; }
    e[0].set(e[1], m);
  }
  color(t, c) { const e = this.tok[t]; if (e) e[0].color(e[1], c); }
  release(t) { const e = this.tok[t]; if (e) e[0].release(e[1]); this.tok[t] = null; this.freeTok.push(t); }
  flush() { for (const p of this.chunks.values()) p.flush(); }
  // Far chunks swap to the cheap shape.
  lod(cam, near) {
    if (!this.lo) return;
    for (const p of this.chunks.values()) p.mesh.geometry = p.center.distanceTo(cam) - CH * 0.72 > near ? this.lo : this.geo;
  }
}

let piecePools = [], propPools = {}, gablePools = {};
const tmpObj = new THREE.Object3D();
const tmpCol = new THREE.Color();

export function initStructures(scene) {
  const box = new THREE.BoxGeometry(1, 1, 1);
  piecePools = LOOKS.map((k, i) => {
    const p = new Pool(scene, box, new THREE.MeshLambertMaterial({ map: makeTex(LOOK_TEX[k], k === 'wood' ? 512 : 256) }), i < 3 ? CAP : 3000);
    p.color(0, tmpCol.set(1, 1, 1));
    return p;
  });
  // Gable-end triangles under pitched roofs: decoration only.
  const tri = new THREE.BufferGeometry();
  const tp = [], tu = [];
  for (const sx of [-0.5, 0.5]) {
    const pts = [[0, 0], [1, 0], [1, 1]];
    for (const k of sx < 0 ? [0, 2, 1] : [0, 1, 2]) { tp.push(sx, pts[k][1], pts[k][0]); tu.push(pts[k][0], pts[k][1]); }
  }
  // Sloped and bottom faces closing the prism.
  const quad = (a, b, c, d, uv) => { for (const v of [a, b, c, a, c, d]) tp.push(...v); tu.push(...uv); };
  quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 1], [-0.5, 1, 1], [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  tri.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute(tu, 2));
  tri.computeVertexNormals();
  gablePools = {};
  for (const k of ['siding', 'brickWall', 'timber']) {
    gablePools[k] = new Pool(scene, tri, new THREE.MeshLambertMaterial({ map: makeTex(LOOK_TEX[k]), side: THREE.DoubleSide }), 1500);
    gablePools[k].color(0, tmpCol.set(1, 1, 1));
  }
  gablePools.chimney = new Pool(scene, box, new THREE.MeshLambertMaterial({ map: makeTex(LOOK_TEX.stone) }), 300);
  gablePools.chimney.color(0, tmpCol.set(1, 1, 1));
  gablePools.chimneyCap = new Pool(scene, box, new THREE.MeshLambertMaterial({ color: 0x4a4540 }), 300);
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 1, 6).translate(0, 0.5, 0);
  // Three stacked tiers read as a fir; a lumpy blob reads as a leafy crown.
  const pineGeo = mergeGeos([
    new THREE.ConeGeometry(1, 0.5, 8).translate(0, 0.25, 0),
    new THREE.ConeGeometry(0.78, 0.46, 8).translate(0, 0.53, 0),
    new THREE.ConeGeometry(0.52, 0.42, 8).translate(0, 0.79, 0),
  ]);
  const roundGeo = crownGeo();
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const carGeo = new THREE.BoxGeometry(1, 1, 1);
  const flat = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const roundLo = crownGeo(true);
  propPools = {
    trunk: new ChunkPool(scene, trunkGeo, flat(0x7a5232), 1400),
    pine: new ChunkPool(scene, pineGeo, flat(0x2c7442), 1000),
    pineSnow: new ChunkPool(scene, pineGeo, flat(0xe6eef2), 400),
    round: new ChunkPool(scene, roundGeo, swayMat(), 800, { lo: roundLo, colored: true }),
    roundDark: new ChunkPool(scene, roundGeo, swayMat(), 400, { lo: roundLo, colored: true }),
    deadTrunk: new ChunkPool(scene, trunkGeo, flat(0x4d4136), 300),
    cactus: new ChunkPool(scene, new THREE.CylinderGeometry(0.32, 0.36, 1, 8).translate(0, 0.5, 0), flat(0x3f8f4a), 900),
    rock: new ChunkPool(scene, rockGeo, flat(0x9a9a92), 400),
    car: new Pool(scene, sedanGeo(), new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true }), 400),
    vend: new Pool(scene, carGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), 60),
    vendPanel: new Pool(scene, carGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 60, false),
    pinBody: new Pool(scene, new THREE.CylinderGeometry(0.5, 0.5, 1, 12), flat(0xffffff), 40),
    pinCone: new Pool(scene, new THREE.ConeGeometry(0.5, 1, 10), flat(0xffffff), 300),
  };
  for (const k of ['car', 'vend', 'vendPanel', 'pinBody', 'pinCone']) propPools[k].color(0, tmpCol.set(1, 1, 1));
}

// Several soft blobs merged into one billowing crown, darker underneath.
function crownGeo(lo) {
  const pos = [], nrm = [], col = [];
  const blobs = lo ? [[0, 0.1, 0, 1.25]] : [[0, 0.15, 0, 0.95], [0.62, -0.1, 0.2, 0.62], [-0.55, -0.05, -0.3, 0.66], [0.1, -0.12, -0.62, 0.6], [0.05, 0.72, 0.05, 0.6]];
  const v = new THREE.Vector3();
  for (const [bx, by, bz, br] of blobs) {
    const g = new THREE.IcosahedronGeometry(1, lo ? 0 : 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const k = 0.9 + 0.12 * Math.sin(v.x * 9.1 + v.y * 7.3 + v.z * 5.7 + bx * 10);
      nrm.push(v.x, v.y, v.z);
      pos.push(bx + v.x * br * k, by + v.y * br * k * 0.85, bz + v.z * br * k);
      const shade = 0.62 + 0.5 * THREE.MathUtils.smoothstep(by + v.y * br, -0.7, 1.1);
      col.push(shade, shade, shade);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
export const leafTime = { value: 0 };
function swayMat() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = leafTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.11;
      float sw = sin(uTime * 1.3 + ph) * 0.05 + sin(uTime * 2.7 + ph * 2.) * 0.02;
      transformed.x += sw * (position.y + 0.8);
      transformed.z += sw * 0.6 * (position.y + 0.8);`);
  };
  return m;
}
const AUTUMN = [0xe2552a, 0xcf3b2b, 0xef8a2a, 0xf2b23a, 0xe86f2c, 0xb5302c, 0xf4c84a];
const SUMMER = [0x62b23c, 0x4f9a34, 0x7cc244, 0x6bb83c, 0x58a83a];
const SWAMPY = [0x3f6430, 0x4b6b2c, 0x56702f];
function crownColor(x, z, dark) {
  const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  if (dark) return SWAMPY[(h * SWAMPY.length) | 0];
  const autumn = Math.sin(x * 0.0065 + 1) * Math.cos(z * 0.0055 - 0.7) > -0.15;
  const list = (autumn ? h < 0.85 : h < 0.15) ? AUTUMN : SUMMER;
  return list[((h * 97) % 1 * list.length) | 0];
}
function mergeGeos(list) {
  const pos = [], nrm = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}
function lumpy(geo) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  const seen = new Map();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, 0.82 + Math.abs(Math.sin(v.x * 12.9 + v.y * 78.2 + v.z * 37.7)) * 0.3);
    v.multiplyScalar(seen.get(k));
    if (v.y < -0.3) v.y *= 0.7;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function lodProps(cam) { propPools.round.lod(cam, 110); propPools.roundDark.lod(cam, 110); }
export function flushStructures() {
  for (const p of piecePools) p.flush();
  for (const k in gablePools) gablePools[k].flush();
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

// Triangle filling the end of a pitched roof. (x, z): corner on the low edge;
// the triangle rises over one cell along +z (axis 'x' wall) or +x (axis 'z').
export function addGable(group, x, y, z, axis, flip, color, look = 'siding') {
  const gablePool = gablePools[look] || gablePools.siding;
  const i = gablePool.alloc();
  if (i < 0) return;
  tmpObj.rotation.order = 'XYZ';
  tmpObj.rotation.set(0, (axis === 'x' ? 0 : Math.PI / 2) + (flip ? Math.PI : 0), 0);
  tmpObj.position.set(x, y, z);
  tmpObj.scale.set(T, H, W);
  tmpObj.updateMatrix();
  gablePool.set(i, tmpObj.matrix);
  gablePool.color(i, tmpCol.set(color));
  group.gables.push([gablePools[look] ? look : 'siding', i]);
}

// A stone chimney poking out of a roof; goes when the roof does.
export function addChimney(group, x, y, z, h) {
  const a = gablePools.chimney.alloc(), b = gablePools.chimneyCap.alloc();
  if (a < 0 || b < 0) return;
  tmpObj.rotation.set(0, 0, 0);
  tmpObj.position.set(x, y + h / 2, z); tmpObj.scale.set(1.1, h, 1.1); tmpObj.updateMatrix();
  gablePools.chimney.set(a, tmpObj.matrix);
  tmpObj.position.set(x, y + h + 0.1, z); tmpObj.scale.set(1.35, 0.22, 1.35); tmpObj.updateMatrix();
  gablePools.chimneyCap.set(b, tmpObj.matrix);
  group.gables.push(['chimney', a], ['chimneyCap', b]);
}

export function getPiece(key) { return pieces.get(key); }
export function allPieces() { return pieces.values(); }

export function canPlace(type, ix, iz, lv, axis) {
  if (lv < -1 || lv > 40) return false;
  return !pieces.has(pieceKey(type, ix, iz, lv, axis));
}

// Places a piece. built=true means it grows to full hp over the material's
// build time (player builds); static map pieces spawn finished.
export function placePiece({ type, ix, iz, lv, axis = 'x', dir = 0, mat = 0, built = false, owner = null, look = mat, color = null, group = null }) {
  const key = pieceKey(type, ix, iz, lv, axis);
  if (pieces.has(key)) return null;
  let inst = piecePools[look].alloc();
  if (inst < 0) { look = mat; inst = piecePools[look].alloc(); }
  if (inst < 0) return null;
  const pool = piecePools[look];
  const maxHp = MATS[mat].hp;
  const p = {
    id: nextId++, kind: 'piece', type, ix, iz, lv, axis, dir, mat, look, key, inst, owner, group,
    col: color != null ? new THREE.Color(color) : null,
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
  else {
    const k = 0.55 + 0.45 * f;
    if (p.col) tmpCol.copy(p.col).multiplyScalar(k); else tmpCol.setRGB(k, k, k);
  }
  piecePools[p.look].color(p.inst, tmpCol);
  if (p.subs) for (const i of p.subs) piecePools[p.look].color(i, tmpCol);
}

export function removePiece(p) {
  if (!pieces.has(p.key)) return;
  pieces.delete(p.key);
  removeFromCells(p);
  piecePools[p.look].release(p.inst);
  if (p.subs) for (const i of p.subs) piecePools[p.look].release(i);
  p.dead = true;
  breakHook(p);
  // A roof losing a piece takes its gable decoration with it.
  if (p.group && !p.group.dead) { p.group.dead = true; for (const [k, i] of p.group.gables) gablePools[k].release(i); }
}

// ---------- edits ----------
// Wall edits cut a gap out of the wall; the wall becomes several boxes.
// [along0, along1, up0, up1] as fractions of the wall.
const WALL_EDITS = {
  door: [[0, 1 / 3, 0, 1], [2 / 3, 1, 0, 1], [1 / 3, 2 / 3, 0.86, 1]],
  window: [[0, 1 / 3, 0, 1], [2 / 3, 1, 0, 1], [1 / 3, 2 / 3, 0, 0.36], [1 / 3, 2 / 3, 0.68, 1]],
  half: [[0, 1, 0, 0.5]],
};
export const EDIT_ORDER = ['none', 'door', 'window', 'half'];
export const boxesOf = (p) => p.boxes || [p.box];

function subBox(p, [a0, a1, f0, f1]) {
  const b = p.box;
  const y0 = b.y0 + f0 * H, y1 = b.y0 + f1 * H;
  return p.axis === 'x'
    ? { x0: b.x0, x1: b.x1, y0, y1, z0: b.z0 + a0 * W, z1: b.z0 + a1 * W }
    : { x0: b.x0 + a0 * W, x1: b.x0 + a1 * W, y0, y1, z0: b.z0, z1: b.z1 };
}
function boxMatrix(b) {
  tmpObj.rotation.set(0, 0, 0); tmpObj.rotation.order = 'XYZ';
  tmpObj.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
  tmpObj.scale.set(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
  tmpObj.updateMatrix();
  return tmpObj.matrix;
}

// Applies an edit: walls take a shape from EDIT_ORDER, ramps turn a quarter.
export function editPiece(p, shape) {
  if (p.dead || p.buildLeft > 0) return false;
  const pool = piecePools[p.look];
  if (p.type === 'ramp') {
    p.dir = (p.dir + 1) % 4;
    pool.set(p.inst, pieceMatrix(p));
    return true;
  }
  if (p.type !== 'wall') return false;
  if (p.subs) { for (const i of p.subs) pool.release(i); p.subs = null; }
  p.edit = shape;
  const spec = WALL_EDITS[shape];
  if (!spec) { p.boxes = null; pool.set(p.inst, pieceMatrix(p)); tint(p); return true; }
  p.boxes = spec.map((f) => subBox(p, f));
  pool.set(p.inst, boxMatrix(p.boxes[0]));
  p.subs = [];
  for (let k = 1; k < p.boxes.length; k++) {
    const i = pool.alloc();
    if (i < 0) break;
    pool.set(i, boxMatrix(p.boxes[k]));
    p.subs.push(i);
  }
  tint(p);
  return true;
}

// Called with each piece or prop as it breaks (for debris effects).
let breakHook = () => {};
export function onBreak(fn) { breakHook = fn; }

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
    piecePools[p.look].set(p.inst, pieceMatrix(p, s));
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
    else { tmpObj.position.set(x, y + 4.7 * s, z); tmpObj.scale.set(2.6 * s, 2.5 * s, 2.6 * s); tmpObj.rotation.y = x; }
    tmpObj.updateMatrix();
    propPools[crown].set(ci, tmpObj.matrix); pr.insts.push([crown, ci]);
    if (!pine) propPools[crown].color(ci, tmpCol.set(crownColor(x, z, opt.dark)));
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
  } else if (kind === 'vending') {
    // A tall machine with a glowing front panel showing the item on offer.
    pr.r = 0.9; pr.h = 2.6; pr.maxHp = pr.hp = 1500; pr.mat = 2;
    const yaw = opt.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const bi = propPools.vend.alloc(), pi = propPools.vendPanel.alloc();
    tmpObj.rotation.set(0, yaw, 0);
    tmpObj.position.set(x, y + 1.3, z); tmpObj.scale.set(1.5, 2.6, 1.1); tmpObj.updateMatrix();
    propPools.vend.set(bi, tmpObj.matrix); propPools.vend.color(bi, tmpCol.set(0x2b3440));
    tmpObj.position.set(x + fx * 0.56, y + 1.5, z + fz * 0.56); tmpObj.scale.set(1.15, 1.7, 0.02); tmpObj.updateMatrix();
    propPools.vendPanel.set(pi, tmpObj.matrix); propPools.vendPanel.color(pi, tmpCol.set(0x3aa3ff));
    pr.insts.push(['vend', bi], ['vendPanel', pi]);
    pr.yaw = yaw;
  } else if (kind === 'pinata') {
    // A striped party piñata: round body with bright cone points.
    pr.r = 0.9; pr.h = 2; pr.maxHp = pr.hp = 90; pr.mat = 0;
    const cols = [0xff4f6d, 0xffd23f, 0x3ec9ff, 0x7bd45a, 0xb65cff, 0xff8f3a];
    const bi = propPools.pinBody.alloc();
    tmpObj.rotation.set(Math.PI / 2, x, 0);
    tmpObj.position.set(x, y + 1.1, z); tmpObj.scale.set(1.3, 1.2, 1.3); tmpObj.updateMatrix();
    propPools.pinBody.set(bi, tmpObj.matrix); propPools.pinBody.color(bi, tmpCol.set(0xffd23f));
    pr.insts.push(['pinBody', bi]);
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -0.6, 0.8], [0, -0.6, -0.8], [0.7, 0.7, 0], [-0.7, 0.7, 0]];
    dirs.forEach(([dx, dy, dz], k) => {
      const ci = propPools.pinCone.alloc();
      const v = new THREE.Vector3(dx, dy, dz).normalize();
      tmpObj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
      tmpObj.position.set(x + v.x * 0.95, y + 1.1 + v.y * 0.95, z + v.z * 0.95); tmpObj.scale.set(0.55, 0.9, 0.55); tmpObj.updateMatrix();
      propPools.pinCone.set(ci, tmpObj.matrix); propPools.pinCone.color(ci, tmpCol.set(cols[k % cols.length]));
      pr.insts.push(['pinCone', ci]);
    });
    tmpObj.rotation.set(0, 0, 0);
  } else if (kind === 'car') {
    pr.r = 1.5; pr.h = 1.6; pr.maxHp = pr.hp = 400; pr.mat = 2;
    const yaw = opt.yaw || 0;
    const bi = propPools.car.alloc();
    tmpObj.rotation.set(0, yaw, 0);
    tmpObj.position.set(x, y, z); tmpObj.scale.set(1, 1, 1); tmpObj.updateMatrix();
    propPools.car.set(bi, tmpObj.matrix); propPools.car.color(bi, tmpCol.set(opt.color || 0xcc3333));
    pr.insts.push(['car', bi]);
  }
  const c0x = cellOf(x - pr.r), c1x = cellOf(x + pr.r), c0z = cellOf(z - pr.r), c1z = cellOf(z + pr.r);
  for (let i = c0x; i <= c1x; i++) for (let j = c0z; j <= c1z; j++) { addToCell(i, j, pr); pr.cells.push(ck(i, j)); }
  props.push(pr);
  return pr;
}

export function colorPropPart(pr, key, color) {
  for (const [k, i] of pr.insts) if (k === key) propPools[k].color(i, tmpCol.set(color));
}

export function damageProp(pr, dmg) {
  if (pr.dead) return false;
  pr.hp -= dmg;
  if (pr.hp <= 0) {
    pr.dead = true;
    breakHook(pr);
    removeFromCells(pr);
    for (const [k, i] of pr.insts) propPools[k].release(i);
    return true;
  }
  return false;
}

export function clearWorld() {
  const hook = breakHook; breakHook = () => {};
  for (const p of [...pieces.values()]) removePiece(p);
  breakHook = hook;
  for (const pr of props) if (!pr.dead) { removeFromCells(pr); for (const [k, i] of pr.insts) propPools[k].release(i); }
  props.length = 0;
  building.clear();
  cells.clear();
  for (const k in gablePools) { const g = gablePools[k]; g.free.length = 0; g.used = 0; g.mesh.count = 0; }
}

// ---------- queries ----------
// True where a floor or ramp covers the ground (no grass poking through).
export function coveredAt(x, z) {
  const s = cells.get(ck(cellOf(x), cellOf(z)));
  if (!s) return false;
  for (const o of s) if (o.kind === 'piece' && o.type !== 'wall') return true;
  return false;
}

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
      if (o.type === 'ramp') { if (collideRamp(o, pos, r, y0, y1)) hit = true; return; }
      if (o.type !== 'wall') return;
      for (const b of boxesOf(o)) {
      if (y1 <= b.y0 + 0.05 || y0 >= b.y1 - 0.05) continue;
      // Door lintels: walls snap to build levels, so on a slope the ground can sit
      // well above a wall's base. Let people duck under the top of a doorway.
      if (o.boxes && b.y0 > y0 + 0.7) continue;
      const cx = Math.max(b.x0, Math.min(pos.x, b.x1)), cz = Math.max(b.z0, Math.min(pos.z, b.z1));
      const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-8) { const d = Math.sqrt(d2), push = r - d; pos.x += (dx / d) * push; pos.z += (dz / d) * push; }
      else if (o.axis === 'x') pos.x += pos.x < (b.x0 + b.x1) / 2 ? -(pos.x - b.x0 + r) : b.x1 - pos.x + r;
      else pos.z += pos.z < (b.z0 + b.z1) / 2 ? -(pos.z - b.z0 + r) : b.z1 - pos.z + r;
      }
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

// Ramps are a solid slab: walk up the front, but the sides, back and
// underside block you wherever the slab is between your knees and your head.
// (y0 is passed as feet + 0.3, so +0.45 here is the 0.75 m step-up.)
const RISE = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function collideRamp(o, pos, r, y0, y1) {
  const b = o.box;
  if (y1 <= b.y0 || y0 >= b.y1 + 0.2) return false;
  const blocks = (x, z) => { const sf = rampSurface(o, x, z); return sf > y0 + 0.45 && sf - T - 0.1 < y1; };
  const cx = Math.max(b.x0, Math.min(pos.x, b.x1)), cz = Math.max(b.z0, Math.min(pos.z, b.z1));
  const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz;
  if (d2 > 1e-8) {
    // Outside the footprint, touching an edge: push straight back out.
    if (d2 >= r * r || !blocks(cx, cz)) return false;
    const d = Math.sqrt(d2), push = r - d;
    pos.x += (dx / d) * push; pos.z += (dz / d) * push;
    return true;
  }
  // Inside the footprint (under the slab): back off toward the high end
  // until the slab clears your head, or out past it if it never does.
  if (!blocks(pos.x, pos.z)) return false;
  const [ux, uz] = RISE[o.dir];
  const tNow = rampT(o, pos.x, pos.z);
  const tClear = (y1 + T + 0.1 - 0.12 - o.lv * H) / H;
  const tGo = tClear <= 1 ? tClear + 0.01 : 1 + r / W;
  const shift = (tGo - tNow) * W;
  if (shift <= 0) return false;
  pos.x += ux * shift; pos.z += uz * shift;
  return true;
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
      else if (obj.boxes) { t = Infinity; for (const b of obj.boxes) t = Math.min(t, rayBox(o, d, b, bt)); }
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
  // Blueprint: a glowing blue grid.
  const bp = makeTex((g) => {
    g.fillStyle = 'rgba(90,184,255,0.35)'; g.fillRect(0, 0, TS, TS);
    g.strokeStyle = 'rgba(220,240,255,0.9)'; g.lineWidth = 3;
    for (let k = 0; k <= TS; k += TS / 4) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, TS); g.stroke(); g.beginPath(); g.moveTo(0, k); g.lineTo(TS, k); g.stroke(); }
    g.lineWidth = 10; g.strokeRect(0, 0, TS, TS);
  });
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ map: bp, color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xdff2ff, toneMapped: false }));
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
      m.material.color.set(ok ? 0xffffff : 0xff6a6a);
      m.material.opacity = 0.6 + Math.sin(performance.now() / 160) * 0.15;
      m.visible = true;
    },
    hide() { m.visible = false; },
  };
}

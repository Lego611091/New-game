import * as THREE from 'three';
import { WORLD, ISLAND_R, WATER_Y } from '../config.js';
import { fbm, noise, smoothstep, lerp, clamp } from '../rng.js';
import { POIS, ROADS, HILLS, RIVER_W, distToRoad, distToRiver, biome, poiY } from './pois.js';

const SEG = 360;                    // mesh quads per side
const STEP = WORLD / SEG;
const N = SEG + 1;
const H = new Float32Array(N * N);  // height samples shared by mesh and physics
const ROAD = new Float32Array(N * N);
const RIV = new Float32Array(N * N);
const HALF = WORLD / 2;
export const SNOW_Y = 28;

function rawHeight(x, z) {
  const ang = Math.atan2(z, x);
  const coast = ISLAND_R * (0.9 + 0.2 * noise(Math.cos(ang) * 2 + 7, Math.sin(ang) * 2 + 7, 3));
  const d = Math.hypot(x, z);
  const land = smoothstep(coast + 30, coast - 40, d);          // 0 sea, 1 inland
  const hills = Math.pow(fbm(x / 170, z / 170, 11, 4), 2.2) * 30;
  const roll = fbm(x / 40, z / 40, 5, 3) * 2.2;
  let h = 0.6 + roll + hills * smoothstep(0.35, 1, land);
  const b = biome(x, z);
  if (b === 'desert') {
    // Flat-topped mesas with steep sides.
    const f = fbm(x / 75, z / 75, 61, 3);
    h = h * 0.6 + 16 * smoothstep(0.56, 0.6, f) + 8 * smoothstep(0.66, 0.69, f);
  } else if (b === 'swamp') {
    const f = fbm(x / 30, z / 30, 77, 3);
    h = 0.25 + roll * 0.25 - smoothstep(0.42, 0.34, f) * 1.6;     // shallow ponds
  }
  for (const m of HILLS) {
    const t = smoothstep(m.r, 0, Math.hypot(x - m.x, z - m.z));
    h += m.h * Math.pow(t, 1.4) * (0.85 + 0.3 * fbm(x / 50, z / 50, 13, 3));
  }
  h = lerp(-7, h, land);
  // Places sit on flat ground at their build level.
  for (const p of POIS) {
    const pd = Math.hypot(x - p.x, z - p.z);
    h = lerp(poiY(p) - 0.04, h, smoothstep(p.r + 2, p.r + 34, pd));
  }
  for (const p of POIS) if (p.lake) {
    const pd = Math.hypot(x - p.x, z - p.z);
    h = Math.min(h, lerp(-4.5, h, smoothstep(p.lake - 6, p.lake + 10, pd)));
  }
  const rd = distToRiver(x, z);
  if (rd < RIVER_W + 10) h = Math.min(h, lerp(-2.6, h, smoothstep(RIVER_W - 3, RIVER_W + 10, rd)));
  return h;
}

export function initTerrain() {
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = -HALF + i * STEP, z = -HALF + j * STEP;
      let h = rawHeight(x, z);
      const rd = distToRoad(x, z);
      ROAD[j * N + i] = rd;
      RIV[j * N + i] = distToRiver(x, z);
      if (rd < 6 && h > 0) h = lerp(Math.min(h, 1.2 + h * 0.3), h, smoothstep(3, 6, rd));
      H[j * N + i] = h;
    }
  }
}

export function height(x, z) {
  const fx = clamp((x + HALF) / STEP, 0, SEG - 0.001), fz = clamp((z + HALF) / STEP, 0, SEG - 0.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
  const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
  // Match the mesh's triangle split (a-c-b and c-d-b).
  if (u + v < 1) return a + (b - a) * u + (c - a) * v;
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

export function isLand(x, z) { return height(x, z) > WATER_Y + 0.25; }

// March along a ray; returns distance to the ground or Infinity.
export function rayTerrain(o, d, max) {
  let prev = 0;
  for (let t = 0.5; t <= max; t += t < 30 ? 0.5 : 1.5) {
    const y = o.y + d.y * t;
    if (y < height(o.x + d.x * t, o.z + d.z * t)) {
      let lo = prev, hi = t;
      for (let k = 0; k < 6; k++) {
        const m = (lo + hi) / 2;
        if (o.y + d.y * m < height(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m;
      }
      return hi;
    }
    prev = t;
  }
  return Infinity;
}

// ---------- colours ----------
const C = (h) => new THREE.Color(h);
const PAL = {
  sand: C('#e8d39a'), wet: C('#b9a46e'), grass: C('#6fbf4a'), grass2: C('#4f9e3c'), rock: C('#8d8f86'),
  lot: C('#a7a089'), desert: C('#e0a865'), desert2: C('#cf8f50'), mesa: C('#b86a42'),
  swamp: C('#5f7a3c'), swamp2: C('#4c5a2e'), mud: C('#6b5a3a'), snow: C('#f1f5f9'), river: C('#8fa66b'),
};
function groundColor(x, z, y, ny, out) {
  const b = biome(x, z);
  const i = clamp(Math.round((x + HALF) / STEP), 0, SEG), j = clamp(Math.round((z + HALF) / STEP), 0, SEG);
  if (y < WATER_Y + 0.1) return out.copy(b === 'swamp' ? PAL.mud : PAL.wet);
  const nearPoi = POIS.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 30);
  if (b === 'desert') {
    out.copy(PAL.desert).lerp(PAL.desert2, fbm(x / 30, z / 30, 9, 2));
    if (ny < 0.85) out.lerp(PAL.mesa, smoothstep(0.85, 0.6, ny));
  } else if (b === 'swamp') {
    out.copy(PAL.swamp).lerp(PAL.swamp2, fbm(x / 20, z / 20, 9, 2));
    if (y < 0.1) out.lerp(PAL.mud, 0.6);
  } else if (y < 0.9 && !nearPoi && RIV[j * N + i] > RIVER_W + 6) out.copy(PAL.sand);
  else {
    out.copy(PAL.grass).lerp(PAL.grass2, fbm(x / 25, z / 25, 9, 2));
    if (ny < 0.8) out.lerp(PAL.rock, smoothstep(0.8, 0.6, ny));
  }
  if (RIV[j * N + i] < RIVER_W + 4 && b !== 'desert') out.lerp(PAL.river, 0.5);
  if (y > SNOW_Y - 4) out.lerp(PAL.snow, smoothstep(SNOW_Y - 4, SNOW_Y + 4, y) * (ny > 0.55 ? 1 : 0.4));
  for (const q of POIS) {
    const pd = Math.hypot(q.x - x, q.z - z);
    if (pd < q.r + 4 && !(q.lake && pd < q.lake + 4)) out.lerp(q.base > 8 ? PAL.snow : PAL.lot, 0.55 * smoothstep(q.r + 4, q.r - 6, pd));
  }
  return out;
}

export function buildTerrain(scene) {
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) pos.setY(k, H[k]);
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  const p = flat.attributes.position, nrm = flat.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let k = 0; k < p.count; k += 3) {
    const x = (p.getX(k) + p.getX(k + 1) + p.getX(k + 2)) / 3;
    const z = (p.getZ(k) + p.getZ(k + 1) + p.getZ(k + 2)) / 3;
    const y = (p.getY(k) + p.getY(k + 1) + p.getY(k + 2)) / 3;
    groundColor(x, z, y, nrm.getY(k), c);
    c.offsetHSL(0, 0, (noise(x * 0.7, z * 0.7, 2) - 0.5) * 0.04);
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], (k + v) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(flat, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  scene.add(mesh);

  // Roads: ribbons laid over the ground; flat across water, where bridges stand.
  const rp = [], ri = [];
  for (const [a, b] of ROADS) {
    const len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(len / 3);
    const nx = -(b.z - a.z) / len * 3.2, nz = (b.x - a.x) / len * 3.2;
    const base = rp.length / 3;
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
      for (const s of [-1, 1]) {
        const vx = x + nx * s, vz = z + nz * s;
        rp.push(vx, Math.max(height(vx, vz), height(x, z), 0) + 0.07, vz);
      }
      if (k < n) { const i = base + k * 2; ri.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  rg.setIndex(ri);
  rg.computeVertexNormals();
  const roads = new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ color: 0x5d6066, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
  roads.receiveShadow = true;
  scene.add(roads);

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD * 4, WORLD * 4),
    new THREE.MeshPhongMaterial({ color: 0x2a9fd6, transparent: true, opacity: 0.82, shininess: 90, specular: 0x88ccff }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  scene.add(water);
  return { mesh, water };
}

// Colours for the minimap, from the same rules as the mesh.
const mc = new THREE.Color();
export function terrainColorAt(x, z) {
  const h = height(x, z);
  if (h < WATER_Y) return h < -3 ? '#1f7fb8' : '#2a9fd6';
  const fx = clamp(Math.round((x + HALF) / STEP), 0, SEG), fz = clamp(Math.round((z + HALF) / STEP), 0, SEG);
  if (ROAD[fz * N + fx] < 3.6) return '#6b6d70';
  const e = 2;
  const ny = 1 / Math.hypot(1, (height(x + e, z) - height(x - e, z)) / (2 * e), (height(x, z + e) - height(x, z - e)) / (2 * e));
  groundColor(x, z, h, ny, mc);
  // Shade by height so hills read on the map.
  mc.offsetHSL(0, 0, clamp(h / 200, -0.05, 0.15));
  return '#' + mc.getHexString();
}

// Places where a road crosses water: [{ x, z, ax, az }] along each crossing.
export function roadWaterPoints() {
  const out = [];
  for (const [a, b] of ROADS) {
    const len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(len / 2);
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
      if (height(x, z) < 0.2) out.push({ x, z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len });
    }
  }
  return out;
}

// Island layout: named places, landforms, the river, roads and biomes.
// base = build level the place sits on (0 = sea-level flats; the lodge and the
// keep sit on raised ground).
import { fbm } from '../rng.js';

export const POIS = [
  { name: 'Copper Heights', x: -20, z: -80, r: 58, kind: 'town', tier: 'S', base: 0 },
  { name: 'Bargain Row', x: 120, z: 140, r: 58, kind: 'retail', tier: 'S', base: 0 },
  { name: 'Crown Keep', x: 360, z: -310, r: 44, kind: 'castle', tier: 'A', base: 5 },
  { name: 'Summit Lodge', x: -60, z: -445, r: 34, kind: 'lodge', tier: 'B', base: 14 },
  { name: 'Mirror Lake', x: -235, z: -105, r: 84, kind: 'lake', tier: 'A', base: 0, lake: 40 },
  { name: 'Marigold Row', x: -330, z: -330, r: 46, kind: 'suburb', tier: 'A', base: 0 },
  { name: 'Brambleton', x: 200, z: -200, r: 46, kind: 'town', tier: 'A', base: 0 },
  { name: 'Sawtooth Mill', x: -450, z: 40, r: 46, kind: 'industrial', tier: 'A', base: 0 },
  { name: 'Gullwing Docks', x: 480, z: 20, r: 40, kind: 'industrial', tier: 'B', base: 0 },
  { name: 'Rustbelt Yard', x: 290, z: 80, r: 44, kind: 'industrial', tier: 'A', base: 0 },
  { name: 'Dustbowl Canyon', x: 330, z: 330, r: 46, kind: 'canyon', tier: 'B', base: 0 },
  { name: 'Fuel Stop', x: 160, z: 420, r: 22, kind: 'gas', tier: 'C', base: 0 },
  { name: 'Murkwater', x: -390, z: 310, r: 44, kind: 'swamp', tier: 'B', base: 0 },
  { name: 'Fernhollow', x: -60, z: 340, r: 40, kind: 'suburb', tier: 'B', base: 0 },
  { name: 'Old Orchard', x: -150, z: 175, r: 40, kind: 'farm', tier: 'C', base: 0 },
  { name: 'Hollow Pines', x: 170, z: -440, r: 34, kind: 'cabins', tier: 'C', base: 0 },
  { name: 'Pebble Point', x: -510, z: -120, r: 30, kind: 'cabins', tier: 'C', base: 0 },
];
export const LEVEL = 3.2;
export const poiY = (p) => p.base * LEVEL;

// Raised landforms: a snow-capped mountain under the lodge and the keep's hill.
export const HILLS = [
  { x: -60, z: -445, r: 230, h: 62, poi: 'Summit Lodge' },
  { x: 360, z: -310, r: 120, h: 30, poi: 'Crown Keep' },
];

// River: from the mountain's foot through the lake and the swamp to the sea.
export const RIVER = [[-150, -235], [-200, -150], [-235, -105], [-300, 40], [-270, 190], [-380, 300], [-470, 360], [-640, 420]];
export const RIVER_W = 9;

export function distToPolyline(x, z, pts) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) best = d;
  }
  return best;
}
export const distToRiver = (x, z) => distToPolyline(x, z, RIVER);

// Biomes: desert in the south-east, swamp in the south-west, forest north.
export function biome(x, z) {
  const n = (fbm(x / 120, z / 120, 41, 2) - 0.5) * 140;
  if ((x - 120) * 0.75 + (z - 200) * 0.75 + n > 0) return 'desert';
  if ((-x - 250) * 0.7 + (z - 180) * 0.7 + n > 0) return 'swamp';
  return 'grass';
}

// Road network: each place joins its two nearest neighbours.
export const ROADS = (() => {
  const seen = new Set(), out = [];
  POIS.forEach((a, i) => {
    POIS.map((b, j) => ({ j, d: Math.hypot(a.x - b.x, a.z - b.z) }))
      .filter((o) => o.j !== i && POIS[o.j].base === 0 && a.base === 0).sort((p, q) => p.d - q.d).slice(0, 2)
      .forEach(({ j }) => {
        const k = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (!seen.has(k)) { seen.add(k); out.push([a, POIS[j]]); }
      });
  });
  return out;
})();

// Each road as a gently winding path, sampled every ROAD_STEP metres:
// [{ x, z, h }] (h, the road's smoothed height, is filled in by terrain.js).
export const ROAD_STEP = 2;
export const ROAD_PATHS = ROADS.map(([a, b], ri) => {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len, nx = -uz, nz = ux;
  // Control points pushed sideways by smooth noise, pinned at both towns.
  const n = Math.max(2, Math.round(len / 70));
  const amp = Math.min(32, len * 0.09);
  const ctrl = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const off = k === 0 || k === n ? 0 : (fbm(t * 2.3 + ri * 7.1, ri * 3.3, 91, 2) - 0.5) * 2 * amp * Math.sin(Math.PI * t);
    ctrl.push({ x: a.x + ux * len * t + nx * off, z: a.z + uz * len * t + nz * off });
  }
  // Catmull-Rom through the control points.
  const pts = [];
  for (let k = 0; k < n; k++) {
    const p0 = ctrl[Math.max(0, k - 1)], p1 = ctrl[k], p2 = ctrl[k + 1], p3 = ctrl[Math.min(n, k + 2)];
    const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z), m = Math.max(1, Math.ceil(segLen / ROAD_STEP));
    for (let j = 0; j < m; j++) {
      const t = j / m, t2 = t * t, t3 = t2 * t;
      const f = (q0, q1, q2, q3) => 0.5 * (2 * q1 + (-q0 + q2) * t + (2 * q0 - 5 * q1 + 4 * q2 - q3) * t2 + (-q0 + 3 * q1 - 3 * q2 + q3) * t3);
      pts.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z), h: 0 });
    }
  }
  pts.push({ x: b.x, z: b.z, h: 0 });
  return pts;
});

// Grid of road segments for fast nearest-road queries.
const RG = 24, rgrid = new Map();
ROAD_PATHS.forEach((pts, r) => {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const x0 = Math.floor((Math.min(a.x, b.x) - 20) / RG), x1 = Math.floor((Math.max(a.x, b.x) + 20) / RG);
    const z0 = Math.floor((Math.min(a.z, b.z) - 20) / RG), z1 = Math.floor((Math.max(a.z, b.z) + 20) / RG);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const k = gx * 10007 + gz;
      if (!rgrid.has(k)) rgrid.set(k, []);
      rgrid.get(k).push(r, i);
    }
  }
});
// Nearest road point within 20 m: { d, h } (h = road height there), or null.
const near = { d: 0, h: 0 };
export function roadNearest(x, z) {
  const list = rgrid.get(Math.floor(x / RG) * 10007 + Math.floor(z / RG));
  if (!list) return null;
  let bd = 1e9, bh = 0;
  for (let k = 0; k < list.length; k += 2) {
    const pts = ROAD_PATHS[list[k]], a = pts[list[k + 1]], b = pts[list[k + 1] + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < bd) { bd = d; bh = a.h + (b.h - a.h) * t; }
  }
  if (bd > 20) return null;
  near.d = bd; near.h = bh;
  return near;
}
export function distToRoad(x, z) { const r = roadNearest(x, z); return r ? r.d : 1e9; }

export function nearestPoi(x, z) {
  let best = null, bd = 1e9;
  for (const p of POIS) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  return { poi: best, dist: bd };
}

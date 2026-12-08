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

export function distToRoad(x, z) {
  let best = 1e9;
  for (const [a, b] of ROADS) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < best) best = d;
  }
  return best;
}

export function nearestPoi(x, z) {
  let best = null, bd = 1e9;
  for (const p of POIS) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  return { poi: best, dist: bd };
}

// Named places on the island. kind picks the building generator.
export const POIS = [
  { name: 'Copper Heights', x: 0, z: -40, r: 58, kind: 'town', tier: 'S' },
  { name: 'Marigold Row', x: -200, z: -170, r: 46, kind: 'suburb', tier: 'A' },
  { name: 'Brambleton', x: 190, z: -200, r: 46, kind: 'town', tier: 'A' },
  { name: 'Sawtooth Mill', x: -255, z: 60, r: 46, kind: 'industrial', tier: 'A' },
  { name: 'Gullwing Docks', x: 330, z: 40, r: 40, kind: 'industrial', tier: 'B' },
  { name: 'Rustbelt Yard', x: 150, z: 170, r: 44, kind: 'industrial', tier: 'A' },
  { name: 'Lantern Lake', x: -120, z: 120, r: 36, kind: 'suburb', tier: 'B' },
  { name: 'Fernhollow', x: -30, z: 270, r: 40, kind: 'suburb', tier: 'B' },
  { name: 'Cinder Flats', x: 230, z: -25, r: 34, kind: 'industrial', tier: 'C' },
  { name: 'Old Orchard', x: -120, z: -300, r: 40, kind: 'farm', tier: 'C' },
  { name: 'Hollow Pines', x: 80, z: -330, r: 34, kind: 'cabins', tier: 'C' },
  { name: 'Pebble Point', x: -290, z: 230, r: 32, kind: 'cabins', tier: 'C' },
];

// Road network: each place joins its two nearest neighbours.
export const ROADS = (() => {
  const seen = new Set(), out = [];
  POIS.forEach((a, i) => {
    POIS.map((b, j) => ({ j, d: Math.hypot(a.x - b.x, a.z - b.z) }))
      .filter((o) => o.j !== i).sort((p, q) => p.d - q.d).slice(0, 2)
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

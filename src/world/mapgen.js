// Fills the island: buildings for each named place, trees, rocks, cars,
// floor loot, chests and ammo boxes. Same seed every match, so the island
// is learnable; loot rolls change each match.
import { CELL, LEVEL_H, ODDS, ISLAND_R } from '../config.js';
import { mulberry32, fbm } from '../rng.js';
import { POIS, distToRoad } from './pois.js';
import { height } from './terrain.js';
import { placePiece, addProp, getPiece, removePiece, pieceKey } from './structures.js';
import { dropLoot, addChest, rollGun, rollCons, rollAmmo, ammoFor } from '../items.js';

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

function building(rng, ix0, iz0, w, d, stories, mat, spots, opt = {}) {
  const inside = (i, j) => i >= ix0 && i < ix0 + w && j >= iz0 && j < iz0 + d;
  // Floors for every level plus a roof.
  for (let lv = 0; lv <= stories; lv++) {
    if (opt.hollow && lv > 0 && lv < stories) continue;
    for (let i = ix0; i < ix0 + w; i++) for (let j = iz0; j < iz0 + d; j++)
      placePiece({ type: 'floor', ix: i, iz: j, lv, mat: lv === stories && opt.roofMat != null ? opt.roofMat : mat });
  }
  // Outer walls with a door gap and some windows.
  const doorSide = opt.doorSide ?? ((rng() * 4) | 0);
  const edges = [];
  for (let i = ix0; i < ix0 + w; i++) { edges.push([i, iz0, 'z', 3]); edges.push([i, iz0 + d, 'z', 1]); }
  for (let j = iz0; j < iz0 + d; j++) { edges.push([ix0, j, 'x', 2]); edges.push([ix0 + w, j, 'x', 0]); }
  const doorEdges = edges.filter((e) => e[3] === doorSide);
  const doors = new Set([doorEdges[(rng() * doorEdges.length) | 0]]);
  if (w * d > 8) doors.add(edges[(rng() * edges.length) | 0]);
  for (let lv = 0; lv < stories; lv++) for (const e of edges) {
    if (lv === 0 && doors.has(e)) continue;
    if (lv > 0 && !opt.hollow && rng() < 0.16) continue;
    placePiece({ type: 'wall', ix: e[0], iz: e[1], lv, axis: e[2], mat });
  }
  // Interior ramps up through each storey.
  if (!opt.hollow) for (let lv = 0; lv < stories - 1; lv++) {
    for (let tries = 0; tries < 20; tries++) {
      const i = ix0 + ((rng() * w) | 0), j = iz0 + ((rng() * d) | 0), dir = (rng() * 4) | 0;
      if (!inside(i + DIRS[dir][0], j + DIRS[dir][1])) continue;
      const above = getPiece(pieceKey('floor', i, j, lv + 1));
      if (above) removePiece(above);
      placePiece({ type: 'ramp', ix: i, iz: j, lv, dir, mat: 0 });
      break;
    }
  }
  // Loot spots: cell centres on each level.
  const levels = opt.hollow ? 1 : stories;
  for (let lv = 0; lv < levels; lv++) {
    const n = 1 + (rng() < 0.5 ? 1 : 0) + (w * d > 8 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const i = ix0 + ((rng() * w) | 0), j = iz0 + ((rng() * d) | 0);
      if (getPiece(pieceKey('ramp', i, j, lv))) continue;
      spots.push({ x: (i + 0.3 + rng() * 0.4) * CELL, y: lv * LEVEL_H, z: (j + 0.3 + rng() * 0.4) * CELL, t: rng() });
    }
  }
}

function container(ix, iz, horizontal, mat) {
  const w = horizontal ? 2 : 1, d = horizontal ? 1 : 2;
  for (let i = ix; i < ix + w; i++) for (let j = iz; j < iz + d; j++) placePiece({ type: 'floor', ix: i, iz: j, lv: 1, mat });
  for (let i = ix; i < ix + w; i++) { placePiece({ type: 'wall', ix: i, iz, lv: 0, axis: 'z', mat }); placePiece({ type: 'wall', ix: i, iz: iz + d, lv: 0, axis: 'z', mat }); }
  for (let j = iz; j < iz + d; j++) { placePiece({ type: 'wall', ix, iz: j, lv: 0, axis: 'x', mat }); }
}

export function generateWorld() {
  const rng = mulberry32(2018);
  const spots = [];         // { x, y, z, t } floor loot / chest candidates
  const occupied = new Set();
  const free = (i0, j0, w, d) => {
    for (let i = i0 - 1; i <= i0 + w; i++) for (let j = j0 - 1; j <= j0 + d; j++) if (occupied.has(i * 9999 + j)) return false;
    return true;
  };
  const claim = (i0, j0, w, d) => { for (let i = i0; i < i0 + w; i++) for (let j = j0; j < j0 + d; j++) occupied.add(i * 9999 + j); };

  for (const p of POIS) {
    const plan = {
      town: { n: 10, size: [2, 4], st: [1, 3], mats: [0, 1, 1] },
      suburb: { n: 8, size: [2, 3], st: [1, 2], mats: [0, 0, 1] },
      industrial: { n: 4, size: [4, 6], st: [2, 2], mats: [2], hollow: true },
      farm: { n: 4, size: [2, 4], st: [1, 2], mats: [0] },
      cabins: { n: 6, size: [2, 2], st: [1, 1], mats: [0] },
    }[p.kind];
    const rc = p.r / CELL;
    let placed = 0;
    for (let tries = 0; tries < 300 && placed < plan.n; tries++) {
      const w = plan.size[0] + ((rng() * (plan.size[1] - plan.size[0] + 1)) | 0);
      const d = plan.size[0] + ((rng() * (plan.size[1] - plan.size[0] + 1)) | 0);
      const a = rng() * Math.PI * 2, rr = Math.sqrt(rng()) * (rc - Math.max(w, d) / 2 - 1);
      const i0 = Math.round(p.x / CELL + Math.cos(a) * rr - w / 2), j0 = Math.round(p.z / CELL + Math.sin(a) * rr - d / 2);
      if (!free(i0, j0, w, d)) continue;
      claim(i0, j0, w, d);
      const tall = p.kind === 'town' && placed === 0;
      const st = tall ? 4 : plan.st[0] + ((rng() * (plan.st[1] - plan.st[0] + 1)) | 0);
      const mat = plan.mats[(rng() * plan.mats.length) | 0];
      // Door faces the plaza.
      const cx = (i0 + w / 2) * CELL - p.x, cz = (j0 + d / 2) * CELL - p.z;
      const doorSide = Math.abs(cx) > Math.abs(cz) ? (cx > 0 ? 2 : 0) : (cz > 0 ? 3 : 1);
      building(rng, i0, j0, w, d, st, mat, spots, { hollow: plan.hollow, doorSide, roofMat: p.kind === 'industrial' ? 2 : undefined });
      placed++;
    }
    if (p.kind === 'industrial') {
      for (let k = 0; k < 6; k++) {
        const i0 = Math.round(p.x / CELL + (rng() - 0.5) * rc * 1.5), j0 = Math.round(p.z / CELL + (rng() - 0.5) * rc * 1.5);
        const hz = rng() < 0.5;
        if (!free(i0, j0, hz ? 2 : 1, hz ? 1 : 2)) continue;
        claim(i0, j0, hz ? 2 : 1, hz ? 1 : 2);
        container(i0, j0, hz, 2);
        spots.push({ x: (i0 + 0.5) * CELL, y: 0, z: (j0 + 0.5) * CELL, t: rng() });
      }
    }
    if (p.kind === 'farm') {
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
        const x = p.x + i * 9 + 40, z = p.z + j * 9 - 10;
        if (Math.hypot(x - p.x, z - p.z) < p.r + 25) addProp('tree', x, z, 0.75, { pine: false });
      }
    }
    // Loose loot in the streets.
    for (let k = 0; k < 6; k++) {
      const a = rng() * 6.283, rr = rng() * p.r;
      spots.push({ x: p.x + Math.cos(a) * rr, y: 0, z: p.z + Math.sin(a) * rr, t: rng(), street: true });
    }
    // Parked cars.
    for (let k = 0; k < 4; k++) {
      const a = rng() * 6.283, rr = p.r * (0.4 + rng() * 0.6);
      const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
      if (!occupied.has(Math.floor(x / CELL) * 9999 + Math.floor(z / CELL)))
        addProp('car', x, z, 1, { yaw: rng() * 3.14, color: [0xd64545, 0x3d7bd9, 0xeeeeee, 0x2a9d8f, 0xe9c46a][(rng() * 5) | 0] });
    }
  }

  // Trees and rocks across open ground.
  const nearPoi = (x, z, pad) => POIS.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + pad);
  for (let k = 0; k < 5200; k++) {
    const x = (rng() - 0.5) * ISLAND_R * 2.1, z = (rng() - 0.5) * ISLAND_R * 2.1;
    const h = height(x, z);
    if (h < 1 || h > 26 || nearPoi(x, z, 8) || distToRoad(x, z) < 5) continue;
    const dense = fbm(x / 90, z / 90, 21, 3);
    if (rng() > dense * dense * 2.2) continue;
    addProp('tree', x, z, 0.8 + rng() * 0.5, { pine: fbm(x / 140, z / 140, 4, 2) > 0.5 });
  }
  for (let k = 0; k < 420; k++) {
    const x = (rng() - 0.5) * ISLAND_R * 2, z = (rng() - 0.5) * ISLAND_R * 2;
    const h = height(x, z);
    if (h < 0.4 || nearPoi(x, z, 4) || distToRoad(x, z) < 4) continue;
    addProp('rock', x, z, 0.7 + rng() * 0.9);
  }
  // Loot in the wild, near trees and hills.
  for (let k = 0; k < 90; k++) {
    const x = (rng() - 0.5) * ISLAND_R * 1.6, z = (rng() - 0.5) * ISLAND_R * 1.6;
    if (height(x, z) < 1) continue;
    spots.push({ x, y: height(x, z), z, t: rng(), wild: true });
  }
  return { spots };
}

// Rolls loot onto the spots. Called each match.
export function spawnLoot(world) {
  for (const s of world.spots) {
    const y = s.wild ? height(s.x, s.z) : s.y;
    const r = Math.random();
    if (!s.street && !s.wild && s.t < 0.22) { addChest(s.x, y, s.z, s.t * 20); continue; }
    if (s.t > 0.9) { addChest(s.x, y, s.z, s.t * 20, true); continue; }
    if (r < 0.15 && !s.street) continue;
    if (r < 0.6) { const g = rollGun(ODDS.floor); dropLoot(g, s.x, y, s.z); dropLoot(ammoFor(g.w), s.x + 0.6, y, s.z + 0.3); }
    else if (r < 0.82) dropLoot(rollCons(), s.x, y, s.z);
    else dropLoot(rollAmmo(), s.x, y, s.z);
  }
}

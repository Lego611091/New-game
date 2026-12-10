// Fills the island: buildings for each named place, bridges, trees, rocks,
// cars, floor loot, chests and ammo boxes. Same seed every match, so the
// island is learnable; loot rolls change each match.
import { CELL, LEVEL_H, ODDS, ISLAND_R, WATER_Y } from '../config.js';
import { mulberry32, fbm } from '../rng.js';
import { POIS, distToRoad, distToRiver, biome, RIVER_W } from './pois.js';
import { height, roadWaterPoints, SNOW_Y, ICE } from './terrain.js';
import { placePiece, addProp, getPiece, removePiece, pieceKey, addGable, addChimney, LOOK } from './structures.js';
import { dropLoot, addChest, rollGun, rollCons, rollAmmo, ammoFor } from '../items.js';
import { stockMachines, setPinatas } from './vending.js';

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const SIDING = [0xf6f1e7, 0xcfe2f1, 0xf5dcb3, 0xd6e9c6, 0xf2cbc2, 0xe4dcf2, 0xfff3c4, 0xc9ece6];
const ROOFS = [0x9b3b32, 0x3c4f66, 0x5b4a3f, 0x2f5d50, 0x6b6b6b, 0x7a3e5c];
// How each kind of building looks. Hit points still come from the material.
const STYLES = {
  cottage: { wall: 'timber', win: 'timberWin', floor: 'floorWood', top: 'shingle', gable: true, tint: [0xffffff, 0xfff4e0, 0xf6ecdc, 0xffeed2], roofs: [0x5a3b2c, 0x7a3a2a, 0x4a3a33, 0x8a4a2a], chimney: true },
  house: { wall: 'siding', win: 'sidingWin', floor: 'floorWood', top: 'shingle', gable: true, tint: SIDING },
  brick: { wall: 'brickWall', win: 'brickWin', floor: 'floorWood', top: 'concrete', gable: 'low' },
  shop: { wall: 'brickWall', win: 'brickWin', front: 'shop', floor: 'concrete', top: 'concrete' },
  stone: { wall: 'stone', win: 'stoneWin', floor: 'stone', top: 'stone' },
  industrial: { wall: 'corr', win: 'corrWin', floor: 'concrete', top: 'metal' },
};
let vr = Math.random; // visual-only randomness, separate from the layout seed
const CAR_COLORS = [0xd64545, 0x3d7bd9, 0xeeeeee, 0x2a9d8f, 0xe9c46a, 0x333333, 0x8e5cd9];

// A rectangular building of w×d cells, `stories` high, starting at build level b0.
function building(rng, ix0, iz0, w, d, stories, mat, spots, opt = {}) {
  const b0 = opt.base || 0;
  const st = STYLES[opt.style || (mat === 0 && vr() < 0.55 ? 'cottage' : ['house', 'brick', 'industrial'][mat])];
  const tint = st.tint ? st.tint[(vr() * st.tint.length) | 0] : null;
  const roofs = st.roofs || ROOFS;
  const roofCol = roofs[(vr() * roofs.length) | 0];
  const gable = st.gable && !opt.hollow && !opt.noRoof && (st.gable === true || stories === 1) && Math.min(w, d) <= 4;
  const inside = (i, j) => i >= ix0 && i < ix0 + w && j >= iz0 && j < iz0 + d;
  for (let lv = 0; lv <= stories; lv++) {
    if (opt.hollow && lv > 0 && lv < stories) continue;
    if (opt.noRoof && lv === stories) continue;
    for (let i = ix0; i < ix0 + w; i++) for (let j = iz0; j < iz0 + d; j++)
      placePiece({ type: 'floor', ix: i, iz: j, lv: b0 + lv, mat: lv === stories && opt.roofMat != null ? opt.roofMat : mat,
        look: LOOK[lv === stories ? (gable ? st.floor : st.top) : st.floor] });
  }
  const doorSide = opt.doorSide ?? ((rng() * 4) | 0);
  const edges = [];
  for (let i = ix0; i < ix0 + w; i++) { edges.push([i, iz0, 'z', 3]); edges.push([i, iz0 + d, 'z', 1]); }
  for (let j = iz0; j < iz0 + d; j++) { edges.push([ix0, j, 'x', 2]); edges.push([ix0 + w, j, 'x', 0]); }
  const doorEdges = edges.filter((e) => e[3] === doorSide);
  const doors = new Set(opt.openFront ? doorEdges : [doorEdges[(rng() * doorEdges.length) | 0]]);
  if (w * d > 8) doors.add(edges[(rng() * edges.length) | 0]);
  const ruin = opt.ruin || 0;
  for (let lv = 0; lv < stories; lv++) for (const e of edges) {
    if (lv === 0 && doors.has(e)) continue;
    if (lv > 0 && !opt.hollow && rng() < 0.16 && ruin) continue;
    if (rng() < ruin * (lv + 1)) continue;
    const front = st.front && lv === 0 && e[3] === doorSide;
    const win = opt.hollow ? lv > 0 : vr() < (lv === 0 ? 0.45 : 0.6);
    placePiece({ type: 'wall', ix: e[0], iz: e[1], lv: b0 + lv, axis: e[2], mat, color: tint, look: LOOK[front ? st.front : win ? st.win : st.wall] });
  }
  if (gable) pitchedRoof(ix0, iz0, w, d, b0 + stories, st, tint, roofCol);
  if (!opt.hollow) for (let lv = 0; lv < stories - 1; lv++) {
    for (let tries = 0; tries < 20; tries++) {
      const i = ix0 + ((rng() * w) | 0), j = iz0 + ((rng() * d) | 0), dir = (rng() * 4) | 0;
      if (!inside(i + DIRS[dir][0], j + DIRS[dir][1])) continue;
      const above = getPiece(pieceKey('floor', i, j, b0 + lv + 1));
      if (above) removePiece(above);
      placePiece({ type: 'ramp', ix: i, iz: j, lv: b0 + lv, dir, mat: 0, look: LOOK.floorWood });
      break;
    }
  }
  const levels = opt.hollow ? 1 : stories;
  for (let lv = 0; lv < levels; lv++) {
    const n = 1 + (rng() < 0.5 ? 1 : 0) + (w * d > 8 ? 1 : 0) + (w * d > 20 ? 2 : 0);
    for (let k = 0; k < n; k++) {
      const i = ix0 + ((rng() * w) | 0), j = iz0 + ((rng() * d) | 0);
      if (getPiece(pieceKey('ramp', i, j, b0 + lv))) continue;
      spots.push({ x: (i + 0.3 + rng() * 0.4) * CELL, y: (b0 + lv) * LEVEL_H, z: (j + 0.3 + rng() * 0.4) * CELL, t: rng() });
    }
  }
}

// Two rows of ramps meeting at a ridge along the building's long side, with
// triangles closing the ends. Every roof piece is a real, breakable piece.
function pitchedRoof(ix0, iz0, w, d, lv, st, tint, roofCol) {
  const group = { gables: [], dead: false };
  const W = CELL, y = lv * LEVEL_H;
  const wallCol = tint ?? 0xffffff;
  const roof = (o) => placePiece({ mat: 0, look: LOOK.shingle, color: roofCol, group, ...o });
  if (w >= d) {
    for (let i = ix0; i < ix0 + w; i++) {
      roof({ type: 'ramp', ix: i, iz: iz0, lv, dir: 1 });
      if (d > 1) roof({ type: 'ramp', ix: i, iz: iz0 + d - 1, lv, dir: 3 });
      for (let j = iz0 + 1; j < iz0 + d - 1; j++) roof({ type: 'floor', ix: i, iz: j, lv: lv + 1 });
    }
    if (st.chimney) addChimney(group, ix0 * W + 1.3, y, iz0 * W + Math.min(d * W / 2, W) * 0.55, LEVEL_H + 1.6);
    for (const x of [ix0 * W, (ix0 + w) * W]) {
      addGable(group, x, y, iz0 * W, 'x', false, wallCol, st.wall);
      if (d > 1) addGable(group, x, y, (iz0 + d) * W, 'x', true, wallCol, st.wall);
      for (let j = iz0 + 1; j < iz0 + d - 1; j++) placePiece({ type: 'wall', ix: x / W, iz: j, lv, axis: 'x', mat: 0, color: tint, look: LOOK[st.wall] });
    }
  } else {
    for (let j = iz0; j < iz0 + d; j++) {
      roof({ type: 'ramp', ix: ix0, iz: j, lv, dir: 0 });
      if (w > 1) roof({ type: 'ramp', ix: ix0 + w - 1, iz: j, lv, dir: 2 });
      for (let i = ix0 + 1; i < ix0 + w - 1; i++) roof({ type: 'floor', ix: i, iz: j, lv: lv + 1 });
    }
    if (st.chimney) addChimney(group, ix0 * W + Math.min(w * W / 2, W) * 0.55, y, iz0 * W + 1.3, LEVEL_H + 1.6);
    for (const z of [iz0 * W, (iz0 + d) * W]) {
      addGable(group, ix0 * W, y, z, 'z', false, wallCol, st.wall);
      if (w > 1) addGable(group, (ix0 + w) * W, y, z, 'z', true, wallCol, st.wall);
      for (let i = ix0 + 1; i < ix0 + w - 1; i++) placePiece({ type: 'wall', ix: i, iz: z / W, lv, axis: 'z', mat: 0, color: tint, look: LOOK[st.wall] });
    }
  }
}

function container(ix, iz, horizontal, mat, b0 = 0) {
  const color = [0xd9553f, 0x3f7fd9, 0x46a35a, 0xe0a83a, 0x8a5cc9, 0xe6e6e6][(vr() * 6) | 0];
  const w = horizontal ? 2 : 1, d = horizontal ? 1 : 2;
  for (let i = ix; i < ix + w; i++) for (let j = iz; j < iz + d; j++) placePiece({ type: 'floor', ix: i, iz: j, lv: b0 + 1, mat, look: LOOK.corr, color });
  for (let i = ix; i < ix + w; i++) { placePiece({ type: 'wall', ix: i, iz, lv: b0, axis: 'z', mat, look: LOOK.corr, color }); placePiece({ type: 'wall', ix: i, iz: iz + d, lv: b0, axis: 'z', mat, look: LOOK.corr, color }); }
  for (let j = iz; j < iz + d; j++) placePiece({ type: 'wall', ix, iz: j, lv: b0, axis: 'x', mat, look: LOOK.corr, color });
}

// A walled rectangle (no floors), e.g. castle curtain walls.
function wallRing(ix0, iz0, w, d, levels, mat, b0, gates = []) {
  const gate = (i, j, ax) => gates.some(([gi, gj, ga]) => gi === i && gj === j && ga === ax);
  for (let lv = 0; lv < levels; lv++) {
    for (let i = ix0; i < ix0 + w; i++) {
      if (!(lv === 0 && gate(i, iz0, 'z'))) placePiece({ type: 'wall', ix: i, iz: iz0, lv: b0 + lv, axis: 'z', mat, look: LOOK.stone });
      if (!(lv === 0 && gate(i, iz0 + d, 'z'))) placePiece({ type: 'wall', ix: i, iz: iz0 + d, lv: b0 + lv, axis: 'z', mat, look: LOOK.stone });
    }
    for (let j = iz0; j < iz0 + d; j++) {
      if (!(lv === 0 && gate(ix0, j, 'x'))) placePiece({ type: 'wall', ix: ix0, iz: j, lv: b0 + lv, axis: 'x', mat, look: LOOK.stone });
      if (!(lv === 0 && gate(ix0 + w, j, 'x'))) placePiece({ type: 'wall', ix: ix0 + w, iz: j, lv: b0 + lv, axis: 'x', mat, look: LOOK.stone });
    }
  }
}

export function generateWorld() {
  const rng = mulberry32(2018);
  vr = mulberry32(77);
  const spots = [];
  const occupied = new Set();
  const free = (i0, j0, w, d) => {
    for (let i = i0 - 1; i <= i0 + w; i++) for (let j = j0 - 1; j <= j0 + d; j++) if (occupied.has(i * 9999 + j)) return false;
    return true;
  };
  const claim = (i0, j0, w, d) => { for (let i = i0; i < i0 + w; i++) for (let j = j0; j < j0 + d; j++) occupied.add(i * 9999 + j); };
  // Ground under every cell must be dry and at the place's level.
  const dry = (i0, j0, w, d, y) => {
    for (let i = i0; i <= i0 + w; i++) for (let j = j0; j <= j0 + d; j++) {
      const h = height(i * CELL, j * CELL);
      if (h < y - 0.6 || h > y + 1.2) return false;
    }
    return true;
  };
  const car = (x, z, yaw) => {
    if (!occupied.has(Math.floor(x / CELL) * 9999 + Math.floor(z / CELL)) && height(x, z) > 0)
      addProp('car', x, z, 1, { yaw, color: CAR_COLORS[(rng() * CAR_COLORS.length) | 0] });
  };

  for (const p of POIS) {
    const b0 = p.base, y0 = b0 * LEVEL_H;
    const pc = [Math.round(p.x / CELL), Math.round(p.z / CELL)];
    const plan = {
      town: { n: 10, size: [2, 4], st: [1, 3], mats: [0, 1, 1] },
      suburb: { n: 8, size: [2, 3], st: [1, 2], mats: [0, 0, 1] },
      industrial: { n: 4, size: [4, 6], st: [2, 2], mats: [2], hollow: true },
      farm: { n: 4, size: [2, 4], st: [1, 2], mats: [0] },
      cabins: { n: 6, size: [2, 2], st: [1, 1], mats: [0] },
      lake: { n: 9, size: [2, 3], st: [1, 2], mats: [0, 0, 1], ring: true },
      canyon: { n: 7, size: [2, 3], st: [1, 2], mats: [1], ruin: 0.12 },
      swamp: { n: 7, size: [2, 2], st: [1, 1], mats: [0], ruin: 0.08 },
      lodge: { n: 4, size: [2, 2], st: [1, 1], mats: [0] },
      retail: { n: 0 }, castle: { n: 0 }, gas: { n: 0 },
    }[p.kind];

    // Signature landmarks first, at the centre.
    if (p.kind === 'retail') {
      // A long two-storey market hall with shop partitions inside.
      const [ci, cj] = pc, i0 = ci - 6, j0 = cj - 6;
      building(rng, i0, j0, 12, 5, 2, 1, spots, { hollow: true, roofMat: 2, doorSide: 1, base: b0, style: 'shop' });
      for (let i = i0 + 3; i < i0 + 12; i += 3) for (let j = j0; j < j0 + 3; j++) placePiece({ type: 'wall', ix: i, iz: j, lv: b0, axis: 'x', mat: 0, look: LOOK.siding, color: 0xf3ead8 });
      claim(i0, j0, 12, 5);
      // Strip of small shops across the car park.
      for (let k = 0; k < 4; k++) { building(rng, i0 + k * 3, cj + 6, 3, 2, 1, k % 2, spots, { doorSide: 3, openFront: true, base: b0, style: 'shop' }); claim(i0 + k * 3, cj + 6, 3, 2); }
      for (let k = 0; k < 14; k++) car((i0 + 1 + k % 7 * 1.6) * CELL, (cj + 2.6 + (k >= 7 ? 1.4 : 0)) * CELL, Math.PI / 2);
      for (let k = 0; k < 4; k++) spots.push({ x: (i0 + 1 + k * 3) * CELL, y: y0, z: (cj + 3.5) * CELL, t: rng(), street: true });
    }
    if (p.kind === 'castle') {
      const [ci, cj] = pc, i0 = ci - 7, j0 = cj - 7;
      wallRing(i0, j0, 14, 14, 2, 1, b0, [[ci, j0 + 14, 'z'], [ci - 1, j0 + 14, 'z']]);
      for (const [ti, tj] of [[i0 - 1, j0 - 1], [i0 + 13, j0 - 1], [i0 - 1, j0 + 13], [i0 + 13, j0 + 13]]) {
        building(rng, ti, tj, 2, 2, 4, 1, spots, { base: b0, doorSide: 1, style: 'stone' });
      }
      building(rng, ci - 2, cj - 3, 4, 4, 3, 1, spots, { base: b0, doorSide: 1, roofMat: 1, style: 'stone' });
      // Wall walks: ramps up to the top of the curtain wall inside each side.
      placePiece({ type: 'ramp', ix: i0 + 3, iz: j0 + 12, lv: b0, dir: 3, mat: 0, look: LOOK.stone });
      placePiece({ type: 'ramp', ix: i0 + 3, iz: j0 + 11, lv: b0 + 1, dir: 3, mat: 0, look: LOOK.stone });
      claim(i0 - 1, j0 - 1, 16, 16);
      for (let k = 0; k < 6; k++) spots.push({ x: (i0 + 2 + rng() * 10) * CELL, y: y0, z: (j0 + 2 + rng() * 10) * CELL, t: rng() });
    }
    if (p.kind === 'lodge') {
      const [ci, cj] = pc;
      building(rng, ci - 3, cj - 2, 6, 4, 2, 0, spots, { base: b0, doorSide: 1, roofMat: 0 });
      claim(ci - 3, cj - 2, 6, 4);
    }
    if (p.kind === 'gas') {
      const [ci, cj] = pc;
      building(rng, ci - 1, cj - 4, 3, 2, 1, 1, spots, { doorSide: 1, base: b0, style: 'shop' });
      claim(ci - 1, cj - 4, 3, 2);
      // Canopy over the pumps on four pillars.
      for (let i = ci - 2; i < ci + 2; i++) for (let j = cj; j < cj + 2; j++) placePiece({ type: 'floor', ix: i, iz: j, lv: b0 + 1, mat: 2 });
      for (const [i, j] of [[ci - 2, cj], [ci + 2, cj], [ci - 2, cj + 2], [ci + 2, cj + 2]]) placePiece({ type: 'wall', ix: i, iz: j, lv: b0, axis: 'x', mat: 2 });
      claim(ci - 2, cj, 4, 2);
      car(p.x + 3, p.z + 5, 0);
      spots.push({ x: p.x, y: y0, z: p.z + 4, t: rng(), street: true });
    }

    const rc = p.r / CELL;
    let placed = 0;
    for (let tries = 0; tries < 400 && placed < plan.n; tries++) {
      const w = plan.size[0] + ((rng() * (plan.size[1] - plan.size[0] + 1)) | 0);
      const d = plan.size[0] + ((rng() * (plan.size[1] - plan.size[0] + 1)) | 0);
      const a = rng() * Math.PI * 2;
      const rr = plan.ring ? (p.lake + 8) / CELL + rng() * (rc - (p.lake + 8) / CELL - Math.max(w, d) / 2 - 1)
        : Math.sqrt(rng()) * (rc - Math.max(w, d) / 2 - 1);
      const i0 = Math.round(p.x / CELL + Math.cos(a) * rr - w / 2), j0 = Math.round(p.z / CELL + Math.sin(a) * rr - d / 2);
      if (!free(i0, j0, w, d) || !dry(i0, j0, w, d, y0)) continue;
      claim(i0, j0, w, d);
      const tall = p.kind === 'town' && placed === 0;
      const st = tall ? 4 : plan.st[0] + ((rng() * (plan.st[1] - plan.st[0] + 1)) | 0);
      const mat = plan.mats[(rng() * plan.mats.length) | 0];
      const cx = (i0 + w / 2) * CELL - p.x, cz = (j0 + d / 2) * CELL - p.z;
      const doorSide = Math.abs(cx) > Math.abs(cz) ? (cx > 0 ? 2 : 0) : (cz > 0 ? 3 : 1);
      building(rng, i0, j0, w, d, st, mat, spots, { hollow: plan.hollow, doorSide, base: b0, ruin: plan.ruin, noRoof: plan.ruin && rng() < 0.4, roofMat: p.kind === 'industrial' ? 2 : undefined });
      placed++;
    }
    if (p.kind === 'industrial') {
      for (let k = 0; k < 6; k++) {
        const i0 = Math.round(p.x / CELL + (rng() - 0.5) * rc * 1.5), j0 = Math.round(p.z / CELL + (rng() - 0.5) * rc * 1.5);
        const hz = rng() < 0.5;
        if (!free(i0, j0, hz ? 2 : 1, hz ? 1 : 2) || !dry(i0, j0, hz ? 2 : 1, hz ? 1 : 2, y0)) continue;
        claim(i0, j0, hz ? 2 : 1, hz ? 1 : 2);
        container(i0, j0, hz, 2, b0);
        spots.push({ x: (i0 + 0.5) * CELL, y: y0, z: (j0 + 0.5) * CELL, t: rng() });
      }
    }
    if (p.kind === 'lake') {
      // Fishing jetties out over the water.
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + 0.4;
        for (let s = 0; s < 4; s++) {
          const x = p.x + Math.cos(a) * (p.lake + 6 - s * CELL), z = p.z + Math.sin(a) * (p.lake + 6 - s * CELL);
          placePiece({ type: 'floor', ix: Math.floor(x / CELL), iz: Math.floor(z / CELL), lv: 0, mat: 0, look: LOOK.floorWood });
        }
        spots.push({ x: p.x + Math.cos(a) * (p.lake - 6), y: 0, z: p.z + Math.sin(a) * (p.lake - 6), t: 0.15 });
      }
    }
    if (p.kind === 'farm') {
      for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
        const x = p.x + i * 9 + 40, z = p.z + j * 9 - 10;
        if (Math.hypot(x - p.x, z - p.z) < p.r + 25 && height(x, z) > 0.2) addProp('tree', x, z, 0.75, { pine: false });
      }
    }
    if (p.kind === 'swamp') {
      for (let k = 0; k < 30; k++) {
        const a = rng() * 6.283, rr = p.r * (0.3 + rng() * 1.2);
        const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        if (!occupied.has(Math.floor(x / CELL) * 9999 + Math.floor(z / CELL))) addProp(rng() < 0.5 ? 'deadtree' : 'tree', x, z, 0.8 + rng() * 0.5, { dark: true });
      }
    }
    if (p.kind === 'canyon') {
      for (let k = 0; k < 16; k++) {
        const a = rng() * 6.283, rr = p.r * (0.5 + rng() * 0.9);
        const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        if (!occupied.has(Math.floor(x / CELL) * 9999 + Math.floor(z / CELL))) addProp('cactus', x, z, 0.8 + rng() * 0.5);
      }
    }
    for (let k = 0; k < 6; k++) {
      const a = rng() * 6.283, rr = (p.lake ? p.lake + 6 : 0) + rng() * (p.r - (p.lake ? p.lake + 6 : 0));
      const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
      if (height(x, z) > y0 - 0.5) spots.push({ x, y: y0, z, t: rng(), street: true });
    }
    if (b0 === 0 && p.kind !== 'retail') for (let k = 0; k < 4; k++) {
      const a = rng() * 6.283, rr = p.r * (0.4 + rng() * 0.6);
      car(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr, rng() * 3.14);
    }
  }

  // Bridges where roads cross the river and lake edges.
  for (const w of roadWaterPoints()) {
    const nx = -w.dz, nz = w.dx;
    for (const s of [-1.6, 1.6]) placePiece({ type: 'floor', ix: Math.floor((w.x + nx * s) / CELL), iz: Math.floor((w.z + nz * s) / CELL), lv: 0, mat: 1, look: LOOK.concrete });
  }

  // Trees, cacti and rocks across open ground, by biome.
  const nearPoi = (x, z, pad) => Math.hypot(ICE.x - x, ICE.z - z) < ICE.r + pad || POIS.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + pad);
  for (let k = 0; k < 11000; k++) {
    const x = (rng() - 0.5) * ISLAND_R * 2.1, z = (rng() - 0.5) * ISLAND_R * 2.1;
    const h = height(x, z);
    if (h < 0.4 || h > 55 || nearPoi(x, z, 8) || distToRoad(x, z) < 5 || distToRiver(x, z) < RIVER_W + 2) continue;
    const b = biome(x, z);
    const dense = fbm(x / 90, z / 90, 21, 3);
    if (b === 'desert') { if (rng() < 0.05) addProp('cactus', x, z, 0.8 + rng() * 0.6); continue; }
    if (b === 'swamp') { if (rng() < dense * 0.9) addProp(rng() < 0.3 ? 'deadtree' : 'tree', x, z, 0.8 + rng() * 0.5, { dark: true }); continue; }
    if (rng() > dense * dense * 2.2) continue;
    const north = z < -200;
    addProp('tree', x, z, 0.8 + rng() * 0.5, { pine: north || fbm(x / 140, z / 140, 4, 2) > 0.5, snow: h > SNOW_Y - 2 });
  }
  for (let k = 0; k < 700; k++) {
    const x = (rng() - 0.5) * ISLAND_R * 2, z = (rng() - 0.5) * ISLAND_R * 2;
    const h = height(x, z);
    if (h < 0.4 || nearPoi(x, z, 4) || distToRoad(x, z) < 4) continue;
    addProp('rock', x, z, 0.7 + rng() * (biome(x, z) === 'desert' ? 1.6 : 0.9));
  }
  for (let k = 0; k < 160; k++) {
    const x = (rng() - 0.5) * ISLAND_R * 1.6, z = (rng() - 0.5) * ISLAND_R * 1.6;
    if (height(x, z) < 1) continue;
    spots.push({ x, y: height(x, z), z, t: rng(), wild: true });
  }
  void WATER_Y;
  // A vending machine in most named places, standing in the open.
  const machines = [];
  for (const p of POIS) {
    if (!['town', 'retail', 'gas', 'industrial', 'lake', 'suburb', 'castle', 'lodge'].includes(p.kind)) continue;
    const y0 = p.base * LEVEL_H;
    for (let tries = 0; tries < 60; tries++) {
      const a = rng() * 6.283, rr = p.r * (0.25 + rng() * 0.5);
      const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
      const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
      if (!free(i, j, 1, 1) || Math.abs(height(x, z) - y0) > 0.8 || distToRoad(x, z) < 4) continue;
      claim(i, j, 1, 1);
      machines.push(addProp('vending', x, z, 1, { yaw: Math.atan2(x - p.x, z - p.z) }));
      break;
    }
  }
  return { spots, machines, free, claim };
}

// Rolls loot onto the spots. Called each match.
export function spawnLoot(world) {
  stockMachines(world.machines);
  // A few piñatas in random places each match.
  const pins = [];
  const pool = POIS.filter((p) => p.base === 0);
  for (let n = 0; n < 5; n++) {
    const p = pool[(Math.random() * pool.length) | 0];
    for (let tries = 0; tries < 40; tries++) {
      const a = Math.random() * 6.283, rr = p.r * (0.3 + Math.random() * 0.8);
      const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
      const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
      if (!world.free(i, j, 1, 1) || height(x, z) < 0.5) continue;
      world.claim(i, j, 1, 1);
      pins.push(addProp('pinata', x, z, 1));
      break;
    }
  }
  setPinatas(pins);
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

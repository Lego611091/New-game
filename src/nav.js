// Bot pathfinding through buildings. Houses, towers and player builds all
// live on the build grid: walls sit on cell edges, floors fill cells, and
// ramps (stairs) climb one level across one cell. A small A* over
// (cell, level) nodes finds a way in through the door, up the stairs and
// back out, which straight-line steering can't.
import { CELL, LEVEL_H } from './config.js';
import { getPiece, pieceKey } from './world/structures.js';
import { height } from './world/terrain.js';

const W = CELL, H = LEVEL_H;
const RISE = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const MAX_NODES = 2500;

export const levelOf = (y) => Math.floor((y + 1.2) / H);
const cellOf = (v) => Math.floor(v / W);

// Can you stand in this cell at this level?
// (A cell with a ramp in it is only crossed by climbing the ramp.)
function standable(ix, iz, lv) {
  if (getPiece(pieceKey('ramp', ix, iz, lv))) return false;
  if (getPiece(pieceKey('floor', ix, iz, lv))) return true;
  const h = height((ix + 0.5) * W, (iz + 0.5) * W);
  return h > -0.8 && levelOf(h) === lv;
}

// Terrain height if this cell at this level is bare ground, else null.
function groundIn(ix, iz, lv) {
  if (getPiece(pieceKey('floor', ix, iz, lv)) || getPiece(pieceKey('ramp', ix, iz, lv))) return null;
  const h = height((ix + 0.5) * W, (iz + 0.5) * W);
  return h > -0.8 && levelOf(h) === lv ? h : null;
}

// A wall on the edge between neighbouring cells at this level (doors pass).
function wallBlocks(ix, iz, dx, dz, lv) {
  const wx = dx ? Math.max(ix, ix + dx) : ix, wz = dz ? Math.max(iz, iz + dz) : iz;
  const axis = dx ? 'x' : 'z';
  for (const l of [lv, lv - 1]) {
    const w = getPiece(pieceKey('wall', wx, wz, l, axis));
    if (!w || w.edit === 'door') continue;
    if (l === lv) return true;
    // A wall from the level below still blocks if its top is above your knees.
    const g = height((wx + (dx ? 0 : 0.5)) * W, (wz + (dz ? 0 : 0.5)) * W);
    if ((l + 1) * H > g + 0.75) return true;
  }
  return false;
}

// Up a ramp: from the cell at its foot to the cell past its top.
function rampUp(ix, iz, lv, out) {
  for (let d = 0; d < 4; d++) {
    const [ux, uz] = RISE[d];
    const r = getPiece(pieceKey('ramp', ix + ux, iz + uz, lv));
    if (r && r.dir === d && standable(ix + 2 * ux, iz + 2 * uz, lv + 1)) out.push([ix + 2 * ux, iz + 2 * uz, lv + 1, ix + ux, iz + uz]);
  }
}
// Down a ramp: from the cell past its top to the cell at its foot.
function rampDown(ix, iz, lv, out) {
  for (let d = 0; d < 4; d++) {
    const [ux, uz] = RISE[d];
    const r = getPiece(pieceKey('ramp', ix - ux, iz - uz, lv - 1));
    if (r && r.dir === d && standable(ix - 2 * ux, iz - 2 * uz, lv - 1)) out.push([ix - 2 * ux, iz - 2 * uz, lv - 1, ix - ux, iz - uz]);
  }
}

const key = (ix, iz, lv) => `${ix},${iz},${lv}`;

// The node for a position: someone on a ramp counts as being at its foot or
// its top, whichever is nearer.
function snap(x, y, z) {
  const ix = cellOf(x), iz = cellOf(z), lv = levelOf(y);
  for (const l of [lv, lv - 1]) {
    const r = getPiece(pieceKey('ramp', ix, iz, l));
    if (!r || y < l * H - 0.6 || y > (l + 1) * H + 0.6) continue;
    const [ux, uz] = RISE[r.dir];
    return y - l * H > H / 2 ? [ix + ux, iz + uz, l + 1] : [ix - ux, iz - uz, l];
  }
  return [ix, iz, lv];
}

// Returns waypoints [{x, z}] from (x0, y0, z0) to (x1, y1, z1), [] if you can
// walk straight there in the same cell, or null if there's no way.
export function findPath(x0, y0, z0, x1, y1, z1) {
  const s = snap(x0, y0, z0), g = snap(x1, y1, z1);
  if (s[0] === g[0] && s[1] === g[1] && s[2] === g[2]) return [];
  const pad = 5;
  const bx0 = Math.min(s[0], g[0]) - pad, bx1 = Math.max(s[0], g[0]) + pad;
  const bz0 = Math.min(s[1], g[1]) - pad, bz1 = Math.max(s[1], g[1]) + pad;
  const hEst = (ix, iz, lv) => Math.abs(ix - g[0]) + Math.abs(iz - g[1]) + Math.abs(lv - g[2]) * 2;
  const open = [[hEst(...s), 0, s[0], s[1], s[2]]];
  const came = new Map([[key(...s), null]]), cost = new Map([[key(...s), 0]]);
  const nb = [];
  let n = 0;
  while (open.length && n++ < MAX_NODES) {
    // Small open lists: a linear scan for the best is fine.
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [, c, ix, iz, lv] = open[bi];
    open[bi] = open[open.length - 1]; open.pop();
    const k = key(ix, iz, lv);
    if (c > cost.get(k)) continue;
    if (ix === g[0] && iz === g[1] && lv === g[2]) return unwind(came, k, x1, z1);
    nb.length = 0;
    for (const [dx, dz] of RISE) {
      const nx = ix + dx, nz = iz + dz;
      if (wallBlocks(ix, iz, dx, dz, lv)) continue;
      if (standable(nx, nz, lv)) { nb.push([nx, nz, lv, null, null, 1]); continue; }
      // Open ground on a hillside crosses level boundaries.
      const h0 = groundIn(ix, iz, lv);
      if (h0 === null) continue;
      for (const nl of [lv + 1, lv - 1]) {
        const h1 = groundIn(nx, nz, nl);
        if (h1 !== null && Math.abs(h1 - h0) < 2.6) { nb.push([nx, nz, nl, null, null, 1]); break; }
      }
    }
    rampUp(ix, iz, lv, nb);
    rampDown(ix, iz, lv, nb);
    for (const [nx, nz, nl, vx, vz, step = 2.2] of nb) {
      if (nx < bx0 || nx > bx1 || nz < bz0 || nz > bz1) continue;
      const nk = key(nx, nz, nl), nc = c + step + (getPiece(pieceKey('ramp', nx, nz, nl)) ? 1.5 : 0);
      if (cost.has(nk) && cost.get(nk) <= nc) continue;
      cost.set(nk, nc);
      came.set(nk, { from: k, via: vx === null ? null : [vx, vz] });
      open.push([nc + hEst(nx, nz, nl), nc, nx, nz, nl]);
    }
  }
  return null;
}

function unwind(came, k, x1, z1) {
  const pts = [];
  while (came.get(k)) {
    const [ix, iz, lv] = k.split(',').map(Number), step = came.get(k);
    pts.push({ x: (ix + 0.5) * W, z: (iz + 0.5) * W, lv, ground: groundIn(ix, iz, lv) !== null });
    if (step.via) pts.push({ x: (step.via[0] + 0.5) * W, z: (step.via[1] + 0.5) * W, ramp: true });
    k = step.from;
  }
  pts.reverse();
  const last = pts[pts.length - 1];
  pts[pts.length - 1] = { x: x1, z: z1, lv: last.lv, ground: last.ground }; // end exactly on the target
  return pts;
}

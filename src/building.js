// Works out where a build piece goes from an actor's position and aim, and
// places it. Shared by the player and the bots.
import { CELL, LEVEL_H, BUILD_COST } from './config.js';
import { canPlace, placePiece, trackBuild, getPiece, pieceKey } from './world/structures.js';

export const BUILD_TYPES = ['wall', 'floor', 'ramp'];

// Direction index from yaw: 0 +x, 1 +z, 2 -x, 3 -z. Forward is (-sin, -cos).
export function facing(yaw) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  return Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 0 : 2) : (fz > 0 ? 1 : 3);
}

export function buildSpec(a, type, pitch = a.pitch) {
  const d = facing(a.yaw);
  const dx = [1, 0, -1, 0][d], dz = [0, 1, 0, -1][d];
  const feet = a.pos.y;
  const up = pitch > 0.45 ? 1 : 0;
  if (type === 'wall') {
    const ix = Math.floor(a.pos.x / CELL), iz = Math.floor(a.pos.z / CELL);
    const lv = Math.floor(feet / LEVEL_H + 0.15) + up;
    // Edge on the facing side of the current cell.
    if (d === 0) return { type, ix: ix + 1, iz, lv, axis: 'x' };
    if (d === 2) return { type, ix, iz, lv, axis: 'x' };
    if (d === 1) return { type, ix, iz: iz + 1, lv, axis: 'z' };
    return { type, ix, iz, lv, axis: 'z' };
  }
  const px = a.pos.x + dx * CELL * 0.6, pz = a.pos.z + dz * CELL * 0.6;
  const ix = Math.floor(px / CELL), iz = Math.floor(pz / CELL);
  if (type === 'floor') {
    const lv = Math.round(feet / LEVEL_H) + (pitch > 0.3 ? 1 : 0) - (pitch < -0.6 ? 1 : 0);
    return { type, ix, iz, lv: Math.max(lv, Math.ceil(-0.5)), dir: d };
  }
  // Standing on a ramp that faces the same way: continue it one cell on, one level up.
  const cx = Math.floor(a.pos.x / CELL), cz = Math.floor(a.pos.z / CELL), base = Math.floor(feet / LEVEL_H);
  for (const l of [base, base - 1]) {
    const r = getPiece(pieceKey('ramp', cx, cz, l));
    if (r && r.dir === d && !r.dead) return { type: 'ramp', ix: cx + dx, iz: cz + dz, lv: l + 1, dir: d };
  }
  // Snap down, not to the nearest level: on a hillside the ramp's foot goes
  // into the ground instead of floating overhead where you can't get on it.
  const lv = Math.floor(feet / LEVEL_H + 0.2) + up;
  return { type: 'ramp', ix, iz, lv, dir: d };
}

export function canBuild(a, spec, mat) {
  return a.mats[mat] >= BUILD_COST && canPlace(spec.type, spec.ix, spec.iz, spec.lv, spec.axis);
}

export function build(a, spec, mat) {
  if (a.down) return false;
  if (!canBuild(a, spec, mat)) return null;
  const p = placePiece({ ...spec, mat, built: true, owner: a });
  if (!p) return null;
  a.mats[mat] -= BUILD_COST;
  trackBuild(p);
  return p;
}

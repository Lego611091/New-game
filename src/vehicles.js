// Drivable vehicles: off-road pickup trucks parked along the roads and
// speedboats moored on the coast, rivers and lake.
//
// Truck: W/S throttle, brake and reverse; A/D steer; Space handbrake (drift).
// It sits on the ground under its four wheels, rolls back down slopes, takes
// off from ramps, smashes builds and trees at speed and runs people over.
// Boat: the same controls; fast on water, it crawls on land.
// Both can be shot to pieces. Bot teammates near you hop in as passengers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WATER_Y, ISLAND_R } from './config.js';
import { G, sameTeam } from './state.js';
import { height } from './world/terrain.js';
import { ROAD_PATHS, POIS } from './world/pois.js';
import { nearby, supportAt, boxesOf, damagePiece, damageProp, pieceCenter } from './world/structures.js';
import { burst } from './fx.js';
import { sfx } from './audio.js';

// ---------- tuning ----------
export const VEH = {
  car: {
    name: 'Truck', hp: 900, maxF: 30, maxR: 9, accel: 13, brake: 30, steer: 1.75, grip: 7, drift: 1.6,
    // Collision circles along the body (local z), and wheel layout.
    circles: [-1.35, 0, 1.35], r: 1.05, wheelbase: 2.7, track: 1.84, wheelR: 0.46,
    seats: [[-0.42, -0.05], [0.42, -0.05], [-0.42, 1.0], [0.42, 1.0]], seatY: 0.44,
  },
  boat: {
    name: 'Boat', hp: 700, maxF: 33, maxR: 8, accel: 15, brake: 22, steer: 1.6, grip: 2.6, drift: 1.1,
    circles: [-1.4, 0, 1.3], r: 1.0, wheelbase: 3.2, track: 1.6,
    seats: [[-0.42, 0.1], [0.42, 0.1], [-0.42, 1.05], [0.42, 1.05]], seatY: -0.22,
    landMax: 5,
  },
};
const CAP = { car: 40, boat: 24 };
const GRAV = 26;

const vehicles = [];
export const getVehicles = () => vehicles;

// ---------- models ----------
const fwd = (yaw, out) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}
const box = (w, h, d, x, y, z, hex, rx = 0) => colored(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), hex);
const merge = (parts) => { const g = mergeGeometries(parts); g.computeBoundingSphere(); return g; };

// Paint (tinted per vehicle) and trim (fixed colours) are separate meshes.
function truckPaint() {
  return merge([
    box(1.9, 0.62, 4.1, 0, 0.86, 0, 0xffffff),             // body
    box(1.86, 0.3, 1.3, 0, 1.3, -1.4, 0xffffff, 0.05),      // hood
    box(1.8, 0.3, 0.22, 0, 1.33, -0.72, 0xffffff),          // cowl / dash
    box(0.1, 0.36, 1.45, -0.9, 1.34, -0.05, 0xffffff),      // doors
    box(0.1, 0.36, 1.45, 0.9, 1.34, -0.05, 0xffffff),
    box(0.12, 0.36, 1.55, -0.89, 1.34, 1.24, 0xffffff),     // bed sides
    box(0.12, 0.36, 1.55, 0.89, 1.34, 1.24, 0xffffff),
    box(1.9, 0.36, 0.12, 0, 1.34, 2.0, 0xffffff),           // tailgate
    box(2.04, 0.16, 1.1, 0, 1.06, -1.35, 0xffffff),         // fenders
    box(2.04, 0.16, 1.1, 0, 1.06, 1.35, 0xffffff),
  ]);
}
function truckTrim() {
  const glass = 0x5d7f99, dark = 0x26282b, chrome = 0xb9c0c6, seat = 0x3b3430;
  return merge([
    box(1.62, 0.5, 0.04, 0, 1.76, -0.78, glass, -0.18),     // windshield
    box(0.07, 0.62, 0.07, -0.86, 1.78, -0.8, dark, -0.18),  // its frame
    box(0.07, 0.62, 0.07, 0.86, 1.78, -0.8, dark, -0.18),
    box(1.8, 0.07, 0.07, 0, 2.07, -0.74, dark),
    box(0.09, 0.78, 0.09, -0.82, 1.56, 0.52, dark),         // roll bar
    box(0.09, 0.78, 0.09, 0.82, 1.56, 0.52, dark),
    box(1.74, 0.09, 0.09, 0, 1.95, 0.52, dark),
    box(1.74, 0.06, 1.3, 0, 1.18, -0.05, dark),             // cab floor
    box(0.6, 0.16, 0.55, -0.42, 1.27, -0.05, seat),         // front seats
    box(0.6, 0.16, 0.55, 0.42, 1.27, -0.05, seat),
    box(0.6, 0.55, 0.12, -0.42, 1.52, 0.27, seat, -0.12),
    box(0.6, 0.55, 0.12, 0.42, 1.52, 0.27, seat, -0.12),
    colored(new THREE.TorusGeometry(0.17, 0.03, 6, 16).rotateX(-1.0).translate(-0.42, 1.55, -0.5), dark), // wheel
    box(0.05, 0.05, 0.25, -0.42, 1.46, -0.6, dark, -1.0),
    box(1.72, 0.06, 1.5, 0, 1.17, 1.24, dark),              // bed floor
    box(1.6, 0.14, 0.42, 0, 1.27, 1.0, seat),               // bench in the bed
    box(1.6, 0.42, 0.1, 0, 1.45, 1.4, seat, -0.1),
    box(2.06, 0.24, 0.22, 0, 0.62, -2.1, dark),             // bumpers
    box(2.06, 0.24, 0.22, 0, 0.62, 2.1, dark),
    box(1.1, 0.28, 0.05, 0, 0.95, -2.06, chrome),            // grille
    box(0.34, 0.16, 0.05, -0.68, 1.0, -2.07, 0xfff3b8),      // headlights
    box(0.34, 0.16, 0.05, 0.68, 1.0, -2.07, 0xfff3b8),
    box(0.3, 0.16, 0.05, -0.7, 1.32, 2.07, 0xe0302a),        // taillights
    box(0.3, 0.16, 0.05, 0.7, 1.32, 2.07, 0xe0302a),
    box(0.06, 0.18, 0.3, -1.0, 1.6, -0.68, dark),            // mirrors
    box(0.06, 0.18, 0.3, 1.0, 1.6, -0.68, dark),
    box(1.96, 0.3, 4.0, 0, 0.42, 0, dark),                   // underside
  ]);
}
function wheelGeo() {
  const tire = colored(new THREE.CylinderGeometry(0.46, 0.46, 0.36, 16).rotateZ(Math.PI / 2), 0x1f2022);
  const hub = colored(new THREE.CylinderGeometry(0.24, 0.24, 0.38, 10).rotateZ(Math.PI / 2), 0xc9ced3);
  const tread = [];
  for (let k = 0; k < 8; k++) tread.push(colored(new THREE.BoxGeometry(0.37, 0.06, 0.12).translate(0, 0.45, 0).rotateX((k / 8) * Math.PI * 2), 0x141516));
  return merge([tire, hub, ...tread]);
}
// Boat hull: a pointed outline extruded upward; bow toward -z.
function hullShape(s) {
  const sh = new THREE.Shape();
  sh.moveTo(-0.98 * s, -2.05 * s); sh.lineTo(0.98 * s, -2.05 * s); sh.lineTo(1.0 * s, 0.6 * s);
  sh.quadraticCurveTo(0.9 * s, 1.7 * s, 0, 2.45 * s); sh.quadraticCurveTo(-0.9 * s, 1.7 * s, -1.0 * s, 0.6 * s); sh.closePath();
  return sh;
}
function boatPaint() {
  const hull = new THREE.ExtrudeGeometry(hullShape(1), { depth: 0.85, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -0.4, 0);
  return merge([colored(hull, 0xffffff)]);
}
function boatTrim() {
  const deck = new THREE.ExtrudeGeometry(hullShape(0.9), { depth: 0.06, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, 0.43, 0.05);
  const stripe = new THREE.ExtrudeGeometry(hullShape(1.012), { depth: 0.12, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, 0.22, 0);
  return merge([
    colored(deck, 0xf2ede2),
    colored(stripe, 0x1d2a3a),
    box(1.6, 0.42, 0.06, 0, 0.72, -0.55, 0x2e4a63, -0.55), // windshield
    box(0.5, 0.42, 0.5, -0.42, 0.66, -0.25, 0x3a3f44),     // console + wheel
    box(0.6, 0.16, 0.55, -0.42, 0.55, 0.15, 0xe9e2d3),     // seats
    box(0.6, 0.16, 0.55, 0.42, 0.55, 0.15, 0xe9e2d3),
    box(0.6, 0.16, 0.55, -0.42, 0.55, 1.1, 0xe9e2d3),
    box(0.6, 0.16, 0.55, 0.42, 0.55, 1.1, 0xe9e2d3),
    box(0.42, 0.75, 0.42, 0, 0.45, 2.2, 0x2a2d31),          // outboard motor
    box(0.16, 0.7, 0.16, 0, -0.1, 2.3, 0x2a2d31),
    box(1.9, 0.1, 0.08, 0, 0.5, -0.04, 0xc9ced3),           // rail
  ]);
}

let meshes = null;
const PAINT_CAR = [0xd9412e, 0x2e7fd9, 0xf2b632, 0x3faa58, 0xeeeeee, 0x30353b, 0xe0703a, 0x7d4fc9];
const PAINT_BOAT = [0xffffff, 0xe94f37, 0x2f80ed, 0xf6ae2d, 0x44bba4];
export function initVehicles(scene) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mk = (geo, cap) => {
    const m = new THREE.InstancedMesh(geo, mat, cap);
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < cap; i++) m.setColorAt(i, new THREE.Color(1, 1, 1));
    scene.add(m);
    return m;
  };
  meshes = {
    carPaint: mk(truckPaint(), CAP.car), carTrim: mk(truckTrim(), CAP.car), wheel: mk(wheelGeo(), CAP.car * 4),
    boatPaint: mk(boatPaint(), CAP.boat), boatTrim: mk(boatTrim(), CAP.boat),
  };
}

// ---------- spawning ----------
function spot(x, z, r) {
  let clear = true;
  nearby(x, z, r, (o) => { if (o.kind === 'prop' ? Math.hypot(o.x - x, o.z - z) < r + o.r : o.box.y1 > height(x, z) - 0.5) clear = false; });
  return clear;
}
function add(type, x, z, yaw, color) {
  const v = {
    type, T: VEH[type], pos: new THREE.Vector3(x, 0, z), yaw, vel: new THREE.Vector3(), speed: 0, vy: 0,
    pitch: 0, roll: 0, steer: 0, spin: 0, hp: VEH[type].hp, dead: false, color: new THREE.Color(color),
    seats: [], input: { t: 0, s: 0, hb: false }, grounded: true, bob: Math.random() * 6, hitCd: new Map(), wreckT: 0,
  };
  v.pos.y = type === 'boat' ? WATER_Y : groundUnder(v, x, z);
  settle(v, 0);
  vehicles.push(v);
  return v;
}
const lenOk = (x, z) => Math.hypot(x, z) < ISLAND_R - 40;
export function resetVehicles(rng = Math.random) {
  for (const v of vehicles) for (const a of v.seats) if (a) a.vehicle = null;
  vehicles.length = 0;
  // Trucks: parked on the verge of each road, nose along it.
  for (const pts of ROAD_PATHS) {
    if (pts.length < 40) continue;
    for (const f of [0.3, 0.68]) {
      if (vehicles.length >= CAP.car) break;
      for (let tries = 0; tries < 8; tries++) {
        const k = Math.min(pts.length - 3, Math.max(2, Math.round(pts.length * (f + (rng() - 0.5) * 0.18))));
        const p = pts[k], a = pts[k - 2], b = pts[k + 2], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const side = rng() < 0.5 ? -1 : 1, nx = -(b.z - a.z) / l * side, nz = (b.x - a.x) / l * side;
        const x = p.x + nx * 5.2, z = p.z + nz * 5.2;
        if (height(x, z) < 0.4 || !lenOk(x, z) || !spot(x, z, 3.2)) continue;
        let yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); if (rng() < 0.5) yaw += Math.PI;
        add('car', x, z, yaw, PAINT_CAR[(rng() * PAINT_CAR.length) | 0]);
        break;
      }
    }
  }
  // One more at the edge of most towns.
  for (const q of POIS) {
    if (vehicles.length >= CAP.car) break;
    for (let tries = 0; tries < 10; tries++) {
      const a = rng() * Math.PI * 2, r = q.r + 6 + rng() * 14, x = q.x + Math.cos(a) * r, z = q.z + Math.sin(a) * r;
      if (height(x, z) < 0.4 || !lenOk(x, z) || !spot(x, z, 3.4) || vehicles.some((v) => v.pos.distanceTo({ x, y: v.pos.y, z }) < 20)) continue;
      const gx = height(x + 2, z) - height(x - 2, z), gz = height(x, z + 2) - height(x, z - 2);
      if (Math.hypot(gx, gz) > 1.2) continue;
      add('car', x, z, rng() * Math.PI * 2, PAINT_CAR[(rng() * PAINT_CAR.length) | 0]);
      break;
    }
  }
  // Boats: in water deep enough to float, with land close by, spread out.
  const boats = [];
  for (let tries = 0; tries < 6000 && boats.length < CAP.boat; tries++) {
    const x = (rng() - 0.5) * ISLAND_R * 2.1, z = (rng() - 0.5) * ISLAND_R * 2.1;
    const h = height(x, z);
    if (h > -1.6 || h < -6 || Math.hypot(x, z) > ISLAND_R + 60) continue;
    let shore = null;
    for (let k = 0; k < 12 && !shore; k++) {
      const a = (k / 12) * Math.PI * 2;
      if (height(x + Math.cos(a) * 9, z + Math.sin(a) * 9) > 0.3) shore = a;
    }
    if (shore === null) continue;
    // Room to float: deep water under the whole hull.
    let ok = true;
    for (const [ox, oz] of [[2.6, 0], [-2.6, 0], [0, 2.6], [0, -2.6]]) if (height(x + ox, z + oz) > -1.2) ok = false;
    if (!ok || boats.some((b) => Math.hypot(b.pos.x - x, b.pos.z - z) < 55)) continue;
    // Bow pointing along the shore.
    const along = shore + (rng() < 0.5 ? 1 : -1) * Math.PI / 2;
    boats.push(add('boat', x, z, Math.atan2(-Math.cos(along), -Math.sin(along)), PAINT_BOAT[(rng() * PAINT_BOAT.length) | 0]));
  }
}

// ---------- physics ----------
const F = new THREE.Vector3(), R = new THREE.Vector3(), tmp = new THREE.Vector3(), push = new THREE.Vector3();
// Ground for a wheel: terrain or a floor/ramp below it.
function gAt(x, z, maxY) { return Math.max(height(x, z), supportAt(x, z, maxY)); }
function groundUnder(v, x, z) { return gAt(x, z, (v.pos.y || height(x, z)) + 1.2); }

// Pose the body from the ground under its wheels (or the water for a boat).
function settle(v, dt) {
  const T = v.T;
  fwd(v.yaw, F); R.set(-F.z, 0, F.x);
  const hb = T.wheelbase / 2, ht = T.track / 2, maxY = v.pos.y + 1.0;
  const fl = gAt(v.pos.x + F.x * hb - R.x * ht, v.pos.z + F.z * hb - R.z * ht, maxY);
  const fr = gAt(v.pos.x + F.x * hb + R.x * ht, v.pos.z + F.z * hb + R.z * ht, maxY);
  const bl = gAt(v.pos.x - F.x * hb - R.x * ht, v.pos.z - F.z * hb - R.z * ht, maxY);
  const br = gAt(v.pos.x - F.x * hb + R.x * ht, v.pos.z - F.z * hb + R.z * ht, maxY);
  let ground = (fl + fr + bl + br) / 4, pitch = Math.atan2((fl + fr) - (bl + br), 2 * T.wheelbase), roll = Math.atan2((fr + br) - (fl + bl), 2 * T.track);
  if (v.type === 'boat') {
    v.bob += dt;
    const water = WATER_Y + 0.05 + Math.sin(v.bob * 2.1) * 0.06;
    v.afloat = height(v.pos.x, v.pos.z) < WATER_Y - 0.45;
    ground += 0.38; // the hull's keel sits on the ground
    if (ground < water) { ground = water; pitch = Math.sin(v.bob * 1.7) * 0.025 + Math.min(0.12, Math.max(0, v.speed) * 0.004); roll = Math.sin(v.bob * 1.3) * 0.03 - v.steer * Math.min(1, Math.abs(v.speed) / 15) * 0.1; }
  } else {
    v.wet = height(v.pos.x, v.pos.z) < WATER_Y - 0.8;
  }
  return { ground, pitch, roll, front: (fl + fr) / 2, back: (bl + br) / 2 };
}

function collide(v) {
  // Circles along the body against walls, floors' edges, props and other vehicles.
  fwd(v.yaw, F);
  let hit = null, depth = 0;
  push.set(0, 0, 0);
  const y0 = v.pos.y + 0.45, y1 = v.pos.y + 1.7, r = v.T.r;
  for (const off of v.T.circles) {
    const cx = v.pos.x - F.x * off, cz = v.pos.z - F.z * off;
    nearby(cx, cz, r + 1, (o) => {
      if (o.kind === 'piece') {
        if (o.type !== 'wall' && o.type !== 'floor') return; // ramps are driven on
        for (const b of boxesOf(o)) {
          if (y1 <= b.y0 || y0 >= b.y1) continue;
          // Floors you can drive onto (top within step reach) don't block.
          if (o.type === 'floor' && b.y1 < v.pos.y + 0.6) continue;
          const px = Math.max(b.x0, Math.min(cx, b.x1)), pz = Math.max(b.z0, Math.min(cz, b.z1));
          const dx = cx - px, dz = cz - pz, d = Math.hypot(dx, dz);
          if (d >= r) continue;
          const pen = r - d;
          if (d > 1e-4) push.x += dx / d * pen, push.z += dz / d * pen; else push.addScaledVector(F, -pen);
          if (pen > depth) { depth = pen; hit = o; }
        }
      } else {
        if (y0 > o.y + o.h || y1 < o.y) return;
        const dx = cx - o.x, dz = cz - o.z, d = Math.hypot(dx, dz), m = r + o.r * 0.8;
        if (d >= m) return;
        const pen = m - d;
        push.x += (d > 1e-4 ? dx / d : -F.x) * pen; push.z += (d > 1e-4 ? dz / d : -F.z) * pen;
        if (pen > depth) { depth = pen; hit = o; }
      }
    });
    for (const w of vehicles) {
      if (w === v) continue;
      for (const o2 of w.T.circles) {
        fwd(w.yaw, tmp);
        const ox = w.pos.x - tmp.x * o2, oz = w.pos.z - tmp.z * o2, dx = cx - ox, dz = cz - oz, d = Math.hypot(dx, dz), m = r + w.T.r;
        if (d >= m || Math.abs(w.pos.y - v.pos.y) > 2) continue;
        const pen = (m - d) * 0.5;
        push.x += (d > 1e-4 ? dx / d : 1) * pen; push.z += (d > 1e-4 ? dz / d : 0) * pen;
        // Shunt the other one too.
        w.pos.x -= (d > 1e-4 ? dx / d : 1) * pen * 0.5; w.pos.z -= (d > 1e-4 ? dz / d : 0) * pen * 0.5;
        if (pen > depth) { depth = pen; hit = w; }
        w.awake = 0.5;
      }
    }
  }
  if (!hit) return;
  v.pos.x += push.x; v.pos.z += push.z;
  const n = push.normalize(), into = v.vel.dot(n);
  if (into >= 0) return;
  const impact = -into;
  // Knock the velocity off the surface, with a little bounce.
  v.vel.addScaledVector(n, -into * 1.25);
  if (impact > 7 && !(v.hitCd.get(hit) > G.time)) {
    v.hitCd.set(hit, G.time + 0.4);
    const dmg = impact * impact * 0.55;
    if (hit.seats) { damageVehicle(hit, dmg * 0.6, v.seats[0]); }
    else if (hit.kind === 'piece') { damagePiece(hit, dmg * 2.2); burst(pieceCenter(hit), 0xd8a868, 8, 3, 2); }
    else damageProp(hit, dmg * 1.6);
    damageVehicle(v, dmg * 0.35, null);
    if (G.player && v.pos.distanceTo(G.player.pos) < 60) sfx.crash?.(Math.min(1, impact / 25));
  }
}

// Run people over: damage scales with speed; they get thrown aside.
function runOver(v) {
  const sp = v.vel.length();
  fwd(v.yaw, F); R.set(-F.z, 0, F.x);
  const driver = v.seats[0];
  for (const a of G.actors) {
    if (!a.alive || a.vehicle || a.state === 'bus' || a.state === 'sky') continue;
    const dx = a.pos.x - v.pos.x, dz = a.pos.z - v.pos.z;
    if (dx * dx + dz * dz > 16 || Math.abs(a.pos.y - v.pos.y) > 1.8) continue;
    const lz = dx * F.x + dz * F.z, lx = dx * R.x + dz * R.z;
    const hl = 2.15 + 0.35, hw = 1.0 + 0.35;
    if (Math.abs(lz) > hl || Math.abs(lx) > hw) continue;
    // Out of the way, sideways.
    const out = hw - Math.abs(lx) + 0.05, s = lx >= 0 ? 1 : -1;
    a.pos.x += R.x * out * s; a.pos.z += R.z * out * s;
    if (sp > 6 && !(v.hitCd.get(a) > G.time) && !(driver && sameTeam(driver, a))) {
      v.hitCd.set(a, G.time + 0.8);
      a.vel.x += v.vel.x * 0.6 + R.x * s * 4; a.vel.z += v.vel.z * 0.6 + R.z * s * 4; a.vel.y = Math.min(9, sp * 0.3);
      a.grounded = false;
      G.damage?.(a, Math.min(95, sp * 2.6), driver || null, false, 'vehicle');
      burst(tmp.set(a.pos.x, a.pos.y + 1, a.pos.z), 0xffffff, 6, 3, 2);
    }
  }
}

export function damageVehicle(v, dmg, from) {
  if (v.dead || dmg <= 0) return;
  v.hp -= dmg;
  v.lastHitBy = from || v.lastHitBy;
  if (v.hp <= 0) {
    v.dead = true; v.hp = 0; v.wreckT = 0;
    for (const a of v.seats) if (a) exitVehicle(a, true);
    G.explode?.(tmp.set(v.pos.x, v.pos.y + 1, v.pos.z), from || null, 70, 6);
    v.color.multiplyScalar(0.25);
  }
}

function drive(v, dt) {
  const T = v.T, inp = v.input, boat = v.type === 'boat';
  const hasDriver = !!v.seats[0] && !v.dead;
  const t = hasDriver ? inp.t : 0, s = hasDriver ? inp.s : 0, hb = hasDriver && inp.hb;
  fwd(v.yaw, F); R.set(-F.z, 0, F.x);
  // Speed along the nose.
  let sp = v.vel.dot(F);
  const onLand = boat && !v.afloat, flooded = !boat && v.wet;
  const maxF = onLand ? T.landMax : flooded ? 3 : T.maxF, maxR = onLand ? 3 : T.maxR;
  if (v.grounded || boat) {
    if (t > 0) sp += (sp < 0 ? T.brake : T.accel * (1 - Math.max(0, sp) / maxF * 0.55)) * t * dt;
    else if (t < 0) sp += (sp > 0.5 ? -T.brake : -T.accel * 0.6) * -t * dt;
    else sp -= Math.sign(sp) * Math.min(Math.abs(sp), (boat ? 3 : 4.5) * dt); // rolling resistance
    if (hb) sp -= Math.sign(sp) * Math.min(Math.abs(sp), 9 * dt);
    sp = Math.max(-maxR, Math.min(maxF * (onLand || flooded ? 1 : 1.02), sp));
    if (onLand || flooded) sp -= sp * Math.min(1, 2.5 * dt);
    // Steering: tighter at low speed, never on the spot.
    v.steer += (s - v.steer) * Math.min(1, dt * 7);
    const turnAmt = Math.min(1, Math.abs(sp) / 5) * (1 - Math.min(1, Math.abs(sp) / 45) * 0.45);
    v.yaw -= v.steer * T.steer * turnAmt * Math.sign(sp || 1) * dt * (hb ? 1.35 : 1);
    fwd(v.yaw, F); R.set(-F.z, 0, F.x);
    // Tyres (or hull) pull the velocity toward the nose; the handbrake lets it slide.
    const grip = hb ? T.drift : T.grip;
    const side = v.vel.dot(R);
    v.vel.copy(F).multiplyScalar(sp).addScaledVector(R, side * Math.max(0, 1 - grip * dt));
  }
  v.vel.y = 0;
  v.speed = sp;
}

export function updateVehicles(dt) {
  for (const v of vehicles) {
    // Drivers who got knocked or eliminated fall out.
    for (let i = 0; i < v.seats.length; i++) { const a = v.seats[i]; if (a && (!a.alive || a.down || a.vehicle !== v)) exitVehicle(a, true); }
    if (v.dead) { v.wreckT += dt; if (v.wreckT < 4 && Math.random() < dt * 8) burst(tmp.set(v.pos.x, v.pos.y + 1.5, v.pos.z), 0x333333, 2, 1.5, 3); }
    if (v.awake > 0) v.awake -= dt;
    const moving = v.vel.lengthSq() > 0.01 || !v.grounded || v.seats[0] || v.type === 'boat' || v.awake > 0;
    if (!moving) continue;
    drive(v, dt);
    const prevY = v.pos.y;
    v.pos.x += v.vel.x * dt; v.pos.z += v.vel.z * dt;
    collide(v);
    // Keep on the island.
    const r = Math.hypot(v.pos.x, v.pos.z);
    if (r > ISLAND_R + 140) { v.pos.x *= (ISLAND_R + 140) / r; v.pos.z *= (ISLAND_R + 140) / r; v.vel.multiplyScalar(0.5); }
    const st = settle(v, dt);
    // A wall of terrain ahead (cliff) stops a truck like a wall.
    // Deep water stops a truck at the edge (and a boat can't haul itself up one).
    const fv = v.vel.dot(F), deep = WATER_Y - 1.1;
    const cliff = (v.type === 'car' || !v.afloat) && (fv > 0 ? st.front - st.back > 2.2 : st.back - st.front > 2.2);
    const drown = v.type === 'car' && (fv > 0 ? st.front < deep && st.front < st.back : st.back < deep && st.back < st.front);
    if ((cliff || drown) && Math.abs(fv) > 0.05) {
      v.pos.x -= v.vel.x * dt; v.pos.z -= v.vel.z * dt; v.vel.multiplyScalar(-0.15);
      Object.assign(st, settle(v, 0));
    }
    // Gravity along slopes (trucks roll back down hills).
    if (v.type === 'car' && v.grounded) {
      const slope = (st.front - st.back) / v.T.wheelbase;
      fwd(v.yaw, F); v.vel.addScaledVector(F, -9.8 * slope / Math.sqrt(1 + slope * slope) * dt);
    }
    if (v.pos.y > st.ground + 0.08 && v.type === 'car') {
      // Airborne: fly on, nose dipping a little.
      v.vy -= GRAV * dt; v.pos.y += v.vy * dt; v.grounded = false;
      v.pitch += (Math.max(-0.5, v.pitch - 0.25) - v.pitch) * Math.min(1, dt * 0.8);
      if (v.pos.y <= st.ground) {
        if (v.vy < -14) damageVehicle(v, (-v.vy - 14) * 12, null);
        v.pos.y = st.ground; v.vy = 0; v.grounded = true;
      }
    } else {
      // On the ground: follow it, and keep the climb rate so ramps launch you.
      const ny = st.ground;
      v.vy = v.grounded && dt > 0 ? Math.max(-20, Math.min(20, (ny - prevY) / dt)) : 0;
      v.pos.y = ny; v.grounded = true;
      v.pitch += (st.pitch - v.pitch) * Math.min(1, dt * 12); v.roll += (st.roll - v.roll) * Math.min(1, dt * 12);
    }
    v.spin -= v.vel.dot(F) * dt / (v.T.wheelR || 0.4);
    if (v.vel.lengthSq() > 9) runOver(v);
    // Spray behind a fast boat.
    if (v.type === 'boat' && v.afloat && Math.abs(v.speed) > 8 && Math.random() < dt * 30) {
      burst(tmp.set(v.pos.x - F.x * 2.2 + (Math.random() - 0.5) * 1.4, WATER_Y + 0.2, v.pos.z - F.z * 2.2 + (Math.random() - 0.5) * 1.4), 0xe8f6ff, 2, 1.2, 2.5);
    }
    // Riders move with it.
    for (let i = 0; i < v.seats.length; i++) if (v.seats[i]) seatActor(v, i, v.seats[i]);
  }
  // Engine note for the vehicle you're in.
  const pv = G.player?.vehicle;
  sfx.engine?.(pv && !pv.dead ? { k: Math.min(1, Math.abs(pv.speed) / pv.T.maxF), boat: pv.type === 'boat', gas: Math.abs(pv.input.t) } : null);
}

// ---------- seats ----------
const seatM = new THREE.Matrix4(), seatV = new THREE.Vector3(), eul = new THREE.Euler(0, 0, 0, 'YXZ');
function seatActor(v, i, a) {
  const [sx, sz] = v.T.seats[i];
  eul.set(v.pitch, v.yaw, v.roll); seatM.makeRotationFromEuler(eul);
  seatV.set(sx, v.T.seatY, sz).applyMatrix4(seatM);
  a.pos.set(v.pos.x + seatV.x, v.pos.y + seatV.y, v.pos.z + seatV.z);
  a.vel.copy(v.vel); a.grounded = true; a.moving = 0; a.state = 'ground';
  if (!a.isPlayer) a.yaw = v.yaw;
}

export function vehicleNear(a, r = 3.4) {
  let best = null, bd = r;
  for (const v of vehicles) {
    if (v.dead || v.seats[0]) continue;
    fwd(v.yaw, F); R.set(-F.z, 0, F.x);
    const dx = a.pos.x - v.pos.x, dz = a.pos.z - v.pos.z;
    // Distance to the body's outline rather than its centre.
    const lz = Math.max(0, Math.abs(dx * F.x + dz * F.z) - 2.0), lx = Math.max(0, Math.abs(dx * R.x + dz * R.z) - 0.95);
    const d = Math.hypot(lz, lx);
    if (d < bd - 1.6 && Math.abs(a.pos.y - v.pos.y) < 2.2) { bd = d + 1.6; best = v; }
  }
  return best;
}

export function enterVehicle(a, v, seat = 0) {
  if (v.dead || v.seats[seat] || a.vehicle) return false;
  v.seats[seat] = a; a.vehicle = v; a.seat = seat;
  a.heal = null; a.reloadT = 0; a.ads = false; a.emoteT = 0;
  seatActor(v, seat, a);
  // Teammate bots close by pile in as passengers.
  if (a.isPlayer && seat === 0) {
    for (const m of G.actors) {
      if (!m.mate || !m.alive || m.down || m.vehicle || m.state !== 'ground' || m.pos.distanceTo(a.pos) > 16) continue;
      const s = [1, 2, 3].find((k) => !v.seats[k]);
      if (s === undefined) break;
      v.seats[s] = m; m.vehicle = m.ai ? v : v; m.seat = s; seatActor(v, s, m);
    }
  }
  return true;
}

export function exitVehicle(a, forced = false) {
  const v = a.vehicle;
  if (!v) return;
  if (v.seats[a.seat] === a) v.seats[a.seat] = null;
  a.vehicle = null;
  // Step out on your side, clear of the body.
  fwd(v.yaw, F); R.set(-F.z, 0, F.x);
  const [sx, sz] = v.T.seats[a.seat] || [0, 0];
  const side = sx < 0 ? -1 : 1;
  for (const out of [1.9, 2.6, 3.4]) {
    const x = v.pos.x + R.x * side * out - F.x * sz, z = v.pos.z + R.z * side * out - F.z * sz;
    let blocked = false;
    nearby(x, z, 0.6, (o) => { if (o.kind === 'piece' && o.type === 'wall' && o.box.y1 > v.pos.y + 0.3 && o.box.y0 < v.pos.y + 1.8) blocked = true; });
    if (!blocked || out === 3.4) { a.pos.set(x, Math.max(v.pos.y + 0.4, height(x, z)), z); break; }
  }
  a.vel.set(v.vel.x * 0.5, 2, v.vel.z * 0.5); a.grounded = false; a.state = a.alive ? 'ground' : a.state;
  // The driver leaving takes the passengers too.
  if (a.isPlayer && !forced) for (const m of v.seats) if (m && !m.isPlayer) exitVehicle(m, true);
  if (a.isPlayer && v.seats.every((s) => !s)) v.input.t = v.input.s = 0;
}

// ---------- drawing ----------
const M = new THREE.Matrix4(), W = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
const wheelE = new THREE.Euler(0, 0, 0, 'YXZ');
export function drawVehicles() {
  if (!meshes) return;
  let nc = 0, nb = 0, nw = 0;
  for (const v of vehicles) {
    eul.set(v.pitch, v.yaw, v.roll);
    q.setFromEuler(eul);
    M.compose(v.pos, q, one);
    if (v.type === 'car') {
      meshes.carPaint.setMatrixAt(nc, M); meshes.carTrim.setMatrixAt(nc, M);
      meshes.carPaint.setColorAt(nc, v.color);
      meshes.carTrim.setColorAt(nc, v.dead ? tmpC.setRGB(0.3, 0.3, 0.3) : tmpC.setRGB(1, 1, 1));
      for (const [x, z, front] of [[-0.92, -1.35, 1], [0.92, -1.35, 1], [-0.92, 1.35, 0], [0.92, 1.35, 0]]) {
        wheelE.set(v.dead ? 0 : v.spin, front ? -v.steer * 0.5 : 0, 0);
        W.makeRotationFromEuler(wheelE).setPosition(x, 0.46, z);
        meshes.wheel.setMatrixAt(nw, W.premultiply(M));
        meshes.wheel.setColorAt(nw++, v.dead ? tmpC.setRGB(0.4, 0.4, 0.4) : tmpC.setRGB(1, 1, 1));
      }
      nc++;
    } else {
      meshes.boatPaint.setMatrixAt(nb, M); meshes.boatTrim.setMatrixAt(nb, M);
      meshes.boatPaint.setColorAt(nb, v.color);
      meshes.boatTrim.setColorAt(nb, v.dead ? tmpC.setRGB(0.3, 0.3, 0.3) : tmpC.setRGB(1, 1, 1));
      nb++;
    }
  }
  const set = (m, n) => { m.count = n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; };
  set(meshes.carPaint, nc); set(meshes.carTrim, nc); set(meshes.wheel, nw); set(meshes.boatPaint, nb); set(meshes.boatTrim, nb);
}
const tmpC = new THREE.Color();

// ---------- bullets ----------
// Ray against vehicle bodies (an oriented box each). Returns { t, vehicle }.
const ro = new THREE.Vector3(), rd = new THREE.Vector3(), inv = new THREE.Matrix4();
export function rayVehicles(o, d, max, skipV = null) {
  let best = null, bt = max;
  for (const v of vehicles) {
    if (v === skipV) continue;
    const dx = v.pos.x - o.x, dz = v.pos.z - o.z, along = dx * d.x + dz * d.z;
    if (along < -4 || along > bt + 4 || dx * dx + dz * dz - along * along > 16) continue;
    eul.set(v.pitch, v.yaw, v.roll); q.setFromEuler(eul); M.compose(v.pos, q, one); inv.copy(M).invert();
    ro.copy(o).applyMatrix4(inv); rd.copy(d).transformDirection(inv);
    const hx = 1.0, y0 = v.type === 'car' ? 0.1 : -0.4, y1 = v.type === 'car' ? 1.95 : 0.6, hz = v.type === 'car' ? 2.15 : 2.4;
    let t0 = 0, t1 = bt;
    for (const [oa, da, lo, hi] of [[ro.x, rd.x, -hx, hx], [ro.y, rd.y, y0, y1], [ro.z, rd.z, -hz, hz]]) {
      if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) { t0 = Infinity; break; } continue; }
      let a = (lo - oa) / da, b = (hi - oa) / da;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) { t0 = Infinity; break; }
    }
    if (t0 < bt) { bt = t0; best = { t: t0, vehicle: v }; }
  }
  return best;
}

// ---------- map icons ----------
export function vehicleMarks(g, sx, sz, k) {
  for (const v of vehicles) {
    if (v.dead) continue;
    g.save(); g.translate(sx(v.pos.x), sz(v.pos.z)); g.rotate(-v.yaw);
    g.fillStyle = v.type === 'boat' ? '#7fd4ff' : '#ffe08a'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1;
    g.fillRect(-2.2 * k, -4 * k, 4.4 * k, 8 * k); g.strokeRect(-2.2 * k, -4 * k, 4.4 * k, 8 * k);
    g.restore();
  }
}

// ---------- people on foot ----------
// Walkers can't pass through a vehicle's body: push them out of its box.
export function pushOutOfVehicles(a, rad) {
  for (const v of vehicles) {
    const dx = a.pos.x - v.pos.x, dz = a.pos.z - v.pos.z;
    if (dx * dx + dz * dz > 25) continue;
    const top = v.pos.y + (v.type === 'car' ? 1.9 : 0.6);
    if (a.pos.y > top - 0.3 || a.pos.y + 1.6 < v.pos.y) continue;
    fwd(v.yaw, F); R.set(-F.z, 0, F.x);
    const lz = dx * F.x + dz * F.z, lx = dx * R.x + dz * R.z;
    const hl = (v.type === 'car' ? 2.15 : 2.3) + rad, hw = 1.0 + rad;
    if (Math.abs(lz) >= hl || Math.abs(lx) >= hw) continue;
    // Out through the nearest side.
    const ox = hw - Math.abs(lx), oz = hl - Math.abs(lz);
    if (ox < oz) { const s = lx >= 0 ? 1 : -1; a.pos.x += R.x * ox * s; a.pos.z += R.z * ox * s; }
    else { const s = lz >= 0 ? 1 : -1; a.pos.x += F.x * oz * s; a.pos.z += F.z * oz * s; }
  }
}

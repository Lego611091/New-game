// Thrown and placed items: grenades that bounce and blow up, and campfires
// that slowly heal everyone standing near them.
import * as THREE from 'three';
import { CONSUMABLES } from './config.js';
import { G } from './state.js';
import { castRay, explode, damageActor } from './combat.js';
import { groundAt } from './entities/actor.js';
import { height } from './world/terrain.js';
import { burst } from './fx.js';
import { sfx } from './audio.js';

const GRAV = 25, GREN_SPEED = 24;
const grenades = [], fires = [], traps = [];
const v = new THREE.Vector3(), d = new THREE.Vector3();
let grenGeo, grenMat, logGeo, logMat, flameGeo, flameMat, emberMat, plateGeo, plateMat, spikeGeo, spikeMat;

function ensureAssets() {
  if (grenGeo) return;
  grenGeo = new THREE.SphereGeometry(0.16, 10, 8);
  grenMat = new THREE.MeshLambertMaterial({ color: 0x3f5f2f });
  logGeo = new THREE.CylinderGeometry(0.1, 0.12, 1.1, 6).rotateZ(Math.PI / 2);
  logMat = new THREE.MeshLambertMaterial({ color: 0x6b4426 });
  flameGeo = new THREE.ConeGeometry(0.32, 0.9, 7).translate(0, 0.45, 0);
  flameMat = new THREE.MeshBasicMaterial({ color: 0xffa23a, transparent: true, opacity: 0.9, toneMapped: false });
  emberMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, toneMapped: false });
  plateGeo = new THREE.BoxGeometry(2.2, 0.08, 2.2);
  plateMat = new THREE.MeshLambertMaterial({ color: 0x4a4f57 });
  spikeGeo = new THREE.ConeGeometry(0.09, 0.6, 6).translate(0, 0.3, 0);
  spikeMat = new THREE.MeshLambertMaterial({ color: 0xc9d1da });
}

export const isThrowable = (it) => it && it.kind === 'cons' && !!CONSUMABLES[it.c].throw;

function consume(a) {
  const it = a.item;
  it.n--;
  if (it.n <= 0) { a.slots[a.sel - 1] = null; a.sel = 0; }
}

// Uses the selected throwable. dir: unit aim direction; for grenades it is
// the launch direction.
export function useThrowable(a, origin, dir, speed = GREN_SPEED) {
  if (a.down) return;
  const it = a.item;
  if (!isThrowable(it) || a.fireCd > 0 || a.swapCd > 0) return false;
  ensureAssets();
  const kind = CONSUMABLES[it.c].throw;
  if (kind === 'grenade') {
    const m = new THREE.Mesh(grenGeo, grenMat);
    m.castShadow = true;
    G.scene.add(m);
    const g = { pos: origin.clone(), vel: dir.clone().multiplyScalar(speed), fuse: 2.2, owner: a, mesh: m };
    g.vel.y += 3;
    grenades.push(g);
    a.fireCd = 0.8;
    if (a.isPlayer) sfx.pickaxe();
  } else if (kind === 'trap') {
    const x = a.pos.x - Math.sin(a.yaw) * 2.2, z = a.pos.z - Math.cos(a.yaw) * 2.2;
    const y = groundAt(x, z, a.pos.y + 1.2);
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(plateGeo, plateMat));
    const spikes = new THREE.Group();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const sp = new THREE.Mesh(spikeGeo, spikeMat); sp.position.set(i * 0.65, 0, j * 0.65); spikes.add(sp); }
    spikes.scale.y = 0.05;
    grp.add(spikes);
    grp.position.set(x, y + 0.04, z);
    G.scene.add(grp);
    traps.push({ pos: new THREE.Vector3(x, y, z), owner: a, grp, spikes, fired: 0 });
    a.fireCd = 0.5;
  } else if (kind === 'campfire') {
    const x = a.pos.x - Math.sin(a.yaw) * 1.6, z = a.pos.z - Math.cos(a.yaw) * 1.6;
    const y = Math.max(a.pos.y, height(x, z));
    const grp = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const l = new THREE.Mesh(logGeo, logMat);
      l.rotation.y = k * Math.PI / 4; l.position.y = 0.12 + (k % 2) * 0.1; l.castShadow = true;
      grp.add(l);
    }
    const flame = new THREE.Mesh(flameGeo, flameMat);
    const inner = new THREE.Mesh(flameGeo, emberMat);
    inner.scale.setScalar(0.55);
    grp.add(flame, inner);
    grp.position.set(x, y, z);
    G.scene.add(grp);
    fires.push({ pos: new THREE.Vector3(x, y, z), t: 25, grp, flame, inner });
    a.fireCd = 0.6;
    if (a.isPlayer) G.onToast('Campfire lit: stand close to heal', 'loot');
  }
  consume(a);
  return true;
}

export function updateThrowables(dt) {
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    g.fuse -= dt;
    g.vel.y -= GRAV * dt;
    const step = g.vel.length() * dt;
    if (step > 0) {
      d.copy(g.vel).normalize();
      const hit = castRay(g.pos, d, step + 0.16, g.owner);
      if (hit.t < step + 0.16 && hit.actor) g.fuse = 0;
      else if (hit.t < step + 0.16) {
        // Bounce off whatever we hit, losing most of the energy.
        const o = hit.obj;
        const n = hit.ground || (o && o.type && o.type !== 'wall') ? v.set(0, 1, 0)
          : Math.abs(d.x) > Math.abs(d.z) ? v.set(-Math.sign(d.x), 0, 0) : v.set(0, 0, -Math.sign(d.z));
        g.vel.reflect(n).multiplyScalar(0.4);
        g.pos.copy(hit.point).addScaledVector(n, 0.18);
      } else g.pos.addScaledVector(g.vel, dt);
    }
    const gy = height(g.pos.x, g.pos.z) + 0.16;
    if (g.pos.y < gy) { g.pos.y = gy; g.vel.y = Math.abs(g.vel.y) * 0.35; g.vel.x *= 0.6; g.vel.z *= 0.6; }
    g.mesh.position.copy(g.pos);
    g.mesh.rotation.x += dt * 8;
    if (g.fuse <= 0) {
      explode(g.pos, g.owner, 75, 4.5);
      G.scene.remove(g.mesh);
      grenades.splice(i, 1);
    }
  }
  for (let i = traps.length - 1; i >= 0; i--) {
    const t = traps[i];
    if (t.fired) {
      t.fired += dt;
      t.spikes.scale.y = Math.min(1, t.fired * 12);
      if (t.fired > 1.2) { G.scene.remove(t.grp); traps.splice(i, 1); }
      continue;
    }
    for (const a of G.actors) {
      if (!a.alive || a.state !== 'ground' || a === t.owner) continue;
      if (Math.abs(a.pos.x - t.pos.x) < 1.2 && Math.abs(a.pos.z - t.pos.z) < 1.2 && Math.abs(a.pos.y - t.pos.y) < 1.2) {
        t.fired = 0.001;
        damageActor(a, 125, t.owner, false, 'trap');
        if (a.isPlayer || t.owner.isPlayer) sfx.hit(true);
        break;
      }
    }
  }
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i];
    f.t -= dt;
    const fl = 0.85 + Math.sin(G.time * 17 + i) * 0.1 + Math.sin(G.time * 31) * 0.06;
    f.flame.scale.set(fl, fl * (0.9 + Math.sin(G.time * 13) * 0.15), fl);
    if (Math.random() < dt * 14) burst(v.copy(f.pos).setY(f.pos.y + 0.6), Math.random() < 0.5 ? 0xffb347 : 0xff6a2a, 1, 0.6, 2.2);
    for (const a of G.actors) {
      if (!a.alive || a.state !== 'ground') continue;
      if (a.pos.distanceToSquared(f.pos) < 4.5 * 4.5 && a.hp < 100) a.hp = Math.min(100, a.hp + 2 * dt);
    }
    if (f.t <= 0) { G.scene.remove(f.grp); fires.splice(i, 1); }
  }
}

export function clearThrowables() {
  for (const g of grenades) G.scene.remove(g.mesh);
  for (const f of fires) G.scene.remove(f.grp);
  for (const t of traps) G.scene.remove(t.grp);
  grenades.length = 0; fires.length = 0; traps.length = 0;
}

// Launch direction for a lob that lands about `dist` away.
export function lobDir(from, to, out) {
  const dx = to.x - from.x, dz = to.z - from.z, dist = Math.hypot(dx, dz) || 1;
  const s = Math.min(1, (dist * GRAV) / (GREN_SPEED * GREN_SPEED));
  const ang = Math.asin(s) / 2 - 0.05;
  out.set((dx / dist) * Math.cos(ang), Math.sin(ang), (dz / dist) * Math.cos(ang));
  return out;
}

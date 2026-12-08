// The drop blimp: crosses the island on a random line; everyone jumps from it.
import * as THREE from 'three';
import { BUS_TIME, BUS_HEIGHT, ISLAND_R, QUICK_SCALE } from './config.js';
import { G } from './state.js';

let mesh;

export function initBus(scene) {
  mesh = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }));
  body.scale.set(26, 8, 8);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(8.1, 8.1, 3, 24, 1, true), new THREE.MeshLambertMaterial({ color: 0x2f80ed, side: THREE.DoubleSide }));
  stripe.rotation.z = Math.PI / 2;
  const gondola = new THREE.Mesh(new THREE.BoxGeometry(10, 3, 4), new THREE.MeshLambertMaterial({ color: 0x334455 }));
  gondola.position.y = -9;
  const fin = new THREE.Mesh(new THREE.BoxGeometry(6, 9, 0.6), new THREE.MeshLambertMaterial({ color: 0x2f80ed }));
  fin.position.set(-23, 3, 0);
  const fin2 = fin.clone(); fin2.rotation.x = Math.PI / 2;
  mesh.add(body, stripe, gondola, fin, fin2);
  mesh.visible = false;
  scene.add(mesh);
}

export function resetBus() {
  const a = Math.random() * Math.PI * 2;
  const off = (Math.random() - 0.5) * ISLAND_R * 0.6;
  const dx = Math.cos(a), dz = Math.sin(a), nx = -dz, nz = dx;
  const L = ISLAND_R + 120;
  const time = BUS_TIME * (G.quick ? 0.7 : 1);
  G.bus = {
    from: new THREE.Vector3(-dx * L + nx * off, BUS_HEIGHT, -dz * L + nz * off),
    to: new THREE.Vector3(dx * L + nx * off, BUS_HEIGHT, dz * L + nz * off),
    t: 0, time, pos: new THREE.Vector3(), done: false, yaw: Math.atan2(-dx, -dz),
  };
  void QUICK_SCALE;
  G.bus.pos.copy(G.bus.from);
  mesh.visible = true;
}

export function updateBus(dt) {
  const b = G.bus;
  if (b.done) return;
  b.t += dt;
  const f = Math.min(1, b.t / b.time);
  b.pos.lerpVectors(b.from, b.to, f);
  mesh.position.copy(b.pos);
  mesh.rotation.y = Math.atan2(-(b.to.z - b.from.z), b.to.x - b.from.x);
  if (f >= 1) { b.done = true; mesh.visible = false; }
}

// Fraction of the route travelled for a point projected onto the line.
export function routeT(x, z) {
  const b = G.bus;
  const dx = b.to.x - b.from.x, dz = b.to.z - b.from.z;
  return ((x - b.from.x) * dx + (z - b.from.z) * dz) / (dx * dx + dz * dz);
}

export function jumpFromBus(a) {
  if (a.state !== 'bus') return;
  a.state = 'sky';
  a.pos.copy(G.bus.pos);
  a.pos.y -= 10;
  a.vel.set(0, 0, 0);
  a.yaw = G.bus.yaw;
}

export function hideBus() { if (mesh) mesh.visible = false; }

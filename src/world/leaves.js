// Autumn leaves drifting down around the camera in the grassy parts of the
// island. One Points draw call; positions wrap inside a box that follows
// the camera, so it costs the same anywhere.
import * as THREE from 'three';
import { biome } from './pois.js';
import { height } from './terrain.js';

const N = 220, BOX = 44;
let pts = null, vel = null, mix = 0, enabled = true;
export function setLeaves(on) { enabled = on; }

export function initLeaves(scene) {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath(); g.ellipse(16, 16, 13, 7, 0.6, 0, 7); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(6, 23); g.lineTo(26, 9); g.stroke();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  vel = new Float32Array(N * 2);
  const pal = [0xe2552a, 0xef8a2a, 0xf2b23a, 0xcf3b2b, 0xf4c84a].map((h) => new THREE.Color(h));
  for (let i = 0; i < N; i++) {
    pos.set([(Math.random() - 0.5) * BOX, Math.random() * 22, (Math.random() - 0.5) * BOX], i * 3);
    const p = pal[i % pal.length]; col.set([p.r, p.g, p.b], i * 3);
    vel[i * 2] = 0.6 + Math.random() * 0.8; vel[i * 2 + 1] = Math.random() * 6.28;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.32, map: tex, vertexColors: true, transparent: true, alphaTest: 0.4, depthWrite: false, opacity: 0 });
  pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return pts;
}

export function updateLeaves(cam, dt, t) {
  if (!pts) return;
  // Only where autumn woods grow: grassland, below the snow, near the ground.
  const ground = height(cam.position.x, cam.position.z);
  const want = enabled && biome(cam.position.x, cam.position.z) === 'grass' && ground < 24 && cam.position.y - ground < 40 &&
    Math.sin(cam.position.x * 0.0065 + 1) * Math.cos(cam.position.z * 0.0055 - 0.7) > -0.15 ? 1 : 0;
  mix += (want - mix) * Math.min(1, dt * 0.8);
  pts.material.opacity = mix;
  pts.visible = mix > 0.02;
  if (!pts.visible) return;
  const p = pts.geometry.attributes.position, a = p.array;
  const ox = cam.position.x, oz = cam.position.z, oy = ground;
  for (let i = 0; i < N; i++) {
    const k = i * 3, ph = vel[i * 2 + 1];
    a[k + 1] -= vel[i * 2] * dt;
    a[k] += (Math.sin(t * 1.4 + ph) * 0.9 + 0.5) * dt;
    a[k + 2] += Math.cos(t * 1.1 + ph * 1.3) * 0.7 * dt;
    // Wrap into the box around the camera.
    let dx = a[k] - ox, dz = a[k + 2] - oz;
    if (dx > BOX / 2) a[k] -= BOX; else if (dx < -BOX / 2) a[k] += BOX;
    if (dz > BOX / 2) a[k + 2] -= BOX; else if (dz < -BOX / 2) a[k + 2] += BOX;
    if (a[k + 1] < oy - 1 || a[k + 1] > oy + 30) a[k + 1] = oy + 14 + Math.random() * 10;
  }
  p.needsUpdate = true;
}

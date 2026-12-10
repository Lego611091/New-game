// Swaying grass tufts on a grid that follows the camera. Only drawn nearby,
// so it costs a single instanced draw call.
import * as THREE from 'three';
import { grassAt } from './terrain.js';
import { coveredAt } from './structures.js';

const N = 6000, SP = 0.85;
let R = 34;
export function setGrassRange(r) { R = r; cx = cz = 1e9; }
let mesh, uTime, cx = 1e9, cz = 1e9;
const cache = new Map();
const FLOWERS = [[0.62, 0.36, 0.9], [0.98, 0.78, 0.2], [0.95, 0.95, 0.9], [0.95, 0.45, 0.35]];
const c = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

function tuftGeo() {
  const pos = [], col = [];
  for (let k = 0; k < 6; k++) {
    const a = k * 2.4 + Math.sin(k * 7) * 0.4, r = 0.05 + (k % 3) * 0.05;
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
    const bx = Math.cos(a + 1.57) * 0.035, bz = Math.sin(a + 1.57) * 0.035;
    const h = 0.75 + (k % 4) * 0.12, lean = 0.12 + (k % 2) * 0.1;
    pos.push(ox - bx, 0, oz - bz, ox + bx, 0, oz + bz, ox + Math.cos(a) * lean, h, oz + Math.sin(a) * lean);
    col.push(0.72, 0.72, 0.7, 0.72, 0.72, 0.7, 1.12, 1.14, 1.05);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Light grass as if facing up, so blades don't go dark edge-on.
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

export function initGrass(scene) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  uTime = { value: 0 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 wp = vec3(instanceMatrix[3][0], 0., instanceMatrix[3][2]);
      float sway = sin(uTime * 1.7 + wp.x * 0.21 + wp.z * 0.17) + 0.5 * sin(uTime * 3.1 + wp.x * 0.5);
      transformed.x += sway * 0.09 * position.y;
      transformed.z += sway * 0.05 * position.y;`);
  };
  mesh = new THREE.InstancedMesh(tuftGeo(), mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

const hash = (i, j, s) => { const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };

function cell(i, j) {
  const k = i * 100003 + j;
  let e = cache.get(k);
  if (e !== undefined) return e;
  const x = (i + hash(i, j, 1)) * SP, z = (j + hash(i, j, 2)) * SP;
  const h = grassAt(x, z, c);
  e = h === false || hash(i, j, 3) < 0.25 ? null : { x, z, y: h, r: c.r, g: c.g, b: c.b, s: 0.32 + hash(i, j, 4) * 0.4, rot: hash(i, j, 5) * 6.28 };
  // Wildflower patches: purple, gold and white tufts clustered in drifts.
  if (e && hash(i, j, 6) < 0.09 * Math.max(0, Math.sin(x * 0.05 + 1.3) * Math.sin(z * 0.043 + 0.4) * 2 + 0.25)) {
    const f = FLOWERS[(hash(i, j, 7) * FLOWERS.length) | 0];
    e.r = f[0]; e.g = f[1]; e.b = f[2]; e.s *= 0.8;
  }
  if (cache.size > 60000) cache.clear();
  cache.set(k, e);
  return e;
}

export function updateGrass(pos, t, show) {
  if (!mesh) return;
  uTime.value = t;
  mesh.visible = show && R > 0;
  if (!mesh.visible) return;
  if (Math.hypot(pos.x - cx, pos.z - cz) < 1.2) return;
  cx = pos.x; cz = pos.z;
  let n = 0;
  const i0 = Math.floor((cx - R) / SP), i1 = Math.floor((cx + R) / SP), j0 = Math.floor((cz - R) / SP), j1 = Math.floor((cz + R) / SP);
  for (let i = i0; i <= i1 && n < N; i++) for (let j = j0; j <= j1 && n < N; j++) {
    const e = cell(i, j);
    if (!e) continue;
    const d = Math.hypot(e.x - cx, e.z - cz);
    if (d > R || coveredAt(e.x, e.z)) continue;
    const fade = Math.min(1, (R - d) / 6);
    const s = e.s * fade;
    q.setFromAxisAngle(up, e.rot);
    m.compose(pv.set(e.x, e.y - 0.05, e.z), q, sv.set(s * 1.3, s, s * 1.3));
    mesh.setMatrixAt(n, m);
    mesh.setColorAt(n, c.setRGB(e.r * 1.05, e.g * 1.08, e.b));
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

// The map's ground changes only between matches; forget cached cells then.
export function resetGrass() { cache.clear(); cx = cz = 1e9; }

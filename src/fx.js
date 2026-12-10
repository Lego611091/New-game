// Visual effects: bullet tracers, particles, explosions, floating damage numbers.
import * as THREE from 'three';

let scene, tracerGeo, tracerPos, tracerCol, partGeo, partPos, partCol, camera, numLayer;
const TR = 160, PN = 1500;
const tracers = [], parts = [];
let tri = 0, pi = 0;
const booms = [];
const numbers = [];

export function initFx(sc, cam, layer) {
  scene = sc; camera = cam; numLayer = layer;
  tracerGeo = new THREE.BufferGeometry();
  tracerPos = new Float32Array(TR * 6); tracerCol = new Float32Array(TR * 6);
  tracerGeo.setAttribute('position', new THREE.BufferAttribute(tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
  tracerGeo.setAttribute('color', new THREE.BufferAttribute(tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
  const lines = new THREE.LineSegments(tracerGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  lines.frustumCulled = false;
  scene.add(lines);
  for (let i = 0; i < TR; i++) tracers.push({ life: 0, max: 1, r: 0, g: 0, b: 0 });

  partGeo = new THREE.BufferGeometry();
  partPos = new Float32Array(PN * 3); partCol = new Float32Array(PN * 3);
  partGeo.setAttribute('position', new THREE.BufferAttribute(partPos, 3).setUsage(THREE.DynamicDrawUsage));
  partGeo.setAttribute('color', new THREE.BufferAttribute(partCol, 3).setUsage(THREE.DynamicDrawUsage));
  const pts = new THREE.Points(partGeo, new THREE.PointsMaterial({ size: 0.3, vertexColors: true, sizeAttenuation: true, map: softDot(), transparent: true, alphaTest: 0.05, depthWrite: false }));
  pts.frustumCulled = false;
  scene.add(pts);
  for (let i = 0; i < PN; i++) { parts.push({ life: 0, v: new THREE.Vector3(), c: new THREE.Color() }); partPos[i * 3 + 1] = -999; }
}

function softDot() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
let dotTex = null;
const flashes = [];
// A brief star of light at a gun's barrel.
export function muzzle(p, big = false) {
  if (!dotTex) dotTex = softDot();
  let f = flashes.find((x) => x.t <= 0);
  if (!f) {
    if (flashes.length >= 24) return;
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTex, color: 0xffc860, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    scene.add(m);
    f = { m, t: 0 };
    flashes.push(f);
  }
  f.t = 0.06; f.m.visible = true;
  f.m.position.copy(p);
  const s = (big ? 1.3 : 0.42) * (0.8 + Math.random() * 0.4);
  f.m.scale.set(s, s, s);
  f.m.material.rotation = Math.random() * 6.28;
}

const tmpC = new THREE.Color();
export function tracer(a, b, color = 0xfff0a0, life = 0.07) {
  const t = tracers[tri]; const i = tri; tri = (tri + 1) % TR;
  tracerPos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
  tmpC.set(color); t.r = tmpC.r; t.g = tmpC.g; t.b = tmpC.b; t.life = t.max = life;
}

export function burst(p, color, n = 8, speed = 4, up = 2) {
  for (let k = 0; k < n; k++) {
    const q = parts[pi]; const i = pi; pi = (pi + 1) % PN;
    q.life = 0.5 + Math.random() * 0.4;
    q.v.set((Math.random() - 0.5) * speed, Math.random() * up + 0.5, (Math.random() - 0.5) * speed);
    q.c.set(color);
    partPos.set([p.x, p.y, p.z], i * 3);
  }
}

export function explosion(p, r = 5) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
  m.position.copy(p);
  scene.add(m);
  booms.push({ m, t: 0, r });
  burst(p, 0xffd27a, 20, 10, 6);
  burst(p, 0xff7b29, 40, 14, 8);
  burst(p, 0x555555, 40, 6, 7);
  for (let k = 0; k < 3; k++) muzzle(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2)), true);
}

export function damageNumber(p, n, head, shield) {
  const el = document.createElement('div');
  el.className = 'dmg' + (head ? ' head' : '') + (shield ? ' shield' : '');
  el.textContent = n;
  numLayer.appendChild(el);
  numbers.push({ el, p: p.clone(), t: 0, dx: (Math.random() - 0.5) * 40 });
}

const v = new THREE.Vector3();
export function updateFx(dt) {
  for (const f of flashes) { if (f.t > 0) { f.t -= dt; if (f.t <= 0) f.m.visible = false; } }
  for (let i = 0; i < TR; i++) {
    const t = tracers[i];
    const f = t.life > 0 ? t.life / t.max : 0;
    t.life -= dt;
    for (let k = 0; k < 2; k++) tracerCol.set([t.r * f, t.g * f, t.b * f], i * 6 + k * 3);
  }
  tracerGeo.attributes.position.needsUpdate = true;
  tracerGeo.attributes.color.needsUpdate = true;
  for (let i = 0; i < PN; i++) {
    const q = parts[i];
    if (q.life <= 0) continue;
    q.life -= dt;
    q.v.y -= 14 * dt;
    partPos[i * 3] += q.v.x * dt; partPos[i * 3 + 1] += q.v.y * dt; partPos[i * 3 + 2] += q.v.z * dt;
    const f = Math.max(0, Math.min(1, q.life * 2));
    partCol.set([q.c.r * f, q.c.g * f, q.c.b * f], i * 3);
    if (q.life <= 0) partPos[i * 3 + 1] = -999;
  }
  partGeo.attributes.position.needsUpdate = true;
  partGeo.attributes.color.needsUpdate = true;
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i];
    b.t += dt;
    b.m.scale.setScalar(0.5 + b.r * Math.min(1, b.t * 5));
    b.m.material.opacity = Math.max(0, 0.9 - b.t * 2.2);
    if (b.t > 0.45) { scene.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); booms.splice(i, 1); }
  }
  const w = innerWidth, h = innerHeight;
  for (let i = numbers.length - 1; i >= 0; i--) {
    const n = numbers[i];
    n.t += dt;
    v.copy(n.p); v.y += 0.4 + n.t * 1.2;
    v.project(camera);
    if (v.z > 1 || n.t > 0.9) { n.el.remove(); numbers.splice(i, 1); continue; }
    n.el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w + n.dx * n.t}px, ${(-v.y * 0.5 + 0.5) * h}px) translate(-50%, -50%) scale(${1 + Math.max(0, 0.3 - n.t)})`;
    n.el.style.opacity = String(Math.min(1, (0.9 - n.t) * 4));
  }
}

export function clearFx() {
  for (const n of numbers) n.el.remove();
  numbers.length = 0;
}

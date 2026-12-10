import * as THREE from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { WORLD, ISLAND_R, WATER_Y } from '../config.js';
import { fbm, noise, smoothstep, lerp, clamp } from '../rng.js';
import { POIS, HILLS, RIVER_W, ROAD_PATHS, roadNearest, distToRiver, biome, poiY } from './pois.js';

const SEG = 360;                    // mesh quads per side
const STEP = WORLD / SEG;
const N = SEG + 1;
const H = new Float32Array(N * N);  // height samples shared by mesh and physics
const ROAD = new Float32Array(N * N);
const RIV = new Float32Array(N * N);
const HALF = WORLD / 2;
export const SNOW_Y = 28;
// A frozen pond on the mountain's western shoulder.
export const ICE = { x: -165, z: -505, r: 30, y: 33.5 };
export function onIce(x, z, y) { return Math.hypot(x - ICE.x, z - ICE.z) < ICE.r - 0.5 && Math.abs(y - ICE.y) < 0.5; }

function rawHeight(x, z) {
  const ang = Math.atan2(z, x);
  const coast = ISLAND_R * (0.9 + 0.2 * noise(Math.cos(ang) * 2 + 7, Math.sin(ang) * 2 + 7, 3));
  const d = Math.hypot(x, z);
  const land = smoothstep(coast + 30, coast - 40, d);          // 0 sea, 1 inland
  const hills = Math.pow(fbm(x / 170, z / 170, 11, 4), 2.2) * 30;
  const roll = fbm(x / 40, z / 40, 5, 3) * 2.2;
  let h = 0.6 + roll + hills * smoothstep(0.35, 1, land);
  const b = biome(x, z);
  if (b === 'desert') {
    // Flat-topped mesas with steep sides.
    const f = fbm(x / 75, z / 75, 61, 3);
    h = h * 0.6 + 16 * smoothstep(0.56, 0.6, f) + 8 * smoothstep(0.66, 0.69, f);
  } else if (b === 'swamp') {
    const f = fbm(x / 30, z / 30, 77, 3);
    h = 0.25 + roll * 0.25 - smoothstep(0.42, 0.34, f) * 1.6;     // shallow ponds
  }
  for (const m of HILLS) {
    const t = smoothstep(m.r, 0, Math.hypot(x - m.x, z - m.z));
    h += m.h * Math.pow(t, 1.4) * (0.85 + 0.3 * fbm(x / 50, z / 50, 13, 3));
  }
  h = lerp(-7, h, land);
  // Places sit on flat ground at their build level.
  for (const p of POIS) {
    const pd = Math.hypot(x - p.x, z - p.z);
    h = lerp(poiY(p) - 0.04, h, smoothstep(p.r + 2, p.r + 34, pd));
  }
  for (const p of POIS) if (p.lake) {
    const pd = Math.hypot(x - p.x, z - p.z);
    h = Math.min(h, lerp(-4.5, h, smoothstep(p.lake - 6, p.lake + 10, pd)));
  }
  const id = Math.hypot(x - ICE.x, z - ICE.z);
  if (id < ICE.r + 26) {
    // Flat ice inside a low snowy rim.
    const rim = ICE.y + 1.2 + (h - ICE.y) * 0.5;
    const outer = lerp(rim, h, smoothstep(ICE.r + 4, ICE.r + 26, id));
    h = lerp(ICE.y, outer, smoothstep(ICE.r - 1, ICE.r + 3, id));
  }
  const rd = distToRiver(x, z);
  if (rd < RIVER_W + 10) h = Math.min(h, lerp(-2.6, h, smoothstep(RIVER_W - 3, RIVER_W + 10, rd)));
  return h;
}

export function initTerrain() {
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = -HALF + i * STEP, z = -HALF + j * STEP;
      H[j * N + i] = rawHeight(x, z);
      RIV[j * N + i] = distToRiver(x, z);
    }
  }
  // Each road gets a smooth height profile (no bumps, gentle grades), then
  // the ground blends into it: flat under the road, easing back to the
  // natural slope over the next dozen metres. Water is left alone (bridges).
  for (const pts of ROAD_PATHS) {
    let hs = pts.map((p) => Math.max(0.1, height(p.x, p.z)));
    for (let pass = 0; pass < 3; pass++) {
      const W = 7;
      hs = hs.map((_, k) => {
        if (k === 0 || k === hs.length - 1) return hs[k];
        let sum = 0, n = 0;
        for (let o = -W; o <= W; o++) { const q = hs[Math.max(0, Math.min(hs.length - 1, k + o))]; sum += q; n++; }
        return sum / n;
      });
    }
    pts.forEach((p, k) => { p.h = hs[k]; });
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = -HALF + i * STEP, z = -HALF + j * STEP, k = j * N + i;
      const rn = roadNearest(x, z);
      ROAD[k] = rn ? rn.d : 1e9;
      // All land is levelled to the road (low ground too, or the road floats);
      // only real water stays, so the road bridges it.
      if (rn && H[k] > -0.3) H[k] = lerp(rn.h, H[k], smoothstep(8.5, 20, rn.d));
    }
  }
}

export function height(x, z) {
  const fx = clamp((x + HALF) / STEP, 0, SEG - 0.001), fz = clamp((z + HALF) / STEP, 0, SEG - 0.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
  const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
  // Match the mesh's triangle split (a-c-b and c-d-b).
  if (u + v < 1) return a + (b - a) * u + (c - a) * v;
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

export function isLand(x, z) { return height(x, z) > WATER_Y + 0.25; }

// March along a ray; returns distance to the ground or Infinity.
export function rayTerrain(o, d, max) {
  let prev = 0;
  for (let t = 0.5; t <= max; t += t < 30 ? 0.5 : 1.5) {
    const y = o.y + d.y * t;
    if (y < height(o.x + d.x * t, o.z + d.z * t)) {
      let lo = prev, hi = t;
      for (let k = 0; k < 6; k++) {
        const m = (lo + hi) / 2;
        if (o.y + d.y * m < height(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m;
      }
      return hi;
    }
    prev = t;
  }
  return Infinity;
}

// ---------- colours ----------
const C = (h) => new THREE.Color(h);
const PAL = {
  sand: C('#e8d39a'), wet: C('#b9a46e'), grass: C('#6fbf4a'), grass2: C('#4f9e3c'), rock: C('#8d8f86'),
  lot: C('#a7a089'), desert: C('#e0a865'), desert2: C('#cf8f50'), mesa: C('#b86a42'),
  swamp: C('#5f7a3c'), swamp2: C('#4c5a2e'), mud: C('#6b5a3a'), snow: C('#f1f5f9'), ice: C('#9fd2ee'), river: C('#8fa66b'),
};
function groundColor(x, z, y, ny, out) {
  const b = biome(x, z);
  const i = clamp(Math.round((x + HALF) / STEP), 0, SEG), j = clamp(Math.round((z + HALF) / STEP), 0, SEG);
  if (y < WATER_Y + 0.1) return out.copy(b === 'swamp' ? PAL.mud : PAL.wet);
  if (Math.hypot(x - ICE.x, z - ICE.z) < ICE.r + 1) return out.copy(PAL.ice);
  const nearPoi = POIS.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 30);
  if (b === 'desert') {
    out.copy(PAL.desert).lerp(PAL.desert2, fbm(x / 30, z / 30, 9, 2));
    if (ny < 0.85) out.lerp(PAL.mesa, smoothstep(0.85, 0.6, ny));
  } else if (b === 'swamp') {
    out.copy(PAL.swamp).lerp(PAL.swamp2, fbm(x / 20, z / 20, 9, 2));
    if (y < 0.1) out.lerp(PAL.mud, 0.6);
  } else if (y < 0.9 && !nearPoi && RIV[j * N + i] > RIVER_W + 6) out.copy(PAL.sand);
  else {
    out.copy(PAL.grass).lerp(PAL.grass2, fbm(x / 25, z / 25, 9, 2));
    if (ny < 0.8) out.lerp(PAL.rock, smoothstep(0.8, 0.6, ny));
  }
  if (RIV[j * N + i] < RIVER_W + 4 && b !== 'desert') out.lerp(PAL.river, 0.5);
  if (y > SNOW_Y - 4) out.lerp(PAL.snow, smoothstep(SNOW_Y - 4, SNOW_Y + 4, y) * (ny > 0.55 ? 1 : 0.4));
  for (const q of POIS) {
    const pd = Math.hypot(q.x - x, q.z - z);
    if (pd < q.r + 4 && !(q.lake && pd < q.lake + 4)) out.lerp(q.base > 8 ? PAL.snow : PAL.lot, 0.55 * smoothstep(q.r + 4, q.r - 6, pd));
  }
  return out;
}

function canvasTex(size, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (repeat) t.repeat.set(repeat, repeat);
  return t;
}
// Ground detail: blades and specks, multiplied over the vertex colours.
function detailTex() {
  return canvasTex(256, (g, n) => {
    g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, n, n);
    let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 5000; i++) {
      const v = 170 + r() * 85 | 0;
      g.fillStyle = `rgb(${v},${v},${v})`;
      const x = r() * n, y = r() * n;
      g.fillRect(x, y, 1.5, 3 + r() * 5);
    }
    for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(r() * n, r() * n, 2, 2); }
  }, WORLD / 7);
}
export const noReflect = [];
export function buildTerrain(scene, sunDir, envMap) {
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) pos.setY(k, H[k]);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k);
    groundColor(x, z, y, nrm.getY(k), c);
    c.offsetHSL(0, 0.14, (noise(x * 0.35, z * 0.35, 2) - 0.5) * 0.07 - 0.03);
    col.set([c.r, c.g, c.b], k * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: detailTex() }));
  mesh.receiveShadow = true;
  scene.add(mesh);

  // Roads: smooth ribbons following each winding path, sitting just above
  // the ground that was flattened for them.
  const rp = [], ri = [], ru = [];
  for (const pts of ROAD_PATHS) {
    const base = rp.length / 3;
    let dist = 0;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], a = pts[Math.max(0, k - 2)], b = pts[Math.min(pts.length - 1, k + 2)];
      if (k > 0) dist += Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z);
      const tl = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / tl * 3.2, nz = (b.x - a.x) / tl * 3.2;
      for (const sd of [-1, 1]) {
        const vx = p.x + nx * sd, vz = p.z + nz * sd;
        // Hug the levelled ground; only over water does the road keep its own
        // height (a bridge).
        const gh = height(vx, vz);
        rp.push(vx, (gh > -0.25 ? gh : Math.max(p.h, 0.05)) + 0.06, vz);
        ru.push(sd < 0 ? 0 : 1, dist / 6.4);
      }
      if (k < pts.length - 1) { const i = base + k * 2; ri.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2));
  rg.setIndex(ri);
  rg.computeVertexNormals();
  const roads = new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ map: roadTex(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
  roads.receiveShadow = true;
  scene.add(roads);

  waterNormals = canvasTex(256, (g, n) => {
    // Soft ripples as a normal map: overlapping sine bumps encoded in RG.
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x / n * Math.PI * 2, v = y / n * Math.PI * 2;
      const dx = Math.cos(u * 3 + Math.sin(v * 2)) * 0.5 + Math.cos(u * 7 + v * 5) * 0.25;
      const dy = Math.cos(v * 4 + Math.sin(u * 3)) * 0.5 + Math.cos(v * 9 - u * 4) * 0.2;
      const i = (y * n + x) * 4;
      img.data[i] = 128 + dx * 90; img.data[i + 1] = 128 + dy * 90; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, WORLD / 18);
  waterNormals.colorSpace = THREE.NoColorSpace;
  // Mirror-like water: a planar reflection of the island, broken up by
  // ripples, bright turquoise when looking straight down.
  const water = new Water(new THREE.PlaneGeometry(WORLD * 4, WORLD * 4), {
    textureWidth: 512, textureHeight: 512, waterNormals, sunDirection: sunDir || new THREE.Vector3(0.6, 0.6, 0.3).normalize(),
    sunColor: 0xfff0d8, waterColor: 0x14a2cf, distortionScale: 1.6, fog: true, alpha: 0.92,
  });
  const fs = water.material.fragmentShader;
  water.material.fragmentShader = fs
    .replace('float rf0 = 0.3;', 'float rf0 = 0.22;')
    .replace(/vec3 albedo = mix\([^;]*;/, `vec3 refl = reflectionSample * vec3(0.7, 0.9, 1.0);
      vec3 deep = waterColor * (0.6 + 0.5 * max(0.0, dot(surfaceNormal, eyeDirection)));
      vec3 albedo = mix(deep + sunColor * diffuseLight * 0.06, refl + reflectionSample * specularLight, reflectance);`);
  water.material.uniforms.size.value = 6;
  water.material.transparent = true;
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  // Skip small, busy things in the reflection to keep it cheap.
  const draw = water.onBeforeRender.bind(water);
  water.onBeforeRender = (...a) => {
    const hidden = [];
    for (const o of noReflect) if (o.visible) { o.visible = false; hidden.push(o); }
    draw(...a);
    for (const o of hidden) o.visible = true;
  };
  scene.add(water);
  waterMat = water.material;
  mirrorWater = water;
  // Cheaper water for Medium/Low: reflects only the sky.
  cheapWater = new THREE.Mesh(new THREE.PlaneGeometry(WORLD * 4, WORLD * 4), new THREE.MeshStandardMaterial({
    color: 0x1597c6, roughness: 0.06, metalness: 0.15, envMap, envMapIntensity: 1.1, normalMap: waterNormals,
    normalScale: new THREE.Vector2(0.25, 0.25), transparent: true, opacity: 0.9,
  }));
  cheapWater.rotation.x = -Math.PI / 2;
  cheapWater.position.y = WATER_Y;
  cheapWater.visible = false;
  scene.add(cheapWater);
  buildIce(scene, envMap);
  return { mesh, water };
}

let waterNormals = null, waterMat = null, mirrorWater = null, cheapWater = null;
export function updateWater(t) {
  if (waterMat) waterMat.uniforms.time.value = t * 0.6;
  if (waterNormals) waterNormals.offset.set(t * 0.004, t * 0.0025);
}
export function setWaterSun(c) { if (waterMat) waterMat.uniforms.sunColor.value.copy(c); }
export function setWaterMirror(on) {
  if (!mirrorWater) return;
  mirrorWater.visible = on; cheapWater.visible = !on;
}

// Glossy blue ice with white cracks and frosty patches, reflecting the sky.
function buildIce(scene, envMap) {
  const tex = canvasTex(512, (g, n) => {
    g.fillStyle = '#b9e2f6'; g.fillRect(0, 0, n, n);
    let s = 17; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40; i++) {
      const x = r() * n, y = r() * n, rad = 20 + r() * 70;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, r() < 0.5 ? 'rgba(255,255,255,.35)' : 'rgba(40,110,170,.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    g.lineCap = 'round';
    for (let k = 0; k < 26; k++) {
      let x = r() * n, y = r() * n, a = r() * 6.28;
      g.strokeStyle = `rgba(255,255,255,${0.35 + r() * 0.5})`; g.lineWidth = 0.8 + r() * 1.6;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 10; j++) {
        a += (r() - 0.5) * 1.2; x += Math.cos(a) * (10 + r() * 22); y += Math.sin(a) * (10 + r() * 22); g.lineTo(x, y);
        if (r() < 0.25) { g.moveTo(x, y); }
      }
      g.stroke();
    }
  }, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  const ice = new THREE.Mesh(new THREE.CircleGeometry(ICE.r + 1.5, 72), new THREE.MeshStandardMaterial({
    map: tex, roughness: 0.08, metalness: 0.2, envMap, envMapIntensity: 1.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  ice.rotation.x = -Math.PI / 2;
  ice.position.set(ICE.x, ICE.y + 0.03, ICE.z);
  ice.receiveShadow = true;
  scene.add(ice);
}
function roadTex() {
  const t = canvasTex(128, (g, n) => {
    g.fillStyle = '#55585e'; g.fillRect(0, 0, n, n);
    let s = 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) { const v = 70 + r() * 50 | 0; g.fillStyle = `rgb(${v},${v},${v + 4})`; g.fillRect(r() * n, r() * n, 2, 2); }
    g.fillStyle = '#e8e3d6'; g.fillRect(4, 0, 4, n); g.fillRect(n - 8, 0, 4, n);
    g.fillStyle = '#f2c94c'; g.fillRect(n / 2 - 3, 0, 6, n / 2);
  });
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Colours for the minimap, from the same rules as the mesh.
const mc = new THREE.Color();
export function terrainColorAt(x, z) {
  const h = height(x, z);
  if (h < WATER_Y) return h < -3 ? '#1f7fb8' : '#2a9fd6';
  const fx = clamp(Math.round((x + HALF) / STEP), 0, SEG), fz = clamp(Math.round((z + HALF) / STEP), 0, SEG);
  if (ROAD[fz * N + fx] < 3.6) return '#6b6d70';
  const e = 2;
  const ny = 1 / Math.hypot(1, (height(x + e, z) - height(x - e, z)) / (2 * e), (height(x, z + e) - height(x, z - e)) / (2 * e));
  groundColor(x, z, h, ny, mc);
  // Shade by height so hills read on the map.
  mc.offsetHSL(0, 0, clamp(h / 200, -0.05, 0.15));
  return '#' + mc.getHexString();
}

// Grass colour at a point, or false where grass shouldn't grow (water,
// roads, lots, sand, rock, snow).
export function grassAt(x, z, out) {
  const h = height(x, z);
  if (h < WATER_Y + 0.35) return false;
  const fx = clamp(Math.round((x + HALF) / STEP), 0, SEG), fz = clamp(Math.round((z + HALF) / STEP), 0, SEG);
  if (ROAD[fz * N + fx] < 5) return false;
  const e = 1.5;
  const ny = 1 / Math.hypot(1, (height(x + e, z) - height(x - e, z)) / (2 * e), (height(x, z + e) - height(x, z - e)) / (2 * e));
  if (ny < 0.8) return false;
  groundColor(x, z, h, ny, out);
  return out.g > out.r * 1.12 && out.g > out.b * 1.25 ? h : false;
}

// Places where a road crosses water: [{ x, z, ax, az }] along each crossing.
export function roadWaterPoints() {
  const out = [];
  for (const pts of ROAD_PATHS) {
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      if (height(p.x, p.z) >= 0.2) continue;
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      out.push({ x: p.x, z: p.z, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l });
    }
  }
  return out;
}

// The storm: a shrinking safe circle with a purple wall and damage outside.
import * as THREE from 'three';
import { STORM, STORM_R, QUICK_SCALE, ISLAND_R, BUS_TIME } from './config.js';
import { G } from './state.js';
import { isLand } from './world/terrain.js';
import { damageActor } from './combat.js';
import { supplyChest } from './items.js';
import { height } from './world/terrain.js';
import { sfx } from './audio.js';

let wall, tick = 0, stormTime;

export function initStorm(scene) {
  const geo = new THREE.CylinderGeometry(1, 1, 3000, 96, 1, true);
  // Swirling storm clouds: layered moving noise in purples, with bright streaks.
  stormTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false,
    uniforms: { uT: stormTime, uR: { value: 400 } },
    vertexShader: `varying vec2 vUv; varying float vY; varying float vD; uniform float uR;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vY = w.y; vD = distance(w.xz, cameraPosition.xz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec2 vUv; varying float vY; varying float vD; uniform float uT; uniform float uR;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * n(p); p *= 2.03; a *= .5; } return s; }
      void main(){
        float around = vUv.x * max(8., uR / 6.);
        vec2 p = vec2(around, vY / 24.);
        float c = fbm(p + vec2(uT * .25, -uT * .35)) * .65 + fbm(p * 2.3 - vec2(uT * .5, uT * .2)) * .35;
        vec3 deep = vec3(.32, .07, .62), mid = vec3(.62, .25, .98), hi = vec3(.93, .72, 1.);
        vec3 col = mix(deep, mid, smoothstep(.3, .7, c));
        float streak = smoothstep(.78, .9, fbm(vec2(around * .6, vY / 6. + uT * 1.7)));
        col = mix(col, hi, streak * .8);
        float fadeTop = 1. - smoothstep(60., 260., vY - cameraPosition.y * .5);
        float far = 1. - smoothstep(180., 650., vD) * .85;
        float a = (.35 + c * .35 + streak * .3) * (.12 + .88 * fadeTop) * far;
        gl_FragColor = vec4(col, a);
      }`,
  });
  wall = new THREE.Mesh(geo, mat);
  wall.position.y = 1450;
  wall.frustumCulled = false;
  wall.visible = false;
  scene.add(wall);
}

function pickCenter(cx, cz, r, nr) {
  for (let k = 0; k < 60; k++) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * (r - nr) * (k < 40 ? 1 : 0.5);
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (Math.hypot(x, z) < ISLAND_R - 60 && isLand(x, z)) return [x, z];
  }
  return [cx, cz];
}

export function resetStorm() {
  const sc = G.quick ? QUICK_SCALE : 1;
  const r0 = ISLAND_R + 260;
  const [nx, nz] = pickCenter(0, 0, ISLAND_R * 0.5, 0);
  G.storm = {
    phase: -1, sc,
    cx: 0, cz: 0, r: r0,
    fromX: 0, fromZ: 0, fromR: r0,
    nx, nz, nr: STORM_R[0],
    state: 'wait', t: (BUS_TIME * 0.6 + STORM[0][0] * 0.4) * sc, // first circle reveals once the drop is under way
    dmg: 1, revealed: false,
  };
  tick = 0;
  wall.visible = true;
}

export function updateStorm(dt) {
  const s = G.storm;
  stormTime.value += dt;
  wall.material.uniforms.uR.value = s.r;
  s.t -= dt;
  if (s.state === 'wait' && !s.revealed && s.phase === -1) {
    if (s.t <= 0) { s.revealed = true; s.phase = 0; s.state = 'wait'; s.t = STORM[0][0] * 0.6 * s.sc; G.onToast('The storm eye has formed', 'warn'); sfx.warn(); }
  } else if (s.state === 'wait' && s.t <= 0) {
    s.state = 'shrink'; s.t = s.total = STORM[s.phase][1] * s.sc;
    s.fromX = s.cx; s.fromZ = s.cz; s.fromR = s.r;
    G.onToast('The storm is closing', 'warn'); sfx.warn();
  } else if (s.state === 'shrink') {
    const f = 1 - Math.max(0, s.t) / s.total;
    s.cx = s.fromX + (s.nx - s.fromX) * f; s.cz = s.fromZ + (s.nz - s.fromZ) * f; s.r = s.fromR + (s.nr - s.fromR) * f;
    if (s.t <= 0) {
      s.dmg = STORM[s.phase][2];
      if (s.phase >= 1 && s.phase <= 4) supplyDrop(s);
      s.phase++;
      if (s.phase < STORM.length) {
        const [x, z] = pickCenter(s.cx, s.cz, s.r, STORM_R[s.phase]);
        s.nx = x; s.nz = z; s.nr = STORM_R[s.phase];
        s.state = 'wait'; s.t = STORM[s.phase][0] * s.sc;
      } else { s.state = 'final'; s.t = 1e9; }
    }
  }
  wall.scale.set(Math.max(0.5, s.r), 1, Math.max(0.5, s.r));
  wall.position.set(s.cx, 1450, s.cz);

  tick += dt;
  if (tick >= 1) {
    tick -= 1;
    const dmg = s.phase < 0 ? 1 : STORM[Math.min(s.phase, STORM.length - 1)][2];
    for (const a of G.actors) {
      if (!a.alive || a.state !== 'ground') continue;
      if (Math.hypot(a.pos.x - s.cx, a.pos.z - s.cz) > s.r) { damageActor(a, dmg, null, false, 'storm'); if (a.isPlayer) sfx.storm(); }
    }
  }
}

export function inStorm(p) { const s = G.storm; return Math.hypot(p.x - s.cx, p.z - s.cz) > s.r; }

function supplyDrop(s) {
  const a = Math.random() * Math.PI * 2, d = Math.random() * s.r * 0.8;
  const x = s.cx + Math.cos(a) * d, z = s.cz + Math.sin(a) * d;
  if (!isLand(x, z)) return;
  const m = new THREE.Group();
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.4), new THREE.MeshLambertMaterial({ color: 0x3f9fdc }));
  const balloon = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 10), new THREE.MeshLambertMaterial({ color: 0xff4f6d }));
  balloon.position.y = 4.2;
  m.add(crate, balloon);
  m.position.set(x, 140, z);
  G.scene.add(m);
  G.drops.push({ m, x, z });
  G.onToast('A supply drop is falling', 'info');
}

export function updateDrops(dt) {
  for (let i = G.drops.length - 1; i >= 0; i--) {
    const d = G.drops[i];
    d.m.position.y -= 7 * dt;
    const g = height(d.x, d.z);
    if (d.m.position.y <= g + 0.6) {
      G.scene.remove(d.m);
      supplyChest(d.x, Math.max(g, 0), d.z);
      G.drops.splice(i, 1);
    }
  }
}

export function clearDrops() { for (const d of G.drops) G.scene.remove(d.m); G.drops.length = 0; }

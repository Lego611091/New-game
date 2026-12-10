// Sky, sun and time of day. Each match runs from mid-afternoon to sunset:
// the sun sinks, light turns gold then orange-pink, clouds blush and the sky
// darkens overhead. A small cube map of the sky (dome and clouds only) is
// kept up to date for the water and ice to reflect.
import * as THREE from 'three';

const K = [
  { // afternoon
    t: 0, dir: [0.62, 0.58, 0.34], sun: '#ffd7a0', si: 3.4, hs: '#c4e0ff', hg: '#6f7f4a', hi: 1.55, fill: 0.55,
    top: '#1f63d6', mid: '#78bff5', low: '#d9ecff', warm: '#ffc98f', fog: '#c6defa',
    clouds: ['#ffffff', '#fff0dc', '#ffdcc0'], exp: 1.15,
  },
  { // golden hour
    t: 0.55, dir: [0.72, 0.3, 0.4], sun: '#ffb26e', si: 3.2, hs: '#c6cdf0', hg: '#7a6c4c', hi: 1.55, fill: 0.6,
    top: '#2853b8', mid: '#8fb2e6', low: '#f3d6bc', warm: '#ffad6a', fog: '#e2cfc2',
    clouds: ['#fff2e2', '#ffd4a8', '#ffb98c'], exp: 1.12,
  },
  { // sunset
    t: 1, dir: [0.8, 0.13, 0.45], sun: '#ff8a52', si: 2.8, hs: '#b6a6dc', hg: '#80685a', hi: 1.75, fill: 0.8,
    top: '#262d78', mid: '#b67aa6', low: '#ffb27e', warm: '#ff8c4e', fog: '#d9a493',
    clouds: ['#f6c0cc', '#ffa47a', '#ff8656'], exp: 1.2,
  },
].map((k) => ({
  ...k, dir: new THREE.Vector3(...k.dir).normalize(), sun: new THREE.Color(k.sun), hs: new THREE.Color(k.hs), hg: new THREE.Color(k.hg),
  top: new THREE.Color(k.top), mid: new THREE.Color(k.mid), low: new THREE.Color(k.low), warm: new THREE.Color(k.warm), fog: new THREE.Color(k.fog),
  clouds: k.clouds.map((c) => new THREE.Color(c)),
}));

export const SUN_DIR = K[0].dir.clone();
export const FOG_BASE = K[0].fog.clone();
let sun, fill, hemi, dome, cloudMats = [], cubeCam, cubeRT, renderer, scene, lastEnv = -1, envClock = 0;
const SKY_LAYER = 1;

export function initSky(sc, rend) {
  scene = sc; renderer = rend;
  hemi = new THREE.HemisphereLight(0xc4e0ff, 0x6f7f4a, 1.55);
  sun = new THREE.DirectionalLight(0xffd7a0, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 400 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  // Soft fill from the opposite side so shadowed faces stay cool and readable.
  fill = new THREE.DirectionalLight(0x9ec4ff, 0.55);
  fill.position.set(-0.6, 0.4, -0.4);
  scene.add(hemi, sun, sun.target, fill);

  dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: K[0].top.clone() }, mid: { value: K[0].mid.clone() }, low: { value: K[0].low.clone() },
      warm: { value: K[0].warm.clone() }, sunDir: { value: SUN_DIR }, sunCol: { value: new THREE.Color(1, 0.9, 0.7) },
    },
    vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; uniform vec3 warm; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vp;
      void main(){
        vec3 d = normalize(vp); float h = d.y;
        vec3 c = h > 0. ? mix(mid, top, pow(smoothstep(0., .75, h), .8)) : mix(mid, low, smoothstep(0., -.25, h));
        vec2 sh = normalize(sunDir.xz + 1e-4); float toward = max(dot(normalize(d.xz + 1e-4), sh), 0.);
        float band = exp(-abs(h) * 6.);
        c = mix(c, warm, band * (.25 + .6 * pow(toward, 3.)));
        float s = max(dot(d, sunDir), 0.);
        c += sunCol * (pow(s, 1200.) * 4. + pow(s, 60.) * .4 + pow(s, 8.) * .2);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder = -1;
  dome.layers.enable(SKY_LAYER);
  scene.add(dome);

  // Big cumulus clouds: puffs bright on top, shaded underneath, stacked
  // into towering clusters with flat bases.
  const puffTex = (seed, shade) => {
    const n = 128, pc = document.createElement('canvas'); pc.width = pc.height = n;
    const g = pc.getContext('2d');
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 22; i++) {
      const a = r() * 6.28, d = r() * 30, x = n / 2 + Math.cos(a) * d * 1.2, y = n / 2 + Math.sin(a) * d * 0.7, rad = 17 + r() * 20;
      const gr = g.createRadialGradient(x, y, rad * 0.2, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(0.6, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    }
    g.globalCompositeOperation = 'source-atop';
    const v = g.createLinearGradient(0, n * 0.25, 0, n * 0.85);
    v.addColorStop(0, 'rgba(255,250,240,0)'); v.addColorStop(1, shade);
    g.fillStyle = v; g.fillRect(0, 0, n, n);
    const t = new THREE.CanvasTexture(pc); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const texes = [puffTex(3, 'rgba(150,160,195,.9)'), puffTex(11, 'rgba(160,165,200,.85)'), puffTex(29, 'rgba(140,145,190,.9)')];
  cloudMats = [];
  for (const t of texes) for (let tone = 0; tone < 3; tone++) cloudMats.push(new THREE.SpriteMaterial({ map: t, fog: false, depthWrite: false, color: K[0].clouds[tone] }));
  const sunXZ = new THREE.Vector2(SUN_DIR.x, SUN_DIR.z).normalize();
  for (let i = 0; i < 26; i++) {
    const g = new THREE.Group();
    const a = Math.random() * 6.28, r = 250 + Math.random() * 750;
    const warmth = Math.max(0, Math.cos(a) * sunXZ.x + Math.sin(a) * sunXZ.y);
    const n = 6 + (Math.random() * 5 | 0), wide = 1 + Math.random();
    for (let k = 0; k < n; k++) {
      const tier = k / n;
      const tone = warmth > 0.6 && tier > 0.4 ? 2 : warmth > 0.3 ? 1 : 0;
      const m = new THREE.Sprite(cloudMats[(k % 3) * 3 + tone]);
      const sz = (65 + Math.random() * 50) * (1.15 - tier * 0.45);
      m.scale.set(sz * 1.4, sz, 1);
      m.position.set((Math.random() - 0.5) * 90 * wide * (1 - tier * 0.6), tier * 70 + Math.random() * 12, (Math.random() - 0.5) * 50);
      m.layers.enable(SKY_LAYER);
      g.add(m);
    }
    g.position.set(Math.cos(a) * r, 190 + Math.random() * 110, Math.sin(a) * r);
    scene.add(g);
  }

  // Sky-only reflection probe.
  cubeRT = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  cubeCam = new THREE.CubeCamera(1, 3000, cubeRT);
  for (const c of cubeCam.children) c.layers.set(SKY_LAYER);
  return { sun, dome, envMap: cubeRT.texture };
}

function lerpKey(t) {
  let a = K[0], b = K[1];
  if (t > K[1].t) { a = K[1]; b = K[2]; }
  return [a, b, THREE.MathUtils.smoothstep(t, a.t, b.t)];
}

// t: 0 afternoon … 1 sunset.
export function updateSky(t, focus, camPos, dt) {
  const [a, b, f] = lerpKey(t);
  SUN_DIR.copy(a.dir).lerp(b.dir, f).normalize();
  sun.color.copy(a.sun).lerp(b.sun, f); sun.intensity = a.si + (b.si - a.si) * f;
  hemi.color.copy(a.hs).lerp(b.hs, f); hemi.groundColor.copy(a.hg).lerp(b.hg, f); hemi.intensity = a.hi + (b.hi - a.hi) * f;
  fill.intensity = a.fill + (b.fill - a.fill) * f;
  const u = dome.material.uniforms;
  for (const k of ['top', 'mid', 'low', 'warm']) u[k].value.copy(a[k]).lerp(b[k], f);
  u.sunCol.value.copy(sun.color).lerp(new THREE.Color(1, 1, 1), 0.3);
  FOG_BASE.copy(a.fog).lerp(b.fog, f);
  scene.background.copy(u.mid.value);
  for (let i = 0; i < cloudMats.length; i++) cloudMats[i].color.copy(a.clouds[i % 3]).lerp(b.clouds[i % 3], f);
  renderer.toneMappingExposure = a.exp + (b.exp - a.exp) * f;
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(SUN_DIR, 200);
  dome.position.copy(camPos);
  // Refresh the reflection probe now and then, or when the light has moved.
  envClock += dt;
  if (lastEnv < 0 || (envClock > 2 && Math.abs(t - lastEnv) > 0.01)) {
    envClock = 0; lastEnv = t;
    cubeCam.position.copy(camPos);
    const fog = scene.fog; scene.fog = null;
    cubeCam.update(renderer, scene);
    scene.fog = fog;
  }
}

export function sunLight() { return sun; }

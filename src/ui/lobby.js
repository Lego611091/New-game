// Pre-match lobby: your character on a stage, plus Play, Locker, Career and
// Controls tabs and a matchmaking countdown.
import * as THREE from 'three';
import { CharacterRenderer } from '../entities/characters.js';
import { OUTFITS, SKIN_TONES, outfitById } from '../entities/outfits.js';
import { escapeHtml } from './hud.js';
import { G, saveSettings, teamName } from '../state.js';

const $ = (id) => document.getElementById(id);
const KEY = 'stormfall3d-look';
let scene, camera, chars, look, mode = 'classic', drag = null, spin = 0, spinVel = 0;
let queue = null, onPlayCb = null;
const dummy = {
  id: 7, pos: new THREE.Vector3(0, 0, 0), yaw: Math.PI, pitch: 0, state: 'ground', grounded: true,
  walk: 0, moving: 0, sel: 0, item: null, swingT: 0, emoteT: 0, heal: null,
};

export function initLobby(onPlay) {
  onPlayCb = onPlay;
  try { look = JSON.parse(localStorage.getItem(KEY)); } catch { look = null; }
  if (!look || !outfitById(look.outfit)) look = { outfit: 'recruit', skin: 1 };

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  // Backdrop: a stormy sunset gradient.
  const dome = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec3 vp; void main(){ vp = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform float t; varying vec3 vp;
      void main(){
        float h = vp.y;
        vec3 top = vec3(.09,.12,.35), mid = vec3(.32,.2,.62), glow = vec3(1.,.62,.32);
        vec3 c = mix(mid, top, smoothstep(0., .7, h));
        float swirl = sin(atan(vp.z, vp.x) * 5. + h * 8. - t * .4) * .5 + .5;
        c += vec3(.35,.15,.55) * swirl * smoothstep(.15, .6, h) * .35;
        c = mix(c, glow, smoothstep(.12, -.05, h) * .8);
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  scene.add(dome);
  scene.userData.dome = dome;
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.3, 48), new THREE.MeshStandardMaterial({ color: 0x2a3a6e, roughness: 0.5, metalness: 0.2 }));
  stage.position.y = -0.15; stage.receiveShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.035, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.0;
  scene.add(stage, rim);
  // Distant floating islands.
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x3a4f3a, flatShading: true, roughness: 1 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x5fb34a, flatShading: true, roughness: 1 });
  for (const [x, y, z, s] of [[-9, 1.5, -18, 2.2], [11, 3, -22, 3], [-16, 4.5, -30, 2.6], [5, -1.8, -12, 1.2]]) {
    const g = new THREE.Group();
    const rock = new THREE.Mesh(new THREE.ConeGeometry(1, 1.6, 7), rockMat); rock.rotation.x = Math.PI; rock.position.y = -0.8;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.25, 7), grassMat);
    g.add(rock, top); g.scale.setScalar(s); g.position.set(x, y, z);
    scene.add(g);
  }
  scene.add(new THREE.HemisphereLight(0xc9d8ff, 0x332244, 1.2));
  const key = new THREE.DirectionalLight(0xffe2b8, 2.6);
  key.position.set(3, 6, 5); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 20 });
  const rimLight = new THREE.DirectionalLight(0x9f7bff, 2.2);
  rimLight.position.set(-4, 3, -4);
  scene.add(key, rimLight);
  chars = new CharacterRenderer(scene, 1, { shadows: true });
  chars.setLook(0, look);

  buildLocker();
  bindUi();
  refreshNameplate();
}

export function getLook() { return { ...look }; }

function saveLook() {
  try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* storage unavailable */ }
  chars.setLook(0, look);
  refreshNameplate();
}

function refreshNameplate() {
  $('lobbyOutfit').textContent = outfitById(look.outfit).name;
}

function buildLocker() {
  $('outfits').innerHTML = OUTFITS.map((o) => `
    <div class="outfit${o.id === look.outfit ? ' on' : ''}" data-id="${o.id}" title="${escapeHtml(o.blurb)}" role="button" tabindex="0">
      <div class="sw"><i style="background:${o.hat ? o.hatColor : o.hairColor}"></i><i style="background:${o.shirt}"></i><i style="background:${o.pants}"></i></div>
      ${escapeHtml(o.name)}
    </div>`).join('');
  $('skins').innerHTML = SKIN_TONES.map((c, i) => `<button style="background:${c}" class="${i === look.skin ? 'on' : ''}" data-skin="${i}" aria-label="Skin tone ${i + 1}"></button>`).join('');
}

function bindUi() {
  for (const t of document.querySelectorAll('.tab')) t.onclick = () => {
    for (const x of document.querySelectorAll('.tab')) x.classList.toggle('on', x === t);
    for (const id of ['play', 'locker', 'career', 'controls']) $('tab-' + id).hidden = t.dataset.tab !== id;
    if (t.dataset.tab === 'career') showCareer();
  };
  for (const m of document.querySelectorAll('.mode')) m.onclick = () => {
    mode = m.dataset.mode;
    for (const x of document.querySelectorAll('.mode')) x.classList.toggle('on', x === m);
  };
  $('outfits').onclick = (e) => {
    const el = e.target.closest('.outfit');
    if (!el) return;
    look.outfit = el.dataset.id;
    for (const x of document.querySelectorAll('.outfit')) x.classList.toggle('on', x === el);
    saveLook();
  };
  $('outfits').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); } };
  $('skins').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    look.skin = +b.dataset.skin;
    for (const x of document.querySelectorAll('.skins button')) x.classList.toggle('on', x === b);
    saveLook();
  };
  // Team and difficulty choices, saved between visits.
  for (const box of document.querySelectorAll('.opts')) {
    const key = box.dataset.key;
    const mark = () => { for (const b of box.querySelectorAll('button')) b.classList.toggle('on', b.dataset.val === String(G.settings[key])); };
    box.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      G.settings[key] = key === 'team' ? +b.dataset.val : b.dataset.val;
      saveSettings(); mark();
    };
    mark();
  }
  $('emote').onclick = () => { dummy.emoteT = 5; };
  $('playBtn').onclick = startQueue;
  $('cancelBtn').onclick = stopQueue;
  const cv = $('view');
  cv.addEventListener('pointerdown', (e) => { if (isLobby()) { drag = e.clientX; cv.setPointerCapture?.(e.pointerId); } });
  cv.addEventListener('pointermove', (e) => { if (drag !== null && isLobby()) { spinVel = (e.clientX - drag) * 0.012; spin += spinVel; drag = e.clientX; } });
  cv.addEventListener('pointerup', () => { drag = null; });
}

let lobbyOn = true;
const isLobby = () => lobbyOn;

export function showLobby(on) {
  lobbyOn = on;
  $('lobby').hidden = !on;
  document.body.classList.toggle('inLobby', on);
  if (on) { stopQueue(); showCareer(); }
}

function startQueue() {
  $('playBtn').hidden = true;
  $('cancelBtn').hidden = false;
  $('queue').hidden = false;
  queue = { t: 0, n: 1 };
}
function stopQueue() {
  queue = null;
  $('playBtn').hidden = false;
  $('cancelBtn').hidden = true;
  $('queue').hidden = true;
}

function showCareer() {
  let r = null;
  try { r = JSON.parse(localStorage.getItem('stormfall3d-rec') || 'null'); } catch { r = null; }
  r = { wins: 0, games: 0, kills: 0, best: null, ...(r || {}) };
  const kd = r.games ? (r.kills / Math.max(1, r.games - r.wins)).toFixed(2) : '0.00';
  $('career').innerHTML = [
    ['Wins', r.wins], ['Matches', r.games], ['Eliminations', r.kills],
    ['Best place', r.games ? '#' + r.best : '—'], ['Win rate', r.games ? Math.round((r.wins / r.games) * 100) + '%' : '—'], ['K/D', kd],
  ].map(([k, v]) => `<div><b>${escapeHtml(v)}</b>${k}</div>`).join('');
}

export function updateLobby(renderer, dt, time) {
  // Matchmaking countdown: fills the lobby to 100, then launches.
  if (queue) {
    queue.t += dt;
    queue.n = Math.min(100, Math.floor(1 + queue.t * 34 + Math.sin(queue.t * 3) * 2));
    $('queueText').textContent = queue.n < 100 ? 'Finding a match' : 'Match found!';
    $('queueCount').textContent = `${queue.n} / 100 players · ${mode === 'quick' ? 'Quick Storm' : 'Classic'} · ${teamName() === 'Squad' ? 'Squads' : teamName() === 'Solo' ? 'Solo' : teamName() + 's'}`;
    if (queue.t > 3.6) { const m = mode; stopQueue(); onPlayCb(m === 'quick'); return; }
  }
  if (drag === null) { spinVel *= 0.92; spin += spinVel; }
  dummy.yaw = Math.PI + spin;
  dummy.emoteT = Math.max(0, dummy.emoteT - dt);
  chars.draw(dummy, 0, time);
  chars.flush();
  scene.userData.dome.material.uniforms.t.value = time;
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h;
  // Keep the character framed whatever the window shape.
  const narrow = w / h < 1;
  camera.position.set(narrow ? 0 : -0.35, 1.25, narrow ? 7.4 : 5.2);
  camera.lookAt(narrow ? 0 : -0.35, 0.95, 0);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
}

export function setLobbyReady() {
  $('loading').hidden = true;
  $('playBtn').disabled = false;
}

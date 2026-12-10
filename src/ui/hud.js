// DOM heads-up display, minimap and full map.
import * as THREE from 'three';
import { WEAPONS, CONSUMABLES, RARITY, MATS, AMMO, STORM, ISLAND_R, WORLD, PLAYER } from '../config.js';
import { G, aliveCount, teamed } from '../state.js';
import { getVans, getCards } from '../squad.js';
import { ctl } from '../player.js';
import { POIS } from '../world/pois.js';
import { terrainColorAt } from '../world/terrain.js';
import { inStorm } from '../storm.js';
import { itemRarity } from '../items.js';
import { BUILD_TYPES } from '../building.js';
import { groundAt } from '../entities/actor.js';
import { vehicleMarks } from '../vehicles.js';

const $ = (id) => document.getElementById(id);
let el, islandImg, mini, big;
const MAPR = ISLAND_R + 60;

export function initHud() {
  el = {
    hud: $('hud'), alive: $('alive'), kills: $('kills'), storm: $('stormtxt'), feed: $('feed'), toasts: $('toasts'),
    prompt: $('prompt'), progress: $('progress'), hotbar: $('hotbar'), ammo: $('ammo'), mats: $('mats'),
    hp: document.querySelector('.bar.hp'), sh: document.querySelector('.bar.sh'), cross: $('cross'), hitm: $('hitm'),
    vignette: $('vignette'), hurt: $('hurt'), scope: $('scope'), hint: $('hint'), map: $('map'), veh: $('veh'),
  };
  mini = $('mini').getContext('2d');
  big = $('bigmap').getContext('2d');
  // Island picture for both maps.
  const S = 300;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    g.fillStyle = terrainColorAt(-MAPR + ((i + 0.5) / S) * MAPR * 2, -MAPR + ((j + 0.5) / S) * MAPR * 2);
    g.fillRect(i, j, 1, 1);
  }
  islandImg = c;
  void WORLD;
}

export function toast(text, cls = '') {
  const d = document.createElement('div');
  d.className = cls; d.textContent = text;
  el.toasts.appendChild(d);
  while (el.toasts.children.length > 4) el.toasts.firstChild.remove();
  setTimeout(() => d.remove(), cls === 'loot' ? 1400 : 3200);
}

const KIND_ICON = {
  ar: '<path d="M2 12h26l4-3h6v6H26l-3 6h-5l2-6H2z"/>',
  sg: '<path d="M2 11h30l6 2v3H14l-3 5H6l2-5H2z"/>',
  smg: '<path d="M6 10h22l4 2v4H22l-2 7h-5l1-7H6z"/>',
  pi: '<path d="M10 9h22v6H20l-2 8h-6l2-8h-4z"/>',
  sn: '<path d="M1 13h30l7-2v4H18l-3 6h-4l2-6H1zM14 8h10v3H14z"/>',
  rl: '<path d="M4 9h30v8H4zM12 17h4l-1 5h-4z"/>',
  mg: '<path d="M2 10h8v-2h18v3h10v2H28v3h10v2H28v2H18l-2 5h-5l2-5H2z"/>',
  pick: '<path d="M8 6c8-4 18-4 26 2l-2 2c-5-3-10-4-15-3L10 24H6l9-16c-2 0-4 0-5 1z"/>',
  cons: '<rect x="10" y="4" width="18" height="20" rx="4"/><path d="M17 8h4v5h5v4h-5v5h-4v-5h-5v-4h5z" fill="#fff"/>',
};
KIND_ICON.grenade = '<circle cx="20" cy="15" r="9"/><rect x="16" y="2" width="8" height="5" rx="1"/>';
KIND_ICON.trap = '<rect x="6" y="18" width="28" height="5" rx="1"/><path d="M9 18l3-10 3 10zM18 18l3-12 3 12zM27 18l3-10 3 10z"/>';
KIND_ICON.campfire = '<path d="M20 3c4 6 8 8 6 15a6 6 0 0 1-12 0c-1-5 3-7 6-15z" fill="#ffb347"/><rect x="8" y="20" width="24" height="4" rx="2"/>';
const icon = (k, c = '#fff') => `<svg viewBox="0 0 40 26" fill="${c}">${KIND_ICON[k]}</svg>`;

let lastHot = '';
export function updateHud(dt) {
  const p = G.player;
  el.alive.textContent = aliveCount();
  el.kills.textContent = p.kills;
  // Storm text.
  const s = G.storm;
  let st;
  if (s.phase < 0) st = 'Storm forming';
  else if (s.state === 'final') st = 'Final circle';
  else st = `${s.state === 'shrink' ? 'Storm closing' : 'Storm closes in'} ${fmt(s.t)} · phase ${s.phase + 1}/${STORM.length}`;
  el.storm.textContent = st;
  el.storm.classList.toggle('closing', s.state === 'shrink');
  // Bars.
  setBar(el.hp, p.hp, 100);
  setBar(el.sh, p.sh, 100);
  // Hotbar.
  const key = p.sel + '|' + p.slots.map((x) => (x ? `${x.kind}${x.w ?? x.c}${x.rarity ?? ''}${x.n ?? ''}` : '-')).join(',');
  if (key !== lastHot) {
    lastHot = key;
    const cells = [`<div class="slot${p.sel === 0 ? ' sel' : ''}"><span class="n">F</span>${icon('pick')}</div>`];
    p.slots.forEach((it, i) => {
      let inner = '', bg = 'rgba(0,0,0,.45)';
      if (it) {
        const r = itemRarity(it);
        bg = `linear-gradient(160deg, ${RARITY[r].color}, ${shade(RARITY[r].color)})`;
        if (it.kind === 'gun') inner = icon(WEAPONS[it.w].kind) + `<span>${WEAPONS[it.w].name.replace('Assault Rifle', 'AR').replace('Light Machine Gun', 'LMG')}</span>`;
        else if (CONSUMABLES[it.c].throw) inner = icon(CONSUMABLES[it.c].throw) + `<span>${CONSUMABLES[it.c].name}</span><span class="q">${it.n}</span>`;
        else inner = icon('cons') + `<span>${CONSUMABLES[it.c].name}</span><span class="q">${it.n}</span>`;
      }
      cells.push(`<div class="slot${p.sel === i + 1 ? ' sel' : ''}" style="background:${bg}"><span class="n">${i + 1}</span>${inner}</div>`);
    });
    el.hotbar.innerHTML = cells.join('');
  }
  const it = p.item;
  if (it && it.kind === 'gun') {
    const W = WEAPONS[it.w];
    el.ammo.innerHTML = `${it.mag} / ${p.ammo[W.ammo]}<small>${p.reloadT > 0 ? 'Reloading…' : AMMO[W.ammo].name + ' ammo'}</small>`;
  } else el.ammo.textContent = '';
  // Materials and build pieces.
  const building = ctl.buildType >= 0;
  el.mats.innerHTML = MATS.map((m, i) => `<div class="m${building && ctl.mat === i ? ' sel' : ''}"><i style="background:#${m.color.toString(16)}"></i>${m.name}<b>${p.mats[i]}</b></div>`).join('') +
    `<div class="pieces">${['Q Wall', 'C Floor', 'V Ramp'].map((t, i) => `<span class="${ctl.buildType === i ? 'sel' : ''}">${t}</span>`).join('')}</div>`;
  void BUILD_TYPES;
  // Crosshair size follows spread.
  let spread = 6;
  if (it && it.kind === 'gun') { const W = WEAPONS[it.w]; spread = 4 + (W.spread + p.bloom) * (p.ads ? 0.55 : 1) * (p.moving > 1 ? 1.5 : 1) * 320; }
  const cs = el.cross.children;
  cs[0].style.top = -spread - 8 + 'px'; cs[1].style.top = spread + 'px';
  cs[2].style.left = -spread - 8 + 'px'; cs[3].style.left = spread + 'px';
  const scoped = p.ads && it && WEAPONS[it.w]?.scope;
  el.scope.classList.toggle('on', !!scoped);
  el.cross.style.display = building || scoped || p.state !== 'ground' || p.vehicle ? 'none' : '';
  // At the wheel: speed and the vehicle's health.
  const v = p.vehicle;
  el.veh.hidden = !v;
  if (v) {
    const kmh = Math.round(Math.abs(v.speed) * 3.6);
    const land = v.type === 'boat' && !v.afloat;
    if (kmh !== el.veh._k || v.hp !== el.veh._h || land !== el.veh._l) {
      el.veh._k = kmh; el.veh._h = v.hp; el.veh._l = land;
      el.veh.innerHTML = `<b>${kmh}</b><small>km/h</small><div class="vbar"><div style="width:${(v.hp / v.T.hp) * 100}%"></div></div>` +
        `<span>${v.T.name}${land ? ' · slow on land' : ''}</span><span class="k"><kbd>E</kbd> exit <kbd>Space</kbd> brake</span>`;
    }
  }
  // Prompt and progress.
  const pr = ctl.prompt || '';
  el.prompt.innerHTML = !pr ? ''
    : pr.startsWith('T  ') ? `<kbd>T</kbd>${escapeHtml(pr.slice(3))}`
    : pr.startsWith('Hold E  ') ? `Hold <kbd>E</kbd>${escapeHtml(pr.slice(8))}`
    : /^(Knocked|Reviving|Rebooting)/.test(pr) ? escapeHtml(pr)
    : `<kbd>E</kbd>${escapeHtml(pr)}`;
  if (ctl.promptRarity && ctl.promptRarity.kind === 'gun') el.prompt.style.color = RARITY[ctl.promptRarity.rarity].color; else el.prompt.style.color = '';
  if (p.heal) {
    const C = CONSUMABLES[p.item.c];
    el.progress.classList.add('on');
    el.progress.firstChild.style.width = (1 - p.heal.t / C.t) * 100 + '%';
    el.progress.lastChild.textContent = `Using ${C.name}`;
  } else if (p.reloadT > 0 && it && it.kind === 'gun') {
    el.progress.classList.add('on');
    el.progress.firstChild.style.width = (1 - p.reloadT / WEAPONS[it.w].reload) * 100 + '%';
    el.progress.lastChild.textContent = 'Reloading';
  } else el.progress.classList.remove('on');
  el.vignette.classList.toggle('on', p.state === 'ground' && inStorm(p.pos));
  hurtFlash = Math.max(0, hurtFlash - dt * 2);
  el.hurt.style.opacity = hurtFlash;
  hitT -= dt;
  el.hitm.style.opacity = hitT > 0 ? 1 : 0;
  // Context hint.
  if (p.state === 'bus') el.hint.textContent = G.bus.t > 1.5 ? 'Press Space to jump' : '';
  else if (p.state === 'sky') el.hint.textContent = 'Skydiving: look down + W to dive faster · Space to open glider';
  else if (p.state === 'glide' && p.pos.y - groundAt(p.pos.x, p.pos.z, p.pos.y) > PLAYER.autoGlide + 8) el.hint.textContent = 'Gliding · Space to close glider and skydive';
  else el.hint.textContent = '';
  drawMini();
  if (ctl.mapOpen) drawBig();
}

let hurtFlash = 0, hitT = 0;
export function flashHurt() { hurtFlash = 0.8; }
export function hitMarker(head) { hitT = 0.15; el.hitm.className = head ? 'head' : ''; }

export function feed(victim, killer, kind) {
  const d = document.createElement('div');
  if (kind === 'knock') {
    const d2 = document.createElement('div');
    if (killer) d2.innerHTML = `<b>${escapeHtml(killer.name)}</b> knocked ${escapeHtml(victim.name)}`; else d2.textContent = `${victim.name} was knocked`;
    if (killer?.isPlayer || victim.isPlayer || victim.mate) d2.className = 'me';
    el.feed.prepend(d2);
    while (el.feed.children.length > 6) el.feed.lastChild.remove();
    setTimeout(() => d2.remove(), 6000);
    return;
  }
  const how = { bleed: 'bled out', storm: 'was lost to the storm', fall: 'fell to their death', blast: 'was blown up', trap: 'stepped on a trap' }[kind];
  if (killer) d.innerHTML = `<b>${escapeHtml(killer.name)}</b> eliminated ${escapeHtml(victim.name)}`;
  else d.textContent = `${victim.name} ${(how || 'was eliminated').replace(/^was /, victim.isPlayer ? 'were ' : 'was ').replace('their', victim.isPlayer ? 'your' : 'their')}`;
  if (killer?.isPlayer || victim.isPlayer) d.className = 'me';
  el.feed.prepend(d);
  while (el.feed.children.length > 6) el.feed.lastChild.remove();
  setTimeout(() => d.remove(), 6000);
}

function setBar(b, v, max) {
  b.firstChild.style.width = Math.max(0, (v / max) * 100) + '%';
  b.lastChild.textContent = Math.ceil(Math.max(0, v));
}
const fmt = (t) => { t = Math.max(0, Math.ceil(t)); return `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`; };
function shade(hex) { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.round(v * 0.55); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }
export function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ---------- squad ----------
const tagV = new THREE.Vector3();
let tags = [], rows = [];
export function setupSquadHud() {
  const mates = G.actors.filter((a) => a.mate);
  const box = document.getElementById('squad'), layer = document.getElementById('mateTags');
  box.hidden = !mates.length;
  box.innerHTML = mates.map(() => `<div><span></span><i><b></b></i></div>`).join('');
  layer.innerHTML = mates.map((a) => `<div class="mateTag">${escapeHtml(a.name)}<i><b></b></i></div>`).join('');
  rows = mates.map((a, i) => ({ a, row: box.children[i], tag: layer.children[i] }));
  tags = rows;
}
export function updateSquadHud(cam) {
  if (!tags.length) return;
  const W = innerWidth, H = innerHeight;
  for (const { a, row, tag } of rows) {
    const dead = a.state === 'dead';
    const card = dead && getCards().some((c) => c.owner === a);
    row.classList.toggle('dead', dead && !card);
    row.classList.toggle('down', !!a.down);
    row.classList.toggle('card', card);
    row.firstChild.textContent = a.name + (a.down ? ' · DOWN' : card ? ' · reboot card' : '');
    row.lastChild.firstChild.style.width = Math.max(0, a.hp) + '%';
    // Name tag over their head when on screen.
    tagV.copy(a.pos); tagV.y += 2.25;
    const show = !dead && a.state !== 'bus' && G.phase !== 'menu' && tagV.distanceTo(cam.position) < 220;
    if (show) tagV.project(cam);
    if (!show || tagV.z > 1) { tag.style.display = 'none'; continue; }
    tag.style.display = '';
    tag.style.left = ((tagV.x + 1) / 2 * W).toFixed(0) + 'px';
    tag.style.top = ((1 - tagV.y) / 2 * H).toFixed(0) + 'px';
    tag.lastChild.firstChild.style.width = Math.max(0, a.hp) + '%';
  }
}

// Reboot vans (blue squares), reboot cards, and teammates (red when down).
function squadMarks(g, sx, sz, k) {
  if (!teamed()) return;
  for (const v of getVans()) {
    g.fillStyle = v.cd > 0 ? '#556' : '#2b78d6'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    g.fillRect(sx(v.x) - 4 * k, sz(v.z) - 3 * k, 8 * k, 6 * k); g.strokeRect(sx(v.x) - 4 * k, sz(v.z) - 3 * k, 8 * k, 6 * k);
  }
  for (const c of getCards()) if (!c.holder) dot(g, sx(c.x), sz(c.z), 3.5 * k, '#9fe4ff');
  for (const a of G.actors) if (a.mate && a.alive) dot(g, sx(a.pos.x), sz(a.pos.z), 4 * k, a.down ? '#ff5a5a' : '#3fa9ff');
}

function drawMini() {
  const p = G.player, g = mini, W = 200, span = p.state === 'ground' ? 200 : 520;
  const cx = p.state === 'bus' ? G.bus.pos.x : p.pos.x, cz = p.state === 'bus' ? G.bus.pos.z : p.pos.z;
  const k = W / span, sx = (x) => (x - cx) * k + W / 2, sz = (z) => (z - cz) * k + W / 2;
  g.fillStyle = '#1f7fb8'; g.fillRect(0, 0, W, W);
  g.imageSmoothingEnabled = true;
  const pxPerM = islandImg.width / (MAPR * 2);
  g.drawImage(islandImg, (cx - span / 2 + MAPR) * pxPerM, (cz - span / 2 + MAPR) * pxPerM, span * pxPerM, span * pxPerM, 0, 0, W, W);
  stormOverlay(g, sx, sz, k, W);
  if (!G.bus.done) busLine(g, sx, sz);
  for (const d of G.drops) dot(g, sx(d.x), sz(d.z), 4, '#3f9fdc');
  vehicleMarks(g, sx, sz, 1);
  squadMarks(g, sx, sz, 1);
  arrow(g, W / 2, W / 2, p.yaw, 7);
}

function drawBig() {
  const g = big, W = 900, k = W / (MAPR * 2), sx = (x) => (x + MAPR) * k, sz = (z) => (z + MAPR) * k;
  g.fillStyle = '#1f7fb8'; g.fillRect(0, 0, W, W);
  g.drawImage(islandImg, 0, 0, W, W);
  g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1;
  for (let i = 1; i < 10; i++) { g.beginPath(); g.moveTo(i * 90, 0); g.lineTo(i * 90, W); g.moveTo(0, i * 90); g.lineTo(W, i * 90); g.stroke(); }
  stormOverlay(g, sx, sz, k, W);
  if (!G.bus.done) busLine(g, sx, sz);
  g.font = '18px "Lilita One", sans-serif'; g.textAlign = 'center';
  for (const q of POIS) {
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillText(q.name, sx(q.x) + 1, sz(q.z) + 2);
    g.fillStyle = '#fff'; g.fillText(q.name, sx(q.x), sz(q.z));
  }
  for (const d of G.drops) dot(g, sx(d.x), sz(d.z), 6, '#3f9fdc');
  const p = G.player;
  const px = p.state === 'bus' ? G.bus.pos.x : p.pos.x, pz = p.state === 'bus' ? G.bus.pos.z : p.pos.z;
  vehicleMarks(g, sx, sz, 1.2);
  squadMarks(g, sx, sz, 1.5);
  arrow(g, sx(px), sz(pz), p.yaw, 11);
}

function stormOverlay(g, sx, sz, k, W) {
  const s = G.storm;
  g.save();
  g.beginPath();
  g.rect(0, 0, W, W);
  g.moveTo(sx(s.cx) + s.r * k, sz(s.cz));
  g.arc(sx(s.cx), sz(s.cz), Math.max(0.5, s.r * k), 0, Math.PI * 2, true);
  g.fillStyle = 'rgba(138,61,255,.42)';
  g.fill('evenodd');
  if (s.phase >= 0 && s.state !== 'final') {
    g.beginPath(); g.arc(sx(s.nx), sz(s.nz), Math.max(1, s.nr * k), 0, Math.PI * 2);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.setLineDash([6, 4]); g.stroke();
  }
  g.restore();
}
function busLine(g, sx, sz) {
  const b = G.bus;
  g.save(); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2; g.setLineDash([4, 6]);
  g.beginPath(); g.moveTo(sx(b.from.x), sz(b.from.z)); g.lineTo(sx(b.to.x), sz(b.to.z)); g.stroke();
  g.restore();
  dot(g, sx(b.pos.x), sz(b.pos.z), 5, '#ffd23f');
}
function dot(g, x, y, r, c) { g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fillStyle = c; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
function arrow(g, x, y, yaw, s) {
  g.save(); g.translate(x, y); g.rotate(-yaw);
  g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.7, s * 0.8); g.lineTo(0, s * 0.4); g.lineTo(-s * 0.7, s * 0.8); g.closePath();
  g.fillStyle = '#ffd23f'; g.fill(); g.strokeStyle = '#14213d'; g.lineWidth = 2; g.stroke();
  g.restore();
}

export function showHud(on) { el.hud.hidden = !on; }
export function showMap(on) { el.map.hidden = !on; }

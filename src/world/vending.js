// Vending machines (trade materials for good loot) and party piñatas
// (break one open for a pile of supplies).
import { RARITY, MATS, WEAPONS, CONSUMABLES } from '../config.js';
import { G } from '../state.js';
import { rollGun, dropLoot, itemName } from '../items.js';
import { colorPropPart, damageProp } from './structures.js';

const COST = { 2: 150, 3: 250, 4: 400 };
const machines = [];
const pinatas = [];

function gunOf(rarity) {
  for (let k = 0; k < 200; k++) {
    const g = rollGun([1, 1, 1, 1, 1]);
    if (g.rarity === rarity) return g;
  }
  return { kind: 'gun', w: 0, rarity: Math.min(rarity, 2), mag: WEAPONS[0].mag };
}

// Fresh stock for every machine each match.
export function stockMachines(props) {
  machines.length = 0;
  for (const pr of props) {
    const stock = [gunOf(2), gunOf(3), Math.random() < 0.5 ? gunOf(4) : { kind: 'cons', c: CONSUMABLES.findIndex((c) => c.name === 'Shield Potion'), n: 2 }];
    machines.push({ pr, stock, seed: Math.random() * 3, shown: -1 });
  }
}
export function setPinatas(list) { pinatas.length = 0; pinatas.push(...list); }

const rarityOf = (it) => (it.kind === 'gun' ? it.rarity : CONSUMABLES[it.c].rarity);

// The item on offer cycles every few seconds, and so does the material it costs.
export function offer(m) {
  const k = Math.floor(G.time / 4 + m.seed) % 3;
  const it = m.stock[k];
  const r = Math.max(2, rarityOf(it));
  return { k, item: it, mat: k, cost: COST[r] || 250 };
}

export function updateVending() {
  for (const m of machines) {
    if (m.pr.dead) continue;
    const o = offer(m);
    if (o.k !== m.shown) { m.shown = o.k; colorPropPart(m.pr, 'vendPanel', RARITY[rarityOf(o.item)].color); }
  }
}

export function nearMachine(a, r = 2.8) {
  for (const m of machines) if (!m.pr.dead && Math.hypot(m.pr.x - a.pos.x, m.pr.z - a.pos.z) < r && Math.abs(m.pr.y - a.pos.y) < 2.2) return m;
  return null;
}
export function nearPinata(a, r = 2.8) {
  for (const pr of pinatas) if (!pr.dead && Math.hypot(pr.x - a.pos.x, pr.z - a.pos.z) < r && Math.abs(pr.y - a.pos.y) < 2.5) return pr;
  return null;
}

export function offerText(m, a) {
  const o = offer(m);
  const can = a.mats[o.mat] >= o.cost;
  return { text: `Buy ${itemName(o.item)} · ${o.cost} ${MATS[o.mat].name}`, can, rarity: rarityOf(o.item) };
}

export function buy(m, a) {
  const o = offer(m);
  if (a.mats[o.mat] < o.cost) { if (a.isPlayer) G.onToast(`Need ${o.cost} ${MATS[o.mat].name}`, 'warn'); return false; }
  a.mats[o.mat] -= o.cost;
  const it = { ...o.item };
  if (it.kind === 'gun') it.mag = WEAPONS[it.w].mag;
  const fx = -Math.sin(m.pr.yaw || 0), fz = -Math.cos(m.pr.yaw || 0);
  dropLoot(it, m.pr.x + fx * 1.4, m.pr.y, m.pr.z + fz * 1.4);
  dropLoot({ kind: 'ammo', a: it.kind === 'gun' ? WEAPONS[it.w].ammo : 'M', n: 20 }, m.pr.x + fx * 1.4, m.pr.y, m.pr.z + fz * 1.4, 0.8);
  return true;
}

export function openPinata(pr) { damageProp(pr, 1e6); }

// Called when a piñata breaks, however it happened.
export function spillPinata(pr) {
  const y = pr.y + 0.3;
  for (let m = 0; m < 3; m++) dropLoot({ kind: 'mat', m, n: 200 }, pr.x, y, pr.z, 2);
  for (const a of ['L', 'M', 'M', 'S', 'H']) dropLoot({ kind: 'ammo', a, n: 30 }, pr.x, y, pr.z, 2.2);
  const shield = CONSUMABLES.findIndex((c) => c.name === 'Small Shield');
  const gren = CONSUMABLES.findIndex((c) => c.name === 'Grenade');
  dropLoot({ kind: 'cons', c: shield, n: 4 }, pr.x, y, pr.z, 2);
  dropLoot({ kind: 'cons', c: gren, n: 3 }, pr.x, y, pr.z, 2);
  dropLoot({ kind: 'cons', c: CONSUMABLES.findIndex((c) => c.name === 'Shield Potion'), n: 1 }, pr.x, y, pr.z, 2);
  if (G.player && Math.hypot(G.player.pos.x - pr.x, G.player.pos.z - pr.z) < 30) G.onToast('Piñata smashed!', 'loot');
}

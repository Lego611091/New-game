// Tunable game data. Distances are metres, times are seconds.

export const WORLD = 1500;          // terrain square side
export const ISLAND_R = 620;        // rough coastline radius
export const WATER_Y = -0.6;

export const CELL = 4;              // build grid, horizontal
export const LEVEL_H = 3.2;         // build grid, vertical
export const PIECE_T = 0.22;        // wall/floor thickness

export const PLAYER = {
  radius: 0.42, height: 1.8, eye: 1.6,
  run: 6.2, airControl: 0.45, gravity: 26, jump: 8.2, stepUp: 0.75,
  skyFall: 32, skySpeed: 16, glideFall: 7, glideSpeed: 17, glideAt: 55, autoGlide: 28,
};

export const RARITY = [
  { name: 'Common', color: '#b9bfc6' },
  { name: 'Uncommon', color: '#5fcf4b' },
  { name: 'Rare', color: '#3aa3ff' },
  { name: 'Epic', color: '#b65cff' },
  { name: 'Legendary', color: '#ffad1f' },
];
// Odds per rarity tier for each source.
export const ODDS = {
  floor: [32, 33, 24, 8, 3],
  chest: [15, 32, 33, 15, 5],
  drop: [0, 0, 25, 50, 25],
};

// d: damage by rarity (0 = not found at that rarity). range in metres (no damage
// beyond), fall: distance where falloff starts. spread/bloom in radians.
export const WEAPONS = [
  { name: 'Assault Rifle', ammo: 'M', d: [30, 31, 33, 0, 0], weight: 10, rof: 5.5, mag: 30, reload: 2.3, spread: 0.022, bloom: 0.009, maxSpread: 0.07, range: 240, fall: 50, hs: 1.5, kind: 'ar', auto: true },
  { name: 'Heavy Assault Rifle', ammo: 'M', d: [0, 0, 0, 35, 36], weight: 6, rof: 5.5, mag: 30, reload: 2.2, spread: 0.018, bloom: 0.009, maxSpread: 0.06, range: 250, fall: 50, hs: 1.5, kind: 'ar', auto: true },
  { name: 'Burst Rifle', ammo: 'M', d: [27, 28, 29, 30, 31], weight: 6, rof: 1.9, burst: 3, mag: 30, reload: 2.6, spread: 0.016, bloom: 0.004, maxSpread: 0.04, range: 240, fall: 50, hs: 1.5, kind: 'ar', auto: true },
  { name: 'Pump Shotgun', ammo: 'S', d: [0, 90, 95, 100, 105], weight: 8, rof: 0.7, mag: 5, reload: 4.6, spread: 0.085, bloom: 0, maxSpread: 0.085, pellets: 9, range: 36, fall: 6, hs: 2, kind: 'sg' },
  { name: 'Tactical Shotgun', ammo: 'S', d: [67, 70, 74, 0, 0], weight: 8, rof: 1.5, mag: 8, reload: 5.7, spread: 0.1, bloom: 0, maxSpread: 0.1, pellets: 9, range: 32, fall: 5, hs: 2, kind: 'sg', auto: true },
  { name: 'Tactical SMG', ammo: 'L', d: [0, 17, 18, 19, 0], weight: 7, rof: 11, mag: 25, reload: 2.2, spread: 0.04, bloom: 0.006, maxSpread: 0.09, range: 120, fall: 20, hs: 1.75, kind: 'smg', auto: true },
  { name: 'Pistol', ammo: 'L', d: [23, 24, 0, 0, 0], weight: 6, rof: 6.5, mag: 16, reload: 1.5, spread: 0.025, bloom: 0.01, maxSpread: 0.07, range: 150, fall: 25, hs: 2, kind: 'pi' },
  { name: 'Revolver', ammo: 'M', d: [54, 57, 60, 0, 0], weight: 4, rof: 0.9, mag: 6, reload: 2.2, spread: 0.01, bloom: 0.02, maxSpread: 0.05, range: 200, fall: 40, hs: 2, kind: 'pi' },
  { name: 'Light Machine Gun', ammo: 'M', d: [0, 25, 26, 0, 0], weight: 4, rof: 8, mag: 100, reload: 4.4, spread: 0.034, bloom: 0.005, maxSpread: 0.09, range: 200, fall: 40, hs: 1.5, kind: 'mg', auto: true, structMul: 1.3 },
  // Minigun: spins up for half a second before it fires, then shreds builds.
  { name: 'Minigun', ammo: 'L', d: [0, 0, 0, 18, 19], weight: 4, rof: 12, mag: 120, reload: 4.8, spread: 0.045, bloom: 0.003, maxSpread: 0.08, range: 160, fall: 30, hs: 1.5, kind: 'mg', auto: true, spin: 0.5, structMul: 1.8, slow: 0.7 },
  { name: 'Double Barrel', ammo: 'S', d: [0, 0, 0, 120, 126], weight: 3, rof: 1.6, mag: 2, reload: 3.4, spread: 0.11, bloom: 0, maxSpread: 0.11, pellets: 10, range: 20, fall: 4, hs: 1.6, kind: 'sg' },
  { name: 'Hunting Rifle', ammo: 'H', d: [0, 86, 90, 0, 0], weight: 5, rof: 0.8, mag: 1, reload: 1.9, spread: 0.004, bloom: 0, maxSpread: 0.004, range: 500, fall: 500, hs: 2.5, kind: 'sn', scope: 28 },
  { name: 'Semi-Auto Sniper', ammo: 'H', d: [0, 0, 63, 66, 70], weight: 4, rof: 1.5, mag: 10, reload: 2.6, spread: 0.005, bloom: 0.014, maxSpread: 0.03, range: 450, fall: 300, hs: 2, kind: 'sn', scope: 30 },
  { name: 'Bolt-Action Sniper', ammo: 'H', d: [0, 0, 105, 110, 116], weight: 5, rof: 0.33, mag: 1, reload: 2.6, spread: 0.002, bloom: 0, maxSpread: 0.002, range: 700, fall: 700, hs: 2.5, kind: 'sn', scope: 18 },
  // Heavy Sniper: one huge shot that also wrecks a build in a hit or two.
  { name: 'Heavy Sniper', ammo: 'H', d: [0, 0, 0, 150, 157], weight: 3, rof: 0.28, mag: 1, reload: 3.4, spread: 0.0015, bloom: 0, maxSpread: 0.0015, range: 800, fall: 800, hs: 2.5, kind: 'sn', scope: 16, structMul: 3 },
  { name: 'Rocket Launcher', ammo: 'R', d: [0, 0, 110, 116, 121], weight: 2, rof: 0.75, mag: 1, reload: 3.3, spread: 0.006, bloom: 0, maxSpread: 0.006, range: 400, fall: 400, hs: 1, kind: 'rl', speed: 60, blast: 5 },
];

export const AMMO = {
  L: { name: 'Light', drop: 18 },
  M: { name: 'Medium', drop: 20 },
  H: { name: 'Heavy', drop: 6 },
  S: { name: 'Shells', drop: 5 },
  R: { name: 'Rockets', drop: 2 },
};

// t: use time, max: stack, q: found quantity, weight: loot odds.
// hp/sh: amount, cap: ceiling it heals to.
export const CONSUMABLES = [
  { name: 'Bandage', rarity: 0, t: 3.5, max: 15, q: 5, weight: 6, hp: 15, hpCap: 75 },
  { name: 'Med Kit', rarity: 1, t: 10, max: 3, q: 1, weight: 3, hp: 100, hpCap: 100 },
  { name: 'Small Shield', rarity: 1, t: 2, max: 10, q: 3, weight: 5, sh: 25, shCap: 50 },
  { name: 'Shield Potion', rarity: 2, t: 5, max: 2, q: 1, weight: 4, sh: 50, shCap: 100 },
  { name: 'Full Restore', rarity: 4, t: 15, max: 1, q: 1, weight: 1, hp: 100, hpCap: 100, sh: 100, shCap: 100 },
  // Throwables: no use time, used with a click.
  { name: 'Grenade', rarity: 1, t: 0, max: 6, q: 3, weight: 4, throw: 'grenade' },
  { name: 'Campfire', rarity: 2, t: 0, max: 2, q: 1, weight: 2, throw: 'campfire' },
  { name: 'Spike Trap', rarity: 2, t: 0, max: 3, q: 1, weight: 3, throw: 'trap' },
];

export const MATS = [
  { name: 'Wood', hp: 150, time: 2, color: 0xc99a5b },
  { name: 'Brick', hp: 300, time: 3.5, color: 0xb5655a },
  { name: 'Metal', hp: 500, time: 5, color: 0x9aa7b3 },
];
export const MAT_CAP = 999;
export const BUILD_COST = 10;

// [wait, shrink, damage per second] and the radius each phase closes to.
export const STORM = [
  [150, 120, 1], [90, 80, 1], [70, 60, 2], [60, 50, 5],
  [45, 40, 8], [30, 35, 10], [20, 30, 10], [15, 45, 10],
];
export const STORM_R = [400, 250, 150, 85, 45, 20, 7, 0];
export const QUICK_SCALE = 0.45;

export const BOTS = 99;
export const BUS_TIME = 85;
export const BUS_HEIGHT = 170;

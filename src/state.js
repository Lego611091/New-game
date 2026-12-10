// Shared match state. Modules read and write this rather than passing
// a dozen arguments around.
export const G = {
  actors: [],
  player: null,
  time: 0,           // seconds since match start
  phase: 'menu',     // menu | bus | play | over
  quick: false,
  rockets: [],
  drops: [],         // falling supply drops
  feed: [],          // kill feed entries
  storm: null,
  bus: null,
  // Hooks set by main.js (HUD and sound).
  onKill: () => {},
  onToast: () => {},
  onPlayerHit: () => {},
  onPlayerHurt: () => {},
};

// Lobby choices: squad = you plus three bot teammates; diff = enemy bot skill.
const saved = (() => { try { return JSON.parse(localStorage.getItem('stormfall.settings') || '{}'); } catch { return {}; } })();
G.settings = { squad: false, diff: 'easy', ...saved };
export function saveSettings() { try { localStorage.setItem('stormfall.settings', JSON.stringify(G.settings)); } catch { /* ignore */ } }
export const sameTeam = (a, b) => a && b && a.team === b.team;
// Teams with someone still alive (in the blimp counts).
export const teamsLeft = () => new Set(G.actors.filter((a) => a.state !== 'dead').map((a) => a.team));

export const aliveCount = () => G.actors.reduce((n, a) => n + (a.state !== 'dead' ? 1 : 0), 0);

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

// Lobby choices: team = players per team (1 solo, 2 duos, 3 trios, 4 squads;
// your teammates are bots); diff = enemy bot skill.
const saved = (() => { try { return JSON.parse(localStorage.getItem('stormfall.settings') || '{}'); } catch { return {}; } })();
if (saved.team === undefined && saved.squad) saved.team = 4;
delete saved.squad;
G.settings = { team: 1, diff: 'easy', ...saved };
export const teamSize = () => Math.max(1, Math.min(4, +G.settings.team || 1));
export const teamed = () => teamSize() > 1;
export const teamName = () => ['Solo', 'Solo', 'Duo', 'Trio', 'Squad'][teamSize()];
export function saveSettings() { try { localStorage.setItem('stormfall.settings', JSON.stringify(G.settings)); } catch { /* ignore */ } }
export const sameTeam = (a, b) => a && b && a.team === b.team;
// Teams with someone still alive (in the blimp counts).
export const teamsLeft = () => new Set(G.actors.filter((a) => a.state !== 'dead').map((a) => a.team));

export const aliveCount = () => G.actors.reduce((n, a) => n + (a.state !== 'dead' ? 1 : 0), 0);

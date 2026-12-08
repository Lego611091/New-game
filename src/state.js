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

export const aliveCount = () => G.actors.reduce((n, a) => n + (a.state !== 'dead' ? 1 : 0), 0);

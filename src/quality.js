// Graphics quality: Low / Medium / High, or Auto (starts at Medium and steps
// down if the frame rate stays low). Saved between visits.
//   High:   mirror reflections in water, sharp shadows, full grass, full resolution
//   Medium: sky-only reflections, softer shadow map, less grass, 1x resolution
//   Low:    no shadows, no grass or leaves, reduced resolution
export const LEVELS = ['low', 'medium', 'high'];
const KEY = 'stormfall.gfx';
let choice = localStorage.getItem(KEY) || 'auto';
let level = choice === 'auto' ? 'medium' : choice;
let apply = () => {};
let acc = 0, frames = 0, slow = 0;

export function gfxChoice() { return choice; }
export function gfxLevel() { return level; }
export function onGfxChange(fn) { apply = fn; fn(level); }

export function cycleGfx() {
  const order = ['auto', 'low', 'medium', 'high'];
  choice = order[(order.indexOf(choice) + 1) % order.length];
  localStorage.setItem(KEY, choice);
  level = choice === 'auto' ? 'medium' : choice;
  slow = 0;
  apply(level);
  return choice;
}

// Called every frame during play; returns true when Auto lowered the level.
export function watchFps(dt) {
  if (choice !== 'auto') return false;
  acc += dt; frames++;
  if (acc < 2) return false;
  const fps = frames / acc;
  acc = 0; frames = 0;
  slow = fps < 40 ? slow + 1 : 0;
  if (slow >= 2 && level !== 'low') {
    level = LEVELS[LEVELS.indexOf(level) - 1];
    slow = 0;
    apply(level);
    return true;
  }
  return false;
}

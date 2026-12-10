# Stormfall Island

A third-person 3D battle royale that runs in the browser: drop from a blimp,
loot, build, and outlast 99 computer-controlled opponents inside a shrinking storm.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173, rebuilds on save
npm run build    # writes dist/ (index.html, style.css, game.js)
```

`dist/` is static; open it from any web server.

Play online: https://lego611091.github.io/New-game/ (built and deployed by
`.github/workflows/pages.yml` on every push to `main`).

## Teams and difficulty

In the lobby's Play tab, pick **Solo**, **Duos**, **Trios** or **Squads**
(teams of 1–4; your teammates are bots, and enemy bots team up the same way,
dropping, sticking and reviving together), and how sharp enemy bots are: **Easy** (default), **Normal** or
**Hard**. Teammates jump when you jump, land beside you with a rare rifle and
pump, follow you, go after whoever shoots you, and heal between fights. There
is no friendly fire. Your squad wins if it is the last team standing.

In a team you get **knocked down** instead of eliminated while a teammate is
still standing: you crawl and slowly bleed out. Hold **E** next to a downed
teammate for 5 seconds to revive them (bot teammates do the same for you).
When a teammate is eliminated they drop a **reboot card**. Walk over it
within 90 seconds, then hold **E** at a **Reboot Van** (blue boxes on the map,
one by most towns) for 4 seconds to bring them back. Bot teammates collect and
use cards too, including yours.

## Dropping in

Press **Space** to jump from the blimp. While skydiving, look down and hold
**W** to dive faster, and press **Space** to open your glider whenever you
like (it opens by itself about 28 m up). While gliding high up, **Space**
folds it again to skydive. Buildings and trees are solid in the air too.

## Weapons

Rifles (assault, heavy, burst), shotguns (pump, tactical, double barrel), a
tactical SMG, pistol and revolver, a **Light Machine Gun** (100-round drum),
the **Minigun** (holds fire to spin up for half a second, then fires 12 shots
a second, slows you while firing and tears through builds), snipers
(**Hunting Rifle**, **Semi-Auto Sniper**, **Bolt-Action Sniper**, and the
one-shot **Heavy Sniper** that also wrecks builds) and a rocket launcher.
Rarer colours hit harder; the Minigun and Heavy Sniper only come in epic and
legendary.

## Vehicles

Pickup trucks are parked beside the roads and at the edge of towns; speedboats
wait in the rivers, lakes and along the coast. Walk up and press **E** to
drive. Bot teammates within about 16 m hop into the free seats and get out
with you.

- **W / S**: gas and reverse (S brakes first), **A / D** steer, **Space**
  handbrake (slides the back out). **E** gets out.
- The camera swings back behind you when you leave the mouse alone.
- Trucks follow the ground on all four wheels, roll back down hills, take off
  from ramps and hills, and stop at cliffs and deep water. Boats are fast on
  water and crawl on land.
- Crashing into walls, trees and other vehicles damages both. Running people
  over hurts them (not teammates).
- Vehicles have health: bullets, pickaxes and explosions wear them down, and a
  wrecked one blows up and throws everyone out.

## Terrain

Roads wind across the island on smooth curves, and the ground is levelled
under them. Ground steeper than about 48° can't be walked up: you slide back
off cliffs and have to find a way round, build a ramp, or glide.

Ramps are solid: walk up the front, but the back, sides and underside block
you wherever the slab is above your knees.

## Graphics

The lobby's **Graphics** button cycles Auto / Low / Medium / High. Auto starts
at Medium and steps down if the frame rate stays under 40. High adds mirror
reflections in the water; Low turns off shadows and grass.

## Controls

| Key | Action |
| --- | --- |
| W A S D / Space | Move / jump (Space also leaves the blimp) |
| Mouse, LMB, RMB | Aim, fire, aim down sights |
| 1–5, F, wheel | Inventory slots, pickaxe |
| Q / C / V | Build wall / floor / ramp (RMB cycles wood, brick, metal) |
| E, R, G | Pick up or open, reload, drop |
| T | Edit the wall you're looking at (door, window, half wall) or turn a ramp. Your own builds only. |
| Space while falling | Redeploy the glider (from about 9 m up) |
| Hold B | Emote wheel: move the mouse to pick, release |
| E | Buy from a vending machine (price cycles wood/brick/metal), smash a piñata |
| M | Full map |
| E at a truck or boat | Drive; then W/S gas and reverse, A/D steer, Space handbrake, E to get out |

Items include grenades, campfires (heal nearby) and spike traps.

## Code layout

```
src/
  main.js            renderer, scene, match flow, frame loop
  config.js          all tuning data: weapons, rarities, storm, materials
  throwables.js      grenades, campfires, spike traps
  world/vending.js   vending machines and piñatas
  world/grass.js     swaying grass and wildflowers around the camera
  world/leaves.js    autumn leaves drifting down in the woods
  sky.js             sky, sun and clouds; afternoon to sunset over a match
  quality.js         graphics levels and the Auto frame-rate watch
  state.js           shared match state
  player.js          input, third-person camera, player actions
  bots.js            AI: drop, loot, storm rotation, combat, panic walls
  vehicles.js        trucks and boats: models, spawning, driving physics, seats, damage
  nav.js             bot pathfinding through buildings (doors, stairs) on the build grid
  combat.js          hitscan, rockets, damage, eliminations, healing
  building.js        build-grid placement (incl. ramp-rush continuation)
  items.js           loot rolls, inventory, floor loot, chests
  storm.js           circle phases, damage, supply drops
  bus.js             the drop blimp
  fx.js, audio.js    effects and synthesized sound
  entities/          actor physics, outfits, jointed instanced characters
  world/             terrain, places and roads, structures, map generation
  ui/hud.js          DOM HUD, minimap, full map
  ui/lobby.js        lobby stage, locker, career stats, matchmaking countdown
public/              index.html and style.css, copied into dist/
scripts/build.js     esbuild bundle and dev server
```

Structures (every wall, floor and ramp on the island, plus player builds) live on
a 4 m × 3.2 m grid and are drawn with instanced meshes, so the whole island costs a
few draw calls. Destroying a piece removes anything left floating.

`legacy/stormfall-2d.html` is the earlier top-down prototype.

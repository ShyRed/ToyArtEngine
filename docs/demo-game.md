# Demo game: "Windup Playroom" (working title)

**Status:** accepted (owner, 2026-11-27); M03 slice playable · **Code:** `apps/demo/` · grows with every milestone from M02

The demo is a small, complete, original game built on ToyArtEngine the way a Game Developer would
build one: it imports only the public engine API (`@toyart/engine` and its re-exports), never a
package's `src/`. It shows what the engine can do, and it is the first real user of every new
feature, so API friction shows up in the demo before it reaches Game Developers.

The sandbox (`apps/sandbox/`) stays what it is: a feature playground and the target of engine tests
and benchmarks. The demo is a game, with a beginning, an end and a reason to play.

## Concept

A wind-up toy, left behind in a quiet playroom, sets out to collect the lost parts of its friends:
gears, buttons and keys scattered across the room. The playroom is a world of toy dioramas:

- **The Tabletop** (hub): a top-down / three-quarter diorama on the big play table. Wooden blocks,
  a felt rug, a toy train track and ramps. Collected parts open the way to new areas.
- **Shelf levels** (side-scrolling): platforming along bookshelves, window sills and the toy chest:
  gaps between books, sloped book spines, moving drawer platforms, one-way shelf edges.
- **The toy-box boss**: one boss fight at the end, a large clockwork toy whose patterns are telegraphed
  with big, readable motion.

Toy enemies: a wind-up mouse that charges in straight lines, paper planes that glide in arcs, a
spinning top that bounces off walls. Every enemy is a toy, every hit is a bonk, nothing is violent.

The look follows `docs/art-style/`: the hub uses the Diorama preset, the shelf levels the Storybook
preset. No character, place, music or design is borrowed from an existing game; describe the demo in
the neutral terms of the art-style docs.

## Scope

About 15 to 30 minutes of play: the hub, 3 to 4 shelf levels, one boss. Collectibles per level
(main parts plus optional bonus buttons) give a reason to replay.

| Rule              | Decision                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------- |
| Location          | `apps/demo/` (Vite app run through Deno, like the sandbox), public engine API only            |
| Content authoring | Level data in code until the editor exists (M08); built and tuned in the F1 editor afterwards |
| Procedural parts  | Cosmetic decoration from M11, generated layouts (critical Generators) from M12 where they fit |
| Multiplayer       | Single-player until M09; 2 to 4 player drop-in co-op afterwards; shared Open World hub at M13 |
| Assets            | Procedural or self-made only (meshes, textures, sound, music); no third-party asset packs     |
| Tests             | Headless smoke tests per slice (`*_test.ts`), one Playwright path through the demo            |

## Slices per milestone

Each milestone PR adds the slice below, using that milestone's features. A slice may be graybox (plain
shapes, flat colors) until the milestone that brings the matching feature.

| Milestone | Demo slice                                                                                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M02       | `apps/demo/` exists. Graybox Tabletop (top-down controller, dash, ramps) and Shelf 1 (platformer controller: gaps, slopes, moving and one-way platforms); gears as trigger pickups; a three-quarter camera following the player and the side-scroller camera; rumble on landing |
| M03       | Done: Diorama look for the Tabletop, Storybook look for the shelves; toy materials (lacquered wood, felt, vinyl); outlines; Quality Presets                                                                                                                                     |
| M04       | Hub and levels as Level/Prefab JSON; animated wind-up toy and enemies; Asset IDs                                                                                                                                                                                                |
| M05       | Title screen, HUD (parts counter), pause menu, input glyphs, two languages                                                                                                                                                                                                      |
| M06       | Progress stored on the server (guest account) through the dev host                                                                                                                                                                                                              |
| M07       | The demo runs against packed engine packages, as a template game does                                                                                                                                                                                                           |
| M08       | Shelf 2 authored in the F1 editor; existing levels tuned there                                                                                                                                                                                                                  |
| M09       | Drop-in co-op for 2 to 4 players in a Room                                                                                                                                                                                                                                      |
| M10       | Pickups as server-validated Game Actions; Saves; shared ownership of pushable toy blocks                                                                                                                                                                                        |
| M11       | Procedural dressing: toy blocks, rug patterns, plants on the window sill                                                                                                                                                                                                        |
| M12       | A seeded, generated "toy chest" challenge level (critical Generator)                                                                                                                                                                                                            |
| M13       | The Tabletop grows into the whole playroom floor as a small shared Open World                                                                                                                                                                                                   |
| M14       | Toy sound effects (wind-up clicks, boings, felt thumps) and spatial audio                                                                                                                                                                                                       |
| M15       | Adaptive procedural music per area                                                                                                                                                                                                                                              |
| M16       | Shelf 3 and 4 and the toy-box boss, built with the Gameplay Kit; default screens                                                                                                                                                                                                |
| M17       | Deployable demo (Docker image, deploy guide)                                                                                                                                                                                                                                    |
| M18       | Touch controls, mobile `low` preset, accessibility options                                                                                                                                                                                                                      |
| M19       | Polish; the demo is the 1.0 showcase                                                                                                                                                                                                                                            |

## Current state: the M02 slice

`deno task dev:demo` serves the demo on port 5174; `deno task build` builds it with the sandbox.

- **Tabletop** (`src/levels/tabletop.ts`, `topDown` Perspective, three-quarter camera following the
  wind-up toy): a 24 m × 16 m play table with a wooden-block border, a felt rug, a toy train track as
  low walls with a crossing, a book stack with two ramps, two dash lanes on books 1.5 m above the
  table with 2.5 m gaps only a dash crosses, 6 gears and a portal that opens with 3 gears.
- **Shelf 1** (`src/levels/shelf_one.ts`, `sideScroller` Perspective, side-scroller camera clamped to
  the shelf): book gaps of 2 m and 3 m, book spines at 22.5° and 45°, a sliding drawer and a drawer
  lift (Moving Platforms), three one-way shelf edges, 5 gears and the `shelfGoal` portal back to the
  Tabletop. A fall through a gap respawns the toy at the start.
- **Gameplay** (`src/demo_plugin.ts`, one System per file in `src/systems/`): gears are Triggers on
  layer `pickup` remembered by name in the `progress` Resource, so collected gears stay collected across
  Level loads; portals request their target Level at the next Tick boundary; a landing faster than
  3 m/s plays the `thud` Haptic Preset and adds Trauma to the camera; a pickup plays `tick`.
- **HUD**: an HTML gear counter over the canvas (`src/hud/gear_counter.ts`).
- **Tests**: headless smoke tests (`src/demo_smoke_test.ts` and friends) and the Playwright route
  `e2e/demo.e2e.ts` (dash, three gears, portal, a shelf gear), whose route also runs headless
  (`src/demo_route_test.ts`).

## M03 additions: the look

- **Style per Level:** the Tabletop is `style: "diorama"`, Shelf 1 `style: "storybook"`; the portal
  switch changes the style at the Level load.
- **Materials:** table top and block border lacquered `wood`, the rug `felt`, the train track
  `paintedMetal`, books `paper` and `fabric`; shelf boards and drawers `wood`; the wind-up toy
  `vinyl`, gears `collectible`. Every color is a Shared Palette Slot, so both Levels render under
  either Style Preset.
- **Readability and feel:** the toy is a `player` (outlined in Diorama; rim, back light and blob
  shadow in Storybook), gears are `collectible` (outlined, spinning and bobbing), portals
  `interactive`. The toy squashes on landing with the active preset's amounts and hops when it walks;
  a collected gear squashes, bursts and then despawns; fast landings puff.
- **Shelves backdrop:** Paper Cutout stars, clouds and a paper window with hills on Parallax Layers.
- **HUD:** an HTML Quality Preset menu (Low/Medium/High) next to the gear counter.

## Controls (keyboard / gamepad)

| Action     | Keyboard      | Gamepad         | Notes                                     |
| ---------- | ------------- | --------------- | ----------------------------------------- |
| `move`     | WASD / arrows | left stick      | Top-down: 2D move; side-scroller: X only  |
| `jump`     | Space         | `Gamepad.South` | Hold for full height, tap for a short hop |
| `dash`     | Shift         | `Gamepad.R1`    | Top-down only                             |
| `interact` | E             | `Gamepad.West`  | Wind up a toy, open a lid                 |
| `pause`    | Escape        | `Gamepad.Start` | From M05                                  |

`move`, `jump`, `interact` and `dash` are the input defaults of `@toyart/input` (`dash` is an input
default since M02); the demo adds `pause` when M05 brings it.

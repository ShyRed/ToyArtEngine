# Demo game: "Windup Playroom" (working title)

**Status:** accepted (owner, 2026-11-27) · **Code:** `apps/demo/` · grows with every milestone from M02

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

| Milestone | Demo slice                                                                                                                                                                                                                              |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M02       | `apps/demo/` exists. Graybox Tabletop (top-down controller, dash, ramps) and Shelf 1 (platformer controller: gaps, slopes, moving and one-way platforms); gears as trigger pickups; follow and side-scroller cameras; rumble on landing |
| M03       | Diorama look for the Tabletop, Storybook look for the shelves; toy materials (lacquered wood, felt, vinyl); outlines; Quality Presets                                                                                                   |
| M04       | Hub and levels as Level/Prefab JSON; animated wind-up toy and enemies; Asset IDs                                                                                                                                                        |
| M05       | Title screen, HUD (parts counter), pause menu, input glyphs, two languages                                                                                                                                                              |
| M06       | Progress stored on the server (guest account) through the dev host                                                                                                                                                                      |
| M07       | The demo runs against packed engine packages, as a template game does                                                                                                                                                                   |
| M08       | Shelf 2 authored in the F1 editor; existing levels tuned there                                                                                                                                                                          |
| M09       | Drop-in co-op for 2 to 4 players in a Room                                                                                                                                                                                              |
| M10       | Pickups as server-validated Game Actions; Saves; shared ownership of pushable toy blocks                                                                                                                                                |
| M11       | Procedural dressing: toy blocks, rug patterns, plants on the window sill                                                                                                                                                                |
| M12       | A seeded, generated "toy chest" challenge level (critical Generator)                                                                                                                                                                    |
| M13       | The Tabletop grows into the whole playroom floor as a small shared Open World                                                                                                                                                           |
| M14       | Toy sound effects (wind-up clicks, boings, felt thumps) and spatial audio                                                                                                                                                               |
| M15       | Adaptive procedural music per area                                                                                                                                                                                                      |
| M16       | Shelf 3 and 4 and the toy-box boss, built with the Gameplay Kit; default screens                                                                                                                                                        |
| M17       | Deployable demo (Docker image, deploy guide)                                                                                                                                                                                            |
| M18       | Touch controls, mobile `low` preset, accessibility options                                                                                                                                                                              |
| M19       | Polish; the demo is the 1.0 showcase                                                                                                                                                                                                    |

## Controls (keyboard / gamepad)

| Action     | Keyboard      | Gamepad         | Notes                                     |
| ---------- | ------------- | --------------- | ----------------------------------------- |
| `move`     | WASD / arrows | left stick      | Top-down: 2D move; side-scroller: X only  |
| `jump`     | Space         | `Gamepad.South` | Hold for full height, tap for a short hop |
| `dash`     | Shift         | `Gamepad.R`     | Top-down only                             |
| `interact` | E             | `Gamepad.West`  | Wind up a toy, open a lid                 |
| `pause`    | Escape        | `Gamepad.Start` | From M05                                  |

`move`, `jump` and `interact` are the input defaults of `@toyart/input`; the demo adds `dash` (and
`pause` until M05 brings it).

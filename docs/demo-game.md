# Demo game: "Windup Playroom" (working title)

**Status:** accepted (owner, 2026-11-27); M22 showcase slice playable · **Code:** `apps/demo/` · grows with every milestone from M02

The demo is a small, complete, original game built on ToyArtEngine the way a Game Developer would
build one: it imports only the public engine API, `@toyart/engine` and its public subpaths
(`@toyart/engine/vite` in `vite.config.ts`, `@toyart/engine/preact` for Preact UI), never another
package or a package's `src/`. It shows what the engine can do, and it is the first real user of every new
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

The 1.0 showcase (M22) is three Levels with a beginning and an end: the Tabletop, Shelf One and the
Windowsill, about 5 to 10 minutes of play that close with a "Thanks for playing" banner. The full
design, about 15 to 30 minutes with the hub, 3 to 4 shelf levels and one boss, is the
[v1.x list](#v1x-after-the-showcase). Collectibles per level (main parts plus optional bonus
buttons) give a reason to replay.

| Rule              | Decision                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Location          | `apps/demo/` (Vite app run through Deno, like the sandbox), public engine API only                                                 |
| Content authoring | Levels and Prefabs are JSON under `apps/demo/content/` from M04; edited in the F1 editor from M08                                  |
| Procedural parts  | Cosmetic decoration from M11, generated layouts (critical Generators) from M12 where they fit                                      |
| Multiplayer       | Single-player until M09; 2 to 4 player drop-in co-op afterwards; shared Open World hub at M13; 2 to 4 Players on one screen at M20 |
| Assets            | Procedural or self-made only (meshes, textures, sound, music); no third-party asset packs                                          |
| Tests             | Headless smoke tests per slice (`*_test.ts`), one Playwright path through the demo                                                 |

## Slices per milestone

Each milestone PR adds the slice below, using that milestone's features. A slice may be graybox (plain
shapes, flat colors) until the milestone that brings the matching feature.

| Milestone | Demo slice                                                                                                                                                                                                                                                                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M02       | `apps/demo/` exists. Graybox Tabletop (top-down controller, dash, ramps) and Shelf 1 (platformer controller: gaps, slopes, moving and one-way platforms); gears as trigger pickups; a three-quarter camera following the player and the side-scroller camera; rumble on landing                                                                                                     |
| M03       | Done: Diorama look for the Tabletop, Storybook look for the shelves; toy materials (lacquered wood, felt, vinyl); outlines; Quality Presets                                                                                                                                                                                                                                         |
| M04       | Done: Tabletop and Shelf 1 as Level and Prefab JSON referenced by Asset ID; the animated wind-up toy as the Player; wind-up mice that patrol and bonk; engine Level Portals with Spawn Points                                                                                                                                                                                       |
| M05       | Done: title screen, HUD (parts counter), pause menu, input glyphs, two languages                                                                                                                                                                                                                                                                                                    |
| M06       | The demo's Local Settings mirror to the Account whenever a server serves it (no account UI); the demo stays Vite-only (`dev:demo`) until M07 puts it behind a server. Progress on the server waits for Saves (M10)                                                                                                                                                                  |
| M07       | The demo runs against packed engine packages, as a template game does                                                                                                                                                                                                                                                                                                               |
| M08       | Shelf 2 authored in the F1 editor; existing levels tuned there                                                                                                                                                                                                                                                                                                                      |
| M09       | Drop-in co-op for 2 to 4 players in a Room                                                                                                                                                                                                                                                                                                                                          |
| M10       | Pickups as server-validated Game Actions; Saves; shared ownership of pushable toy blocks                                                                                                                                                                                                                                                                                            |
| M11       | Procedural dressing: toy blocks, rug patterns, plants on the window sill                                                                                                                                                                                                                                                                                                            |
| M12       | A seeded, generated "toy chest" challenge level (critical Generator)                                                                                                                                                                                                                                                                                                                |
| M13       | The Tabletop grows into the whole playroom floor as a small shared Open World                                                                                                                                                                                                                                                                                                       |
| M14       | Toy sound effects (wind-up clicks, boings, felt thumps) and spatial audio                                                                                                                                                                                                                                                                                                           |
| M15       | Adaptive procedural music per area                                                                                                                                                                                                                                                                                                                                                  |
| M16       | Moved to v1.x: Shelf 3 and 4 and the toy-box boss, built with the Gameplay Kit                                                                                                                                                                                                                                                                                                      |
| M17       | Deployable demo (Docker image, deploy guide)                                                                                                                                                                                                                                                                                                                                        |
| M18       | Touch controls, mobile `low` preset, accessibility options                                                                                                                                                                                                                                                                                                                          |
| M19       | Polish of the M22 showcase for 1.0                                                                                                                                                                                                                                                                                                                                                  |
| M20       | Done: local co-op for two (`localPlayers: { max: 2 }`): a face button on a second gamepad drops Player 2 in beside Player 1; one Group Camera on both Levels (push on the Tabletop, catch-up along +X on Shelf 1); a parts counter per Player in their HUD panel; a fall respawns beside the other Player; landing rumble on that Player's pad; "Player 2 leaves" in the pause menu |
| M22       | Done: the showcase: Tabletop and Shelf One at the playroom scale under the Look Target rules, the new Windowsill Level with the closing wind-up key, the Player and the mice as Toy Figures, the Screens v2 title over a live backdrop, HUD kit v2 and a dialogue-style play hint                                                                                                   |

## The M02 slice

`deno task dev:demo` serves the demo on port 5174; `deno task build` builds it with the sandbox.

- **Tabletop** (since M04 `content/levels/tabletop.level.json`, `topDown` Perspective, three-quarter camera following the
  wind-up toy): a 24 m × 16 m play table with a wooden-block border, a felt rug, a toy train track as
  low walls with a crossing, a book stack with two ramps, two dash lanes on books 1.5 m above the
  table with 2.5 m gaps only a dash crosses, 6 gears and a portal that opens with 3 gears.
- **Shelf 1** (since M04 `content/levels/shelf-one.level.json`, `sideScroller` Perspective, side-scroller camera clamped to
  the shelf): book gaps of 2 m and 3 m, book spines at 22.5° and 45°, a sliding drawer and a drawer
  lift (Moving Platforms), three one-way shelf edges, 5 gears and the `shelfGoal` portal back to the
  Tabletop. A fall through a gap respawns the toy at the start.
- **Gameplay** (`src/demo_plugin.ts`, one System per file in `src/systems/`): gears are Triggers on
  layer `pickup` remembered in the `progress` Resource (by Stable ID since M04), so collected gears
  stay collected across Level loads; portals request their target Level at the next Tick boundary; a landing faster than
  3 m/s plays the `thud` Haptic Preset and adds Trauma to the camera; a pickup plays `tick`.
- **HUD**: an HTML gear counter over the canvas (`src/hud/gear_counter.ts`; replaced in M05 by the
  parts counter in an Overlay Slot).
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
- **HUD:** an HTML Quality Preset menu (Low/Medium/High) next to the gear counter (replaced in M05 by
  the Graphics stepper of the pause menu).

## M04 additions: content as data

- **Project and content.** `apps/demo/toyart.project.ts` exports `demoProject` (the Plugin
  `demo`, the Level Scripts `tabletop` and `shelfOne`, start Level `level.tabletop`); `main.ts`
  passes it to `createGame({ project })`, and the headless tests, `deno task assets:import` and
  `deno task schemas` read the same object. The M03 Level code (`src/levels/tabletop.ts`,
  `shelf_one.ts`, the graybox builders) is replaced by `content/levels/*.level.json` and nine
  Prefabs in `content/prefabs/` (blocks, books, gears, the portal, a moving shelf board, the Player
  and the mouse), converted once from the M03 code.
- **Animated wind-up toy.** The Player is the skinned toy `mesh.char-windup-player` (generated by
  `deno task assets:generate`, imported with Meshopt) with the Animation Graph
  `anim.windup-player`: idle, walk and run blended by speed, jump, fall, land, `hurt` on the trigger
  `bonked` and `victory` when the last gear of a Level is collected. Footstep events become dust
  puffs (`demo.footstepPuffs`).
- **Wind-up mice.** One mouse patrols the Tabletop and two patrol Shelf 1, animated on twos
  (`steppingFps: 12`). A mouse bonks a Player that comes within 0.7 m (knockback, `hurt` on both
  toys, 1 s cooldown); jumping over it is safe and a bonk costs nothing.
- **Portals and Spawn Points.** The engine's `levelPortal` replaces the demo's own portal System; a
  demo `gearGate` keeps the Tabletop portal shut until 3 gears are collected. The switch holds Ticks
  while the next Level's documents load, so the route replays exactly, and the Player stands at the
  Level's Spawn Point.
- **Hot reload.** In dev, saving a file under `content/` updates the running Game at the next Tick
  boundary without a page reload.
- **Tests.** `demo_levels_test.ts` and `demo_levels_save_test.ts` load both Levels from JSON and
  save them back; `demo_mouse_test.ts` covers patrol and bonk; the route test runs with
  `stepAsync`; `demo.e2e.ts` asserts two skinned models and reaches Shelf 1 through the Level Portal.

## M05 additions: menus, HUD and languages

- **Title screen** (`src/ui/title_screen.ts`, Screen `demo.title`): `main.ts` pushes it before
  `start()`, so its `menu` Binding Context and Tick Hold apply at once and the loaded Tabletop stays
  frozen behind it until Play. It shows the game name, Play (focused), a language Choice Stepper and
  "Press <Glyph> to start" (touch Players read "Tap Play"). Escape and gamepad Start do nothing there
  (`dismissible: false`). `index.html` keeps a static splash until `start()` resolves.
- **HUD** (`src/ui/demo_ui_plugin.ts`): the parts counter `#parts-counter` (`hudCounter`, top right,
  with plural text in both languages) and a controls hint at the bottom for the first 10 s of play:
  move and dash on the Tabletop, move and jump on the shelves. The M02 gear counter and the M03
  Quality menu are gone.
- **Pause menu** (`src/ui/pause_menu.ts`, Screen `demo.pause`, opened with
  `ui.screens.openOn("pause", …)` by Escape or gamepad Start): Resume, a Graphics Choice Stepper
  (Automatic / Low / Medium / High, saved in Local Settings), the language stepper (System language /
  English / Deutsch), a read-only Controls list with Glyphs and Back to title. One Focus Group, no
  native select; phone Players open it with the touch pause button that `openOn` mounts.
- **Input glyphs**: every hint uses `<toy-glyph>` and switches with the Active Device; the demo
  ships its own felt-patch Glyph Set `content/glyphs/felt.glyphs.json` (`data.glyphs-felt`, path
  data only, self-made) over the engine defaults.
- **Two languages**: `content/strings/en.strings.json` and `de.strings.json`, listed in
  `toyart.project.ts` (`ui: { strings, glyphs }`); the choice persists across reloads.
- **Tests**: `title_screen_test.ts`, `pause_menu_test.ts`, `play_hint_test.ts`, `strings_test.ts`
  (tables agree, plurals for 0, 1 and 2 parts) and `index_html_test.ts`; `demo_smoke_test.ts` checks
  that the title Screen holds Ticks and that the counter follows a gear; `demo.e2e.ts` plays title →
  Play with Enter, the route, Escape to pause, axe on the pause menu, the Graphics stepper and German
  ("Weiter"), keyboard only.

## M06 notes: the server

M06 changes no demo code. The engine's settings mirror (`createGame({ account })`, on by default
in the browser) restores a Session through the refresh cookie and keeps the Graphics and language
choices on the Account whenever the demo is served by a ToyArtEngine server. Under
`deno task dev:demo` there is no server: the restore finds nothing (TAE8001, one warning) and the
demo runs on its Local Settings as before. The account Screen lives in the sandbox; the demo gets
its first server (and the Guest Account flow) with M07's template and its Saves with M10.

## M22 additions: the showcase

M22 turns the demo into the engine's showcase (contract `docs/architecture/m22-runtime-api.md`
§17): three finished Levels, a closing beat and the current look.

- **Playroom scale and Looks.** The Tabletop (Diorama, Lighting Mood `warm-afternoon`) and Shelf
  One (Storybook, `golden-backlight`) keep every gear, portal, lane, rail and mouse path at its
  Stable ID and position, so the route and its tests replay as before. They gain contact shadows
  under blocks, stacks, lanes and books and decor from the demo's own Recipes in
  `content/recipes/` (`toyPrimitive@2` and `decorScatter` steps): a toy train (engine, chimney,
  two cars) on the rails, a spinning top, table clutter of crayons, marbles and small blocks, ten
  standing books and a potted fern on the shelf.
- **The Windowsill** (`content/levels/windowsill.level.json`, `level.windowsill`, `topDown`,
  Diorama with the Mood `bright-noon`): Shelf One's exit portal now leads here. A sunlit sill
  20 m × 6 m with a window behind it, seven clay pots with Nature Recipes v2 plants (flower
  clusters, cacti, ferns, a bush, mushrooms), a seed tray holding a Grass Field and a pebble
  scatter. A short route of three gears (`windowsill-gear-1` to `-3`) leads east to the wind-up key
  (`prefab.windup-key`, Component `windupKey`): picking it up sets `progress.windupKeyFound`,
  plays the burst, sound and `victory`, and the thanks banner (`src/ui/thanks_banner.ts`, keys
  `end.thanks` and `end.found`) reads "Thanks for playing!". A portal behind the key goes back to
  the Tabletop. The demo now has 14 gears.
- **Toy Figures.** The Player (`prefab.windup-player`) is a humanoid `toyFigure` in the hero
  slots with a beanie, button eyes and a smile; the mice are `critter` figures. Each carries a
  spinning wind-up key child Entity on its back. Both use the engine's figure graph
  `anim.toy-figure`: a bonk fires `hurt`, the last gear of a Level fires `victory`, and footstep
  puffs follow the distance walked (Component `footsteps`, one puff per 0.7 m stride) since the
  figure clips carry no footstep events.
- **Screens v2 title.** The title menu sits on a plate over the left of the view
  (`toy-title`, styled with the UI tokens in `index.html`), Play carries
  `data-toy-default-focus`, and the Tabletop behind it is a live backdrop: the camera slowly circles
  its floor point at 4°/s on real time through the renderer's `currentView` / `setViewOverride`
  (`src/ui/title_backdrop.ts`); at `low` Quality one settled still Frame is held instead.
- **HUD kit v2 and dialogue v2.** The parts counter shows the engine's cog icon on the HUD plate;
  the play hint is laid out as a dialogue box (a key portrait, the speaker plate "Windup" and the
  hint line).
- **Level names.** The String Tables add `level.tabletop`, `level.shelf-one` and
  `level.windowsill` in English and German, which the engine reads as each Level's display name.
- **Size.** `src/demo_level_size_test.ts` keeps each Level with every Recipe it reaches
  (transitively, from the demo and the engine presets) within 150 kB gzip.
- **Tests.** `demo_levels_test.ts` gains the windowsill route headless (three gears, the key, the
  portal home); `demo_smoke_test.ts` plays the journey through all three Levels and checks the Toy
  Figures; `title_backdrop_test.ts`, `thanks_banner_test.ts` and `demo_level_size_test.ts` are
  new.

## v1.x: after the showcase

These parts of the design wait until after 1.0:

- **More shelves:** Shelf 2 to 4 (book gaps, drawers and one-way edges with the Gameplay Kit's
  Spawners and platformer enemies: paper planes and a bouncing spinning top).
- **The toy-box boss:** the large clockwork toy with telegraphed patterns.
- **The hub:** the Tabletop as the hub that collected parts open, then the whole playroom floor as
  a small shared Open World, and the generated "toy chest" challenge Level.

## Controls (keyboard / gamepad)

| Action     | Keyboard      | Gamepad         | Notes                                          |
| ---------- | ------------- | --------------- | ---------------------------------------------- |
| `move`     | WASD / arrows | left stick      | Top-down: 2D move; side-scroller: X only       |
| `jump`     | Space         | `Gamepad.South` | Hold for full height, tap for a short hop      |
| `dash`     | Shift         | `Gamepad.R1`    | Top-down only                                  |
| `interact` | E             | `Gamepad.West`  | Wind up a toy, open a lid                      |
| `pause`    | Escape        | `Gamepad.Start` | Engine default since M05; opens the pause menu |

`move`, `jump`, `interact`, `dash` and `pause` are the input defaults of `@toyart/input` (`dash` since
M02, `pause` since M05), so the demo binds nothing itself. In menus the engine's `menu` Binding
Context applies: arrows or WASD, D-pad or left stick move focus; Enter, Space or `Gamepad.South`
confirm; Escape, Backspace, `Gamepad.East` or `Gamepad.Start` go back. The demo has no rebinding
screen yet (the sandbox has one); Bindings changed through `input.bindings` persist in Local
Settings.

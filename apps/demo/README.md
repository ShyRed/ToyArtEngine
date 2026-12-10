# Windup Playroom (demo game)

A small game built on ToyArtEngine the way a Game Developer builds one: it imports only
`@toyart/engine` and its public subpaths (`@toyart/engine/vite` in `vite.config.ts`;
`@toyart/engine/preact` is allowed too, the demo's menus do not need it). Design and milestone
plan: [docs/demo-game.md](../../docs/demo-game.md).

```sh
deno task dev:demo     # from the repository root: http://localhost:5174
deno task build        # builds the sandbox and the demo (apps/demo/dist, content in dist/content/)
```

Controls: WASD / arrows / left stick move, Space / South jumps (Shelf 1), Shift / R1 dashes
(Tabletop), Escape / Start opens the pause menu (on phones: the pause button top right). In menus,
arrows / D-pad / left stick move, left / right change a setting, Enter / South confirms, Escape /
East goes back. Dev builds add the developer tools: F2 (Dev Tools), F3 (profiler), Shift+F2
(Network) and Backquote (console) toggle panels in the Tool Dock, and F4 the physics debug view.

## Menus, HUD and languages (M05)

All UI is HTML in the engine's Overlay over the canvas, built with the public UI API only
(`defineScreen`, `choiceStepper`, `hudCounter`, `ui.screens.openOn`, `<toy-glyph>`, String
Table keys in `data-toy-text`). Every text comes from a String Table, so a language switch
re-renders it within one Frame.

- **Title screen** (`src/ui/title_screen.ts`, Screen `demo.title`): `main.ts` pushes it before
  `game.start()`, so Ticks hold from the first Frame and the title shows over the loaded Tabletop;
  the static splash in `index.html` covers the start-up load. Play (focused), the Language stepper
  and "Press <Glyph> to start" (the Glyph follows the device; touch Players read "Tap Play").
  Escape and Start do nothing here (`dismissible: false`).
- **HUD** (`src/ui/demo_ui_plugin.ts`): the parts counter top right (`#parts-counter`, "4 parts of
  14", with the cog icon (M22), one DOM write per collected gear) and, for the first 10 s of play, a controls hint at the
  bottom ("<Glyph> Move <Glyph> Dash" on the Tabletop, "... Jump" on Shelf 1).
- **Pause menu** (`src/ui/pause_menu.ts`, Screen `demo.pause`): `ui.screens.openOn("pause", …)`
  opens it on Escape / Start (and the touch pause button). It holds Ticks and pushes the `menu`
  Binding Context, which releases held gameplay Actions. Resume, a Graphics stepper (Automatic /
  Low / Medium / High: `settings.update({ quality })`, remembered across reloads), the Language
  stepper, a read-only Controls list (each Action with its Glyph) and Back to title. No native
  `<select>`: steppers work with keyboard, gamepad, mouse and touch.
- **Languages**: `content/strings/en.strings.json` and `de.strings.json` (`data.strings-en`,
  `data.strings-de`, listed in `toyart.project.ts`). "System language" follows the browser; a
  picked language is stored in Local Settings. `deno task assets:import` checks that both tables
  have the same keys and arguments.
- **Glyphs**: `content/glyphs/felt.glyphs.json` (`data.glyphs-felt`) is the demo's own Glyph Set:
  hand-cut felt touch buttons and a felt Start pill, drawn as path data (never markup). Every other
  control uses the engine's vendor-neutral default Glyphs.
- **Headless UI tests**: `src/testing/fake_document.ts` is a small fake document; passing it as
  `createGame({ headless: true, ui: { document } })` gives the tests the whole Overlay
  (`src/testing/demo_ui_test_kit.ts`). Menu input is injected as menu Actions.

## Content as data (M04)

Both Levels and every piece in them are JSON documents in `content/`, referenced by Asset ID. The
code holds only what data cannot say: Components, Systems and two Level Scripts.

- **Project.** `toyart.project.ts` exports `demoProject`: the Plugin `demo`, the Level Scripts and
  the first Level (`level.tabletop`). `main.ts` passes it to `createGame({ project })`; the headless
  tests, `deno task assets:import` and `deno task schemas` read the same object.
- **Levels.** `content/levels/tabletop.level.json` (`level.tabletop`: top-down, Diorama),
  `shelf-one.level.json` (`level.shelf-one`: side-scroller, Storybook) and, since M22,
  `windowsill.level.json` (`level.windowsill`: top-down, Diorama; potted plants, a Grass Field
  tray, three gears and the closing wind-up key). Decor Recipes live in `content/recipes/`. Each entry has a Stable ID
  (`"id"`); most entries are Prefab instances (`"$prefab"`) that patch a position and a size.
  `$schema` points at the generated `content/schemas/`, so an editor completes and checks them.
- **Prefabs.** `content/prefabs/`: `prefab.block` (a wooden toy block) with its variants
  `prefab.book` and `prefab.block-felt` (drawn only), `prefab.gear` and its upright variant,
  `prefab.portal` (sensor, `levelPortal`, pad and arch children), `prefab.shelf-board-moving` (a
  sliding drawer), `prefab.windup-player` and `prefab.windup-mouse`.
- **Toy Figures (M22).** The Player is a humanoid `toyFigure` and the mice are critters, each with
  a spinning wind-up key child on its back; the engine generates their mesh and plays the figure
  graph `anim.toy-figure` (`hurt` on a bonk, `victory` on the last gear of a Level).
  `demo.footstepPuffs` puffs `runDust` every 0.7 m walked (Component `footsteps`). The older
  skinned toys and `content/anim/` stay imported but are no longer placed.
- **Wind-up mice.** `prefab.windup-mouse` (one on the Tabletop, two on Shelf 1) is a small
  Character Controller.
  `demo.mousePatrol` rolls it between `windupMouse.from` and `.to`; `demo.mouseBonk` knocks a Player
  that comes within `BONK_REACH` back (`BONK_AWAY_SPEED` away, `BONK_UP_SPEED` up, tuned in
  `src/enemies/mouse_bonk.ts`) and plays `hurt` on both toys. A bonk costs nothing.
- **Portals.** The engine's `levelPortal` requests the target Level (with a fade); while the Level's
  documents load, Ticks hold, so the switch Tick never depends on load time. A `gearGate`
  (`demo.gearGates`) keeps the Tabletop portal shut until 3 gears are collected. Both Levels place
  the Player at their Spawn Point (`spawn-default`).
- **Progress.** `progress` remembers gears by Stable ID (unique across the demo); the Level Scripts
  `tabletop` and `shelfOne` (`src/levels/level_scripts.ts`) remove the gears already collected.
- **Hot reload.** In dev, saving a file in `content/` updates the running Game at the next Tick
  boundary without a page reload (the Player keeps its place).

After changing a document, run `deno task assets:import` (it checks every reference and updates
`content/assets.manifest.json`); after changing a Component, run `deno task codegen` (it
regenerates `content/schemas/`).

## The look (M03)

- **Style per Level.** The Tabletop's `settings.style` is `"diorama"`, Shelf 1's `"storybook"`.
  The portal's Level switch applies the new Style Preset at the load (instant: the fade already
  hides the cut).
- **Toy materials.** Every piece names a palette slot and a Material Family: lacquered `wood` for
  the table, boards, bookends and drawers, a `felt` rug with felt tufts, `paintedMetal` train
  rails, `paper` and `fabric` books, `glossyPlastic` toy blocks, gold `collectible` gears and an
  `emissive` portal pad; the toys bring their imported `vinyl`, `felt` and `paintedMetal`
  materials. Every color is in `SHARED_PALETTE_SLOTS`, so both Levels render under either preset
  and every blend of the two.
- **Readability Roles.** `readability: { role }` tells the preset what to outline and what gets a
  blob shadow: the Player's toy is `player`, mice are `hazard`, gears `collectible`, portal pads
  `interactive`.
- **Feel.** The toy has `squash` and `lean` (its clips do the walking, so no `toyLocomotion`); the
  engine squashes it on landing with the active preset's amount. Gears spin and bob
  (`idleMotion`); collecting one bursts (`collectBurst`), plays its pickup squash and despawns 16
  Ticks later (`despawnAfter`). A hard landing puffs dust (`landingPuff`).
- **Toy sounds.** Jumps, landings and gear pickups play the active Style Preset's `feel.jump`,
  `feel.land` and `feel.pickup` roles through `game.audio.play` (`src/systems/toy_sounds.ts` and
  `collect_gears.ts`): Diorama lands with a felt thump, Storybook with a pop. Audio starts on the
  first click or key press (docs/audio.md).
- **Paper backdrop.** Shelf 1's back wall has Paper Cutout stars and clouds (parallax layer L2) and
  a window onto paper hills and sky (L3) that slide against the frame as the camera follows.
- **Quality Presets.** The pause menu's Graphics stepper switches Automatic / Low / Medium / High at
  runtime (through Local Settings; the renderer compiles the new preset before showing it).
  `?quality=low|medium|high|auto` picks the starting preset; the default is `auto` (coarse
  pointer: low, else high, with an automatic step-down).

## Files

| Path                            | What lives there                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| `toyart.project.ts`             | `demoProject`: Plugin, Level Scripts, content folder, first Level                        |
| `main.ts`, `index.html`         | `createGame({ project })`, the UI Plugin, the title Screen, the static splash            |
| `vite.config.ts`                | Vite with `toyartContentPlugin` (serves `content/` in dev, copies it on build)           |
| `content/levels/`, `prefabs/`   | Level and Prefab documents                                                               |
| `content/anim/`                 | Animation Graphs of the older skinned toys (no longer placed)                            |
| `content/source/`, `imported/`  | Generated toy GLBs and their import output (do not edit)                                 |
| `content/assets.manifest.json`  | Asset Manifest, written by `deno task assets:import` (do not edit)                       |
| `content/schemas/`              | JSON Schemas of the demo's Level and Prefab files, written by `deno task codegen`        |
| `content/strings/`              | String Tables `data.strings-en` and `data.strings-de`                                    |
| `content/glyphs/`               | The felt Glyph Set `data.glyphs-felt`                                                    |
| `src/components.ts`             | Game Components: `gear`, `gearGate`, `fallRespawn`                                       |
| `src/enemies/`                  | Component `windupMouse` and its Systems `demo.mousePatrol`, `demo.mouseBonk`             |
| `src/progress.ts`               | Resource `progress` (collected gears; survives Level loads)                              |
| `src/demo_plugin.ts`            | Plugin `demo`: registers the Components, the Resource and the Systems                    |
| `src/systems/`                  | One System per file: gears, gear gates, despawn, landing rumble, fall, footsteps, sounds |
| `src/levels/level_scripts.ts`   | The Level Scripts `tabletop` and `shelfOne`                                              |
| `src/ui/`                       | Title screen, pause menu, parts counter, controls hint, Plugin `demoUi`                  |
| `src/*_test.ts`, `src/testing/` | Headless tests over the same project and documents; the fake document for UI tests       |
| `e2e/`                          | The Playwright test (`TOYART_E2E=1 deno task e2e`), its route, the axe helper            |

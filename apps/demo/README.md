# Windup Playroom (demo game)

A small game built on ToyArtEngine the way a Game Developer builds one: it imports only
`@toyart/engine` and its public subpaths (`@toyart/engine/vite` in `vite.config.ts`). Design and
milestone plan: [docs/demo-game.md](../../docs/demo-game.md).

```sh
deno task dev:demo     # from the repository root: http://localhost:5174
deno task build        # builds the sandbox and the demo (apps/demo/dist, content in dist/content/)
```

Controls: WASD / arrows / left stick move, Space / South jumps (Shelf 1), Shift / R1 dashes
(Tabletop). F3 toggles the debug overlay and F4 the physics debug view in dev builds.

## Content as data (M04)

Both Levels and every piece in them are JSON documents in `content/`, referenced by Asset ID. The
code holds only what data cannot say: Components, Systems and two Level Scripts.

- **Project.** `toyart.project.ts` exports `demoProject`: the Plugin `demo`, the Level Scripts and
  the first Level (`level.tabletop`). `main.ts` passes it to `createGame({ project })`; the headless
  tests, `deno task assets:import` and `deno task schemas` read the same object.
- **Levels.** `content/levels/tabletop.level.json` (`level.tabletop`: top-down, Diorama) and
  `shelf-one.level.json` (`level.shelf-one`: side-scroller, Storybook). Each entry has a Stable ID
  (`"id"`); most entries are Prefab instances (`"$prefab"`) that patch a position and a size.
  `$schema` points at the generated `content/schemas/`, so an editor completes and checks them.
- **Prefabs.** `content/prefabs/`: `prefab.block` (a wooden toy block) with its variants
  `prefab.book` and `prefab.block-felt` (drawn only), `prefab.gear` and its upright variant,
  `prefab.portal` (sensor, `levelPortal`, pad and arch children), `prefab.shelf-board-moving` (a
  sliding drawer), `prefab.windup-player` and `prefab.windup-mouse`.
- **Animated toys.** The Player is the skinned wind-up toy (`mesh.char-windup-player`, generated
  by `deno task assets:generate`, imported by `deno task assets:import`) with the Animation Graph
  `anim.windup-player`: idle / walk / run blended by speed, jump, fall, land, `hurt` on the trigger
  `bonked` and `victory` on `won` (the last gear of a Level). Its walk and run clips carry
  `footstep` events, which `demo.footstepPuffs` turns into `runDust` puffs.
- **Wind-up mice.** `prefab.windup-mouse` (one on the Tabletop, two on Shelf 1) is a small
  Character Controller with `anim.windup-mouse`, animated on twos (`steppingFps: 12`).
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
- **Paper backdrop.** Shelf 1's back wall has Paper Cutout stars and clouds (parallax layer L2) and
  a window onto paper hills and sky (L3) that slide against the frame as the camera follows.
- **Quality Presets.** The HUD menu switches Low / Medium / High at runtime (`renderer.setQuality`,
  compiled before it is shown). `?quality=low|medium|high|auto` picks the starting preset; the
  default is `auto` (coarse pointer: low, else high, with an automatic step-down).

## Files

| Path                            | What lives there                                                                  |
| ------------------------------- | --------------------------------------------------------------------------------- |
| `toyart.project.ts`             | `demoProject`: Plugin, Level Scripts, content folder, first Level                 |
| `main.ts`, `index.html`         | `createGame({ project })` plus the HTML HUD Plugins                               |
| `vite.config.ts`                | Vite with `toyartContentPlugin` (serves `content/` in dev, copies it on build)    |
| `content/levels/`, `prefabs/`   | Level and Prefab documents                                                        |
| `content/anim/`                 | Animation Graphs of the wind-up toy and the wind-up mouse                         |
| `content/source/`, `imported/`  | Generated toy GLBs and their import output (do not edit)                          |
| `content/assets.manifest.json`  | Asset Manifest, written by `deno task assets:import` (do not edit)                |
| `content/schemas/`              | JSON Schemas of the demo's Level and Prefab files, written by `deno task codegen` |
| `src/components.ts`             | Game Components: `gear`, `gearGate`, `fallRespawn`                                |
| `src/enemies/`                  | Component `windupMouse` and its Systems `demo.mousePatrol`, `demo.mouseBonk`      |
| `src/progress.ts`               | Resource `progress` (collected gears; survives Level loads)                       |
| `src/demo_plugin.ts`            | Plugin `demo`: registers the Components, the Resource and the Systems             |
| `src/systems/`                  | One System per file: gears, gear gates, despawn, landing rumble, fall, footsteps  |
| `src/levels/level_scripts.ts`   | The Level Scripts `tabletop` and `shelfOne`                                       |
| `src/hud/`                      | The HTML gear counter and Quality menu (UI is HTML over the canvas)               |
| `src/*_test.ts`, `src/testing/` | Headless tests over the same project and documents                                |
| `e2e/`                          | The Playwright route (`TOYART_E2E=1 deno task e2e`) and its headless twin         |

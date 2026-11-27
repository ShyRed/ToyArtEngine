# @toyart/engine

The umbrella package a Game imports. It exposes `createGame()` and `defineLevel()` and re-exports the
curated public API of the other engine packages, so Game code needs a single import:
`import { createGame } from "@toyart/engine"` (CORE-15, CORE-16, DEV-08, DEV-17). The binding API
contract is
[docs/architecture/m01-runtime-api.md §8](../../docs/architecture/m01-runtime-api.md#8-toyartengine-core-15-core-16-dev-08-dev-17).

Status: M01. Browser and headless Games, Levels, URL options, the Overlay root, the debug overlay and
the automation API.

## Responsibilities

- **`createGame(options)`** returns a `BrowserGame` or, with `headless: true`, a `HeadlessGame` (no
  `renderer` property, no DOM, devices or loop; time advances only through `step`/`advance`). It
  registers the engine Plugins first (style, input, animation, render, engine), then the Game's
  Plugins, and creates the Simulation synchronously. `start()` mounts the canvas and the Overlay root
  (`div[data-toyart-overlay]`), attaches devices, loads `options.level` and starts the
  `requestAnimationFrame` loop; `stop()` releases everything.
- **Levels.** `defineLevel({ name, entities, setup })`; `game.loadLevel(level)` validates every entry
  first (TAE1001, TAE1003 with `entities[i]...` paths), despawns every Entity, spawns the entries in
  order and runs `setup` with a Level-seeded `SeededRandom`.
- **URL options** (browser): `?renderer=auto|webgpu|webgl2`, `?seed=<uint32>`,
  `?log=<category>:<level>,...`, `?debug=1|0`, `?automation=1`. Invalid values log TAE9004.
- **Debug overlay** (DEV-08, F3 or `game.debug.overlay`): FPS, frame ms, Ticks, dropped Ticks,
  backend, Entities, draw calls, triangles and JS heap, as HTML in the Overlay.
- **Automation** (DEV-17): `game.automation` in every Game and `window.__toyart` in browser Games
  with automation on. JSON in and out: state, pause/resume/step, find/get/entity/set, input
  injection, capture with pixel stats, the System table, registry snapshot, logs and errors.
  Playwright (`apps/sandbox/e2e`) and AI agents drive Games through it.
- **Gating.** `window.__toyart`, `?debug` and `?automation` are honored only in dev builds or builds
  with `VITE_TOYART_AUTOMATION=true` (the e2e build); production builds ignore them unless the Game
  passes `debug`/`automation` explicitly.
- **Repository checks** that span packages: `errors_catalog_test.ts` (every TAE code once, in range,
  with a heading in `docs/errors.md`), `layering_test.ts` (no three.js or editor in the static
  import graph; core imports only core) and `type_maps_test.ts` (declaration merging through
  `@toyart/engine`).

## Must NOT

- Contain feature logic of its own; features live in the specific packages.
- Import `@toyart/editor` or three.js statically (both stay out of the static graph and the main
  bundle; `openEditor()` uses a dynamic `import()`).
- Touch `window`/`document` at module evaluation (headless Games and tests import it in Deno).

## Dependencies

- `@toyart/core`, `@toyart/style`, `@toyart/input`, `@toyart/animation`, `@toyart/render`
- `@toyart/physics`, `@toyart/audio`, `@toyart/assets`, `@toyart/procgen`, `@toyart/world`,
  `@toyart/net`, `@toyart/ui` (package info only until their milestones)
- `@toyart/editor` via dynamic `import()` only.

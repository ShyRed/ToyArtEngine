# @toyart/engine

The umbrella package a Game imports. It exposes `createGame()` and `defineLevel()` and re-exports the
curated public API of the other engine packages, so Game code needs a single import:
`import { createGame } from "@toyart/engine"` (CORE-15, CORE-16, DEV-08, DEV-17). The binding API
contracts are
[docs/architecture/m01-runtime-api.md §8](../../docs/architecture/m01-runtime-api.md#8-toyartengine-core-15-core-16-dev-08-dev-17)
for the M02 additions
[docs/architecture/m02-runtime-api.md §10](../../docs/architecture/m02-runtime-api.md#10-toyartengine-wiring-glue-systems-level-requests-replay-helper-automation),
and for the M03 additions
[docs/architecture/m03-runtime-api.md §12](../../docs/architecture/m03-runtime-api.md#12-toyartengine-wiring-options-level-style-glue-automation-overlay-exports).

Status: M03. Browser and headless Games, Levels with a Perspective and a style, Level requests at
Tick boundaries, the physics wiring, the glue between Actions, cameras, Character Controllers and
feel, the replay helper, the Overlay root, the debug overlay and the automation API with style,
Quality Preset and capture methods.

## Responsibilities

- **`createGame(options)`** returns a `BrowserGame` or, with `headless: true`, a `HeadlessGame` (no
  `renderer` property, no DOM, devices or loop; time advances only through `step`/`advance`). It
  registers the engine Plugins first (style, input, animation, physics, render, engine), then the
  Game's Plugins, and creates the Simulation synchronously. `options.perspective` (default
  `"full3d"`) seeds core's `perspective` Resource; `options.physics` configures Rapier (gravity,
  Collision Layers, ignored pairs, camera-blocking layers, event cap, solver iterations).
- **Style and quality options (M03).** `style` is a `StyleSpec` (default `"diorama"`): a Style
  Preset id, a full preset, or `{ blend: { diorama: 0.7, storybook: 0.3 }, overrides }`.
  `styleOverrides` apply after the spec's own overrides; `stylePresets` adds presets usable in
  blends by id, `palettes` adds named palettes, `styleLayers` named Style Layers for
  `style.push(id)` and Style Zones, `generators` Cosmetic Generators for `game.generators` (the
  procgen Plugin's Resource). Browser Games take `quality: "auto" | "low" | "medium" | "high"`
  (`auto`: coarse pointer → `low`, else `high`, then `renderer.autoQuality` steps down once per
  level when Frames average over 20 ms for 3 s). `game.style` is the `StyleState` (`set`,
  `transition`, `push`, `registry`, `vector`).
- **`start()`** awaits every Plugin's `load` (Rapier's WASM; in browsers in parallel with the
  renderer), then mounts the canvas and the Overlay root (`div[data-toyart-overlay]`), attaches
  devices (gamepad rumble and `navigator.vibrate`), loads `options.level` and starts the
  `requestAnimationFrame` loop. A rejected load rolls the start back and rethrows that Plugin's
  error unchanged (physics: TAE6002). `stop()` releases everything.
- **Levels.** `defineLevel({ name, entities, setup, perspective, style, styleTransition })`. `game.loadLevel(level)`
  validates every entry and the Perspective first (TAE1001, TAE1003 with `entities[i]...` paths,
  TAE1114), despawns every Entity, resets physics (a fresh Rapier World), sets the Level's
  Perspective, spawns the entries in order, runs `setup` with a Level-seeded `SeededRandom` and
  settles physics, so queries and Character Controllers see the Level from its first Tick. A Level
  `style` is validated first (TAE4003/4005/4006; TAE4012 when a `styleTransition` would change the
  projection) and applied after the Perspective with `style.set`, or with `style.transition` when
  `styleTransition.durationS > 0`. In browsers the first rendered Frame after a load starts
  `renderer.prewarm()`, and `start()` resolves after the first Level's prewarm (at most 2 s).
- **Level requests.** Gameplay switches Levels with the `level` Resource:
  `world.resource("level").request(level)` validates at once and loads at the next Tick boundary
  (core `simulation.afterTick`), never at a Frame boundary, so a replay that crosses a portal is
  identical headless and in a browser. A second request before the switch logs TAE9007 and wins;
  a request made while a Level loads (from its `setup`) switches at the next Tick boundary; a
  request from Plugin setup, before the Simulation exists, throws TAE9010.
  `level.current` and `level.pending` name the loaded and the requested Level.
- **Glue Systems** (the only place where Actions, cameras and Character Controllers meet):
  - `engine.cameraControl` (tick): the used camera with `lookInput` turns the look Axis into
    `yawDeg`/`pitchDeg` (scaled by the Tick-latched `input.tickDevice`: gamepad 180 °/s, pointer
    0.15 °/px; pitch clamped like the rig) and the zoom Axis into `zoom` (0.5..2); a used `free`
    camera flies with `move` at 8 m/s; every camera's `trauma` (3.4/s) and `zoomPunch` (4/s) decay.
  - `engine.playerIntent` (tick): every Entity with the `playerInput` marker gets its
    `characterIntent` from the Actions (`move`, `moveYawDeg` = the used camera's yaw, `jump` held,
    press stamps for jump and dash). NPCs and scripted characters have no `playerInput`; their code
    writes `characterIntent` directly.
  - `engine.cameraZones` (postTick): a `cameraZone` on a sensor collider keeps its `camera` active
    while a Player Character is inside (synthesized exits included, so a despawned Player Character
    leaves).
  - `engine.feelTriggers` (postTick, before `style.evaluate`): `characterLanded` and
    `characterJumped` become `squash(world, entity, "land" | "jump", intensity)` for Entities with a
    `squash` Component; landing intensity `clamp((speed − minSpeed) / (fullSpeed − minSpeed), 0, 1)`
    from the Animation Feel Profile (Diorama lands at a Y scale of 0.82, Storybook 0.70).
  - Browser Games push the `"reduceMotion"` Style Layer when the page prefers reduced motion
    (`glue/reduce_motion.ts`).
  - The render Plugin gets physics through a late-bound camera-physics seam (sphere casts on the
    camera-blocking layers, `grounded`, `groundY`, `groundBelow` for blob shadows); render never
    imports physics.
- **Game handle additions.** `game.physics` (Resource `physics`), `game.haptics` (Resource
  `haptics`), `game.stateHash(options)` (the State Hash, core `hashWorld`), and in browsers
  `game.debug.physics` (mirrors `physics.debugView`).
- **Replay helper** (QA-14): `replayRecording({ recording, level, plugins, input, ... })` replays
  an Input Recording from a fresh headless Game and reports the State Hash, the end position and
  checkpoint misses against the recording's expectations. The result does not depend on
  `ticksPerStep`. Pass the recording Game's `style`, `styleOverrides` and `perspective` (default
  `recording.meta.perspective`) when they differ from the defaults: they feed gameplay. A recording
  made in another Level throws TAE9008, one that did not start at Tick 0 (`meta.startTick`)
  TAE9009.
- **URL options** (browser): `?renderer=auto|webgpu|webgl2`, `?seed=<uint32>`,
  `?log=<category>:<level>,...`, `?debug=1|0`, `?automation=1`, and since M03
  `?quality=auto|low|medium|high` and `?style=<id>` or `?style=diorama:0.7,storybook:0.3` (overrides
  `createGame({ style })`, keeps `styleOverrides`; ids must be shipped or in `stylePresets`).
  Invalid values log TAE9004 and are ignored.
- **Debug overlay** (DEV-08, F3 or `game.debug.overlay`): FPS, frame ms, Ticks, dropped Ticks,
  backend, Entities, draw calls, triangles, physics bodies (awake / total), Character Controllers,
  the last physics step's ms and JS heap, and since M03 the Quality Preset ("high (auto)",
  "switching"), the style ("diorama 0.70 · storybook 0.30 · 2 layers", "transitioning") and the
  program count with the number of TAE2013 rebuilds, as HTML in the Overlay. F4 toggles the physics
  debug view.
- **Automation** (DEV-17): `game.automation` in every Game and `window.__toyart` in browser Games
  with automation on. JSON in and out: state, pause/resume/step, find/get/entity/set, input
  injection, recording and replay, `stateHash`, `raycast`, `physicsDebug`, `haptics.lastPlay`,
  capture with pixel stats, the System table, registry snapshot, logs and errors. M03 adds
  `style()` / `setStyle(spec, options?)`, `quality()` / `setQuality(level)`, `renderInfo()` (backend,
  adapter, quality, `programs`, `nodeBuilds`, `pipelinesCreated`, draw calls and the effects the
  renderer actually built), `capturePixels(options)` (raw RGBA, `deterministic: true` for QA-04),
  `frameTimes()` (the fps probe) and `screenRect(entity, size)` (pixel probes). Playwright
  (`apps/sandbox/e2e`) and AI agents drive Games through it.
- **Gating.** `window.__toyart`, `?debug` and `?automation` are honored only in dev builds or builds
  with `VITE_TOYART_AUTOMATION=true` (the e2e build); production builds ignore them unless the Game
  passes `debug`/`automation` explicitly.
- **Repository checks** that span packages: `errors_catalog_test.ts` (every TAE code once, in range,
  with a heading in `docs/errors.md`), `layering_test.ts` (no three.js, Rapier or editor in the
  static import graph; core imports only core; style and procgen only core; animation only core and
  style; render only core, style and procgen; Rapier named only in physics' dynamic import),
  `visual_reads_test.ts` (no gameplay Tick code names a Visual Component) and `type_maps_test.ts`
  (declaration merging through `@toyart/engine`, Collision Layers included).

## Must NOT

- Contain feature logic of its own; features live in the specific packages. The glue Systems only
  copy input into Component data.
- Import `@toyart/editor`, three.js or Rapier statically (they stay out of the static graph and the
  main bundle; `openEditor()` uses a dynamic `import()`, render and physics load theirs).
- Switch Levels between Frames: requests run at Tick boundaries only.
- Touch `window`/`document` at module evaluation (headless Games and tests import it in Deno).

## Dependencies

- `@toyart/core`, `@toyart/style`, `@toyart/input`, `@toyart/animation`, `@toyart/physics`,
  `@toyart/render`, `@toyart/procgen`
- `@toyart/audio`, `@toyart/assets`, `@toyart/world`, `@toyart/net`, `@toyart/ui` (package info
  only until their milestones)
- `@toyart/editor` via dynamic `import()` only.

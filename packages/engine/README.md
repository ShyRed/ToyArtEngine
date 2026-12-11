# @toyart/engine

The umbrella package a Game imports. It exposes `createGame()` and `defineLevel()` and re-exports the
curated public API of the other engine packages, so Game code needs a single import:
`import { createGame } from "@toyart/engine"` (CORE-15, CORE-16, DEV-08, DEV-17). The binding API
contracts are
[docs/architecture/m01-runtime-api.md §8](../../docs/architecture/m01-runtime-api.md#8-toyartengine-core-15-core-16-dev-08-dev-17)
for the M02 additions
[docs/architecture/m02-runtime-api.md §10](../../docs/architecture/m02-runtime-api.md#10-toyartengine-wiring-glue-systems-level-requests-replay-helper-automation),
for the M03 additions
[docs/architecture/m03-runtime-api.md §12](../../docs/architecture/m03-runtime-api.md#12-toyartengine-wiring-options-level-style-glue-automation-overlay-exports),
for the M04 additions (projects, options, automation, catalog, exports)
[docs/architecture/m04-runtime-api.md §14](../../docs/architecture/m04-runtime-api.md#14-engine-wiring-projects-options-automation-exports-sandbox-and-demo-content),
and for the M05 additions (UI wiring, Local Settings, Console Commands, dev panels, the Preact
subpath)
[docs/architecture/m05-runtime-api.md §13–§16](../../docs/architecture/m05-runtime-api.md#16-engine-wiring-options-schedule-automation-exports-sandbox-and-demo-content).

Status: M04. Browser and headless Games, Levels with a Perspective and a style, Level requests at
Tick boundaries, the physics wiring, the glue between Actions, cameras, Character Controllers and
feel, the replay helper, the Overlay root, the debug overlay and the automation API with style,
Quality Preset and capture methods. M04 adds Project Definitions, the assets and world Plugins,
Levels by Asset ID with Tick holds and `stepAsync`, Level Portals with fades, the dev content
channel, World Dumps, the `toyart` console, the engine catalog and the `@toyart/engine/vite`
subpath. M05 adds the ui Plugin and its wiring (`game.ui`), Local Settings (`game.settings`),
Console Commands (`game.commands`), the dev console and Dev Tools Panel, `game.debug.wireframe`,
the UI automation members and the `@toyart/engine/preact` subpath. M06 adds `game.net` (Accounts,
session restore before the first Frame, the Account settings mirror; contract
[m06-runtime-api.md §13](../../docs/architecture/m06-runtime-api.md#13-the-client-toyartnet-and-engine-wiring-a11y-11-core-18-mirror))
and the net automation members. M09 adds `game.room`, the `multiplayer` options, the replication
wiring, the connection Screens, the network rows of the debug overlay, the Network dev panel and
`__toyart.room` (contract
[m09-runtime-api.md §11](../../docs/architecture/m09-runtime-api.md#11-engine-ui-17-net-20)). M11 adds `game.generation`, the generation options, Project Recipes, Kit Grid colliders and
`__toyart.generation` (contract
[m11-runtime-api.md §12](../../docs/architecture/m11-runtime-api.md#12-engine-wiring-gamegeneration-kit-grid-colliders)).

## Responsibilities

- **`createGame(options)`** returns a `BrowserGame` or, with `headless: true`, a `HeadlessGame` (no
  `renderer` property, no DOM, devices or loop; time advances only through `step`/`advance`). It
  registers the engine Plugins first (style, procgen, input, assets, animation, physics, render,
  world, ui, engine), then the project's Plugins, then `options.plugins`, and creates the Simulation
  synchronously. `options.perspective` (default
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
- **Projects (M04).** `defineProject({ name, projectUrl, contentDir, contentUrl, plugins,
  levelScripts, input, startLevel, assets })` validates (TAE9012) and freezes an app's Project
  Definition (`<app>/toyart.project.ts`). `createGame({ project })` takes its Plugins, Level
  Scripts, input (merged under `options.input` per Action and Axis) and start Level, and reads the
  Asset Manifest from the Content Folder: browsers through `httpAssetSource(BASE_URL + contentUrl)`,
  headless Games through `projectContentUrl(project)` (Deno `fetch` of `file:` URLs, so no Deno-only
  import enters engine). `deno task assets:import`, `deno task schemas`/`catalog` and headless
  tests read the same object. Without `project` and `assets` the registry is empty and every M03
  behaviour is unchanged.
- **M04 options.** `level` (code Level, Level document or Asset ID; wins over `startLevel` and
  `project.startLevel`, both `level` and `startLevel` is TAE9011), `levels` (code Levels by name,
  for `levelPortal.codeLevel` and `toyart.loadLevel(name)`), `levelScripts` (appended after the
  project's; duplicates TAE7303) and `assets` (manifest, source, budgets, `verifyHashes`).
- **`start()`** awaits every Plugin's `load` (Rapier's WASM and the Asset Manifest; in browsers in
  parallel with the renderer), registers render's `mesh` and `texture` loaders after renderer init,
  connects the dev content channel (dev builds only), loads the start Level (by Asset ID: preload
  with progress, then switch), then mounts the canvas and the Overlay root (`div[data-toyart-overlay]`), attaches
  devices (gamepad rumble and `navigator.vibrate`), loads `options.level` and starts the
  `requestAnimationFrame` loop. A rejected load rolls the start back and rethrows that Plugin's
  error unchanged (physics: TAE6002). `stop()` releases everything.
- **Levels.** `defineLevel({ name, entities, setup, perspective, style, styleTransition })`
  (re-exported from `@toyart/world` since M04, same signature). `game.loadLevel(level)` (since M04
  also a Level document or a Level Asset ID; see `@toyart/world`)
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
  identical headless and in a browser. A second request before the switch logs TAE7309 and wins;
  a request made while a Level loads (from its `setup`) switches at the next Tick boundary; a
  request from Plugin setup, before the Simulation exists, throws TAE7310 (the `level` Resource
  moved to `@toyart/world` in M04; TAE9007 and TAE9010 are retired).
  `level.current` and `level.pending` name the loaded and the requested Level. A request by Asset
  ID holds Ticks while the Level loads (ADR 0050): browser Frames keep running, headless
  `game.step()` throws TAE7305 and `game.stepAsync(n)` awaits the load and runs exactly `n` Ticks.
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
  - `engine.levelFellOut` (postTick, M08 §13.1, after `world.levelSettings`): teleports the
    physics body of an Entity `levelFellOut` names (it fell below the Level's `killPlaneY` and was
    moved to its spawn point), so the body does not pull it back below the plane.
  - `engine.levelPortals` (postTick, M04): a `levelPortal` sensor entered by an `atSpawnPoint`
    Entity requests its Level (Asset ID or code Level, Spawn Point, cut or fade); browsers draw the
    fade in the `engine-fade` overlay slot (`--toyart-fade` color).
  - A spawn-time hook warns about an `animator` without a skinned `model` (TAE5010); the dev content channel
    (`import.meta.hot` only) hands each `toyart:content-changed` event to the registry and the
    current Level re-resolves and applies the diff at the next Tick boundary.
  - Browser Games push the `"reduceMotion"` Style Layer when the page prefers reduced motion
    (`glue/reduce_motion.ts`).
  - The render Plugin gets physics through a late-bound camera-physics seam (sphere casts on the
    camera-blocking layers, `grounded`, `groundY`, `groundBelow` for blob shadows); render never
    imports physics.
- **Game handle additions.** `game.physics` (Resource `physics`), `game.haptics` (Resource
  `haptics`), `game.stateHash(options)` (the State Hash, core `hashWorld`), and in browsers
  `game.debug.physics` (mirrors `physics.debugView`). M04: `game.assets` (Resource `assets`),
  `game.dumpWorld(options)` (a World Dump document) and, headless, `game.stepAsync(ticks)`.
- **Replay helper** (QA-14): `replayRecording({ recording, level, project, plugins, input, ... })`
  replays an Input Recording from a fresh headless Game (`level`: a code Level, a Level document or
  a Level's Asset ID, loaded through `project` or `assets`) (stepping through `stepAsync` since M04) and reports the State Hash, the end position and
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
- **Profiler panel** (DEV-08, F3 or `game.debug.overlay`; the compact top-right debug overlay
  until M22): FPS, frame ms, Ticks, dropped Ticks, backend, Entities, draw calls, triangles,
  physics bodies (awake / total), Character Controllers, the last physics step's ms and JS heap,
  and since M03 the Quality Preset ("high (auto)", "switching"), the style ("diorama 0.70 ·
  storybook 0.30 · 2 layers", "transitioning") and the program count with the number of TAE2013
  rebuilds, since M22 the pending Work Queues. Since M22 (§12.2) it is an engine tool panel in the
  Tool Dock (dev and automation builds) and starts closed; F4 toggles the physics debug view.
- **Automation** (DEV-17): `game.automation` in every Game and `window.__toyart` in browser Games
  with automation on. Since M24 it loads from a lazy entry: `game.automation` is `null` until
  `await game.loadAutomation()`; browser Games with automation on and `createTestWorld()` load it
  for you ([upgrade page](../../docs/upgrading/m24-automation.md)). JSON in and out: state, pause/resume/step, find/get/entity/set, input
  injection, recording and replay, `stateHash`, `raycast`, `physicsDebug`, `haptics.lastPlay`,
  capture with pixel stats, the System table, registry snapshot, logs and errors. M03 adds
  `style()` / `setStyle(spec, options?)`, `quality()` / `setQuality(level)`, `renderInfo()` (backend,
  adapter, quality, `programs`, `nodeBuilds`, `pipelinesCreated`, draw calls and the effects the
  renderer actually built), `capturePixels(options)` (raw RGBA, `deterministic: true` for QA-04),
  `frameTimes()` (the fps probe) and `screenRect(entity, size)` (pixel probes). M04 (DEV-09,
  DEV-16) adds `inspect(entityOrStableId)`, `query(...components)`, `dumpWorld(options)`,
  `assets()` (every manifest entry with status, ref count and bytes), `loadLevel(id | name |
  document)`, `level()` (current, pending, phase, fade, Tick holds) and `lastHotReload()`; `renderInfo()`
  gains `models` (skinned, loading, placeholder counts). `window.toyart` is the same object as
  `window.__toyart` (same gating), so `toyart.inspect("player")` works in the browser console.
  Playwright (`apps/sandbox/e2e`) and AI agents drive Games through it.
- **UI (M05).** `game.ui` is the Resource `ui` of `@toyart/ui` (Overlay Slots, Bound Values,
  Screens, theme, String Tables, Glyphs, toasts, dialogs). `options.ui` (`defaultLocale`,
  `locale`, `strings`, `glyphs`, `loadingScreen`; headless tests also `document`) is merged over
  `project.ui` per field. Browser Games create elements in the container's document from
  `createGame` on, so widgets and Screens can be set up before `start()` (mounts and pushes are
  queued). Right after the Overlay root exists, `start()` attaches the ui runtime's layers into it,
  sets the `UiProjector` over the renderer (world-anchored UI), passes the `touch` layer and a
  `KeyboardScope` over the `modal` and `dev` layers to the devices and drives the Level fade on
  the `fade` layer (`--toy-fade`). F3/F4 are reserved in
  `input.bindings` while `debug` is on (F1 with `editor`), and pointer-lock exits the Player
  caused, fullscreen exits and window blur feed `ui.screens.openOn`. Level loads after `start()`
  show the loading screen (`level.progress`); the start-up load never does. Schedule: `ui.flush`
  (postRender, after `input.haptics`) and `engine.settingsSave` after it; browser Games run
  `engine.overlay` before `ui.flush`.
- **Local Settings (M05, CORE-18).** `game.settings` holds the Player's choices (locale, Quality
  Preset, UI Theme, Binding overrides and preset, gamepad Glyph style, haptics, reduced motion,
  readable font, camera shake, Game values) as one `settings` Data Document under
  `localStorage["toyart.<project>.settings"]` (`options.settings`: `storage` `"local"` |
  `"memory"` | a `SettingsStorage`, `key`). It is loaded and applied in `createGame`, before the
  first Frame; a broken or newer stored document never stops the Game (defaults per failing unit,
  TAE9014). Quality precedence: URL `?quality=` > stored choice > `createGame({ quality })`.
  Rebinding through `input.bindings` and `localization.setLocale` are written back automatically;
  the canonical text is written at most once per Frame (`engine.settingsSave`), on `pagehide` and
  on `stop()`. Headless Games and `storage: "memory"` (split-view panes) keep settings in memory.
  **Several tabs:** a change another tab writes is re-read and applied through the `storage` event;
  this tab's next save writes its whole document again, so the last writer wins.
- **Console Commands (M05, DEV-13).** `game.commands` (`register`, `run(line)`, `list`) parses and
  runs commands headless too; errors are results (TAE9016–TAE9018), never throws. The built-ins
  (`help`, `spawn`, `teleport`, `setStyle`, `quality`, `timeScale`, `pause`, `resume`, `step`,
  `level`, `physicsDebug`, `wireframe`, `locale`, `bind`, `resetBindings`, `toast`) are registered
  behind the literal dev gate `import.meta.env?.DEV !== false || import.meta.env?.VITE_TOYART_AUTOMATION === "true"`,
  so dev and automation builds and Deno tests have them and a plain production build ships none.
- **Engine tool panels and the Tool Dock (M05, DEV-13, DEV-20; M22 §12).** With `debug` on,
  Backquote toggles the console (while it is the shown tab it holds the `blocked` Binding Context,
  exits pointer lock without opening a pause Screen and restores focus when closed), F2 the Dev
  Tools panel (pause/resume/step, time scale, Quality Preset, Style Preset with a 2 s transition,
  physics debug, wireframe, profiler, locale, UI Theme, gamepad Glyph style; every control carries
  `data-toyart-dev-tool="<name>"`), Shift+F2 the Network panel and F3 the profiler. Outside Edit
  Mode they open in the **Tool Dock**, a Studio-themed dock on the right of the Overlay's `dev`
  layer (tab strip, resize edge, `data-toyart-tool-dock`, `data-toyart-studio` from the editor's
  Workspace State theme), whose open panels and width persist in
  `localStorage["toyart.<project>.tooldock"]`; in Edit Mode the keys are the editor's and the
  panels dock there through `EditorHost.toolPanels`. A panel is mounted in one host at a time.
  The panels (`src/dev/panels/`) and the dock (`src/dev/tool_dock.ts`) load by one dynamic import
  behind the same literal gate, are labelled through `engine.dev.*` String Table keys and use only
  Design Tokens and the Studio classes (no inline style). `game.debug.wireframe` switches the
  renderer's wireframe mode (`renderInfo().wireframe`). The Editor Host also carries `status`
  (fps, Quality, connection, pending Work Queues) and `thumbnailCache` (Generation Cache namespace
  `thumbnail`).
- **`@toyart/engine/preact`** (M05, UI-03): the subpath Games import for the Preact binding
  (`UiProvider`, `useUi`, `useBound`, `boundSignal`, `mountPreact`, the `<toy-glyph>` JSX type),
  re-exported unchanged from `@toyart/ui/preact`. `mod.ts` never imports it, so a Game that does
  not use it ships no Preact.
- **UI automation (M05).** `__toyart.ui()` (Screens, Binding Contexts, the focused element's
  Screen, id, String Table key, role and text, locale, device, theme, Glyph Set, flushes, toasts),
  `setLocale`, `glyph(target)`, `bindings()`, `rebind` (conflicts as JSON), `resetBindings`,
  `applyBindingPreset`, `settings`/`updateSettings`, `boundWrites(label)`, `popScreen` and
  `runCommand(line)`.
- **Accounts and the settings mirror (M06, A11Y-11).** `game.net` (Resource `net`) is the
  `@toyart/net` client of the Game server, or null: browser Games create it by default (same
  origin, or `serverUrl`), headless Games only with `account: { enabled: true }` and a `serverUrl`
  (`net: { fetch }` injects a fetch for tests). `account` takes `enabled`, `restore` (default
  true), `syncSettings` (default true) and `restoreTimeoutMs` (default 1500). `start()` restores
  the session through the refresh cookie alongside the Plugin loads and waits for it, at most
  `restoreTimeoutMs`, right before the first Frame. At every sign-in the Account's copy of the
  `settings` document wins when it exists (`SettingsStoreInternal.adopt`: the local read pipeline;
  invalid units keep their local values; unusable text logs TAE8004 and changes nothing),
  otherwise the local document is uploaded. Later changes upload 1,000 ms after the last one
  (`ACCOUNT_SETTINGS_DEBOUNCE_MS`) and on `pagehide` or `stop()` with `keepalive`. An unreachable
  server, a problem answer or a timeout leaves the local settings with one warning (S9). The code
  lives in `src/net/` (`net_glue.ts`, `settings_mirror.ts`).
- **Net automation (M06).** `__toyart.net()` returns `{ serverUrl, account, settingsSource,
  appliedBeforeFirstFrame, pendingSettingsUpload }` (null without a client) and
  `__toyart.netAuth(method, args)` calls `guest`, `register`, `login`, `upgrade` or `logout`.
- **Rooms and multiplayer (M09).** `game.room` (`GameRoom`) is the Game's Room: `status`
  (`"offline"` without realtime, else the `RealtimeStatus`), `info` (`RoomInfo` or null),
  `playerId`, `realtime` (the `@toyart/net` `RealtimeClient` or null), `list(level?)`,
  `create({ level?, isPrivate? })`, `join({ joinCode } | { roomId })`, `quickJoin(level?)` (default:
  the current Level), `leave()`, `onChange(listener)` and `onNotice(listener)` (M17: each Server
  Notice, `{ text, receivedAtMs }`, an operator broadcast); the methods reject with TAE8111 while
  `"offline"`. The `multiplayer` options (`defineProject` and `createGame`, the Game's value wins
  key by key) are `mode` (`"auto"`, the default in browser Games: connect once the session restore
  reached the Game server; `"off"`, the default headless), `join` (`"quick"`: `#join=CODE` from the
  URL fragment, else quick join the current Level; `"manual"`), `encoding`, `playerPrefab`,
  `replicate` (added to `["characterState"]`), `remoteStrip`, `spawnRemote`, `screens` (a
  `ScreenDefinition<ConnectionScreenProps>` per kind, or `false`), `serverNotices` (M17: `"toast"`,
  the default, shows each Server Notice through `ui.toasts`; `"none"`; headless Games never toast)
  and the interpolation timings. The engine creates the realtime client with the Session's Access Token
  (refreshed first when it expires within 60 s), installs the replication Plugin `net` with
  `applyCorrection` = the physics teleport, `findPlayerCharacter` = the first Entity with
  `playerInput` and `transform` and `currentLevel` = the current Level's key (an Asset ID as it
  is, a code Level name in kebab case: `platformerCourse` joins `platformer-course`), and after
  a missed resume window (TAE8105) rejoins the same Room by id, else quick joins. No Game server
  (TAE8001) → `"offline"` with one information line. `HeadlessGameOptions.net` takes
  `webSocket` for tests. Five default connection Screens `engine.net.connecting`, `reconnecting`,
  `roomFull`, `versionMismatch` (Reload; TAE8102, or TAE8123 for another engine release with both
  versions) and `kicked` (UI-17) can each be replaced with the Game's own `ScreenDefinition` (it
  receives `ConnectionScreenProps`: `kind`, `room`, `reason`, `engineVersions` and the button
  `actions`) or all turned off.
  In dev and automation builds `#tab-guest` signs the tab in as a non-persistent guest (DEV-22),
  F3 adds the rows `net`, `rtt`, `bandwidth` and `loss`, F2 adds the Network panel (simulation,
  JSON debug toggle, Drop connection, bytes/s per message type; not in production bundles), and
  `__toyart.room` offers `state()`, `entities()`, `simulate`, `setEncoding`, `dropConnection` and
  `stats()` (`__toyart.state().room` carries `state()`). Guide:
  [docs/multiplayer.md](../../docs/multiplayer.md); contract
  [m09-runtime-api.md §11](../../docs/architecture/m09-runtime-api.md#11-engine-ui-17-net-20).
- **Procedural generation (M11).** `createGame` passes `generators`, `generationWorker` (a worker
  factory for Games with their own Generators: a module calling `serveGenerationWorker({
  generators })` from `@toyart/procgen/worker`) and `generationWorkers` (pool size; headless Games
  default to 0, inline) to the procgen Plugin. The generation code (the shipped Generators and
  Generator Presets, the `recipe` format, the pool, the Kit Grid collider and Project Recipe code)
  loads through `import()`, outside the eager chunks: the procgen and engine Plugins' `load` brings
  it in, so `start()` has it before the first Level (`loadGenerators(world)` for a Game that is not
  started). `start()` registers every manifest entry of type
  `recipe` in the `recipes` Resource with origin `"project"` before the first Level loads (a
  document that fails validation logs its TAE code and is skipped); in development a content
  change registers a changed Recipe again and unregisters a removed one. `game.generation` offers
  `recipes`, `run(recipe, { seed, overrides, input, signal })` (through the Generation Pool),
  `whenIdle()` (no job pending, no Toy Figure being generated and, when render provides its
  `generatedContent` Resource, no result waiting to be applied) and `stats()` (`poolSize`, `pending`, `applied`, `batches`, `instances`);
  `__toyart.generation.whenIdle()` / `.stats()` mirror it and `renderInfo().generated` carries
  render's counters. The System `engine.kitColliders` (last in `postRender`, so it also runs in
  Edit Mode) keeps runtime Entities with `rigidBody { kind: "fixed" }` and box `collider`s for
  every `kitGrid` Entity: line and `none` pieces one box per arm or cell, `area` cells one box per
  row run; they have no `uid` (never saved) and no `parent` (physics builds no body for one). The
  procgen startup API (the Recipe library, `recipesOf`, `generationPoolOf`, `loadGenerators`, the
  seed hierarchy, `defineGenerator`) and every procgen type are re-exported; the generation code
  Game Developers call (`runRecipe`, `resolveRecipe`, variation, `MeshBuilder`, the shipped
  Generators, `SHIPPED_RECIPES`) is `@toyart/procgen/generators`. Contract
  [m11-runtime-api.md §12](../../docs/architecture/m11-runtime-api.md#12-engine-wiring-gamegeneration-kit-grid-colliders).
- **Gating.** `window.__toyart`, `?debug` and `?automation` are honored only in dev builds or builds
  with `VITE_TOYART_AUTOMATION=true` (the e2e build); production builds ignore them unless the Game
  passes `debug`/`automation` explicitly.
- **Engine catalog** (DEV-14): `buildEngineCatalog` walks the registry of a Game with every engine
  Plugin (Plugins, Components with flags, versions and schemas, Systems, Resources, events, Behaviors,
  Generators, default Actions, document formats, asset types, error codes); `deno task catalog`
  writes it to `schemas/engine-catalog.json`.
- **`@toyart/engine/vite`** (M04): the public subpath that re-exports `toyartContentPlugin` and (M06)
  `toyartNoGameServerPlugin` for an app's `vite.config.ts`; never imported by browser code (`mod.ts`
  does not export it). The second answers the session restore (`POST /api/auth/refresh`) with 204
  when Vite serves the page without a Game server, so the page starts with no failed request.
  (M07) `toyartVite({ content })` returns the whole plugin list a Game needs, in order: Deno
  resolution, the content plugin and the no-Game-server plugin, so a `vite.config.ts` is
  `defineConfig({ plugins: toyartVite() })`.
- **Repository checks** that span packages: `errors_catalog_test.ts` (every TAE code once, in range,
  with a heading in `docs/errors.md`), `layering_test.ts` (no three.js, Rapier or editor in the
  static import graph; core imports only core; style, procgen and assets only core; animation only
  core, style and assets; render only core, style, procgen and assets; world only core, assets and
  style; Rapier named only in physics' dynamic import; glTF addons only in render's
  `load_gltf_addons.ts`; no encoder under `packages/`; no `?` import specifiers),
  `serialization_roundtrip_test.ts` (exit criterion 2: every built-in Component through JSON and
  MessagePack),
  `visual_reads_test.ts` (no gameplay Tick code names a Visual Component) and `type_maps_test.ts`
  (declaration merging through `@toyart/engine`, Collision Layers included).

## Critical Data (M12)

- `game.critical` (`GameCriticalFacade`): the Level's decoded Critical Data (`current()`), World
  heights (`heightAt(x, z)`), spawn points, `whenReady()` (Critical Data applied and its colliders
  built, or unavailable; while Ticks are held or the Game is paused, as soon as they are built),
  `preview(setting)` (the editor's Live Preview of the World's Level through the Room; TAE9023
  offline or when the Room plays another Level; `null` ends the Room Level's preview) and
  `stats()`. Automation: `__toyart.critical.*` plus `colliders()` and `setWorking()`.
- `engine.criticalContent` (`postRender`, before `engine.kitColliders`, also in Edit Mode): runtime
  Entities named `critical <kind>` without `uid` per Critical Data revision: the Level Recipe Entity
  (the data's Recipe, with the local setting's seed and cosmetic overrides when it names that
  Recipe, `criticalInput`), the terrain heightfield, one Entity per
  Gameplay Object with a Proxy or visual Recipe, wall boxes and the layout's Kit Grids (with
  `criticalInput`, so `engine.kitColliders` skips them). Steady Frames allocate nothing
  (`critical_content_alloc_test.ts`). A hot reload of the Level is not a Level load (nothing is
  rebuilt); leaving the Room removes its Entities. It checks the Level Recipe once per setting
  (TAE7918, TAE7919) and logs TAE9021 offline. Colliders come from the Room's Critical Data of the
  Level even when the local document has no Level Recipe (another member's preview).
- `engine.criticalHold` (`postTick`): holds the characters this client simulates until the
  colliders exist (10 s at most, TAE9022) and lifts them onto the terrain after a regeneration.
- The Editor Host gains `criticalPreview(setting)` and `setWorkingLevelRecipe(setting, levelId?)`:
  the working setting's cosmetic overrides apply to the Level Recipe Entity at once, locally, while
  that Level is loaded; disposing the editor clears it.

## Open Worlds (M13)

Guide: [docs/open-worlds.md](../../docs/open-worlds.md).

- `game.openWorld` (`GameOpenWorldFacade`) exists in every Game and is `active` in an Open World
  Room: rings, bounds, ring centre, `focus`, `chunk(key)` / `chunks()` / `onChunk` (built and
  desired state, data, revision, edit seq and ops, colliders, stalled, generation time),
  `teleport(position)` (TAE9026 outside bounds), `whenSettled()`, `editKitPiece` and `editTerrain`
  (the built-in Game Actions, answered as `GameActionOutcome`) and `stats()` (origin, Recenters,
  activation `FrameBudgetStats`, generation timing, Chunks per state, outstanding requests, stalls,
  bundle progress). Automation: `__toyart.openWorld` with `withhold(key, on)`.
- `engine.recenter` (first in `preTick`): when the focus is more than 1000 m from the Floating
  Origin in x or z, writes the `floatingOrigin` Resource to the focus rounded to 1024 m and emits
  `engine.recentered`; physics shifts in the same Tick, render in the next Frame. Options:
  `createGame({ floatingOrigin: { threshold, tile } })` (TAE9024).
- `engine.openWorldStreaming` (`postRender`, before `engine.criticalContent`): updates the
  `ChunkStreamer`, requests and releases Chunks, builds one asset bundle per Chunk and runs the
  activation units (`lowTerrain`, `fullContent`, `colliders`, `dropColliders`, `dropContent`,
  `unload`, `rebuild`) within the 2 ms `FrameBudget`; colliders only in the simulate ring, at most
  one `colliders` unit per Frame. Chunk Entities carry `streamedChunk` (runtime only). With
  `seaLevel` it spawns the camera-following `"sea"` water Entity. Offline it logs TAE9025 once and
  builds the home Chunk only.
- `engine.openWorldHold` (`postTick`): holds owned bodies and characters at the border of a Chunk
  without colliders (0.05 m soft wall), re-requests it `now`, shows the loading hint
  (`[data-toyart-loading-hint]`, `engine.openWorld.loadingHint`) after 300 ms and logs TAE9027
  after 10 s; also clamps owned Entities into the bounds.

## Default Screens and settings (M16)

Contract: [docs/architecture/m16-runtime-api.md](../../docs/architecture/m16-runtime-api.md) §17.

- `installDefaultScreens(game, options)` from `@toyart/engine/screens` installs the main menu
  (`mainMenu: true` or `{ titleKey, onPlay, backdrop }`, M22), the pause Screen on the `pause` Action, the
  settings Screen and, with a net client, the Room browser and the account Screen. `replace` swaps
  in a Game Screen of the same name (TAE9044 otherwise); `settingsTabs` picks the tabs;
  `open(name, { player })` pushes one for a Menu Owner; `dispose()` removes them. The main menu and
  pause hold Ticks only offline.
- The settings Screen writes `game.settings.update` on every change; Controls changes go through
  `input.bindings` and reach the settings by the store's Bindings write-back. Storage saves at the
  end of the Frame and the Account copy uploads after its debounce, as before.
- Settings v3 adds `graphics.resolutionScale` (0.5–1, step 0.05; `settingsV2ToV3`), applied live
  as `renderer.resolutionScale` after the Quality Preset's pixel ratio cap.
- Default Screen names, element classes and actions (`data-toy-action`, `data-toy-room`,
  `data-toy-section`, `.toy-rebind[data-toy-target]`) are stable hooks for Game CSS and tests.

## Local co-op (M20)

Contract: [docs/architecture/m20-runtime-api.md](../../docs/architecture/m20-runtime-api.md)
(ADRs 0100–0102).

- `createGame({ localPlayers })` and `defineProject({ localPlayers })` (`LocalPlayersOptions`:
  `max` 1–4, `joining`, `keyboardSplit`, `deviceLost` `"pausePlayer"` or `"pauseGame"`, `prefab`,
  `arrows`, `badges`; merged per field, the Game wins; TAE9030 for a bad value). Headless Games
  take `devices: { getGamepads }`.
- `game.localPlayers` (`LocalPlayersApi`) exists in every Game: the `localPlayers` Resource
  (`join`, `leave`, `players`, `input(slot)`, ...) plus `hud(slot)`, `character(slot)` and
  `onChange`. `localPlayerCharacter(world, slot)`, `localPlayerCharacters(world)` and
  `respawnNearGroup(world, entity)` are exported.
- With `max` above 1, `start()` awaits the one `import()` of `local_coop_lazy.ts` (the Local
  Player driver and the co-op runtime) and schedules `engine.localPlayerSpawns` (`preTick`: join
  spawns from the Prefab, TAE9029 logged once without one), `engine.groupPush` (`tick`, between
  `engine.playerIntent` and `physics.controllers`), `engine.groupFraming` (`postTick`: the
  `groupFraming` Resource and the catch-up timers) and `engine.localCoopUi` (`preRender`: HUD
  panels, the lost-device prompts, off-screen arrows, badges and the Room's guest seats). With
  `max` 1 none of it is scheduled or loaded.
- `engine.playerIntent` writes each Character's intent from its own slot's Input (neutral for
  unjoined and `deviceLost` slots); look input does not turn a Group Camera.
- Online, Local Players 1–3 join the Room as guest seats (`game.room.localPlayers`); Game Actions,
  Entity messages and ownership requests take `{ player: slot }`.
- Keep-in-Frame Rules (§8.5): `push` removes outward move intent at the limit frame's edge
  (`engine.groupPush`); a Player outside the frame for `catchUpSeconds` is respawned beside the
  Anchor Subset under both rules. The Tick framing takes its aspect from the last canvas size (16/9
  headless).
- UI hooks for Games and CSS: `.toy-player-hud[data-player]` (with `.toy-player-number` and
  `.toy-player-prompt`), `.toy-player-badge[data-player]`, `.toy-offscreen-arrow[data-player]`
  (`--toy-arrow-x`, `--toy-arrow-y`, `--toy-arrow-angle`), the `coop.reconnect` Screen of the
  `pauseGame` policy and the `coop.*` String Table keys. `game.ui.screens.owner` names the Menu
  Owner for a pause menu's Leave button; `haptics.lastPlay.slot` the last rumble's Player.
- Guide: [docs/local-coop.md](../../docs/local-coop.md).
- Automation: `__toyart.localPlayers` (`max`, `players()`, `join`, `leave`, `press`, `setAxis`,
  `framing()`); dev console: `coop.join`, `coop.leave`, `coop.list`. `replayRecording` installs
  the driver for recordings with Local Player streams.

## Gameplay Kit: interaction, pickups, checkpoints, Signals, combat, enemies (M16)

Contract: [docs/architecture/m16-runtime-api.md](../../docs/architecture/m16-runtime-api.md)
§4–§8 and §12. The code lives in `src/kit/<feature>/`, one Plugin per feature
(`<feature>_plugin.ts`, Systems named `kit<Feature>.<name>`).

- `kitInteraction`: `focus` (postTick) fills the `interactionFocus` Resource per slot and emits
  `interacted`; `prompts` (preRender, browser only) anchors `.toy-kit-prompt` elements with a
  `<toy-glyph>` and the localized verb.
- `kitPickups`: `magnet` (tick), `collect` (postTick, offline collect and local respawn) and
  `news` (preTick: `PickUp` answers, rollback with a toast, another Player's `ItemPickedUp` VFX).
- `kitCheckpoints`: `reach`, `respawn` (the Tick-timed fade-out, teleport, fade-in sequence) and
  `fallOut` (respawners below `killPlaneY` never reach `engine.levelFellOut`); the `screenFade`
  Resource, which the Level fade glue (`glue/level_fade.ts`) combines with `level.fade`.
- `kitSignals`: the `signals` Resource; `evaluate` (postTick: plates, switches, timers, gates)
  and `movers` (tick). A switch another client owns is flipped after `requestOwnership`.
- `kitCombat`: `applyDamage` (sends `Damage` to the Owner of a Remote Copy), `damageInbox`
  (preTick), `defeats` and `hitStop` (offline `time.hold("kit.hitStop")` for real milliseconds;
  online squash and camera trauma).
- `kitEnemies`: `patrol` (tick), `stomp` and `contact` (postTick).
- Allocation gates (PERF-05): `interaction_alloc_test.ts`, `magnet_alloc_test.ts`,
  `signals_alloc_test.ts`, `patrol_alloc_test.ts`.

## Gameplay Kit: Flags, items, NPCs, nav, Spawners, Dialogue, Build Mode, World Transformations, Decals (M16)

Contract: [docs/architecture/m16-runtime-api.md](../../docs/architecture/m16-runtime-api.md)
§3.4–§3.5, §9–§11 and §13–§16. Guide: [docs/gameplay-kit.md](../../docs/gameplay-kit.md); one
runnable Example per feature in [apps/examples/](../../apps/examples/).

- `kitFlags` and `kitItems` (always installed with `createKitPlugin`): the `flags` Resource
  (offline `set`, online a mirror of `FlagsChanged`; TAE9037, TAE9038) and the `kitItems`
  Resource (the offline tally, online `game.room.inventory`).
- `kitNpc`: `brain` (tick) runs each `npcBrain` state machine and writes `characterIntent.move`;
  `seek`, `flee`, `arrive` and `wander` are exported pure steering functions.
- `kitNav`: `feed` (preTick) adds the Walkable Data of `game.critical` to the `navMap` Resource;
  `pathFollower` Entities walk `findPath` routes (`@toyart/world`).
- `kitSpawners`: `run` (tick) spawns Prefabs offline from the shared `spawnSchedule`; online
  the server spawns.
- `kitDialogue`: `run` (preTick) starts a speaker's `dialogue` on `interacted`, shows speech
  bubbles and the `engine.kit.dialogue` Screen; `startDialogue(world, id, options)` from code.
- `kitBuilding`: `createBuildMode(game, options)` and its `update` System (preRender: aim,
  ghost, palette strip, and the input of `options.actions` over `BUILD_MODE_ACTIONS`). Online,
  Build Mode calls go out for its `slot`; Kit Piece and terrain edits work only for slot 0.
- `kitTransformations`: the `transformations` Resource (`play` offline, TAE9041 online) and
  `play` (tick), which runs stages and applies end states after a late join.
- `kitDecals`: `spawnDecal(world, options)`; the decal renderer in `@toyart/render` loads on
  demand.

## Test World (M16)

`createTestWorld()` from `@toyart/engine/testing` starts a headless Game for Game tests: the
project's Plugins, Level Scripts and content folder (or `contentRoot`), the Game Seed 1,
`onSystemError: "throw"` and `localPlayers` slots joined without devices.

```ts
const test = await createTestWorld({ project, level: "level.coop-yard", localPlayers: 2 });
test.axis("move", 1, 0, 1); // Player 2 walks right
test.press("jump", { ticks: 3 });
test.stepSeconds(0.5);
const hits = test.events("triggerEntered"); // payload copies since start
await test.dispose();
```

`player(slot)` and `entity(stableId)` fail with TAE9042 when nothing matches. `step(n)` runs one
Frame per Tick. Since M24, `await test.settle()` steps Ticks until no Work Queue has pending work
and `createTestRoom()` puts several Test Worlds in one Room ([below](#work-queues-pass-report-and-test-rooms-m24)).
Guide: [docs/game-testing.md](../../docs/game-testing.md).

## Performance, platform, touch and accessibility (M18)

Contract: [docs/architecture/m18-runtime-api.md](../../docs/architecture/m18-runtime-api.md);
guides [docs/mobile.md](../../docs/mobile.md), [docs/accessibility.md](../../docs/accessibility.md)
and [docs/performance.md](../../docs/performance.md).

- `game.platform` (`PlatformService`): the Capability Report (`capabilities`), `displayHz`,
  `fullscreen` (TAE9045), `orientation` (TAE9046, info) and `autoPause`, which holds the Ticks of an
  offline Game while the page is hidden (`pageVisibilityChanged`). Option
  `platform: { autoPause, orientation }` (`PlatformOptions`). Memory warnings TAE9050 every 5 s.
- `game.frameRate` (browser Games): `cap` (`FrameRateCap`, TAE9047), `state`
  (`{ cap, targetFps, reason }`) and `requestFrame()`; power saving while paused, unfocused or idle
  in Edit Mode. The setting `graphics.frameRateCap` is applied over the `frameRateCap` option on
  the first Frame.
- `game.profiler` (`GameProfiler`): `enable({ marks })`, `disable()`, `report()`; `?profile=1|marks`;
  the F3 line `sim · render · gpu ms · res · quality`.
- Start Quality for `quality: "auto"` from the Capability Report (`low` with a coarse pointer or
  ≤ 4 GB, `medium` on WebGL2 with a fine pointer, else `high`), corrected once the backend is known;
  Open World clients request the Quality's `openWorldRings`.
- Touch: the glue loads `@toyart/input/touch` when Touch Controls show, follows
  `input.touchLayout`, and turns Look Zone taps into `touchTapped` (`TouchTapped`) through
  `renderer.pick`; the Gameplay Kit's Interactables treat a tap in range as `interact`.
  `game.targetAssist` (`TargetAssist`, option `targetAssist`, TAE9048) with sticky aim and
  auto-face toward `assistTarget` (`AssistTarget`) Entities and kit enemies. Re-exports
  `DEFAULT_TOUCH_LAYOUTS` and the Touch Layout types.
- Settings v4 (`settingsV3ToV4`): `input.touchLayout`, `accessibility.textScale`, `colorVision`,
  `highContrast`, `reduceFlashing`, `holdToToggle`, `gameSpeed` (offline only, TAE9049),
  `jumpAssist`, `aimAssist`, and `graphics.dynamicResolution`, `frameRateCap`; each field is
  applied to the owning package's knob at once.
- `@toyart/engine/screens`: Graphics rows Fullscreen, Dynamic resolution, Frame rate cap; Controls
  touch rows (Customise, Mirror, Size, Opacity) while Touch Controls show; Accessibility rows Text
  size, Colour vision, High contrast, Reduce flashing, Hold to toggle (with `input.toggleActions`),
  Game speed, Jump assist, Aim assist; the touch layout Screen `engine.menu.touchLayout`.
- Device loss: a failed Device Loss Recovery (TAE2018, TAE2019) shows a dialog with a Reload
  button.
- Automation: `__toyart.perf()` (profile report, render stats, Quality, dynamic scale, frame rate,
  heap and texture MB, device losses, flash stats), `__toyart.platform()`,
  `__toyart.loseDevice()` and `__toyart.state().firstPlayableMs`.

## Visual fidelity (M21)

Contract: [docs/architecture/m21-runtime-api.md](../../docs/architecture/m21-runtime-api.md);
guide [docs/procedural-art.md](../../docs/procedural-art.md).

- **Re-exports** (§2.2): the `ultra` Quality (`AUTO_QUALITY_LEVELS`, `AntialiasMethod`), the
  Components `GrassField`, `GrassBender`, `ShaftCard`, `ContactShadow`, `ToyFigureFace` and
  `ToyFigure`, the renderer member types (`RenderTime`, `RenderEnvironment`, `TextureBakes`,
  `RenderGrass`, `RenderImpostors` and their stats), `grassBendOffset` and the grass, Impostor,
  environment and warm-up constants; Style v3 (`LightingMood`, `ShaftStyle`,
  `EnvironmentLightStyle`, `expandMood`, `MOOD_SECTIONS`); procgen's `TextureBakeSpec`,
  `BAKE_RECIPES`, `BAKE_RECIPE_VERSIONS`, `computeMeshDetail`, `openGenerationCache`, the Toy
  Figure types, `TOY_RIG_BONES`, `FIGURE_PARTS` and `FACE_EXPRESSIONS`; animation's
  `TOY_FIGURE_CLIPS`, `retargetClip` and `TOY_FIGURE_GRAPH_ID`; `GenerationLoadReport`.
- **`ultra`.** `createGame({ quality })` accepts `"ultra"`, as do `?quality=ultra`, the `quality`
  Console Command and the settings Screen's Quality row (last, with the hint
  `engine.settings.quality.ultraHint`). The start pick for `"auto"` never returns it; a stored
  `graphics.quality: "ultra"` is honoured (settings stay format v4).
- **Toy Figures.** The Visual Component `toyFigure` (`ToyFigure`: optional `spec`, `archetype`,
  `seed`, `graph` default `anim.toy-figure`) lives in the engine because it ties procgen,
  animation and render together. A new one gets `model { asset: "mesh.toy-figure" }`,
  `animator { graph }` and `toyFigureFace { blinkSeed: seed }`. The System `engine.toyFigures`
  generates each figure in the Generation Pool at the Quality's `figureDetail` (2 in headless
  Games; a Quality switch regenerates), cached under `figure`, retargets the clips and paints the
  face atlas (cached under `bake`), and fills the Resource `toyFigureModels` that render draws; the
  generation code loads through `import()` on the first figure. `engine.toyFigureMotion` (before
  `animation.animator`) feeds `speed`, `grounded` and `verticalSpeed` from `characterState`.
- **Default Grass Benders.** Every Entity with a `characterController` gets a default
  `grassBender` when it appears (unless it has one); it is an implicit Component
  (`registerImplicitComponent`), so saves leave it out while it holds its defaults.
- **Pipeline Warm-up.** A Level load runs the loading phases `baking` ("Painting the toys…":
  `generation.whenIdle()`, Texture Bakes and Impostor atlases) and `warmingUp` ("Getting ready…":
  `renderer.prewarm()`) behind the loading Screen (`GameLoadingPhase`,
  `GAME_LOADING_PHASE_KEYS`).
- **Frozen time.** `?frozen=<seconds>` (dev and automation builds) freezes `renderer.time` from the
  first Frame; while frozen the renderer holds Dynamic Resolution, turns off Adaptive Quality and
  skips the Luminance Guard readback.
- **Automation.** `__toyart.perf()` adds `pipelines` and `pipelinesSinceWarmUp`;
  `__toyart.generation.loadReport()` answers the `GenerationLoadReport` of the last Level load
  (not recorded yet: it answers `null`).

## Work Queues, pass report and Test Rooms (M24)

Contract: [docs/architecture/m24-runtime-api.md](../../docs/architecture/m24-runtime-api.md) §3,
§4 and §6; guides [docs/performance.md](../../docs/performance.md#settle-and-pending-work) and
[docs/game-testing.md](../../docs/game-testing.md#test-room).

- **`game.work`** (`WorkQueues`, the core Resource `workQueues`): the Game's Work Queue Registry
  (QA-24, ADR 0131). `src/work/engine_work_queues.ts` registers the engine's own queues
  (`open-world-chunks`, `toy-figures`, `level-warm-up`), and the realtime glue registers
  `room-content` (M23 §3.3, `src/work/room_content_queue.ts`: a Room join until its first Snapshot
  and, in an Open World Room, the simulate ring's Critical Data); the other packages register theirs
  (`generation-pool`, `generation-cache-writes`, `asset-loads`, `sfx-renders` and the render
  queues). A browser Game's settle counts its loop's worked Frames (`src/work/work_frames.ts`; on a
  hidden page one Frame per second). A Game's Plugins can register their own queues
  (`createCountedQueue`, re-exported with the Work Queue types).
- **Automation.** `__toyart.settle(options)` is `game.work.settle(options)` and
  `__toyart.pendingWork()` is `game.work.pendingWork()`. `__toyart.generation.whenIdle()` settles
  the generation queues (`GENERATION_QUEUES`) and still resolves `void` without a timeout.
  `__toyart.perf().stats.passes` and `__toyart.renderInfo().passes` are the Render Pass Report.
- **Settle errors.** TAE9051 (did not settle: `TestWorld.settle()`, the e2e `settlePage`) and
  TAE9052 (work landed during a measurement: the e2e `measureSettled`), from
  `src/work/settle_errors.ts`.
- **Per-pass report (PERF-17).** `game.profiler.report()` returns a `GameProfileReport`: the
  `ProfileReport` plus `renderPasses` (a copy of the last worked Frame's `RenderPassReport`, `null`
  headless). The F3 overlay has a `Passes` row after `Triangles` (`scene 140 · shadow[0] 61 ·
  outline 12`, or `none`). Re-exports `RenderPassName`, `RenderPassStats`, `RenderPassReport` and
  `tagRenderPass`.
- **`TestWorld.settle(options)`** (`@toyart/engine/testing`) steps one Tick per quiet Frame until
  the Game settles, at most `maxTicks` (600); TAE9051 when it does not.
- **`createTestRoom(options)`** (`@toyart/engine/testing`, QA-25): 1–8 headless client Games
  (`clients`, default 2) signed in as guests on a fake Game server, joined to one Room of the fake
  realtime server of `@toyart/net/testing`, all on one fake clock, each with seeded
  `NetworkConditions` (`latencyMs`, `jitterMs`, `lossPercent` as a head-of-line stall, `seed`).
  `TestRoom`: `clients`, `server`, `step(ticks)` (server Ticks; the clients step their own Ticks
  within each), `setNetwork(client, conditions)`, `dropConnection(client)` (resume) and
  `dispose()`. The seam is `HeadlessGameOptions.net.realtime` (`RealtimeClientSeams`: `now`,
  `wallClock`, `timers`, `simulation`, `simulationSeed`), exported for tests that wire a client
  themselves. `@toyart/engine/testing` never ships: `check:bundle` fails a production chunk that
  contains it.

## UI and Showcase Polish (M22)

Contract: [docs/architecture/m22-runtime-api.md](../../docs/architecture/m22-runtime-api.md) §12–§15;
guides [docs/ui-design.md](../../docs/ui-design.md), [docs/editor.md](../../docs/editor.md) and
[upgrading/m22-ui-polish.md](../../docs/upgrading/m22-ui-polish.md).

- **Fonts.** A browser Game calls `ui.fonts.load(["display", "body"])` at start and waits for the
  `fonts` Work Queue at most `FONT_LOAD_WAIT_S` before the first Frame (`src/glue/font_wiring.ts`);
  the readable role loads with the readable-font setting. The engine writes the Quality to
  `data-toy-quality` on the Overlay root (the pause blur reads it).
- **Default Screens v2** (`@toyart/engine/screens`). `mainMenu.backdrop` (`"live"` default,
  `"still"`, `"none"`; `live` becomes `still` at `low`, and `none` without a renderer): the title
  Screen renders the start Level behind it with Ticks held and orbits the camera at
  `TITLE_ORBIT_DEG_PER_S` (4) through a View Override on real Frame time (frozen render time with
  `?frozen=`); `still` holds after `TITLE_STILL_SETTLE_FRAMES` flushes with
  `game.frameRate.holdStill()` (reason `"still"`) until the title closes. Menu items carry icons;
  pause dims and blurs at `medium` and above; the settings side panel has a preview card;
  `loadingTips` (default `engine.tip.1..5`) change every `LOADING_TIP_S` (6 s). The loading Screen
  shows the Level's display name from the String Table key `level.<tail>` (the Level Asset ID
  without `level.`) when the active String Table has it.
- **Settings v5** (`settingsV4ToV5`): `accessibility.menuRepeatDelayS` (0.25–1, default 0.4) and
  `menuRepeatIntervalS` (0.06–0.3, default 0.12), applied to the ui menu repeat at once and shown
  as sliders on the Accessibility tab.
- **UI sounds.** `src/audio/audio_ui_sounds.ts` plays every `ui.sounds` event as
  `feel.uiMove|uiConfirm|uiBack|uiOpen|uiClose` on the `ui` Bus (nothing before audio starts; at
  most one `move` per `UI_MOVE_SOUND_INTERVAL_S`, 60 ms).
- **Dialogue v2** (`@toyart/engine/kit`). The `engine.kit.dialogue` Screen builds `dialogBox`
  (speaker plate, typewriter line, then the choices) and takes `portrait` and `speakerColor`; the
  dialogue runtime asks `game.figures.portrait(entity)` for a speaker with a `toyFigure`.
- **Portraits.** `game.figures.portrait(entity): Promise<string>` (`GameFigures`) answers a
  `PORTRAIT_SIZE_PX` (256) PNG object URL of the figure's head, cached in the Generation Cache
  namespace `portrait`; TAE9053 without a `toyFigure`. Headless it resolves to `""` and the
  dialogue box shows the speaker's initial. In a browser the head is rendered once the figure has
  been generated (`renderer.portrait`); a failed capture is not cached, so the frame keeps the
  initial and a later call tries again. Stopping the Game revokes the object URLs.
- **Engine tools.** See the Engine tool panels bullet above: the Tool Dock, the profiler that
  starts closed (`game.debug.overlay` false), Shift+F2 for Network, and the Editor Host's
  `toolPanels`, `status` and `thumbnailCache`.

## Must NOT

- Contain feature logic of its own; features live in the specific packages. The glue Systems only
  copy input into Component data.
- Import `@toyart/editor`, three.js or Rapier statically (they stay out of the static graph and the
  main bundle; `openEditor()` uses a dynamic `import()`, render and physics load theirs).
- Switch Levels between Frames: requests run at Tick boundaries only.
- Touch `window`/`document` at module evaluation (headless Games and tests import it in Deno).
- Import Preact or `src/dev/panels/` statically, or guard a dev-only import or the built-in
  Console Commands with anything but the inline literal dev gate (`devToolsAllowed()` is not folded
  by the bundler, so the panels would ship in production).

## Dependencies

- `@toyart/core`, `@toyart/style`, `@toyart/input`, `@toyart/assets`, `@toyart/animation`,
  `@toyart/physics`, `@toyart/render`, `@toyart/procgen`, `@toyart/world`
- `@toyart/ui` (since M05), `@toyart/net` (since M06)
- `@toyart/audio` (since M14: `game.audio`, the audio Plugin and glue; its runtime and
  `@toyart/procgen/sfx` load through `import()` at Game start; guide `docs/audio.md`)
- `@toyart/editor`, `@toyart/ui/preact` and `preact` (dev panels) via dynamic `import()` only.

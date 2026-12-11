# Error codes

Every ToyArtEngine error carries a stable code: `TAE` plus 4 digits. The first digit is the owning
package, the second digit the area ([ADR 0027](adr/0027-actionable-errors-and-error-code-ranges.md),
[M01 contract §10](architecture/m01-runtime-api.md#10-errors-error-codes-and-logging-dev-11-dev-12)).
Codes are never reused or renumbered; a retired code stays here marked "retired".

Each error message has the same shape, so people and AI agents can act on it without guessing:

```text
<code> <title>: <what happened>
Why: <why it is an error>
Fix: <what to do>
Docs: docs/errors.md#<code>
```

Validation errors add a `Problems:` list with one `- <path>: <message>` line per problem. Errors at
level "warn" are logged with their code (`getLogger(category).warn(error)`) instead of thrown.

| Range   | Owner                                                      |
| ------- | ---------------------------------------------------------- |
| TAE10xx | core: World, Entities, Components, schemas, queries        |
| TAE11xx | core: Systems, scheduler, loop, time, events               |
| TAE12xx | core: registry, Plugins, Resources, event registration     |
| TAE13xx | core: random, math, debug draw                             |
| TAE2xxx | render                                                     |
| TAE3xxx | input                                                      |
| TAE4xxx | style                                                      |
| TAE5xxx | animation                                                  |
| TAE6xxx | physics (M02)                                              |
| TAE70xx | assets: registry and loading (M04)                         |
| TAE71xx | assets: the import tool (`deno task assets:import`)        |
| TAE72xx | assets: documents, codec and migrations                    |
| TAE73xx | world: Levels                                              |
| TAE74xx | world: Prefabs                                             |
| TAE75xx | world: Chunk Keys and Open Worlds (M13)                    |
| TAE79xx | procgen: Cosmetic Generators (ADR 0038)                    |
| TAE8xxx | net and protocol: 80xx–84xx TS client, 85xx–89xx C# server |
| TAE90xx | engine (90xx–93xx): `createGame`, automation, dev tools    |
| TAE94xx | ui: Overlay, bindings, Screens, widgets (ADR 0055)         |
| TAE95xx | ui: localization, Glyphs, theme (ADR 0055)                 |
| TAE96xx | editor                                                     |
| TAE97xx | tooling: prerequisites, Client Sync, Game build (M07)      |
| TAE98xx | audio (ADR 0095)                                           |

`packages/engine/src/errors_catalog_test.ts` keeps this file and the catalogs in sync: every code has
exactly one `## <code> <title>` heading with its anchor, and every heading has a code.

<a id="tae1001"></a>

## TAE1001 Unknown Component

- Level: error (thrown)
- Factory: `coreErrors.unknownComponent` in `@toyart/core`
- Raised by: spawn, add, ensure, remove, has, query, automation, Level data

Typical causes: a typo in the Component name, or a Component whose Plugin is not in
`createGame({ plugins })` (or not in the Plugin's `components` list). The message lists similar
names.

```ts
// Before: "mover" is defined but never registered.
const game = createGame({ headless: true });
game.world.spawn({ mover: { speed: 1 } }); // TAE1001

// After: register the Plugin that lists the Component.
const hello = definePlugin({ name: "hello", components: [Mover] });
const fixed = createGame({ headless: true, plugins: [hello] });
```

<a id="tae1002"></a>

## TAE1002 Entity not alive

- Level: error (thrown)
- Factory: `coreErrors.entityNotAlive` in `@toyart/core`
- Raised by: add/remove on a despawned Entity

<a id="tae1003"></a>

## TAE1003 Invalid Component data

- Level: error (thrown)
- Factory: `coreErrors.invalidComponentData` in `@toyart/core`
- Raised by: spawn/add/emit/automation set/Level load validation (all problems)

Typical causes: a value outside a field's `min`/`max`, a wrong type (a string for a number), an
enum value that is not listed, or a list longer than `maxLength`. The `Problems:` list names every
field path at once, so fix them all before retrying.

```ts
// Before: the sandbox Mover schema has speed max 20.
world.spawn({ mover: { speed: 40 } }); // TAE1003, Problems: - mover.speed: ...

// After: stay inside the schema, or change the schema if the limit is wrong.
world.spawn({ mover: { speed: 4 } });
```

<a id="tae1004"></a>

## TAE1004 Invalid name

- Level: error (thrown)
- Factory: `coreErrors.invalidName` in `@toyart/core`
- Raised by: names of Components, Resources, Events, Plugins, System keys, labels; `id`; since M04 also the reserved words `__proto__`, `constructor` and `prototype` (they would reach object prototypes as document and record keys)

<a id="tae1005"></a>

## TAE1005 Invalid field definition

- Level: error (thrown)
- Factory: `coreErrors.invalidFieldDefinition` in `@toyart/core`
- Raised by: `field.*` options, defaults outside ranges; since M04 also `field.optional(field.entity())` (an entity field is never optional: `null` already means no reference)

<a id="tae1006"></a>

## TAE1006 Parent cycle

- Level: error (thrown)
- Factory: `coreErrors.parentCycle` in `@toyart/core`
- Raised by: core.hierarchy

<a id="tae1007"></a>

## TAE1007 Runaway hook cascade

- Level: error (thrown)
- Factory: `coreErrors.flushRunaway` in `@toyart/core`
- Raised by: more than 16 hook rounds

<a id="tae1008"></a>

## TAE1008 Query has several members

- Level: error (thrown)
- Factory: `coreErrors.querySingleAmbiguous` in `@toyart/core`
- Raised by: `query.single()` with several members

<a id="tae1009"></a>

## TAE1009 Duplicate Stable ID

- Level: error (thrown)
- Factory: `coreErrors.duplicateStableId` in `@toyart/core`
- Raised by: adding a `uid` whose value is live on another Entity (thrown outside phases, logged at the phase-end flush inside phases; the second Entity keeps the Component but is not indexed), spawning documents with duplicate Stable IDs (M04 §4.3)

<a id="tae1010"></a>

## TAE1010 Invalid Stable ID

- Level: error (thrown)
- Factory: `coreErrors.invalidStableId` in `@toyart/core`
- Raised by: a malformed `uid` value: not lower-case kebab segments joined by "/" (M04 §4.3)

<a id="tae1011"></a>

## TAE1011 Invalid Component migrations

- Level: error (thrown)
- Factory: `coreErrors.invalidComponentMigrations` in `@toyart/core`
- Raised by: `defineComponent` whose `migrations` do not cover versions 1..version-1 exactly once (M04 §4.1)

<a id="tae1101"></a>

## TAE1101 System order cycle

- Level: error (thrown)
- Factory: `coreErrors.systemOrderCycle` in `@toyart/core`
- Raised by: schedule resolution

<a id="tae1102"></a>

## TAE1102 Unknown order reference

- Level: error (thrown)
- Factory: `coreErrors.unknownOrderReference` in `@toyart/core`
- Raised by: `after`/`before` (did-you-mean)

Typical causes: a typo, a short name of another Plugin's System (use the full `plugin.system`
name), or a label no System declares. Reserved engine labels (`physics`, `physicsWriteback`, ...)
may be named before their Plugin exists.

```ts
// Before: "tween" is not a System name.
defineSystem({ phase: "postTick", before: ["animation.tween"], run });

// After: the full name as game.printSystems() shows it.
defineSystem({ phase: "postTick", before: ["animation.tweens"], run });
```

<a id="tae1103"></a>

## TAE1103 Order reference in another phase

- Level: error (thrown)
- Factory: `coreErrors.crossPhaseOrder` in `@toyart/core`
- Raised by: `after`/`before` naming a System in another phase

<a id="tae1104"></a>

## TAE1104 Invalid step count

- Level: error (thrown)
- Factory: `coreErrors.invalidStepCount` in `@toyart/core`
- Raised by: `step(ticks)` not a non-negative safe integer

<a id="tae1105"></a>

## TAE1105 Catch-up limit reached

- Level: warn (logged with the code)
- Factory: `coreErrors.catchUpLimitReached` in `@toyart/core`
- Raised by: frame loop dropped Ticks (rate-limited)

Typical causes: one long Frame (a stall while loading, a debugger pause, a GC spike). Browser Games
start the first Frame after a hidden tab becomes visible with delta 0, so switching tabs does not log
it. If it repeats every second, the Ticks themselves are too slow: record a Frame in the browser's
performance panel (per-System timings arrive with DEV-10), or lower `tickRate`.

<a id="tae1106"></a>

## TAE1106 Time scale out of range

- Level: error (thrown)
- Factory: `coreErrors.timeScaleOutOfRange` in `@toyart/core`
- Raised by: `setScale` outside 0..4 or NaN

<a id="tae1107"></a>

## TAE1107 System failed

- Level: error (thrown)
- Factory: `coreErrors.systemFailed` in `@toyart/core`
- Raised by: wraps an error thrown by a System (system, phase, tick, cause)

<a id="tae1108"></a>

## TAE1108 Undeclared event read

- Level: error (thrown)
- Factory: `coreErrors.undeclaredEventRead` in `@toyart/core`
- Raised by: `ctx.events.read` of a name not in `reads`

Typical cause: a System reads an event type it did not declare, so the scheduler cannot know it
depends on it.

```ts
// Before
defineSystem({
  run(world, { events }) {
    for (const e of events.read("propBumped")) {}
  },
});

// After: declare the read.
defineSystem({
  reads: ["propBumped"],
  run(world, { events }) {
    for (const e of events.read("propBumped")) {}
  },
});
```

<a id="tae1109"></a>

## TAE1109 Event backlog overflow

- Level: warn (logged with the code)
- Factory: `coreErrors.eventBacklogOverflow` in `@toyart/core`
- Raised by: more than `maxEventBacklog` unread events of one type

<a id="tae1110"></a>

## TAE1110 Called inside a phase

- Level: error (thrown)
- Factory: `coreErrors.calledInsidePhase` in `@toyart/core`
- Raised by: `step`, `advance`, `loadLevel` or `world.flush` called from inside a phase

<a id="tae1111"></a>

## TAE1111 Simulation disposed

- Level: error (thrown)
- Factory: `coreErrors.simulationDisposed` in `@toyart/core`
- Raised by: any Simulation method after `dispose()`

<a id="tae1112"></a>

## TAE1112 Invalid simulation options

- Level: error (thrown)
- Factory: `coreErrors.invalidSimulationOptions` in `@toyart/core`
- Raised by: `createSimulation` options out of range (all problems)

<a id="tae1113"></a>

## TAE1113 Unknown System

- Level: error (thrown)
- Factory: `coreErrors.unknownSystem` in `@toyart/core`
- Raised by: `setSystemEnabled` with an unknown full name (did-you-mean)

<a id="tae1114"></a>

## TAE1114 Invalid Perspective

- Level: error (thrown)
- Factory: `coreErrors.invalidPerspective` in `@toyart/core`
- Raised by: `perspective.set()` and the Level validation of `loadLevel`/`level.request` with a value
  that is not one of `PERSPECTIVES` (did-you-mean); an unknown `SimulationOptions.perspective`
  is a TAE1112 problem instead (M02 contract §3.2)

<a id="tae1115"></a>

## TAE1115 Hot replace outside dev builds

- Level: error (thrown)
- Factory: `coreErrors.hotReplaceOutsideDev` in `@toyart/core`
- Raised by: `Simulation.hotReplace()` and `Simulation.replaceSystems()` (Behavior hot reload,
  EDT-26, M08 contract §18) in a production build (`import.meta.env.DEV === false`)
- What: the engine was asked to replace Plugins' Systems and Behavior schemas in a build that is
  not a dev build.
- Why: replacing code while the Game runs is a development tool; a shipped Game never changes its
  Systems at run time.
- Fix: call `hotReplace` only from the dev-build path (the engine's `__toyartHot.projectChanged`,
  which `toyartVite()` wires up in dev); in a production build, reload the page to run new code.

<a id="tae1116"></a>

## TAE1116 Assist time scale out of range

- Level: error (thrown)
- Factory: `coreErrors.assistScaleOutOfRange` in `@toyart/core`
- Raised by: setting `time.assistScale` (the Game Speed assist, A11Y-07, M18 §13.6) to a value that
  is not a number in 0.5..1
- What: the Game Speed assist multiplies the time scale (effective scale = `scale × assistScale`).
- Why: Game Speed slows a Game to 50–100 %; other speeds belong to `time.setScale` (TAE1106).
- Fix: set a value in 0.5..1 (the settings applier writes `accessibility.gameSpeed`), or use
  `time.setScale()` for other time scales.

<a id="tae1201"></a>

## TAE1201 Duplicate name

- Level: error (thrown)
- Factory: `coreErrors.duplicateName` in `@toyart/core`
- Raised by: registry (names both Plugins)

<a id="tae1202"></a>

## TAE1202 Unknown Resource

- Level: error (thrown)
- Factory: `coreErrors.unknownResource` in `@toyart/core`
- Raised by: `world.resource` (did-you-mean)

<a id="tae1203"></a>

## TAE1203 Registry frozen

- Level: error (thrown)
- Factory: `coreErrors.registryFrozen` in `@toyart/core`
- Raised by: registration after `createSimulation` returned

<a id="tae1204"></a>

## TAE1204 Unknown event

- Level: error (thrown)
- Factory: `coreErrors.unknownEvent` in `@toyart/core`
- Raised by: `emit`, `reads`, `reader` (did-you-mean)

<a id="tae1205"></a>

## TAE1205 Unknown Work Queue

- Level: error (`settle()` rejects)
- Factory: `coreErrors.unknownWorkQueue` in `@toyart/core`
- Raised by: `game.work.settle({ queues })` and `__toyart.settle({ queues })` with a queue name
  that is not registered in the Game's Work Queue Registry (QA-24, M24 §3.1; did-you-mean)
- Fix: use a name from `game.work.list()`, or register the queue before settling.

<a id="tae1301"></a>

## TAE1301 Invalid Seed part

- Level: error (thrown)
- Factory: `coreErrors.invalidSeedPart` in `@toyart/core`
- Raised by: `deriveSeed` number part not a safe integer (TS and C#)

<a id="tae1302"></a>

## TAE1302 Invalid Seed string

- Level: error (thrown)
- Factory: `coreErrors.invalidSeedString` in `@toyart/core`
- Raised by: `deriveSeed` string with a lone surrogate (TS and C#)

<a id="tae1303"></a>

## TAE1303 Invalid random arguments

- Level: error (thrown)
- Factory: `coreErrors.invalidRandomArguments` in `@toyart/core`
- Raised by: `int` bounds, `pick` on empty, bad weights

<a id="tae1304"></a>

## TAE1304 Debug draw overflow

- Level: warn (logged with the code)
- Factory: `coreErrors.debugDrawOverflow` in `@toyart/core`
- Raised by: more debug shapes than the buffers hold

<a id="tae2001"></a>

## TAE2001 No renderer backend

- Level: error (thrown)
- Factory: `renderErrors.noRendererBackend` in `@toyart/render`
- Raised by: neither WebGPU nor WebGL2 (or forced backend unavailable)

<a id="tae2002"></a>

## TAE2002 Renderer unavailable

- Level: error (thrown)
- Factory: `renderErrors.rendererUnavailable` in `@toyart/render`
- Raised by: capture headless or before `start()` finished

<a id="tae2003"></a>

## TAE2003 Several active cameras

- Level: warn (logged with the code)
- Factory: `renderErrors.multipleActiveCameras` in `@toyart/render`
- Raised by: more than one active `camera`

<a id="tae2004"></a>

## TAE2004 No active camera

- Level: warn (logged with the code)
- Factory: `renderErrors.noActiveCamera` in `@toyart/render`
- Raised by: no active `camera` while rendering (default pose at the origin)

<a id="tae2005"></a>

## TAE2005 Capture failed

- Level: error (thrown)
- Factory: `renderErrors.captureFailed` in `@toyart/render`
- Raised by: readback or encode failure

<a id="tae2006"></a>

## TAE2006 Renderer lost

- Level: error (logged with the code)
- Factory: `renderErrors.rendererLost` in `@toyart/render`
- Raised by: the WebGPU device's `lost` promise or the canvas's `webglcontextlost` event after a
  successful start (a device destroyed by `stop()` is not reported)

<a id="tae2007"></a>

## TAE2007 Invalid camera settings

- Level: warn (logged once per camera per change)
- Factory: `renderErrors.invalidCameraSettings` in `@toyart/render`
- Raised by: `render.camera` when `camera.bounds.min` exceeds `bounds.max` on some axis, or
  `rigSettings.minPitchDeg` exceeds `maxPitchDeg`; the invalid part is ignored (M02 contract §8.1)

<a id="tae2008"></a>

## TAE2008 Quality switch failed

- Level: error (logged; the promise rejects)
- Factory: `renderErrors.qualitySwitchFailed` in `@toyart/render`
- Raised by: `setQuality` or the step-down monitor when the new Quality Preset's graphs fail to compile; the previous preset is restored (M03 contract §8.5)

<a id="tae2009"></a>

## TAE2009 Unknown Quality Preset

- Level: error (thrown)
- Factory: `renderErrors.unknownQualityPreset` in `@toyart/render`
- Raised by: `setQuality` or `qualitySettings` with a name other than "low", "medium", "high"

<a id="tae2010"></a>

## TAE2010 Invalid Paper Cutout

- Level: warn (once per Entity)
- Factory: `renderErrors.invalidPaperCutout` in `@toyart/render`
- Raised by: render sync: a polygon with fewer than 3 or more than 64 points, self-intersecting or with zero area, or `mesh` and `paperCutout` on one Entity; the cutout renders as a `rect` of its size

<a id="tae2011"></a>

## TAE2011 Particle capacity exceeded

- Level: warn (at most once per 5 s)
- Factory: `renderErrors.particleCapacityExceeded` in `@toyart/render`
- Raised by: `render.particles` when live particles exceed the Quality Preset's ring buffer

<a id="tae2012"></a>

## TAE2012 Unknown particle preset

- Level: error (thrown)
- Factory: `renderErrors.unknownParticlePreset` in `@toyart/render`
- Raised by: `emitParticles` with a name that is not a `ParticlePresetName`

<a id="tae2013"></a>

## TAE2013 Unexpected recompile

- Level: warn (once per material key and variant)
- Factory: `renderErrors.unexpectedRecompile` in `@toyart/render`
- Raised by: the recompile guard: an existing render object node-built a second time outside a Quality switch (invariants U1, U3; M03 contract §8.6). Drive the value through a uniform, or change it only inside a Quality switch

<a id="tae2014"></a>

## TAE2014 Quality step down

- Level: warn
- Factory: `renderErrors.qualityStepDown` in `@toyart/render`
- Raised by: the auto-quality monitor after a mean Frame time above 20 ms for 3 s; set `renderer.autoQuality = false` or `quality: "high"` to keep the preset

<a id="tae2015"></a>

## TAE2015 Several renderables

- Level: warn (logged with the code)
- Factory: `renderErrors.severalRenderables` in `@toyart/render`
- Raised by: an Entity with more than one of `model`, `paperCutout` and `mesh`; logged once per Entity, render draws one by precedence model > paperCutout > mesh (M04 §12.1)

<a id="tae2016"></a>

## TAE2016 Group Camera rig unsupported

- Level: warn (logged with the code)
- Factory: `renderErrors.groupCameraRigUnsupported` in `@toyart/render`
- Raised by: `render.camera` when the used camera has `groupCamera` and its resolved rig is `follow`, `orbit` or `free`; logged once per camera, the Group Camera is ignored and `camera.follow` is used (M20 §8.1)

<a id="tae2017"></a>

## TAE2017 Decal texture unavailable

- Level: warn (logged once per Asset)
- Factory: `decalErrors.decalTextureUnavailable` in `@toyart/render` (lazy decal renderer)
- Raised by: the lazy decal renderer when a decal's `texture` Asset fails to load; its decals are not drawn (M16 §16)
- Fix: Check the Asset ID (a `texture.*` in the Asset Manifest) and that `deno task assets:import` ran.

<a id="tae2018"></a>

## TAE2018 Renderer recovery failed

- Level: error (logged; the engine shows the error Screen with a Reload button)
- Factory: `deviceLossErrors.recoveryFailed` in `@toyart/render` (lazy recovery chunk)
- Raised by: Device Loss Recovery (REN-29, M18 §9.2) when creating the new renderer, its Quality
  warm-up or the rebuild of the render state from Components throws after a GPU device loss
- Why: without a working renderer nothing can be drawn; the World, the Room and the UI keep running
  (ADR 0118).
- Fix: reload the page; if it repeats, update the GPU driver or try `?renderer=webgl2`, and report
  the cause in the log.

<a id="tae2019"></a>

## TAE2019 GPU device lost too often

- Level: error (logged; drawing stays stopped and the error Screen shows a Reload button)
- Factory: `deviceLossErrors.deviceLostTooOften` in `@toyart/render` (lazy recovery chunk)
- Raised by: a fourth GPU device loss within 60 s (TUNED, M18 §9.2)
- Why: a device that keeps failing would make recovery loop forever.
- Fix: reload the page; lower the Quality Preset or try `?renderer=webgl2` when the GPU is
  overloaded.

<a id="tae2020"></a>

## TAE2020 Quality stepped up

- Level: info (logged with the code; the catalog entry has level warn)
- Factory: `qualityStepErrors.qualityStepUp` in `@toyart/render` (lazy step-up probe)
- Raised by: Adaptive Quality (PERF-08, M18 §8.3) stepping the Quality Preset up once per Game
  after dynamic resolution sat at its ceiling for 10 s and GPU time (timestamp queries) and Frame
  work stayed at or below 40 % of the frame budget
- Fix: none needed; set `renderer.autoQuality = false` or a fixed `quality` to keep the preset.
  (The contract's table named this code TAE2015, which M04 already gave "Several renderables";
  see the implementation note in `docs/architecture/m18-runtime-api.md` §8.3.)

<a id="tae2021"></a>

## TAE2021 Environment map regeneration failed

- Level: warn (logged once)
- Factory: `visualFidelityErrors.environmentRegenerationFailed` in `@toyart/render` (lazy backend)
- Raised by: the environment light (REN-33, M21 §5) when rendering the sky into the cube map or
  PMREMing it fails; materials keep the spherical-harmonics probe only
- Fix: nothing to do for Players; report it with `renderInfo()` if it repeats on a working GPU.

<a id="tae2022"></a>

## TAE2022 Bake failed

- Level: warn
- Factory: `visualFidelityErrors.bakeFailed` in `@toyart/render` (lazy backend)
- Raised by: a Texture Bake (PROC-33, M21 §11.2) or an Impostor atlas (REN-39, §13) that fails to
  render; the part uses the neutral bake (an Impostor species keeps its mesh)
- Fix: check the bake spec (TAE7963) and the GPU; report it with `renderInfo()` if it repeats.

<a id="tae2023"></a>

## TAE2023 Pipeline budget exceeded

- Level: warn (once per Level and Quality)
- Factory: `visualFidelityErrors.pipelineBudgetExceeded` in `@toyart/render` (lazy backend)
- Raised by: the Level warm-up (REN-41, M21 §9.2) when `renderer.stats.pipelines` after warm-up
  is above `QualitySettings.pipelineBudget` (64 / 96 / 128 / 160); `look_targets.e2e.ts` fails on it
- Fix: use fewer Material Family × role × kind combinations in the Level, or merge variants that
  differ only by data.

<a id="tae2024"></a>

## TAE2024 Texture Bake budget exceeded

- Level: warn (names the Level)
- Factory: `visualFidelityErrors.bakeBudgetExceeded` in `@toyart/render` (lazy backend)
- Raised by: the bake runner (M21 §11.2) when a Level's Texture Bakes exceed
  `QualitySettings.textureBakeGpuBytes`; the largest bakes are halved until they fit, none is dropped
- Fix: share bake specs between parts (identical specs share one texture), or use fewer seeds.

<a id="tae2025"></a>

## TAE2025 Invalid grass density grid

- Level: error (logged; the field is ignored)
- Factory: `visualFidelityErrors.invalidGrassDensity` in `@toyart/render` (lazy backend)
- Raised by: the Grass Field renderer (REN-38, M21 §12.1) for a `grassField` whose `density.data`
  does not hold `ceil(size.x / cellM) × ceil(size.y / cellM)` bytes
- Fix: repaint the field with the editor's grass brush, or set `density.data` to `""` (full
  everywhere).

<a id="tae2026"></a>

## TAE2026 Font file failed to load

- Level: warn (logged once per file)
- Factory: `uiAssetErrors.fontFileFailed` in `@toyart/ui` (`packages/ui/src/ui_asset_errors.ts`)
- Raised by: `ui.fonts.load` (UI-20, M22 §4.4) when a bundled WOFF2 file of a loaded role fails
  to load; the role's metric-matched `"<Family> Fallback"` face stays in use and the file is listed
  in `ui.fonts.failed`
- Fix: check that the build includes the font (`packages/ui/assets/fonts/`) and that the server
  sends it; the browser's network panel shows the failed request.

<a id="tae2027"></a>

## TAE2027 Unknown icon name

- Level: warn (logged once per name, dev and automation builds)
- Factory: `uiAssetErrors.unknownIcon` in `@toyart/ui` (`packages/ui/src/ui_asset_errors.ts`)
- Raised by: `<toy-icon name>` and the editor's `Icon` (UI-21, M22 §5.3) for a name that is not in
  `ICON_NAMES`; nothing is drawn, and the message names the nearest known name
- Fix: use a name from `ICON_NAMES`, or add the icon to `tools/ui/icons.json` and run
  `deno task ui:vendor`.

<a id="tae3001"></a>

## TAE3001 Unknown input name

- Level: error (thrown)
- Factory: `inputErrors.unknownInputName` in `@toyart/input`
- Raised by: Action/Axis name with no options entry (automation, injection)

Typical causes: a typo (`"jmp"`), or a Game Action that is not in `createGame({ input })`. The
defaults are listed in `defaultInputOptions`; Game Actions are added there and augment
`InputActions`.

```ts
game.input.press("jmp"); // Before: TAE3001 (did you mean "jump"?)
game.input.press("jump"); // After
```

<a id="tae3002"></a>

## TAE3002 Unknown Binding

- Level: error (thrown)
- Factory: `inputErrors.unknownBinding` in `@toyart/input`
- Raised by: Binding string not in the union

<a id="tae3003"></a>

## TAE3003 Binding dimension mismatch

- Level: error (thrown)
- Factory: `inputErrors.bindingDimensionMismatch` in `@toyart/input`
- Raised by: button binding on an Axis, 1D on a 2D Axis, and so on

<a id="tae3004"></a>

## TAE3004 Invalid Axis value

- Level: error (thrown)
- Factory: `inputErrors.invalidAxisValue` in `@toyart/input`
- Raised by: injected value of the wrong shape or non-finite

<a id="tae3005"></a>

## TAE3005 Invalid input option

- Level: error (thrown)
- Factory: `inputErrors.invalidInputOption` in `@toyart/input`
- Raised by: `createInputPlugin`/`createGame({ input })` options out of range or malformed
  (`deadzone`, `touchControls`, `pointerLock`, `devices`, an `actions`/`axes` entry that is not a
  list), and an `InjectOptions.ticks` that is not a non-negative safe integer

<a id="tae3006"></a>

## TAE3006 Invalid input recording

- Level: error (thrown, every problem listed)
- Factory: `inputErrors.invalidInputRecording` in `@toyart/input`
- Raised by: `parseInputRecording` and `game.input.replay` (wrong format or version, unsorted Ticks,
  bad flags or values, unknown Action/Axis/device names, a tick rate different from the Game's;
  M02 contract §9.4). Since M20 (§7.2) also: version 3 or above, `localPlayers` in a version 1
  file, a Local Player stream with a slot outside 1–3 or a slot used twice, a `joinTick` outside
  `[0, ticks)`, a `leaveTick` not after `joinTick` or above `ticks`, stream entry Ticks (counted
  from `joinTick`) past the stream's end, and malformed `expect.entities`

<a id="tae3007"></a>

## TAE3007 Input recording conflict

- Level: error (thrown)
- Factory: `inputErrors.inputRecordingConflict` in `@toyart/input`
- Raised by: `startRecording`, `stopRecording` or `replay` in the wrong state (recording and replay are
  exclusive). Since M20 (§7.4) also `replay` of a recording with Local Player streams that cannot
  be satisfied: no Local Player driver (`localPlayers.max` 1), a stream slot at or above `max`, or
  a stream slot already held by a live Player. Since M22 (§2.3) also `startRecording`, `replay` or
  `checkReplay` before `game.start()` resolved, while the on-demand recording code still loads

<a id="tae3008"></a>

## TAE3008 Invalid haptic effect

- Level: error (thrown)
- Factory: `inputErrors.invalidHapticEffect` in `@toyart/input`
- Raised by: `haptics.play` with an unknown preset or an invalid pattern (magnitudes outside 0..1,
  duration outside 1..5000 ms) and the `haptics.intensity` setter outside 0..1 (M02 contract §9.3);
  since M20 (§6) also `haptics.play(effect, { slot })` with a slot that is not 0, 1, 2 or 3

<a id="tae3009"></a>

## TAE3009 Input consume outside Tick

- Level: error (thrown)
- Factory: `inputErrors.inputConsumeOutsideTick` in `@toyart/input`
- Raised by: `input.consume` from a frame phase or outside phases (M02 contract §9.2)

<a id="tae3010"></a>

## TAE3010 Unknown Binding Context

- Level: error (thrown)
- Factory: `inputErrors.unknownBindingContext` in `@toyart/input`
- Raised by: `input.contexts.push(name)` with an undefined name or `"gameplay"` (always the bottom of the stack); did-you-mean

<a id="tae3011"></a>

## TAE3011 Invalid Binding Contexts

- Level: error (thrown, every problem listed)
- Factory: `inputErrors.invalidBindingContexts` in `@toyart/input`
- Raised by: `createGame({ input: { contexts } })`: a target in two contexts, unknown Action or Axis names, a bad context name, `gameplay` with lists, the reserved `editor`, an unknown `over`

<a id="tae3012"></a>

## TAE3012 Invalid Binding string

- Level: error (thrown; warn inside `bindings.load`)
- Factory: `inputErrors.invalidBindingString` in `@toyart/input`
- Raised by: `parseBindingString` with a string that is no control id, `2d:up/down/left/right` or `1d:negative/positive` composite; did-you-mean

<a id="tae3013"></a>

## TAE3013 Capture in progress

- Level: error (thrown)
- Factory: `inputErrors.captureInProgress` in `@toyart/input`
- Raised by: `input.captureNext()` while another capture is pending

<a id="tae3014"></a>

## TAE3014 Unknown Binding Preset

- Level: error (thrown)
- Factory: `inputErrors.unknownBindingPreset` in `@toyart/input`
- Raised by: `input.bindings.applyPreset(name)` with an undefined preset; lists the names

<a id="tae3015"></a>

## TAE3015 Stale Binding override

- Level: warn (logged with the code)
- Factory: `inputErrors.staleBindingOverride` in `@toyart/input`
- Raised by: `input.bindings.load` (stored settings) naming a target this Game no longer has; the entry is skipped

<a id="tae3016"></a>

## TAE3016 Invalid rebind

- Level: error (thrown; warn inside `bindings.load`)
- Factory: `inputErrors.invalidRebind` in `@toyart/input`
- Raised by: `rebind` with a `part` on a target without a keyboard composite or a Binding of the wrong dimension, and `set`/`applyPreset`/a stored override that would leave `menuConfirm`, `menuBack`, `menuUp` or `menuDown` without a Binding on a device kind (the menu safeguard, M05 §8.4)

<a id="tae3017"></a>

## TAE3017 Input change inside Tick

- Level: error (thrown)
- Factory: `inputErrors.inputChangeInsideTick` in `@toyart/input`
- Raised by: `contexts.push`, a context release, `releaseAll`, `captureNext` or a Binding change (`set`, `rebind`, `reset`, `applyPreset`, `load`, `reserve`) inside `preTick`/`tick`/`postTick`

<a id="tae3018"></a>

## TAE3018 Binding conflict detected

- Level: warn (logged once per conflict)
- Factory: `inputErrors.bindingConflictDetected` in `@toyart/input`
- Raised by: `input.bindings.load` (stored overrides plus a Game update) leaving two targets of one conflict scope on one control

<a id="tae3019"></a>

## TAE3019 Local Player change in a Tick

- Level: error (thrown)
- Factory: `inputErrors.localPlayerChangeInsideTick` in `@toyart/input`
- Raised by: `localPlayers.joining =`, `localPlayers.join` or `localPlayers.leave` inside `preTick`/`tick`/`postTick`

<a id="tae3020"></a>

## TAE3020 Local Player join refused

- Level: error (thrown)
- Factory: `inputErrors.localPlayerJoinRefused` in `@toyart/input`
- Raised by: `localPlayers.join` or `localPlayers.leave` when local co-op is off (`localPlayers.max` 1), every slot is taken, the slot is taken, the device is owned by another Player, slot 0 is asked to leave, or `touch` is asked for a slot other than 0; also a slot outside `1..max-1`, a slot reserved by a running replay, `leave` of a slot that has not joined, `{ kind: "any" }` for an extra slot, and a keyboard half next to the whole keyboard other than `keyboardRightHand` with `keyboardSplit`

<a id="tae3021"></a>

## TAE3021 Invalid Touch Layout

- Level: error (thrown, every problem listed at once)
- Factory: `touchErrors.invalidTouchLayout` in `@toyart/input`
- Raised by: `validateTouchLayout` and a Project Definition's `input.touchLayouts` (INP-10,
  M18 §12.2) with an unknown control kind, a duplicate or non-camelCase id, coordinates outside
  0..1, a `sizeRem` outside 2..12, a button without a binding, two buttons with one binding, or
  overlapping zones of the same kind
- Fix: fix each listed problem, or omit the Perspective to use `DEFAULT_TOUCH_LAYOUTS`.

<a id="tae3022"></a>

## TAE3022 Toggle Action is not a button Action

- Level: error (thrown)
- Factory: `toggleActionsErrors.toggleActionNotButton` in `@toyart/input`
- Raised by: `input.toggleActions` (hold-to-toggle, A11Y-07, M18 §13.6) naming an Axis or an
  Action without Bindings
- Why: hold-to-toggle flips the held state of a button Action; nothing else has one.
- Fix: list only button Actions that have Bindings.

<a id="tae4001"></a>

## TAE4001 Invalid Style Preset

- Level: error (thrown)
- Factory: `styleErrors.invalidStylePreset` in `@toyart/style`
- Raised by: `validateStylePreset` (all problems)

<a id="tae4002"></a>

## TAE4002 Unknown palette slot

- Level: error (thrown)
- Factory: `styleErrors.unknownPaletteSlot` in `@toyart/style`
- Raised by: `resolveColor` (render logs it as warn and uses magenta)

Typical causes: a palette slot name with a typo, or a slot from another Style Preset. A magenta mesh
in the browser is this warning. Use a slot the preset defines (`style.preset.palette`) or a Hex color.

```ts
mesh: {
  color: "felt-gras";
} // Before: TAE4002, renders magenta
mesh: {
  color: "felt-grass";
} // After (or a Hex such as "#5A8F4E")
```

<a id="tae4003"></a>

## TAE4003 Unknown Style Preset

- Level: error (thrown)
- Factory: `styleErrors.unknownStylePreset` in `@toyart/style`
- Raised by: an unknown preset id (`getStylePreset`, `registry.preset`, blends, Level style); the message lists the shipped ids ("diorama", "storybook")

<a id="tae4004"></a>

## TAE4004 Unsupported style override

- Level: retired in M03 (string palette ids are supported since STY-09; unknown ids raise TAE4006)
- Factory: `styleErrors.unsupportedStyleOverride` in `@toyart/style` (kept so the code stays listed)
- Raised by: nothing since M03

<a id="tae4005"></a>

## TAE4005 Invalid style blend

- Level: error (thrown)
- Factory: `styleErrors.invalidStyleBlend` in `@toyart/style`
- Raised by: `createGame`, `style.set`/`transition`, `resolveStyleSpec`, Level load: `blend` empty, a weight negative or non-finite, or the weights sum to 0

<a id="tae4006"></a>

## TAE4006 Unknown palette

- Level: error (thrown)
- Factory: `styleErrors.unknownPalette` in `@toyart/style`
- Raised by: a string `palette` override or `registry.palette` with an unregistered id

<a id="tae4007"></a>

## TAE4007 Unknown style layer

- Level: error (thrown); warn once per Entity for Style Zones
- Factory: `styleErrors.unknownStyleLayer` in `@toyart/style`
- Raised by: `style.push(id)`, a duplicate active layer id, `registry.layer`; a `styleZone.style` that is neither a registered layer nor a Style Preset

<a id="tae4008"></a>

## TAE4008 Style Zone anchor

- Level: warn (once per cause)
- Factory: `styleErrors.styleZoneAnchor` in `@toyart/style`
- Raised by: `style.evaluate` when Style Zones exist but no Entity has `styleAnchor`, several do, or the anchor is not a root Entity

<a id="tae4009"></a>

## TAE4009 Invalid style transition

- Level: error (thrown)
- Factory: `styleErrors.invalidStyleTransition` in `@toyart/style`
- Raised by: `transition`, `push` (`blendIn`), `setWeight`, `release`: `durationS` negative or non-finite, an unknown `ease`, a weight outside 0..1

<a id="tae4010"></a>

## TAE4010 Unknown style channel

- Level: error (thrown)
- Factory: `styleErrors.unknownStyleChannel` in `@toyart/style`
- Raised by: `styleChannel(path)` with a path that is not in `STYLE_LAYOUT` (did-you-mean)

<a id="tae4011"></a>

## TAE4011 Style layer limit

- Level: warn (once)
- Factory: `styleErrors.styleLayerLimit` in `@toyart/style`
- Raised by: `style.evaluate` with more than 32 active Style Layers (the lowest-priority ones are skipped)

<a id="tae4012"></a>

## TAE4012 Projection not blendable

- Level: error (thrown); warn once per Entity for Style Zones
- Factory: `styleErrors.projectionNotBlendable` in `@toyart/style`
- Raised by: `resolveStyleSpec` (blend contributors disagree), `transition`, `push`, `setWeight` or a static override that would change `camera.projection`; only `style.set` (and a Level style without `styleTransition`) may change it

<a id="tae4013"></a>

## TAE4013 Duplicate style registration

- Level: error (thrown)
- Factory: `styleErrors.duplicateStyleRegistration` in `@toyart/style`
- Raised by: `registerPreset`, `registerPalette`, `register` with a taken id and a different value, or any shipped id

<a id="tae4014"></a>

## TAE4014 Signal colours too close for a colour vision mode

- Level: error (thrown, every problem listed at once)
- Factory: `colorVisionErrors.signalColorsTooClose` in `@toyart/style`
- Raised by: `checkStylePreset` (A11Y-02, M18 §13.2) when, simulated for protanopia, deuteranopia
  or tritanopia, two Signal Slots differ by less than OKLab ΔE 0.10, or a Signal Slot differs by less
  than 0.08 from a ground slot (`felt-grass`, `wood`, `sand-path`, `cream`, `soil`)
- Fix: change the listed slots in the `colorVision.<mode>` Style Layer or the preset's palette.

<a id="tae4015"></a>

## TAE4015 Invalid Lighting Mood

- Level: error (thrown, every problem listed)
- Factory: `styleErrors.invalidLightingMood` in `@toyart/style`
- Raised by: `validateMoods` (`checkStylePreset`, `registerPreset`; STY-14, M21 §4.1) when a Lighting
  Mood touches a section outside `MOOD_SECTIONS`, or the preset's `mood` names no key of `moods`
- Fix: move the other fields out of the Mood into the preset itself, or set `mood` to a key of
  `moods`.

<a id="tae4016"></a>

## TAE4016 Unknown Lighting Mood

- Level: error (at registration or Level load; ignored and logged once at runtime)
- Factory: `styleErrors.unknownLightingMood` in `@toyart/style`
- Raised by: a style override (a Level's `style.overrides`, a Style Layer or a Style Zone) whose
  `mood` names a Mood that no contributing Style Preset defines (M21 §4.2)
- Fix: use a Mood of the Level's Style Preset, or add the Mood to that preset's `moods`.

<a id="tae4017"></a>

## TAE4017 Style resolution not loaded

- Level: error (thrown)
- Factory: `styleErrors.styleResolutionNotLoaded` in `@toyart/style`
- Raised by: a style resolution call through `@toyart/engine` (`resolveStyleSpec`,
  `completeStylePreset`, `resolveStyle`, `expandMood`) before the style Plugin loaded the lazy
  entry `@toyart/style/resolve` during `game.start()` (PERF-21, M24 §5.3; only once that move
  ships)
- Fix: await `game.start()` first, or import `@toyart/style/resolve` directly.

<a id="tae5001"></a>

## TAE5001 Invalid tween path

- Level: error (thrown)
- Factory: `animationErrors.tweenPathInvalid` in `@toyart/animation`
- Raised by: path unknown or not numeric (quaternion fields included)

Typical causes: a typo in the path, a Component that is not registered, or a path that ends in a
non-numeric field. Tween a `number` field or one component of a `vec2`/`vec3`; rotations are
tweened through `mesh.offset.rotationDeg.y` (degrees), not the `transform.rotation` quaternion.

```ts
tween(world, toy, "transform.rotation.y", { by: 1, duration: 1 }); // Before: TAE5001
tween(world, toy, "mesh.offset.rotationDeg.y", { by: 90, duration: 1 }); // After
```

<a id="tae5002"></a>

## TAE5002 Tween target missing

- Level: warn (logged with the code)
- Factory: `animationErrors.tweenTargetMissing` in `@toyart/animation`
- Raised by: target Component missing when the tween advances

<a id="tae5003"></a>

## TAE5003 Invalid tween options

- Level: error (thrown)
- Factory: `animationErrors.invalidTweenOptions` in `@toyart/animation`
- Raised by: both/neither `to`/`by`, negative duration, repeat < -1

<a id="tae5004"></a>

## TAE5004 Feel trigger outside a Tick

- Level: error (thrown)
- Factory: `animationErrors.feelOutsideTick` in `@toyart/animation`
- Raised by: `squash()` or `playCutout()` outside a Tick phase

<a id="tae5005"></a>

## TAE5005 Unknown feel kind

- Level: error (thrown)
- Factory: `animationErrors.unknownFeelKind` in `@toyart/animation`
- Raised by: `squash()` with an unknown kind or `playCutout()` with an unknown action (did-you-mean)

<a id="tae5006"></a>

## TAE5006 Animation Graph unavailable

- Level: error (thrown)
- Factory: `animationErrors.animationGraphUnavailable` in `@toyart/animation`
- Raised by: `animation.animator` when `animator.graph` is unknown, failed to load or failed to compile; logged once, the Entity keeps its bind pose (M04 §13.3)

<a id="tae5007"></a>

## TAE5007 Unknown clip

- Level: error (thrown)
- Factory: `animationErrors.unknownClip` in `@toyart/animation`
- Raised by: compiling an Animation Graph whose clip is not in the mesh's `meta.clips` (did-you-mean)

<a id="tae5008"></a>

## TAE5008 Unknown animator param

- Level: error (thrown)
- Factory: `animationErrors.unknownAnimatorParam` in `@toyart/animation`
- Raised by: compiling a graph whose states or transitions use an undeclared param, and `setAnimatorParam` with an unknown name

<a id="tae5009"></a>

## TAE5009 Invalid Animation Graph

- Level: error (thrown)
- Factory: `animationErrors.invalidAnimationGraph` in `@toyart/animation`
- Raised by: compiling an Animation Graph: every problem listed at once with its path (M04 §13.2)

<a id="tae5010"></a>

## TAE5010 Animator without skin

- Level: warn (logged with the code)
- Factory: `animationErrors.animatorWithoutSkin` in `@toyart/animation`
- Raised by: an Entity with `animator` but no skinned `model` (engine glue, once per Entity); the animator still evaluates

<a id="tae5011"></a>

## TAE5011 Animator with toyLocomotion

- Level: warn (logged with the code)
- Factory: `animationErrors.animatorWithToyLocomotion` in `@toyart/animation`
- Raised by: `animation.feel` on an Entity with `animator` and `toyLocomotion`: the toyLocomotion layer is skipped (once per Entity, M04 §13.5)

<a id="tae5012"></a>

## TAE5012 Unknown mask bone

- Level: error (thrown)
- Factory: `animationErrors.unknownMaskBone` in `@toyart/animation`
- Raised by: compiling a graph whose layer `mask` names a bone the mesh does not have

<a id="tae5013"></a>

## TAE5013 Unknown Toy Rig bone

- Level: error
- Factory: `animationErrors.unknownToyRigBone` in `@toyart/animation`
- Raised by: a Toy Figure clip or an Animation Graph of `mesh.toy-figure` that targets a bone the
  Toy Rig (`TOY_RIG_BONES`, ANI-16, M21 §15.3) does not have
- Fix: use a `TOY_RIG_BONES` name.

<a id="tae6001"></a>

## TAE6001 Physics not ready

- Level: warn (logged once per Game)
- Factory: `physicsErrors.physicsNotReady` in `@toyart/physics`
- Raised by: `physics.sync` in a Tick before the physics Plugin's `load` finished; `await game.start()`
  before stepping (M02 contract §4.11)

<a id="tae6002"></a>

## TAE6002 Rapier load failed

- Level: error (thrown from `start()`, `cause` = the import or init error)
- Factory: `physicsErrors.rapierLoadFailed` in `@toyart/physics`
- Raised by: the physics Plugin's `load` when the Rapier module cannot be imported or initialized
  (check the Rapier chunk and a CSP that allows `'wasm-unsafe-eval'`)

<a id="tae6003"></a>

## TAE6003 Invalid physics options

- Level: error (thrown, every problem listed)
- Factory: `physicsErrors.invalidPhysicsOptions` in `@toyart/physics`
- Raised by: `createGame({ physics })`/`createPhysicsPlugin`: non-finite gravity, a layer name that is not
  camelCase, a duplicate layer, more than 16 layers, an ignored pair or camera blocking layer
  naming an unknown layer, `maxContactEventsPerTick` outside 1..4096 or `solverIterations` outside
  1..16 (M02 contract §4.1)

<a id="tae6004"></a>

## TAE6004 Physics world poisoned

- Level: error (logged with the cause)
- Factory: `physicsErrors.physicsWorldPoisoned` in `@toyart/physics`
- Raised by: a Rapier call that threw inside a physics System, `settle` or `reset`; the Rapier World is
  rebuilt from Components, and a second poison within 60 Ticks stops the System (TAE1107; M02
  contract §7.5)

<a id="tae6005"></a>

## TAE6005 Physics reset with bodies

- Level: error (thrown)
- Factory: `physicsErrors.physicsResetWithBodies` in `@toyart/physics`
- Raised by: `physics.reset()` while physics Entities exist (`loadLevel` despawns them first)

<a id="tae6006"></a>

## TAE6006 EntityId beyond the physics pair keys

- Level: error (logged once per Game; the body is still built)
- Factory: `physicsErrors.entityIdBeyondPairKeys` in `@toyart/physics`
- Raised by: the Rapier backend when an Entity whose id is at least 2^26 gets a physics body:
  trigger, contact and one-way pair keys (`a × 2^26 + b`, M02 contract §4.8 rule 7) are unique
  only below that. EntityIds are never reused, so a long session that spawns many short-lived
  Entities (about 60 per Tick for 13 hours) reaches it; pool such Entities instead.

<a id="tae6101"></a>

## TAE6101 Unknown collision layer

- Level: error (logged at body build, the body is skipped; thrown by queries and `explode`)
- Factory: `physicsErrors.unknownCollisionLayer` in `@toyart/physics`
- Raised by: a `collider.layer`, `characterController.layer` or query `layers` entry that is not a
  registered Collision Layer (did-you-mean; M02 contract §4.2)

<a id="tae6102"></a>

## TAE6102 Invalid collider shape

- Level: error (logged, the collider is skipped)
- Factory: `physicsErrors.invalidColliderShape` in `@toyart/physics`
- Raised by: body build with inconsistent shape data: a trimesh index out of range or not a multiple of 3,
  a heightfield with `heights.length` other than rows × columns, a hull Rapier rejects, or a
  trimesh on a dynamic body (M02 contract §4.4)

<a id="tae6103"></a>

## TAE6103 Physics without transform

- Level: error (logged once per Entity)
- Factory: `physicsErrors.physicsWithoutTransform` in `@toyart/physics`
- Raised by: an Entity with `rigidBody`, `collider` or `characterController` but no `transform`

<a id="tae6104"></a>

## TAE6104 Physics body with parent

- Level: warn (the body is skipped)
- Factory: `physicsErrors.physicsBodyWithParent` in `@toyart/physics`
- Raised by: body build for a `rigidBody` on an Entity with `parent` (`core.hierarchy` would overwrite
  the simulated transform; use a compound collider or a joint)

<a id="tae6105"></a>

## TAE6105 Conflicting physics Components

- Level: error (logged, nothing is built for the Entity)
- Factory: `physicsErrors.conflictingPhysicsComponents` in `@toyart/physics`
- Raised by: body build for `characterController` together with `rigidBody` or `collider`

<a id="tae6106"></a>

## TAE6106 Collider auto-fit without mesh

- Level: error (logged, the collider is skipped)
- Factory: `physicsErrors.colliderAutoFitWithoutMesh` in `@toyart/physics`
- Raised by: body build for `collider.shape.kind: "auto"` on an Entity without `mesh`

<a id="tae6107"></a>

## TAE6107 No physics body

- Level: warn (logged once per Entity)
- Factory: `physicsErrors.noPhysicsBody` in `@toyart/physics`
- Raised by: a queued `applyImpulse`/`applyKnockback` whose target has no dynamic body or Character
  Controller when the work runs (spawned this Tick, fixed, kinematic or no physics Components)

<a id="tae6108"></a>

## TAE6108 Platform path needs kinematic body

- Level: warn (logged once per Entity)
- Factory: `physicsErrors.platformPathNeedsKinematicBody` in `@toyart/physics`
- Raised by: `physics.sync` for a `platformPath` on an Entity whose `rigidBody.kind` is not
  `kinematicPosition` (or without `rigidBody`); the path is ignored

<a id="tae6109"></a>

## TAE6109 Invalid physics helper arguments

- Level: error (thrown, every problem listed)
- Factory: `physicsErrors.invalidPhysicsHelperArguments` in `@toyart/physics`
- Raised by: `applyImpulse`, `applyKnockback`, `explode` or `teleport` with non-finite vectors, a
  non-positive radius or a negative stun time

<a id="tae6201"></a>

## TAE6201 Invalid character shape

- Level: error (logged, nothing is built)
- Factory: `physicsErrors.invalidCharacterShape` in `@toyart/physics`
- Raised by: body build for a `characterController` with `height < 2 × radius`

<a id="tae6301"></a>

## TAE6301 Invalid query arguments

- Level: error (thrown, every problem listed)
- Factory: `physicsErrors.invalidQueryArguments` in `@toyart/physics`
- Raised by: `raycast`, `shapeCast`, `overlap` and the query part of `explode` with non-finite values, a
  zero direction, a negative `maxDistance` or a non-positive shape size

<a id="tae6302"></a>

## TAE6302 Contact events dropped

- Level: warn (at most once per second)
- Factory: `physicsErrors.contactEventsDropped` in `@toyart/physics`
- Raised by: `physics.step` when more than `maxContactEventsPerTick` enters or impacts of one type
  happened in one Tick (exits are never dropped; M02 contract §4.8)

<a id="tae6401"></a>

## TAE6401 Invalid joint

- Level: error (logged, the joint is skipped)
- Factory: `physicsErrors.invalidJoint` in `@toyart/physics`
- Raised by: joint build when `joint.other` is the Entity itself or has no body, the axis is zero, or
  `limits.min > limits.max` (M02 contract §6.3)

<a id="tae7001"></a>

## TAE7001 Unknown Asset ID

- Level: error (thrown)
- Factory: `assetsErrors.unknownAssetId` in `@toyart/assets`
- Raised by: `assets.acquire`, `document` and Level/Prefab dependencies with an ID the manifest does not list (did-you-mean; logged once per ID); the dev content plugin warns for missing dependencies

<a id="tae7002"></a>

## TAE7002 Invalid Asset ID

- Level: error (thrown)
- Factory: `assetsErrors.invalidAssetId` in `@toyart/assets`
- Raised by: `asset(id)` and Asset ID fields with text that is not `<prefix>.<kebab-name>`

<a id="tae7003"></a>

## TAE7003 Asset load failed

- Level: error (thrown)
- Factory: `assetsErrors.assetLoadFailed` in `@toyart/assets`
- Raised by: fetch errors, parse errors (line/column), decoder errors and dev hash mismatches while loading an Asset; the handle fails

<a id="tae7004"></a>

## TAE7004 Missing Asset on Entity

- Level: error (thrown)
- Factory: `assetsErrors.missingAssetOnEntity` in `@toyart/assets`
- Raised by: render's `model` sync when the Asset is unknown, failed or not a mesh; the checker toy block is drawn, logged once per Entity and Asset ID with `details { assetId, entity, uid, cause }`

<a id="tae7005"></a>

## TAE7005 Asset type mismatch

- Level: error (thrown)
- Factory: `assetsErrors.assetTypeMismatch` in `@toyart/assets`
- Raised by: an `assetId` field given an Asset of another type, a document whose `id` prefix does not match its format, a sidecar whose prefix does not match its file

<a id="tae7006"></a>

## TAE7006 Duplicate Asset loader

- Level: error (thrown)
- Factory: `assetsErrors.duplicateAssetLoader` in `@toyart/assets`
- Raised by: `assets.registerLoader` for a type that already has a loader

<a id="tae7007"></a>

## TAE7007 Asset hash mismatch

- Level: error (thrown)
- Factory: `assetsErrors.assetHashMismatch` in `@toyart/assets`
- Raised by: dev builds when fetched bytes do not match the manifest hash

<a id="tae7008"></a>

## TAE7008 Asset budget exceeded

- Level: warn (logged with the code)
- Factory: `assetsErrors.assetBudgetExceeded` in `@toyart/assets`
- Raised by: the registry after a load when a category exceeds its budget; once per category until usage drops below 90 %

<a id="tae7009"></a>

## TAE7009 Handle released twice

- Level: error (thrown)
- Factory: `assetsErrors.handleReleasedTwice` in `@toyart/assets`
- Raised by: `AssetHandle.release()` called twice

<a id="tae7010"></a>

## TAE7010 Unsupported Asset format

- Level: error (thrown)
- Factory: `assetsErrors.unsupportedAssetFormat` in `@toyart/assets`
- Raised by: `deno task assets:import` and `assets.registerEntry` for FBX, OBJ, DAE, 3DS, BLEND, MAX, STL, PLY and USD files; the fix lists the glTF export steps (ADR 0018)

<a id="tae7011"></a>

## TAE7011 Invalid Asset Manifest

- Level: error (thrown)
- Factory: `assetsErrors.invalidManifest` in `@toyart/assets`
- Raised by: loading a manifest with invalid entries, and sources asked for a `file` outside the content root (absolute path, "..", a scheme)

<a id="tae7012"></a>

## TAE7012 Unknown document type

- Level: error (thrown)
- Factory: `assetsErrors.unknownDocumentType` in `@toyart/assets`
- Raised by: loading a document whose `type` is not registered (did-you-mean)

<a id="tae7013"></a>

## TAE7013 Asset ID alias

- Level: warn (logged with the code)
- Factory: `assetsErrors.assetIdAlias` in `@toyart/assets`
- Raised by: resolving a former ID (document `formerIds`, sidecar `aliases`); once per alias until `--migrate` rewrites the reference

<a id="tae7101"></a>

## TAE7101 Mesh rules violated

- Level: error (thrown)
- Factory: `assetsErrors.meshRulesViolated` in `@toyart/assets`
- Raised by: `deno task assets:import` for a mesh that breaks asset-authoring rules (all listed at once)

<a id="tae7102"></a>

## TAE7102 Texture rules violated

- Level: error (thrown)
- Factory: `assetsErrors.textureRulesViolated` in `@toyart/assets`
- Raised by: `deno task assets:import` for palette, grey, 16-bit or interlaced PNGs

<a id="tae7103"></a>

## TAE7103 Duplicate Asset ID in import

- Level: error (thrown)
- Factory: `assetsErrors.duplicateAssetIdInImport` in `@toyart/assets`
- Raised by: `deno task assets:import` when two sources or sidecars claim one Asset ID

<a id="tae7104"></a>

## TAE7104 Encoder failed

- Level: error (thrown)
- Factory: `assetsErrors.encoderFailed` in `@toyart/assets`
- Raised by: `deno task assets:import` when an encoder fails (captured encoder output attached)

<a id="tae7105"></a>

## TAE7105 Import out of date

- Level: error (thrown)
- Factory: `assetsErrors.importOutOfDate` in `@toyart/assets`
- Raised by: `deno task assets:check` when outputs, sidecars or the manifest would change, or a committed content file is not canonical

<a id="tae7106"></a>

## TAE7106 File skipped

- Level: warn (logged with the code)
- Factory: `assetsErrors.fileSkipped` in `@toyart/assets`
- Raised by: `deno task assets:import` for audio (until M14) and unknown file types; the file is skipped

<a id="tae7107"></a>

## TAE7107 Orphan sidecar

- Level: error (thrown)
- Factory: `assetsErrors.orphanSidecar` in `@toyart/assets`
- Raised by: `deno task assets:import` for a sidecar whose source is gone and no renamed source matches its hash

<a id="tae7108"></a>

## TAE7108 Content cross-check failed

- Level: error (thrown)
- Factory: `assetsErrors.contentCrossCheckFailed` in `@toyart/assets`
- Raised by: `deno task assets:import` / `assets:check` cross-document check: missing dependencies or links, unknown override paths, unresolved references, unknown Level Scripts, Prefab cycles or size

<a id="tae7109"></a>

## TAE7109 Content file name not allowed

- Level: error (thrown)
- Factory: `assetsErrors.contentFileNameNotAllowed` in `@toyart/assets`
- Raised by: `deno task assets:import` / `assets:check` for a source or document file whose content-relative path fails the manifest file pattern (upper-case letters, spaces); nothing is written

<a id="tae7110"></a>

## TAE7110 Mesh rule warnings

- Level: warn (logged with the code)
- Factory: `assetsErrors.meshRuleWarnings` in `@toyart/assets`
- Raised by: `deno task assets:import` / `assets:check` for a mesh that breaks a warning-level §11.4 rule (triangle budget, `metallicFactor` > 0.3, unknown clip names, unknown family or slot) or gets gltf-transform log warnings; one warning per file, listing each finding

<a id="tae7111"></a>

## TAE7111 Unreadable audio file

- Level: error (thrown)
- Factory: `assetsErrors.unreadableAudioFile` in `@toyart/assets`
- Raised by: `deno task assets:import` / `assets:check` for an `.ogg`, `.mp3` or `.wav` source whose header it cannot read or does not support (WAV other than PCM 16/24-bit or float 32, OGG other than Vorbis or Opus, no MPEG frame); names the file and the reason (M14 §4.3)

<a id="tae7112"></a>

## TAE7112 Too many audio channels

- Level: error (thrown)
- Factory: `assetsErrors.tooManyAudioChannels` in `@toyart/assets`
- Raised by: `deno task assets:import` / `assets:check` for an audio source with more than two channels

<a id="tae7113"></a>

## TAE7113 Audio alternates differ in duration

- Level: warn (logged with the code)
- Factory: `assetsErrors.audioAlternateDurationMismatch` in `@toyart/assets`
- Raised by: `deno task assets:import` / `assets:check` when an alternate encoding of an audio Asset (same folder and stem) lasts more than 50 ms longer or shorter than its `file`

<a id="tae7114"></a>

## TAE7114 Invalid audio import settings

- Level: error (thrown)
- Factory: `assetsErrors.invalidAudioImportSettings` in `@toyart/assets`
- Raised by: `deno task assets:import` / `assets:check` for a sidecar whose `import.audio` has unknown keys, values out of range or inconsistent loop points (end not after start, bar positions without `bpm`); every problem listed

<a id="tae7115"></a>

## TAE7115 Unreadable or unsupported MIDI file

- Level: error (thrown)
- Factory: `audioImportErrors.unreadableMidiFile` in `packages/assets/src/audio_import_errors.ts`
- Raised by: `deno task assets:import` / `assets:check` for a `.mid` or `.midi` source whose header is not a Standard MIDI File of format 0 or 1 (`MThd` of length 6, a ticks-per-quarter-note division, at least one complete `MTrk` chunk) or that is larger than 1 MiB; the full parse happens at runtime (TAE9811)
- Fix: export the file again as a Standard MIDI File of format 0 or 1 with a ticks-per-quarter-note
  division.

<a id="tae7201"></a>

## TAE7201 Invalid document

- Level: error (thrown)
- Factory: `assetsErrors.invalidDocument` in `@toyart/assets`
- Raised by: loading a document with problems (unknown keys, wrong types, runtime fields in authored documents, `$children` and unknown `$` keys, invalid or retired entry ids, incomplete `componentVersions`, `$add` misuse), every problem listed at once

<a id="tae7202"></a>

## TAE7202 Document too new

- Level: error (thrown)
- Factory: `assetsErrors.documentTooNew` in `@toyart/assets`
- Raised by: loading a document whose `formatVersion` is newer than the registered format's

<a id="tae7203"></a>

## TAE7203 Invalid document format

- Level: error (thrown)
- Factory: `assetsErrors.invalidDocumentFormat` in `@toyart/assets`
- Raised by: `defineDocumentFormat` with non-contiguous migrations, and registering a duplicate format type

<a id="tae7204"></a>

## TAE7204 Migration dropped values

- Level: error (thrown)
- Factory: `assetsErrors.migrationDroppedValues` in `@toyart/assets`
- Raised by: a migration step that drops a leaf path without declaring it in `moves` or `removes`, or declares a move whose target is missing (path-based leaf diff, D3)

<a id="tae7205"></a>

## TAE7205 Document type mismatch

- Level: error (thrown)
- Factory: `assetsErrors.documentTypeMismatch` in `@toyart/assets`
- Raised by: a loader or resolver given a document of another format

<a id="tae7206"></a>

## TAE7206 Unresolved reference

- Level: error (thrown)
- Factory: `assetsErrors.unresolvedReference` in `@toyart/assets`
- Raised by: spawning or resolving documents whose references point nowhere (every path listed)

<a id="tae7207"></a>

## TAE7207 Component version too new

- Level: error (thrown)
- Factory: `assetsErrors.componentVersionTooNew` in `@toyart/assets`
- Raised by: migrating Component data stored with a newer version than the registered Component

<a id="tae7208"></a>

## TAE7208 Non-serializable value

- Level: error (thrown)
- Factory: `assetsErrors.nonSerializableValue` in `@toyart/assets`
- Raised by: normalizing a document value that is not JSON-safe: NaN/Infinity (except dump-purpose World dumps), Maps, typed arrays, unsafe integers, lone surrogates, the keys `__proto__`, `constructor`, `prototype`

<a id="tae7209"></a>

## TAE7209 Binary decode failed

- Level: error (thrown)
- Factory: `assetsErrors.binaryDecodeFailed` in `@toyart/assets`
- Raised by: `decodeDocumentBinary` on malformed bytes, a non-object root, bin/ext/timestamp values, unsafe integers or non-string keys

<a id="tae7210"></a>

## TAE7210 Document limit exceeded

- Level: error (thrown)
- Factory: `assetsErrors.documentLimitExceeded` in `@toyart/assets`
- Raised by: loading a document beyond `DocumentLimits` (bytes, depth, entities, string length, keys per object)

<a id="tae7301"></a>

## TAE7301 Level entity without id

- Level: error (thrown)
- Factory: `worldErrors.levelEntityWithoutId` in `@toyart/world`
- Raised by: loading a Level document whose entries lack an `id` (ids suggested from `name` values)

<a id="tae7302"></a>

## TAE7302 Unknown Level

- Level: error (thrown)
- Factory: `worldErrors.unknownLevel` in `@toyart/world`
- Raised by: `game.loadLevel`, `level.request` and portals with an unknown Level Asset ID or code Level name

<a id="tae7303"></a>

## TAE7303 Unknown Level Script

- Level: error (thrown)
- Factory: `worldErrors.unknownLevelScript` in `@toyart/world`
- Raised by: a Level document naming an unregistered Level Script, and registering a Level Script name twice

<a id="tae7304"></a>

## TAE7304 Level Recipe not supported (retired)

Retired in M12: `settings.recipe` names the Level Recipe (Level format v4, M12 contract §5.1);
problems with the setting are [TAE7312](#tae7312). Codes are never renumbered or reused.

<a id="tae7305"></a>

## TAE7305 Level still loading

- Level: error (thrown)
- Factory: `worldErrors.levelStillLoading` in `@toyart/world`
- Raised by: `game.step()` reaching a Tick while a Level switch holds Ticks; use `game.stepAsync` (M04 §6.6)

<a id="tae7306"></a>

## TAE7306 Unknown Spawn Point

- Level: warn (logged with the code)
- Factory: `worldErrors.unknownSpawnPoint` in `@toyart/world`
- Raised by: placing atSpawnPoint Entities at a Spawn Point name the Level does not have (not for "default")

<a id="tae7307"></a>

## TAE7307 Hot reload failed

- Level: warn (logged with the code)
- Factory: `worldErrors.hotReloadFailed` in `@toyart/world`
- Raised by: hot reload of a document that does not load; the running Level is unchanged

<a id="tae7308"></a>

## TAE7308 Level Assets failed

- Level: warn (logged with the code)
- Factory: `worldErrors.levelAssetsFailed` in `@toyart/world`
- Raised by: a Level load with failed Assets or missing Prefabs (placeholders spawn; overrides and references into missing Prefabs are set aside)

<a id="tae7309"></a>

## TAE7309 Level request replaced

- Level: warn (logged with the code)
- Factory: `worldErrors.levelRequestReplaced` in `@toyart/world`
- Raised by: a second `level.request` before the pending switch ran (the last request wins; replaces the retired TAE9007)

<a id="tae7310"></a>

## TAE7310 Level request before the Simulation exists

- Level: error (thrown)
- Factory: `worldErrors.levelRequestBeforeStart` in `@toyart/world`
- Raised by: `level.request` from a Plugin's `setup`, which runs inside `createGame` before the Simulation exists (replaces the retired TAE9010). Pass `createGame({ level })`, call `game.loadLevel` after `start()`, or request from a System.

<a id="tae7311"></a>

## TAE7311 Level save cannot write a removal

- Level: error (thrown)
- Factory: `worldErrors.unsavableRemoval` in `@toyart/world`
- Raised by: `levelDocumentFromWorld` when a Prefab instance's live record lost a key the Prefab has and the record's values are not optional, so no instance patch can express the removal (a record patch merges key by key)

<a id="tae7312"></a>

## TAE7312 Invalid Level Recipe setting

- Level: error (a Level format problem; every problem at once)
- Factory: `worldErrors.invalidLevelRecipe` in `@toyart/world`
- Raised by: validating a Level document whose `settings.recipe` breaks the format (M12 §5.1): a
  `name` that is not a Recipe name, a `seed` that is not an integer in 0..4294967295, an override
  key that is not `<stepId>.<param>`, a value that is not a finite number, a string of at most 256
  characters or a boolean, or more than 256 overrides
- Why: the setting names the Level Recipe whose critical steps the server runs for the Level's
  Chunk; whether the Recipe and its params exist is checked where Recipes are known (TAE7918,
  TAE7919, TAE8944).
- Fix: fix every listed problem (the editor's Generation section writes a valid setting), or set
  `settings.recipe` to null.

<a id="tae7401"></a>

## TAE7401 Unknown Prefab

- Level: error (thrown)
- Factory: `worldErrors.unknownPrefab` in `@toyart/world`
- Raised by: `spawnPrefab` and Level instances naming an unknown Prefab (did-you-mean over manifest prefab IDs)

<a id="tae7402"></a>

## TAE7402 Prefab not loaded

- Level: error (thrown)
- Factory: `worldErrors.prefabNotLoaded` in `@toyart/world`
- Raised by: `spawnPrefab` for a known Prefab that is not loaded; preload it first

<a id="tae7403"></a>

## TAE7403 Prefab cycle

- Level: error (thrown)
- Factory: `worldErrors.prefabCycle` in `@toyart/world`
- Raised by: resolving a Prefab that reaches itself through `base` or nesting (chain listed)

<a id="tae7404"></a>

## TAE7404 Prefab too deep

- Level: error (thrown)
- Factory: `worldErrors.prefabTooDeep` in `@toyart/world`
- Raised by: resolving Prefab nesting deeper than 8

<a id="tae7405"></a>

## TAE7405 Invalid Prefab root

- Level: error (thrown)
- Factory: `worldErrors.prefabRootInvalid` in `@toyart/world`
- Raised by: a Prefab whose `entities[0]` is not `"id": "root"` without `parent`

<a id="tae7406"></a>

## TAE7406 Prefab child without parent

- Level: error (thrown)
- Factory: `worldErrors.prefabChildWithoutParent` in `@toyart/world`
- Raised by: a Prefab entry that does not reach the root through `parent`, and a variant patch entry whose id the base lacks

<a id="tae7407"></a>

## TAE7407 Override target unknown

- Level: error (thrown)
- Factory: `worldErrors.overrideTargetUnknown` in `@toyart/world`
- Raised by: an `$overrides` path that names no entity of the instanced Prefab (did-you-mean)

<a id="tae7408"></a>

## TAE7408 Removal outside an instance

- Level: error (thrown)
- Factory: `worldErrors.removalOutsideInstance` in `@toyart/world`
- Raised by: a Component set to null outside a Prefab instance, `$overrides` or a variant patch entry

<a id="tae7409"></a>

## TAE7409 Prefab expansion too large

- Level: error (thrown)
- Factory: `worldErrors.prefabExpansionTooLarge` in `@toyart/world`
- Raised by: resolving a Prefab that expands to more than `maxExpandedEntities` Entities

<a id="tae7501"></a>

## TAE7501 Chunk Key out of range

- Level: error (thrown)
- Factory: `worldErrors.chunkKeyOutOfRange` in `@toyart/world`
- Raised by: Chunk Key helpers given non-finite positions or positions beyond ±2^25 Chunks, and invalid packed ids

<a id="tae7502"></a>

## TAE7502 Invalid Chunk Key text

- Level: error (thrown)
- Factory: `worldErrors.invalidChunkKeyText` in `@toyart/world`
- Raised by: `parseChunkKey` with text that is not "x,z" with integers

<a id="tae7503"></a>

## TAE7503 Invalid Open World setting

- Level: error (thrown; `TAE7503:` problems on load and save)
- Factory: `worldErrors.invalidOpenWorldSetting` in `@toyart/world`
- Raised by: `readOpenWorldSetting`, Level load and save: ring radii outside 0..16 or not in the order simulate ≤ render ≤ lowDetail, bounds with min above max, a home Chunk (`chunk`) outside the bounds, a non-finite `seaLevel`, unknown keys, or an Open World without `settings.recipe`
- Fix: fix every listed path in `settings.openWorld`, add a Level Recipe, or set `settings.openWorld` to null.

<a id="tae7504"></a>

## TAE7504 Position outside the Game World bounds

- Level: warn (once per Entity)
- Factory: `worldErrors.positionOutsideBounds` in `@toyart/world`
- Raised by: callers of `ChunkStreamer.clampToBounds` (the Open World hold System) when an owned Entity left the bounds and was moved back 0.5 m inside
- Fix: keep teleports and spawns inside `settings.openWorld.bounds`, or widen the bounds.

<a id="tae7601"></a>

## TAE7601 Nav grid mismatch

- Level: error (thrown)
- Factory: `navErrors.navGridMismatch` in `@toyart/world`
- Raised by: `NavMap.add` of a grid whose `cellSize` differs from the map's, or `createWalkableGrid`/`walkableGridFromCritical` with a non-positive cell size, non-integer dimensions or a cell count other than width × depth (M16 §10.2)
- Fix: Build every grid of one map at the same cell size (Walkable Data uses 0.5 m by default) with valid dimensions.

<a id="tae7901"></a>

## TAE7901 Unknown Generator

- Level: error (thrown)
- Factory: `procgenErrors.unknownGenerator` in `@toyart/procgen/generators`
- Raised by: `generators.get` or `generators.run` with an unregistered name (did-you-mean)

<a id="tae7902"></a>

## TAE7902 Invalid Generator

- Level: error (thrown)
- Factory: `procgenErrors.invalidGenerator` in `@toyart/procgen/generators`
- Raised by: `defineGenerator` with a name that is not camelCase or a version that is not an integer >= 1; `run` with invalid params (every problem listed)

<a id="tae7903"></a>

## TAE7903 Duplicate Generator

- Level: error (thrown)
- Factory: `procgenErrors.duplicateGenerator` in `@toyart/procgen/generators`
- Raised by: `generators.register` with a taken name and a different Generator object

<a id="tae7904"></a>

## TAE7904 Invalid Recipe

- Level: error (thrown)
- Factory: `procgenErrors.invalidRecipe` in `@toyart/procgen/generators`
- Raised by: `validateRecipeDocument` and the `recipe` format (as TAE7201 problems when loaded as a document) for format problems (name pattern or file name, both or neither of `generator` and `steps`, versions, step ids, `input` references, `place` without points, weights, variants); `resolveRecipe` and `runRecipe` for unknown params, bad `[min, max]` ranges, a step Recipe where a single-Generator Recipe is needed, or a placement without points (every problem listed)

<a id="tae7905"></a>

## TAE7905 Unknown Recipe

- Level: error (thrown)
- Factory: `procgenErrors.unknownRecipe` in `@toyart/procgen/generators`
- Raised by: `recipes.get`, `closure`, `resolveRecipe` or `runRecipe` with a name the Recipe library does not hold (did-you-mean)

<a id="tae7906"></a>

## TAE7906 Duplicate Recipe

- Level: error (thrown)
- Factory: `procgenErrors.duplicateRecipe` in `@toyart/procgen/generators`
- Raised by: `recipes.register` with a different document under a name already registered from the other origin (engine or project), or from two Project files with different Asset IDs

<a id="tae7907"></a>

## TAE7907 Generator Version mismatch

- Level: error (thrown)
- Factory: `procgenErrors.generatorVersionMismatch` in `@toyart/procgen/generators`
- Raised by: `resolveRecipe` or `runRecipe` when a Recipe, a link of its `extends` chain or a step names a `generatorVersion` other than the registered one; review the params, then bump the field

<a id="tae7908"></a>

## TAE7908 Recipe cycle

- Level: error (thrown)
- Factory: `procgenErrors.recipeCycle` in `@toyart/procgen/generators`
- Raised by: `resolveRecipe` when `extends` or Recipe-valued params (a Generator's `recipeParams`) loop; the chain is listed

<a id="tae7909"></a>

## TAE7909 Critical step on the client

- Level: error (thrown)
- Factory: `procgenErrors.criticalStepOnClient` in `@toyart/procgen/generators`
- Raised by: `runRecipe` with a `critical` step whose output is not supplied in `input.critical` (ADR 0017)

<a id="tae7910"></a>

## TAE7910 Invalid mesh data

- Level: error (thrown)
- Factory: `procgenErrors.invalidMeshData` in `@toyart/procgen/generators`
- Raised by: `validateMeshData`, the mesh builder and primitives, and merges with mixed Material Families (array lengths, NaN, index or slot out of range, non-unit normals, more than 255 slots)

<a id="tae7911"></a>

## TAE7911 Generation failed

- Level: error (a rejected job); warn once per pool when jobs run inline because the worker entry lacks their Generators
- Factory: `procgenErrors.generationFailed` in `@toyart/procgen/generators`
- Raised by: the Generation Pool when a job's Generator throws or a worker fails (the cause's code and message are in the text), and `run` after `dispose`; run the job with `generationWorkers: 0` to debug inline

<a id="tae7912"></a>

## TAE7912 Invalid grammar

- Level: error (thrown)
- Factory: `procgenErrors.invalidGrammar` in `@toyart/procgen/generators`
- Raised by: the building grammar for an unknown param name in a size, a non-positive size, or more than 16 levels or 4096 shapes

<a id="tae7913"></a>

## TAE7913 Invalid Kit Grid

- Level: error (thrown)
- Factory: `procgenErrors.invalidKitGrid` in `@toyart/procgen/generators`
- Raised by: Kit Grid checks for duplicate cells, cells out of (y, z, x) order, coordinates outside [-4096, 4095], more than 65 536 cells, or a `kit` that is not a `kitPiece` Generator Preset. The editor rejects such cells; render and the Kit Grid colliders log it once per change and use the cells deduplicated and sorted

<a id="tae7914"></a>

## TAE7914 Invalid Bake Metadata

- Level: error (thrown)
- Factory: `procgenErrors.invalidBakeMetadata` in `@toyart/procgen/generators`
- Raised by: `readBakeMetadata` and `procgen:bake --verify` for a GLB without valid `asset.extras.toyart.bake`, or one that regenerates differently

<a id="tae7915"></a>

## TAE7915 Generators not loaded

- Level: error (thrown)
- Factory: `procgenErrors.generatorsNotLoaded` in `@toyart/procgen/generators`
- Raised by: `generationPool.get()` before `loadGenerators(world)` resolved; the generation code (`@toyart/procgen/generators`) loads through `import()` and a Game's `start()` awaits it, so only a World that was never started (a test, a tool) sees it: await `loadGenerators(world)` or call `installGenerators(world)` first

<a id="tae7916"></a>

## TAE7916 Invalid Generation Pool size

- Level: error (thrown)
- Factory: `procgenErrors.invalidGenerationPoolSize` in `@toyart/procgen/generators` (`startupErrors` in the startup part)
- Raised by: `createProcgenPlugin({ generationWorkers })` / `createGame({ generationWorkers })` and `createGenerationPool({ size })` with anything but an integer in 0..4 (negative, fractional, NaN, more than 4)

<a id="tae7917"></a>

## TAE7917 Terrain input missing

- Level: error (the Recipe job fails; logged)
- Factory: `procgenErrors.terrainInputMissing` in `@toyart/procgen/generators`
- Raised by: the cosmetic Generator `terrainDressing` without a terrain output in
  `input.critical` (no Critical Data, or `source` names no terrain step)
- Why: terrain is critical: the server generates it and the client only dresses it (ADR 0017).
- Fix: run the Level through the Game server (`deno task dev`), add a critical `terrain` step
  before the dressing step, or point `source` at the terrain step's id.

<a id="tae7918"></a>

## TAE7918 Unknown Level Recipe

- Level: error (logged once per name; nothing is dressed for it)
- Factory: `procgenErrors.unknownLevelRecipe` in `@toyart/procgen/generators`
- Raised by: a Level whose `settings.recipe.name`, or a Gameplay Object whose visual Recipe, names
  no Recipe of the `recipes` Resource; the Problems panel lists it for the Level's Recipe
- Fix: fix the name (the message suggests close ones), or add the Recipe under `content/recipes/`
  and import the content.

<a id="tae7919"></a>

## TAE7919 Unknown Level Recipe override

- Level: warn (the override is ignored)
- Factory: `procgenErrors.unknownLevelRecipeOverride` in `@toyart/procgen/generators`
- Raised by: a Level Recipe override key whose step does not exist in the Recipe, or (cosmetic
  steps) whose param is not in the Generator's schema; critical params are checked by the server
  (TAE8944)
- Fix: fix or remove the override in the Level's Generation settings.

<a id="tae7950"></a>

## TAE7950 Invalid SFX Preset

- Level: error (thrown)
- Factory: `sfxErrors.invalidSfxPreset` in `@toyart/procgen/sfx` (also `procgenErrors.invalidSfxPreset`)
- Raised by: `validateSfxPreset` and `renderSfx` (and every API that defines or renders an SFX
  Preset) for a value outside the data model or its limits: 1–4 layers, a total duration of at most
  2000 ms, frequencies 20–20000 Hz (slides, arpeggio steps and grain pitch included), Q 0.1–30, at
  most 8 arpeggio notes and 8 grains; also for render options outside their ranges (`seed` a
  uint32, `sampleRate` 8000–192000, `variation.pitchScale` 0.25–4, `decayScale` 0.1–4, `gainDb`
  −60–24). The message names the path of the first bad value (`layers[1].pitch.startHz`); every
  problem is listed
- Fix: fix the value at the named path.

<a id="tae7960"></a>

## TAE7960 Invalid Music Style

- Level: error (thrown)
- Factory: `musicErrors.invalidMusicStyle` in `@toyart/procgen/music` (also
  `procgenErrors.invalidMusicStyle`)
- Raised by: `validateMusicStyle`, `generateSong`, `game.audio.music.defineStyle` and the
  `musicStyles` options for a style outside the sequencer's limits: a tempo range within 40–220,
  `beatsPerBar` 3 or 4, swing 0.5–0.66, known keys and scales, progressions of four
  roman-numeral chords, `sectionBars` 8 or 16, melody shares that sum to 1 and a lead range of at
  most 17 semitones. The message names the style and the path of the first bad value; every problem
  is listed
- Fix: fix the value at the named path.

<a id="tae7961"></a>

## TAE7961 Invalid Toy Instrument

- Level: error (thrown)
- Factory: `musicErrors.invalidToyInstrument` in `@toyart/procgen/music` (also
  `procgenErrors.invalidToyInstrument`)
- Raised by: `validateToyInstrument`, `game.audio.music.defineInstrument` and the
  `musicInstruments` options for an instrument with a bad name or kind or an invalid SFX Preset
  (TAE7950 rules). It is also raised for a `baseNote` or `range` outside 0–127, a range wider than
  `baseNote` ± 24, `releaseMs` outside 0–1000, `gainDb` outside −60–12, or a drum kit that does not
  name all eight pieces. The message names the instrument and the path; every problem is listed
- Fix: fix the value at the named path.

<a id="tae7962"></a>

## TAE7962 Invalid Music Score

- Level: error (thrown)
- Factory: `musicErrors.invalidMusicScore` in `@toyart/procgen/music` (also
  `procgenErrors.invalidMusicScore`)
- Raised by: `validateMusicScore`, `game.audio.music.defineScore`, `playScore` with a score object
  and the `musicScores` options for a score whose layer or section names repeat, whose `stems`,
  `notes`, `next` or `start` name something that does not exist, or whose layer has both stems and
  notes in one section. It is also raised for notes outside their section, unsorted, or with values
  out of range (more than 8192 per section), and for stems combined with `tempoChanges`. The
  message names the score and the path; every problem is listed
- Fix: fix the value at the named path.

<a id="tae7963"></a>

## TAE7963 Invalid Texture Bake spec

- Level: error (thrown, every problem listed)
- Factory: `procgenErrors.invalidBakeSpec` in `@toyart/procgen`
- Raised by: `validateBakeSpec` (PROC-33, M21 §11.1) for an unknown recipe, an unknown param of the
  recipe, or a value out of range (a mesh part's `bake`, a Style Preset's `materials[family].bake`)
- Fix: fix the listed fields; `docs/procedural-art.md` lists each recipe's params.

<a id="tae7964"></a>

## TAE7964 Invalid Toy Figure spec

- Level: error (thrown, every problem listed)
- Factory: `procgenErrors.invalidToyFigureSpec` in `@toyart/procgen`
- Raised by: the Toy Figure Generator (`toyFigure@1`, PROC-35, M21 §15.1) for an unknown archetype,
  proportions outside 0–1, a height outside 0.4–2.0 m, or an unknown part or Palette Slot
- Fix: fix the listed fields, or leave `spec` null to fill one from the seed.

<a id="tae7965"></a>

## TAE7965 Toy Figure over its triangle budget

- Level: error (a Generator bug; the build fails in tests)
- Factory: `procgenErrors.figureOverBudget` in `@toyart/procgen`
- Raised by: the Toy Figure Generator when a generated figure has more triangles than
  `QualitySettings.figureTriangles` for its `detail` (M21 §15.1)
- Fix: lower the part tessellation of that detail level in the Generator.

<a id="tae7966"></a>

## TAE7966 Invalid Impostor Variants

- Level: error (thrown, every problem listed)
- Factory: `procgenErrors.invalidImpostorVariants` in `@toyart/procgen`
- Raised by: Recipe validation (`validateRecipeDocument`, PERF-15, M23 §4.6) when
  `impostorVariants` is not an integer 1–16, or is set on a Recipe without `"impostor": true`;
  next to other problems of the Recipe it is listed in TAE7904
- Fix: set an integer 1–16 next to `"impostor": true`, or remove `impostorVariants` (the default
  is `IMPOSTOR_VARIANTS_DEFAULT`, 6).

<a id="tae8001"></a>

## TAE8001 Server unavailable

- Level: warn (logged once; the Game continues with local settings)
- Factory: `netErrors.serverUnavailable` in `@toyart/net`
- Raised by: a network failure, or an answer that is not from a ToyArtEngine server (for example HTML from a static host); start the server with `deno task dev`

<a id="tae8002"></a>

## TAE8002 Request failed

- Level: error (thrown)
- Factory: `netErrors.requestFailed` in `@toyart/net`
- Raised by: a problem answer from the server; the details carry its status, code, title and problems, so read that code's entry here

<a id="tae8003"></a>

## TAE8003 Not signed in

- Level: error (thrown)
- Factory: `netErrors.notSignedIn` in `@toyart/net`
- Raised by: a call that needs a session while signed out; sign in first with `game.net.auth.guest()` or `login`

<a id="tae8004"></a>

## TAE8004 Account settings rejected

- Level: warn (logged; local settings kept)
- Factory: `netErrors.accountSettingsRejected` in `@toyart/net`
- Raised by: the Account's settings document cannot be used (parse error, newer `formatVersion`, no valid unit)

<a id="tae8005"></a>

## TAE8005 Session ended

- Level: warn (logged; signed out locally)
- Factory: `netErrors.sessionEnded` in `@toyart/net`
- Raised by: a refresh answered TAE8608 (expired, revoked or reused refresh token)

<a id="tae8006"></a>

## TAE8006 Invalid server URL

- Level: error (thrown)
- Factory: `netErrors.invalidServerUrl` in `@toyart/net`
- Raised by: `serverUrl` is not an absolute http(s) URL, or there is no page origin; pass `createGame({ serverUrl })`

<a id="tae8007"></a>

## TAE8007 Local Player seat refused

- Level: info (logged; `client.localPlayers.add` rejects with it)
- Factory: `netErrors.localPlayerRefused` in `@toyart/net`
- Raised by: `LocalPlayerRefused` from the server (`reason` `full`, `notInRoom` or `busy`; the server logs TAE8964 for `full`), and Game Actions, Entity messages or ownership requests made for a Local Player slot that has no seat (`reason: "notSeated"`)
- Fix: `game.room` lets the Local Player leave again and shows `coop.roomFull` or `coop.notInRoom`; play with fewer Local Players in that Room or join one with free seats.

<a id="tae8101"></a>

## TAE8101 Realtime connection failed

- Level: error (`connect()` rejects; `game.room` shows the reconnecting Screen and keeps retrying)
- Factory: `realtimeErrors.connectionFailed` in `@toyart/net`
- Raised by: the WebSocket to `/ws` cannot open, or no `Welcome` arrives within 10 s of the `Hello`
- Details: `stage` is `"open"` when the socket never opened and `"handshake"` when it opened and
  then failed (a refusal such as `serverFull`, no Welcome, a drop). A first connection failing at
  `"open"` makes `game.room` "offline"; at `"handshake"` it keeps reconnecting.
- Fix: start the Game server (`deno task dev`; Vite alone has no `/ws`), check that `serverUrl`
  points at it, and add the page's origin to `ToyArt:Realtime:AllowedOrigins` when the page is
  served from another origin (the server then logs TAE8901).

<a id="tae8102"></a>

## TAE8102 Protocol version mismatch

- Level: error (status `closed`, no reconnect; the `versionMismatch` Screen offers Reload)
- Factory: `realtimeErrors.versionMismatch` in `@toyart/net`
- Raised by: `Refused{ reason: "versionMismatch" }`: the client's `PROTOCOL_VERSION` differs from
  the server's (`details.serverProtocolVersion`); the server logs TAE8902
- Fix: reload the page to get the current build, or deploy client and server together.

<a id="tae8103"></a>

## TAE8103 Realtime handshake refused

- Level: error (status `closed`)
- Factory: `realtimeErrors.handshakeRefused` in `@toyart/net`
- Raised by: `Refused{ reason: "unauthorized" }` when no Resume Token is left to retry without: the
  Access Token is missing, expired or its Account no longer exists
- Fix: sign in again (`game.net.auth.guest()` or `login`), then `game.room.realtime.connect()`.

<a id="tae8104"></a>

## TAE8104 Room request failed

- Level: error (the Room method rejects)
- Factory: `realtimeErrors.roomRequestFailed` in `@toyart/net`
- Raised by: `RoomRefused` for a create, join or quick join (`details.reason`: `notFound`, `full`,
  `roomLimit`, `singlePlayer`, `invalidLevel`, `busy`, with the server's code TAE8908-TAE8911), or no
  answer within 10 s (`details.reason: "timeout"`), or the connection dropped while the request
  waited (`details.reason: "connectionLost"`; the client reconnects, the request is not resent)
- Fix: read `details.reason`: join another Room, create a new one, check the Join Code or the Level
  key, or retry after a timeout.

<a id="tae8105"></a>

## TAE8105 Resume window missed

- Level: warn (logged; the engine rejoins the same Room by id, else quick joins)
- Factory: `realtimeErrors.resumeMissed` in `@toyart/net`
- Raised by: a `Welcome` with `resumed: false` after a dropped connection while the client was in a
  Room: the connection came back after the resume grace window (`ToyArt:Realtime:ResumeGrace`,
  default 60 s)
- Fix: nothing for Players; a Game that joins Rooms itself (`join: "manual"`) rejoins on this error.

<a id="tae8106"></a>

## TAE8106 Disconnected by the server

- Level: error (status `closed`, no reconnect; the `kicked` Screen offers Reconnect)
- Factory: `realtimeErrors.disconnected` in `@toyart/net`
- Raised by: `Disconnect{ reason: "kicked" }`, or `Disconnect{ reason: "replaced" }` when the same
  Account joined the Room from another tab or device (TAE8916)
- Fix: close the other tab, or reconnect explicitly (`game.room.realtime.connect()`).

<a id="tae8107"></a>

## TAE8107 Invalid protocol message

- Level: error (thrown by the generated decoders; a received message is logged and the socket is
  closed with code 4002, which runs the reconnect path)
- Factory: `realtimeErrors.invalidMessage` in `@toyart/net`
- Raised by: `decodeMessage`, `decodeMessageJson`, `MessagePackReader` and the generated validators:
  bytes that are not MessagePack, an unknown message id, a wrong field type, a value outside its
  limits, or a message over `CLIENT_DECODE_LIMITS` (4 MB, depth 16); the details carry the field
  path and the byte offset
- Fix: run `deno task codegen` and rebuild both sides; when the server sent it, update the client to
  the server's build.

<a id="tae8108"></a>

## TAE8108 Unknown replicated Component

- Level: error (thrown when the replication Plugin is installed)
- Factory: `realtimeErrors.unknownReplicatedComponent` in `@toyart/net`
- Raised by: a name in `multiplayer.replicate` that is not a registered Component
- Fix: register the Component in a Plugin (`defineComponent`) or fix the name.

<a id="tae8109"></a>

## TAE8109 Component cannot be replicated

- Level: warn (once per Component name and Entity; the Component is not sent)
- Factory: `realtimeErrors.componentNotReplicable` in `@toyart/net`
- Raised by: a replicated Component whose encoded data is larger than `Welcome.maxComponentBytes`
  (`ToyArt:Realtime:MaxComponentBytes`, default 4096) or holds data the value codec refuses
  (`undefined`, functions, class instances)
- Fix: keep replicated data small and JSON-like, or stop replicating the Component.

<a id="tae8110"></a>

## TAE8110 No way to show a remote Player Character

- Level: warn (once; the Remote Copy is a `transform`-only Entity)
- Factory: `realtimeErrors.noRemoteAppearance` in `@toyart/net`
- Raised by: the default `spawnRemote` when the Owner reported no Prefab and there is no local
  Player Character to clone
- Fix: set `multiplayer.playerPrefab`, or pass `multiplayer.spawnRemote`.

<a id="tae8111"></a>

## TAE8111 Not connected

- Level: error (thrown, or the Room method rejects)
- Factory: `realtimeErrors.notConnected` in `@toyart/net`
- Raised by: `RealtimeClient.send` or a Room request without a welcomed connection, and every
  `game.room` method while `game.room.status` is `"offline"`
- Fix: await `connect()` first, or wait until `game.room.status` is `"connected"`
  (`game.room.onChange`).

<a id="tae8112"></a>

## TAE8112 Game Action failed

- Level: error (`callAction` / `game.actions.call` reject with a `GameActionError`)
- Factory: `GameActionError` in `@toyart/net` (`realtimeErrorTemplates.gameActionFailed`)
- Raised by: a `GameActionResult{ ok: false }`; `error.gameError` holds the server's code (a Game
  code such as `TOY1001`, or an engine code TAE8919-TAE8936), String Table key and parameters
- Fix: show `game.actions.localize(error)` to the Player; when the code names a precondition (out of
  reach, inventory full, …), fix the request.

<a id="tae8113"></a>

## TAE8113 Game Action timed out

- Level: error (the call rejects)
- Factory: `realtimeErrors.gameActionTimeout` in `@toyart/net`
- Raised by: `callAction` when no `GameActionResult` arrived within `timeoutMs` (default 15 s)
- Fix: retry later; pass a longer `timeoutMs` for actions whose handler is slow on purpose.

<a id="tae8114"></a>

## TAE8114 Game payload invalid

- Level: error (thrown on send; the call rejects or the event is dropped on receive)
- Factory: `realtimeErrors.gamePayloadInvalid` in `@toyart/net`
- Raised by: a generated `PayloadCodec` when a request, result, event or Entity message payload
  breaks the schema's limits, is malformed, or has trailing bytes; `details.path` names the field
- Fix: send values within the schema's limits, and run the Game's codegen so client and server share
  one `protocol/schema.ts`.

<a id="tae8115"></a>

## TAE8115 Networked Entity missing

- Level: warn (once per Stable ID; the record is kept, not shown)
- Factory: `realtimeErrors.networkedEntityMissing` in `@toyart/net`
- Raised by: replication when an `EntitySpawn.stableId` names no Entity of the loaded World
- Fix: deploy the client and the server with the same Level documents, then reload.

<a id="tae8116"></a>

## TAE8116 Edit op failed

- Level: warn (once per op; the op is skipped)
- Factory: `realtimeErrors.editOpFailed` in `@toyart/net`
- Raised by: replication when an `EditOps` entry cannot be applied (its Prefab is not loaded, its
  Stable ID names no Entity, a blob does not decode)
- Fix: ship every Prefab the Game World places with the client (the Asset Manifest).

<a id="tae8117"></a>

## TAE8117 Level change failed

- Level: error (the client leaves the Room)
- Factory: `realtimeErrors.levelChangeFailed` in `@toyart/net`
- Raised by: the engine when the Level of a `LevelChange` cannot be loaded
- Fix: ship the Level with the client; change Levels only to Levels every client has.

<a id="tae8118"></a>

## TAE8118 Data table invalid

- Level: error (`game.tables.get` rejects; `problems` lists the rows)
- Factory: `realtimeErrors.dataTableInvalid` in `@toyart/net`
- Raised by: `game.tables.get(descriptor)` when the `dataTable` Asset is missing or a row fails the
  row struct of the Game protocol
- Fix: fix the listed rows in `content/tables/<name>.table.json`, or update the row struct in
  `protocol/schema.ts` and run the codegen.

<a id="tae8119"></a>

## TAE8119 Critical Data not decodable

- Level: error (logged; the Chunk's Critical Data is not applied)
- Factory: `realtimeErrors.criticalDataInvalid` in `@toyart/net`
- Raised by: a `CriticalData` output whose payload does not decode (sizes that do not match, such
  as heights that are not samples² values), and once per tag for a tag no registered Game protocol
  defines (that output is kept as `game` with `data: undefined`)
- Fix: run client and server of the same build, and register the Game protocol whose
  `criticalData()` declares the tag: `game.room.realtime?.registerCriticalData(<Name>Descriptor)`
  with the descriptors from the Game's `game_protocol.g.ts`.

<a id="tae8120"></a>

## TAE8120 Critical preview failed

- Level: error (`sendCriticalParams` and `game.critical.preview` reject)
- Factory: `realtimeErrors.criticalPreviewFailed` in `@toyart/net`
- Raised by: a Level Recipe preview that got no `CriticalParamsResult` within 10 s, was refused
  by the server, or was pending when the Room was left
- Fix: stay in the Room, use an Account allowed to edit the Project (TAE8948), and check the
  server log for the refusal code.

<a id="tae8121"></a>

## TAE8121 Chunk request refused

- Level: warn (rate-limited per reason; after `outOfBounds` or `notOpenWorld` the Chunk is marked `refused` until the ring centre moves or the hold retries it; after `unavailable`, `queueFull` or `outOfRange` (the server's view of the Player lags behind a teleport) it is requested again after a back-off of 2 s, doubling up to 30 s)
- Factory: `realtimeErrors.chunkRequestRefused` in `@toyart/net`
- Raised by: `RealtimeChunks` on a `ChunkRefused` message (`notOpenWorld`, `outOfBounds`, `outOfRange`, `queueFull`, `unavailable`; the server code is in the message)
- Fix: request only Chunks inside the bounds and rings `OpenWorldInfo` advertises and keep fewer requests outstanding; `unavailable` means the server could not load or generate the Chunk (see its log).

<a id="tae8122"></a>

## TAE8122 Edit Layer gap

- Level: warn (the op is dropped and the Chunk is requested `full` again)
- Factory: `realtimeErrors.editLayerGap` in `@toyart/net`
- Raised by: Edit Layer op application when an op of a Chunk arrives with `seq > lastSeq + 1`
- Fix: none needed: the client resyncs from its last applied seq; frequent gaps point to a lost connection or a server bug.

<a id="tae8123"></a>

## TAE8123 Engine version mismatch

- Level: error (the connection closes with status `closed` and is not retried)
- Factory: `realtimeErrors.engineVersionMismatch` in `@toyart/net`
- Raised by: a `Refused{ versionMismatch }` whose code is TAE8978: the client's `ENGINE_VERSION` differs from the server's engine version (M17 §4.4); the version Screen shows both versions
- Why: client and server of a Game must come from the same engine release ([ADR 0111](adr/0111-the-handshake-requires-the-same-engine-version.md)).
- Fix: reload the page to get the matching client; when it persists, deploy client and server from one build.

<a id="tae8201"></a>

## TAE8201 Breaking protocol change without a version bump

- Level: error (`deno task codegen` and `codegen:check` exit 1)
- Factory: `codegenErrors.breakingProtocolChange` in `@toyart/protocol`
- Raised by: `protocol/codegen.ts` when `protocol/schema.ts` differs from
  `protocol/protocol.lock.json` (or the Game codegen when a Game's `protocol/schema.ts` differs from
  its `protocol/protocol.lock.json`) at the same `protocolVersion` by a removed, renamed, reordered or
  retyped field (a limit change is not a type change), a changed message id or Game tag, a removed
  message, struct, Game Action, event or Entity message, or a removed or reordered enum value; also when `protocolVersion` is lower than the lock's
- Why: clients and servers of the same `protocolVersion` must understand each other; appending
  fields, messages, structs and enum values keeps that true
  ([ADR 0068](adr/0068-typed-messagepack-codec-and-a-protocol-lock.md)).
- Fix: undo the change, or bump `protocolVersion` in `protocol/schema.ts` and run
  `deno task codegen` (a higher version rewrites the lock).

<a id="tae8202"></a>

## TAE8202 Invalid Game protocol

- Level: error (the Game codegen exits 1)
- Factory: `codegenErrors.gameProtocolInvalid` in `@toyart/protocol`
- Raised by: `game_codegen.ts` (and `deno task codegen` for the template's Game protocol) when a
  Game's `protocol/schema.ts` breaks a DSL rule: a tag outside 10000-2147483647 or used twice,
  `message(...)` or a `messages` export in a Game schema, a data table key that is not a string field
  of its row, an Asset ID that is not `table.<kebab-name>`, a server-visible Component field that is
  not a scalar, string or optional of those, an error code longer than 16 or a key longer than 128
  characters, or any rule of the engine DSL (names, limits, exported types); every problem is listed
- Why: Game payloads travel as tagged bytes in engine envelopes; tags below 10000 belong to the
  engine ([ADR 0072](adr/0072-game-protocols-travel-as-tagged-payloads.md)).
- Fix: fix every listed problem in the Game's `protocol/schema.ts` and run the codegen again.

<a id="tae8501"></a>

## TAE8501 Missing signing key

- Level: startup (the server does not start)
- Factory: `ServerErrors.MissingSigningKey` in `ToyArtEngine.Server`
- Raised by: no `ToyArt:Auth:SigningKey` outside Development/Testing; set `TOYART__AUTH__SIGNINGKEY` to the output of `openssl rand -base64 32`

<a id="tae8502"></a>

## TAE8502 Rate limited

- Level: 429 problem with `Retry-After`
- Factory: `ServerErrors.RateLimited` in `ToyArtEngine.Server`
- Raised by: too many requests for one rate-limit policy (per IP, per Account, auth, uploads)

<a id="tae8503"></a>

## TAE8503 Invalid server options

- Level: startup (the server does not start)
- Factory: `ServerErrors.InvalidServerOptions` in `ToyArtEngine.Server`
- Raised by: invalid `ToyArt` options; every problem is listed with its configuration path

<a id="tae8504"></a>

## TAE8504 Unhandled server error

- Level: 500 problem
- Factory: `ServerErrors.UnhandledServerError` in `ToyArtEngine.Server`
- Raised by: an unexpected exception; details only in the server log, under the trace id of the answer

<a id="tae8505"></a>

## TAE8505 Unknown API route

- Level: 404 problem
- Factory: `ServerErrors.UnknownApiRoute` in `ToyArtEngine.Server`
- Raised by: an `/api` path and method no engine or Game endpoint handles (never the client page or the dev proxy)

<a id="tae8506"></a>

## TAE8506 No client files

- Level: warn (logged once at startup)
- Factory: `ServerErrors.NoClientFiles` in `ToyArtEngine.Server`
- Raised by: no client directory and no embedded client outside Development; run `deno task build` before publishing, or set `ToyArt:Client:Directory`

<a id="tae8507"></a>

## TAE8507 Vite unreachable

- Level: 502 page and a warning per outage
- Factory: `ServerErrors.ViteUnreachable` in `ToyArtEngine.Server`
- Raised by: the Development proxy cannot reach Vite at `Dev:ViteUrl`; start it with `deno task dev:vite` or set `Dev:ViteCommand`

<a id="tae8510"></a>

## TAE8510 Admin port not bound

- Level: error (logged once after start; the server keeps running)
- Factory: `ServerErrors.AdminPortNotBound` in `ToyArtEngine.Server`
- Raised by: `ToyArt:Admin:Port` set to a port that no address in `Urls` binds, so no admin route can be reached (M17 §7.1)
- Fix: add an address with that port to `Urls`, e.g. `http://127.0.0.1:5081`, or remove `Admin:Port`.

<a id="tae8511"></a>

## TAE8511 Admin API Key rejected

- Level: 401 problem (counts toward `RateLimits:AuthPerIpPerMinute`)
- Factory: `ServerErrors.AdminApiKeyRejected` in `ToyArtEngine.Server`
- Raised by: a request to `/api/admin/*` whose `X-ToyArt-Admin-Key` header matches no key in `ToyArt:Admin:ApiKeys` (M17 §7.1)
- Fix: send a configured key, or an admin Account's access token without the header.

<a id="tae8512"></a>

## TAE8512 Invalid admin request

- Level: 422 problem with the field `path`
- Factory: `ServerErrors.InvalidAdminRequest` in `ToyArtEngine.Server`
- Raised by: an admin route whose body or query fails validation, such as a broadcast text outside 1-512 characters or a kick reason over 200 (M17 §7.2)
- Fix: fix each listed field and send the request again.

<a id="tae8513"></a>

## TAE8513 Room or Player not found

- Level: 404 problem
- Factory: `ServerErrors.RoomOrPlayerNotFound` in `ToyArtEngine.Server`
- Raised by: `/api/admin/rooms/{roomId}`, its kick route and a broadcast with a `roomId`, when the Room or the Player does not exist (M17 §7.2)
- Fix: list the current Rooms with `GET /api/admin/rooms` and use an id from there.

<a id="tae8514"></a>

## TAE8514 Kicked by an admin

- Level: `Disconnect.code` (reason `kicked`); the TS client reports it as TAE8106
- Factory: `ServerErrors.KickedByAdmin` in `ToyArtEngine.Server`
- Raised by: `POST /api/admin/rooms/{roomId}/players/{playerId}/kick`; the message is the admin's reason or "Removed by an admin." (M17 §7.2)
- Fix: join again, or contact the server operator.

<a id="tae8515"></a>

## TAE8515 Backup failed

- Level: 500 problem on `POST /api/admin/backups`, error log for a scheduled backup
- Factory: `ServerErrors.BackupFailed` in `ToyArtEngine.Server`
- Raised by: a backup that could not copy the database or its blobs; the incomplete folder is removed (M17 §10.2)
- Fix: check free disk space and write permission on `Backups:Directory`, then request a backup again.

<a id="tae8516"></a>

## TAE8516 Backup already running

- Level: 409 problem
- Factory: `ServerErrors.BackupAlreadyRunning` in `ToyArtEngine.Server`
- Raised by: `POST /api/admin/backups` while a scheduled or requested backup runs (M17 §10.2)
- Fix: wait for it to finish (`GET /api/admin/backups` lists it), then request another one if needed.

<a id="tae8517"></a>

## TAE8517 Restore failed

- Level: startup (the server does not start; no database file is left behind)
- Factory: `ServerErrors.RestoreFailed` in `ToyArtEngine.Server`
- Raised by: `ToyArt:Backups:RestoreFrom` naming a folder that is missing, incomplete or corrupt (M17 §10.3, [ADR 0113](adr/0113-backups-are-database-snapshots-plus-shared-blob-copies.md))
- Fix: point `RestoreFrom` at a complete backup folder, or remove it to start with an empty database.

<a id="tae8518"></a>

## TAE8518 Restore skipped: the database exists

- Level: warn (logged at startup; the server starts with the existing database)
- Factory: `ServerErrors.RestoreSkipped` in `ToyArtEngine.Server`
- Raised by: `ToyArt:Backups:RestoreFrom` set while the database file exists; a restore never overwrites a database (M17 §10.3)
- Fix: remove `RestoreFrom` once the restore is done, or move the database file away to restore again.

<a id="tae8519"></a>

## TAE8519 Invalid Project Archive

- Level: 422 problem with the archive entry `path`; nothing is imported
- Factory: `ServerErrors.InvalidProjectArchive` in `ToyArtEngine.Server`
- Raised by: `POST /api/admin/projects/{projectId}/import` with an archive that breaks a format rule, such as a missing or unknown `archive.json`, a path outside the archive, or a document or Asset that does not match its listing (M17 §11.3, [ADR 0115](adr/0115-project-archives-move-content-between-servers.md))
- Fix: export the archive again from a ToyArtEngine server and import that file unchanged.

<a id="tae8520"></a>

## TAE8520 Project Archive too large

- Level: 413 problem
- Factory: `ServerErrors.ProjectArchiveTooLarge` in `ToyArtEngine.Server`
- Raised by: an import body larger than `ToyArt:Admin:MaxImportBytes` (default 1 GiB, M17 §11.3)
- Fix: raise `ToyArt:Admin:MaxImportBytes` on the importing server.

<a id="tae8601"></a>

## TAE8601 Invalid credentials

- Level: 401 problem
- Factory: `ServerErrors.InvalidCredentials` in `ToyArtEngine.Server`
- Raised by: a wrong username or password (one answer for both)

<a id="tae8602"></a>

## TAE8602 Account locked

- Level: 429 problem with `Retry-After`
- Factory: `ServerErrors.AccountLocked` in `ToyArtEngine.Server`
- Raised by: too many failed sign-ins; the lockout doubles per further failure up to `Auth:LockoutMax`

<a id="tae8603"></a>

## TAE8603 Weak password

- Level: 422 problem with problems
- Factory: `ServerErrors.WeakPassword` in `ToyArtEngine.Server`
- Raised by: a password that breaks the policy (length, equal to the username, breached)

<a id="tae8604"></a>

## TAE8604 Username taken

- Level: 409 problem
- Factory: `ServerErrors.UsernameTaken` in `ToyArtEngine.Server`
- Raised by: register or upgrade with a username another Account has

<a id="tae8605"></a>

## TAE8605 Invalid Account field

- Level: 422 problem with problems
- Factory: `ServerErrors.InvalidAccountField` in `ToyArtEngine.Server`
- Raised by: a username or display name that breaks its rule

<a id="tae8606"></a>

## TAE8606 Not authenticated

- Level: 401 problem with `WWW-Authenticate: Bearer`
- Factory: `ServerErrors.NotAuthenticated` in `ToyArtEngine.Server`
- Raised by: a missing, invalid, expired or revoked access token; refresh or sign in

<a id="tae8607"></a>

## TAE8607 Forbidden

- Level: 403 problem
- Factory: `ServerErrors.Forbidden` in `ToyArtEngine.Server`
- Raised by: the Account lacks the role or Project permission; an admin grants it

<a id="tae8608"></a>

## TAE8608 Refresh rejected

- Level: 401 problem, cookie cleared
- Factory: `ServerErrors.RefreshRejected` in `ToyArtEngine.Server`
- Raised by: an unknown, expired, revoked or reused refresh token; a reused token revokes its Session

<a id="tae8609"></a>

## TAE8609 Not a guest

- Level: 409 problem
- Factory: `ServerErrors.NotAGuest` in `ToyArtEngine.Server`
- Raised by: `POST /api/auth/upgrade` by an Account that already has a username

<a id="tae8610"></a>

## TAE8610 Invalid Account settings

- Level: 422 problem
- Factory: `ServerErrors.InvalidAccountSettings` in `ToyArtEngine.Server`
- Raised by: a settings body that is not a `settings` document envelope or exceeds 16 KiB

<a id="tae8611"></a>

## TAE8611 Unknown auth provider

- Level: 404 problem
- Factory: `ServerErrors.UnknownAuthProvider` in `ToyArtEngine.Server`
- Raised by: `POST /api/auth/login` naming no registered sign-in provider; lists the registered names

<a id="tae8612"></a>

## TAE8612 Account not found

- Level: 404 problem
- Factory: `ServerErrors.AccountNotFound` in `ToyArtEngine.Server`
- Raised by: an admin route naming an Account id that does not exist

<a id="tae8613"></a>

## TAE8613 Missing CSRF header

- Level: 403 problem
- Factory: `ServerErrors.MissingCsrfHeader` in `ToyArtEngine.Server`
- Raised by: `refresh` or `logout` without `X-ToyArt-Csrf: 1`; `@toyart/net` sends it

<a id="tae8701"></a>

## TAE8701 Migration failed

- Level: startup (the server does not start)
- Factory: `ServerErrors.MigrationFailed` in `ToyArtEngine.Server`
- Raised by: a migration that failed and was rolled back; names the file and the SQLite message

<a id="tae8702"></a>

## TAE8702 Database newer than server

- Level: startup (the server does not start)
- Factory: `ServerErrors.DatabaseNewerThanServer` in `ToyArtEngine.Server`
- Raised by: a database with migrations this server does not know; run the newer server or restore a backup

<a id="tae8703"></a>

## TAE8703 Storage unavailable

- Level: startup (the server does not start)
- Factory: `ServerErrors.StorageUnavailable` in `ToyArtEngine.Server`
- Raised by: a database file or data folder that cannot be created or opened; names the paths and the OS message

<a id="tae8801"></a>

## TAE8801 Upload too large

- Level: 413 problem
- Factory: `ServerErrors.UploadTooLarge` in `ToyArtEngine.Server`
- Raised by: an upload above `Uploads:MaxBytes` (50 MB), by `Content-Length` or while streaming

<a id="tae8802"></a>

## TAE8802 Upload format rejected

- Level: 415 problem
- Factory: `ServerErrors.UploadFormatRejected` in `ToyArtEngine.Server`
- Raised by: a format other than PNG, JPEG, WebP, KTX2, GLB or glTF, or an extension that does not match the content; names what was detected

<a id="tae8803"></a>

## TAE8803 Image dimensions rejected

- Level: 422 problem
- Factory: `ServerErrors.ImageDimensionsRejected` in `ToyArtEngine.Server`
- Raised by: an image side of 0 or above `Uploads:MaxImageDimension` (8192), or an unreadable header

<a id="tae8804"></a>

## TAE8804 Invalid glTF

- Level: 422 problem with problems
- Factory: `ServerErrors.InvalidGltf` in `ToyArtEngine.Server`
- Raised by: glTF structure problems: lengths, chunks, external URIs, out-of-range views

<a id="tae8805"></a>

## TAE8805 Revision conflict

- Level: 409 problem (`currentRevision` in problems)
- Factory: `ServerErrors.RevisionConflict` in `ToyArtEngine.Server`
- Raised by: a document write whose `If-Match` Revision is stale; reload and merge

<a id="tae8806"></a>

## TAE8806 Invalid document

- Level: 422 problem with problems
- Factory: `ServerErrors.InvalidDocument` in `ToyArtEngine.Server`
- Raised by: a document body with envelope, id or normalization problems

<a id="tae8807"></a>

## TAE8807 Document not found

- Level: 404 problem
- Factory: `ServerErrors.DocumentNotFound` in `ToyArtEngine.Server`
- Raised by: no Project Document with that Asset ID

<a id="tae8808"></a>

## TAE8808 Invalid Asset ID

- Level: 422 problem
- Factory: `ServerErrors.InvalidAssetId` in `ToyArtEngine.Server`
- Raised by: an Asset ID that breaks the M04 rules or has a prefix the route does not store

<a id="tae8809"></a>

## TAE8809 Unknown Project

- Level: 404 problem
- Factory: `ServerErrors.UnknownProject` in `ToyArtEngine.Server`
- Raised by: a `{projectId}` other than `ToyArt:Project:Id`

<a id="tae8810"></a>

## TAE8810 Duplicate document id

- Level: 500 problem and an error log
- Factory: `ServerErrors.DuplicateDocumentId` in `ToyArtEngine.Server`
- Raised by: two files in `content/` declaring the same id; both paths are logged

<a id="tae8811"></a>

## TAE8811 Asset not found

- Level: 404 problem
- Factory: `ServerErrors.AssetNotFound` in `ToyArtEngine.Server`
- Raised by: no uploaded Asset with that id

<a id="tae8812"></a>

## TAE8812 Asset exists

- Level: 409 problem
- Factory: `ServerErrors.AssetExists` in `ToyArtEngine.Server`
- Raised by: an upload whose Asset ID or file name already exists; delete it first

<a id="tae8813"></a>

## TAE8813 Precondition required

- Level: 428 problem
- Factory: `ServerErrors.PreconditionRequired` in `ToyArtEngine.Server`
- Raised by: a document write without `If-Match: "<revision>"` (update, delete) or `If-None-Match: *` (create)

<a id="tae8814"></a>

## TAE8814 Invalid file name

- Level: 422 problem
- Factory: `ServerErrors.InvalidFileName` in `ToyArtEngine.Server`
- Raised by: a missing `X-ToyArt-File-Name` header or a name that breaks the file-name rule

<a id="tae8901"></a>

## TAE8901 WebSocket origin refused

- Level: 403 problem (logged, before the upgrade)
- Factory: `ServerErrors.WebSocketOriginRefused` in `ToyArtEngine.Server`
- Raised by: a `/ws` upgrade whose `Origin` header is neither the request's own origin nor listed in
  `ToyArt:Realtime:AllowedOrigins` (in Development, `Dev:ViteUrl`'s origin is also allowed); a
  request without `Origin` is allowed
- Fix: serve the page from the Game server's origin, or add the page's exact origin
  (`https://host[:port]`) to `ToyArt:Realtime:AllowedOrigins`.

<a id="tae8902"></a>

## TAE8902 Protocol version mismatch

- Level: information log; `Refused{ reason: "versionMismatch" }`, close 1008
- Factory: `ServerErrors.ProtocolVersionMismatch` in `ToyArtEngine.Server`
- Raised by: a `Hello` whose `protocolVersion` differs from `ProtocolInfo.Version` (an old tab is
  normal after a deploy); the client reports TAE8102
- Fix: reload the client; deploy client and server from the same build.

<a id="tae8903"></a>

## TAE8903 Realtime handshake failed

- Level: 400 problem before the upgrade, or `Refused` after it
- Factory: `ServerErrors.RealtimeHandshakeFailed` in `ToyArtEngine.Server`
- Raised by: a non-upgrade request to `/ws`, no `toyart-msgpack` or `toyart-json` subprotocol, no
  `Hello` within `ToyArt:Realtime:HelloTimeout` (5 s, `helloTimeout`), or a `Hello` with neither a
  valid Access Token nor a live Resume Token (`unauthorized`; the client reports TAE8103)
- Fix: connect with `createRealtimeClient` (or `game.room`), which sends `Hello` first; sign in
  before connecting.

<a id="tae8904"></a>

## TAE8904 Message too large

- Level: warning log; close 1009, nothing decoded
- Factory: `ServerErrors.MessageTooLarge` in `ToyArtEngine.Server`
- Raised by: a client message larger than `ToyArt:Realtime:MaxMessageBytes` (default 65 536 bytes),
  detected while its frames are received
- Fix: send less per message (Owned Updates carry only changed Component blobs), or raise
  `MaxMessageBytes` for the Game.

<a id="tae8905"></a>

## TAE8905 Message rejected

- Level: warning log with the field path; `Disconnect{ reason: "malformedMessage" }`, close 1008
- Factory: `ServerErrors.MessageRejected` in `ToyArtEngine.Server`
- Raised by: a client message deeper than `ToyArt:Realtime:MaxMessageDepth` (default 12), not valid
  MessagePack or JSON, with an unknown id or a `toClient` id, an unknown enum value, an integer
  outside its limits, a string, bytes or array over its limit, anything but `Hello` before the
  handshake, or an `OwnedUpdate` for another connection's Player id; no Room command is posted
- Fix: build client and server from the same `protocol/schema.ts` (`deno task codegen`); only the
  generated codec writes messages.

<a id="tae8906"></a>

## TAE8906 Update for a non-owned Entity

- Level: warning log (at most one line per connection and net id per 10 s; counter
  `toyart.realtime.rejected`, reason `notOwner`); the state is dropped
- Factory: `ServerErrors.NotOwner` in `ToyArtEngine.Server`
- Raised by: an `OwnedUpdate` entry for a known net id whose Owner is another Player (SEC-07)
- Fix: send Owned Updates only for Entities this client owns (`netEntity.owner` equals the Player
  id); the replication Plugin does this already, so the warning points at a modified or hostile
  client.

<a id="tae8907"></a>

## TAE8907 Owned update corrected

- Level: information log (rate-limited like TAE8906; counter `toyart.realtime.corrections` by
  reason); the Owner gets a `Correction` with the last accepted state
- Factory: `ServerErrors.OwnedUpdateCorrected` in `ToyArtEngine.Server`
- Raised by: a sanity check of an Owned Update (SRV-17): `speed` (faster than
  `Validation:MaxSpeed` × `SpeedTolerance` plus `SpeedSlack`), `teleport` (a jump beyond
  `Validation:TeleportDistance` without an allowed teleport flag) or `outOfBounds` (`|y|` beyond
  `Validation:MaxAltitude`)
- Fix: for a deliberate teleport, move the Player Character through the physics teleport (the
  replication Plugin flags it) and keep `Validation:ClientTeleports` at `Allow`; for a faster
  Game, raise `Validation:MaxSpeed`.

<a id="tae8908"></a>

## TAE8908 Room full

- Level: `RoomRefused{ reason: "full" }` (the client reports TAE8104; the `roomFull` Screen opens)
- Factory: `ServerErrors.RoomFull` in `ToyArtEngine.Server`
- Raised by: a join of a Room that has `ToyArt:MaxPlayersPerRoom` Players (default 8; Players in
  the grace window count)
- Fix: join another Room, quick join (it picks a Room with a free seat), or raise
  `MaxPlayersPerRoom`.

<a id="tae8909"></a>

## TAE8909 Room not found or invalid Level

- Level: `RoomRefused{ reason: "notFound" | "invalidLevel" }` (the client reports TAE8104)
- Factory: `ServerErrors.RoomNotFound` in `ToyArtEngine.Server`
- Raised by: a join by a Room id or Join Code that names no open Room, or a create or quick join
  whose Level key does not match `^[a-z0-9][a-z0-9._/-]{0,127}$`
- Fix: check the Join Code (4 characters, case-insensitive) or the Level key
  (`world.resource("level").current`).

<a id="tae8910"></a>

## TAE8910 Room limit reached

- Level: `RoomRefused{ reason: "roomLimit" }` (the client reports TAE8104)
- Factory: `ServerErrors.RoomLimitReached` in `ToyArtEngine.Server`
- Raised by: a create or quick join that needs a new Room while `ToyArt:Realtime:MaxRooms` (default
  100) Rooms are open
- Fix: join an open Room, wait for empty Rooms to close (`EmptyRoomTimeout`, 60 s), or raise
  `MaxRooms`.

<a id="tae8911"></a>

## TAE8911 Not available in single-player

- Level: `RoomRefused{ reason: "singlePlayer" }` (the client reports TAE8104)
- Factory: `ServerErrors.SinglePlayerOnly` in `ToyArtEngine.Server`
- Raised by: a join by Room id or Join Code while `ToyArt:Realtime:Mode` is `SinglePlayer` (listing
  answers an empty list instead)
- Fix: use create or quick join in single-player mode, or set `Mode` to `Rooms`.

<a id="tae8912"></a>

## TAE8912 Component blob rejected

- Level: warning log, at most once per 10 s per Player, Net Id and code (counter
  `toyart.realtime.rejected`, reason `componentTooLarge` or `tooManyComponents`); the blob is
  dropped, the rest of the update applies
- Factory: `ServerErrors.ComponentBlobRejected` in `ToyArtEngine.Server`
- Raised by: an opaque Component blob larger than `ToyArt:Realtime:MaxComponentBytes` (default 4096,
  also the hard limit), a Component id that is not in the Room's Component name table, or a new
  Component id on an Entity that already holds 64 Components
- Fix: keep replicated Components small (the client warns with TAE8109 first), replicate at most 64
  Components per Entity, and declare every replicated Component name when joining (the engine
  does).

<a id="tae8913"></a>

## TAE8913 Message rate limit exceeded

- Level: warning log; `Disconnect{ reason: "rateLimited" }`
- Factory: `ServerErrors.MessageRateLimited` in `ToyArtEngine.Server`
- Raised by: a connection over `ToyArt:Realtime:MaxMessagesPerSecond` (120/s, burst 240) for 2 s
  straight; single excess messages are dropped and counted first
- Fix: send Owned Updates at the server's tick rate (the replication Plugin does), or raise
  `MaxMessagesPerSecond`.

<a id="tae8914"></a>

## TAE8914 Slow consumer disconnected

- Level: warning log; `Disconnect{ reason: "slowConsumer" }`
- Factory: `ServerErrors.SlowConsumer` in `ToyArtEngine.Server`
- Raised by: a connection whose send queue stayed past half full, so its Snapshots were skipped, for
  `ToyArt:Realtime:SlowConsumerTimeout` (default 5 s)
- Fix: nothing on the server; the client reconnects and resumes with a full Snapshot. Frequent
  cases point at a slow network or a client that stops reading (a background tab).

<a id="tae8915"></a>

## TAE8915 JSON debug mode disabled

- Level: `Refused{ reason: "jsonDebugDisabled" }` sent as JSON, then close
- Factory: `ServerErrors.JsonDebugDisabled` in `ToyArtEngine.Server`
- Raised by: a `toyart-json` connection while `ToyArt:Realtime:AllowJsonDebug` is `false`, or `null`
  (the default) outside Development; the client switches back to MessagePack and reconnects
- Fix: use the JSON debug mode against a Development server, or set `AllowJsonDebug` to `true`.

<a id="tae8916"></a>

## TAE8916 Player replaced

- Level: information log; the older connection gets `RoomLeft{ reason: "replaced" }` and
  `Disconnect{ reason: "replaced" }` (the client reports TAE8106)
- Factory: `ServerErrors.PlayerReplaced` in `ToyArtEngine.Server`
- Raised by: the same Account joining a Room it is already in from another connection (another tab
  or device)
- Fix: play one tab per Account; to test several Players in one browser use
  `deno task dev --clients N`, where every tab is its own guest.

<a id="tae8917"></a>

## TAE8917 Server shutting down

- Level: `Refused{ reason: "shuttingDown" }`, then close (the client reconnects with backoff)
- Factory: `ServerErrors.ShuttingDown` in `ToyArtEngine.Server`
- Raised by: a new realtime connection or a `Hello` after the host started stopping (SIGTERM,
  graceful shutdown, M10 §10.7)
- Fix: nothing; reconnect after the restart. Players of the Game World rejoin at their saved position.

<a id="tae8918"></a>

## TAE8918 Level unreadable

- Level: warning log (once per key and document revision); the Room runs the Level as a code Level
- Factory: `ServerErrors.LevelUnreadable` in `ToyArtEngine.Server`
- Raised by: the Level catalog when a Level or Prefab document fails to parse, or a networked Entity
  is a nested Prefab instance (not networked in M10)
- Fix: fix the document (`deno task assets:check`), and keep `networked` on Level entries or Prefab
  roots.

<a id="tae8919"></a>

## TAE8919 Unknown Game Action

- Level: `GameActionResult{ ok: false }` with key `engine.errors.notInRoom` or
  `engine.errors.unknownAction` (the client reports TAE8112)
- Factory: `ServerErrors.UnknownGameTag` in `ToyArtEngine.Server`
- Raised by: a `GameAction` from a Player in no Room, or with a tag no registered handler serves
- Fix: join a Room first; register a handler with `AddGameActionHandler` for every action the client
  calls.

<a id="tae8920"></a>

## TAE8920 Game payload malformed

- Level: `GameActionResult{ ok: false }` (key `engine.errors.gamePayloadMalformed`) or a dropped
  Entity message; debug log
- Factory: `ServerErrors.GamePayloadMalformed` in `ToyArtEngine.Server`
- Raised by: a Game payload that fails the generated codec (limits, types, trailing bytes)
- Fix: send payloads produced by the Game's generated code of the same schema.

<a id="tae8921"></a>

## TAE8921 Game Action refused

- Level: `GameActionResult{ ok: false }` (key `engine.errors.gameActionRefused`)
- Factory: `ServerErrors.GameActionRefused` in `ToyArtEngine.Server`
- Raised by: the engine's checks before a Rule Handler (SEC-08): the per-Player rate
  (`GameActionOptions.MaxPerSecond`), the cooldown, or an unplaced Player Character
  (`RequirePlacedCharacter`)
- Fix: call the action less often, or wait until the Player Character is placed.

<a id="tae8922"></a>

## TAE8922 Game Action timed out

- Level: `GameActionResult{ ok: false }` (key `engine.errors.gameActionTimeout`); warning log
- Factory: `ServerErrors.GameActionTimeout` in `ToyArtEngine.Server`
- Raised by: a Rule Handler not completed within `Realtime:GameActionTimeout` (10 s); a later
  completion is ignored
- Fix: keep handlers short, or raise `ToyArt:Realtime:GameActionTimeout`.

<a id="tae8923"></a>

## TAE8923 Game Action failed

- Level: `GameActionResult{ ok: false }` (key `engine.errors.gameActionFailed`); error log with the
  action, the Player and the exception
- Factory: `ServerErrors.GameActionFailed` in `ToyArtEngine.Server`
- Raised by: a Rule Handler that threw, or (in Development) touched Room state off the Room thread
  after `ConfigureAwait(false)` ([ADR 0073](adr/0073-rule-handlers-run-on-the-room-thread.md))
- Fix: fix the handler; never use `ConfigureAwait(false)` before touching the Room.

<a id="tae8924"></a>

## TAE8924 Too many pending Game Actions

- Level: `GameActionResult{ ok: false }` (key `engine.errors.tooManyPendingActions`)
- Factory: `ServerErrors.TooManyPendingActions` in `ToyArtEngine.Server`
- Raised by: a `GameAction` while the Player already has `Realtime:MaxPendingActionsPerPlayer` (8)
  running
- Fix: wait for results before calling again, or raise the limit.

<a id="tae8925"></a>

## TAE8925 Game setup invalid

- Level: error; the host fails to start (`MapToyArtEngine`)
- Factory: `ServerErrors.GameSetupInvalid` in `ToyArtEngine.Server`
- Raised by: startup validation of the Game's registrations: two handlers for one tag, a handler for
  a tag no registered protocol defines, a Game protocol with a tag below 10000, two protocols sharing
  a tag, a registered data table the content does not have or whose rows do not parse (the problem
  names the row index and field)
- Fix: fix every listed registration in `Program.cs`, the Game schema or `content/tables/`.

<a id="tae8926"></a>

## TAE8926 Entity not transferable

- Level: `OwnershipChanged{ granted: false, reason: "denied", code }`; debug log
- Factory: `ServerErrors.NotTransferable` in `ToyArtEngine.Server`
- Raised by: `RequestOwnership` for an unknown Net Id, a Player Character, an Entity without
  `networked.transferable`, or from a Player in no Room
- Fix: set `networked.transferable` on the Entity, or do not request it.

<a id="tae8927"></a>

## TAE8927 Entity held by another Player

- Level: `OwnershipChanged{ granted: false, reason: "denied", code }`
- Factory: `ServerErrors.OwnershipHeld` in `ToyArtEngine.Server`
- Raised by: `RequestOwnership` for an Entity another Player holds; the first valid request in a
  Tick wins, later ones in the same Tick get this code
- Fix: wait until the holder releases it (or it goes idle, or the holder leaves).

<a id="tae8928"></a>

## TAE8928 Entity too far away

- Level: `OwnershipChanged{ granted: false, reason: "denied", code }`
- Factory: `ServerErrors.OwnershipTooFar` in `ToyArtEngine.Server`
- Raised by: `RequestOwnership` when the requester's Player Character is unplaced or farther than
  `Realtime:MaxOwnershipDistance` (4 m)
- Fix: move closer before requesting, or raise the distance.

<a id="tae8929"></a>

## TAE8929 Ownership cooldown

- Level: `OwnershipChanged{ granted: false, reason: "denied", code }`
- Factory: `ServerErrors.OwnershipCooldown` in `ToyArtEngine.Server`
- Raised by: `RequestOwnership` within `Realtime:OwnershipCooldown` (250 ms) of the Entity's last
  owner change
- Fix: retry after the cooldown.

<a id="tae8930"></a>

## TAE8930 Release by a non-Owner

- Level: `OwnershipChanged{ granted: false, reason: "denied", code }`
- Factory: `ServerErrors.ReleaseNotOwner` in `ToyArtEngine.Server`
- Raised by: `ReleaseOwnership` from a Player that does not own the Entity (or is in no Room)
- Fix: release only Entities this client owns (`ownershipOf(world, entity) === "local"`).

<a id="tae8931"></a>

## TAE8931 Entity message dropped

- Level: debug log; counter `toyart.realtime.entity_messages{ outcome }`
- Factory: `ServerErrors.EntityMessageDropped` in `ToyArtEngine.Server`
- Raised by: an `EntityMessage` to an unknown Net Id, to an Entity whose Owner is the server or not
  connected, or one a registered `IEntityMessageHandler` dropped
- Fix: send messages only to replicated Entities; a handler's `Drop` verdict is intended.

<a id="tae8932"></a>

## TAE8932 Level change refused

- Level: `GameActionResult{ ok: false }` of `ChangeLevel` (key `engine.errors.levelChangeRefused`),
  or a failed `ChangeLevelAsync`
- Factory: `ServerErrors.LevelChangeRefused` in `ToyArtEngine.Server`
- Raised by: a Level change not allowed by `Realtime:LevelChange` (`Host`, `AnyPlayer`,
  `ServerOnly`), with an invalid Level key, or while another change runs
- Fix: change Level as the host (or allow `AnyPlayer`), wait for the running change, and use a valid
  Level key.

<a id="tae8933"></a>

## TAE8933 Invalid inventory slot

- Level: `GameActionResult{ ok: false }` (key `engine.inventory.invalidSlot`)
- Factory: `ServerErrors.InventoryInvalidSlot` in `ToyArtEngine.Server`
- Raised by: `InventoryMove`, `InventoryDiscard` or `IInventory.Move`/`RemoveAt` with a slot outside
  `0..Inventory:Slots - 1`
- Fix: use a slot index of the inventory.

<a id="tae8934"></a>

## TAE8934 Not enough items

- Level: `GameActionResult{ ok: false }` (key `engine.inventory.notEnough`)
- Factory: `ServerErrors.InventoryNotEnough` in `ToyArtEngine.Server`
- Raised by: a move, split or discard of more items than the slot holds
- Fix: ask for at most the count the inventory shows.

<a id="tae8935"></a>

## TAE8935 Inventory full

- Level: `GameActionResult{ ok: false }` (key `engine.inventory.full`)
- Factory: `ServerErrors.InventoryFull` in `ToyArtEngine.Server`
- Raised by: a move or split with no free slot and no stack with room
- Fix: free a slot first.

<a id="tae8936"></a>

## TAE8936 Unknown item

- Level: `GameActionResult{ ok: false }` (key `engine.errors.unknownItem`) from a Rule Handler
- Factory: `EngineGameErrors.UnknownItem` (the Game error) and `ServerErrors.UnknownItem` in
  `ToyArtEngine.Server`
- Raised by: a Rule Handler that returns `EngineGameErrors.UnknownItem` for an item the
  `IItemCatalog` does not know (check `IItemCatalog.Exists` before `IInventory.Add`). The engine
  itself does not answer it: `IInventory.Add` of an unknown item changes nothing and reports the whole
  count as `Overflow`, and no built-in action adds items. The default catalog knows every non-empty id
  of at most 64 characters.
- Fix: add the item to the Game's catalog (`AddItemCatalog`), or fix the id.

<a id="tae8937"></a>

## TAE8937 Persistence write failed

- Level: error log; counter `toyart.persistence.failures`
- Factory: `ServerErrors.PersistenceWriteFailed` in `ToyArtEngine.Server`
- Raised by: the persistence writer when a batch fails to commit; it retries once, and the Room keeps
  the records dirty until a commit succeeds
- Fix: check the database file's disk and permissions (`ToyArt:Storage:DatabasePath`).

<a id="tae8938"></a>

## TAE8938 Persistence load failed

- Level: error log; the Room runs without persistence for that Game World (nothing is written, so
  nothing is overwritten)
- Factory: `ServerErrors.PersistenceLoadFailed` in `ToyArtEngine.Server`
- Raised by: a Game World or Player save that fails to load when a Room opens, a Player joins or the
  Level changes ([ADR 0075](adr/0075-game-world-persistence-with-edit-layers.md))
- Fix: check the database, then restart the server.

<a id="tae8939"></a>

## TAE8939 Shutdown incomplete

- Level: warning log listing what was not written
- Factory: `ServerErrors.ShutdownIncomplete` in `ToyArtEngine.Server`
- Raised by: the graceful shutdown when final batches, Player saves or the writer's drain take longer
  than `ToyArt:Persistence:ShutdownTimeout` (10 s)
- Fix: raise the timeout, or check why the database is slow.

<a id="tae8940"></a>

## TAE8940 Edit Layer limit reached

- Level: the Edit Layer operation fails (`IEditLayers.Place`/`Remove`/`Modify` throw); warning log
- Factory: `ServerErrors.EditLayerLimit` in `ToyArtEngine.Server`
- Raised by: an Edit op in a Chunk that already has `ToyArt:Persistence:MaxEditOpsPerChunk` (4096)
  ops (Edit Layers are not compacted in M10)
- Fix: raise the limit, or place fewer Entities in one Chunk.

<a id="tae8941"></a>

## TAE8941 Level ready timeout

- Level: information log listing the members still loading
- Factory: `ServerErrors.LevelReadyTimeout` in `ToyArtEngine.Server`
- Raised by: a Level change whose `Realtime:LevelReadyTimeout` (30 s) passed before every connected
  member sent `LevelReady`; play starts, late members start when they report
- Fix: nothing for one slow client; lower or raise the timeout for the Game.

<a id="tae8942"></a>

## TAE8942 Duplicate Critical Generator

- Level: error (the server does not start)
- Factory: `ServerErrors.DuplicateCriticalGenerator` in `ToyArtEngine.Server`
- Raised by: start-up when two registered `ICriticalGenerator`s (built-ins included) share a `Name`,
  or when a `Name` is not camelCase or longer than 64 characters (the `CriticalData` limit)
- Fix: rename one Generator to a unique camelCase name, or register it once
  (`AddCriticalGenerator<T>()`).

<a id="tae8943"></a>

## TAE8943 Critical Data type not registered

- Level: error (`CriticalPayload.From` / `As` throw)
- Factory: `ServerErrors.CriticalDataTypeNotRegistered` in `ToyArtEngine.Server`
- Raised by: encoding a payload type, or reading a tag, that no engine or Game codegen formatter
  was registered for, and `As<T>()` with a type that is not the payload's
- Fix: declare the payload with `criticalData()` in the Game's `protocol/schema.ts`, run the
  codegen and register the Game protocol (`AddGameProtocol`).

<a id="tae8944"></a>

## TAE8944 Invalid Level Recipe

- Level: error (the Room sends `CriticalUnavailable`; a preview answers `ok: false`); every problem
  at once
- Factory: `ServerErrors.InvalidLevelRecipe` in `ToyArtEngine.Server`
- Raised by: a Level Recipe that is missing or invalid, a critical step naming an unregistered
  Generator (with did-you-mean) or another Generator Version than the server's, unknown param
  names, values outside a param's kind, range or enum values, bad override JSON, more than 16
  critical steps, a critical step id longer than 32 characters, and layout Kit Set names longer
  than 128 characters
- Fix: fix every listed problem in the Recipe or in the Level's `settings.recipe` overrides, or
  register the missing Generator.

<a id="tae8945"></a>

## TAE8945 Invalid Critical Data

- Level: error (the Chunk request fails; logged with the step)
- Factory: `ServerErrors.InvalidCriticalData` in `ToyArtEngine.Server`
- Raised by: a built-in payload that fails validation before caching (sizes, cell values, objects
  outside the Chunk, proxies overlapping walls, duplicate ids), any payload larger than
  `ToyArt:Generation:MaxPayloadBytes` (65536), and by convention a `CriticalGenerationException`
  for bad input
- Fix: fix the Generator's output, or raise `ToyArt:Generation:MaxPayloadBytes` for a valid larger
  payload.

<a id="tae8946"></a>

## TAE8946 Critical Generator failed

- Level: error (the Chunk request fails; no partial Critical Data is sent)
- Factory: `ServerErrors.CriticalGeneratorFailed` in `ToyArtEngine.Server`
- Raised by: any exception other than `CriticalGenerationException` from
  `ICriticalGenerator.Generate`; the log names the step, Generator, version, seed and Chunk
- Fix: fix the Generator.

<a id="tae8947"></a>

## TAE8947 Critical generation timed out

- Level: error (the Chunk request fails)
- Factory: `ServerErrors.CriticalGenerationTimeout` in `ToyArtEngine.Server`
- Raised by: a critical step running longer than `ToyArt:Generation:StepTimeout` (10 s)
- Fix: make the Generator faster or its params smaller, or raise the timeout.

<a id="tae8948"></a>

## TAE8948 Not allowed to preview

- Level: refusal (`CriticalParamsResult{ ok: false, code: "TAE8948" }`)
- Factory: `ServerErrors.CriticalPreviewForbidden` in `ToyArtEngine.Server`
- Raised by: `CriticalParams` from a connection whose Account may not write Project documents
  (admin, global editor, Project member `editor`, or Development editors may)
- Fix: sign in with an Account that may edit the Project.

<a id="tae8949"></a>

## TAE8949 Preview for another Level

- Level: refusal (`CriticalParamsResult{ ok: false, code: "TAE8949" }`)
- Factory: `ServerErrors.CriticalPreviewWrongLevel` in `ToyArtEngine.Server`
- Raised by: `CriticalParams` whose `level` is not the Room's Level
- Fix: preview from the Room that plays the Level.

<a id="tae8950"></a>

## TAE8950 Not an Open World

- Level: refusal (`ChunkRefused{ reason: "notOpenWorld" }`); HTTP 404
- Factory: `ServerErrors.NotOpenWorld` in `ToyArtEngine.Server`
- Raised by: `ChunkRequest` in a Room on a Level, and `GET /api/worlds/{worldId}/chunks` or `POST …/upgrade` for an unknown or non-Open-World id
- Fix: request Chunks only after `RoomJoined.openWorld` arrived, and use the Game World id of an Open World.

<a id="tae8951"></a>

## TAE8951 Edits not allowed

- Level: Game error (`engine.errors.editNotAllowed`); HTTP 403
- Factory: `ServerErrors.EditNotAllowed` and `EngineGameErrors.EditNotAllowed` in `ToyArtEngine.Server`
- Raised by: `EditKitPiece` or `EditTerrain` from a member `ToyArt:OpenWorld:EditPermission` does not allow (`Editors`: not a Project editor; `None`: nobody)
- Fix: sign in with an Account allowed to edit, or change `ToyArt:OpenWorld:EditPermission`.

<a id="tae8952"></a>

## TAE8952 Edit rate limited

- Level: Game error (`engine.errors.editRateLimited`); HTTP 429
- Factory: `ServerErrors.EditRateLimited` and `EngineGameErrors.EditRateLimited` in `ToyArtEngine.Server`
- Raised by: an edit beyond `ToyArt:OpenWorld:EditsPerSecond` for the Account (token bucket, burst equal to the rate)
- Fix: send edits at most at `OpenWorldInfo.editsPerSecond`; the editor's Terrain brush already does.

<a id="tae8953"></a>

## TAE8953 Chunk not loaded

- Level: Game error (`engine.errors.chunkNotLoaded`); HTTP 409
- Factory: `ServerErrors.ChunkNotLoaded` and `EngineGameErrors.ChunkNotLoaded` in `ToyArtEngine.Server`
- Raised by: an edit touching a Chunk that is not Active with Critical Data on the server
- Fix: edit near a Player, where Chunks are loaded, and retry once the Chunk's Critical Data has arrived.

<a id="tae8954"></a>

## TAE8954 Invalid edit

- Level: Game error (`engine.errors.invalidEdit`); HTTP 422
- Factory: `ServerErrors.InvalidEdit` and `EngineGameErrors.InvalidEdit` in `ToyArtEngine.Server`
- Raised by: a brush radius above `OpenWorld:MaxBrushRadius`, a summed delta beyond ±100 m, a 17th material in a Chunk, a Kit Piece cell outside its Chunk, an unknown Kit Piece kind or Kit Set name; nothing is written
- Fix: fix the listed value.

<a id="tae8955"></a>

## TAE8955 Pinned Generator Version missing

- Level: error (`CriticalUnavailable` for the Chunk)
- Factory: `ServerErrors.PinnedGeneratorVersionMissing` in `ToyArtEngine.Server`
- Raised by: generating an Open World Chunk whose pinned Generator Version is not registered (no fallback, ADR 0090)
- Fix: keep registering the old Generator Version, or upgrade the Chunks (`POST /api/worlds/{worldId}/upgrade`).

<a id="tae8956"></a>

## TAE8956 Chunk outside the Game World bounds

- Level: refusal (`ChunkRefused{ reason: "outOfBounds" }`)
- Factory: `ServerErrors.ChunkOutOfBounds` in `ToyArtEngine.Server`
- Raised by: a Chunk request outside `settings.openWorld.bounds`
- Fix: request only Chunks inside the bounds `OpenWorldInfo` advertises.

<a id="tae8957"></a>

## TAE8957 Edit compaction failed

- Level: error log (the unfolded layer stays and is retried at the next flush)
- Factory: `ServerErrors.EditCompactionFailed` in `ToyArtEngine.Server`
- Raised by: the writer replacing a Chunk's rows with its compacted Edit Layer
- Fix: check the database (disk space, locks); the log has the exception.

<a id="tae8958"></a>

## TAE8958 Level change not available in an Open World

- Level: Game error (`engine.errors.levelChangeRefused`); HTTP 409
- Factory: `ServerErrors.OpenWorldLevelChange` and `EngineGameErrors.OpenWorldLevelChange` in `ToyArtEngine.Server`
- Raised by: `ChangeLevel` (the action or `IGameRoom.ChangeLevelAsync`) in an Open World Room
- Fix: leave the Room and join another Level's Room instead.

<a id="tae8959"></a>

## TAE8959 Chunk load failed

- Level: error log; the waiting requests get `ChunkRefused{ reason: "unavailable" }`
- Factory: `ServerErrors.ChunkLoadFailed` in `ToyArtEngine.Server`
- Raised by: loading a Chunk slot's Edit Layer, persistent Entities or Critical Data (the slot retries on the next want)
- Fix: check the database and the Generator named in the log.

<a id="tae8960"></a>

## TAE8960 Chunk upgrade failed

- Level: error (collected per Chunk in `OpenWorldUpgradeResult.Errors`)
- Factory: `ServerErrors.ChunkUpgradeFailed` in `ToyArtEngine.Server`
- Raised by: `IOpenWorlds.UpgradeAsync` and `POST /api/worlds/{worldId}/upgrade` when a Chunk cannot be regenerated with the Recipe's current Generator Versions
- Fix: fix the Generator or Recipe named in the message and upgrade the failed Chunks again.

<a id="tae8961"></a>

## TAE8961 Invalid Open World options

- Level: error (startup stops)
- Factory: `ServerErrors.InvalidOpenWorldOptions` in `ToyArtEngine.Server`
- Raised by: start-up validation of `ToyArt:OpenWorld` (each problem as `- path: message`, after the TAE8503 checks)
- Fix: fix every listed key in appsettings.json, environment variables (`TOYART__OPENWORLD__…`) or the `AddToyArtEngine` callback.

<a id="tae8962"></a>

## TAE8962 Chunk request out of range

- Level: refusal (`ChunkRefused{ reason: "outOfRange" }`)
- Factory: `ServerErrors.ChunkRequestOutOfRange` in `ToyArtEngine.Server`
- Raised by: a Chunk request farther (Chebyshev) from the member's server-known Chunk than the low-detail radius plus `OpenWorld:RequestSlack`
- Fix: request only Chunks within the low-detail ring plus `OpenWorldInfo.requestSlack`.

<a id="tae8963"></a>

## TAE8963 Chunk request queue full

- Level: refusal (`ChunkRefused{ reason: "queueFull" }`)
- Factory: `ServerErrors.ChunkRequestQueueFull` in `ToyArtEngine.Server`
- Raised by: a Chunk request while the connection already has `OpenWorld:MaxQueuedRequests` wants queued
- Fix: keep fewer requests outstanding (the client keeps at most `MAX_OUTSTANDING_CHUNK_REQUESTS`) and release Chunks it left.

<a id="tae8964"></a>

## TAE8964 Room full for a Local Player

- Level: info (refusal: `LocalPlayerRefused{ reason: "full" }`)
- Factory: `ServerErrors.LocalPlayerRoomFull` in `ToyArtEngine.Server`
- Raised by: `AddLocalPlayer` when the Room already seats `MaxPlayers` Players; guest seats count against `MaxPlayersPerRoom` and `OpenWorld:MaxPlayersPerWorld` like any Player (ADR 0102)
- Fix: play with fewer Local Players in that Room, or raise `ToyArt:MaxPlayersPerRoom`. The client logs TAE8007 and the Local Player leaves again.

<a id="tae8965"></a>

## TAE8965 Malformed Local Player request

- Level: warning (the connection is closed with `Disconnect{ malformedMessage }`)
- Factory: `ServerErrors.LocalPlayerMalformed` in `ToyArtEngine.Server`
- Raised by: `AddLocalPlayer` through the direct `RoomManager` API for a slot outside 1–3, or one that would bring a connection above 4 Players. A repeated request for a slot the connection already holds is not malformed: it is answered `LocalPlayerAdded` again, or refused `busy` while the seat is still being placed. Over the wire, a slot outside 1–3 fails decoding first (TAE8905), and so does a `playerId` that is not a Player of the connection on `OwnedUpdate`, `GameAction`, `EntityMessage`, `RequestOwnership` or `ReleaseOwnership`
- Fix: send `AddLocalPlayer` only for slots 1–3 and `RemoveLocalPlayer` when a slot leaves; the engine's `game.room` does this for Local Players.

<a id="tae8966"></a>

## TAE8966 Pickup target gone

- Level: info (Game error `engine.kit.gone`)
- Factory: `EngineGameErrors.PickupGone` in `ToyArtEngine.Server`
- Raised by: `PickUp` or `Defeat` of an Entity that no longer exists or was picked up earlier in the same Tick (M16 §18.3)
- Fix: Nothing to fix: another Player was faster; the client shows the collectible again and a toast.

<a id="tae8967"></a>

## TAE8967 Too far

- Level: info (Game error `engine.kit.tooFar`)
- Factory: `EngineGameErrors.TooFar` in `ToyArtEngine.Server`
- Raised by: `PickUp` beyond `collectRadiusM` + `Gameplay:PickupTolerance` (1.5 m), `ChooseDialogue` beyond `Gameplay:DialogueRange` (4 m) of the speaker, or `BuildPlace`/`BuildRemove`/`EditKitPiece`/`EditTerrain` beyond `Gameplay:BuildRange` (8 m) of the Player Character (M16 §18.3)
- Fix: Move closer; raise the `Gameplay:*` range if the Game's scale needs it.

<a id="tae8968"></a>

## TAE8968 Not collectible

- Level: info (Game error `engine.kit.notCollectible`)
- Factory: `EngineGameErrors.NotCollectible` in `ToyArtEngine.Server`
- Raised by: `PickUp` of an Entity whose content (Level entry, else its Prefab root) has no `collectible` Component (M16 §18.3)
- Fix: Pick up only collectibles; give the Entity's content a `collectible` Component.

<a id="tae8969"></a>

## TAE8969 Unknown dialogue

- Level: info (Game error `engine.kit.unknownDialogue`)
- Factory: `EngineGameErrors.UnknownDialogue` in `ToyArtEngine.Server`
- Raised by: `ChooseDialogue` naming a dialogue document that is not in the Project content (M16 §18.3)
- Fix: Check the Asset ID and run `deno task assets:import`.

<a id="tae8970"></a>

## TAE8970 Unknown dialogue node or choice

- Level: info (Game error `engine.kit.unknownChoice`)
- Factory: `EngineGameErrors.UnknownDialogueChoice` in `ToyArtEngine.Server`
- Raised by: `ChooseDialogue` naming a node or choice the document does not have (M16 §18.3)
- Fix: Keep the client and server content in sync (the same build).

<a id="tae8971"></a>

## TAE8971 Dialogue conditions failed

- Level: info (Game error `engine.kit.conditionsFailed`)
- Factory: `EngineGameErrors.DialogueConditionsFailed` in `ToyArtEngine.Server`
- Raised by: `ChooseDialogue` whose choice conditions do not hold on the server's Flags (M16 §18.3)
- Fix: Nothing to fix in content: the Flags changed meanwhile; the client closes the dialogue with a toast.

<a id="tae8972"></a>

## TAE8972 Not buildable

- Level: info (Game error `engine.kit.notBuildable`)
- Factory: `EngineGameErrors.NotBuildable` in `ToyArtEngine.Server`
- Raised by: `BuildPlace` of a Prefab not registered with `AddBuildable` (M16 §18.3)
- Fix: Register the Prefab with `builder.AddBuildable(prefab, cost)`.

<a id="tae8973"></a>

## TAE8973 Not removable

- Level: info (Game error `engine.kit.notRemovable`)
- Factory: `EngineGameErrors.NotRemovable` in `ToyArtEngine.Server`
- Raised by: `BuildRemove` of an Entity that Build Mode did not place (no Edit Layer op with `builtBy`; M16 §18.3)
- Fix: Remove only what Build Mode placed.

<a id="tae8974"></a>

## TAE8974 Not the Owner

- Level: info (Game error `engine.kit.notOwner`)
- Factory: `EngineGameErrors.NotOwner` in `ToyArtEngine.Server`
- Raised by: `Defeat` by a Player who does not own the Entity (M16 §18.3)
- Fix: Only the Owner reports a defeat; other clients send `Damage` to the Owner instead.

<a id="tae8975"></a>

## TAE8975 Invalid Flag

- Level: error (thrown by `IWorldFlags.Set`)
- Factory: `ServerErrors.InvalidFlag` in `ToyArtEngine.Server`
- Raised by: `IWorldFlags.Set`/`Add` with a name that fails the Flag name rule, or a 257th Flag in a scope (M16 §18.4)
- Fix: Rename the Flag, or keep at most 256 Flags per scope.

<a id="tae8976"></a>

## TAE8976 Unknown World Transformation

- Level: error (thrown by `Transformations.Start`)
- Factory: `ServerErrors.UnknownWorldTransformation` in `ToyArtEngine.Server`
- Raised by: `IGameRoom.Transformations.Start` with a transformation document that is not in the Project content (M16 §18.4)
- Fix: Check the Asset ID (`transformation.<name>`) and run `deno task assets:import`.

<a id="tae8977"></a>

## TAE8977 Invalid Spawner

- Level: warning (logged; the Spawner is skipped)
- Factory: `ServerErrors.InvalidSpawner` in `ToyArtEngine.Server`
- Raised by: a Level entry with a `spawner` Component the server cannot read (no Prefab, invalid limits; M16 §18.4)
- Fix: Fix the `spawner` Component in the Level (`deno task assets:check`).

<a id="tae8978"></a>

## TAE8978 Engine version mismatch

- Level: `Refused.code` (reason `versionMismatch`, close 1008) and an information log
- Factory: `ServerErrors.EngineVersionMismatch` in `ToyArtEngine.Server`
- Raised by: the realtime handshake when the client's `Hello.engineVersion` (build metadata after `+` removed) differs from the server's; `Refused.serverEngineVersion` carries the server's version, and a protocol mismatch (TAE8902) wins (M17 §4.3)
- Why: client and server of a Game must come from the same engine release ([ADR 0111](adr/0111-the-handshake-requires-the-same-engine-version.md)); old tabs after a deploy are normal.
- Fix: reload the page; deploy client and server together.

<a id="tae9001"></a>

## TAE9001 Container not found

- Level: error (thrown)
- Factory: `engineErrors.containerNotFound` in `@toyart/engine`
- Raised by: `createGame`/`start` container

<a id="tae9002"></a>

## TAE9002 Editor disabled

- Level: error (thrown)
- Factory: `engineErrors.editorDisabled` in `@toyart/engine`
- Raised by: `openEditor()` with `editor: false`

<a id="tae9003"></a>

## TAE9003 Game stopped

- Level: error (thrown)
- Factory: `engineErrors.gameStopped` in `@toyart/engine`
- Raised by: any Game method after `stop()`

<a id="tae9004"></a>

## TAE9004 Invalid URL option

- Level: warn (logged with the code)
- Factory: `engineErrors.invalidUrlOption` in `@toyart/engine`
- Raised by: unparsable `?renderer`, `?seed`, `?log`, `?debug`, `?automation`, `?quality` (not `auto`, `low`, `medium` or `high`), `?style` (not a preset id or `id:weight,...`, or naming a Style Preset that is neither shipped nor in `stylePresets`), `?profile` (not `1`, `marks` or `0`), `?luminanceGuard` (not `1` or `0`); the value is ignored

<a id="tae9005"></a>

## TAE9005 Unknown Entity

- Level: error (thrown)
- Factory: `engineErrors.unknownEntity` in `@toyart/engine`
- Raised by: automation call with an id that is not alive

<a id="tae9006"></a>

## TAE9006 Game already started

- Level: error (thrown)
- Factory: `engineErrors.gameAlreadyStarted` in `@toyart/engine`
- Raised by: a second `start()`

<a id="tae9007"></a>

## TAE9007 Level request replaced (retired)

Retired in M04; see [TAE7309](#tae7309). `LevelControl` moved to `@toyart/world`, which may not
import engine, and codes are never renumbered, so the world code replaces it with the same level
and text.

<a id="tae9008"></a>

## TAE9008 Replay Level mismatch

- Level: error (thrown)
- Factory: `engineErrors.replayLevelMismatch` in `@toyart/engine`
- Raised by: `replayRecording` when `recording.meta.level` names a different Level than
  `options.level` (M02 contract §10.5); for a Level given by Asset ID, right after `start()`, when
  the loaded Level's name and the Asset ID both differ (M20 contract §7.4)

<a id="tae9009"></a>

## TAE9009 Replay of a recording started after Tick 0

- Level: error (thrown)
- Factory: `engineErrors.replayStartsAfterTickZero` in `@toyart/engine`
- Raised by: `replayRecording` when `recording.meta.startTick` is set and not 0: the recording
  was started after Tick 0 (for example through `__toyart.input.startRecording` in a running
  Game), and press stamps, timers and platform phases count absolute Ticks (M02 contract §9.4,
  §10.5)

<a id="tae9010"></a>

## TAE9010 Level request before the Simulation exists (retired)

Retired in M04; see [TAE7310](#tae7310). `LevelControl` moved to `@toyart/world`, which may not
import engine, and codes are never renumbered, so the world code replaces it with the same level
and text.

<a id="tae9011"></a>

## TAE9011 Level and startLevel

- Level: error (thrown)
- Factory: `engineErrors.levelAndStartLevel` in `@toyart/engine`
- Raised by: `createGame` with both `level` and `startLevel`

<a id="tae9012"></a>

## TAE9012 Invalid project

- Level: error (thrown)
- Factory: `engineErrors.invalidProject` in `@toyart/engine`
- Raised by: `defineProject` with an invalid name, startLevel or Level Script name, and the project tools for a toyart.project.ts that exports no or several Project Definitions

<a id="tae9013"></a>

## TAE9013 Invalid settings

- Level: error (thrown, every problem listed)
- Factory: `engineErrors.invalidSettings` in `@toyart/engine`
- Raised by: `settings.update(patch)` with values outside the documented ranges

<a id="tae9014"></a>

## TAE9014 Stored settings rejected

- Level: warn (logged with the code)
- Factory: `engineErrors.storedSettingsRejected` in `@toyart/engine`
- Raised by: loading Local Settings: unparsable text (kept under `<key>.broken`), invalid units (reset to defaults, the others kept) or a newer `formatVersion` (defaults for the session, the key is never overwritten)

<a id="tae9015"></a>

## TAE9015 Settings storage unavailable

- Level: warn (logged once)
- Factory: `engineErrors.settingsStorageUnavailable` in `@toyart/engine`
- Raised by: `localStorage` throwing on read, write or remove (private mode, blocked storage, quota); settings live in memory for the page

<a id="tae9016"></a>

## TAE9016 Unknown Console Command

- Level: error (a `ConsoleResult` with `ok: false`)
- Factory: `engineErrors.unknownConsoleCommand` in `@toyart/engine`
- Raised by: `commands.run(line)` naming no registered command; did-you-mean

<a id="tae9017"></a>

## TAE9017 Invalid console arguments

- Level: error (a `ConsoleResult` with `ok: false`)
- Factory: `engineErrors.invalidConsoleArguments` in `@toyart/engine`
- Raised by: `commands.run(line)` with the wrong argument count or kind; prints the usage line

<a id="tae9018"></a>

## TAE9018 Console Command failed

- Level: error (a `ConsoleResult` with `ok: false`)
- Factory: `engineErrors.consoleCommandFailed` in `@toyart/engine`
- Raised by: a Console Command that threw; the Game keeps running

<a id="tae9019"></a>

## TAE9019 Duplicate Console Command

- Level: error (thrown)
- Factory: `engineErrors.duplicateConsoleCommand` in `@toyart/engine`
- Raised by: `commands.register` of a name that is already registered

<a id="tae9020"></a>

## TAE9020 Stale settings value

- Level: warn (logged with the code)
- Factory: `engineErrors.staleSettingsValue` in `@toyart/engine`
- Raised by: applying Local Settings: an unknown Style Preset in `theme`, an unknown `input.preset`, or a field whose apply failed; that field falls back to its default

<a id="tae9021"></a>

## TAE9021 Critical Data unavailable

- Level: warn (logged once per Level load)
- Factory: `engineErrors.criticalDataUnavailable` in `@toyart/engine`
- Raised by: a Level whose Recipe has critical steps played offline, a `CriticalUnavailable` from
  the server, or no Critical Data within the hold timeout; nothing that needs Critical Data is
  dressed
- Fix: play the Level in a Room of the Game server (`deno task dev`), or fix the server-side error
  the `CriticalUnavailable` names.

<a id="tae9022"></a>

## TAE9022 Ground hold timed out

- Level: warn (the characters are released)
- Factory: `engineErrors.groundHoldTimedOut` in `@toyart/engine`
- Raised by: Player Characters held for `CRITICAL_HOLD_TIMEOUT_MS` (10 s) without the Level's
  Critical Data and colliders
- Fix: check the server's generation log and the connection.

<a id="tae9023"></a>

## TAE9023 Preview needs a Room

- Level: error (`game.critical.preview` rejects)
- Factory: `engineErrors.previewNeedsRoom` in `@toyart/engine`
- Raised by: `game.critical.preview(setting)` without a Room, or while the Room plays another Level
  than the World's current one (the message names the reason)
- Fix: join a Room first (`deno task dev`) and preview the Level the Room plays.

<a id="tae9024"></a>

## TAE9024 Invalid floating origin options

- Level: error (thrown by `createGame`)
- Factory: `engineErrors.invalidFloatingOrigin` in `@toyart/engine`
- Raised by: `createGame({ floatingOrigin })` with a tile that is not a positive multiple of 1024 m, or a threshold that is not positive or below half the tile
- Fix: omit `floatingOrigin` for the defaults (threshold 1000 m, tile 1024 m) or fix the listed value.

<a id="tae9025"></a>

## TAE9025 Open World needs a Room

- Level: warn (logged once)
- Factory: `engineErrors.openWorldNeedsRoom` in `@toyart/engine`
- Raised by: an Open World Level played offline: only the home Chunk is built, nothing streams
- Fix: run the Game through the Game server (`deno task dev`) so it joins the Level's Room.

<a id="tae9026"></a>

## TAE9026 Teleport outside the Game World bounds

- Level: error (thrown)
- Factory: `engineErrors.teleportOutOfBounds` in `@toyart/engine`
- Raised by: `game.openWorld.teleport(position)` outside `settings.openWorld.bounds`
- Fix: teleport inside the bounds (`game.openWorld.bounds`, in Chunks of 64 m).

<a id="tae9027"></a>

## TAE9027 Chunk stalled

- Level: warn (once per Chunk)
- Factory: `engineErrors.chunkStalled` in `@toyart/engine`
- Raised by: the Open World hold System when owned Entities are held at the border of a Chunk without colliders for more than 10 s
- Fix: check the connection and the server log for the Chunk (generation failures, TAE8959); `game.openWorld.chunk(key)` shows its data state.

<a id="tae9028"></a>

## TAE9028 impactSound without impact events

- Level: warn (once per Entity)
- Factory: `engineErrors.impactSoundWithoutEvents` in `@toyart/engine`
- Raised by: the engine's audio glue (`engine.audioImpacts`, M14 §12) when an Entity has an `impactSound` Component but its `collider.impactThreshold` is 0, so physics never emits `contactImpact` for it (audio never changes physics Components)
- Fix: set `collider.impactThreshold` above 0 (1 N suits small toys), or remove the `impactSound` Component.

<a id="tae9029"></a>

## TAE9029 No Player Character Prefab

- Level: error (logged once per join by `engine.localPlayerSpawns`, never thrown; the joined slot stays without a Character)
- Factory: `engineErrors.noPlayerCharacterPrefab` in `@toyart/engine`
- Raised by: the local co-op spawns (M20 §9.2) when a Local Player joins and neither `localPlayers.prefab`, the Project's `multiplayer.playerPrefab` nor the Prefab of slot 0's Character (`prefabInstance.prefab`) names a Player Character Prefab, and the Level has no Character with that `playerInput.slot`
- Fix: set `createGame({ localPlayers: { prefab: "prefab.player" } })` (or `multiplayer.playerPrefab`), or author a Character with `playerInput.slot` for every slot in the Level.

<a id="tae9030"></a>

## TAE9030 Invalid local co-op option

- Level: error (thrown by `createGame`)
- Factory: `engineErrors.invalidLocalCoopOption` in `@toyart/engine`
- Raised by: `createGame({ localPlayers })` or `defineProject({ localPlayers })` (merged per field, `createGame` wins) with `max` outside the integers 1–4, a `joining`, `keyboardSplit`, `arrows` or `badges` that is not a boolean, a `deviceLost` other than `"pausePlayer"` or `"pauseGame"`, or a `prefab` that is not a non-empty string (M20 §12.1)
- Fix: fix the listed field, or omit it for its default (`max` 1, `joining` true, `keyboardSplit` true, `deviceLost` `"pausePlayer"`, `arrows` and `badges` true).

<a id="tae9031"></a>

## TAE9031 Invalid kit option

- Level: error (thrown by `createKitPlugin` and the `kitPlugins` factories)
- Factory: `kitErrors.invalidKitOption` in `@toyart/engine/kit`
- Raised by: an unknown name in `features`, a negative or non-finite `hitStopMs` or `respawn.*`, or `interaction.maxPrompts` outside the integers 1–4 (M16 §3.1)
- Fix: Fix the listed option, or omit it for its default (every feature, `hitStopMs` 60, respawn 0.25 / 0.15 / 0.25 s, `maxPrompts` 4).

<a id="tae9032"></a>

## TAE9032 Invalid kit Component data

- Level: error (logged once per Entity, which the kit then skips; thrown by `spawnDecal`)
- Factory: `kitErrors.invalidKitComponent` in `@toyart/engine/kit`
- Raised by: a kit Component that passes its schema but cannot work: a `spawner` without points and with a zero area, or `spawnDecal` with a zero or non-finite normal (M16 §11, §16)
- Fix: Fix the Component in the Level or Prefab.

<a id="tae9033"></a>

## TAE9033 Unknown Signal source

- Level: warn (logged once per name)
- Factory: `kitErrors.unknownSignalSource` in `@toyart/engine/kit`
- Raised by: a `signalMover` or an offline `spawner` naming a Signal that no `signalSwitch`, `pressurePlate`, `signalTimer`, `signalGate` or `signals.set` drove since it was first seen (M16 §7, §11); without the signals feature every named Signal warns, because nothing can drive it.
- Fix: Check the spelling, or add a source for the Signal.

<a id="tae9034"></a>

## TAE9034 NPC state unknown

- Level: error (logged once per Entity; the NPC stays idle)
- Factory: `kitErrors.unknownNpcState` in `@toyart/engine/kit`
- Raised by: `npcBrain.initial` or a transition's `to` naming no state of `npcBrain.states` (M16 §9)
- Fix: Add the state or fix the name.

<a id="tae9035"></a>

## TAE9035 Damage to an Entity without health

- Level: warn (logged once per target Entity; `applyDamage` returns `"ignored"`)
- Factory: `kitErrors.damageWithoutHealth` in `@toyart/engine/kit`
- Raised by: `applyDamage` on an Entity without a `health` Component (M16 §8)
- Fix: Add `health` to the target, or skip the call.

<a id="tae9036"></a>

## TAE9036 Kit Component not replicated

- Level: warn (logged once per name)
- Factory: `kitErrors.kitComponentNotReplicated` in `@toyart/engine/kit`
- Raised by: reserved for an online Game with the kit installed whose `multiplayer.replicate` lacks a name of `KIT_REPLICATED_COMPONENTS` (M16 §3.1). M16 defines the entry but does not check yet, so list the names yourself.
- Fix: Add `health`, `signalSwitch` and `npcBrain` to the Project's `multiplayer.replicate`.

<a id="tae9037"></a>

## TAE9037 Flags are server-owned online

- Level: error (thrown)
- Factory: `kitErrors.flagsServerOwned` in `@toyart/engine/kit`
- Raised by: `flags.set` while in a Room: online, Flags are tracked by the server (M16 §3.4, ADR 0104)
- Fix: Change Flags through a Game Action whose Rule Handler writes `IGameRoom.Flags`, or through a dialogue effect.

<a id="tae9038"></a>

## TAE9038 Invalid Flag or Signal name

- Level: error (thrown)
- Factory: `kitErrors.invalidFlagName` in `@toyart/engine/kit`
- Raised by: a Flag or Signal name that fails `FLAG_NAME_PATTERN` (camelCase segments joined by dots, at most 64 characters; M16 §3.4, §7)
- Fix: Rename it, for example `metGardener` or `garden.gateOpen`.

<a id="tae9039"></a>

## TAE9039 Invalid dialogue

- Level: error (import problem; thrown on load)
- Factory: `kitErrors.invalidDialogue` in `@toyart/engine/kit`
- Raised by: a `dialogue` document that fails validation (ids, `next` references, limits of 64 nodes, 6 choices, 8 conditions and 8 effects); the message names the path (M16 §13.1). `startDialogue` and `DialogueSession.choose` reject with it too: the Game is not linked, the document fails to load, or the choice is not open at the current node.
- Fix: Fix the document at the listed path; `deno task assets:check` lists every problem.

<a id="tae9040"></a>

## TAE9040 Invalid World Transformation

- Level: error (import problem; thrown on load)
- Factory: `kitErrors.invalidTransformation` in `@toyart/engine/kit`
- Raised by: a `worldTransformation` document that fails validation (missing Flag, more than 16 stages, decreasing `atS`, more than 8 particle bursts or 32 patches; M16 §15.1)
- Fix: Fix the document at the listed path (`deno task assets:check`).

<a id="tae9041"></a>

## TAE9041 Transformation play online

- Level: error (the promise rejects)
- Factory: `kitErrors.transformationPlayOnline` in `@toyart/engine/kit`
- Raised by: `transformations.play` while in a Room: online, World Transformation Events start on the server clock (M16 §15.2, ADR 0108)
- Fix: Start it from a Rule Handler with `IGameRoom.Transformations.Start(id)`.

<a id="tae9042"></a>

## TAE9042 Test World lookup failed

- Level: error (thrown)
- Factory: `kitErrors.testWorldLookupFailed` in `@toyart/engine/kit`
- Raised by: `TestWorld.player(slot)` without a Player Character for the slot, `TestWorld.entity(stableId)` without an Entity of that Stable ID, or `press`/`hold`/`axis` for a slot that has not joined (M16 §19.1)
- Fix: Check the Level (a Character with `playerInput` for the slot, the Stable ID spelling) and `localPlayers`.

<a id="tae9043"></a>

## TAE9043 Build Mode unavailable

- Level: error (thrown)
- Factory: `kitErrors.buildModeUnavailable` in `@toyart/engine/kit`
- Raised by: `createBuildMode` without a palette entry, or with an entry whose Kit Set, piece or Prefab is unknown (M16 §14)
- Fix: Pass a palette and check each entry.

<a id="tae9044"></a>

## TAE9044 Default Screen replaced wrongly

- Level: error (thrown)
- Factory: `kitErrors.defaultScreenReplacedWrongly` in `@toyart/engine/kit`
- Raised by: `installDefaultScreens({ replace })` with an entry whose Screen name differs from its key (M16 §17.1)
- Fix: Define the replacement with the key as its name, for example `defineScreen({ name: "engine.menu.pause", ... })`.

<a id="tae9045"></a>

## TAE9045 Fullscreen not available

- Level: warn (logged; the call resolves false)
- Factory: `platformErrors.fullscreenUnavailable` in `@toyart/engine`
- Raised by: `game.platform.fullscreen.request()` (CORE-17, M18 §6) when the browser has no
  fullscreen support or refused the request (outside a user gesture)
- Fix: call it from a click or key handler, and hide the option when
  `game.platform.capabilities.fullscreen` is false.

<a id="tae9046"></a>

## TAE9046 Orientation lock refused

- Level: info (logged with the code; the catalog entry has level warn; the call resolves false)
- Factory: `platformErrors.orientationLockRefused` in `@toyart/engine`
- Raised by: `game.platform.orientation.lock()` (M18 §6) when the browser refuses the lock (most
  mobile browsers lock only in fullscreen, desktop browsers usually not at all)
- Fix: none needed; the Game keeps the current orientation.

<a id="tae9047"></a>

## TAE9047 Invalid frame rate cap

- Level: error (thrown)
- Factory: `frameRateErrors.invalidFrameRateCap` in `@toyart/engine`
- Raised by: `createGame({ frameRateCap })` or `game.frameRate.cap = value` (REN-31, M18 §7) with a
  value other than `"auto"`, `"display"`, `"60"` or `"30"`
- Fix: pass one of the four strings, or omit the option for `"auto"`.

<a id="tae9048"></a>

## TAE9048 Invalid target assist options

- Level: error (thrown, every problem listed at once)
- Factory: `targetAssistErrors.invalidTargetAssistOptions` in `@toyart/engine`
- Raised by: `createGame({ targetAssist })` or `game.targetAssist.configure()` (INP-16, M18 §12.6)
  with `stickyAim.radiusPx` not > 0, `stickyAim.slowdown` outside 0..1, `autoFace.rangeM` not > 0 or
  `autoFace.actions` not a list of Action names
- Fix: fix the listed option, or omit it for its default.

<a id="tae9049"></a>

## TAE9049 Game speed is offline only

- Level: info (logged with the code; the catalog entry has level warn)
- Factory: `gameSpeedErrors.gameSpeedOfflineOnly` in `@toyart/engine`
- Raised by: the settings applier when `accessibility.gameSpeed` changes while the Game is in a
  Room (A11Y-07, M18 §13.6, I3); the value is stored and applies when the Game is offline again
- Fix: none needed.

<a id="tae9050"></a>

## TAE9050 Memory budget exceeded

- Level: warn (logged once per kind)
- Factory: `platformErrors.memoryBudgetExceeded` in `@toyart/engine`
- Raised by: the memory budget check (PERF-02, M18 §4.1) when `performance.memory.usedJSHeapSize`
  (where the browser has it) exceeds the heap budget of the device class (512 MB on desktop and mobile) or the Asset registry's texture bytes exceed the texture budget (1024 MB / 256 MB); the
  class is `mobile` when `platform.capabilities.coarsePointer` is true
- Fix: unload Assets you no longer need, prefer KTX2 and smaller textures, stream fewer Chunks, and
  look for growing collections (`__toyart.perf()` reports `heapMb` and `textureMb`).

<a id="tae9051"></a>

## TAE9051 Engine did not settle

- Level: error (thrown)
- Factory: `settleErrors.notSettled` (`packages/engine/src/work/settle_errors.ts`)
- Raised by: `TestWorld.settle()` (`@toyart/engine/testing`) and the e2e helper `settlePage()`
  when the Work Queues are not idle for two quiet Frames before the timeout (QA-24, M24 §3.5,
  §3.6); the message lists the pending queues
- Fix: fix the work that never finishes; raise `timeoutMs` only for a known slow cold path.

<a id="tae9052"></a>

## TAE9052 Work landed during a measurement

- Level: error (thrown)
- Factory: `settleErrors.workDuringMeasurement` (`packages/engine/src/work/settle_errors.ts`)
- Raised by: the e2e helpers `measureUnchanged()` and `measureSettled()` when a Work Queue's
  `completed` count changed, or its `pending` count was not 0, between the snapshots before and
  after a measurement (QA-24, M24 §3.5); the message names those queues
- Fix: find what started the work during the measurement and make it finish before settle
  resolves; the measured state was not final.

<a id="tae9053"></a>

## TAE9053 Portrait of an Entity without a Toy Figure

- Level: error (thrown)
- Factory: `figureErrors.portraitWithoutFigure` (`packages/engine/src/figures/figure_errors.ts`)
- Raised by: `game.figures.portrait(entity)` (UI-24, M22 §15.2) for an Entity without a
  `toyFigure` Component
- Fix: pass the Entity that carries the `toyFigure` Component, or give the dialogue speaker a
  portrait image instead.

<a id="tae9401"></a>

## TAE9401 UI selector failed

- Level: warn (logged once per Bound)
- Factory: `uiErrors.uiSelectorFailed` in `@toyart/ui`
- Raised by: a Bound Value selector that threw or changed the World during `ui.flush`; the last value stays

<a id="tae9402"></a>

## TAE9402 Invalid Screen name

- Level: error (thrown)
- Factory: `uiErrors.invalidScreenName` in `@toyart/ui`
- Raised by: `defineScreen` / `ui.screens.push` with a name that is not camelCase with at most one dotted prefix

<a id="tae9403"></a>

## TAE9403 UI needs a document

- Level: error (thrown)
- Factory: `uiErrors.uiNeedsDocument` in `@toyart/ui`
- Raised by: a widget factory or `mountPreact` in a headless Game without `ui: { document }` (Screens stay queued instead)

<a id="tae9404"></a>

## TAE9404 Unknown Overlay Slot

- Level: error (thrown)
- Factory: `uiErrors.unknownOverlaySlot` in `@toyart/ui`
- Raised by: `ui.mount` with a name that is not one of the eleven Overlay Slots

<a id="tae9405"></a>

## TAE9405 Invalid UI arguments

- Level: error (thrown, every problem listed)
- Factory: `uiErrors.invalidUiArguments` in `@toyart/ui`
- Raised by: inconsistent options: both or neither of `text`/`key`, 0 or 4 dialog actions, only danger actions without `cancelId`, an anchor with neither or both of `entity`/`position`, a Choice Stepper with fewer than 2 or more than 32 choices, a negative duration

<a id="tae9406"></a>

## TAE9406 Screen mount failed

- Level: error (logged with the cause)
- Factory: `uiErrors.screenMountFailed` in `@toyart/ui`
- Raised by: a Screen's `mount` that threw; the Screen is removed and its Binding Context and Tick Hold are released

<a id="tae9407"></a>

## TAE9407 Empty focus group

- Level: warn (once per group)
- Factory: `uiErrors.emptyFocusGroup` in `@toyart/ui`
- Raised by: a focus group without focusable items

<a id="tae9408"></a>

## TAE9408 Screen change inside Tick

- Level: error (thrown)
- Factory: `uiErrors.screenChangeInsideTick` in `@toyart/ui`
- Raised by: `ui.screens.push/pop/replace/clear`, a Screen `close`, `ui.dialog` or `ui.confirm` inside a Tick phase

<a id="tae9409"></a>

## TAE9409 Missing UI provider

- Level: error (thrown)
- Factory: `uiErrors.missingUiProvider` in `@toyart/ui`
- Raised by: `useUi()` or `useBound()` in a Preact component outside `UiProvider`

<a id="tae9410"></a>

## TAE9410 Invalid control options

- Level: error (thrown)
- Factory: `controlErrors.invalidControlOptions` in `@toyart/ui`
- Raised by: `sliderControl` with `min` ≥ `max` or `step` ≤ 0, `tabStrip` with fewer than 2 tabs, or `menuList` without items (M16 §17.2)
- Fix: Fix the listed option.

<a id="tae9501"></a>

## TAE9501 Invalid message

- Level: error (thrown; a document problem in String Tables)
- Factory: `uiErrors.invalidMessage` in `@toyart/ui`
- Raised by: `compileMessage` and String Table validation: unbalanced braces, a missing `other`, `offset:`, an unknown argument type

<a id="tae9502"></a>

## TAE9502 Missing string

- Level: warn (once per key and locale)
- Factory: `uiErrors.missingString` in `@toyart/ui`
- Raised by: `localization.t(key)` with a key no table of the locale chain has; the key is shown

<a id="tae9503"></a>

## TAE9503 Unknown locale

- Level: warn (logged with the code)
- Factory: `uiErrors.unknownLocale` in `@toyart/ui`
- Raised by: `localization.setLocale(locale)` without a loaded table for it; resolved by fallback

<a id="tae9504"></a>

## TAE9504 String Table mismatch

- Level: error (raised by `assets:check` and app tests, every problem listed)
- Factory: `uiErrors.stringTableMismatch` in `@toyart/ui`
- Raised by: a locale's message using other argument names or kinds than the default locale's

<a id="tae9505"></a>

## TAE9505 Missing message argument

- Level: warn (once per key and argument)
- Factory: `uiErrors.missingMessageArgument` in `@toyart/ui`
- Raised by: formatting a message without one of its arguments; rendered as `{name}`

<a id="tae9506"></a>

## TAE9506 Unbound Glyph

- Level: warn (once per target and device)
- Factory: `uiErrors.unboundGlyph` in `@toyart/ui`
- Raised by: `<toy-glyph action>` on the keyboardMouse or gamepad device for a target without a Binding there; shows `?` (on touch the Glyph hides silently)

<a id="tae9507"></a>

## TAE9507 Glyph outside Overlay

- Level: warn (once per element)
- Factory: `uiErrors.glyphOutsideOverlay` in `@toyart/ui`
- Raised by: a `<toy-glyph>` that is not inside a Game's Overlay and has no `resolveUi` answer

<a id="tae9508"></a>

## TAE9508 Invalid static arguments

- Level: warn (once per element)
- Factory: `uiErrors.invalidStaticArguments` in `@toyart/ui`
- Raised by: an element whose `data-toy-args` is not a JSON object of strings and numbers

<a id="tae9601"></a>

## TAE9601 Editor role required

- Level: error (`game.editor.open()` rejects; logged once, the Game stays in Play Mode)
- Factory: `editorGateErrors.editorRoleRequired` (engine internal, `packages/engine/src/editor/editor_gate_errors.ts`)
- Raised by: `game.editor.open()` and F1 with the policy `"ship"` in a production build
- What: the signed-in Account (or no Account) lacks the `editor` or `admin` role.
- Why: a shipped editor is for trusted Accounts only (EDT-14); the server also checks every write
  (`ProjectEditor`), so the role check in the client only hides the editor.
- Fix: sign in with an Account that has the `editor` or `admin` role, or give the Account the role
  on the server. A Game that should never ship the editor uses the default policy `"dev"`.

<a id="tae9602"></a>

## TAE9602 Save conflict

- Level: warn (logged; the conflict dialog opens)
- Factory: `editorErrors.saveConflict` in `@toyart/editor`
- Raised by: Save (Ctrl+S) when the server answers 409: the document changed since the editor
  loaded it
- What: the message names the document id, the revision the editor loaded and the current one.
- Why: saves send the loaded revision (`If-Match`), so nobody overwrites a change they have not
  seen ([ADR 0066](adr/0066-editor-saves-with-client-side-merge-and-drafts.md)).
- Fix: in the conflict dialog, choose Merge (three-way, by entry and Component path; overlapping
  changes are listed with "keep mine" / "take theirs"), Overwrite (your version wins) or Cancel
  (nothing changes; the Level stays unsaved).

<a id="tae9603"></a>

## TAE9603 Save failed

- Level: error (logged; shown as a Toast)
- Factory: `editorErrors.saveFailed` in `@toyart/editor`
- Raised by: Save, Prefab save, Style Preset save and Level management for any error other than a
  conflict
- What: the message names the document id and wraps the cause, such as TAE8002 (the server's
  problem answer) or TAE7311 (data a document cannot express).
- Why: nothing was written; the Edit State and its unsaved edits are unchanged, and the Draft
  keeps them.
- Fix: read the wrapped code's entry in this file, fix the cause (sign in again, fix the field
  the problem names, start the Game server) and save again.

<a id="tae9604"></a>

## TAE9604 Duplicate editor extension or panel

- Level: error (thrown when the editor first opens)
- Factory: `editorErrors.duplicateExtensionName` in `@toyart/editor`
- Raised by: loading the Project's Editor Extensions when an extension, panel, tool, Gizmo or
  field editor name is used twice, or reuses a built-in panel name (`hierarchy`, `inspector`,
  `assets`, `problems`, `style`, `physics`, `levelSettings`, `levels`, `layers`)
- What: the message names the duplicate and both owners.
- Why: names address panels, layouts and DOM attributes (`data-editor-panel`); a duplicate would
  silently hide one of them.
- Fix: rename one of them (names are camelCase and unique per kind).

<a id="tae9605"></a>

## TAE9605 Editor command failed

- Level: error (logged; shown as a Toast)
- Factory: `editorErrors.commandFailed` in `@toyart/editor`
- Raised by: the command stack when an Editor Command's `do` or `undo` throws (a built-in command
  or one from an Editor Extension)
- What: the message names the command's label and wraps the thrown error.
- Why: the undo history must stay exact, so the stack is left unchanged and the World is
  restored to the state before the command.
- Fix: read the wrapped error. In an extension's command, capture the replaced state in `do` (not
  at creation) and address Entities by Stable ID.

<a id="tae9606"></a>

## TAE9606 No Game server or document

- Level: warn (the control is disabled and shows this code)
- Factory: `editorErrors.noServerOrDocument` in `@toyart/editor`
- Raised by: Save, Level management and Asset upload when the Game runs without a Game server
  (`game.net === null`, for example `deno task dev:vite`), or Save for a Level defined in code
  instead of a Level document
- What: the message says which of the two is missing.
- Why: the editor writes only through the Game server's documents and assets API; Vite never
  writes files.
- Fix: run the Game with its server (`dotnet run --project Server` in a Game, `deno task dev` in
  the engine repo), and author the Level as a document in the Content Folder.

<a id="tae9607"></a>

## TAE9607 Field removed by hot reload

- Level: warning (Problems panel)
- Factory: `editorErrors.fieldRemovedByHotReload` in `@toyart/editor`
- Raised by: the Problems panel after Behavior hot reload (EDT-26) when Component data still holds
  a field the reloaded schema no longer has
- What: the problem names the Entity (Stable ID), the Component and the field.
- Why: hot reload keeps removed fields in the data so nothing is lost by accident; the next save
  drops them, because a document only stores known fields.
- Fix: save to drop the field, or restore it in the Component's schema if the removal was a
  mistake.

<a id="tae9608"></a>

## TAE9608 Upload failed

- Level: error (logged; shown in the asset browser)
- Factory: `editorErrors.uploadFailed` in `@toyart/editor`
- Raised by: dropping files on the asset browser or the viewport when the server rejects the
  upload
- What: the message names the file and wraps the server's TAE88xx code (for example an
  unsupported media type or a file that is too large).
- Why: the server validates every upload (type sniffing, size limits) before storing it.
- Fix: read the wrapped code's entry in this file; convert or shrink the file and drop it again.

<a id="tae9609"></a>

## TAE9609 Default spawn point missing

- Level: error (Problems panel)
- Factory: `editorErrors.defaultSpawnPointMissing` in `@toyart/editor`
- Raised by: the Problems panel when no `spawnPoint` Entity is named like the Level's
  `settings.spawnPoint` (default `"default"`)
- What: the problem names the expected spawn point name.
- Why: loading the Level without a spawn point name uses that one; without it, Entities with
  `atSpawnPoint` stay where they are authored.
- Fix: add a spawn point with that name, rename an existing one, or change the default spawn
  point in the Level settings panel.

<a id="tae9610"></a>

## TAE9610 Spawn point out of bounds

- Level: warning (Problems panel)
- Factory: `editorErrors.spawnPointOutOfBounds` in `@toyart/editor`
- Raised by: the Problems panel when a spawn point lies below the Level's `killPlaneY` or outside
  its `bounds`
- What: the problem names the spawn point and the limit it breaks.
- Why: an Entity placed there falls out of the Level at once and is placed back at the same spawn
  point, again and again.
- Fix: move the spawn point inside the bounds and above the kill plane, or adjust them in the
  Level settings panel.

<a id="tae9611"></a>

## TAE9611 Editor not in this build

- Level: error (`game.editor.open()` rejects)
- Factory: `editorGateErrors.editorNotInBuild` (engine internal, `packages/engine/src/editor/editor_gate_errors.ts`)
- Raised by: `game.editor.open()` (and F1) with the policy `"ship"` in a production build made
  without the build opt-in
- What: the policy allows the editor, but the build contains no editor code.
- Why: production builds contain the editor only when built with `toyartVite({ editor: true })`
  (PERF-09, [ADR 0065](adr/0065-editor-ships-as-ts-source-behind-a-build-opt-in.md)).
- Fix: build with `toyartVite({ editor: true })` in `vite.config.ts`, or use the policy `"dev"`
  if the shipped Game should not contain the editor.

<a id="tae9612"></a>

## TAE9612 Critical catalog unavailable

- Level: warn (shown in the Generation section; critical rows are read-only)
- Factory: `editorErrors.criticalCatalogUnavailable` in `@toyart/editor`
- Raised by: the Level settings' Generation section when `GET /api/critical-generators` fails or
  no Game server is reachable
- Fix: run the editor through the Game server (`deno task dev`) and sign in.

<a id="tae9613"></a>

## TAE9613 Terrain editing unavailable

- Level: warn (shown once in the Terrain panel)
- Factory: `editorErrors.terrainEditingUnavailable` in `@toyart/editor`
- Raised by: the Terrain brush without a Room, or with no generated terrain under the cursor
- Fix: run the Game through the Game server (`deno task dev`), join the Level's Room and point the brush at generated terrain.

<a id="tae9614"></a>

## TAE9614 World Map needs an Open World

- Level: warn (information shown in the World Map panel)
- Factory: `editorErrors.worldMapNeedsOpenWorld` in `@toyart/editor`
- Raised by: the World Map panel outside an Open World Room
- Fix: open an Open World Level (`settings.openWorld`) through the Game server (`deno task dev`).

<a id="tae9615"></a>

## TAE9615 Invalid Workspace State

- Level: warn (logged; the default layouts are restored)
- Factory: `editorErrors.invalidWorkspaceState` in `@toyart/editor`
- Raised by: the editor workspace (EDT-28, M22 §7) when the stored Workspace State in
  `localStorage["toyart.<project>.editor.workspace"]` does not parse, validate or migrate; the
  message names the path and the problem
- Fix: nothing to do: arrange the panels again. Report it if a layout saved by this editor version
  does not load.

<a id="tae9616"></a>

## TAE9616 Invalid Workspace Layout

- Level: error (logged; the layout is skipped)
- Factory: `editorErrors.invalidWorkspaceLayout` in `@toyart/editor`
- Raised by: the editor workspace (EDT-28, M22 §7) for an `EditorExtension.workspaceLayouts` entry
  that names an unknown panel or dock, or whose name clashes with a built-in or another
  Extension's layout
- Fix: rename the layout or fix its docks and tab groups so they name only registered panels.

<a id="tae9701"></a>

## TAE9701 Deno not found

- Level: error (the build stops)
- Raised by: the `ToyArtCheckPrerequisites` MSBuild target of `ToyArtEngine.Client` (`dotnet build`, `dotnet publish` of a Game) when `deno --version` fails; the factory `toolchainErrors.denoNotFound` in `tools/toolchain/toolchain_errors.ts` carries the same text
- What: `deno` (or the command in `ToyArtDenoCommand`) was not found on PATH.
- Why: a Game's client is synced and built with Deno (DEV-21), so the build checks for it before Client Sync.
- Fix: install Deno at the minimum version or newer (<https://docs.deno.com/runtime/getting_started/installation/>), open a new terminal, and build again. `deno task doctor` in `client/` checks both tools. A server-only build can set `<ToyArtCheckPrerequisites>false</ToyArtCheckPrerequisites>` and `<ToyArtClientSync>false</ToyArtClientSync>`.

<a id="tae9702"></a>

## TAE9702 Deno too old

- Level: error (the build stops; the doctor exits 1)
- Factory: `toolchainErrors.denoTooOld` in `tools/toolchain/toolchain_errors.ts`
- Raised by: the `ToyArtCheckPrerequisites` MSBuild target and `deno task doctor` when the installed Deno is older than `ToyArtMinimumDenoVersion` (`MINIMUM_DENO_VERSION`)
- What: the message names the found and the minimum version.
- Why: the engine's TypeScript and tasks rely on features of the minimum Deno version.
- Fix: run `deno upgrade` (or reinstall Deno from the install page) and build again.

<a id="tae9703"></a>

## TAE9703 .NET SDK missing or old

- Level: error (the doctor exits 1)
- Factory: `toolchainErrors.dotnetSdkMissing` in `tools/toolchain/toolchain_errors.ts`
- Raised by: `deno task doctor` when `dotnet --list-sdks` fails or lists no SDK at `MINIMUM_DOTNET_SDK_VERSION` or newer
- What: the message lists the found SDKs and the minimum version.
- Why: the Game server builds with the .NET SDK pinned in `global.json`.
- Fix: install the .NET SDK at the minimum version or newer (<https://dotnet.microsoft.com/download>).

<a id="tae9704"></a>

## TAE9704 Client folder not found

- Level: error (the build stops)
- Raised by: the `ToyArtClientSync` MSBuild target when `$(ToyArtClientDirectory)deno.json` does not exist; the factory `toolchainErrors.clientFolderNotFound` carries the same text
- What: the message names the resolved client folder.
- Why: Client Sync copies the engine into the Game's client folder and rewrites its `deno.json`.
- Fix: keep the client in `../client/` next to the `Server/` folder, or set `<ToyArtClientDirectory>path/to/client/</ToyArtClientDirectory>` in the server `.csproj`.

<a id="tae9705"></a>

## TAE9705 Client Sync failed

- Level: error (the build stops)
- Factory: `toolchainErrors.clientSyncFailed` in `tools/toolchain/toolchain_errors.ts`
- Raised by: the Client Sync script (`<package>/tools/client_sync.ts`) and the `ToyArtClientSync` MSBuild target when the script exits non-zero
- What: the step that failed (read `deno.json`, copy the engine, write `deno.json` or the Engine Stamp) and the cause; a `deno.json` syntax error names its line and column.
- Why: the Engine Stamp is written last, so a failed sync is retried by the next build.
- Fix: fix the cause (the `deno.json` syntax, a file locked by an editor, a full disk) and build again.

<a id="tae9706"></a>

## TAE9706 Client build failed

- Level: error (the publish stops)
- Raised by: the `ToyArtBuildClient` MSBuild target (`dotnet publish`) when `deno task build` exits non-zero; the factory `toolchainErrors.clientBuildFailed` carries the same text
- What: the message names the command and the client folder.
- Why: a published Game embeds its built client, so the client build must succeed.
- Fix: run `deno task build` in `client/` to see the error.

<a id="tae9707"></a>

## TAE9707 Built client missing

- Level: error (the publish stops)
- Raised by: the `ToyArtBuildClient` and `ToyArtEmbedClient` MSBuild targets while publishing when `$(ToyArtClientDist)index.html` does not exist; the factory `toolchainErrors.builtClientMissing` carries the same text
- What: the message names the expected `index.html` path.
- Why: a published Game serves its embedded client; without `index.html` it has none.
- Fix: run `deno task build` in `client/`, or point `build.outDir` in `vite.config.ts` (or `ToyArtClientDist`) at the same folder.

<a id="tae9708"></a>

## TAE9708 Invalid `--clients` value

- Level: error (`deno task dev` exits 1 before starting the DevHost)
- Raised by: `deno task dev --clients N` (`tools/dev/dev.ts`) when `N` is not a whole number from 1
  to 8
- What: the message names the value given.
- Why: each client is a browser tab with its own guest Account in one Room, and a Room holds at most
  8 Players by default (DEV-22).
- Fix: pass a number from 1 to 8, for example `deno task dev --clients 2`.

<a id="tae9709"></a>

## TAE9709 Invalid `--level` value

- Level: error (`deno task dev` exits 1 before starting the DevHost)
- Raised by: `deno task dev --level X` (`tools/dev/dev.ts`) when `X` is missing, not a Level name
  (letters and digits, starting with a letter) and not a `level.*` Asset ID
- What: the message names the value given.
- Why: the client tabs open `?level=<value>` in the sandbox, which knows Levels by name or by Asset
  ID (M13 §17).
- Fix: pass a sandbox Level name or Asset ID, for example
  `deno task dev --clients 2 --level openWorld`.

<a id="tae9710"></a>

## TAE9710 Unknown template

- Level: error (`deno task template:smoke` exits 1)
- Raised by: `deno task template:smoke --template X` when `X` is not `toyart-game`, `toyart-sidescroller`, `toyart-topdown` or `toyart-openworld` (M16 §20.3)
- Fix: Pass one of the four short names (default `toyart-game`).

<a id="tae9711"></a>

## TAE9711 Release tag does not match VersionPrefix

- Level: error (`tools/release/release_version.ts` exits 1)
- Raised by: a release tag `vX.Y.Z[-pre]` whose `X.Y.Z` is not `<VersionPrefix>` in `Directory.Build.props`, or that is not SemVer 2.0 without build metadata (M17 §12.2)
- Fix: tag `v<VersionPrefix>` (optionally with a pre-release suffix such as `-preview.1`), or bump `VersionPrefix` first and tag that commit.

<a id="tae9712"></a>

## TAE9712 No changelog section for the version

- Level: error (`tools/release/changelog.ts --notes <v>` exits 1)
- Raised by: a release whose version has no `## [X.Y.Z] - YYYY-MM-DD` section in `CHANGELOG.md` (M17 §12.2, §13)
- Fix: move the entries under `[Unreleased]` into a section for the version before tagging.

<a id="tae9713"></a>

## TAE9713 Breaking changes without an upgrade page

- Level: error (`deno task release:check` exits 1)
- Raised by: a `CHANGELOG.md` section with `### Breaking` that does not link `docs/upgrading/X.Y.Z.md`, or links a page that does not exist (M17 §12.2, §13)
- Fix: write the upgrade page (template in `docs/upgrading/README.md`) and link it from the section.

<a id="tae9714"></a>

## TAE9714 Package set is not lockstep

- Level: error (`tools/release/check_packages.ts` exits 1)
- Raised by: a package folder that does not hold exactly `ToyArtEngine.Server`, `.Protocol`, `.Client`, `.Templates` and `.Testing`, each once, with one version (equal to `--version` when given), a README and the MIT license expression; every problem is listed (M17 §12.1)
- Fix: pack every project from one commit with one version (`dotnet pack -c Release -o artifacts/packages`).

<a id="tae9715"></a>

## TAE9715 Docker image over the size limit

- Level: error (`deno task template:smoke --mode docker` exits 1)
- Raised by: a generated Game's Docker image larger than 100,000,000 bytes; the message has the measured size (M17 §14.3)
- Fix: check the Dockerfile's runtime stage and `.dockerignore`: copy only the published server (no `*.dbg`, `*.pdb`, SDK or client sources).

<a id="tae9716"></a>

## TAE9716 Docker not found

- Level: error (`deno task template:smoke --mode docker` exits 1)
- Raised by: the docker mode without a `docker` command or a running Docker engine (M17 §14.3)
- Fix: install Docker and start its engine, or run another mode such as `--mode run`.

<a id="tae9717"></a>

## TAE9717 Benchmark over budget

- Level: error (`deno task bench:check` exits 1)
- Raised by: a benchmark whose calibrated ratio exceeds its baseline by more than the regression
  tolerance (10 %) in the run and in the confirmation rerun, or a server bench over its absolute
  PERF-04 limit (`server/room.openWorld.tick64` ≤ 10 ms, `server/critical.chunk` ≤ 20 ms) (M18 §15.1,
  ADR 0117)
- Fix: profile and fix the regression; when the change is intended, accept the CI `bench-results`
  artifact with `deno task bench:accept`.

<a id="tae9718"></a>

## TAE9718 Bundle over budget

- Level: error (`deno task perf:check` exits 1)
- Raised by: an app's `eager`, `core` or `total` gzip size more than 10 % above its accepted
  baseline, or a `core` size above `limits.load.coreGzipBytes` (1.5 MB, PERF-03) (M18 §15.3)
- Fix: move the new code behind `import()` or drop the dependency; when the growth is intended,
  accept the sizes with `deno task perf:accept`.

<a id="tae9719"></a>

## TAE9719 No baseline

- Level: warn (reported; the check passes)
- Raised by: `bench:check` or `perf:check` for a bench or app that has no entry in
  `tools/perf/budgets.json` yet (M18 §15)
- Fix: accept baselines once (`deno task bench:accept <artifact>` or `deno task perf:accept`).

<a id="tae9720"></a>

## TAE9720 Soak check failed

- Level: error (`deno task soak` exits 1)
- Raised by: a failed check of the soak report (QA-07, M18 §16.3): server tick p95 over 10 ms,
  downstream over 16 KB/s per client, server or browser memory growth, desync between bots, an
  unexpected disconnect or a refused join
- Fix: read the samples of the failed check in the report (`--report`) and profile the Room tick
  phases (`GET /api/admin/rooms/{id}`, `tickProfile`).

<a id="tae9721"></a>

## TAE9721 Soak setup failed

- Level: error (`deno task soak` exits 2)
- Raised by: a soak that cannot start: the DevHost does not start or answer, `--url` without
  `TOYART_SOAK_ADMIN_KEY`, an unknown `--level`, or bots that cannot sign in and join (M18 §16.1)
- Fix: check the .NET SDK (`deno task doctor`), the URL, the Admin API Key and the Level Asset ID.

<a id="tae9722"></a>

## TAE9722 Invalid budget file

- Level: error (thrown by `readBudgets`)
- Raised by: `tools/perf/budgets.ts` when `tools/perf/budgets.json` is unreadable, not JSON, has
  another `type` or `formatVersion`, or a field of `limits`, `bundles` or `benchmarks` is missing
  or not a non-negative number (M18 §4.1, ADR 0117)
- Fix: fix the listed fields; only `limits` are edited by hand, `bundles` and `benchmarks` are
  written by `perf:accept` and `bench:accept`.

<a id="tae9723"></a>

## TAE9723 Visual manifest version 1

- Level: error (thrown by `parseVisualManifest`)
- Raised by: `tools/visual/visual_manifest.ts` for a `toyart-visual-manifest` of `version` 1 (M21
  §17.2): version 2 adds `ultra`, frozen-time cases, per-case thresholds with a `thresholdReason`
  and `waitFor`
- Fix: migrate the manifest to version 2: set `"version": 2`, add `ultra` to `programBudget` and give
  every `thresholds` override a `thresholdReason`.

<a id="tae9724"></a>

## TAE9724 Art Review capture failed

- Level: error (`deno task art:sheet` exits 1)
- Raised by: `deno task art:sheet` (QA-22, M21 §17.3) when a subject's page logs errors or its
  capture fails; the message names the subject and the page errors
- Fix: open the subject's page with the same URL, fix the errors it logs, and run the sheet again.

<a id="tae9725"></a>

## TAE9725 Shard over its time limit

- Level: warn (a warning annotation on every run, never failing the CI gate; ADR 0136)
- Raised by: the CI gate (`tools/ci/`) when a SwiftShader e2e shard's job ran longer than
  `SHARD_LIMIT_MINUTES` (8) (PERF-20, M24 §7.1, ADR 0136)
- Fix: rebalance the shard (`apps/sandbox/e2e/shard_weights.json`) or split it.

<a id="tae9726"></a>

## TAE9726 Shard Path Table names a shard that does not exist

- Level: error (test failure)
- Raised by: the `ci_paths.ts` test when a rule of the Shard Path Table (`SHARD_PATH_RULES`) names a
  shard that the CI plan does not have (QA-26, M24 §8)
- Fix: fix the rule to name existing shards (`apps/sandbox/e2e/ci_shards.ts`).

<a id="tae9727"></a>

## TAE9727 No previous timing history

- Level: warn (`deno task ci:history` goes on)
- Raised by: `deno task ci:history` when the previous nightly run's `timing-history` artifact is
  missing (expired after 90 days, or the chain is new) (QA-27, M24 §9)
- Fix: none needed; a new Timing History starts and the next nightly runs extend it.

<a id="tae9728"></a>

## TAE9728 Vendored fonts out of date

- Level: error (`deno task ui:vendor --check` exits 1)
- Factory: `toolchainErrors.uiFontsOutOfDate` in `tools/toolchain/toolchain_errors.ts`
- Raised by: `deno task ui:vendor --check` (UI-20, M22 §4.1, in `ci:static`) when a WOFF2 file or
  `OFL.txt` under `packages/ui/assets/fonts/`, or `font_faces.g.ts`, `studio_font_faces.g.ts` or
  `font_metrics.g.ts`, differs from what the pinned `@fontsource-variable` packages produce, is
  missing or is left over
- Fix: run `deno install`, then `deno task ui:vendor`, and commit the result; never edit these
  files by hand.

<a id="tae9729"></a>

## TAE9729 Icon sprite out of date or invalid

- Level: error (`deno task ui:vendor` and `--check` exit 1)
- Factory: `toolchainErrors.uiIconsOutOfDate` in `tools/toolchain/toolchain_errors.ts`
- Raised by: `deno task ui:vendor` (UI-21, M22 §5.1) when an icon is off the 24 px grid (viewBox,
  size, 2 px round strokes, `currentColor`, no fill), an engine icon lacks its first line
  `<!-- ToyArtEngine icon, MIT License -->`, a name is used twice or a Lucide source is not a
  canonical `lucide-static` name; with `--check` also when `toy-icons.svg`,
  `LICENSE-lucide.txt` or `icon_names.g.ts` is out of date
- Fix: fix the icon or `tools/ui/icons.json`, run `deno task ui:vendor` and commit the result.

<a id="tae9730"></a>

## TAE9730 First Playable Set over budget

- Level: error (the download budget check exits 1)
- Factory: `toolchainErrors.downloadBudgetExceeded` in `tools/toolchain/toolchain_errors.ts`
- Raised by: the download budget check (PERF-13, M22 §18) when the First Playable Set of a starter
  or the demo (same-origin resources fetched before `firstPlayable`, gzip sizes of the `dist/`
  files) is over its limit in `tools/perf/budgets.json`; the message lists the five largest
  resources
- Fix: load the largest resources after `firstPlayable`, shrink them, or raise the limit with a
  reason in the same change.

<a id="tae9731"></a>

## TAE9731 UI element overflows

- Level: error (the overflow probe fails the e2e test)
- Factory: `toolchainErrors.uiOverflow` in `tools/toolchain/toolchain_errors.ts`
- Raised by: the UI overflow probe (QA-23, M22 §19.3) when a Screen, HUD or dialogue element clips
  its text or leaves the safe viewport at a probed viewport, text scale or in the pseudo-locale;
  the message names the case, the selector and the sizes
- Fix: let the element wrap or grow (no fixed widths for text), or move it inside the safe area.

<a id="tae9732"></a>

## TAE9732 First Playable Set not measurable

- Level: error (the download budget check exits 1)
- Factory: `toolchainErrors.downloadMeasurementIncomplete` in `tools/toolchain/toolchain_errors.ts`
- Raised by: the download budget check (PERF-13, M22 §18) when a static asset the page fetched
  before `firstPlayable` (the document, a script, style sheet, font, texture, audio file, model or
  JSON under `content/`) has no file in the measured `dist/`; such a path would count as zero
  bytes and hide the real download. Paths without a static-asset extension (API calls) may be
  missing
- Fix: measure the `dist/` folder the page was served from (the same build, without a base path
  the page adds), then rerun the check.

<a id="tae9733"></a>

## TAE9733 Starter over the frame budget

- Level: error (the `template:smoke` step fails)
- Factory: `toolchainErrors.starterOverFrameBudget` in `tools/toolchain/toolchain_errors.ts`
- Raised by: the `frame-budget` step of `deno task template:smoke` (PERF-01, M23 §3.2) when a
  Starter Template's case is over its draw call or triangle limit (`limits.frame.desktopHigh` at
  `high`, `limits.frame.mobileLow` at `low`); the message names the template, the case, the
  measure (`draw calls` or `triangles`) and the largest pass
- Fix: reduce the draw calls or triangles of the largest pass (batching, culling, fewer or lighter
  decor pieces); never raise the limit (M23 I1).

<a id="tae9734"></a>

## TAE9734 Long Frame after warm-up

- Level: error (`probe:fps` exits 1)
- Factory: `toolchainErrors.longFrameAfterWarmUp` in `tools/toolchain/toolchain_errors.ts`
- Raised by: `deno task probe:fps` (PERF-18, M23 §7.4) when a worked Frame after warm-up is longer
  than `limits.frame.longFrameMs` of the Budget File (`LONG_FRAME_MS`, 50 ms); the message lists
  each Long Frame with its attribution (M23 §7.3)
- Fix: fix the attributed cause: slice the named Work Queue, speed up the named System or the
  render work, or move the named script out of the Frame.

<a id="tae9735"></a>

## TAE9735 Load probe over budget

- Level: error (`probe:load` exits 1)
- Factory: `toolchainErrors.loadProbeOverBudget` in `tools/toolchain/toolchain_errors.ts`
- Raised by: `deno task probe:load` (PERF-19, M23 §8.1) when the cold first playable time or the
  warm-to-cold ratio is over its limit in `tools/perf/budgets.json`
- Fix: load less before the first playable Frame or let the Generation Cache cover more; never
  raise the limit (M23 I1). `probe:load` prints the warm-up split (`compileMs`, `hiddenFramesMs`,
  `presentMs`) to show which phase to shorten.

<a id="tae9801"></a>

## TAE9801 Audio unavailable

- Level: warn (logged once, on the first play)
- Factory: `audioErrors.audioUnavailable` in `@toyart/audio`
- Raised by: `game.audio.play` (and the other play calls) in a headless Game, a browser without
  Web Audio or a Game created with `audio: false`; every play returns 0
- Fix: nothing for headless runs. In a browser, leave the `audio` option out (or pass `{}`).

<a id="tae9802"></a>

## TAE9802 Not a Sound Reference

- Level: error (thrown by `game.audio.play`; logged once per Entity for `audioSource.sound`)
- Factory: `audioErrors.notASoundReference` in `@toyart/audio`
- Raised by: a play, `audioSource.sound`, an Ambience Zone or an `impactSound.sound` whose string is
  not `audio.<name>`, `sfx.<presetName>` or `feel.<role>` (M14 §4.1)
- Fix: use one of the three forms, for example `"audio.garden-music"`, `"sfx.boing"` or
  `"feel.jump"`.

<a id="tae9803"></a>

## TAE9803 Unknown SFX Preset or feel role

- Level: warn (the sound is skipped)
- Factory: `audioErrors.unknownSfx` in `@toyart/audio`
- Raised by: a play of `sfx.<name>` that names no shipped or Game SFX Preset, or of `feel.<role>`
  that the active Style Preset's Audio Feel does not map; also `game.audio.sfx.render` and
  `game.audio.synth.play` with an unknown preset
- Fix: define the preset (`createGame({ audio: { sfxPresets } })`, `defineProject({ sfxPresets })`
  or `game.audio.sfx.define`) or fix the name.

<a id="tae9804"></a>

## TAE9804 Music track is not an audio Asset

- Level: error (thrown)
- Factory: `audioErrors.musicNotAnAsset` in `@toyart/audio`
- Raised by: `game.audio.music.play` with an `sfx.*` or `feel.*` reference
- Fix: import the track as an `audio` Asset and play `"audio.<name>"`; play SFX with
  `game.audio.play`.

<a id="tae9805"></a>

## TAE9805 Audio decoding failed

- Level: warn (once per clip; its plays are skipped)
- Factory: `audioErrors.decodeFailed` in `@toyart/audio`
- Raised by: the runtime's decode cache when the browser cannot decode the chosen encoding of an
  `audio` Asset; the message names the Asset ID and the browser's message
- Fix: re-export the file, or add an alternate encoding with the same stem (OGG plus MP3) and run
  `deno task assets:import`.

<a id="tae9806"></a>

## TAE9806 Unknown Mix Snapshot

- Level: error (thrown)
- Factory: `audioErrors.unknownSnapshot` in `@toyart/audio`
- Raised by: `game.audio.mixer.setSnapshot` with a name no shipped or defined Mix Snapshot has
- Fix: use `pause` or `underwater`, or define the snapshot first (`createGame({ audio: { snapshots } })`
  or `mixer.defineSnapshot`).

<a id="tae9807"></a>

## TAE9807 SFX Preset name clashes with a shipped preset

- Level: error (thrown by `game.audio.sfx.define`; logged for `sfxPresets` options)
- Factory: `audioErrors.sfxPresetClash` in `@toyart/audio`
- Raised by: defining a Game SFX Preset with the name of a shipped one (shipped presets cannot be
  replaced, so every Game hears the same `sfx.<name>`)
- Fix: rename the Game preset, for example `boingTweak`.

<a id="tae9808"></a>

## TAE9808 AudioWorklet unavailable

- Level: warn (logged once)
- Factory: `audioErrors.workletUnavailable` in `@toyart/audio`
- Raised by: the SFX renderer when the toy-synth AudioWorklet is missing or its module fails to load
  (`addModule` rejects); SFX Variants then render on the main thread, at most one per Frame. Not
  raised when `audio: { synthWorklet: false }` asks for the fallback
- Fix: serve the page over HTTPS or localhost and allow `'self'` scripts so
  `packages/audio/worklet/toy-synth-processor.js` loads; or pass `audio: { synthWorklet: false }`.

<a id="tae9809"></a>

## TAE9809 Invalid audio option

- Level: warn (the default is used)
- Factory: `audioErrors.invalidAudioOption` in `@toyart/audio`
- Raised by: `createGame({ audio })` (Plugin "audio") for an option outside its range, for example
  `maxVoices` above 63; the message names the option, the value and what it must be
- Fix: pass a value in range, or leave the option out.

<a id="tae9810"></a>

## TAE9810 Unknown Music Style, score, section or Toy Instrument

- Level: warn (the request is skipped; unknown instruments are logged once per name and their notes
  skipped). `setSection` with an unknown name logs it at error level and changes nothing
- Factory: `audioRuntimeErrors.unknownMusic` in `@toyart/audio/runtime`
- Raised by: `game.audio.music.playStyle`, `playScore` and `setSection`, and the note bank. A
  Music Zone can also raise it through the music it plays. It fires when a name matches no Game or
  shipped Music Style, no defined score, no section of the current score, or no Toy Instrument.
  The message gives the kind and the name, with close matches
- Fix: fix the name, or define the style, instrument or score first
  (`createGame({ audio: { musicStyles, musicInstruments, musicScores } })`, `defineProject` or
  `game.audio.music.define*`).

<a id="tae9811"></a>

## TAE9811 Invalid MIDI file

- Level: error (thrown by `parseMidi`; `playMidi` logs it and plays nothing)
- Factory: `audioRuntimeErrors.invalidMidi` in `@toyart/audio/runtime`
- Raised by: `parseMidi` (and so `game.audio.music.playMidi` and `midi` Music Zones) for bytes
  that are not a Standard MIDI File, or one the loader does not support. That covers format 2,
  SMPTE time division, a header that announces more tracks than the file holds, a truncated chunk
  or event, a data byte without a running status, more than 20 000 notes, or a file over 1 MiB.
  The message names the source (the Asset ID or "MIDI file"), the reason and the byte offset
- Fix: export the file again as a Standard MIDI File (format 0 or 1, ticks per quarter note) from
  your editor.

<a id="tae9812"></a>

## TAE9812 Stem shorter than its Music Section

- Level: warn (the stem is padded with silence)
- Factory: `audioRuntimeErrors.stemTooShort` in `@toyart/audio/runtime`
- Raised by: the stem player when a stem's decoded length is more than 10 ms shorter than its
  Music Section (bars × beats per bar × 60 / bpm). Stems loop with their section, so a short file
  leaves a gap before each loop; the message names the stem, the section and both lengths
- Fix: export every stem of a section at the section length, or shorten the section.

<a id="tae9813"></a>

## TAE9813 Not a MIDI Asset

- Level: error (thrown)
- Factory: `audioErrors.notAMidiAsset` in `@toyart/audio`
- Raised by: `game.audio.music.playMidi` with a string that is not a `midi.*` Asset ID, for
  example an `audio.*` track or a file path
- Fix: import the file as `content/source/**.mid` and pass its Asset ID (`midi.<name>`), or pass
  the file's bytes as a `Uint8Array`.

# @toyart/core

The foundation every other package builds on: a small, readable, data-first ECS, the fixed-step
loop, the scheduler and the shared utilities (CORE-01..14, DEV-11, DEV-12). The binding API contract
is [docs/architecture/m01-runtime-api.md §3](../../docs/architecture/m01-runtime-api.md#3-toyartcore),
with the M03 additions in [m03-runtime-api.md §2.1](../../docs/architecture/m03-runtime-api.md#21-toyartcore-additions)
and the M04 additions in [m04-runtime-api.md §4](../../docs/architecture/m04-runtime-api.md#4-core-additions-core-02-core-12-wld-04-wld-05-wld-15).

Status: M04. World, schemas, queries, Resources, events, Plugins and Behaviors, scheduler, Simulation
loop, math, easing, seeded random, errors and logging; M03 adds Visual Components and moves the
easing curves here from `@toyart/animation`; M04 adds Component serialization flags and versions,
Component migrations with the leaf-path check, Stable IDs (`uid`, `stableIds`), the document codec,
JSON Schema generation and Tick holds; M24 adds the Work Queue Registry and the settle signal; M23
adds the Long Frame record of the profiler.

## Responsibilities

- **ECS `World`.** Entities are plain objects of serializable Component data
  (`world.spawn({ transform, mesh })`), Components are defined with a schema
  (`defineComponent(name, { doc, fields })`) whose TS type is inferred, and string names are typed
  through the `ComponentTypes`, `ResourceTypes` and `EventTypes` maps. Cached queries with
  `onEntityAdded`/`onEntityRemoved` hooks. Inside a phase, structural changes are queued until the
  phase-end flush.
- **Systems and phases.** Systems are plain functions `(world, ctx) => void` or
  `defineSystem({ phase, queries, reads, after, before, labels, run })`, run in the phases
  `input, preTick, tick, postTick, preRender, render, postRender`. `describeSchedule()` prints the
  resolved order.
- **Simulation.** `createSimulation` = registry + World + scheduler + 60 Hz fixed-step accumulator
  with at most 5 catch-up Ticks, interpolation `alpha`, time scale 0..4, pause and the stepping
  contract (`step(n)`). DOM-free, so headless Games, workers and tools use it unchanged.
- **Registration.** Plugins (`definePlugin`) are the only way to register Components, Resources,
  events, Systems and Behaviors; names are unique and the registry freezes once the Simulation
  exists.
- **Visual Components.** `defineComponent(name, { doc, fields, visual: true })` marks presentation
  state (feel, readability, Style Zones, Paper Cutouts, particles). Gameplay Tick Systems never read
  them, and `hashWorld(world)` without options leaves them out, so adding them never changes a State
  Hash or an Input Recording; `hashWorld(world, { components })` hashes them explicitly (ADR 0040).
- **Serialization flags and versions (M04).** `defineComponent` options gain `version`,
  `migrations` (`ComponentMigration { from, doc, moves?, removes?, defaults?, migrate(data, { mode }) }`,
  run in `full` mode on complete entries and `patch` mode on patches; a gap is TAE1011),
  `authored` (default true; false = derived runtime state never written to Level or Prefab documents),
  `persist` (default true; false = not in Saves) and `formerNames`. Fields gain `runtime` (omitted
  from authored documents; every `field.tick()` is runtime), and string fields `format: "assetId" |
  "stableId"` through `field.assetId(type, { dependency })` and `field.stableId()`. Changing a
  default needs a version bump whose migration writes the old default (ADR 0042).
- **No silent data loss.** `leafPaths` and `checkNoDroppedLeaves` compare a migration step's input
  and output leaf paths against its declared moves and removals (TAE7204 in documents).
- **Stable IDs (M04).** The Component `uid { value }` holds an Entity's Stable ID (written `"id"` in
  documents); the Resource `stableIds` (`get(uid)`, `uidOf(entity)`) indexes it, allocation-free;
  a duplicate is TAE1009, a malformed one TAE1010 (`STABLE_ID_PATTERN`, `ENTRY_ID_PATTERN`,
  `isStableId`, `isLocalRef`). Code-spawned Entities get no `uid` (ADR 0043).
- **Document codec.** `encodeComponentData` / `decodeComponentData` turn Component data into
  document form and back by one schema walk (EntityIds become references, the purposes `authored`,
  `save`, `dump` choose what is written; `rebaseTickFields` for Saves). `fieldsJsonSchema` turns
  `Fields` into a JSON Schema (used by `deno task schemas`). `applyHierarchy(world)` runs the
  `core.hierarchy` body outside phases.
- **Editor seams (M08).** `syncHierarchy(world)` (the editor's name for `applyHierarchy`, so
  children follow their parents while Ticks are held). Behavior hot reload, dev builds only
  (TAE1115 otherwise): `simulation.hotReplace(plugins)` swaps the System functions and Component
  schemas of registered Plugins by name, fills added fields with defaults in live Entities, keeps
  removed fields in the data and returns a `HotReplaceReport` (structural changes are skipped and
  listed); `simulation.replaceSystems({ "plugin.key": fn })` swaps functions only.
- **Tick holds (M04).** `time.hold(reason)` returns a release function; while any hold is active
  (`time.holds`) Ticks stop and Frames keep running; the last release clears the accumulator; holds
  are separate from `pause()` and ignored by `step()` (ADR 0050).
- **Profiling (M18, DEV-10).** `simulation.profiler` (`SimulationProfiler`; option
  `profile: true | "marks"`, injectable `now`) times every System into preallocated rings of
  `PROFILE_WINDOW_FRAMES` (120) Frames: one branch per System when off, no allocation when on
  (`"marks"` also writes User Timing measures per phase, which allocate). `report()` returns a
  `ProfileReport` (`frameMs`, `simulationMs`, `renderCpuMs`, `gpuMs`, `systems` sorted by mean);
  render reports GPU time through `recordGpuMs`. Contract:
  [m18-runtime-api.md §5.1](../../docs/architecture/m18-runtime-api.md#51-core-toyartcore).
- **Long Frames (M23, PERF-18).** A **Long Frame** is a worked Frame (from its start to the next
  Frame's start) over `LONG_FRAME_MS` (50 ms, `limits.frame.longFrameMs` of the Budget File).
  While the profiler is on, it judges each Frame at the next `beginFrame` and keeps the last
  `LONG_FRAME_RING` (64) Long Frames in a preallocated ring (`src/profiling/long_frames.ts`);
  `SimulationProfiler.longFrames()` returns copies, oldest first. A `LongFrame` holds the Frame
  number, start, duration, simulation and render CPU ms, the slowest System, the Work Queues whose
  `completed()` grew in it, and a `LongFrameCause` (`system`, `render`, `work` or `outside`). The
  engine forwards it as `game.profiler.longFrames()` and `__toyart.perf().longFrames`. Contract:
  [m23-runtime-api.md §7](../../docs/architecture/m23-runtime-api.md#7-long-frames-perf-18).
- **Work Queues (M24, QA-24, ADR 0131).** A `WorkQueue` is a named source of asynchronous work
  with `pending()` (0 means idle; cheap, never allocates), a monotonic `completed()` and
  `whenIdle()`. The Resource `workQueues` is the Game's Work Queue Registry (`WorkQueues`, created
  by `corePlugin`; the engine exposes it as `game.work`): `register(queue)` returns the unregister
  function (a duplicate name is TAE1201), `list()`, `pendingWork()` (a `PendingWork` snapshot:
  `total` and each queue's `pending` and `completed`) and `settle(options)`, which resolves with a
  `SettleReport` once no selected queue is pending for `quietFrames` (default 2) Frames in a row.
  `settle` never rejects on its timeout (default 60 s, `settled: false`); it rejects with TAE1205
  for an unknown queue name and with TAE1111 when the World is disposed while it waits.
  `createCountedQueue(name)` is a ready-made queue for code with only "started" and "finished"
  events (`started(count)`, `finished(count)`). The Frame source of the settle loop is set by the
  engine through the internal `workQueuesSeams`. Contract:
  [m24-runtime-api.md §3](../../docs/architecture/m24-runtime-api.md#3-work-queues-and-the-settle-signal-qa-24).
- **Game Speed (M18, A11Y-07).** `time.assistScale` (`MIN_ASSIST_SCALE` 0.5 to 1, TAE1116
  outside) multiplies the time scale from the next Frame; the engine sets it from the Game Speed
  setting while offline only.
- **Prototype safety.** Lookups by names taken from data use `Object.hasOwn`; the names
  `__proto__`, `constructor` and `prototype` are rejected for Components, Resources, events and
  fields (TAE1004).
- **Typed events** with per-reader cursors (each declared reader sees each event exactly once).
- **Math** with float64 World Positions (`vec2`, `vec3`, `quat`, scalar, spring, Floating Origin
  helpers), **easing** (`ease(name, t)`, `EASE_NAMES`, `EaseName`; used by tweens and Style
  Transitions; `@toyart/animation` re-exports the same bindings), **seeded random** (xoshiro128\*\*,
  `deriveSeed`, identical in C#), **debug draw** buffers.
- **Errors and logging.** `ToyArtError` with `TAE` codes, why/fix/docs and every validation problem;
  category loggers (`getLogger`, `setLogLevel`, `captureLogs`).
- **Test helpers** in the separate entry point `@toyart/core/testing` (never imported by runtime
  code): `assertNoAllocation` (async) runs the PERF-05 allocation gate for every
  `*_alloc_test.ts`, measuring JS objects only (compiler output is left out through `node:v8`).

## Must NOT

- Import any other `@toyart/*` package.
- Import three.js, Rapier or any npm dependency. (The test-only `@toyart/core/testing` uses the
  `node:v8` built-in; runtime code never imports it.)
- Touch the DOM, so it runs unchanged in Web Workers, tests and tools.
- Allocate in hot paths: declared query iteration, event reads, `stableIds.get`, the registry's
  `pending()` loop and `step(1)` without structural changes (PERF-05, `src/ecs/query_alloc_test.ts`, `src/ecs/stable_ids_alloc_test.ts`,
  run by `deno task test:alloc` through `assertNoAllocation` from `@toyart/core/testing`).

## Dependencies

None. This is the bottom layer.

# @toyart/core

The foundation every other package builds on: a small, readable, data-first ECS, the fixed-step
loop, the scheduler and the shared utilities (CORE-01..14, DEV-11, DEV-12). The binding API contract
is [docs/architecture/m01-runtime-api.md §3](../../docs/architecture/m01-runtime-api.md#3-toyartcore),
with the M03 additions in [m03-runtime-api.md §2.1](../../docs/architecture/m03-runtime-api.md#21-toyartcore-additions).

Status: M03. World, schemas, queries, Resources, events, Plugins and Behaviors, scheduler, Simulation
loop, math, easing, seeded random, errors and logging; M03 adds Visual Components and moves the
easing curves here from `@toyart/animation`.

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
- Allocate in hot paths: declared query iteration, event reads and `step(1)` without structural
  changes (PERF-05, `src/ecs/query_alloc_test.ts`, run by `deno task test:alloc` through
  `assertNoAllocation` from `@toyart/core/testing`).

## Dependencies

None. This is the bottom layer.

# @toyart/core

The foundation every other package builds on: a small, readable ECS, the app loop and the shared utilities.

Status: stub. No engine features yet; the placeholder export is `coreInfo`.

## Responsibilities

- ECS `World`: entities are plain objects of serializable component data (`world.spawn({ transform, mesh, rigidBody })`), queries by component names.
- Systems are plain functions; the scheduler runs them in named phases (input, fixed update at 60 Hz, update, late update, render).
- App loop and time: fixed-step accumulator, variable render step, pause/resume (used by the editor).
- Typed event bus.
- Math utilities with float64 world positions (vectors, quaternions, AABBs, seeded RNG).
- Plugin and name registry: components and systems are registered by name so the editor, saves and the network can refer to them.

## Must NOT

- Import any other `@toyart/*` package.
- Import three.js, Rapier or any npm dependency.
- Touch the DOM, so it runs unchanged in Web Workers, tests and tools.

## Dependencies

None. This is the bottom layer.

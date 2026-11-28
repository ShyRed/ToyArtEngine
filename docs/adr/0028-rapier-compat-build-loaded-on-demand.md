# 0028. Rapier compat build loaded on demand through an async Plugin load hook

- Status: Accepted
- Date: 2026-11-28

## Context

M02 adds Rapier 3D (ADR 0007) to every Game. Rapier ships as WASM that must be instantiated
asynchronously before any call, while `createGame` is synchronous and returns a usable handle at once
(M01 contract §8.3). Rapier comes in two npm builds: `@dimforge/rapier3d-compat` with the WASM inlined
as base64, and `@dimforge/rapier3d` with a separate `.wasm` file. Headless tools, tests and AI agents
import `@toyart/engine` without a browser, and the M01 layering rule keeps heavy optional
dependencies (three.js) out of engine's static import graph.

Measured during the M02 design (Windows x64, Deno 2.9.5): the compat build loads in `deno test` with
the existing narrow permissions; its Vite production chunk is 4,333 kB raw / 1,669 kB gzip, imported in
112–127 ms and initialized in 9–23 ms. Scene queries and the character controller see nothing before
the first `world.step()`. With any collider that filters contact pairs, a `world.step(queue)` without
the hooks object throws inside WASM and poisons the World.

## Decision

- Use **`@dimforge/rapier3d-compat`** (pinned 0.21.0). No Vite plugin, no `.wasm` asset, no extra Deno
  permissions.
- Load it only through **one dynamic `import()`** in `packages/physics/src/backend/load_rapier.ts`
  (one cached promise per process). Rapier's types come from the hand-written, type-only
  `src/backend/rapier_types.ts`; no physics file has a static or `import type` edge to the package,
  because a single type import is a static edge in engine's graph. The layering test enforces both.
- Core `Plugin` gains an optional **`load(world, ctx): Promise<void>`**; **`Simulation.load()`** awaits
  every Plugin's load once, in registration order. `game.start()` awaits it (in parallel with the
  renderer in browsers) before the first Level loads. **`createGame` stays synchronous.** Systems of a
  Plugin whose load has not finished do nothing (physics logs TAE6001 once).
- After every Level load engine calls **`physics.settle()`**: one regular Rapier step plus writeback,
  so queries and controllers see the Level from Tick 0.
- **Every `world.step` passes both the event queue and the hooks object**, through one private
  `stepRapier()` helper.

## Consequences

Positive:

- Headless Games, tests and tools never need asset handling or read permissions for WASM; engine's
  static graph stays Rapier-free, like it stays three-free.
- One async hook serves later WASM or worker-backed Plugins too.
- Queries work from the first Tick of every Level.

Negative:

- About 470 KiB more gzip than the separate-`.wasm` build, and a large lazily loaded chunk.
- The hand-written Rapier types must be kept in sync with upgrades (checked against the installed
  declarations).
- Dynamic bodies get one more Rapier step than the Tick count after each Level load (documented).

## Alternatives considered

- **Separate `.wasm` build.** Smaller download, but asset handling in two apps, Vite configuration and
  read permissions in every test run.
- **Asynchronous `createGame`.** Breaks the M01 API and every caller for one dependency.
- **Static import of Rapier from physics.** Puts 4 MB of WASM into every headless tool's graph and
  violates the layering rule.

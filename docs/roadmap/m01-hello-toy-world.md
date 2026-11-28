# M01 Hello Toy World

**Status:** done (implemented on `feat/m01-hello-toy-world`, merged to `main`; see [Feature status](#feature-status)) · **Depends on:** [M00](m00-foundations.md) · **Features:** 35 · [Roadmap](README.md)

## Goal

The first vertical slice: in the sandbox, a toon-shaded toy moves around a small table-top Level under
a three-quarter camera, driven by keyboard, gamepad or touch through named Actions and Axes. Underneath sit the
real ECS, fixed-step loop, scheduler, renderer bootstrap and the automation hooks that every later test
uses.

The binding API contract for this milestone (every exported name, signature, error code and test) is
[M01 runtime API contract](../architecture/m01-runtime-api.md).

## Why now

Every subsystem plugs into the ECS, the scheduler phases and `createGame()`. Getting their shape right
(plain-data Components, Systems as functions, Object3Ds as derived state) before physics, editor or
networking exist is cheap; changing it later is not.

## Scope

| Area             | Feature IDs                                                    | Notes                                                                                                   |
| ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ECS              | CORE-01, CORE-02, CORE-03, CORE-11, CORE-13, CORE-14           | `world.spawn({...})`, schemas, cached queries, Resources, float64 transforms, deferred ops              |
| Loop and systems | CORE-04, CORE-05, CORE-06, CORE-07, CORE-08                    | Named phases, 60 Hz fixed tick + alpha, time scale/pause/step, typed events, registry                   |
| Foundations      | CORE-09, CORE-10, CORE-15, CORE-16                             | Math helpers, seeded PRNG in TS **and** C# (shared test vectors), `createGame()`, headless              |
| Rendering        | REN-01, REN-02, REN-04, REN-08, REN-10, REN-20, REN-26, REN-27 | WebGPU + WebGL2 fallback, render sync, top-down camera, toon material, lights, culling                  |
| Style model      | STY-01                                                         | Typed Style Preset structure only; REN-08/REN-10 read their parameters from it                          |
| Input            | INP-01, INP-02, INP-03, INP-04                                 | Keyboard/mouse, gamepad, touch, Actions and Axes (`move`, `jump`)                                       |
| Animation        | ANI-01                                                         | Tweens and easing (idle bob, spin) used by the demo and by PHY-13 in M02                                |
| Dev and QA       | DEV-08, DEV-11, DEV-12, DEV-17, QA-03, PERF-05                 | FPS overlay, category logger (TS + C# `ILogger` categories), error codes, `window.__toyart`, Playwright |

## Deliverables

- `packages/core`, `packages/render`, `packages/input`, `packages/animation`, `packages/style` (model
  only) and `packages/engine` (`createGame`) with doc comments and `*_test.ts` files.
- `apps/sandbox`: Level "hello" (ground slab, 3 to 5 toy props, one controllable toy).
- C# `SeededRandom` in `ToyArtEngine.Server` with the same test vectors as the TS PRNG.
- Playwright setup under Deno (fallback `@astral/astral`) wired into `deno task ci` and CI.

## Exit criteria

- The sandbox "hello" Level runs at 60 fps on desktop Chromium with a mid-range GPU; the debug overlay
  shows the active backend; `?renderer=webgl2` renders the same Level on WebGL2.
- `deno test` covers: spawn/despawn, query add/remove hooks, structural changes during iteration, printed
  System order, max 5 catch-up ticks, time scale 0 to 4, pause and single-step, events read once per phase,
  duplicate registry names rejected.
- The PRNG test vectors pass in `deno test` and in `dotnet test`.
- A `deno bench` iterating a 10,000-Entity query shows no heap growth over 1,000 iterations (PERF-05).
- A Playwright test in CI injects the `move` **Axis** for 60 ticks through `window.__toyart`, asserts the toy's
  transform changed and captures a non-blank PNG via `game.renderer.capture()`.
- Spawning an unregistered Component throws an error with a `TAE` code and a fix hint.

## Feature status

| Feature                                                        | Status                                                                                                         |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| CORE-01 to CORE-08, CORE-10, CORE-11, CORE-13 to CORE-16       | Implemented                                                                                                    |
| CORE-09                                                        | Implemented without matrices (owner decision): render uses three.js matrices; a core `mat4` comes later        |
| REN-01, REN-02, REN-04, REN-08, REN-10, REN-20, REN-26, REN-27 | Implemented                                                                                                    |
| STY-01                                                         | Implemented (model, schema, validator, resolve, Diorama values render needs)                                   |
| INP-01 to INP-04                                               | Implemented                                                                                                    |
| ANI-01                                                         | Implemented                                                                                                    |
| DEV-08                                                         | Partly (owner decision): F3 panel only; frame-time graph, network stats and Chunk states come with M06/M09/M13 |
| DEV-11, DEV-12, DEV-17, QA-03, PERF-05                         | Implemented                                                                                                    |

Exit criterion "60 fps on desktop Chromium with a mid-range GPU" is a manual check with the overlay,
recorded in the M01 pull request.

## Demo

Open the sandbox, drive the toy with WASD, a gamepad stick or a touch drag; toggle the FPS overlay;
pause and single-step from the browser console.

## Dependencies

M00 (workspace, CI, stub packages).

## Risks / open questions

- three.js TSL and `WebGPURenderer` APIs still change between releases: pin one version and wrap it in
  `packages/render` so upgrades touch one package.
- Playwright through Deno's npm compatibility is unproven on Windows; keep `@astral/astral` as fallback.
- Headless CI usually has no WebGPU; E2E runs on WebGL2 (SwiftShader) until GPU runners are available.

## Related ADRs

[0004](../adr/0004-threejs-webgpu-renderer.md), [0005](../adr/0005-in-house-data-first-ecs.md),
[0006](../adr/0006-code-first-authoring-with-json-assets.md), [0013](../adr/0013-one-style-system-two-presets.md),
[0019](../adr/0019-action-based-input.md)

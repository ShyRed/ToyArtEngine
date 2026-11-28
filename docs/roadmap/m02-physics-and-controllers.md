# M02 Physics and Character Controllers

**Status:** done (see [Feature status](#feature-status)) · **Depends on:** [M01](m01-hello-toy-world.md) · **Features:** 25 · [Roadmap](README.md)

## Goal

Rapier physics in the fixed tick and Character Controllers that feel good in all three Perspectives:
a side-scroller platformer controller with the full set of "game feel" knobs, a top-down controller and
a third-person 3D controller, each with its matching camera.

The binding API contract for this milestone (every exported name, signature, error code and test) is
[M02 runtime API contract](../architecture/m02-runtime-api.md); the
[M01 contract](../architecture/m01-runtime-api.md) stays binding where M02 does not change it.

## Why now

Movement feel is the heart of both target genres (2.5D adventure and platformer) and needs the most
iteration. Cameras, the editor's physics tools, networking prediction (M09) and Saves all build on the
controller and the body sync Systems.

## Scope

| Area             | Feature IDs                                    | Notes                                                                                                 |
| ---------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Rapier core      | PHY-01, PHY-02, PHY-03, PHY-04, PHY-05, PHY-17 | WASM world stepped in `tick`; bodies, colliders, layers, queries returning Entities, interpolation    |
| Events           | PHY-06, PHY-07                                 | `triggerEntered`/`triggerExited`, contact start/stop + impact force (bounded per tick)                |
| 2.5D             | PHY-08, PHY-14                                 | Axis Locks per Perspective; one-way platforms with down+jump                                          |
| Controllers      | PHY-09, PHY-10, PHY-11, PHY-12, PHY-13, PHY-18 | Core (45° slopes, 0.3 m steps), platformer knobs, top-down, third-person, moving platforms, knockback |
| Joints and debug | PHY-15, PHY-20                                 | Fixed/revolute/prismatic/spherical joints; collider and ground-ray debug view                         |
| Cameras          | REN-03, REN-05, REN-06                         | Follow/orbit/free rigs with sphere-cast avoidance, side-scroller camera, shake and rig blends         |
| Input feel       | INP-05, INP-11, INP-12, QA-14                  | Buffering/hold/tap, haptic presets, input recording and replay regression tests                       |

## Deliverables

- `packages/physics` (Rapier integration, controllers, Axis Locks) and camera rigs in `packages/render`.
- Sandbox Levels `platformer-course` (gaps, 30°/45°/50° slopes, steps, moving and one-way platforms, wall
  jump shaft) and `topdown-yard` (walls, dash lanes, ramps), plus `thirdperson-park`.
- Recorded input files for each Level under `apps/sandbox/recordings/` used by replay tests.
- `apps/demo/`: the first slice of the demo game ([demo-game.md](../demo-game.md)), the graybox Tabletop
  hub (top-down, dash lanes, ramps) and Shelf 1 (platformer: book gaps, sloped spines, drawers, one-way
  edges) with gears, portals and landing rumble, built on the public `@toyart/engine` API only.

## Exit criteria

- Headless `deno test` asserts: a jump pressed up to 100 ms after leaving a ledge succeeds (coyote time),
  a jump pressed up to 120 ms before landing fires on landing (buffer), a tapped jump reaches at most
  60 % of a held jump's apex height, 50° slopes are not walkable and 0.3 m steps are.
- With the `sideScroller` Perspective, a body's Z stays within 1e-6 m of its lane after 10 s of collisions.
- A body on a rotating moving platform keeps its platform-relative position within 1 cm over 10 s.
- QA-14: each recording replays headless to the same end position (within 1e-4 m) in the same build.
- The side-scroller camera's vertical framing changes only after landing while the character stays
  within the airborne window (2.5 m above, 1 m below the framed ground, at most 1 s of falling) (test on
  camera state) (ADR 0032).
- `platformer-course` with 200 dynamic toy blocks runs at 60 fps on desktop Chromium.

## Demo

Run the platformer course with a gamepad (rumble on landing), then the top-down yard with dash, then the
third-person park; toggle the physics debug view to show colliders and ground rays. Then play the demo
slice (`deno task dev:demo`): collect gears on the Tabletop, dash across a lane gap, take the portal to
Shelf 1 and back.

## Dependencies

M01 (ECS, fixed tick, Actions, tweens for platforms, debug draw).

## Risks / open questions

- Resolved: `@dimforge/rapier3d-compat` (inlined WASM) loads through Vite under Deno and in `deno test`
  with the narrow permissions; it is loaded on demand in its own chunk (ADR 0028).
- Resolved: Rapier's character controller is adequate for slopes, steps, snapping and sliding; every
  feel knob (coyote, buffer, apex hang, wall slide and jump, dash) is our own state machine on top, with
  no shape-cast fallback (ADR 0029).
- Default knob values need playtesting; the chosen defaults and their rationale are in
  `packages/physics/README.md`.

## Feature status

| Feature                                        | Status                                                                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| PHY-01, PHY-02, PHY-03, PHY-04, PHY-05, PHY-17 | Implemented                                                                                                                  |
| PHY-06, PHY-07                                 | Implemented (events sorted per Tick; exits synthesized on despawn and collider removal)                                      |
| PHY-08, PHY-14                                 | Implemented (Z-locked characters use the lane-locked move: geometry not aligned with the Lane stops them)                    |
| PHY-09, PHY-10, PHY-11, PHY-12                 | Implemented (Rapier's character controller plus the TS feel state machine over `characterIntent`)                            |
| PHY-13                                         | Implemented (`platformPath`, two-pass carry, momentum inherited; a disc spinning about Y is a turntable for Z-locked riders) |
| PHY-15, PHY-18, PHY-20                         | Implemented                                                                                                                  |
| REN-03, REN-05, REN-06                         | Implemented (follow, orbit and free rigs are opt-in through `camera.rig`; `auto` keeps the three-quarter rig)                |
| INP-05, INP-11, INP-12, QA-14                  | Implemented                                                                                                                  |

PHY-16 (Floating-origin shift) stays in M13; M02 leaves the seam (`origin_shift.ts` reacts to
`floatingOrigin.version`). The 60 fps check of `platformer-course` with 200 toy blocks is manual (next to the automated
proxies of the contract, §15.1). Measured on 2026-11-28 in desktop Chromium on WebGPU with a
60 Hz display: a 20 s replay of the course recording ran 1,200 Frames at 60.0 fps (max Frame 16.8 ms),
and 12 s with all 200 toy blocks awake (the bumper pad re-triggered every 2.5 s) ran at 60.1 fps
(p99 16.9 ms, max 17.1 ms, no Frame over 20 ms).

## Related ADRs

[0007](../adr/0007-rapier-physics-for-all-perspectives.md), [0019](../adr/0019-action-based-input.md),
[0005](../adr/0005-in-house-data-first-ecs.md),
[0028](../adr/0028-rapier-compat-build-loaded-on-demand.md),
[0029](../adr/0029-character-controllers-on-rapier-kcc-with-intent-data.md),
[0030](../adr/0030-jump-buffer-default-120-ms.md),
[0031](../adr/0031-input-recording-format-and-determinism-checks.md),
[0032](../adr/0032-camera-rig-state-ownership.md)

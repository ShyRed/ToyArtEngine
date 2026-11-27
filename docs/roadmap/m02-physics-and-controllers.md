# M02 Physics and Character Controllers

**Status:** planned · **Depends on:** [M01](m01-hello-toy-world.md) · **Features:** 25 · [Roadmap](README.md)

## Goal

Rapier physics in the fixed tick and Character Controllers that feel good in all three Perspectives:
a side-scroller platformer controller with the full set of "game feel" knobs, a top-down controller and
a third-person 3D controller, each with its matching camera.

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

## Exit criteria

- Headless `deno test` asserts: a jump pressed up to 100 ms after leaving a ledge succeeds (coyote time),
  a jump pressed up to 120 ms before landing fires on landing (buffer), a tapped jump reaches at most
  60 % of a held jump's apex height, 50° slopes are not walkable and 0.3 m steps are.
- With the `sideScroller` Perspective, a body's Z stays within 1e-6 m of its lane after 10 s of collisions.
- A body on a rotating moving platform keeps its platform-relative position within 1 cm over 10 s.
- QA-14: each recording replays headless to the same end position (within 1e-4 m) in the same build.
- The side-scroller camera's vertical framing changes only after landing (test on camera state).
- `platformer-course` with 200 dynamic toy blocks runs at 60 fps on desktop Chromium.

## Demo

Run the platformer course with a gamepad (rumble on landing), then the top-down yard with dash, then the
third-person park; toggle the physics debug view to show colliders and ground rays.

## Dependencies

M01 (ECS, fixed tick, Actions, tweens for platforms, debug draw).

## Risks / open questions

- Which Rapier build loads cleanly through Vite under Deno: `@dimforge/rapier3d-compat` (inlined WASM,
  simplest) or `@dimforge/rapier3d` (separate `.wasm`, smaller)? Decide in the first week.
- Rapier's built-in character controller may not support every knob (apex hang, wall slide); fall back to
  shape casts in `PHY-09` where needed, documented in an ADR if it changes the approach.
- Default knob values need playtesting; record the chosen defaults in `packages/physics/README.md`.

## Related ADRs

[0007](../adr/0007-rapier-physics-for-all-perspectives.md), [0019](../adr/0019-action-based-input.md),
[0005](../adr/0005-in-house-data-first-ecs.md)

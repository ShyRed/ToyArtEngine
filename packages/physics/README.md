# @toyart/physics

Rapier 3D (WASM) physics for every Perspective, including 2.5D through Axis Locks, plus Character
Controllers with a hand-tuned game-feel layer.

Status: M02. Rigid bodies, colliders, Collision Layers, queries, trigger and contact events,
Character Controllers (PHY-09..PHY-12), moving and one-way platforms (PHY-13, PHY-14), joints,
impulses, teleport and the physics debug view. The binding API is §4–§7 of the
[M02 runtime API contract](../../docs/architecture/m02-runtime-api.md#4-toyartphysics-world-bodies-colliders-layers-queries-events).

## What it offers

- **Components are the source of truth.** `rigidBody`, `collider`, `characterController`,
  `characterIntent`, `characterState`, `platformPath` and `joint` are plain data; Rapier bodies,
  colliders, joints and character controllers are derived state, rebuilt from the Components and
  compared every Tick. No Rapier handle ever appears in Component data, events or query results.
- **Resource `physics`** (`game.physics`): `raycast`, `shapeCast`, `overlap`, gravity, Collision
  Layers (`layers`, and `layerNames` since M08), stats, `settle()` and `reset()`, and the
  `debugView` flag (F4 in a debug build).
- **Editor support (M08 §15.2).** `syncNow()` applies transform and collider edits to Rapier without
  stepping (outside phases; scene queries see them after the next step). While Ticks are held
  (Edit Mode, a Level load) the System `physics.debugHeld` (preRender, last) applies the edits and
  redraws the debug view every Frame, so moved colliders show at once; in Play Mode it does nothing.
- **Assists (M18, A11Y-07).** `physics.assists` (`PhysicsAssists`, default
  `DEFAULT_PHYSICS_ASSISTS`): the jump step multiplies `coyoteTime` by `coyoteTimeScale` and
  `bufferTime` by `jumpBufferScale` for Character Controllers whose Entity has `playerInput`;
  NPCs and Remote Copies keep 1. The engine's Jump Assist setting writes 2 and 1.5
  ([m18-runtime-api.md §13.6](../../docs/architecture/m18-runtime-api.md#136-assists-a11y-07)).
- **Events**: `triggerEntered`/`triggerExited`, `contactStarted`/`contactEnded`, `contactImpact`,
  `characterLanded`, `characterJumped`.
- **Helpers**: `applyImpulse`, `applyKnockback`, `explode`, `teleport`, `jumpPhysics`,
  `launchSpeedFor`, `samplePlatformPath`.
- **Loading**: Rapier (`@dimforge/rapier3d-compat`, inlined WASM) is imported only by a dynamic
  `import()` inside the Plugin's async `load`, so neither this package's nor `@toyart/engine`'s
  static import graph contains it (ADR 0028).

## Character Controllers

A Character Controller is an Entity with `transform` and `characterController`; physics adds
`characterIntent` and `characterState`. `transform.position` is the capsule center (a 1 m
character standing on a floor at y = 0 has y = 0.5).

```ts
import { CHARACTER_DEFAULTS } from "@toyart/engine";

world.spawn({
  name: { value: "player" },
  transform: { position: { x: 0, y: 0.5, z: 0 } },
  characterController: { movement: { mode: "platformer", jump: { airJumps: 1 } } },
  playerInput: {}, // engine.playerIntent fills characterIntent from the Actions
});
```

- **Who drives a character** is whoever writes `characterIntent`: `engine.playerIntent` for
  Entities with `playerInput`, AI and network code, tests. Presses are Tick stamps
  (`jumpPressedTick`, `dashPressedTick`); physics records what it used in `characterState` and
  never writes the intent, so re-stepping a Tick from the same data gives the same result.
- **Rapier does** slopes, steps, snap-to-ground and sliding along walls (one kinematic character
  controller per character, plus a second one for the platform carry). **Our state machine does**
  gravity, grounded state, coyote time, the jump buffer, variable jump height, apex hang, air
  jumps, wall slide and wall jump, dash and hit-stun (`src/controllers/`, pure and tested without
  Rapier).
- **Modes**: `platformer` (run along X, Z lane locked, wall slide/jump), `topDown` and
  `thirdPerson` (camera-relative XZ movement through `moveYawDeg`). A character of any mode in the
  `sideScroller` Perspective is Z-locked too.
- **Designers set `jump.height` and `jump.timeToApex`**; gravity and launch speed follow
  (`jumpPhysics`), with the launch speed compensated for the discrete Tick, so a held jump peaks
  at `jump.height` within 1 cm at any tick rate.
- **Timing windows** are inclusive Tick windows: coyote 0.1 s = 6 Ticks after the last grounded
  Tick, buffer 0.12 s = 7 Ticks before landing at 60 Hz. A buffered press fires in the landing
  Tick itself.
- **Lane lock**: a Z-locked character never leaves its lane and never passes through geometry.
  Geometry aligned with the lane (boxes, ramps rotated about Z, steps) behaves as without the lock;
  geometry not aligned with it (a wall yawed about Y) stops the character at first contact.

### Per-mode defaults

Each `movement` mode carries its own defaults, so `{ movement: { mode: "topDown" } }` already
yields every top-down default. `CHARACTER_DEFAULTS` holds the full data of each mode.

| Knob                                                    | `platformer`                                       | `topDown` | `thirdPerson` | Rationale                                                                                                          |
| ------------------------------------------------------- | -------------------------------------------------- | --------- | ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ground.maxSpeed`                                       | 7 m/s                                              | 6 m/s     | 6 m/s         | Storybook run 7 m/s, Diorama run 6 m/s (art-style docs)                                                            |
| `ground.acceleration` / `deceleration`                  | 70 / 90 m/s²                                       | 40 / 50   | 40 / 50       | Platformer reaches top speed in 0.1 s and stops in 0.08 s (skid ≈ 100 ms); planar modes feel weightier             |
| `ground.turnAcceleration`                               | 140 m/s²                                           | 80        | 80            | Reversing is twice as quick as starting                                                                            |
| `ground.directions`                                     | `analog`                                           | `analog`  | `analog`      | `eight` is opt-in for grid-like games                                                                              |
| `ground.turnSpeedDegPerS`                               | 1080 °/s                                           | 720       | 540           | Full reversal in 0.17 / 0.25 / 0.33 s                                                                              |
| `air.acceleration` / `deceleration`                     | 35 / 20 m/s²                                       | 20 / 10   | 20 / 10       | Air control weaker than ground, never zero                                                                         |
| `air.maxFallSpeed`                                      | 18 m/s                                             | 18        | 18            | Readable falls                                                                                                     |
| `jump.enabled`                                          | true                                               | **false** | true          | Pure top-down games do not jump                                                                                    |
| `jump.height` / `timeToApex`                            | 2.0 m / 0.38 s                                     | 1.2 / 0.3 | 1.8 / 0.4     | Platformer reaches 2 m ledges on the 1 m block grid: gravity 27.7 m/s², launch 10.76 m/s at 60 Hz (10.53 + g·dt/2) |
| `jump.fallGravityMultiplier`                            | 1.6                                                | 1.2       | 1.5           | Snappier fall than rise                                                                                            |
| `jump.releaseVelocityScale`                             | 0.5                                                | 0.5       | 0.5           | A tap reaches ≈ 31 % of the held apex (≤ 60 % exit bound, ≥ 20 % so it is still a hop)                             |
| `jump.apexSpeedThreshold` / `apexGravityMultiplier`     | 0.8 m/s / 0.5                                      | same      | same          | 6 Ticks (100 ms) of hang, inside storybook.md's 80–120 ms; adds ≈ 1 cm of height                                   |
| `jump.coyoteTime` / `bufferTime`                        | 0.1 / 0.12 s                                       | same      | same          | PHY-10, exit criterion (buffer supersedes ADR 0007's 0.1 s, ADR 0030)                                              |
| `jump.airJumps` / `airJumpHeight`                       | 0 / 1.5 m                                          | 0 / 1.0   | 0 / 1.4       | Double jump is opt-in                                                                                              |
| `jump.dropThroughTime`                                  | 0.25 s                                             | same      | same          | Clears a 0.3 m one-way cap at fall speed                                                                           |
| `wall.enabled`                                          | true                                               | false     | false         | Wall slide/jump is a platformer move (ignored in planar modes anyway)                                              |
| `wall.*` others                                         | slide 2.5 m/s, jump 1.8 m, away 6 m/s, lock 0.15 s | same      | same          | Slide slow enough to aim; lock stops an instant re-grab                                                            |
| `dash.enabled`                                          | false                                              | **true**  | false         | Top-down dash lanes (demo Tabletop)                                                                                |
| `dash.*` others                                         | 16 m/s, 0.18 s, cooldown 0.5 s, 1 air dash         | same      | same          | 11 Ticks × 16 m/s ≈ 2.93 m: crosses one 2.5 m dash-lane gap                                                        |
| shared: `height` / `radius`                             | 1.0 / 0.3 m                                        |           |               | Diorama player 1.0 m; Storybook 1.1 m fits with `height: 1.1`                                                      |
| shared: `slopeLimitDeg` / `stepHeight` / `snapDistance` | 45° / 0.3 m / 0.2 m                                |           |               | PHY-09; snap keeps contact down 22.5°/45° block-kit ramps at 7 m/s                                                 |
| shared: `pushMass`                                      | 40 kg                                              |           |               | Pushes 1 kg toy blocks; blocks heavier than ≈ 200 kg stop it                                                       |
| shared: `mass`                                          | 40 kg                                              |           |               | An 8 N·s `applyImpulse` changes the velocity by 0.2 m/s; use `applyKnockback` for readable hits                    |

### Known limits (documented, not worked around in M02)

- A character standing on another character cannot walk (Rapier kinematic ground); characters do
  not push each other.
- Z-locked characters stop at, and do not slide along, colliders that are not aligned with the
  lane.
- A platform spinning about Y does not carry a Z-locked rider (it turns underneath like a
  turntable). Side-scroller Levels use platforms on a path; a loop path in the XY plane carries a
  lane-locked rider exactly.

## Moving and one-way platforms

- `platformPath` drives a `kinematicPosition` body along waypoints (`pingPong`, `loop`, `once`,
  eased per segment, a pause at each waypoint) and/or spins it. Tween `platformPath.progress` with
  `speed: 0` to drive it from animation. On any other body kind it logs TAE6108.
- Riders are carried by the platform's exact pose delta (a second KCC pass with the platform
  excluded, so walls still stop them). Leaving a platform (jump, walk-off, drop-through) adds its
  velocity to the character's unless `inheritPlatformVelocity` is false.
- `collider.oneWay` colliders are passable from below and droppable with down + jump, for
  characters and dynamic bodies alike.

## Allocation rules (PERF-05 review checklist)

Engine-side physics code allocates nothing per Tick (gate: `src/physics_alloc_test.ts` on the
in-memory fake backend; Rapier's own JS glue is watched by the leak gate
`src/physics_leak_test.ts`).

- Reuse `{ x, y, z }` scratch objects for every Rapier vector argument and pass a `target` to every
  Rapier read.
- One `Ray` and one `Shape` per query kind per World; Collision Layer masks are cached by content.
- KCC filter predicates and hook objects are created once per character / World.
- Call `isSleeping()` (no allocation) before reading a dynamic body.
- No closures, arrays or object literals per Tick; iterate slot arrays by index.
- Per-Tick state written every Tick lives in typed-array backed vectors (`src/sync/float_vectors.ts`)
  or is written only when it changed: V8 boxes a fraction written into a `{ x, y, z }` object once
  that shared shape was generalized, and boxes a fraction passed to or returned from a call it does
  not inline. Hot helpers therefore take objects and read their numbers from fields.

**Rapier's step garbage (per registered body).** Rapier's own JS glue allocates on most calls, and
`world.step` alone allocates about 113–142 KiB per call with 200 bodies (measured with 0.21:
2.8 KiB with no bodies, about 203 KiB with 1,000 sleeping ones). The cost scales with every
**registered** body, sleeping ones included, because each step maps every body and collider handle
through JS callbacks: the course produces about 8.5 MB/s of short-lived garbage at 60 Hz. It is not
retained (the leak gate `src/physics_leak_test.ts` asserts that) and is watched through the course
bench p99 (`apps/sandbox/src/platformer_course_bench.ts`) and the e2e Frame-time report. Sleeping
does not make a body free: keep idle body counts low and remove off-screen props (despawn, or drop
their `rigidBody`/`collider`) instead of leaving thousands of them asleep in a Level.

## Colliders from Critical Data (PHY-21, PHY-23)

Pure builders over the decoded Critical Data types of `@toyart/core` (M12 §13.2); the engine's
`engine.criticalContent` spawns runtime Entities with them:

- `heightfieldFromTerrain(terrain, { stride })`: a `heightfield` collider with rows = columns =
  samples (z rows, x columns), size `{ 64, 1, 64 }`, centred on its Entity (place it at the Chunk
  centre, y 0). A ray at a sample hits `terrainHeightAt` within 1 mm.
- `proxyCollider(proxy)`: a Gameplay Object's box, sphere or capsule (full sizes), lifted by half its
  height to stand on the object's position; `none` gives null.
- `wallBoxes(layout)`: wall cells merged along x per row, full cell footprints, `wallHeight` tall.

## Open World streaming (M13, PHY-16, PHY-24)

- **Floating Origin shift.** When the `floatingOrigin` Resource's `version` changes (a Recenter by
  the engine's `engine.recenter`), `physics.sync` moves every body and static collider by the
  offset in the same Tick; velocities, sleeping state and contacts survive (tested at 20 km and
  1,000 km).
- **Streamed colliders.** Static colliders of an Open World Chunk exist only while it is in the
  simulate ring. `physicsStats(world).streamedColliderMs` reports the time the last Tick spent
  creating and removing colliders of Entities with `streamedChunk`; the engine carries it into the
  next Frame's activation budget.
- `freezeBody(world, entity, frozen)` sleeps and locks a dynamic body (Chunks leaving the simulate
  ring) and releases it again.

## Must NOT

- Be the source of truth: Rapier state is derived from Components every Tick.
- Render anything or import `@toyart/render`; read input (`characterIntent` is the only input).
- Import anything but `@toyart/core` statically (the layering test enforces it).

## Dependencies

- `@toyart/core`
- npm: `@dimforge/rapier3d-compat` (dynamic import in `src/backend/load_rapier.ts` only).

# M02 runtime API contract

- Status: accepted for implementation (milestone [M02 Physics and Character Controllers](../roadmap/m02-physics-and-controllers.md))
- Date: 2026-11-28
- Toolchain: Deno 2.9.5 (TypeScript 6.0.3), three.js 0.187.0, `@dimforge/rapier3d-compat` 0.21.0, .NET SDK 11.0.100

Several engineers implement M02 against this document **in parallel**. It fixes every new exported
name, signature, semantic rule, error code and test location in M02. The M01 contract
([m01-runtime-api.md](m01-runtime-api.md)) stays binding for everything this document does not
change; where they disagree, this document wins for M02, and §17 lists the doc fixes that ship in
the same change. Terms follow [CONTEXT.md](../../CONTEXT.md) exactly; the terms M02 adds are listed
in §17.

Approach in one paragraph: every Character Controller is built on Rapier's
`KinematicCharacterController` (KCC), with margins measured by probes; the game-feel layer (jump,
coyote, buffer, apex hang, wall jump, dash, stun) is a plain state machine over Component data on
top; every input to that machine is pure data (`characterIntent`), so Players, AI, recordings and
the future Prediction (M09) drive characters through one path; and determinism is checked with a
World hash, not only with an end position.

How to read the signatures (same rules as M01):

- Code blocks are the **public contract**. Implementations may add private helpers but must not add,
  rename or change public exports without updating this document.
- "Inside a phase" / "outside a phase" mean what M01 §3 says. "Tick `T`" is `ctx.time.tick` of the
  Tick being simulated (0-based); outside phases `time.tick` is the index of the **next** Tick.
- MUST, MUST NOT and "throws/logs TAEnnnn" are binding, and each one has a test (§15).
- Numbers marked **VERIFIED** were measured by a probe script on the reference machine (Windows x64,
  Deno 2.9.5 / V8 15.0) during the design; the probes live outside the repo and are summarized in
  §0.1.

## Contents

0. Decisions at a glance (0.1 probe results the design rests on)
1. Invariants
2. Packages and file layout
3. `@toyart/core` additions
4. `@toyart/physics`: world, bodies, colliders, layers, queries, events
5. `@toyart/physics`: Character Controllers
6. `@toyart/physics`: moving platforms, one-way platforms, joints, impulses, teleport, debug view
7. How physics meets Ticks, interpolation, the Floating Origin and structural changes
8. `@toyart/render`: camera rigs, shake, blends
9. `@toyart/input`: modifiers, Tick device, haptics, recording and replay
10. `@toyart/engine`: wiring, glue Systems, Level requests, replay helper, automation
11. Sandbox Levels, recordings and the demo slice (`apps/sandbox/`, `apps/demo/`)
12. Errors (TAE6xxx and new 1xxx/2xxx/3xxx/9xxx codes)
13. Cross-package seams
14. Usage examples
15. Tests, benches and Playwright plan
16. Implementation streams for parallel work
17. Doc, ADR and config changes shipped with M02
18. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic                  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rapier build           | **`@dimforge/rapier3d-compat@0.21.0`** (already pinned). Inlined WASM: no Vite plugin, no `.wasm` asset, works in `deno test` with the existing narrow permissions. Loaded only through a **dynamic `import()`** in `packages/physics/src/backend/load_rapier.ts`, typed by the hand-written, type-only `src/backend/rapier_types.ts` (like render's `three_types.ts`); no physics file has a static or `import type` edge to Rapier, so engine's static graph stays Rapier-free (ADR 0028).                                                       |
| Async WASM init        | Core `Plugin` gains an optional **`load(world, ctx): Promise<void>`**; `Simulation.load()` awaits every Plugin's `load` once, in registration order. `game.start()` awaits it (in parallel with the renderer in browsers) before loading the first Level. `createGame` stays synchronous (ADR 0028).                                                                                                                                                                                                                                               |
| Source of truth        | Components. Rapier bodies, colliders, joints and KCCs are derived state in a physics-owned slot map, created by query hooks, **compared every Tick** (no dirty flags, like render sync), destroyed on removal. No Rapier handle ever appears in Component data, events or query results.                                                                                                                                                                                                                                                           |
| Character core         | One Rapier **KCC per character** on a true Rapier kinematic body (`RigidBodyDesc.kinematicPositionBased()`, not the driven-dynamic mapping of `rigidBody.kind: "kinematicPosition"`) with a capsule. Rapier does slopes (`slopeLimitDeg` + 0.5° margin), steps (autostep + 0.05 m margin), snap-to-ground (no extra downward "stick" move: it stalls the KCC, VERIFIED) and wall sliding. **Our** code owns gravity, grounded/jump state, coyote, buffer, variable jump, apex hang, air jumps, wall slide/jump, dash and stun (ADR 0029).          |
| Feel layer             | A plain state machine over three Components: `characterController` (authored knobs), `characterIntent` (pure input data, never written by physics), `characterState` (runtime, written only by physics and the physics helpers). Pure functions in `src/controllers/`, tested without Rapier.                                                                                                                                                                                                                                                      |
| Intent edges           | Presses are **Tick stamps** (`characterIntent.jumpPressedTick`, `dashPressedTick`); physics records what it used in `characterState.jumpConsumedTick` / `dashConsumedTick`. Physics never writes intent, so re-stepping a Tick (M09) is idempotent.                                                                                                                                                                                                                                                                                                |
| Who drives a character | Whoever writes `characterIntent`. The engine glue System `engine.playerIntent` fills it from Actions for every Entity with the **`playerInput`** marker Component; AI, network and tests write it directly. Physics never imports `@toyart/input` (ADR 0029).                                                                                                                                                                                                                                                                                      |
| Controller modes       | `characterController.movement` is a variant on `mode`: `"platformer"`, `"topDown"`, `"thirdPerson"`. Every mode has the same knob groups with **its own defaults** (platformer run 7 m/s, top-down 6 m/s with jump off and dash on, third-person 6 m/s), exported as `CHARACTER_DEFAULTS`.                                                                                                                                                                                                                                                         |
| Timing windows         | Core `timer.windowTicks(time, seconds) = floor(seconds / fixedDelta + 1e-9)`: coyote 0.1 s = 6 Ticks, buffer 0.12 s = 7 Ticks at 60 Hz. Used by controllers and `Input.pressedWithin`.                                                                                                                                                                                                                                                                                                                                                             |
| Buffered landing       | A press buffered before landing fires **in the landing Tick itself** (the Tick whose move ends grounded). A press at L − 7 fires, at L − 8 does not (60 Hz).                                                                                                                                                                                                                                                                                                                                                                                       |
| Kinematic bodies       | `kinematicPosition`/`kinematicVelocity` are **driven dynamic bodies** inside Rapier (gravity 0, dominance 127, no sleep, velocity set every Tick from the target), because the KCC cancels walking on Rapier kinematic bodies (VERIFIED 0.05 m instead of 1.5 m). Their **solver groups exclude static colliders**, so a lift touching a shaft wall is never stopped by contact response.                                                                                                                                                          |
| Moving platforms       | `platformPath` Component (waypoints, speed, ease, pause, spin; tweenable `progress`) evaluated in `tick` before the step. Riders are carried by a **second KCC pass** with the carrier excluded (VERIFIED drift 0.21 mm over 10 s at 45°/s). Spin about Y does not carry a Z-locked rider (turntable), so side-scroller Levels use path platforms. Leaving a carrier adds its velocity to the character's (`inheritPlatformVelocity`, default true).                                                                                               |
| One-way platforms      | `collider.oneWay`, any shape (the rule reads the cached AABB top). Characters: KCC `filterPredicate`. Dynamic bodies: a sticky per-pair Rapier contact hook fed from a JS cache filled before the step.                                                                                                                                                                                                                                                                                                                                            |
| Axis Locks             | `rigidBody.axisLocks: "perspective" \| "none" \| "custom"`. `sideScroller` locks Z translation and X/Y rotation; `topDown` locks X/Z rotation. **Writeback never writes a locked axis**, so `transform` keeps the lane bit-exactly. Z-locked characters use the **lane-locked move** (§5.3): a KCC result that leaves the lane is replaced by the translation up to the first out-of-lane collision, so geometry not aligned with the lane stops them instead of sliding them off the lane.                                                        |
| Perspective            | Moves to core: type `Perspective` + Resource `perspective` (`current`, `version`, `set`; unknown value TAE1114). Engine sets it from `createGame({ perspective })` and from the new optional `LevelDefinition.perspective`. Render reads the Resource (the M01 `RenderPluginOptions.perspective` is removed).                                                                                                                                                                                                                                      |
| Collision layers       | Named layers (16 max) with an **ignore-pair list** (everything collides except listed pairs; symmetric by construction). Typed by declaration merging (`interface CollisionLayers`). Defaults: `world, player, npc, prop, pickup, trigger`. Camera avoidance hits `cameraBlockingLayers` (default `["world"]`).                                                                                                                                                                                                                                    |
| Queries                | On the `physics` Resource: `raycast`, `shapeCast`, `overlap`; options `{ layers, exclude, includeSensors }` passed directly (bitmasks cached by layer-list **content**, never by object identity). Results are Entities with float64 World Positions. Queries reflect the **last completed Rapier step**.                                                                                                                                                                                                                                          |
| Events                 | `triggerEntered/Exited`, `contactStarted/Ended`, `contactImpact`, `characterLanded`, `characterJumped`. Physics tracks active pairs and **synthesizes** `triggerExited`/`contactEnded` (`reason: "despawned" \| "disabled"`) on despawn or collider removal. Each Tick's events are **sorted by `(a, b)`** per type before the cap (64); exits are never capped.                                                                                                                                                                                   |
| Settle step            | After every Level load, engine runs **`physics.settle()`**: one regular Rapier step plus writeback, outside phases, so queries and controllers see the Level from Tick 0. **Every** `world.step` (Tick, settle, post-rebuild settle) passes both the `EventQueue` and the one hooks object.                                                                                                                                                                                                                                                        |
| Schedule               | `tick`: `physics.sync → physics.controllers → physics.step`, members of label `physics` **and** the trailing label `phaseEnd`, so every other `tick` System runs before physics with no declaration. `postTick`: `physics.writeback` (label `physicsWriteback`), `physics.debugDraw`.                                                                                                                                                                                                                                                              |
| Jump numbers           | Designers set **`jump.height` and `jump.timeToApex`**; gravity and launch speed are derived (`jumpPhysics`), with the launch speed compensated for the discrete Tick (`+ g·dt/2`) so a held jump's apex equals `jump.height` within 1 cm (without it: 1.915 m instead of 2 m, VERIFIED). Coyote 0.1 s, buffer **0.12 s** (features.md and the exit criterion win; ADR 0030 supersedes ADR 0007's 0.1 s buffer number).                                                                                                                             |
| Cameras                | `camera.rig`: `auto, threeQuarter, sideScroller, follow, orbit, free` (`auto` keeps M01's three-quarter rig for `full3d` and `topDown`). Per-camera `rigSettings` (distance, pitch limits, spring) for the 3D rigs; `zoomPunch` next to `trauma`. Yaw, pitch, zoom, trauma and zoom punch are **Component data written in Tick phases** (look input → `engine.cameraControl`), so camera-relative movement replays exactly. Rig springs, framing state and shake noise stay derived render state; rig math is pure and headless-tested (ADR 0032). |
| Camera ↔ physics seam  | Render never imports physics. Engine passes `createRenderPlugin({ cameraPhysics })`, a late-bound seam bound to the World in the engine Plugin's `setup`: `castSphere` (avoidance), `grounded` and `groundY` (side-scroller framing targets the ground height, not `target.y`).                                                                                                                                                                                                                                                                    |
| Input feel             | `Input` gains `pressedWithin`, `heldFor`, `tapped`, `doubleTapped`, `chordPressed`, `consume`. Resource `haptics` (`thud`, `tick`, `buzz`, `intensity`, `muted`) dispatches **at most one strongest effect per Frame** in `postRender`. `GameInput` gains recording and replay of latched per-Tick values, including the new Tick-latched `Input.tickDevice` that camera look scaling reads (ADR 0031).                                                                                                                                            |
| Level switching        | Engine Resource `level` with `request(level)`: the switch runs at the **Tick boundary** (core `simulation.afterTick`), never at a Frame boundary, so a replay that crosses a portal is identical headless and in the browser.                                                                                                                                                                                                                                                                                                                      |
| Determinism check      | Core `hashWorld(world)` (MurmurHash3 over a canonical encoding of every Component), `game.stateHash()`, `__toyart.stateHash()`. Engine `replayRecording()` replays from a fresh headless Game. QA-14 compares the hash **and** the end position (1e-4 m).                                                                                                                                                                                                                                                                                          |
| Default Actions        | `dash` becomes an input default (`ShiftLeft`, `ShiftRight`, `Gamepad.R1`). demo-game.md's `Gamepad.R` is corrected to `Gamepad.R1`. Drop-through is down + jump on `move` (no new Action).                                                                                                                                                                                                                                                                                                                                                         |
| Allocation (PERF-05)   | Engine-side physics code allocates nothing per Tick: gated against an in-memory **fake backend**. Rapier's own JS glue allocates per call (VERIFIED: `world.step` ≈ 113–142 KiB with 200 bodies, **per registered body, sleeping ones included**, ≈ 8.5 MB/s at 60 Hz); a separate **leak gate** with real Rapier asserts no retained growth; the course bench and e2e report step-time and Frame-time spikes.                                                                                                                                     |

### 0.1 Probe results the design rests on

From the Rapier research brief (20 probes) and the design probes:

| Finding (VERIFIED unless marked)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Consequence in this contract                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Scene queries and the KCC see nothing before the first `world.step()` and lag one step behind created/moved colliders. A `timestep = 0` step breaks queries.                                                                                                                                                                                                                                                                                                                                                                     | Invariant P4; `physics.settle()` after every Level load (§4.11).                                            |
| KCC on a Rapier kinematic body: walking 1 m/s for 1.5 s moved 0.05 m; a still character on a kinematic platform rotating 45°/s drifted 0.88 m in 10 s.                                                                                                                                                                                                                                                                                                                                                                           | Kinematic kinds are driven dynamic bodies (§4.3, ADR 0029).                                                 |
| Driven dynamic platform: one-pass carry through the KCC drifted 0.32 m in 10 s. Two-pass carry (own move, then carry with the carrier excluded, both from the same start pose) drifted **0.21 mm** (45°/s), 0.07 mm (90°/s), 0.09 mm (45°/s + 2 m travel), 0.06 mm (45°/s + 1 m bob).                                                                                                                                                                                                                                            | Two-pass carry (§6.1).                                                                                      |
| KCC: 45° with limit 45° stalls; limit 45.5° climbs 45°; 50° blocked at the toe. Autostep (0.35, 0.2) climbs 0.30 m and blocks 0.45 m; without autostep 0.10 m blocks.                                                                                                                                                                                                                                                                                                                                                            | `SLOPE_MARGIN_DEG = 0.5`, `STEP_MARGIN = 0.05` (§5.3).                                                      |
| `computedGrounded()` is true within ~offset + 3 cm regardless of the move direction.                                                                                                                                                                                                                                                                                                                                                                                                                                             | Our grounded rule ignores it while rising (§5.5).                                                           |
| A downward "stick" (desired y −0.02 m) together with snap-to-ground 0.2 m stalls the KCC: flat floor at 2 m/s, 66/240 Ticks without X movement and the capsule 1 cm inside the floor; 45° climbs 0.004 m instead of 1.063 m in 4 s; a 0.3 m step blocks. Stick 0 with snap: 0 stalls, 0 non-grounded Ticks on flat ground and down 22.5°/45° ramps at 7 m/s, every slope/step margin holds. The ground collision is then reported only on some Ticks.                                                                            | No stick (§5.5 step 8); ground from the collisions, else a downward cast, else the previous value (step 9). |
| Zeroing only the desired Z of a KCC move does not keep the lane against a wall yawed 30° (z = 26 m after 600 Ticks); zeroing the applied Z tunnels through it. A Z-locked dynamic box under 50 impacts stays at `fround(0.3)` (max error 1.2e-8).                                                                                                                                                                                                                                                                                | Lane-locked move with first-collision fallback (§5.3).                                                      |
| A Z-clamped rider on a disc spinning about Y is not carried (4.19 m drift at 45°/s over 600 Ticks); unclamped riders drift 0.1 mm.                                                                                                                                                                                                                                                                                                                                                                                               | Spin platforms are for planar modes; side-scroller Levels use circling paths (§6.1, §11.1).                 |
| With the §5.5 order (gravity before the move), launch speed `2h/T` peaks at 1.915 m for `h = 2` (platformer defaults); tap apex 30.5 %; one-way caps with top ≥ 1.95 m are never landed on.                                                                                                                                                                                                                                                                                                                                      | Launch speed `+ g·dt/2` (§5.4); course caps at 1.5 / 3 / 4.5 m (§11.1).                                     |
| KCC treats sensors as walls by default and ignores the collider's own groups.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Always `EXCLUDE_SENSORS` + explicit `filterGroups` (§5.3).                                                  |
| Kinematic vs fixed pairs emit no sensor events by default.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Character colliders get `ActiveCollisionTypes.ALL` (§5.3).                                                  |
| A sensor on a body passing through a static sensor (`DEFAULT \| KINEMATIC_FIXED`) does emit collision events (start Tick 34, stop Tick 86).                                                                                                                                                                                                                                                                                                                                                                                      | The drain drops sensor–sensor pairs (§4.8 rule 6).                                                          |
| `solverGroups` keep contacts and events but apply no force.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Driven bodies ignore static colliders in the solver (§4.3).                                                 |
| Hooks run only when an `EventQueue` is passed; calling Rapier inside a hook poisons the World. Conversely, with any `FILTER_CONTACT_PAIRS` collider, `step(queue)` without the hooks object throws inside WASM (`Cannot read properties of null (reading 'bind')`). With both, the sticky one-way rule works (one hook call per pair per step, none once asleep).                                                                                                                                                                | Every `world.step` passes the queue **and** the hooks object (§4.11); hooks read JS caches only (§6.2).     |
| Touching a removed body/collider is a WASM panic that poisons the World; stale handles resolve to new objects.                                                                                                                                                                                                                                                                                                                                                                                                                   | Slot map is the only path to Rapier objects; poison → rebuild (§7.5).                                       |
| Axis locks clamp responses but not user-set velocity; the locked Z stays bit-identical for 600 steps under impacts.                                                                                                                                                                                                                                                                                                                                                                                                              | Engine zeroes locked components on every velocity write (§4.3).                                             |
| Same scene hashes identically in Deno and Chromium; snapshot/restore exact.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | QA-14 hash check headless and in Chromium (§9.4, §10.5).                                                    |
| JS allocation per call (200 awake boxes): `translation(target)` 41 B, `setLinvel` 180 B, KCC move + reads 401 B, `castRay` 1,248 B. `world.step(queue, hooks)` (5 windows of 10 steps, `--expose-gc`): 0 bodies 2.8 KiB, 200 awake 113–142 KiB, 200 asleep 141.6–142.0 KiB, 1,000 asleep ≈ 203 KiB; the cost scales with **registered** bodies because `World.step()` maps new/removed bodies and colliders over every handle with JS callbacks. Retained growth over 1,000 Ticks of the course scene: +57.8 KiB (0.41 ms/Tick). | PERF-05 policy (§15.4): fake-backend gate, leak gate (< 256 KiB), spike reporting.                          |
| Step cost: 100 awake bodies 0.42 ms, 500 1.87 ms, 1000 3.85 ms; 50 characters with autostep among 200 boxes 0.86 ms/Tick.                                                                                                                                                                                                                                                                                                                                                                                                        | 200 toy blocks fit PERF-01 (simulation ≤ 4 ms) with a wide margin.                                          |
| Vite production build: compat chunk 4,333 kB raw / 1,669 kB gzip, import 112–127 ms, `init` 9–23 ms. `deno task dev` not probed.                                                                                                                                                                                                                                                                                                                                                                                                 | Own chunk via dynamic import, `chunkSizeWarningLimit: 4500`, day-1 dev check.                               |
| `debugRender()` returns fresh arrays each call (≈ 110 KB for 51 colliders).                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Debug view draws primitives from slot data; `debugRender` only for hulls, trimeshes, heightfields (§6.6).   |

---

## 1. Invariants

M01's invariants 1–9 still hold. M02 adds these, each enforced by the test named in brackets (§15).

- **P1. Components are the source of truth.** Rapier objects are derived state reachable only through
  the physics slot map. No Component field, event payload, query result or automation result contains
  a Rapier handle or object. [`body_sync_test.ts`: every physics Component round-trips JSON; a
  despawn/respawn of the same data rebuilds identical bodies]
- **P2. One conversion point.** World Positions ↔ Rapier translations go only through
  `toOriginRelative`/`fromOriginRelative` in `src/sync/origin_convert.ts`. [`origin_convert_test.ts`
  greps `packages/physics/src/` for other users of the helpers]
- **P3. Physics runs in Tick phases (and `settle`) only.** `world.step`, KCC moves and body writes
  happen in `physics.sync`, `physics.controllers`, `physics.step`, `physics.writeback` and
  `physics.settle()`/`reset()` (outside phases); query hooks create and remove bodies at flushes.
  Frame phases may run read-only queries (camera avoidance) but never step, move or write Rapier
  state. [`physics_plugin_test.ts` schedule assertions; the camera seam exposes only reads]
- **P4. Query staleness is part of the contract.** `raycast`, `shapeCast`, `overlap` and the KCC see
  the world as of the last completed Rapier step (a Tick's `physics.step` or `settle`): bodies
  created, teleported or resized since then are not visible until the next step.
  [`rapier_queries_test.ts` "a collider spawned this Tick is hit only after the next physics.step"]
- **P5. Writeback never writes a locked translation axis.** A body or character whose Z translation is
  locked keeps `transform.position.z` bit-identical to its lane; a Z-locked character's moves never
  leave the lane and never pass through geometry (lane-locked move, §5.3). [`axis_locks_test.ts`,
  exit criterion; `controllers/character_lane_test.ts`]
- **P6. Hooks are pure JS.** Rapier physics hooks and KCC filter predicates read only JS-side caches
  filled before the call; they never call a Rapier method. [`one_way_test.ts` runs with a Proxy
  backend that throws on any Rapier call inside a hook]
- **P7. Intent is input.** Physics never writes `characterIntent`; it writes `characterState`,
  `transform` and body velocities. Running the controllers twice on the same Component data and
  intent gives the same result. [`feel_step_test.ts` "re-stepping a Tick from copied data is
  idempotent"; `character_intent_test.ts` freezes the intent object]
- **P8. Determinism.** Physics adds no wall-clock, `Math.random` or iteration-order dependence: slots
  are iterated in query order, each Tick's physics events are sorted per type, Level switches happen
  at Tick boundaries. Same build, Seed, Plugins, Level and input → identical `hashWorld` after any
  number of Ticks, headless and in a browser, whatever the `step(n)` chunking.
  [`physics_determinism_test.ts`, `apps/sandbox/src/replay_test.ts`, `platformer.e2e.ts`]
- **P9. No frame-phase System writes Component data Tick Systems read** (M01 invariant 6, restated for
  cameras): camera yaw, pitch, zoom, trauma and zoom punch are written only by Tick Systems, and
  what they compute from input depends only on Tick-latched input (`Input.tickDevice`, never the
  Frame-current `input.device`); rig springs, framing state, blends and shake offsets live in
  render. Haptic dispatch is a Frame side effect that writes no Component data.
  [`camera_control_test.ts`; review rule for `packages/render/src/backend/rigs/`]
- **P10. Layering.** `physics` imports only `@toyart/core` and (dynamically, in `load_rapier.ts`
  only) Rapier; Rapier's types come from the hand-written, type-only `src/backend/rapier_types.ts`,
  and no physics file has a static `import` or `import type` of `@dimforge/rapier3d-compat`.
  `render` imports only `core` and `style`. `@toyart/engine`'s static import graph (code and type
  edges) contains neither `three` nor `@dimforge/rapier3d-compat`. [`layering_test.ts`]

---

## 2. Packages and file layout

```text
core  <-  style  <-  render
  ^   <-  input        ^
  ^   <-  animation ---+
  ^   <-  physics  (+ dynamic import of @dimforge/rapier3d-compat)
engine -> core, style, input, animation, physics, render       (editor: dynamic import only)
apps/sandbox, apps/demo -> @toyart/engine only (sandbox tests may also import packages' public mod.ts)
```

`physics` imports nothing but `@toyart/core`. The glue between Actions, cameras and Character
Controllers lives in engine (§10). The layering test gets `physics: ["core"]` in
`ALLOWED_PACKAGE_IMPORTS` and two new rules: no `@dimforge/rapier3d-compat` module in engine's
static graph (code and type edges), and no static or type-only Rapier specifier in
`packages/physics/` outside the dynamic import in `load_rapier.ts` (§15.3). Every package keeps `mod.ts` as re-exports only, plus its `*Info` and `*Errors`.

### `packages/core/` (additions only)

```text
src/perspective.ts              Perspective, PERSPECTIVES, PerspectiveState, Resource "perspective" (§3.2)
src/core_plugin.ts              + registers Resource "perspective" from SimulationOptions.perspective (§3.2)
src/errors/core_errors.ts       + TAE1114 invalidPerspective                                (§12)
src/schedule/plugin.ts          + Plugin.load, definePlugin({ load })                       (§3.1)
src/loop/simulation.ts          + Simulation.load(), loaded, afterTick(), SimulationOptions.perspective (§3.1, §3.3)
src/loop/time.ts                + timer.windowTicks                                         (§3.4)
src/ecs/hash_world.ts           hashWorld, HashWorldOptions                                 (§3.5)
src/ecs/schema.ts               + Unit members "N", "N*s", "kg/m3"                          (§3.7)
src/math/quat.ts                + conjugate, normalize, fromAxisAngle                       (§3.7)
src/debug/debug_draw.ts         + DebugDraw.orientedBox, capsule, circle                    (§3.6)
src/perspective_test.ts, src/loop/simulation_load_test.ts, src/loop/after_tick_test.ts,
src/ecs/hash_world_test.ts, additions to timer_test.ts, debug_draw_test.ts, math tests
```

### `packages/physics/`

```text
mod.ts                               re-exports only (§4.10)
src/package_info.ts                  physicsInfo (moved from the stub's mod.ts)
src/physics_errors.ts                TAE6xxx catalog (§12)
src/physics_options.ts               PhysicsOptions, defaultPhysicsOptions, resolvePhysicsOptions -> ResolvedPhysicsOptions (internal; validation)
src/collision_layers.ts              CollisionLayers, CollisionLayer, DEFAULT_COLLISION_LAYERS,
                                     DEFAULT_IGNORED_LAYER_PAIRS, layer table -> interaction groups (pure)
src/components/rigid_body.ts         RigidBody
src/components/collider.ts           Collider
src/components/character_controller.ts   CharacterController, CHARACTER_DEFAULTS
src/components/character_state.ts    CharacterState
src/components/character_intent.ts   CharacterIntent
src/components/platform_path.ts      PlatformPath
src/components/joint.ts              Joint
src/contact_events.ts                TriggerEntered, TriggerExited, ContactStarted, ContactEnded, ContactImpact
src/character_events.ts              CharacterLanded, CharacterJumped
src/physics_world.ts                 PhysicsWorld (Resource "physics"), RaycastHit, ShapeCastHit,
                                     QueryShape, QueryOptions, PhysicsStats
src/physics_plugin.ts                createPhysicsPlugin (Systems, Resource, setup, load)
src/impulses.ts                      applyImpulse, applyKnockback, explode, ExplodeOptions
src/teleport.ts                      teleport, TeleportOptions
src/jump_physics.ts                  jumpPhysics, launchSpeedFor, JumpPhysics (pure)
src/backend/rapier_types.ts          hand-written type-only declarations of the Rapier 0.21 members the backend
                                     uses (like render's three_types.ts); RapierModule types the dynamic import
src/backend/load_rapier.ts           the only `import("@dimforge/rapier3d-compat")`, cast to RapierModule; cached promise
src/backend/physics_backend.ts       PhysicsBackend: internal seam between Systems and Rapier (§16.2)
src/backend/rapier_backend.ts        Rapier World, EventQueue, step, settle, reset, hooks, poison detection
src/backend/rapier_bodies.ts         body/collider descriptors from Components; driven bodies; solver classes
src/backend/rapier_shapes.ts         shape building, auto-fit from mesh, compound
src/backend/rapier_queries.ts        raycast, shapeCast, overlap (reused Ray/Shape objects, layer-mask cache)
src/backend/rapier_character.ts      KCC wrapper: two-pass move, lane-locked move, collision classification, ground cast
src/backend/rapier_joints.ts         joint creation and motor/limit updates
src/backend/rapier_events.ts         drain, pair tables, synthesized exits, sort, per-Tick caps
src/backend/one_way.ts               sticky contact hook + KCC predicate caches
src/backend/rapier_debug.ts          debugRender lines for hulls, trimeshes and heightfields only
src/sync/body_sync.ts                query hooks, slots, compare-every-Tick, teleport detection
src/sync/origin_convert.ts           the only World Position <-> Rapier conversion (invariant P2)
src/sync/origin_shift.ts             shift every body when floatingOrigin.version changes (PHY-16 seam)
src/systems/sync_system.ts           physics.sync
src/systems/controller_system.ts     physics.controllers
src/systems/step_system.ts           physics.step
src/systems/writeback_system.ts      physics.writeback
src/systems/debug_system.ts          physics.debugDraw (primitives from slot data)
src/controllers/feel_step.ts         stepCharacter: the per-Tick state machine (pure, §5.5)
src/controllers/horizontal.ts        accel/decel/turn, planar wish direction, 8-direction snap, facing
src/controllers/jump.ts              jump, coyote, buffer, variable height, apex hang, air jumps
src/controllers/wall.ts              wall slide and wall jump
src/controllers/dash.ts              dash and cooldown
src/controllers/stun.ts              knockback / hit-stun state, knockbackCharacter()
src/platforms/platform_path_eval.ts  samplePlatformPath (pure), progress advance, pause, spin
src/platforms/carry.ts               carryDelta, carrierVelocity (pure)
src/testing/fake_backend.ts          allocation-free PhysicsBackend double (flat ground, AABB boxes, queries,
                                     event buffers); delegates moveCharacter to fake_character.ts
src/testing/fake_character.ts        the fake's character resolution against flat ground and AABB boxes
src/testing/physics_test_plugin.ts   createPhysicsPluginWithBackend (§16.2) and test fixtures (names prefixed `physicsTest`)
src/physics_bench.ts                 deno bench (report only)
src/physics_alloc_test.ts            PERF-05 gate with the fake backend
src/physics_leak_test.ts             PERF-05 leak gate with real Rapier
*_test.ts next to each source file with behaviour
```

Implementation note (stream P1): the backend-independent slot logic is shared by the Rapier and
the fake backend, so the PERF-05 fake gate covers it: `src/sync/slot_record.ts` (SlotRecord:
desired kind, rebuild test, known values for external writes, Axis Locks, lane),
`src/sync/snapshots.ts` (allocation-free comparison of the built-from values),
`src/sync/axis_locks.ts`, `src/sync/writeback.ts`, `src/sync/event_buffers.ts`,
`src/sync/impulse_queue.ts` and `src/sync/float_vectors.ts` (Float64Array-backed vectors for
state written every Tick). The Rapier side adds `src/backend/rapier_host.ts` (what the helper
modules see of the backend), `rapier_update.ts` (in-place updates and external writes) and
`rapier_drive.ts` (driven-body velocities, one-way cache); the emitted-pair table, sorting and
caps are backend-independent in `src/systems/event_delivery.ts`; the Resource implementation is
`src/physics_world_state.ts`; `src/testing/fake_queries.ts` holds the fake's queries.

### `packages/render/` (additions)

```text
src/components.ts                    + Camera fields rig, pitchDeg, priority, collision, lookInput,
                                       trauma, zoomPunch, bounds, rigSettings, blendSeconds (§8.1)
src/camera/rig_defaults.ts           CameraRigName, CAMERA_RIG_DEFAULTS (pure data)
src/camera/rig_settings.ts           FollowSettings, resolveFollowSettings (pure)
src/camera/active_camera.ts          selectActiveCamera, resolveCameraRig, activeCameraYawDeg (pure, three-free)
src/camera/side_scroller_framing.ts  SideScrollerFraming, SideScrollerInput, create/stepSideScrollerFraming
src/camera/follow_pose.ts            followPose, avoidCollision (pure)
src/camera/shake.ts                  traumaShake, zoomPunchFovScale (pure, deterministic noise)
src/camera/blend.ts                  blendPose (pure)
src/render_plugin.ts                 + RenderPluginOptions.cameraPhysics, CameraPhysics; - perspective option
                                       (removed by stream 0, §16.1; render reads the core Resource)
src/renderer.ts                      + Renderer.shakeScale
src/backend/camera_rig.ts            becomes the dispatcher: active camera, rig selection, blend, shake
src/backend/rigs/three_quarter_rig.ts   M01 behaviour moved here unchanged
src/backend/rigs/side_scroller_rig.ts
src/backend/rigs/follow_rig.ts       follow and orbit (shared geometry)
src/backend/rigs/free_rig.ts
src/render_errors.ts                 + TAE2007 invalidCameraSettings
```

### `packages/input/` (additions)

```text
src/input_names.ts                   + dash in InputActions
src/default_bindings.ts              + dash: ["ShiftLeft", "ShiftRight", "Gamepad.R1"]; tapSeconds, doubleTapSeconds
src/action_timing.ts                 per-Action Tick counters behind the modifiers (§9.2)
src/haptics.ts                       Haptics, HapticPreset, HapticPattern, HAPTIC_PRESETS, Resource "haptics"
src/haptics_system.ts                input.haptics (postRender): strongest request per Frame
src/devices/device_targets.ts        + GamepadLike.vibrationActuator?, DeviceTargets.vibrate?
src/recording/input_recording.ts     InputRecording, INPUT_RECORDING_FORMAT, parseInputRecording
src/recording/recorder.ts            latch-side recorder (sparse changes, incl. tickDevice)
src/recording/replayer.ts            latch-side replay (overrides devices, injections and tickDevice)
src/input_errors.ts                  + TAE3006, TAE3007, TAE3008, TAE3009
```

`input_state.ts` (700 lines, DEV-06 ceiling) only gains `tickDevice` (latched from `device` at the
latch step) and calls into `action_timing.ts`, `recorder.ts` and `replayer.ts` at its latch step;
the logic lives in the new files.

### `packages/engine/` (additions)

```text
src/game_options.ts                  + physics?: PhysicsOptions; Perspective re-exported from core
src/game.ts                          + GameBase.physics, stateHash(); BrowserGame.debug.physics
src/resolve_options.ts               + physics Plugin in collectPlugins; cameraPhysics seam
src/create_game.ts                   - render `perspective:` option (stream 0); + seam created, Simulation perspective
src/level.ts                         + LevelDefinition.perspective; loadLevelNow (internal, sync)
src/level_control.ts                 Resource "level" (LevelControl); requests run at simulation.afterTick
src/player_input.ts                  PlayerInput marker Component
src/replay.ts                        replayRecording, ReplayOptions, ReplayResult
src/glue/player_intent_system.ts     engine.playerIntent (tick)
src/glue/camera_control_system.ts    engine.cameraControl (tick)
src/glue/camera_zones.ts             CameraZone Component, engine.cameraZones (postTick)
src/glue/camera_physics_seam.ts      createCameraPhysicsSeam: late-bound CameraPhysics over the physics Resource
src/automation.ts                    + stateHash, raycast, physicsDebug, input recording/replay
src/dev/debug_overlay.ts             + physics rows; F4 toggles the physics debug view
src/engine_errors.ts                 + TAE9007, TAE9008
```

### `apps/sandbox/` (additions)

```text
main.ts                              ?level= selects the Level, ?paused=1 pauses before start (sandbox-owned);
                                     createGame({ input: sandboxInputOptions, ... })
src/sandbox_input.ts                 sandboxInputOptions (level Actions + Digit1..4) and the InputActions augmentation
src/hello_level.ts                   + perspective: "topDown" (so Digit1 restores it after another Level)
src/levels/platformer_course.ts      platformerCourse(options) -> LevelDefinition (sideScroller)
src/levels/topdown_yard.ts           topdownYard (topDown)
src/levels/thirdperson_park.ts       thirdpersonPark (full3d)
src/levels/block_kit.ts              graybox helpers: block, ramp, step, oneWay, movingPlatform, circlePoints, toyBlock
src/levels/levels_by_name.ts         sandboxLevels: Record<string, LevelDefinition>
src/sandbox_physics_plugin.ts        Plugin "sandboxPhysics": Level switching on the level Actions, gear counter, landing rumble
recordings/platformer-course.input.json
recordings/topdown-yard.input.json
recordings/thirdperson-park.input.json
recordings/input_scripts.ts          readable scripted inputs the recordings are made from
recordings/make_recordings.ts        `deno task recordings`: run scripts headless, record, store expect
src/replay_test.ts                   QA-14
src/platformer_course_test.ts, src/topdown_yard_test.ts, src/thirdperson_park_test.ts
src/platformer_course_bench.ts       200 toy blocks + player, step(1) cost (mean, p99, max)
e2e/platformer.e2e.ts                Playwright: replay in Chromium, same hash and end position as headless
```

### `apps/demo/` (new; public API only)

```text
deno.json                            tasks dev, build (npm:vite), like the sandbox; added to the root workspace
index.html, vite.config.ts           same shape as the sandbox (port 5174, chunkSizeWarningLimit 4500)
main.ts                              createGame({ container: "#game", plugins: [demoPlugin], level: tabletop })
src/components.ts                    Gear, Portal (+ augmentation of "@toyart/engine")
src/demo_plugin.ts                   Plugin "demo": gear pickup, portals, landing rumble, progress Resource
src/progress.ts                      Resource "progress": names of collected gears, all Levels (§11.3)
src/levels/tabletop.ts               Graybox Tabletop (topDown)
src/levels/shelf_one.ts              Shelf 1 (sideScroller)
src/levels/demo_levels.ts            demoLevels: Record<string, LevelDefinition> (portal targets)
src/levels/graybox.ts                the demo's own small shape helpers (no import from apps/sandbox)
src/player.ts                        windupPlayer(mode, position): SpawnData
src/demo_smoke_test.ts               headless smoke test of the slice
src/demo_imports_test.ts             import rule (§11.3)
e2e/demo.e2e.ts                      one Playwright path: tabletop dash -> gears -> portal -> shelf gear
```

---

## 3. `@toyart/core` additions

### 3.1 Async Plugin loading

```ts
// src/schedule/plugin.ts (additive)
export interface Plugin {
  // ...every M01 member unchanged...
  /**
   * Optional async preparation (WASM, workers, large tables). Runs once per Simulation, after every
   * `setup`, outside phases, awaited by `Simulation.load()` in Plugin registration order (one at a
   * time, so logs and failures are deterministic). Systems of a Plugin whose load has not finished
   * must treat their Plugin as "not ready" and do nothing.
   */
  readonly load?: (world: World, ctx: PluginContext) => Promise<void>;
}
export function definePlugin(definition: {
  // ...M01 fields...
  readonly load?: Plugin["load"];
}): Plugin;

// src/loop/simulation.ts (additive)
export interface Simulation {
  // ...M01 members...
  /**
   * Run every registered Plugin's `load` once, in registration order. Later calls return the same
   * promise. Rejects with the first failing Plugin's error (the remaining loads do not run).
   * Outside phases only (TAE1110). After dispose(): TAE1111.
   */
  load(): Promise<void>;
  /** True once load() resolved (true at once when no Plugin has `load`). */
  readonly loaded: boolean;
}
```

Rules:

- `step`/`advance` before `load()` resolved are allowed (M01 allows stepping before `start()`); each
  Plugin decides what "not ready" means. Physics skips its Systems and logs TAE6001 once.
- A Plugin's disposer (returned by `setup`) also runs when `load` is still pending; the Plugin must
  tolerate a load that resolves after dispose (physics frees the Rapier World it just created).

Implementation note (stream 0): a `dispose()` while loads are pending starts no further Plugin
load; the promise of `load()` then resolves (it does not reject) and `loaded` stays false. A
Plugin's `setup` and `load` receive the same `PluginContext` object.

Implementation note (review): a rejected `load()` can be retried. The Simulation forgets the
rejected promise, and the next `load()` starts again with the Plugin whose load failed (loads that
resolved do not run again), so a `start()` that failed with TAE6002 (for example a network hiccup
while the Rapier chunk loads) can be retried on the same Game, as `game.start()` and
`loadRapier()` already allow.

### 3.2 Perspective

```ts
// src/perspective.ts
/** How a Game World is viewed and constrained (CONTEXT.md). Moved from engine; engine re-exports it. */
export type Perspective = "full3d" | "topDown" | "sideScroller";
export const PERSPECTIVES: readonly Perspective[]; // ["full3d", "topDown", "sideScroller"]

/** Resource "perspective": the current Perspective. Engine sets it from options and per Level. */
export interface PerspectiveState {
  readonly current: Perspective;
  /** Increments on every change, so derived state (Axis Locks, camera rigs) can compare cheaply. */
  readonly version: number;
  /** Outside phases or inside a phase; takes effect at once. A value not in PERSPECTIVES throws TAE1114 (did-you-mean). Same value: no version change. */
  set(perspective: Perspective): void;
}
// ResourceTypes.perspective = PerspectiveState; registered by corePlugin (src/core_plugin.ts).
// SimulationOptions gains `perspective?: Perspective` (default "full3d"); an unknown value is one
// more problem of createSimulation's options validation (TAE1112), so createGame({ perspective })
// fails the same way. LevelDefinition.perspective is validated by engine with TAE1114 (§10.3).
```

### 3.3 Tick-boundary callbacks

```ts
// src/loop/simulation.ts (additive)
export interface Simulation {
  /**
   * Run `callback` once, outside phases, right after the current Tick finished (postTick flush done,
   * `time.tick` already incremented) and before the next Tick starts, also between the Ticks of one
   * step(n) or advance() call. Called outside a phase, the callback runs after the next Tick that
   * runs. Callbacks run in the order they were queued; structural changes inside apply immediately.
   * After dispose(): TAE1111.
   */
  afterTick(callback: () => void): void;
}
```

- `runTick()` of M01 §3.9 becomes: `clear tick debug buffers; preTick; tick; postTick; tick += 1;
  run queued afterTick callbacks (FIFO; callbacks queued by a callback run after the next Tick)`.
- A callback that throws is handled by the `onSystemError` policy as if it were a postTick System
  named `core.afterTick` (headless: TAE1107 thrown).
- This is how gameplay-requested Level loads stay independent of Frame boundaries (§10.3).

Implementation note (stream 0): under the `"throw"` policy a throwing callback ends the batch;
the callbacks queued after it stay queued and run after the next Tick. TAE1107's `tick` is the
Tick that just finished (`time.tick - 1`).

### 3.4 Timers: inclusive windows

```ts
// src/loop/time.ts (additive member of `timer`)
export const timer: {
  // ...start, done, remaining (M01)...
  /**
   * Whole Ticks inside an inclusive tolerance window: floor(seconds / fixedDelta + 1e-9).
   * Two events k Ticks apart are "within" the window when k <= windowTicks. At 60 Hz: 0.1 s -> 6,
   * 0.12 s -> 7, 0 -> 0. Negative or NaN seconds -> 0. Use it for tolerances (coyote time, jump
   * buffer, pressedWithin); use start() for durations.
   */
  windowTicks(time: TickTime | FrameTime, seconds: number): number;
};
```

### 3.5 World hash

```ts
// src/ecs/hash_world.ts
export interface HashWorldOptions {
  /** Only these Components (default: every registered Component). Unknown names: TAE1001. */
  readonly components?: readonly ComponentName[];
  /** Skip these Components (default: none). Unknown names: TAE1001. */
  readonly exclude?: readonly ComponentName[];
}
/**
 * 32-bit MurmurHash3_x86_32 (seed 0, the M01 `murmur3.ts` implementation) over a canonical encoding
 * of the World (the table below). Returns an unsigned 32-bit integer. Allocation-free after the
 * first call per Component schema. Same value in browsers and Deno for the same data.
 */
export function hashWorld(world: World, options?: HashWorldOptions): number;
```

Canonical encoding (normative; every item is a sequence of uint32 words fed to the hash):

| Part / field kind                           | Encoding                                                                                                              |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| World                                       | live Entities in ascending id (sorted internally into a reused typed array)                                           |
| Entity                                      | its id, then the present Components in ascending code-unit order of their names                                       |
| Component                                   | its name (as a string), then its schema fields in **declaration order**                                               |
| `number`, `range`                           | the two little-endian uint32 words of the float64 bits (0 and −0 differ; NaN is rejected by validation anyway)        |
| `integer`, `tick`                           | as `number` (their float64 bits)                                                                                      |
| `boolean`                                   | one word, 0 or 1                                                                                                      |
| `string`, `enum`, `literal`, `color`, `hex` | as a string: its length, then one word per UTF-16 code unit (the stored value, no normalization)                      |
| `vec2`, `vec3`, `quat`                      | each component as `number`, in `x, y`(, `z`)(, `w`) order                                                             |
| `object`                                    | its fields in declaration order (no names: the schema fixes them)                                                     |
| `record`                                    | its entry count, then the entries sorted by key in ascending code-unit order, each as the key (string) then the value |
| `list`                                      | its length, then the items in order                                                                                   |
| `optional`                                  | absent: the word `0xFFFFFFFF`; present: the word 0, then the value                                                    |
| `variant`                                   | the case index in declaration order, then that case's fields in declaration order                                     |
| `entity`                                    | the id (null = 0)                                                                                                     |

A field kind added later must add a row here before it can be hashed (an unknown kind throws in
`hashWorld`'s first call per schema).

- Callable anywhere; meaningful at Tick boundaries (outside phases). Resources, events, time and
  Rapier state are not hashed: everything that matters for gameplay is Component data (P1), and the
  hash of the next Ticks would diverge if hidden Rapier state did.
- Used by `game.stateHash()` (§10.4), `__toyart.stateHash()`, `replayRecording()` (§10.5) and
  `InputRecording.expect.stateHash` (§9.4).

Implementation note (stream C):

- A `literal` field whose value is a number is encoded as the string `String(value)` (the row says
  "as a string"; the stored value equals the schema's constant, so the text is precomputed).
- An `entity` id and an Entity's own id are one uint32 word each.
- "Allocation-free" covers `hashWorld`'s own work, gated by `hash_world_alloc_test.ts`. Two
  allocations are V8's and cannot be avoided in plain JavaScript: the returned hash is a 16-byte heap
  number whenever it exceeds 2^30, and reading a float64 **by key** from a small object that V8
  stores with its double field representation (for example a variant case field `radius: 0.4`, or a
  two-field Component of fractional numbers) allocates a 16-byte heap number per field and call.
  Avoiding the second would need generated code (`new Function`), which the CSP (`'wasm-unsafe-eval'`
  only) rules out. Vector and quaternion components are read by name (`v.x`) and do not allocate.
  `hashWorld` runs at Tick boundaries for checks (replays, automation), not inside Systems, so this
  is not per-Tick garbage.

### 3.6 Debug draw primitives (additive)

```ts
// src/debug/debug_draw.ts
export interface DebugDraw {
  // ...M01 members...
  /** Box of full `size` (like box(center, size), mesh.size and collider box.size) rotated by `rotation`: 12 segments. */
  orientedBox(
    center: Readonly<Vec3>,
    size: Readonly<Vec3>,
    rotation: Readonly<Quat>,
    color?: ColorRef,
  ): void;
  /** Circle of 16 segments in the plane through `center` with unit normal `axis`. */
  circle(center: Readonly<Vec3>, axis: Readonly<Vec3>, radius: number, color?: ColorRef): void;
  /** Y-up capsule (total height incl. caps) rotated by `rotation`: 2 circles + 4 lines + 4 half circles of 8 = 68 segments. */
  capsule(
    center: Readonly<Vec3>,
    rotation: Readonly<Quat>,
    radius: number,
    height: number,
    color?: ColorRef,
  ): void;
}
```

Same lifetime, capacity (8,192 segments) and drop-whole rule as M01 (TAE1304). Disabled draw records
nothing and allocates nothing.

Implementation note (stream C): the segment generators live in `src/debug/debug_draw_shapes.ts`.
`circle` normalizes `axis` and draws in the ground plane (normal +Y) for a zero axis; `capsule` with
`height < 2 × radius` draws no straight part (its 4 side lines have zero length, still 68 segments).
M01's `box` now records through the unrotated `orientedBox` path (same corners and edge order),
which removed an allocation of about 80 bytes per box; `src/debug/debug_draw_alloc_test.ts` gates
recording every shape (in the `test:alloc` task list of the root `deno.json` since integration).

### 3.7 Small additive helpers

```ts
// src/ecs/schema.ts
export type Unit = /* M01 members */ "N" | "N*s" | "kg/m3";

// src/math/quat.ts (out-param first, no allocation)
export const quat: {
  // ...M01 members...
  /** Inverse of a unit quaternion. */
  conjugate(out: Quat, q: Readonly<Quat>): Quat;
  /** Unit length; identity for a zero quaternion. */
  normalize(out: Quat, q: Readonly<Quat>): Quat;
  /** Rotation of `radians` about the unit `axis`. */
  fromAxisAngle(out: Quat, axis: Readonly<Vec3>, radians: number): Quat;
};
```

`core/mod.ts` adds `Perspective, PERSPECTIVES, PerspectiveState, hashWorld, HashWorldOptions`.
Engine re-exports all five.

---

## 4. `@toyart/physics`: world, bodies, colliders, layers, queries, events

### 4.1 Plugin and options

```ts
// src/physics_options.ts
export interface PhysicsOptions {
  /** World gravity for rigid bodies, m/s². Default { x: 0, y: -9.81, z: 0 }. Character Controllers use their own jump gravity (§5.4). */
  readonly gravity?: Vec3;
  /** Extra layer names appended to DEFAULT_COLLISION_LAYERS (at most 16 layers in total). */
  readonly layers?: readonly string[];
  /** Pairs that never collide or trigger each other (queries ignore this table, §4.2). Replaces DEFAULT_IGNORED_LAYER_PAIRS when given. */
  readonly ignoredLayerPairs?: readonly (readonly [CollisionLayer, CollisionLayer])[];
  /** Layers that block camera avoidance sphere casts (§8.3). Default ["world"]: props and characters never push the camera. */
  readonly cameraBlockingLayers?: readonly CollisionLayer[];
  /** Per capped event type (triggerEntered, contactStarted, contactImpact). Default 64. */
  readonly maxContactEventsPerTick?: number;
  /** Rapier solver iterations. Default 4 (Rapier's default; stacks of 10+ toy blocks stay stable at 60 Hz). */
  readonly solverIterations?: number;
}
export const defaultPhysicsOptions: {
  readonly gravity: { readonly x: 0; readonly y: -9.81; readonly z: 0 };
  readonly layers: readonly [];
  readonly ignoredLayerPairs: typeof DEFAULT_IGNORED_LAYER_PAIRS;
  readonly cameraBlockingLayers: readonly ["world"];
  readonly maxContactEventsPerTick: 64;
  readonly solverIterations: 4;
};

// src/physics_plugin.ts
/**
 * Plugin "physics": Components rigidBody, collider, characterController, characterState,
 * characterIntent, platformPath, joint; Resource "physics"; the events of §4.8; Systems of §4.9.
 * Options are validated eagerly (every problem at once, TAE6003), so createGame throws before
 * anything runs. `load` imports and initializes Rapier and creates the Rapier World; when the
 * import or `init` fails, `load` rejects with TAE6002 (`cause` = the original error).
 */
export function createPhysicsPlugin(options?: PhysicsOptions): Plugin;
```

`createPhysicsPlugin(options)` is `createPhysicsPluginWithBackend(options, createRapierBackend)`
(internal, §16.2); tests inject the fake backend or a failing backend factory through that internal
function, never through a public option.

Option validation (TAE6003, all problems collected): non-finite gravity component; a layer name not
matching `/^[a-z][a-zA-Z0-9]*$/`; a duplicate layer; more than 16 layers; an ignored pair or camera
blocking layer naming an unknown layer (did-you-mean); `maxContactEventsPerTick` not an integer in
1..4096; `solverIterations` not an integer in 1..16.

### 4.2 Collision layers (PHY-04)

```ts
// src/collision_layers.ts
/** Layer names. Games add names by augmenting "@toyart/engine" and listing them in createGame({ physics: { layers } }). */
export interface CollisionLayers {
  world: true;
  player: true;
  npc: true;
  prop: true;
  pickup: true;
  trigger: true;
}
export type CollisionLayer = keyof CollisionLayers & string;
export const DEFAULT_COLLISION_LAYERS: readonly [
  "world",
  "player",
  "npc",
  "prop",
  "pickup",
  "trigger",
];
/** Everything collides with everything except these pairs (symmetric by construction). */
export const DEFAULT_IGNORED_LAYER_PAIRS: readonly [
  readonly ["pickup", "world"],
  readonly ["pickup", "prop"],
  readonly ["pickup", "pickup"],
  readonly ["trigger", "world"],
  readonly ["trigger", "pickup"],
  readonly ["trigger", "trigger"],
];
```

Rules:

- Layer `i` (registration order: defaults, then `options.layers`) owns membership bit `i`. A
  collider's Rapier `collisionGroups` = `((1 << i) << 16) | filterMask(i)`, where `filterMask(i)` has
  every layer bit except the ones ignored with `i`. Collision groups decide whether a pair exists.
- **Solver groups are not layer-based**; they hold one of three internal solver classes (§4.3):
  `STATIC` (body-less colliders and `fixed` bodies), `DRIVEN` (`kinematicPosition`,
  `kinematicVelocity`), `DEFAULT` (dynamic bodies, character capsules).
  `STATIC = 0x00010004` (membership 1, filter DEFAULT), `DRIVEN = 0x00020004` (membership 2,
  filter DEFAULT), `DEFAULT = 0x00040007` (membership 4, filter all). So static–driven and
  driven–driven pairs keep contacts and events but get no contact force.
- Rationale for the defaults: pickups and triggers are sensors that only gameplay movers need to
  touch; letting them test against static `world` geometry or each other only costs broad-phase
  pairs. Props (toy blocks) do enter triggers (a block pushed into a goal zone) but never pick up.
- A layer name is a plain string in Component data (`collider.layer`, `characterController.layer`)
  and checked when the body is built: unknown → TAE6101 logged with did-you-mean, the body is not
  created. Query options take `CollisionLayer` (typed) and throw TAE6101 for unknown names.
- A query with `layers: ["world", "prop"]` hits colliders whose layer is in the list (membership
  test only; the ignore table applies to collider pairs, not to queries).

### 4.3 `rigidBody` (PHY-02, PHY-08)

```ts
// src/components/rigid_body.ts
export const RigidBody = defineComponent("rigidBody", {
  doc:
    "A simulated body. Needs `transform`; its shape comes from `collider` (none = a massless point body).",
  fields: {
    kind: field.enum(["dynamic", "kinematicPosition", "kinematicVelocity", "fixed"], {
      doc:
        "dynamic: simulated. kinematicPosition: follows `transform` (written in tick before physics, or by platformPath). kinematicVelocity: moves by `velocity`. fixed: never moves.",
    }),
    mass: field.number({
      default: 0,
      min: 0,
      unit: "kg",
      doc: "0 = from collider density and volume.",
    }),
    linearDamping: field.number({ default: 0, min: 0, unit: "1/s" }),
    angularDamping: field.number({ default: 0.05, min: 0, unit: "1/s" }),
    gravityScale: field.number({
      default: 1,
      doc: "Multiplies PhysicsOptions.gravity (dynamic only).",
    }),
    ccd: field.boolean({
      doc:
        "Continuous collision detection: enable for fast small bodies (> 20 m/s) hitting thin dynamic objects.",
    }),
    canSleep: field.boolean({ default: true }),
    startAsleep: field.boolean({
      doc: "Dynamic bodies created asleep (toy block piles). Read at creation only.",
    }),
    dominance: field.integer({
      default: 0,
      min: -126,
      max: 126,
      doc: "Higher pushes lower without being pushed. 127 is reserved for kinematic kinds.",
    }),
    velocity: field.vec3({
      unit: "m/s",
      doc:
        "dynamic: written back every Tick; write it to set the velocity. kinematicVelocity: the drive velocity.",
    }),
    angularVelocity: field.vec3({
      unit: "deg/s",
      doc: "World axes. Same read/write rules as velocity.",
    }),
    axisLocks: field.enum(["perspective", "none", "custom"], {
      doc:
        "perspective: sideScroller locks Z translation and X/Y rotation, topDown locks X/Z rotation, full3d locks nothing. custom: lockTranslation/lockRotation.",
    }),
    lockTranslation: field.object({ x: field.boolean(), y: field.boolean(), z: field.boolean() }),
    lockRotation: field.object({ x: field.boolean(), y: field.boolean(), z: field.boolean() }),
  },
});
// declare module "@toyart/core" { interface ComponentTypes { rigidBody: ComponentData<typeof RigidBody> } }
```

Semantics:

- **Mapping to Rapier.** `dynamic` → `RigidBodyDesc.dynamic()`; `fixed` → `fixed()`.
  `kinematicPosition` and `kinematicVelocity` → **driven dynamic bodies**: `dynamic()` with
  `gravityScale 0`, dominance 127, `canSleep false`, CCD off, solver class `DRIVEN` (§4.2).
  `physics.step` sets their linear and angular velocity every Tick so that they reach their target
  pose exactly at the end of the step (`v = (target − current) / dt`,
  `ω = axisAngle(target · current⁻¹) / dt`). The target of `kinematicPosition` is the `transform` at
  the start of `physics.sync` (or the `platformPath` pose, §6.1); the target of `kinematicVelocity`
  is `current + velocity · dt` (rotation by `angularVelocity`). Because static colliders apply no
  force to them (solver class) and dynamic bodies cannot push them (dominance), only Rapier's own
  integration error separates the end pose from the target, and the next velocity is computed from
  the actual pose, so error never accumulates. Rationale in ADR 0029.
- **Mass.** `mass > 0` sets `setAdditionalMass(mass − colliderMass)` so the total equals `mass`;
  `mass 0` uses `collider.density`. Mass changes apply after the next step (Rapier behaviour).
- **Axis Locks.** The effective locks are computed from `axisLocks` and the `perspective` Resource at
  body creation and whenever `perspective.version` or the lock fields change. Every velocity write
  by physics (`velocity` field writes, driven bodies, impulses) zeroes locked components first,
  because Rapier locks clamp forces, not velocity set by code (VERIFIED). The **lane** is
  `transform.position.z` when the lock takes effect, and again after every teleport (§6.5);
  Rapier holds `Math.fround(lane)`, writeback never writes locked axes (invariant P5), so `transform`
  keeps the exact float64 lane.
- **Read and write.** Writeback (§4.9) writes `transform.position`, `transform.rotation`, `velocity`
  and `angularVelocity` of awake `dynamic` bodies and of `kinematicVelocity` bodies, and `velocity`
  / `angularVelocity` (derived) of `kinematicPosition` bodies. A value that differs from the value
  physics wrote last is an **external write** (gameplay, automation `set`, the inspector):
  `physics.sync` applies it (teleport for `transform`, `setLinvel`/`setAngvel` for velocities) and
  wakes the body. Writing `transform.scale` rebuilds the collider. Values are compared with `!==`
  per number (no epsilon).
- **Parenting.** A `rigidBody` on an Entity with `parent` logs TAE6104 (warn) and creates no body:
  `core.hierarchy` would overwrite the simulated transform. Use `collider.shape.compound` or joints.

Implementation note (stream P1): `mass > 0` is applied as the collider's mass
(`ColliderDesc.setMass(mass)` / `Collider.setMass`), which gives the same total as
`setAdditionalMass(mass − colliderMass)` without a negative additional mass when the collider is
heavier; a body without collider gets `setAdditionalMass(mass)`. `kinematicPosition` bodies are
moved without drive velocity by `teleport()` (the target and the previous target become the new
pose, so riders are not flung); a plain `transform` write stays their target.

Implementation note (integration): Rapier wakes both bodies of a contact pair in the step that first
finds it, so a pile created with `startAsleep` woke in `settle()` and took about 300 Ticks to fall
asleep again. The Rapier backend now puts every `startAsleep` body that nothing pushed since its
creation back to sleep right after its first step, where that step left it (at most one step of
gravity below its creation pose; writeback records that pose once, with zero velocity). Moving it
back to the exact creation pose would change its contacts and wake the pile in the next step. Gated
by `physics/src/sync/body_sync_test.ts` (a touching stack stays asleep until an impulse) and
`apps/sandbox/src/platformer_course_test.ts` (`stats.awakeBodies` is 0 after 60 Ticks).

### 4.4 `collider` (PHY-03, PHY-06, PHY-07, PHY-14)

```ts
// src/components/collider.ts
const primitive = {
  box: {
    size: field.vec3({
      default: { x: 1, y: 1, z: 1 },
      unit: "m",
      doc: "Full size (like mesh.size), times transform.scale.",
    }),
  },
  sphere: { radius: field.number({ default: 0.5, min: 0.001, unit: "m" }) },
  capsule: {
    height: field.number({
      default: 1,
      min: 0.002,
      unit: "m",
      doc: "Total height along Y, caps included.",
    }),
    radius: field.number({ default: 0.3, min: 0.001, unit: "m" }),
  },
  cylinder: {
    height: field.number({ default: 1, min: 0.001, unit: "m" }),
    radius: field.number({ default: 0.5, min: 0.001, unit: "m" }),
  },
};
export const Collider = defineComponent("collider", {
  doc:
    "A collision shape. With rigidBody it moves with the body; without, it is a static collider. Needs transform.",
  fields: {
    shape: field.variant("kind", {
      auto: {},
      ...primitive,
      convexHull: { points: field.list(field.vec3({ unit: "m" }), { maxLength: 256 }) },
      trimesh: {
        vertices: field.list(field.vec3({ unit: "m" }), { maxLength: 65536 }),
        indices: field.list(field.integer({ min: 0 }), { maxLength: 196608 }),
      },
      heightfield: {
        rows: field.integer({ default: 2, min: 2, max: 1024 }),
        columns: field.integer({ default: 2, min: 2, max: 1024 }),
        heights: field.list(field.number({ unit: "m" }), {
          maxLength: 1048576,
          doc: "rows × columns, row-major, Z then X.",
        }),
        size: field.vec3({
          default: { x: 10, y: 1, z: 10 },
          unit: "m",
          doc: "X/Z extent; y scales heights.",
        }),
      },
      compound: {
        parts: field.list(
          field.object({
            shape: field.variant("kind", primitive, { default: "box" }),
            position: field.vec3({ unit: "m" }),
            rotationDeg: field.vec3({ unit: "deg" }),
          }),
          { maxLength: 16 },
        ),
      },
    }, { default: "auto", doc: "auto fits mesh.shape and mesh.size (see the auto-fit table)." }),
    offset: field.object({
      position: field.vec3({ unit: "m" }),
      rotationDeg: field.vec3({ unit: "deg" }),
    }),
    layer: field.string({ default: "world", maxLength: 32, doc: "A CollisionLayer name." }),
    sensor: field.boolean({ doc: "Detects overlaps (triggerEntered/Exited) without blocking." }),
    friction: field.number({ default: 0.5, min: 0 }),
    restitution: field.number({ default: 0, min: 0, max: 1 }),
    frictionCombine: field.enum(["average", "min", "multiply", "max"], {
      doc: "Slippery surfaces need min or multiply (average with 0 still grips).",
    }),
    restitutionCombine: field.enum(["average", "min", "multiply", "max"]),
    density: field.number({
      default: 1,
      min: 0,
      unit: "kg/m3",
      doc: "Rapier density; a 1 m toy block weighs 1 kg at the default.",
    }),
    oneWay: field.boolean({
      doc: "Passable from below (world +Y is 'up'), droppable with down + jump. Any shape.",
    }),
    contactEvents: field.boolean({
      doc: "Emit contactStarted/contactEnded for this collider (off by default: they cost).",
    }),
    impactThreshold: field.number({
      default: 0,
      min: 0,
      unit: "N",
      doc: "> 0: emit contactImpact when the contact force exceeds it.",
    }),
  },
});
```

Auto-fit (`shape.kind: "auto"`, PHY-03), size = `mesh.size × transform.scale`:

| `mesh.shape`        | Collider                                                                     |
| ------------------- | ---------------------------------------------------------------------------- |
| `box`, `roundedBox` | cuboid of `size` (`roundedBox` → round cuboid, border = `mesh.cornerRadius`) |
| `sphere`            | ball of radius `max(size) / 2`                                               |
| `capsule`           | capsule, height `size.y`, radius `max(size.x, size.z) / 2`                   |
| `cylinder`          | cylinder, height `size.y`, radius `max(size.x, size.z) / 2`                  |
| `cone`              | Rapier cone, height `size.y`, radius `max(size.x, size.z) / 2`               |
| `torus`             | cuboid of `size` (bounding box; use `trimesh` for a real torus)              |

`auto` without `mesh` logs TAE6106 and creates no collider. Shape problems (`trimesh` index out of
range or count not a multiple of 3, `heightfield.heights.length ≠ rows × columns`, a convex hull
Rapier rejects) log TAE6102 and create no collider. Shapes with positions (`convexHull`, `trimesh`)
are in the Entity's local space, scaled by `transform.scale`. A `trimesh` on a `dynamic` body logs
TAE6102 and builds no collider (Rapier's dynamic trimeshes have no volume and tunnel); use
`convexHull` or `compound`.

Rapier settings physics applies to every collider (not configurable in M02):

- `ActiveEvents.COLLISION_EVENTS` when `sensor` or `contactEvents`; `CONTACT_FORCE_EVENTS` with
  `setContactForceEventThreshold(impactThreshold)` when `impactThreshold > 0`.
- `ActiveHooks.FILTER_CONTACT_PAIRS` when `oneWay` (§6.2).
- Sensors get `ActiveCollisionTypes.DEFAULT | KINEMATIC_FIXED` so Character Controllers (Rapier
  kinematic) entering a static trigger produce events (VERIFIED: 0 events without it).
- Solver groups from the solver class of its body (§4.2).

### 4.5 The `physics` Resource and queries (PHY-05)

```ts
// src/physics_world.ts
/** Shapes for shapeCast and overlap. Rotation defaults to identity. */
export type QueryShape =
  | { readonly kind: "sphere"; readonly radius: number }
  /** Full size, like collider.shape.box.size and mesh.size. */
  | { readonly kind: "box"; readonly size: Readonly<Vec3>; readonly rotation?: Readonly<Quat> }
  /** Total height along the (rotated) Y axis, caps included, like collider.shape.capsule. */
  | {
    readonly kind: "capsule";
    readonly height: number;
    readonly radius: number;
    readonly rotation?: Readonly<Quat>;
  };

export interface QueryOptions {
  /** Only colliders on these layers. Default: every layer. Masks are cached by list content, so an inline array literal is fine. */
  readonly layers?: readonly CollisionLayer[];
  /** Ignore this Entity's colliders (the caster itself). */
  readonly exclude?: EntityId | null;
  /** Hit sensors too. Default false. */
  readonly includeSensors?: boolean;
}

/** Reused by the next query of the same kind: copy what you keep. */
export interface RaycastHit {
  readonly entity: EntityId;
  /** Meters along the normalized direction. */
  readonly distance: number;
  /** World Position (float64). */
  readonly point: Readonly<Vec3>;
  /** Unit surface normal at the hit, pointing away from the hit collider. */
  readonly normal: Readonly<Vec3>;
}
export interface ShapeCastHit extends RaycastHit {}

export interface PhysicsStats {
  readonly bodies: number;
  readonly awakeBodies: number;
  readonly colliders: number;
  readonly characters: number;
  readonly joints: number;
  /**
   * Duration of the last world.step in ms (performance.now around the call; diagnostics only, see
   * the invariant-4 exception below).
   */
  readonly stepMs: number;
  /** Rapier steps since the World was (re)created, settle steps included. */
  readonly steps: number;
  /** Capped events dropped since the Game started. */
  readonly droppedEvents: number;
}

/** Resource "physics" (ResourceTypes.physics = PhysicsWorld; also game.physics). */
export interface PhysicsWorld {
  /** False until the Plugin's load() finished creating the Rapier World. Queries before that return null / 0. */
  readonly ready: boolean;
  /** Layer names in bit order. */
  readonly layers: readonly CollisionLayer[];
  /** Rigid-body gravity (m/s²). setGravity applies from the next step. */
  readonly gravity: Readonly<Vec3>;
  setGravity(gravity: Readonly<Vec3>): void;
  /** Draw colliders, contacts, sensors and controller ground rays (PHY-20). Visible only while debugDraw.enabled. Default false. */
  debugView: boolean;
  readonly stats: Readonly<PhysicsStats>;
  /** Closest hit along the ray, or null. `direction` need not be normalized (zero length: TAE6301). */
  raycast(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    options?: QueryOptions,
  ): Readonly<RaycastHit> | null;
  /** Sweep `shape` from `origin` along `direction`; first hit or null. A shape that starts overlapping hits at distance 0. */
  shapeCast(
    shape: QueryShape,
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    options?: QueryOptions,
  ): Readonly<ShapeCastHit> | null;
  /** Writes the Entities overlapping `shape` at `position` into `out` (cleared first, ascending id, each once) and returns the count. */
  overlap(
    shape: QueryShape,
    position: Readonly<Vec3>,
    out: EntityId[],
    options?: QueryOptions,
  ): number;
  /**
   * One regular Rapier step (events queued for the next physics.step) plus writeback, outside
   * phases (TAE1110), so queries and controllers see every body created since the last step.
   * Engine calls it after every Level load; tests that spawn bodies outside a Level call it before
   * stepping. No-op before ready.
   */
  settle(): void;
  /**
   * Free the Rapier World and create an empty one (fresh handle space, so a Level loaded twice
   * behaves identically). Outside phases (TAE1110); TAE6005 while any physics Entity exists.
   * Engine calls it inside loadLevel after the despawn-all flush.
   */
  reset(): void;
}
```

Rules:

- Inputs and outputs are World Positions (float64); conversion happens in `origin_convert.ts`.
- Arguments are validated (non-finite numbers, negative `maxDistance`, zero direction, non-positive
  shape sizes): TAE6301 is thrown, naming every problem.
- Staleness: invariant P4. A query from a `tick` System sees the poses after the previous Tick's
  `physics.step`; a query from `postTick` sees this Tick's step.
- Layer masks: `rapier_queries.ts` keeps a small cache (16 entries, LRU) from the joined layer names
  to the mask; a cache hit allocates nothing. Unknown names throw TAE6101 on every call.
- Cost (VERIFIED, small scene): `castRay` 0.6–1.1 µs, capsule `castShape` 2.5 µs; Rapier allocates
  about 1.2 KB of JS per ray. Hot loops with thousands of rays per Tick are not a supported pattern.
- `exclude` for a Character Controller excludes its capsule; a query never hits a collider whose
  Entity is not alive (dead handles are filtered through the slot map).
- `overlap` with `includeSensors: false` skips sensors. `out` keeps its array identity.
- Box sizes are **full sizes** everywhere in M02 (`QueryShape` box `size`, `collider.shape.box.size`,
  `mesh.size`, `DebugDraw.box`/`orientedBox`); capsule `height` is the total height, caps included,
  everywhere. Only Rapier calls inside `src/backend/` use half extents.
- **Exception to M01 invariant 4 (diagnostics timing).** `stats.stepMs` is the only wall-clock read
  in a Tick phase. It is measured inside `PhysicsBackend.step()` in `rapier_backend.ts` (not in a
  System's `run` body, so `tools/lint/no_nondeterminism_in_tick.ts` does not see it; the call
  carries the comment `// diagnostics only: M02 §4.5 exception to invariant 4`), written only to
  the `physics` Resource's `stats`, never to Component data, never read by any System, and not
  hashed (Resources are not part of `hashWorld`). The fake backend reports 0.

### 4.6 What physics builds for each Entity

| Components on the Entity                          | Rapier objects                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `transform` + `collider` (no body)                | one static collider (no parent body), pose from `transform` × `collider.offset`             |
| `transform` + `rigidBody` (+ optional `collider`) | one body (+ one collider; `compound` builds one Rapier compound shape)                      |
| `transform` + `characterController`               | one Rapier kinematic body (`kinematicPositionBased`), one capsule collider, two KCCs (§5.3) |
| `transform` + `rigidBody` + `joint`               | the body plus one impulse joint to `joint.other` (§6.3)                                     |

Static colliders whose `transform` is written later move by teleport (`collider.setTranslation`);
moving static colliders do not carry riders and are not supported as platforms (use
`kinematicPosition`). `characterController` together with `rigidBody` or `collider` logs TAE6105 and
builds nothing for that Entity. Any physics Component without `transform` logs TAE6103 once.

Implementation note (review): Rapier copies a body's pose to its colliders only inside a step. A
teleport (`transform` write or `teleport()`) and a Floating Origin shift therefore mark the body
moved, and `refreshOneWayTops()` (called once after every sync, in `physics.sync` and
`settle()`) calls `world.propagateModifiedBodyPositionsToColliders()` first, so the next
character move, query and one-way test see the new pose (no fake landing or coyote jump after a
respawn, no lost ground on a Recenter). It then refreshes the cached top of every one-way collider,
static ones included, so a static one-way platform moved by a `transform` write holds characters
at its new top. When an Axis Lock turns on (Perspective change, `custom` locks edited), the
locked components of the dynamic body's linear and angular velocity are zeroed (Rapier's locks
block forces, not the velocity a body has) and a Z-locked body is put back on its lane.

### 4.7 Body creation, comparison and removal

- `setup` creates the Resource (not ready). `load` awaits Rapier, creates the World
  (`timestep = Math.fround(fixedDelta)`, gravity, solver iterations, one auto-draining `EventQueue`),
  then subscribes `onEntityAdded` (with `existing: "call"`) and `onEntityRemoved` on the queries
  `{ with: ["transform", "rigidBody"] }`, `{ with: ["transform", "collider"], without: ["rigidBody"] }`,
  `{ with: ["transform", "characterController"] }` and `{ with: ["rigidBody", "joint"] }`, so
  Entities spawned before Rapier was ready get bodies too.
- **Added.** The hook builds the Rapier objects from the current Component data and stores a slot:
  Rapier object references, the Component values it was built from (copied with `copyData`, for
  comparison), the last written transform/velocity, the effective Axis Locks and the lane. The
  `characterController` hook also calls `world.ensure(id, "characterIntent")` and
  `world.ensure(id, "characterState")`, so both always exist.
- **Compared every Tick** in `physics.sync` (no dirty flags, like render sync): `rigidBody` fields,
  `collider` fields, `characterController` fields, `transform.scale`, and external writes to
  `transform`/velocities (§4.3). A changed `kind`, shape, offset, scale, `sensor`, `oneWay` or
  `layer` rebuilds the collider (and the body for `kind`); other fields are set in place
  (`setFriction`, `setGravityScale`, ...). Large lists (`trimesh`, `heightfield`, `convexHull`) are
  compared by array identity and length, not element by element: replace the list to rebuild.
- **Removed.** The hook deletes the slot **first**, records synthesized exits for its active pairs
  (§4.8), then calls `world.removeRigidBody` (which removes its colliders and joints) or
  `world.removeCollider`. Rapier objects of removed slots are never touched again.

### 4.8 Events (PHY-06, PHY-07)

```ts
// src/contact_events.ts
export const TriggerEntered = defineEvent("triggerEntered", {
  doc: "A collider started overlapping a sensor.",
  fields: { trigger: field.entity({ doc: "The sensor's Entity." }), other: field.entity() },
});
export const TriggerExited = defineEvent("triggerExited", {
  doc: "The overlap ended. Every emitted triggerEntered gets exactly one triggerExited.",
  fields: {
    trigger: field.entity(),
    other: field.entity({ doc: "May be dead (reason despawned)." }),
    reason: field.enum(["left", "despawned", "disabled"], {
      doc:
        "left: moved apart. despawned: either Entity was despawned (also by a Level load). disabled: a collider was removed, rebuilt, turned into a non-sensor or moved to an ignored layer.",
    }),
  },
});
export const ContactStarted = defineEvent("contactStarted", {
  doc:
    "Two solid colliders started touching (one of them has contactEvents). a has the lower EntityId.",
  fields: { a: field.entity(), b: field.entity() },
});
export const ContactEnded = defineEvent("contactEnded", {
  doc: "They stopped touching. Every emitted contactStarted gets exactly one contactEnded.",
  fields: {
    a: field.entity(),
    b: field.entity(),
    reason: field.enum(["left", "despawned", "disabled"]),
  },
});
export const ContactImpact = defineEvent("contactImpact", {
  doc: "A contact force above impactThreshold: SFX, VFX and squash.",
  fields: {
    a: field.entity(),
    b: field.entity(),
    force: field.number({
      unit: "N",
      doc:
        "Total contact force magnitude of the pair this step (the value compared with impactThreshold).",
    }),
    direction: field.vec3({ doc: "Unit direction of that force, from a toward b." }),
  },
});

// src/character_events.ts
export const CharacterLanded = defineEvent("characterLanded", {
  doc:
    "A Character Controller touched walkable ground after being airborne (rumble, squash, dust).",
  fields: {
    entity: field.entity(),
    speed: field.number({ unit: "m/s", doc: "Downward speed just before landing (>= 0)." }),
    ground: field.entity(),
  },
});
export const CharacterJumped = defineEvent("characterJumped", {
  doc: "A Character Controller started a jump.",
  fields: {
    entity: field.entity(),
    kind: field.enum(["ground", "coyote", "buffered", "air", "wall"]),
  },
});
```

Delivery rules (normative):

1. **Sources.** `physics.step` drains Rapier's queue right after `world.step` into preallocated
   per-type buffers (collider handles resolved through the slot map; a handle with no live slot is
   dropped: Rapier emits `started=false` for removed colliders one step later, and the synthesized
   exit already covered it). `settle()` drains into the same buffers. Slot removal and collider
   rebuilds (§4.7) append synthesized exits. `physics.controllers` emits character events directly.
2. **Pair tables.** Physics keeps the set of active trigger pairs `(trigger, other)` and contact pairs
   `(a, b)` whose **enter was emitted**. An enter adds the pair; an exit removes it; an exit for a
   pair not in the table (its enter was dropped by the cap) is dropped silently. Removing a slot
   emits an exit with reason `"despawned"` (the Entity is no longer alive) or `"disabled"` (it is
   alive: collider removed or rebuilt, sensor turned off, layer changed) for every pair it is in.
3. **Orientation and order.** `trigger` is the sensor's Entity; for contacts `a < b`. At the end of
   `physics.step`, each type's buffer is **sorted ascending by `(trigger, other)` / `(a, b)`** (ties:
   `left` before `despawned` before `disabled`; impacts by descending force after the pair key is
   equal), so the result never depends on Rapier's drain order.
4. **Cap.** `triggerEntered`, `contactStarted` and `contactImpact` keep the first
   `maxContactEventsPerTick` after sorting; the rest are dropped, counted in `stats.droppedEvents` and
   reported with TAE6302 at most once per second. `triggerExited` and `contactEnded` are never capped
   (each is bounded by the enters emitted earlier). Character events are never capped.
5. **Emission.** Emitted at the end of `physics.step` in the fixed order `triggerExited,
   triggerEntered, contactEnded, contactStarted, contactImpact`, so `postTick` readers see this
   Tick's events. Exits synthesized at a flush (despawn in `tick` or `postTick`, or outside phases)
   are emitted by the next `physics.step`.
6. Two sensors overlapping emit nothing. Rapier 0.21 does report a sensor–sensor pair when one of the
   sensors is on a body (VERIFIED), which would make "the sensor's Entity" ambiguous, so the drain
   drops every Rapier event whose two colliders are both sensors (one flag read per slot, no Rapier
   call) and such pairs never enter the pair tables. A character entering a sensor emits one
   `triggerEntered`. Character Controllers' own wall and floor contacts are not
   contact events; they are in `characterState` and the character events.
7. Payload objects are allocated per emit, as M01 events are; PERF-05 gates run with no contact
   changes. The pair tables use `Map`s keyed by a numeric pair key (`a * 2^26 + b`; EntityIds stay
   below 2^26 in M02, asserted).

Implementation note (stream P1): the table of pairs whose enter was emitted (rule 2) lives with
the event delivery and is **not** cleared by `physics.reset()`: the exits synthesized by a Level
load's despawn-all flush are emitted by the next `physics.step`, after the reset, and must still
find their enters. `reset()` clears the backend's raw pair table only. `contactImpact.force` is
Rapier's total contact force magnitude of the pair in the step (the value Rapier compares with
`impactThreshold`, so `force > impactThreshold` always holds) and `direction` is that total force
normalized, oriented from `a` toward `b`. Character capsules emit no contact events or impacts
(rule 6), whatever the other collider's `contactEvents`.

Implementation note (review): an exit whose enter is still waiting in the buffers (an enter
drained by `settle()` or by a step, then a despawn, a rebuild or a move out before the next
`physics.step` delivered it) removes that enter instead of being recorded; neither is emitted.
So one delivery never holds an enter together with the exit that ends it (handling exits first
would drop the exit and leave the pair "inside" for good, for example a Camera Zone a Player
Character spawned in and left in Tick 0), no dead Entity gets an enter, and a rebuild after
`settle()` enters once. Turning `collider.contactEvents` off while touching ends ("disabled") each
contact pair whose other collider has no `contactEvents` either; a raw pair that started while one
side had `contactEvents` still ends when Rapier reports its stop. Rule 7's assertion is TAE6006:
the Rapier backend logs it once per Game when an Entity whose id is at least 2^26 gets a body.

### 4.9 Systems

| Phase    | System                | Labels                | Order                       | Does                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------- | --------------------- | --------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tick     | `physics.sync`        | `physics`, `phaseEnd` | first member                | Not ready: log TAE6001 once, return. Origin shift if `floatingOrigin.version` changed. Compare Components with slots (rebuilds, teleports, velocity writes, lock and lane changes). Refresh the cached top of every one-way collider on a driven body from the pose Rapier holds (§6.2), **before** new targets are set. Advance `platformPath`s (§6.1): write platform `transform`, set each driven body's target and record its previous target. |
| tick     | `physics.controllers` | `physics`, `phaseEnd` | after `physics.sync`        | Every character in query order: `stepCharacter` (§5.5) with its KCCs; write `characterState`; set the body's next kinematic translation; emit character events.                                                                                                                                                                                                                                                                                    |
| tick     | `physics.step`        | `physics`, `phaseEnd` | after `physics.controllers` | Apply queued body impulses; set driven-body velocities; fill the dynamic-body one-way cache; `world.step(eventQueue, hooks)` (always both, §4.11); drain, sort, cap and emit events (§4.8); update `stats`.                                                                                                                                                                                                                                        |
| postTick | `physics.writeback`   | `physicsWriteback`    | (registration order: first) | Awake dynamic and kinematicVelocity bodies: `transform` (unlocked axes) and velocities; kinematicPosition: velocities; characters: `transform.position` (unlocked axes) and `transform.rotation` from `characterState.facingYawDeg`. Records the written values for external-write detection.                                                                                                                                                      |
| postTick | `physics.debugDraw`   | —                     | after `physics.writeback`   | Only while `debugDraw.enabled && physics.debugView`: §6.6.                                                                                                                                                                                                                                                                                                                                                                                         |

Because the three `tick` Systems are members of the trailing label `phaseEnd` (M01 §3.8), every
`tick` System that is not a member runs before them without naming them: gameplay, AI writing
`characterIntent`, `engine.playerIntent`, `engine.cameraControl`. A Game System that must run after
the step goes in `postTick` with `after: ["physicsWriteback"]`; ordering a `tick` System `after` a
physics System is a cycle (TAE1101), as for `render.snapshot`.

The headless schedule of the sandbox "hello" Game after M02 (asserted by `hello_level_test.ts`):

```text
phase       #  system                plugin     after / before
input       1  input.poll            input
preTick     1  input.latch           input
tick        1  engine.cameraControl  engine
tick        2  engine.playerIntent   engine     after engine.cameraControl
tick        3  hello.move            hello
tick        4  hello.bump            hello      after hello.move
tick        5  hello.hop             hello
tick        6  physics.sync          physics
tick        7  physics.controllers   physics    after physics.sync
tick        8  physics.step          physics    after physics.controllers
postTick    1  physics.writeback     physics
postTick    2  physics.debugDraw     physics    after physics.writeback
postTick    3  engine.cameraZones    engine     after physicsWriteback
postTick    4  hello.squashOnBump    hello      before animation.tweens
postTick    5  animation.tweens      animation  after physicsWriteback, before core.hierarchy
postTick    6  core.hierarchy        core
postRender  1  input.haptics         input
```

### 4.10 `packages/physics/mod.ts` exports

- Components: `RigidBody, Collider, CharacterController, CharacterState, CharacterIntent,
  PlatformPath, Joint`; data: `CHARACTER_DEFAULTS`.
- Events: `TriggerEntered, TriggerExited, ContactStarted, ContactEnded, ContactImpact,
  CharacterLanded, CharacterJumped`.
- Resource types: `PhysicsWorld, PhysicsStats, RaycastHit, ShapeCastHit, QueryShape, QueryOptions`.
- Layers: `CollisionLayers, CollisionLayer, DEFAULT_COLLISION_LAYERS, DEFAULT_IGNORED_LAYER_PAIRS`.
- Plugin: `createPhysicsPlugin, PhysicsOptions, defaultPhysicsOptions`.
- Helpers: `applyImpulse, applyKnockback, explode, ExplodeOptions, teleport, TeleportOptions,
  jumpPhysics, launchSpeedFor, JumpPhysics, samplePlatformPath`.
- `physicsErrors`, `physicsInfo`.

Engine re-exports all of them except `createPhysicsPlugin` and `physicsErrors` (§10.7);
`defaultPhysicsOptions` is re-exported like M01's `defaultInputOptions`. Nothing under
`src/testing/` or `src/backend/` is exported.

### 4.11 Lifecycle: load, settle, reset, rebuild

1. **Setup** (sync): Resource `physics` is created (not ready).
2. **Load** (async, `Plugin.load`): `await loadRapier()` (one module-level cached promise for the
   process; every Game has its own `RAPIER.World`), create the World, the `EventQueue` and the one
   hooks object, subscribe the query hooks (§4.7). No step runs in `load`; the first Level load
   settles. A failed import or `init` rejects with TAE6002.
   **Step rule:** every `world.step` call, in `physics.step`, `settle()` and the settle after a
   rebuild (§7.5), is `world.step(eventQueue, hooks)` with both arguments. Rapier runs hooks only
   with a queue, and with any `FILTER_CONTACT_PAIRS` collider (every `oneWay` collider) a step with
   a queue but without the hooks object throws inside WASM and poisons the World (VERIFIED). The
   backend has exactly one private `stepRapier()` helper that every step goes through.
3. **Before load**: physics Systems log TAE6001 once and return; queries return null / 0.
4. **Settle** (`physics.settle()`, outside phases): the comparison work of `physics.sync` (external
   writes, teleports, rebuilds; no `platformPath` advance), then the work of `physics.step` without
   impulses and with every driven body's target equal to its current pose (velocities 0), through
   `stepRapier()` (queue and hooks; one-way caches filled first), then the work of
   `physics.writeback`. Events go to the buffers emitted by the next `physics.step`.
   Engine calls it at the end of every Level load (§10.3). Consequence (documented, tested): after a
   Level load, dynamic bodies have one more Rapier step than the Tick count.
5. **Reset** (`physics.reset()`): frees the World and the EventQueue and creates fresh ones; slot map,
   pair tables, one-way caches and the layer-mask cache are cleared (pending synthesized exits are
   kept and emitted by the next `physics.step`).
6. **Rebuild** (failure recovery, §7.5).
7. **Dispose** (Plugin disposer): unsubscribe hooks, `eventQueue.free()`, `world.free()`.

---

## 5. `@toyart/physics`: Character Controllers (PHY-09, PHY-10, PHY-11, PHY-12, PHY-18)

### 5.1 The three Components

A Character Controller is an Entity with `transform` and `characterController`. The body hook adds
`characterIntent` and `characterState` with `world.ensure` (§4.7), so both always exist and are
saved and replicated like any other Component. `transform.position` is the **capsule center**, like
every other body (a 1 m character standing on a floor at y = 0 has y = 0.5).

```ts
// src/components/character_intent.ts
export const CharacterIntent = defineComponent("characterIntent", {
  doc:
    "What the character wants: pure input data. Written by engine.playerIntent (Entities with playerInput), AI, network and test code. Physics never writes it.",
  fields: {
    move: field.vec2({
      doc:
        "Stick-like input, length <= 1 (longer is normalized when read). x = right; y = up (platformer, y < -0.5 means down) or forward (planar modes).",
    }),
    moveYawDeg: field.number({
      unit: "deg",
      doc:
        "Yaw of the frame `move` is expressed in (planar modes): the camera yaw for Players, 0 = world axes (move.y+ = -Z).",
    }),
    jump: field.boolean({ doc: "Jump is held (variable jump height, apex hang)." }),
    jumpPressedTick: field.tick({
      doc:
        "Tick in which jump last went down (-1 = never). Each press is used at most once (characterState.jumpConsumedTick).",
    }),
    dashPressedTick: field.tick({
      doc:
        "Tick in which dash last went down (-1 = never). Used at most once (characterState.dashConsumedTick).",
    }),
  },
});
```

Writing a press: inside a Tick System, `intent.jumpPressedTick = ctx.time.tick`; outside phases
(tests, automation), `intent.jumpPressedTick = game.time.tick` (the Tick that runs next). A stamp in
the future (`> T`) is ignored until that Tick. A tap is `jumpPressedTick = T` with `jump` held only
in Tick `T`.

```ts
// src/components/character_controller.ts
/** Per-mode defaults of the movement knob groups (the table below is normative). */
interface MovementDefaults {/* one number/boolean per knob in the table below */}
/** The five knob groups; every mode has the same shape, so `movement.jump.height` needs no narrowing. */
function movementKnobs(d: MovementDefaults) {
  return {
    ground: field.object({
      maxSpeed: field.number({ default: d.maxSpeed, min: 0, unit: "m/s" }),
      acceleration: field.number({ default: d.acceleration, min: 0, unit: "m/s2" }),
      deceleration: field.number({ default: d.deceleration, min: 0, unit: "m/s2" }),
      turnAcceleration: field.number({
        default: d.turnAcceleration,
        min: 0,
        unit: "m/s2",
        doc: "Used instead of acceleration when the wish points against the velocity.",
      }),
      directions: field.enum(["analog", "eight"], {
        doc: "Planar modes: eight snaps the wish direction to 45° steps.",
      }),
      turnSpeedDegPerS: field.number({
        default: d.turnSpeedDegPerS,
        min: 0,
        unit: "deg/s",
        doc: "Planar facing turn rate; 0 = snap.",
      }),
    }),
    air: field.object({
      acceleration: field.number({ default: d.airAcceleration, min: 0, unit: "m/s2" }),
      deceleration: field.number({ default: d.airDeceleration, min: 0, unit: "m/s2" }),
      maxFallSpeed: field.number({ default: 18, min: 0, unit: "m/s" }),
    }),
    jump: field.object({
      enabled: field.boolean({ default: d.jumpEnabled }),
      height: field.number({
        default: d.jumpHeight,
        min: 0,
        unit: "m",
        doc:
          "Feet rise at the apex of a held jump, apex hang excluded (exact within 1 cm at any tick rate: the launch speed is compensated for the discrete Tick, §5.4).",
      }),
      timeToApex: field.number({ default: d.timeToApex, min: 0.05, unit: "s" }),
      fallGravityMultiplier: field.number({
        default: d.fallGravityMultiplier,
        min: 1,
        doc: "Gravity scale while falling.",
      }),
      releaseVelocityScale: field.number({
        default: 0.5,
        min: 0,
        max: 1,
        doc: "Upward speed is multiplied by this once when jump is released while rising.",
      }),
      apexSpeedThreshold: field.number({
        default: 0.8,
        min: 0,
        unit: "m/s",
        doc: "Apex hang applies while |vertical speed| is below this and jump is held.",
      }),
      apexGravityMultiplier: field.number({ default: 0.5, min: 0, max: 1 }),
      coyoteTime: field.number({ default: 0.1, min: 0, unit: "s" }),
      bufferTime: field.number({ default: 0.12, min: 0, unit: "s" }),
      airJumps: field.integer({ default: 0, min: 0, max: 3, doc: "1 = double jump." }),
      airJumpHeight: field.number({ default: d.airJumpHeight, min: 0, unit: "m" }),
      dropThroughTime: field.number({
        default: 0.25,
        min: 0,
        unit: "s",
        doc: "One-way platforms are ignored this long after down + jump.",
      }),
    }),
    wall: field.object({
      enabled: field.boolean({ default: d.wallEnabled, doc: "Platformer mode only." }),
      slideSpeed: field.number({
        default: 2.5,
        min: 0,
        unit: "m/s",
        doc: "Max fall speed while pressing into a wall.",
      }),
      jumpHeight: field.number({ default: 1.8, min: 0, unit: "m" }),
      jumpAwaySpeed: field.number({ default: 6, min: 0, unit: "m/s" }),
      inputLockTime: field.number({
        default: 0.15,
        min: 0,
        unit: "s",
        doc: "Horizontal input is ignored this long after a wall jump.",
      }),
    }),
    dash: field.object({
      enabled: field.boolean({ default: d.dashEnabled }),
      speed: field.number({ default: 16, min: 0, unit: "m/s" }),
      duration: field.number({ default: 0.18, min: 0.01, unit: "s" }),
      cooldown: field.number({ default: 0.5, min: 0, unit: "s", doc: "From dash start." }),
      airDashes: field.integer({
        default: 1,
        min: 0,
        max: 3,
        doc: "Dashes allowed before landing again.",
      }),
    }),
  };
}

export const CharacterController = defineComponent("characterController", {
  doc:
    "Kinematic mover with game-feel knobs (Rapier character controller underneath). Needs transform; characterIntent and characterState are added automatically.",
  fields: {
    layer: field.string({ default: "player", maxLength: 32 }),
    height: field.number({
      default: 1.0,
      min: 0.2,
      max: 10,
      unit: "m",
      doc: "Capsule total height; feet at transform.position.y - height/2.",
    }),
    radius: field.number({ default: 0.3, min: 0.05, max: 5, unit: "m" }),
    slopeLimitDeg: field.number({
      default: 45,
      min: 0,
      max: 89,
      unit: "deg",
      doc: "Steepest walkable slope; steeper slopes block and slide.",
    }),
    stepHeight: field.number({
      default: 0.3,
      min: 0,
      max: 1,
      unit: "m",
      doc: "Highest step walked up without jumping.",
    }),
    snapDistance: field.number({
      default: 0.2,
      min: 0,
      max: 1,
      unit: "m",
      doc: "Keeps the character on the ground going down slopes and steps.",
    }),
    pushMass: field.number({
      default: 40,
      min: 0,
      unit: "kg",
      doc: "Mass used to push dynamic bodies; 0 = never push.",
    }),
    mass: field.number({
      default: 40,
      min: 0.1,
      unit: "kg",
      doc:
        "The character's own mass for applyImpulse (velocity change = impulse / mass). Independent of pushMass.",
    }),
    inheritPlatformVelocity: field.boolean({
      default: true,
      doc:
        "Leaving a moving platform (jump, walk-off, drop-through) adds its velocity to the character's.",
    }),
    movement: field.variant("mode", {
      platformer: movementKnobs(PLATFORMER_DEFAULTS),
      topDown: movementKnobs(TOP_DOWN_DEFAULTS),
      thirdPerson: movementKnobs(THIRD_PERSON_DEFAULTS),
    }, {
      default: "platformer",
      doc:
        "platformer: X-axis run, Z lane, wall slide/jump. topDown / thirdPerson: camera-relative XZ movement.",
    }),
  },
});

/** Full Component data of each mode with its defaults, for docs, tests and spreading into spawn data. */
export const CHARACTER_DEFAULTS: {
  readonly platformer: ComponentData<typeof CharacterController>;
  readonly topDown: ComponentData<typeof CharacterController>;
  readonly thirdPerson: ComponentData<typeof CharacterController>;
};
```

`characterController: { movement: { mode: "topDown" } }` already yields every top-down default,
because each variant case carries its own defaults (M01 `createData`); a patch that names a different
mode replaces the whole `movement` value (M01 `mergeData`). `CHARACTER_DEFAULTS.topDown` equals
`createData(CharacterController.fields, { movement: { mode: "topDown" } })`.

**Per-mode defaults** (normative; copied into `packages/physics/README.md` with the rationale column):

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
| `jump.releaseVelocityScale`                             | 0.5                                                | 0.5       | 0.5           | A tap reaches ≈ 31 % of the held apex (VERIFIED 30.5 %; ≤ 60 % exit bound, ≥ 20 % so it is still a hop)            |
| `jump.apexSpeedThreshold` / `apexGravityMultiplier`     | 0.8 m/s / 0.5                                      | same      | same          | 6 Ticks (100 ms) of hang (platformer, VERIFIED), inside storybook.md's 80–120 ms; adds ≈ 1 cm of height            |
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

```ts
// src/components/character_state.ts (runtime; written by physics.controllers and the physics helpers)
export const CharacterState = defineComponent("characterState", {
  doc:
    "Runtime state of a Character Controller. Written by physics; read by everyone. Use teleport() or applyKnockback() rather than writing it.",
  fields: {
    mode: field.enum(["grounded", "airborne", "wallSlide", "dash", "stunned"]),
    velocity: field.vec3({ unit: "m/s", doc: "Own velocity (platform carry excluded)." }),
    grounded: field.boolean(),
    ground: field.entity({
      doc:
        "Entity whose collider is under the feet (static collider-only Entities included); null in the air.",
    }),
    groundNormal: field.vec3({ default: { x: 0, y: 1, z: 0 } }),
    groundY: field.number({
      unit: "m",
      doc: "World Position y of the feet at the last grounded Tick (side-scroller camera framing).",
    }),
    platformVelocity: field.vec3({
      unit: "m/s",
      doc:
        "Velocity of the driven body under the character this Tick, at the character's position (0 when not on one).",
    }),
    wallSide: field.integer({
      default: 0,
      min: -1,
      max: 1,
      doc: "Platformer: -1 wall on -X, +1 wall on +X, 0 none.",
    }),
    facingYawDeg: field.number({ unit: "deg", doc: "Written to transform.rotation by writeback." }),
    lastGroundedTick: field.tick({
      doc: "Last Tick that ended grounded; -1 after a jump (no second coyote jump).",
    }),
    jumpConsumedTick: field.tick({
      doc:
        "characterIntent.jumpPressedTick of the last press used (jump or drop-through). A press p is new while p > jumpConsumedTick.",
    }),
    dashConsumedTick: field.tick({
      doc: "characterIntent.dashPressedTick of the last press used.",
    }),
    jumping: field.boolean({
      doc: "Rising from a jump (the release cut and apex hang apply only to jumps).",
    }),
    jumpCutDone: field.boolean(),
    airJumpsUsed: field.integer({ min: 0 }),
    airDashesUsed: field.integer({ min: 0 }),
    dashEndTick: field.tick(),
    dashReadyTick: field.tick(),
    dashDirection: field.vec3(),
    stunEndTick: field.tick(),
    dropThroughEndTick: field.tick(),
    wallJumpLockEndTick: field.tick(),
    landedTick: field.tick({ doc: "Last landing (camera framing, squash)." }),
    jumpedTick: field.tick(),
  },
});
```

Every piece of controller memory is in these three Components plus `transform` and the platform's
own Component data: a controller is re-steppable from Component data (the M09 Prediction
requirement, invariant P7).

### 5.2 Mode behaviour table

| Behaviour                         | `platformer`                                                        | `topDown`                                   | `thirdPerson`       |
| --------------------------------- | ------------------------------------------------------------------- | ------------------------------------------- | ------------------- |
| Horizontal wish                   | `move.x` along +X                                                   | `move` rotated by `moveYawDeg` into XZ      | same as topDown     |
| `ground.directions: "eight"`      | ignored                                                             | snaps the wish to 45° steps                 | same as topDown     |
| Down + jump drops through one-way | yes (`move.y < -0.5` and a press this Tick)                         | yes                                         | yes                 |
| Lane                              | Z never changes (lane-locked move, §5.3, P5)                        | none                                        | none                |
| Facing                            | ±90° yaw from the sign of the last nonzero wish (yaw −90° faces +X) | turns toward the wish at `turnSpeedDegPerS` | same as topDown     |
| Wall slide / wall jump            | when `wall.enabled`                                                 | never (walls are slid along by the KCC)     | never               |
| Dash direction                    | facing (±X)                                                         | wish direction, else facing                 | same as topDown     |
| Jump, coyote, buffer, apex hang   | when `jump.enabled`                                                 | when `jump.enabled`                         | when `jump.enabled` |

The sideScroller lane rule applies to `platformer` mode regardless of the Perspective; a
`topDown`/`thirdPerson` controller in a `sideScroller` Perspective is also Z-locked (Axis Lock from
the Perspective). "Z-locked" below means either case. A Z-locked character's carry has its Z
component dropped too, so a platform spinning about Y acts as a turntable under it (§6.1).

### 5.3 What the KCC does (Rapier configuration)

Per character physics creates one Rapier kinematic body (`RigidBodyDesc.kinematicPositionBased()`,
moved with `setNextKinematicTranslation`; this is **not** the driven-dynamic mapping that
`rigidBody.kind: "kinematicPosition"` gets, §4.3), its capsule collider,
`world.createCharacterController(0.01)` (offset 1 cm) plus a second "carry" KCC with the same
offset and no snap, autostep or slope settings (§6.1). Settings applied at creation and whenever
the knobs change:

| Rapier call                                                                   | Value                                     | Why                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `setUp`                                                                       | (0, 1, 0)                                 | world up (`up()` is broken in 0.21; physics stores up itself)                                                                                                                                          |
| `setMaxSlopeClimbAngle`                                                       | `slopeLimitDeg + SLOPE_MARGIN_DEG` (0.5°) | a slope exactly at the limit stalls in Rapier (VERIFIED at 45°)                                                                                                                                        |
| `setMinSlopeSlideAngle`                                                       | `slopeLimitDeg`                           | walkable slopes never slide; steeper ones do                                                                                                                                                           |
| `enableAutostep(stepHeight + STEP_MARGIN, 0.2, true)`                         | `STEP_MARGIN` = 0.05 m, min width 0.2 m   | 0.30 m steps climb, 0.40 m block (VERIFIED with 0.35 / 0.30 / 0.45)                                                                                                                                    |
| `enableSnapToGround(snapDistance)`                                            | 0.2 m                                     | keeps `computedGrounded()` true on its own, with **no** downward stick move: 0 non-grounded Ticks on flat ground and down 22.5°/45° ramps at 7 m/s (VERIFIED); a stick plus snap stalls the KCC (§0.1) |
| `setSlideEnabled(true)`                                                       | on                                        | sliding along walls (PHY-09, PHY-11)                                                                                                                                                                   |
| `setApplyImpulsesToDynamicBodies(pushMass > 0)`, `setCharacterMass(pushMass)` | 40 kg                                     | toy blocks get pushed, the character keeps walking (VERIFIED with 80 kg)                                                                                                                               |
| `computeColliderMovement(..., EXCLUDE_SENSORS, groups, predicate)`            | always                                    | sensors are walls by default; the KCC ignores the collider's own groups                                                                                                                                |

The capsule collider uses `ActiveCollisionTypes.ALL` so it enters static sensors, and solver class
`DEFAULT`. Driven bodies (kinematic kinds) receive the KCC's push impulse but their velocity is
overwritten in the same `physics.step` before `world.step`, so they never drift.

**Lane-locked move** (Z-locked characters, `CharacterMoveRequest.lockZ`). The desired Z is 0, but
Rapier's slide along a collision normal with a Z component produces Z motion (VERIFIED: 0.055 m per
Tick against a wall yawed 30°), and dropping the applied Z instead tunnels through such a wall. So
for each of the two passes the backend runs the KCC with desired Z = 0 and then checks the applied
translation: when `|applied.z| > 1e-9`, it discards the slide and uses the translation applied
before the **first** reported collision whose normal has `|normal.z| > 1e-4`
(`computedCollision(i).translationDeltaApplied`; every earlier collision had a normal in the XY
plane, so that translation has no Z beyond rounding), with its Z set to exactly 0. Collisions after
that one are not reported to the feel layer, except that the out-of-lane collision itself counts
as a wall (`wallSide` from its normal's X sign) when `|normal.y| < 0.3`. Effect: geometry aligned
with the lane (block-kit boxes, ramps rotated about Z, steps) behaves exactly as without a lock;
geometry not aligned with the lane (a wall yawed about Y, a ramp rotated about X) **stops** a
Z-locked character at first contact instead of sliding it along. Z-locked characters never leave
the lane and never pass through geometry.

Implementation note (stream P2): Rapier's f32 contact normals on lane-aligned floors, ramps and
steps carry up to 0.04 of Z, and the KCC then applies up to 0.25 % of the move as Z (measured on
flat ground and 22.5°/45° ramps at 1, 2 and 7 m/s), so the literal thresholds (`|applied.z| > 1e-9`, `|normal.z| > 1e-4`)
truncated ordinary moves and stalled walking on flat ground. `rapier_character.ts` treats applied
Z up to `max(1e-6, 1 % of the desired XY move)` as noise (dropped, not a lane clamp) and looks for
the first collision with `|normal.z| > 0.05`; a wall yawed 30° slides about 50 % and is still
stopped at first contact. Walls yawed by less than about 0.6° count as aligned. Ground collisions
count when `normal.y >= cos(slopeLimitDeg) − 1e-4` (f32 normals of a ramp exactly at the limit).

Known KCC limits (documented, not worked around in M02): a character standing on another character
cannot walk (Rapier kinematic ground); characters do not push each other; Z-locked characters stop
at, and do not slide along, colliders that are not aligned with the lane (above); a platform
spinning about Y does not carry a Z-locked rider (§6.1).

### 5.4 Derived jump numbers

```ts
// src/jump_physics.ts
export interface JumpPhysics {
  /** Upward gravity while rising, m/s² (positive number). */
  readonly gravity: number;
  /** Launch speed for `height`, m/s, compensated for the discrete Tick (see launchSpeedFor). */
  readonly speed: number;
}
/**
 * gravity = 2·height / timeToApex²; speed = launchSpeedFor(gravity, height, fixedDelta)
 * = 2·height / timeToApex + gravity·fixedDelta / 2. height 0 gives speed 0. Pure, no allocation
 * beyond the result.
 */
export function jumpPhysics(height: number, timeToApex: number, fixedDelta: number): JumpPhysics;
/**
 * Launch speed that makes the §5.5 integration (gravity applied before the move in every Tick,
 * the launch Tick included) peak at `height`: sqrt(2·gravity·height) + gravity·fixedDelta / 2
 * (0 when height is 0). The continuous formula sqrt(2·g·h) loses ≈ v·dt/2 of height
 * (VERIFIED: 1.915 m instead of 2.0 m with the platformer defaults at 60 Hz).
 */
export function launchSpeedFor(gravity: number, height: number, fixedDelta: number): number;
```

With the platformer defaults at 60 Hz: gravity 27.7 m/s² rising, 44.3 m/s² falling (× 1.6),
launch speed 10.76 m/s (10.53 + 0.23), held apex 2.0 m (+ ≈ 1 cm from the apex hang), time to
apex ≈ 0.39 s, airtime of a held jump ≈ 0.68 s plus 0.1 s of apex hang, so a 7 m/s run clears a
4 m gap. The air jump and wall jump use the same rising gravity with their own heights
(`launchSpeedFor(g, h, dt)`). All characters fall with `gravity × fallGravityMultiplier` when not
rising, also after walking off a ledge. `feel_step.ts` caches `jumpPhysics` per character and
recomputes it only when `height`, `timeToApex` or `fixedDelta` changed (no per-Tick allocation).

### 5.5 The per-Tick state machine

`stepCharacter` (in `src/controllers/feel_step.ts`) is called by `physics.controllers` once per
character per Tick, in query order. It is a family of pure functions over plain objects; Rapier is
reached only through `PhysicsBackend.moveCharacter` (§16.2), so every rule below is unit-tested with
the fake backend. Notation: `T` = `ctx.time.tick`, `dt` = `ctx.dt`, `W(s)` =
`timer.windowTicks(ctx.time, s)`, `D(s)` = `timer.start(ctx.time, s)` (end Tick of a duration),
`k` = the active `movement` knobs, `jp` = `jumpPhysics(k.jump.height, k.jump.timeToApex, dt)`,
`g` = `jp.gravity`, `V(h)` = `launchSpeedFor(g, h, dt)`,
`p` = `intent.jumpPressedTick`, `dp` = `intent.dashPressedTick`, `s` = `characterState`.

```text
states: grounded | airborne | wallSlide | dash | stunned

grounded  --jump fires (step 6)-----------------> airborne   (characterJumped ground|buffered)
grounded  --no ground after the move------------> airborne   (lastGroundedTick stays: coyote)
airborne  --ground after the move, vy <= 0------> grounded   (characterLanded; then step 9b)
airborne  --platformer, wall contact, vy < 0,
            wish into the wall-----------------> wallSlide
wallSlide --jump fires (wall jump)--------------> airborne   (characterJumped wall)
wallSlide --no wall / wish not into it----------> airborne
wallSlide --ground after the move---------------> grounded
any but stunned --dash press, dash allowed------> dash
dash      --T >= dashEndTick--------------------> grounded or airborne (by the move result)
any       --applyKnockback / explode------------> stunned
stunned   --T >= stunEndTick--------------------> grounded or airborne
```

Helper `jumpPress(T)` = `p >= 0 && p <= T && p > s.jumpConsumedTick && T - p <= W(k.jump.bufferTime)`.
Helper `launch(kind, speed)`: `vy = speed`; when `inheritPlatformVelocity` and the character is on a
driven body (`carrierVelocity` below), add its horizontal components (Z only when unlocked) and
`max(0, carrierVelocity.y)` to `v`; `jumping = true`, `jumpCutDone = false`,
`s.lastGroundedTick = -1`, `s.jumpConsumedTick = p`, `s.jumpedTick = T`, `grounded = false`,
`mode = airborne`; emit `characterJumped { entity, kind }`.

Order of one Tick (normative):

1. **Read.** `move` = `intent.move` clamped to length 1. `carrier` = `s.ground` when `s.grounded` and
   that Entity has a driven body, else null. `carry` = `carryDelta(carrier, position)` and
   `carrierVelocity = carry / dt` (zero without a carrier; §6.1).
2. **Stunned?** If `T < s.stunEndTick`: `s.jumpConsumedTick = max(s.jumpConsumedTick, p)`,
   `s.dashConsumedTick = max(s.dashConsumedTick, dp)` (presses during stun are discarded); move,
   jump and dash are ignored; horizontal velocity moves toward 0 at the ground or air deceleration;
   gravity applies (step 7); go to step 8. Else if `mode == stunned`, leave stun (the move result
   decides the next mode).
3. **Dash.** If `k.dash.enabled && dp == T && dp > s.dashConsumedTick && T >= s.dashReadyTick &&
   mode != dash` and (`grounded` or `s.airDashesUsed < k.dash.airDashes`): direction per §5.2,
   `velocity = dir · speed` (vertical 0), `s.dashEndTick = D(duration)`,
   `s.dashReadyTick = D(cooldown)`, `s.airDashesUsed += grounded ? 0 : 1`, `s.dashConsumedTick = dp`,
   `mode = dash`. While `mode == dash && T < s.dashEndTick`: velocity stays `dashDirection · speed`,
   no gravity, skip to step 8. In the first Tick with `T >= s.dashEndTick` the horizontal speed is
   clamped to `k.ground.maxSpeed` along the dash direction.
4. **Horizontal velocity.** Wish = per §5.2 × `k.ground.maxSpeed` (zero while
   `T < s.wallJumpLockEndTick`). Rate on the ground: `acceleration` when the wish is nonzero and
   `dot(wish, v) >= 0`, `turnAcceleration` when it points against `v`, `deceleration` when the wish
   is zero; in the air `air.acceleration` / `air.deceleration` the same way. `v` moves toward the
   wish by at most `rate · dt` (platformer: the X component; planar modes: the XZ vector).
5. **Wall memory.** `wallSide` is the value from the previous Tick (set in step 9).
6. **Jump (start of Tick)**, first match wins:
   - **Drop-through:** `jumpPress(T) && p == T && move.y < -0.5 && grounded` on a `oneWay` collider
     → `s.dropThroughEndTick = D(k.jump.dropThroughTime)`, `s.jumpConsumedTick = p`. No jump.
   - **Ground / coyote:** `jumpPress(T) && k.jump.enabled && (grounded || (s.lastGroundedTick >= 0
     && T - s.lastGroundedTick <= W(k.jump.coyoteTime)))` → `launch(kind, jp.speed)` with
     kind `ground` (grounded, `p == T`), `buffered` (grounded, `p < T`) or `coyote` (not grounded).
   - **Wall jump** (platformer, `k.wall.enabled`, not grounded, `jumpPress(T)`, `mode == wallSlide`
     or `wallSide != 0`): `vx = -wallSide · k.wall.jumpAwaySpeed`,
     `vy = V(k.wall.jumpHeight)`, `s.wallJumpLockEndTick = D(k.wall.inputLockTime)`,
     `jumping = true`, `jumpCutDone = false`, `s.jumpConsumedTick = p`, `s.jumpedTick = T`, kind
     `wall`.
   - **Air jump:** `p == T && p > s.jumpConsumedTick && !grounded && k.jump.enabled &&
     s.airJumpsUsed < k.jump.airJumps` → `launch("air", V(k.jump.airJumpHeight))`,
     `s.airJumpsUsed += 1`.
7. **Vertical velocity.**
   - Variable height: `jumping && vy > 0 && !intent.jump && !jumpCutDone` →
     `vy *= releaseVelocityScale`, `jumpCutDone = true`.
   - Gravity scale (first match): `apexGravityMultiplier` when `jumping && intent.jump &&
     |vy| < apexSpeedThreshold`; `fallGravityMultiplier` when `vy <= 0`; else 1.
     `vy -= g · scale · dt`, except when grounded and not jumping: `vy = 0`.
   - `mode == wallSlide` → `vy = max(vy, -k.wall.slideSpeed)`. Always `vy = max(vy, -maxFallSpeed)`.
   - `jumping = false` once `vy < -apexSpeedThreshold`, so the apex hang covers both sides of the
     apex.
8. **Move.** `desired = velocity · dt`, nothing added: there is **no downward stick** (a grounded,
   non-jumping character has `vy = 0` from step 7, and snap-to-ground keeps it grounded; a stick
   plus snap stalls the KCC, §0.1). Z component 0 when Z-locked (lane-locked move, §5.3). The
   backend runs the two KCC passes (§6.1): own movement against the whole world (one-way predicate
   active), then `carry` with the carrier excluded, both from the same start pose. The result gives
   the applied translation, `kccGrounded` (Rapier's `computedGrounded()`), wall contact (a collision
   with `|normal.y| < 0.3`; `wallSide = -sign(normal.x)` in platformer mode), a ceiling hit
   (`normal.y < -0.7`) and the ground, found in this order:
   1. the most upward own-pass collision with `normal.y >= cos(slopeLimitDeg)` (from
      `computedCollision`), when one was reported;
   2. else, when `kccGrounded`: a downward `castShape` of the capsule from the pose after the move,
      max distance `snapDistance + 0.02` (2 × offset), with the same filter groups, `EXCLUDE_SENSORS`,
      one-way predicate and own collider excluded (the carrier is **not** excluded); its hit counts
      when `normal.y >= cos(slopeLimitDeg)` (needed because, without a stick, Rapier reports the
      ground collision only on some Ticks, VERIFIED);
   3. else no ground was found this Tick (`ground` stays null in the result).
      For the ground found, the result also says whether it is one-way and whether it is a driven body.
9. **Resolve.**
   - `grounded = kccGrounded && vy <= 0`. When `kccGrounded` but neither 8.1 nor 8.2 found a ground
     (a pure snap with nothing walkable under the cast), `ground`, `groundNormal`, one-way-ness and
     driven-ness keep their previous values.
   - A blocked move removes the velocity component into each blocking normal
     (`v -= n · min(0, dot(v, n))`), so pushing into a wall never accumulates speed. A ceiling hit
     sets `vy = min(vy, 0)`.
   - **(a) Landing** (was airborne or wallSlide, now grounded): emit
     `characterLanded { speed: max(0, -vyBeforeMove), ground }`, `s.landedTick = T`,
     `s.airJumpsUsed = 0`, `s.airDashesUsed = 0`, `vy = 0`, `jumping = false`, `mode = grounded`
     (unless dash).
   - **(b) Buffered landing jump:** right after (a), if `jumpPress(T) && k.jump.enabled` →
     `launch("buffered", jp.speed)` in this same Tick, with `carrierVelocity` taken from the
     new ground (`carrierVelocity(newGround, position)` when it is a driven body). The character's
     position this Tick is the landing point; it rises from the next Tick's move. A fired buffered
     jump never leaves a grounded Tick without upward velocity.
   - **Grounded** (no jump fired): `s.lastGroundedTick = T`, `s.ground`, `s.groundNormal`,
     `s.groundY = feetY` (position after the move minus `height / 2`), `s.platformVelocity` =
     `carrierVelocity(ground, position)` or zero.
   - **Not grounded:** `s.ground = null`, `s.platformVelocity = 0`. If the character had a carrier at
     the start of the Tick and no jump fired (walk-off, drop-through, carrier moved away) and
     `inheritPlatformVelocity`: `v.xz += carrierVelocity.xz` (Z only when unlocked),
     `vy += max(0, carrierVelocity.y)`. `mode = wallSlide` when platformer, `k.wall.enabled`, a wall
     contact, `vy < 0` and `sign(wish.x) == wallSide`; else `airborne` (unless dash or stunned).
10. **Facing.** Per §5.2; `facingYawDeg` turns toward the target yaw by at most
    `turnSpeedDegPerS · dt` (shorter arc, `wrapAngle`). Carried planar-mode characters also turn by
    the carrier's yaw delta.
11. **Write.** `s.velocity = v`, `s.mode`, `s.grounded`, `s.wallSide`; the body's next kinematic
    translation = current + applied translation; `physics.writeback` writes `transform` from it.

Timing guarantees the exit-criterion tests assert (60 Hz, platformer defaults):

- **Coyote:** `G` = the last Tick that ends grounded before walking off a ledge. A press in Tick
  `G + k` jumps (kind `coyote`) for `k <= 6` (`W(0.1) = 6`, 100 ms) and does not for `k = 7`
  (117 ms).
- **Buffer:** `L` = the landing Tick (the first Tick whose move ends grounded). A press in Tick
  `L − 7` (117 ms before, `W(0.12) = 7`) fires in Tick `L` with kind `buffered`; a press in `L − 8`
  (133 ms) does not fire (the character lands and stays grounded).
- **Held apex:** with `apexGravityMultiplier: 1` the held apex (feet rise) is within 1 cm of
  `jump.height`, at 60 Hz and 30 Hz; with the defaults it is in `[height, height + 0.03]` m.
- **Variable jump:** a tap (`jump` held only in the press Tick) is cut in the next Tick; the tapped
  apex is ≈ 31 % of the held apex (≤ 60 % required, ≥ 20 % so it is still a hop).
- **No stalls:** walking on flat ground at 1, 2 and 7 m/s for 240 Ticks (`ground.maxSpeed` set to
  that speed), no Tick after the acceleration has zero X movement, the distance covered is within
  1 % of `v·t` (VERIFIED with this design: 8.00 m of 8.00 at 2 m/s, 28.00 of 28.00 at 7 m/s), every
  Tick ends grounded, and the capsule center never drops below `floor + height/2 − 1e-3` m.
- **Jump latency:** a press while grounded leaves the ground in the same Tick (step 6 runs before
  the move).
- **Idempotence:** running `stepCharacter` twice from copies of the same Component data and intent
  yields bit-identical outputs (invariant P7).

Implementation notes (stream P2):

- Step 9, blocked velocity: the wall rule removes the speed into a wall only while the character
  is **not grounded** after the move. A step being climbed by Rapier's autostep reports the same
  wall-like normal, and zeroing the speed there stopped grounded characters at 0.3 m steps; on the
  ground the KCC blocks the move itself, and the speed stays bounded by `ground.maxSpeed`.
- Step 9(a), landing: "was airborne" means `!grounded && mode != "grounded"` at the start of the
  Tick, so a freshly spawned character (default mode `grounded`, `grounded` false) settles onto
  the ground without a `characterLanded` event; teleport() sets `mode` to `airborne` and does get
  one.
- `characterIntent` stays untouched, and the per-character runtime record
  (`controllers/step_context.ts`) only caches derived numbers (jump physics, the windows `W(s)`),
  recomputed when their inputs change.
- Held apex with the defaults: `[height, height + 0.03]` holds at 60 Hz (2.006 m); at 30 Hz the
  coarser hang Ticks give 1.998 m, inside the 1 cm bound, which `jump_test.ts` asserts there.

Implementation note (review): in a Tick where a ground or buffered jump launches before the move
from a driven carrier, `launch` already adds the carrier's velocity to the own velocity, so the
carry pass is skipped in that Tick (the request's carry is zeroed): the launch Tick moves by the
own velocity plus one carry, not two (steps 1, 6 and 8 read literally counted it twice). The
walk-off rule is unchanged (carrier velocity added after the move). `launch` takes the
per-character context (`io`, `runtime`, `env`) plus kind, speed and carrier velocity, and the
lane rule (`platformer` mode or sideScroller) is computed once per Tick as `runtime.lockZ`.

### 5.6 Lifecycle rules

- Characters spawned by a Level move normally from Tick 0: engine's `physics.settle()` after the Level
  load makes every Level collider visible (P4).
- A character spawned during play gets its body at the flush; its first move runs in the next Tick
  and sees the colliders that existed at the last Rapier step. Colliders spawned in the same flush
  become visible one step later, so a floor and a character spawned together at runtime may let the
  character drop by one Tick of gravity (≈ 8 mm); spawn the floor one Tick earlier, or spawn both in
  a Level.
- Teleport: `teleport()` (§6.5) or a write to `transform.position` (external write) moves the body
  in the next `physics.sync`. `teleport()` also clears ground, carry and coyote state.
- Changing `height` or `radius` rebuilds the capsule; every other knob (including `movement.mode`)
  applies in the next Tick.
- `height < 2 × radius` logs TAE6201 and builds nothing (tested in `controller_core_test.ts`).

---

## 6. `@toyart/physics`: moving platforms, one-way platforms, joints, impulses, teleport, debug view

### 6.1 Moving platforms (PHY-13)

```ts
// src/components/platform_path.ts
export const PlatformPath = defineComponent("platformPath", {
  doc:
    "Drives a kinematicPosition body along waypoints and/or spins it. Evaluated in tick before the physics step, so riders and the platform never disagree.",
  fields: {
    points: field.list(field.vec3({ unit: "m" }), {
      maxLength: 16,
      doc: "World Positions. Fewer than 2: no translation (spin only).",
    }),
    speed: field.number({
      default: 2,
      min: 0,
      unit: "m/s",
      doc: "Along the path. 0: progress is driven by tweens or code.",
    }),
    mode: field.enum(["pingPong", "loop", "once"]),
    ease: field.enum(["easeInOutSine", "linear"], {
      doc: "Per segment; easeInOutSine follows the block-kit rule.",
    }),
    pauseSeconds: field.number({
      default: 0.5,
      min: 0,
      unit: "s",
      doc: "Wait at each waypoint (storybook.md: pause 0.5 s at ends).",
    }),
    progress: field.number({
      default: 0,
      min: 0,
      doc:
        "Segment index + fraction: 0 .. points.length - 1 (pingPong, once) or 0 .. points.length (loop, where segment points.length - 1 runs from the last point back to the first). Tweenable.",
    }),
    direction: field.integer({
      default: 1,
      min: -1,
      max: 1,
      doc: "Runtime: +1 forward, -1 backward (pingPong).",
    }),
    pauseEndTick: field.tick({ doc: "Runtime." }),
    spinDegPerS: field.vec3({
      unit: "deg/s",
      doc: "Continuous rotation about the body origin, World axes.",
    }),
  },
});
// src/platforms/platform_path_eval.ts (pure)
/**
 * Position on the path for `progress` (eased per segment) into `out`. `progress` is clamped to
 * [0, points.length - 1] for pingPong/once; for loop it is taken modulo points.length, so
 * points.length samples the first point again.
 */
export function samplePlatformPath(
  out: Vec3,
  path: Readonly<ComponentData<typeof PlatformPath>>,
  progress: number,
): Vec3;
```

Rules:

- Valid only together with `rigidBody { kind: "kinematicPosition" }`; on any other kind (or without
  `rigidBody`) it logs TAE6108 (warn, once per Entity) and is ignored.
- `physics.sync` advances `progress` by `speed · dt / segmentLength` along `direction` (unless
  `T < pauseEndTick`), handles the ends (`pingPong` reverses at 0 and `points.length − 1`; `loop`
  runs the closing segment from the last point to the first and wraps `progress` from
  `points.length` to 0 (forward) or from 0 to `points.length` (backward), keeping the remainder;
  `once` stops at `points.length − 1`), starts a pause at each waypoint (`pauseEndTick = timer.start(time,
  pauseSeconds)`), writes `transform.position` from `samplePlatformPath` and `transform.rotation` by
  integrating `spinDegPerS` (`quat.fromAxisAngle`, `quat.multiply`, `quat.normalize`), and records
  the previous and new target poses in the slot. `easeInOutSine(t) = 0.5 − 0.5·cos(π·t)` is
  implemented locally (physics does not import animation).
- With `speed 0`, `progress` is whatever gameplay or a tween wrote (tweens write it in `postTick` of
  the previous Tick; the platform and its riders still agree, because both use the pose computed in
  this Tick's `physics.sync`).
- A `kinematicPosition` body without `platformPath` uses `transform` as its target. Writes to
  `transform` from `tick` Systems (before physics) are exact; writes from `postTick` (for example a
  tween on `transform.position`) are seen by physics one Tick later, so the drawn pose leads the body
  by one Tick (≤ speed / 60 m). Prefer `platformPath` and tween `platformPath.progress`.
- **Driven bodies are never stopped by static geometry**: solver class `DRIVEN` (§4.2) means a lift
  sliding along a shaft wall, or a drawer touching the shelf frame, reaches its target every Tick.
- **Carry** (`src/platforms/carry.ts`, pure):

  ```ts
  /** Rigid pose delta of a carrier applied to point p: c1 + q1·q0⁻¹·(p − c0) − p (pose 0 = previous target, 1 = this Tick's target). */
  export function carryDelta(
    out: Vec3,
    p: Readonly<Vec3>,
    c0: Readonly<Vec3>,
    q0: Readonly<Quat>,
    c1: Readonly<Vec3>,
    q1: Readonly<Quat>,
  ): Vec3;
  /** carryDelta / dt: the carrier's velocity at p this Tick. */
  export function carrierVelocity(
    out: Vec3,
    p: Readonly<Vec3>,
    c0: Readonly<Vec3>,
    q0: Readonly<Quat>,
    c1: Readonly<Vec3>,
    q1: Readonly<Quat>,
    dt: number,
  ): Vec3;
  ```

  A character grounded on a driven body at the start of the Tick is carried by that body's exact
  target delta. The backend runs a **second KCC pass** with the carry as desired translation, the
  carrier's collider excluded by `filterPredicate`, from the same start pose as the own-movement
  pass, and adds both results (walls still stop a carried character; the platform surface cannot
  block its own carry). Planar-mode characters turn with the carrier's yaw delta.
- **Z-locked riders and spin about Y.** A Z-locked character (§5.2) gets the carry with its Z
  component dropped (lane rule), so a platform spinning about Y turns underneath it like a
  turntable instead of carrying it (VERIFIED: 4.19 m disc-relative drift over 10 s at 45°/s).
  Spinning platforms are meant for `full3d`/`topDown` Levels; side-scroller Levels use platforms on
  a path (a loop path approximating a circle in the XY plane carries a lane-locked rider exactly,
  because its carry has no Z component). The rotating-platform exit test therefore uses a
  `thirdPerson` and a `topDown` character in the `full3d` Perspective.
- **Momentum.** `characterState.platformVelocity` holds the carrier's velocity at the character
  every grounded Tick. With `inheritPlatformVelocity` (default true) a character leaving the carrier
  (jump, walk-off, drop-through, buffered landing jump off a moving surface) gets the carrier's
  horizontal velocity plus its upward vertical velocity added to its own (§5.5), so jumping off a
  rising lift or a sliding drawer keeps the carrier's momentum.
- Measured (VERIFIED with this exact scheme): still rider on a platform spinning 45°/s: 0.21 mm drift
  in its platform-relative position over 10 s; 90°/s: 0.07 mm; 45°/s plus 2 m travel: 0.09 mm;
  45°/s plus 1 m vertical bob: 0.06 mm. The exit criterion allows 10 mm.

Implementation note (stream P2): `src/platforms/platform_path_eval.ts` also exports
`stepPlatformPath(path, transform, time)` (advance, sample, spin; called by `physics.sync`),
`advancePlatformPath(path, time)` and `spinPlatformRotation(rotation, spinDegPerS, time)`. They
integrate over `time.delta` (the fixed delta) instead of a separate `dt` argument, and write only
the changed components of `transform`, so a moving platform costs no allocation in the helpers
(a fraction passed to a call V8 does not inline is boxed). `stepPlatformPath` still accepts and
ignores a fourth `dt` argument for existing callers. With `pauseSeconds 0` the distance left
over at a waypoint carries into the next segment; with a pause it is dropped.

Implementation note (review): the carry pass starts where the own pass ended, not from the start
pose: the capsule is moved to the end of pass 1 for pass 2 and put back afterwards (Rapier moves it
in the step). Two passes from the same pose each stop at a wall on their own, so their sum ended up
to the smaller pass inside the wall (about 4 cm for a character walking while carried toward a
wall). Walls now stop a carried, walking character at the KCC skin in every mode.

### 6.2 One-way platforms (PHY-14)

- **Characters** (KCC predicate, built once per character, reading only JS caches): a collider with
  `oneWay` is ignored by the own-movement pass when any of these holds: the character's
  `velocity.y > 0`; the character's feet (`position.y − height/2`) are below the collider's cached
  top minus 0.02 m; `T < dropThroughEndTick`. The feet height is taken from the character's pose at
  the start of the Tick. The collider's top (world AABB max Y, any shape) is cached when it is built
  and, for colliders on driven bodies, refreshed in `physics.sync` from the pose **Rapier currently
  holds** (the result of the last completed step, i.e. the previous target), before this Tick's
  target is set. That is the same pose the own-movement pass collides with (P4), so a rider on a
  rising one-way lift (1.5 m/s = 2.5 cm per Tick, more than the 0.02 m tolerance) is compared
  with the surface it actually stands on and never falls through.
- **Dynamic bodies** (Rapier `PhysicsHooks.filterContactPair`, active on one-way colliders only): a
  sticky per-pair decision. When a pair's hook is called and the pair was not seen in the previous
  step, decide `solid = body.vy <= 0 && bodyBottom >= platformTop − 0.05` from a JS cache (each awake
  dynamic body's vertical velocity and bottom, filled in `physics.step` right before `world.step`);
  keep that decision while the pair keeps being reported, drop it when it is not reported for a step.
  `solid` returns `SolverFlags.COMPUTE_IMPULSE`, otherwise `SolverFlags.EMPTY`. A stateless rule fails
  (landing contacts penetrate 6–9 cm and flip to "pass"; VERIFIED). Sleeping bodies get no hook calls,
  so physics wakes a body when its pair decision would change.
- Axis-locked bodies work unchanged (the hook is per pair, locks are per body).
- "Up" is world +Y for every one-way collider; tilted one-way colliders still use world up.

### 6.3 Joints (PHY-15)

```ts
// src/components/joint.ts
export const Joint = defineComponent("joint", {
  doc:
    "Connects this body to `other` (null: to the world at `otherAnchor`). One joint per Entity; chains use one per link.",
  fields: {
    kind: field.enum(["fixed", "revolute", "prismatic", "spherical"]),
    other: field.entity(),
    anchor: field.vec3({ unit: "m", doc: "In this body's local space." }),
    otherAnchor: field.vec3({
      unit: "m",
      doc: "In other's local space, or a World Position when other is null.",
    }),
    axis: field.vec3({
      default: { x: 0, y: 1, z: 0 },
      doc: "revolute: hinge axis; prismatic: slide axis (this body's local space).",
    }),
    limits: field.object({
      enabled: field.boolean(),
      min: field.number({ default: -45, doc: "deg (revolute) or m (prismatic)." }),
      max: field.number({ default: 45 }),
    }),
    motor: field.object({
      mode: field.enum(["off", "velocity", "position"]),
      target: field.number({ doc: "position mode: deg (revolute) or m (prismatic)." }),
      velocity: field.number({ doc: "velocity mode: deg/s or m/s." }),
      stiffness: field.number({ default: 500, min: 0 }),
      damping: field.number({ default: 50, min: 0 }),
      maxForce: field.number({ default: 1000, min: 0, unit: "N" }),
    }),
    contactsEnabled: field.boolean({ doc: "Let the two jointed bodies collide." }),
  },
});
```

Rules: the joint is created when both bodies exist (Rapier `createImpulseJoint`; `other: null` uses
one shared fixed anchor body per World). `limits` and `motor` changes are applied in place
(`setLimits`, `configureMotorVelocity`/`configureMotorPosition`, `setMotorMaxForce`); `kind`,
`other`, anchors or axis changes rebuild it. Degrees are converted to radians at the Rapier call.
When `other` is despawned, Rapier removes the joint with the body; physics forgets the joint and
recreates it if `other` points to a live body again. `other` equal to the Entity itself, an `other`
without a body, a zero axis or `limits.min > max` log TAE6401 and create no joint. Spherical joints
ignore `axis`, `limits` and `motor` in M02.

Implementation note (stream P1): Rapier joints are created with `other` as body 1 and this
Entity as body 2 (`anchor1 = otherAnchor`, `anchor2 = anchor`), so limits and motors move this
body relative to `other` and a positive motor velocity turns it counterclockwise about `axis`.
`motor.mode: "off"` sets the motor's max force to 0: `configureMotor(0, 0, 0, 0)` still brakes
the joint in Rapier 0.21 (probed). Turning `limits.enabled` off rebuilds the joint (Rapier has no
call to remove limits). A joint whose `other` was spawned in the same flush is created by the next
`physics.sync` (or `settle`) without an error; TAE6401 is logged once per change of the data.

### 6.4 Impulses, knockback and explosions (PHY-18)

```ts
// src/impulses.ts
/**
 * Dynamic body: adds an impulse (N·s, World axes), queued and applied in the next physics.step before
 * Rapier steps (locked components zeroed). Character Controller: adds impulse / characterController.mass
 * to characterState.velocity at once (locked components zeroed; pushMass plays no part).
 */
export function applyImpulse(world: World, entity: EntityId, impulse: Readonly<Vec3>): void;
/**
 * Knockback with hit-stun. Character Controller: characterState.velocity := velocity (replaced, so
 * knockback reads the same every time), mode stunned until stunSeconds pass (default 0.25 s, the
 * hurt reaction of the Storybook table), jump/dash state cancelled. Dynamic body: its linear velocity
 * is set to `velocity` at the next physics.step (no stun).
 */
export function applyKnockback(
  world: World,
  entity: EntityId,
  velocity: Readonly<Vec3>,
  stunSeconds?: number,
): void;
export interface ExplodeOptions {
  /** m, > 0. */
  readonly radius: number;
  /** Impulse magnitude at the center for dynamic bodies, N·s, falling off linearly to 0 at radius. */
  readonly impulse: number;
  /** Knockback speed at the center for Character Controllers, m/s (linear falloff). Default 0. */
  readonly characterSpeed?: number;
  /** Default 0.3 s. */
  readonly stunSeconds?: number;
  /** Added to every push direction before normalizing, so things pop up. Default 0.3. */
  readonly upwardBias?: number;
  /** Default: every layer except trigger and pickup. */
  readonly layers?: readonly CollisionLayer[];
}
/** Radial push of everything overlapping the sphere (one overlap query, ascending id order). Returns the number of Entities affected. */
export function explode(world: World, center: Readonly<Vec3>, options: ExplodeOptions): number;
```

Rules:

- Callable from Tick phases and outside phases. They write Component data at once (characters) or
  queue Rapier work for `physics.step` (bodies), in call order, so they are deterministic and never
  touch Rapier outside physics Systems (P3).
- Direction in `explode`: `normalize(normalize(p − center) + (0, upwardBias, 0))`; falloff
  `1 − distance / radius`, clamped to [0, 1].
- Non-finite vectors, a non-positive radius or a negative stun throw TAE6109 (all problems).
- A target without a dynamic body or controller at the time the queued work runs (spawned this Tick,
  `fixed`, kinematic, or no physics Components) logs TAE6107 (warn, once per Entity) and does nothing.

Implementation note (review): `applyImpulse` on a Character Controller whose resulting
`velocity.y` is above 0 also leaves the ground at once, like an upward knockback (`leaveGround` in
`controllers/stun.ts`: not grounded, no ground, `lastGroundedTick = -1`, no platform velocity,
mode airborne unless dashing or stunned). Otherwise the grounded rule zeroed the vertical speed in
the next Tick and springs or bounce pads built on `applyImpulse` did nothing.

### 6.5 Teleport

```ts
// src/teleport.ts
export interface TeleportOptions {
  /** New rotation. Default: keep the current rotation. */
  readonly rotation?: Readonly<Quat>;
  /** Default false: rigidBody.velocity/angularVelocity and characterState.velocity are zeroed. */
  readonly keepVelocity?: boolean;
}
/**
 * Moves an Entity with a body or Character Controller (respawn, portal, checkpoint). Writes
 * transform at once; the body follows in the next physics.sync (or settle). Clears ground, carry,
 * coyote and lane state: characterState.grounded = false, ground = null, lastGroundedTick = -1,
 * platformVelocity = 0, jumping = false, mode = airborne (unless stunned); a Z-locked body's lane
 * becomes the new z.
 */
export function teleport(
  world: World,
  entity: EntityId,
  position: Readonly<Vec3>,
  options?: TeleportOptions,
): void;
```

- Callable from Tick phases and outside phases. Non-finite values throw TAE6109. An Entity without
  physics Components just gets its `transform` written.
- A plain write to `transform.position` stays valid (external write, §4.3) and also moves the lane,
  but keeps velocities and character state; `teleport` is the guessable way to respawn.
- Queries see the new pose after the next Rapier step (P4).

### 6.6 Physics debug view (PHY-20)

`physics.debugDraw` (postTick) draws into the core `DebugDraw` (`ctx.debug`) only while
`debugDraw.enabled && physics.debugView`. Engine toggles `physics.debugView` with **F4** when `debug`
is on, through `game.debug.physics`, and through `__toyart.physicsDebug(on)`. It draws primitives
**from slot data** (the shape it built, the body pose read into reused targets); Rapier's
allocating `world.debugRender()` is used only for convex hulls, trimeshes and heightfields (with a
predicate selecting those colliders), and only when such colliders exist.

| What                             | How                                                                                                               | Color                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| box, compound box parts          | `orientedBox`                                                                                                     | per body class below              |
| sphere                           | `sphere`                                                                                                          | per body class                    |
| capsule                          | `capsule`                                                                                                         | per body class                    |
| cylinder, cone                   | two `circle`s (cone: one) plus 4 `line`s                                                                          | per body class                    |
| convexHull, trimesh, heightfield | `debugRender` lines, converted to World Positions                                                                 | per body class                    |
| body class colors                | static `#9A9A9A`, dynamic awake `#4FA3FF`, sleeping `#2D5E8F`, driven `#FFC94F`                                   |                                   |
| sensors                          | as their shape                                                                                                    | `#5CD67A`                         |
| one-way colliders                | as their shape plus an up `arrow` at the center                                                                   | `#FF9A3D`                         |
| characters                       | `capsule`; ground ray from the feet down `snapDistance` (green grounded / red airborne); wall ray ±X (platformer) | `#E7E7E7` / `#5CD67A` / `#FF5C5C` |
| platform paths                   | polyline through `points`                                                                                         | `#FFC94F`                         |
| joints                           | `line` between the two anchors                                                                                    | `#B5179E`                         |
| contacts                         | a 0.1 m cross at each solver contact point of awake pairs, at most 256 per Tick                                   | `#FF5CE1`                         |

Segments beyond the capacity (8,192 per Tick) are dropped by core with TAE1304. 200 toy blocks need
≈ 2,400 segments. With only primitive colliders, the debug view allocates nothing per Tick except
the contact iteration (debug-only, outside the PERF-05 gates).

---

## 7. How physics meets Ticks, interpolation, the Floating Origin and structural changes

### 7.1 Tick and interpolation (PHY-01, PHY-17)

- Rapier steps once per Tick with `timestep = Math.fround(fixedDelta)` (Rapier stores f32), so
  `world.step` and Component time agree. Catch-up Ticks (up to 5 per Frame) step Rapier as often.
  `settle()` adds one step per Level load.
- Paused or time scale 0: no Ticks, no steps. Time scale changes the number of Ticks per Frame, never
  `dt`.
- **Interpolation needs no physics code.** `physics.writeback` writes `transform` in `postTick`,
  before `render.snapshot` (label `phaseEnd`), so render interpolates bodies and characters between
  the previous and current Tick by `time.alpha` (M01 §7.4). A teleport inside a Tick interpolates
  across one Frame (one-Frame smear, accepted); writes outside Ticks snap.

### 7.2 Floating Origin (ADR 0015, PHY-16 seam)

- Bodies are created and teleported at `toOriginRelative(transform.position, floatingOrigin.position)`;
  writeback uses `fromOriginRelative`. Both live in `src/sync/origin_convert.ts` (invariant P2).
- `physics.sync` compares `floatingOrigin.version` with the version its bodies were built for. When it
  changed (a Recenter, M13), `origin_shift.ts` translates every body and static collider by the
  origin delta in one pass before anything else, keeping velocities, sleep state and contacts (no
  writeback, because World Positions do not change). Levels never Recenter in M02; the shift is
  unit-tested against a test Simulation that sets the origin directly.
- Precision: Rapier positions are f32 relative to the origin; at 500 m from the origin one f32 step is
  ≈ 3e-5 m, far inside every M02 tolerance.

Implementation note (stream P1): bodies are built, teleported and read relative to the origin the
physics Resource **tracks** (the origin of the last shift), not the live `floatingOrigin`
Resource, so a body spawned between a Recenter and the next `physics.sync` is shifted together
with the others instead of twice; queries and writeback convert with the same tracked origin.

### 7.3 Structural changes, despawn and Level loads

- Bodies are created and removed by query hooks at the flush after the phase in which the Entity or
  Component was added/removed (M01 §3.4). An Entity spawned in a `tick` System gets its body at the
  `tick` flush (after `physics.step`), is visible to queries after the next Tick's step (P4), and its
  controller moves from the next Tick (§5.6).
- `despawn` removes the slot, records synthesized exits (`reason: "despawned"`), then removes the
  Rapier objects. Removing `collider` or turning `sensor` off records `reason: "disabled"` exits.
- **Level load** (engine, §10.3): despawn every Entity → flush (exits recorded) → `physics.reset()` →
  set Perspective → spawn → `level.setup` → `physics.settle()`. So a Level always starts from a fresh
  Rapier World whose first step has happened, and loading the same Level twice gives identical
  Rapier state.
- Removing `collider` from an Entity with `rigidBody` keeps the body as a massless point body;
  removing `rigidBody` keeps a static collider when `collider` remains (rebuilt).
- `add` of an existing Component (replacement) runs no hooks (M01): the next `physics.sync`
  comparison picks up the new values.

### 7.4 Ordering against gameplay, tweens and the hierarchy

| Writer                                                                        | Phase          | Seen by physics                                                 |
| ----------------------------------------------------------------------------- | -------------- | --------------------------------------------------------------- |
| gameplay / AI / `engine.playerIntent` / `engine.cameraControl`                | tick           | same Tick (`physics.*` run last in tick)                        |
| `animation.tweens` (`platformPath.progress`, `transform` of a kinematic body) | postTick       | next Tick                                                       |
| `applyImpulse`/`applyKnockback` (bodies), `teleport`                          | any Tick phase | next `physics.step` / `physics.sync`                            |
| automation `set`, Level setup                                                 | outside phases | next `settle()` or Tick (teleport if a transform)               |
| `core.hierarchy`                                                              | postTick       | never for bodies (bodies under a `parent` are refused, TAE6104) |

### 7.5 Failure handling

- Rapier throwing anything inside a physics System or `settle`/`reset` marks the World **poisoned**:
  physics logs TAE6004 once with the cause, drops every slot without calling Rapier (including
  `free()`, which would throw), creates a new World, rebuilds every body from Component data through
  the same hook code (`existing: "call"`) and settles (through `stepRapier()`, with the queue and the
  new World's hooks object, §4.11). Every active pair gets a synthesized exit with
  `reason: "disabled"` (the colliders were rebuilt); overlaps that still exist re-enter after the
  settle step. The failing Tick's step is lost; the next Tick continues. A second poison within 60 Ticks
  rethrows as TAE1107 under the Game's `onSystemError` policy.
- `stop()`/dispose runs the Plugin disposer: unsubscribe hooks, `eventQueue.free()`, `world.free()`.

Implementation note (review): `physics.controllers` (KCC moves and ground casts) and
`physics.debugDraw` (`visitDebug` reads Rapier colliders) recover like `sync`, `step` and
`writeback`: a Rapier throw there logs TAE6004 and rebuilds; the characters after the failing one
are not stepped in that Tick.

---

## 8. `@toyart/render`: camera rigs, shake, blends (REN-03, REN-05, REN-06)

### 8.1 The `camera` Component (additive fields)

```ts
// src/components.ts — M01 fields follow, zoom, yawDeg, active unchanged; new fields:
rig: field.enum(["auto", "threeQuarter", "sideScroller", "follow", "orbit", "free"], {
  doc: "auto: sideScroller -> sideScroller, topDown and full3d -> threeQuarter (M01 behaviour, from the perspective Resource). follow/orbit/free are opt-in.",
}),
pitchDeg: field.number({ unit: "deg", doc: "Added to the rig's default pitch; follow/orbit/free clamp the total to the effective pitch limits (rigSettings or the rig defaults)." }),
priority: field.integer({ default: 0, doc: "Among active cameras the highest priority wins, then the lowest id. Camera zones use it." }),
collision: field.boolean({ default: true, doc: "follow/orbit: pull in when geometry is between target and camera (sphere cast)." }),
lookInput: field.boolean({ doc: "engine.cameraControl turns the look Axis into yawDeg/pitchDeg (and the zoom Axis into zoom) for this camera while it is used." }),
trauma: field.number({ default: 0, min: 0, max: 1, doc: "Screen shake amount. Add to it from gameplay; engine.cameraControl decays it (3.4 per second)." }),
zoomPunch: field.number({ default: 0, min: 0, max: 1, doc: "Zoom punch amount (a quick push-in on impacts). Add to it from gameplay; engine.cameraControl decays it (4 per second); render narrows the FOV by zoomPunchFovScale." }),
bounds: field.optional(field.object({ min: field.vec3({ unit: "m" }), max: field.vec3({ unit: "m" }) }, {
  doc: "sideScroller: the view is clamped to these level bounds (soft stop 0.5 s).",
})),
rigSettings: field.optional(field.object({
  distance: field.number({ default: 6, min: 0.5, max: 100, unit: "m", doc: "follow/orbit: distance at zoom 1." }),
  minPitchDeg: field.number({ default: -20, min: -89, max: 89, unit: "deg" }),
  maxPitchDeg: field.number({ default: 60, min: -89, max: 89, unit: "deg" }),
  stiffness: field.number({ default: 120, min: 0, doc: "follow: aim spring stiffness (mass 1)." }),
  damping: field.number({ default: 20, min: 0, doc: "follow: aim spring damping." }),
}, { doc: "follow/orbit/free overrides (REN-03); absent = CAMERA_RIG_DEFAULTS of the rig. free uses only the pitch limits." })),
blendSeconds: field.number({ default: 0.5, min: 0, unit: "s", doc: "Blend into this camera when it becomes the used camera or changes rig (REN-06 default 0.5 s)." }),
```

`yawDeg`, `pitchDeg`, `zoom`, `trauma` and `zoomPunch` are written only in Tick phases (invariant
P9): by `engine.cameraControl` and by gameplay. Render reads them. M01's rule "several active
cameras log TAE2003" becomes "several active cameras with the same top priority log TAE2003".
`rigSettings` with `minPitchDeg > maxPitchDeg`, like `bounds` with `min > max`, logs TAE2007 once per
camera per change; the camera then uses the rig defaults for the invalid part.

`rig: "auto"` keeps the M01 three-quarter rig for `full3d`, so M01 Games and the
`dotnet new toyart-game` template look unchanged; a Game opts into the 3D rigs with
`rig: "follow"`/`"orbit"`/`"free"`.

### 8.2 Rig defaults (pure data)

```ts
// src/camera/rig_defaults.ts
export type CameraRigName = "threeQuarter" | "sideScroller" | "follow" | "orbit" | "free";
export const CAMERA_RIG_DEFAULTS: {
  /** Reads style.camera (M01 behaviour, unchanged). */
  readonly threeQuarter: { readonly source: "style.camera" };
  readonly sideScroller: {
    readonly fovDeg: 20;
    readonly distance: 30;
    readonly pitchDeg: 4;
    readonly near: 1;
    readonly far: 400;
    readonly verticalOffset: 1.5;
    readonly deadZoneHalfWidth: 0.75;
    readonly lookAhead: 2.5;
    readonly lookAheadBlendSeconds: 0.6;
    readonly lookAheadReverseDelaySeconds: 0.25;
    readonly groundFollowRate: 3;
    readonly airWindowHeight: 2.5;
    readonly airWindowBelow: 1;
    readonly fallLookDownAfterSeconds: 1;
    readonly fallLookDown: 2;
    readonly fallLookDownSeconds: 0.4;
    readonly boundsSoftStopSeconds: 0.5;
    readonly follow: { readonly stiffness: 120; readonly damping: 20; readonly mass: 1 };
  };
  readonly follow: {
    readonly fovDeg: 50;
    readonly distance: 6;
    readonly pitchDeg: 20;
    readonly minPitchDeg: -20;
    readonly maxPitchDeg: 60;
    readonly targetHeight: 0.5;
    readonly near: 0.1;
    readonly far: 400;
    readonly collisionRadius: 0.2;
    readonly collisionMargin: 0.05;
    readonly minDistance: 0.6;
    readonly collisionRecoverSpeed: 4;
    readonly follow: { readonly stiffness: 120; readonly damping: 20; readonly mass: 1 };
  };
  /** Same keys and values as follow, with follow: null (no spring). */
  readonly orbit: { /* ... */ readonly follow: null };
  readonly free: {
    readonly fovDeg: 60;
    readonly near: 0.1;
    readonly far: 400;
    readonly minPitchDeg: -89;
    readonly maxPitchDeg: 89;
    readonly moveSpeed: 8;
  };
};
```

Sources: `sideScroller` = storybook.md camera (vFOV 20°, distance 30 m, pitch 4°, offset +1.5 m above
the ground, look-ahead 2.5 m over 0.6 s reversing after 0.25 s, dead zone ±0.75 m, Y follows the
last grounded height at 3/s, 2.5 m airborne window, fall look-down −2 m after 1 s over 0.4 s, bounds
soft stop 0.5 s, soft follow spring 120/20/1). `airWindowBelow` (1 m) is new: short drops do not move
the framing until landing or until the fall look-down. `follow`/`orbit`/`free` are new numbers chosen
for a 1 m toy character in a park: 6 m behind at 20° keeps the character at ~1/8 of the screen
height with a 50° lens. The follow/orbit/free **distance, pitch limits and spring** are per-camera
overridable through `camera.rigSettings` (REN-03); every other number is a constant in M02. M03's
Storybook preset moves the side-scroller numbers into `CameraStyle` without changing the rig
behaviour (§18).

```ts
// src/camera/rig_settings.ts
/** Effective follow/orbit/free settings of one camera. */
export interface FollowSettings {
  distance: number;
  minPitchDeg: number;
  maxPitchDeg: number;
  stiffness: number;
  damping: number;
}
/**
 * camera.rigSettings when present and valid, else CAMERA_RIG_DEFAULTS.follow (free: its own pitch
 * limits); an inverted pitch range falls back to the defaults' range. Writes `out`, allocation-free.
 * Used by the rigs and by engine.cameraControl (pitch clamp), so both clamp identically.
 */
export function resolveFollowSettings(
  out: FollowSettings,
  camera: Readonly<ComponentData<typeof Camera>>,
  rig: CameraRigName,
): FollowSettings;
```

### 8.3 Pure, headless-testable helpers

```ts
// src/camera/active_camera.ts
/** The used camera among `cameras`: active, highest priority, then lowest id; undefined if none. */
export function selectActiveCamera(
  cameras: readonly EntityWith<"camera">[],
): EntityWith<"camera"> | undefined;
/** Resolved rig of a camera (auto resolved from the Perspective). */
export function resolveCameraRig(
  camera: Readonly<ComponentData<typeof Camera>>,
  perspective: Perspective,
): CameraRigName;
/** World yaw (deg) the used camera looks along: threeQuarter style.camera.yawDeg + yawDeg; follow/orbit/free yawDeg; sideScroller 0. 0 without a camera. Allocation-free. */
export function activeCameraYawDeg(world: World): number;

// src/camera/side_scroller_framing.ts
export interface SideScrollerFraming {
  focusX: number;
  focusY: number;
  standOffset: number;
  lookAheadX: number;
  lookDirection: -1 | 0 | 1;
  reverseSeconds: number;
  airborneSeconds: number;
  fallOffset: number;
  initialized: boolean;
  /** Offsets the soft bounds clamp adds to the view center (stream R implementation note). */
  boundsOffsetX: number;
  boundsOffsetY: number;
}
export interface SideScrollerInput {
  /** Followed point (capsule center for characters). */
  readonly target: Readonly<Vec3>;
  readonly velocityX: number;
  readonly velocityY: number;
  /** From CameraPhysics.grounded; non-characters count as grounded. */
  readonly grounded: boolean;
  /** From CameraPhysics.groundY (feet height at the last grounded Tick); non-characters pass target.y. */
  readonly groundY: number;
  readonly bounds?: { readonly min: Readonly<Vec3>; readonly max: Readonly<Vec3> };
  /** Half extents of the view at the rig distance (from the canvas aspect); used by the bounds clamp. */
  readonly viewHalfWidth: number;
  readonly viewHalfHeight: number;
}
export function createSideScrollerFraming(): SideScrollerFraming;
/** Advances the framing by dt (seconds). No allocation. */
export function stepSideScrollerFraming(
  state: SideScrollerFraming,
  input: SideScrollerInput,
  dt: number,
): void;

// src/camera/follow_pose.ts
/** Camera position for an aim point, yaw/pitch (deg) and distance; same yaw convention as threeQuarterPose. */
export function followPose(
  out: { position: Vec3; target: Vec3 },
  aim: Readonly<Vec3>,
  yawDeg: number,
  pitchDeg: number,
  distance: number,
): void;
/** Distance after avoidance: min(desired, hit − margin), never below minDistance; recovers outward at recoverSpeed m/s. */
export function avoidCollision(
  current: number,
  desired: number,
  hitDistance: number | null,
  dt: number,
  defaults: typeof CAMERA_RIG_DEFAULTS.follow,
): number;

// src/camera/shake.ts
/** Shake offset (m) and roll (deg) for trauma at time t: amplitude trauma² × 0.15 m, roll trauma² × 3°, 18 Hz value noise seeded by `seed`. */
export function traumaShake(
  out: { offset: Vec3; rollDeg: number },
  trauma: number,
  t: number,
  seed: number,
): void;
/** FOV multiplier for a zoom punch: 1 − 0.15 × punch² (punch clamped to 0..1), so a full punch narrows the FOV by 15 %. */
export function zoomPunchFovScale(punch: number): number;

// src/camera/blend.ts
/** Pose between two poses, eased with easeInOutSine(t) (implemented locally; render does not import animation). */
export function blendPose(
  out: { position: Vec3; target: Vec3 },
  from: Readonly<{ position: Vec3; target: Vec3 }>,
  to: Readonly<{ position: Vec3; target: Vec3 }>,
  t: number,
): void;
```

Side-scroller framing rules (`stepSideScrollerFraming`), numbers from `CAMERA_RIG_DEFAULTS.sideScroller`:

- **First call** (`initialized` false): `focusX = target.x`, `focusY = groundY`,
  `standOffset = target.y − groundY`, everything else 0.
- **X.** `focusX` moves only as far as needed to keep `target.x` within ±0.75 m. The look-ahead
  target is `lookDirection × 2.5 m`; `lookDirection` follows the sign of `velocityX`
  (|v| > 0.5 m/s), but a reversal takes effect only after 0.25 s of continuous opposite movement;
  `lookAheadX` moves toward the target with `damp(…, 3 / 0.6, dt)`.
- **Y (the exit criterion).** The framing targets the **ground height**, not `target.y`. While
  `grounded`: `standOffset = target.y − groundY` and `focusY` moves toward `groundY` with
  `damp(…, 3, dt)`. While airborne: with `feet = target.y − standOffset`, `focusY` does **not**
  change while `feet ∈ [focusY − 1, focusY + 2.5]` (inclusive); when `feet` leaves that window,
  `focusY` moves just enough to put `feet` on the window edge. Airborne for more than 1 s while
  falling (`velocityY < 0`) eases `fallOffset` to −2 m over 0.4 s; landing eases it back to 0 over
  0.4 s.
- **Recorded exception to REN-05 / the exit criterion.** "Vertical framing only moves on landing"
  holds while the character stays inside the airborne window (2.5 m above, 1 m below the framed
  ground) and has fallen for at most 1 s. Outside it (a long fall, a launch higher than any jump)
  the framing follows, because otherwise the character leaves the screen. Every normal jump (held
  apex 2.0 m) and every drop of up to 1 m stays inside the window. The exception is recorded in
  ADR 0032 and in the REN-05 and exit-criterion wording (§17).
- **Bounds.** The resulting view center is clamped to `bounds` shrunk by the view half extents; the
  clamp is approached with a 0.5 s critically damped ease, not a hard stop.
- The backend adds a soft X spring (120/20/1) on top and places the camera at
  `(focusX + lookAheadX, focusY + 1.5 + fallOffset, laneZ + 30)` looking down 4°, where `laneZ` is
  the target's z.

Follow/orbit rules, with `s = resolveFollowSettings(camera, rig)`: aim = followed point + 0.5 m;
yaw = `camera.yawDeg`; pitch = default (20°) + `pitchDeg` clamped to [`s.minPitchDeg`,
`s.maxPitchDeg`] (defaults −20°, 60°); distance = `s.distance` (default 6 m) × `zoom`. `follow`
springs the aim (`s.stiffness`/`s.damping`/mass 1, defaults 120/20/1); `orbit` uses the aim
directly. With `collision`, the backend calls `cameraPhysics.castSphere(aim, dirToCamera,
distance, 0.2, followedEntity)` every Frame and applies `avoidCollision` (pull in at once, recover at
4 m/s, minimum 0.6 m). `free` places the camera at its own `transform` with `yawDeg`/`pitchDeg`
(pitch clamped to its effective limits, default ±89°).

Implementation note (stream R):

- `SideScrollerFraming` has two more fields, `boundsOffsetX` and `boundsOffsetY`: the offset the
  bounds clamp adds to the view center. The dead zone keeps moving `focusX` with the target, so
  easing `focusX` itself toward the clamp would never settle; the separate offset eases toward
  `clamped − unclamped` (0 inside the bounds) and is applied at once on the first call. The ease is
  exponential, 95 % settled after 0.5 s (`damp(…, 3 / 0.5, dt)`), rather than a second-order
  critically damped spring (which would need velocity fields too). A view larger than the bounds
  centers on them. The backend aims at `(focusX + lookAheadX + boundsOffsetX, focusY + 1.5 +
  fallOffset + boundsOffsetY, laneZ)` (the X part through the soft spring) and places the camera
  `30 m × zoom` back along `4° + pitchDeg` with `followPose` (so its z is `laneZ + 30·cos 4°`,
  not exactly `laneZ + 30`).
- The fall look-down offset ramps linearly at 2 m / 0.4 s = 5 m/s (to −2 m while airborne for more
  than 1 s with `velocityY < 0`, back to 0 otherwise); `airborneSeconds` counts the whole airborne
  time. Summed Frame deltas are compared with a 1e-9 s tolerance (60 × 1/60 s is not exactly 1 s).
- A grounded `focusY` within 1e-4 m of `groundY` snaps onto it, so a resting framing is bit-exact
  and an airborne window measured from it is exact.
- The `offset` of `traumaShake` is camera-local (x right, y up, z back); the dispatcher rotates it
  by the camera yaw and shifts the position **and** the look-at point by it (a translation, so the
  shake is visible at the side-scroller's 30 m distance).
- `pitchDeg` is added to the default pitch of every rig (`threeQuarter`: `style.camera.pitchDeg`;
  `sideScroller`: 4°), limited to ±89° there; `zoom` multiplies every rig's distance. The free
  rig's look-at point (also the lights' aim) lies 10 m ahead.

Implementation note (review): "used camera" is now the CONTEXT.md term **Used Camera** (the one
camera rendered; `camera.active` only makes a camera a candidate). `selectActiveCamera` and
`activeCameraYawDeg` keep their M02 names (they are exported) and say in their doc comments that
they return and read the Used Camera; M03 renames them to `selectUsedCamera` and
`usedCameraYawDeg` (old names kept as deprecated aliases for one milestone).

### 8.4 Plugin seam and the backend dispatcher

```ts
// src/render_plugin.ts (additive; the M01 `perspective` option is removed by stream 0: render reads the core Resource)
/** What render needs from physics, injected by engine so render never imports physics. Read-only, allocation-free, Frame phases. */
export interface CameraPhysics {
  /** Distance to the first hit of a sphere of `radius` swept from origin along the unit direction, or null. Only PhysicsOptions.cameraBlockingLayers; ignores sensors and `ignore`'s colliders. */
  castSphere(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    radius: number,
    ignore: EntityId | null,
  ): number | null;
  /** characterState.grounded of a Character Controller; undefined when the Entity is not a character. */
  grounded(entity: EntityId): boolean | undefined;
  /** characterState.groundY (feet height at the last grounded Tick); undefined when not a character. */
  groundY(entity: EntityId): number | undefined;
}
export interface RenderPluginOptions {
  // ...M01 fields except perspective...
  readonly cameraPhysics?: CameraPhysics;
}
// src/renderer.ts (additive)
export interface Renderer {
  // ...M01 members...
  /** Multiplies screen shake (offset and roll). Default 1, or 0 when prefers-reduced-motion is set when the render Plugin is created (createGame). Accessibility setting. */
  shakeScale: number;
}
```

`render.camera` (preRender) per Frame:

1. Used camera = `selectActiveCamera` (TAE2003 only for ties at the top priority; TAE2004 as before).
2. Rig = `resolveCameraRig`; the rig object for that camera computes its pose with the real Frame
   delta (or `time.delta` during `step()`).
3. **Blend.** When the used camera Entity changes and the previous one is still alive, or the rig of
   the used camera changes, the dispatcher blends from the last displayed pose to the new rig's pose
   over the new camera's `blendSeconds` with `blendPose`. It snaps instead when the previous camera
   was despawned (Level load) or `blendSeconds` is 0.
4. **Shake and zoom punch.** `traumaShake(trauma × renderer.shakeScale)` offsets the final
   position and roll (seed = camera id; t = `time.elapsed`). The rig's FOV is multiplied by
   `zoomPunchFovScale(zoomPunch × renderer.shakeScale)` (reduced motion turns both off).
5. `placeObject` + `lookAt` (M01 invariant 7 unchanged). FOV, near and far come from the rig.
6. `bounds` with `min > max` on any axis, or `rigSettings` with `minPitchDeg > maxPitchDeg`, logs
   TAE2007 once per camera per change; the invalid part is ignored (no clamp / default pitch range).

Without `cameraPhysics` (render used alone), avoidance is off and side-scroller framing treats the
target as grounded with `groundY = target.y`. `CameraStyle` is unchanged in M02.

Implementation note (review): the `shakeScale` default reads `prefers-reduced-motion` when the
render Plugin is created (inside the synchronous `createGame`), not in `start()`: the value must
be readable and settable before `start()`, and `start()` must not overwrite a value the Game set.
A Game that wants to follow a later change of the setting listens to the media query and sets
`renderer.shakeScale` itself.

Implementation note (stream R): `src/backend/render_backend.ts` (render-owned, not listed in §16.1)
forwards `cameraPhysics` and the `Renderer` (for `shakeScale`) to the dispatcher, passes the
`perspective` Resource and `time.elapsed` in the camera Frame, and computes the lights'
visible-area estimate from the used rig's distance, FOV and pitch (pitch sine floored at 0.5, so the
shallow side-scroller and follow views do not size the shadow area to the horizon; the 52° Diorama
camera is unchanged). During a blend the FOV and roll ease with the same `easeInOutSine` as the
pose; near and far switch to the new rig at once. The TAE2003 text now names the priority rule.

### 8.5 `packages/render/mod.ts` additions

`CameraRigName, CAMERA_RIG_DEFAULTS, FollowSettings, resolveFollowSettings, selectActiveCamera,
resolveCameraRig, activeCameraYawDeg, SideScrollerFraming, SideScrollerInput,
createSideScrollerFraming, stepSideScrollerFraming, followPose, avoidCollision, traumaShake,
zoomPunchFovScale, blendPose, CameraPhysics`.

---

## 9. `@toyart/input`: modifiers, Tick device, haptics, recording and replay (INP-05, INP-11, INP-12, QA-14)

### 9.1 Default Actions and options (additive)

```ts
// src/input_names.ts
export interface InputActions {
  jump: true;
  interact: true;
  dash: true;
}
// src/default_bindings.ts
defaultInputOptions.actions.dash = ["ShiftLeft", "ShiftRight", "Gamepad.R1"];
export interface InputOptions {
  // ...M01 fields...
  /** A release within this many seconds of the press is a tap. Default 0.2. */
  readonly tapSeconds?: number;
  /** Two taps whose presses are at most this far apart are a double tap. Default 0.3. */
  readonly doubleTapSeconds?: number;
}
```

`tapSeconds`/`doubleTapSeconds` outside 0.01..2 throw TAE3005 (existing code).

### 9.2 Interaction modifiers (INP-05)

```ts
// src/input_state.ts — additive members of Input
export interface Input {
  // ...M01 members...
  /** Pressed in this Tick or in the previous timer.windowTicks(seconds) Ticks, and not consumed since. Per-Action input buffering. */
  pressedWithin(action: ActionName, seconds: number): boolean;
  /** Seconds the Action has been held continuously, including this Tick; 0 when not held. */
  heldFor(action: ActionName): number;
  /** Released this Tick after being held at most tapSeconds (a one-Tick tap counts). */
  tapped(action: ActionName): boolean;
  /** A tap this Tick whose press came at most doubleTapSeconds after the previous tap's press. */
  doubleTapped(action: ActionName): boolean;
  /** True in the Tick the last of the Actions went down while the others are held (order-free chord). */
  chordPressed(a: ActionName, b: ActionName, c?: ActionName): boolean;
  /** Marks the current press as used: pressedWithin returns false until the next press. Tick phases only (TAE3009 elsewhere, because a frame-phase write would break replay). */
  consume(action: ActionName): void;
  /**
   * The device of this Tick: the value of `device` (M01, Frame-current) captured by input.latch,
   * stable for the whole Tick, recorded and replayed with the Actions and Axes (§9.4). "none"
   * until a device was used (always "none" headless unless a replay sets it). Tick Systems that
   * scale input by device (engine.cameraControl) read this, never `device` (invariant P9).
   */
  readonly tickDevice: InputDevice;
}
```

Rules:

- All modifiers are **Tick-based**: computed by `input.latch` from latched edges and the `time`
  Resource's Tick, so they replay exactly. Read from a frame phase they report the values of the last
  latched Tick.
- Per Action, `action_timing.ts` keeps `lastPressTick`, `holdStartTick`, `previousTapPressTick` and
  `consumedTick` in typed arrays (no allocation).
- `consume` is the only `Input` method that writes; it affects only `pressedWithin` and is
  deterministic because it runs in Tick Systems.
- Character Controllers do **not** use `pressedWithin`: their buffer is the intent stamp plus
  `characterState.jumpConsumedTick` (§5.5), so scripted characters buffer the same way.
  `pressedWithin` is for other gameplay (attack buffering, menus).

### 9.3 Haptics (INP-11)

```ts
// src/haptics.ts
export type HapticPreset = "thud" | "tick" | "buzz";
export interface HapticPattern {
  /** Low-frequency motor 0..1. */
  readonly strong: number;
  /** High-frequency motor 0..1. */
  readonly weak: number;
  /** 1..5000. */
  readonly durationMs: number;
}
export const HAPTIC_PRESETS: {
  /** Landing, heavy bump. */
  readonly thud: { readonly strong: 0.8; readonly weak: 0.3; readonly durationMs: 120 };
  /** Pickup, UI tick. */
  readonly tick: { readonly strong: 0; readonly weak: 0.45; readonly durationMs: 40 };
  /** Dash, wind-up hum, warning. */
  readonly buzz: { readonly strong: 0.35; readonly weak: 0.6; readonly durationMs: 300 };
};
/** Resource "haptics" (ResourceTypes.haptics = Haptics; also game.haptics). A side effect only: never changes Component data. */
export interface Haptics {
  /** True when a rumble-capable gamepad or navigator.vibrate is available (false headless). */
  readonly supported: boolean;
  /** Global intensity 0..1 multiplying every pattern (accessibility). Default 1. Outside 0..1 or NaN: TAE3008. */
  intensity: number;
  /** While true, play() does nothing (M09 re-simulation sets it). Default false. */
  muted: boolean;
  /** Queues an effect for this Frame's dispatch. Callable from any phase. Unknown preset or invalid pattern: TAE3008. Never throws for missing hardware. */
  play(effect: HapticPreset | HapticPattern): void;
  /** Drops the queue and stops a running effect. */
  stop(): void;
  /** The last accepted play() (also headless, for tests): effect name ("custom" for patterns) and time.tick, or null. */
  readonly lastPlay: { readonly effect: HapticPreset | "custom"; readonly tick: number } | null;
}
// src/devices/device_targets.ts (additive)
export interface GamepadLike {
  // ...M01 members...
  readonly vibrationActuator?: {
    playEffect(
      type: "dual-rumble",
      params: {
        duration: number;
        strongMagnitude: number;
        weakMagnitude: number;
        startDelay?: number;
      },
    ): Promise<unknown>;
    reset?(): Promise<unknown>;
  } | null;
}
export interface DeviceTargets {
  // ...M01 members...
  /** navigator.vibrate bound to navigator; undefined where missing. */
  readonly vibrate?: (pattern: number) => boolean;
}
```

Rules:

- **Dispatch once per Frame.** `play()` only queues (a preallocated ring of 16; when full, the
  weakest entry is replaced). System **`input.haptics`** (phase `postRender`, every Game kind) takes
  the strongest queued request (largest `strong + weak`, ties: the latest), scales it by `intensity`
  and plays it: on the last-used gamepad's `vibrationActuator.playEffect("dual-rumble", ...)` when
  `input.device === "gamepad"`, otherwise `vibrate(durationMs)` when `input.device === "touch"` and
  the scaled `max(strong, weak) >= 0.25` (the Vibration API has no magnitude). Then the queue is
  cleared. So catch-up Ticks and `step(600)` never spam devices. Headless: nothing is dispatched.
- Intensity 0 makes no device call. Promise rejections from `playEffect` are swallowed with one
  debug log. Firefox and Safari lack dual rumble (ADR 0019): `supported` reports it.
- Game Systems call `play` from Tick Systems (deterministic data, side effect only). The global
  intensity lives in memory until M05's settings persist it.

### 9.4 Recording and replay (INP-12, QA-14)

```ts
// src/recording/input_recording.ts
export const INPUT_RECORDING_FORMAT: "toyart-input-recording";
/** Sparse record of latched input per Tick. JSON as stored under apps/sandbox/recordings/. */
export interface InputRecording {
  readonly format: "toyart-input-recording";
  readonly version: 1;
  readonly tickRate: number;
  /** Number of Ticks recorded. */
  readonly ticks: number;
  /** Context for replay harnesses. `level` is checked by replayRecording (TAE9008). */
  readonly meta: {
    readonly level?: string;
    readonly seed?: number;
    readonly perspective?: string;
    readonly note?: string;
  };
  /**
   * Per Action: entries [tick, flags] or [tick, flags, value]; flags bit 1 held, 2 pressed, 4 released.
   * A Tick without an entry repeats the previous entry's held bit with pressed/released cleared and the
   * same value. value defaults to 1 when held, 0 otherwise. Ticks count from 0 (first replayed Tick).
   */
  readonly actions: Readonly<Record<string, readonly (readonly number[])[]>>;
  /** Per Axis: entries [tick, x, y] (2D) or [tick, v] (1D); the value holds until the next entry. */
  readonly axes: Readonly<Record<string, readonly (readonly number[])[]>>;
  /**
   * Input.tickDevice changes: entries [tick, device] with device one of "none", "keyboardMouse",
   * "gamepad", "touch"; the device holds until the next entry; before the first entry it is "none".
   * Required (an empty list is valid).
   */
  readonly devices: readonly (readonly [number, InputDevice])[];
  /** Optional regression expectations, written by `deno task recordings`. */
  readonly expect?: {
    /** name.value of the checked Entity. */
    readonly entity: string;
    readonly position: readonly [number, number, number];
    /** Meters; 1e-4 for QA-14. */
    readonly tolerance: number;
    /** hashWorld(world) after the last replayed Tick (uint32). */
    readonly stateHash?: number;
    readonly checkpoints?: readonly {
      readonly tick: number;
      readonly position: readonly [number, number, number];
    }[];
  };
}
/** Validates JSON (format, version, tick ordering, flag bits, value shapes, device names); every problem in one TAE3006. */
export function parseInputRecording(value: unknown): InputRecording;

// src/input_state.ts — additive members of GameInput
export interface GameInput extends Input {
  // ...M01 members...
  /** Start recording from the next latch (Tick 0 of the recording). TAE3007 while recording or replaying. */
  startRecording(meta?: InputRecording["meta"]): void;
  /** Stop and return the recording (JSON-safe). TAE3007 when not recording. */
  stopRecording(): InputRecording;
  /**
   * Replay from the next latch: for recording.ticks Ticks every Action and Axis of the recording takes
   * its recorded latched value, overriding devices and injections; then input reverts to devices.
   * Names unknown to this Game, or a tickRate different from the Game's: TAE3006. TAE3007 while recording.
   */
  replay(recording: InputRecording): void;
  /** True while a replay runs. */
  readonly replaying: boolean;
  /** End a replay early. */
  stopReplay(): void;
}
```

Rules:

- The recorder hooks the end of `input.latch`: for every Action and Axis it compares this Tick's
  latched view with the previous Tick's and appends an entry only on change; a one-Tick tap
  (`pressed` and `released` with `held` false) is recorded exactly (flags 6), which the
  `press({ ticks })` injection cannot express.
- The replayer hooks the start of `input.latch` and writes the recorded latched views and
  `tickDevice` directly, so a replay reproduces the recorded Ticks bit-exactly, including modifier
  timing and device-dependent look scaling (a gamepad recording replays headless with gamepad
  scaling). After the replay `tickDevice` reverts to the live device.
- Frame-phase reads during a replay see the replayed Tick values (a recording has no Frame data).
- Recordings are Tick-aligned: they work with `game.step(n)` (headless, tests, automation) and with a
  running browser loop alike.
- Determinism scope (ADR 0031): a recording reaches the same `hashWorld` and end position with the
  same build, Seed, start Level, Plugins and options (the **input options included**: the replaying
  Game must declare the same Actions and Axes, else TAE3006), from a fresh Game
  (`replayRecording`, §10.5).

Implementation notes (stream I):

- `input_state.ts` stays under the DEV-06 ceiling by moving the slot model and the view
  updates into the internal `src/input_slots.ts`; `InputRuntime` takes the `time` Resource as
  its clock (the modifiers read `tick` and `fixedDelta` at the latch).
- Modifier details: a press in Tick `P` whose release is latched in Tick `R` is a tap when
  `R - P <= windowTicks(tapSeconds)` (12 Ticks at 60 Hz by default); a one-Tick tap has
  `R = P`. Double taps compare press Ticks the same way, so a third quick tap is another double
  tap. `chordPressed` needs every Action held, so a one-Tick tap completes no chord.
- Latched Axis values never contain `-0` (stored as `0`): JSON cannot hold `-0`, so this keeps
  replays bit-exact (a gamepad stick at rest used to latch `y = -0`).
- `replay` raises TAE3006 for every recorded name this Game lacks and for a recorded Axis of the
  other dimension; Actions and Axes the Game declares but the recording lacks keep reading
  devices and injections during the replay (the recorder always writes every name, so a
  recording made by the same input options covers all of them). `tickDevice` keeps changing
  only at a latch, also after `stopReplay()`.
- `startRecording(meta)` validates `meta` like `parseInputRecording` (TAE3006).
- Haptics: when the 16-entry queue is full, a new request replaces the weakest entry only when
  it is at least as strong (dropping a weaker one cannot change the dispatched effect).
  `stop()` calls the actuator's `reset()` or `vibrate(0)` for the device that played last.
  `attachDevices` connects the `haptics` Resource to the last-used gamepad (the gamepad adapter
  reports the pad index whose input started last) and to `DeviceTargets.vibrate`, which the
  engine fills with `navigator.vibrate` bound to `navigator` where it exists.

Implementation notes (review):

- The recorder writes `meta.startTick`, the Game Tick of the first recorded Tick, when it is not 0
  (absent means 0; `parseInputRecording` accepts a non-negative integer). Press stamps, timers and
  platform phases count absolute Ticks, so `replayRecording` throws TAE9009 for a recording that
  did not start at Tick 0 instead of silently replaying to another State Hash. A recording made
  later in a running Game still replays with `game.input.replay()` in that Game.
- During a replay a Frame-phase read sees the edges (`pressed`, `released`) of the latest latch
  only in the Frame that latched it, so a recorded press is never doubled in Frames without a Tick
  (M01's rule for Frame edges); held values and Axes still read the replayed Tick view.

### 9.5 `packages/input/mod.ts` additions

- Types: `InputDevice` (already defined in M01's `input_state.ts`, now exported because
  `Input.tickDevice` and `InputRecording.devices` use it), `HapticPreset`, `HapticPattern`,
  `Haptics`, `InputRecording`.
- Values: `HAPTIC_PRESETS`, `INPUT_RECORDING_FORMAT`, `parseInputRecording`.
- Changed types that are already exported (no new export line): `Input` and `GameInput` (§9.2,
  §9.4), `InputOptions` (`tapSeconds`, `doubleTapSeconds`), `InputActions` (`dash`), `GamepadLike`
  (`vibrationActuator`), `DeviceTargets` (`vibrate`).
- Nothing else: `action_timing.ts`, `recorder.ts`, `replayer.ts` and `haptics_system.ts` stay
  internal.

---

## 10. `@toyart/engine`: wiring, glue Systems, Level requests, replay helper, automation

### 10.1 Options and wiring

```ts
// src/game_options.ts (additive)
interface GameOptionsBase {
  // ...M01 fields...
  /** Default "full3d". Also settable per Level (LevelDefinition.perspective). Now core's type. */
  readonly perspective?: Perspective;
  /** Rapier options (gravity, layers, ignored pairs, camera blocking layers, event cap, solver iterations). */
  readonly physics?: PhysicsOptions;
}
```

```ts
// src/glue/camera_physics_seam.ts (internal to engine)
/** CameraPhysics that is created before the World exists and bound to it later. */
export interface CameraPhysicsSeam extends CameraPhysics {
  /** Called by the engine Plugin's setup; `unbind()` by its disposer. */
  bind(world: World): void;
  unbind(): void;
}
/** Unbound, or bound while physics is not ready: castSphere → null, grounded/groundY → undefined. */
export function createCameraPhysicsSeam(): CameraPhysicsSeam;
```

- `createGame` creates the render Plugin before the Simulation (and so before the World) exists, so
  the seam is late-bound: `const seam = createCameraPhysicsSeam()`, `createRenderPlugin({ mode,
  renderer, quality, cameraPhysics: seam })`, and the engine Plugin's `setup(world)` calls
  `seam.bind(world)` (its disposer calls `seam.unbind()`). The seam reads the `physics` Resource at
  call time.
- `collectPlugins` order becomes: `style, input, animation, physics, render, engine`, then
  `options.plugins`. `createPhysicsPlugin(options.physics)`;
  `createSimulation({ ..., perspective: options.perspective ?? "full3d" })` (an unknown value:
  TAE1112 from createSimulation's options validation).
- Engine Plugin `"engine"` registers Components `playerInput`, `cameraZone`; Resource `level`;
  Systems `engine.cameraControl`, `engine.playerIntent`, `engine.cameraZones` in every Game, plus
  `engine.overlay` in browsers.
- `attachDevices` gains `vibrate: navigator.vibrate?.bind(navigator)` in browsers.

`start()`:

- headless: `await simulation.load()`, then `loadLevelNow(options.level)` if given.
- browser: `await Promise.all([renderPlugin.start(world, container), simulation.load()])`, then the
  rest of M01 §8.3 step 5 (Overlay, devices, automation, first Level, rAF). A rejected `load` (any
  Plugin's) rolls back like a renderer failure and rethrows that Plugin's error unchanged; for
  physics it is TAE6002 with `cause` (§4.1). `create_game_test.ts` tests the rollback with a Game
  Plugin whose `load` rejects; `physics_plugin_test.ts` tests TAE6002 with a failing backend
  factory (§16.2).

Implementation notes (stream E):

- The engine Plugin and its wiring live in the internal `src/engine_plugin.ts`
  (`createEngineWiring(options)`, `createEnginePlugin(wiring, extraSystems)`), so tests can build the
  Plugin set `createGame` builds. `createCameraPhysicsSeam(blockingLayers?)` takes
  `PhysicsOptions.cameraBlockingLayers` (default `["world"]`) because the `physics` Resource does
  not expose them; `castSphere` is `physics.shapeCast` with a reused sphere and options object
  (`includeSensors: false`, `exclude: ignore`). The `level` Resource is created per Game around a
  late-bound Tick-boundary scheduler that `createGame` attaches to the Simulation's `afterTick`.
- Browser `start()` awaits the renderer and `simulation.load()` with `Promise.allSettled` instead of
  `Promise.all`, so the rollback never races a start that is still running; when both fail the
  renderer's error is rethrown (a renderer failure stays retryable, M01), otherwise the failing
  Plugin's error, unchanged.

### 10.2 `playerInput` and the glue Systems

```ts
// src/player_input.ts
export const PlayerInput = defineComponent("playerInput", {
  doc:
    "Marks a Character Controller driven by this Game's Actions (the local Player). engine.playerIntent fills its characterIntent every Tick.",
  fields: {},
});
```

| Phase    | System                 | Order                        | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------- | ---------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| tick     | `engine.cameraControl` | —                            | Used camera with `lookInput`: `yawDeg −= look.x × k`, `pitchDeg += look.y × k`, the total pitch clamped to the effective limits (`resolveFollowSettings`), with `k` chosen from **`input.tickDevice`** only (never `input.device`, invariant P9): `gamepad` → 180 °/s × dt per unit of stick; `keyboardMouse`, `touch` and `none` (headless, or no input yet) → 0.15 °/px. `zoom −= zoom Axis × 0.1`, clamped 0.5..2; `free` rig: `move` flies the camera's `transform` at 8 m/s along its view. Every camera: `trauma = max(0, trauma − 3.4 · dt)` (full trauma lasts ≤ 300 ms, principles.md accessibility limit), `zoomPunch = max(0, zoomPunch − 4 · dt)` (250 ms). |
| tick     | `engine.playerIntent`  | after `engine.cameraControl` | Query `{ with: ["playerInput", "characterIntent"] }`, query order: `move` ← `input.axis("move")` (x/y copied), `moveYawDeg` ← `activeCameraYawDeg(world)`, `jump` ← `held("jump")`; when `pressed("jump")`: `jumpPressedTick = T`; when `pressed("dash")`: `dashPressedTick = T`. Never touches `characterState`. All Players get the same input in M02. Allocation-free.                                                                                                                                                                                                                                                                                               |
| postTick | `engine.cameraZones`   | after `physicsWriteback`     | Reads `triggerEntered`/`triggerExited` (synthesized exits included): counts Entities with `playerInput` inside each `cameraZone` sensor; the zone's camera is `active` while its count > 0. A despawned zone's count is irrelevant; a despawned Player leaves through its synthesized exit.                                                                                                                                                                                                                                                                                                                                                                             |

```ts
// src/glue/camera_zones.ts
export const CameraZone = defineComponent("cameraZone", {
  doc:
    "On a sensor collider: activates `camera` while a Player is inside (give that camera a higher priority).",
  fields: {
    camera: field.entity(),
    occupants: field.integer({ min: 0, doc: "Runtime: Players inside." }),
  },
});
```

Engine imports `input`, `render` and `physics`, so this glue is the only place where Actions,
cameras and Character Controllers meet (ADR 0029, ADR 0032). NPCs and scripted characters have no
`playerInput`; their code writes `characterIntent` directly, with no flag to set.

Implementation notes (stream E):

- `engine.cameraControl` clamps the total pitch (the rig's default pitch plus `pitchDeg`) with
  `resolveFollowSettings` for `follow`, `orbit` and `free` (default pitch 20°, 20°, 0°), exactly
  like those rigs; `threeQuarter` and `sideScroller` (which have no follow settings) clamp it to
  ±89° like their render rigs (default pitch `style.camera.pitchDeg` and 4°). The free-rig flight
  is part of the look input, so it needs `lookInput` too. Values are written only when they change:
  yaw and pitch only for a non-zero look Axis, `zoom` (and its 0.5..2 clamp) only for a non-zero
  zoom Axis, `trauma`/`zoomPunch` only while above 0.
- `engine.cameraZones` is created per Game (`createCameraZonesSystem()`): it remembers which
  Players it counted in each zone, because the synthesized exit of a despawned Player names an
  Entity whose `playerInput` can no longer be read. Enters are processed before exits within a Tick.

### 10.3 Levels: Perspective, loading and requests

```ts
// src/level.ts (additive)
export interface LevelDefinition {
  // ...M01 fields...
  /** Set on the perspective Resource before entities spawn. Omitted: the Perspective stays as it is. */
  readonly perspective?: Perspective;
}
// src/level_control.ts
/** Resource "level" (ResourceTypes.level = LevelControl): switch Levels from gameplay. */
export interface LevelControl {
  /** Name of the last loaded Level, or null. */
  readonly current: string | null;
  /** Name of the Level requested for the next Tick boundary, or null. */
  readonly pending: string | null;
  /**
   * Load `level` at the next Tick boundary (core simulation.afterTick): called inside a phase, right
   * after the current Tick; outside phases, after the next Tick that runs (use game.loadLevel there).
   * Same steps as game.loadLevel. A second request before the switch replaces the first and logs
   * TAE9007 (warn).
   */
  request(level: LevelDefinition): void;
}
```

`loadLevelNow(level)` (internal, synchronous; `game.loadLevel` keeps its M01 async signature and calls
it; `level.request` calls it from `afterTick`), outside phases:

```text
validate level.entities (TAE1001, TAE1003)           # before anything changes
validate level.perspective (TAE1114) when given      # before anything changes
despawn every Entity; flush                          # synthesized exits recorded (reason despawned)
physics.reset()                                      # fresh Rapier World and handle space
perspective.set(level.perspective) when given
spawn level.entities in order; run level.setup
physics.settle()                                     # queries and controllers see the Level from its first Tick
level.current = level.name; level.pending = null
```

Because requests run between Ticks and never between Frames, a recording that crosses a portal
gives the same `hashWorld` headless (`step(n)`) and in a browser loop.

Implementation notes (stream E):

- `level.request(level)` validates the Level at once (TAE1001, TAE1003, TAE1114 thrown by the call),
  so a broken Level fails where gameplay requests it, not later inside the `core.afterTick`
  callback. `loadLevelNow` validates again before anything changes.
- Step 7 (`level.current`, `level.pending`) runs in `loadLevel` (`src/level_control.ts`), the one
  function `game.loadLevel`, `start()` and requests call after `loadLevelNow`; `level.ts` does not
  import the Resource. A direct `game.loadLevel` therefore also clears a pending request, whose
  queued switch then does nothing.

Implementation note (review): a load clears only the request that was pending before it; a
`level.request` made during the load (from `level.setup`) stays pending and switches at the next
Tick boundary instead of being dropped. `level.request` from a Plugin's `setup`, before the
Simulation exists, throws TAE9010 (it threw a plain `Error` before).

### 10.4 Game handle additions

```ts
// src/game.ts (additive)
interface GameBase {
  // ...M01 members...
  /** Resource "physics". */
  readonly physics: PhysicsWorld;
  /** Resource "haptics". */
  readonly haptics: Haptics;
  /** hashWorld(world, options) (core §3.5). */
  stateHash(options?: HashWorldOptions): number;
}
export interface BrowserGame extends GameBase {
  // ...M01 members...
  /** debug.physics mirrors physics.debugView; F4 toggles it when `debug` is on. */
  readonly debug: { overlay: boolean; physics: boolean; readonly draw: DebugDraw };
}
```

Debug overlay rows: `bodies` (awake / total), `characters`, `physics ms` (`stats.stepMs`), each with
`data-toyart-overlay-<key>`.

Implementation note (stream E): the overlay row keys are `bodies` ("awake / total"),
`characters` and `physics-ms` (`stats.stepMs`, two decimals). F3 and F4 are bound together when
`debug` is on; F4 flips `physics.debugView`.

### 10.5 Replay helper (QA-14)

```ts
// src/replay.ts
export interface ReplayOptions {
  readonly recording: InputRecording;
  /** The Level the recording starts in. When recording.meta.level is set it must equal level.name (TAE9008). */
  readonly level: LevelDefinition;
  readonly plugins?: readonly Plugin[];
  /** Default recording.meta.seed ?? 1. */
  readonly seed?: Seed;
  /** Must declare the same Actions and Axes as the recording Game (else TAE3006 from replay). */
  readonly input?: InputOptions;
  readonly physics?: PhysicsOptions;
  /** Ticks to run. Default recording.ticks. */
  readonly ticks?: number;
  /** Ticks per step() call; default all at once. The result does not depend on it (tested). */
  readonly ticksPerStep?: number;
}
export interface ReplayResult {
  /** The headless Game after the replay, still running: the caller stops it. */
  readonly game: HeadlessGame;
  /** game.stateHash() after the last Tick. */
  readonly stateHash: number;
  /** Position of the Entity named recording.expect.entity, or null without expect. */
  readonly endPosition: Readonly<Vec3> | null;
  /** |endPosition − expect.position| <= expect.tolerance on every axis, or null without expect. */
  readonly withinTolerance: boolean | null;
  /** stateHash === expect.stateHash, or null when the recording stores no hash. */
  readonly hashMatches: boolean | null;
  /** Checkpoints whose position missed by more than the tolerance (empty = all passed). */
  readonly checkpointFailures: readonly {
    readonly tick: number;
    readonly expected: readonly [number, number, number];
    readonly actual: readonly [number, number, number];
  }[];
}
/**
 * Replays from a FRESH headless Game: createGame({ headless: true, seed, tickRate: recording.tickRate,
 * plugins, input, physics, level }), await start(), game.input.replay(recording), then step until
 * `ticks` Ticks ran (chunks of ticksPerStep, split so that every checkpoint Tick is a chunk boundary).
 */
export function replayRecording(options: ReplayOptions): Promise<ReplayResult>;
```

`replay_test.ts` and `make_recordings.ts` use it (both pass `input: sandboxInputOptions`, §11.1);
Game code may use it for its own regression tests. The demo has no recordings in M02.

Implementation notes (stream E):

- A checkpoint's `tick` counts replayed Ticks: `{ tick: 120 }` is compared after 120 Ticks ran
  (`game.time.tick === 120` in the fresh Game); checkpoints beyond `ticks` are skipped. The failure
  entries are typed `ReplayCheckpointFailure` in `replay.ts` (not re-exported; same shape as above);
  `actual` is `[NaN, NaN, NaN]` when the expected Entity does not exist.
- With `expect` but no Entity named `expect.entity`, `endPosition` is null and `withinTolerance`
  false. A `ticks` that is not a non-negative safe integer, or a `ticksPerStep` below 1, throws
  TAE1104 before a Game is created; errors from `start()` or `replay()` stop the Game before they
  are rethrown.

Implementation note (review): `ReplayOptions` adds `style`, `styleOverrides` and
`perspective` (default `recording.meta.perspective`), passed to `createGame`: the Style Preset's
camera yaw becomes `characterIntent.moveYawDeg` in threeQuarter and its pitch clamps the camera,
and the createGame Perspective sets axis locks for Levels without `perspective`, so a recording
made with other values could not be replayed before. A recording whose `meta.startTick` is set and
not 0 throws TAE9009 before any Game is created.

### 10.6 Automation additions

`ToyArtAutomation` stays `version: 1`; the members are additive. Everything is JSON.

```ts
// src/automation.ts (additive members)
/** game.stateHash(); `components` restricts it (unknown names: TAE1001). */
stateHash(components?: string[]): number;
raycast(origin: [number, number, number], direction: [number, number, number], maxDistance: number,
  layers?: string[]): { entity: number; distance: number; point: [number, number, number]; normal: [number, number, number] } | null;
/** Sets physics.debugView when `on` is given; returns the current value. */
physicsDebug(on?: boolean): boolean;
readonly input: {
  // ...M01 members...
  startRecording(meta?: Record<string, unknown>): void;
  stopRecording(): InputRecording;
  replay(recording: InputRecording): void;
  replaying(): boolean;
};
readonly haptics: {
  /** haptics.lastPlay (tests of "rumble on landing"). */
  lastPlay(): { effect: string; tick: number } | null;
};
```

### 10.7 `packages/engine/mod.ts` additions

- core: `Perspective` (now from core), `PERSPECTIVES`, `PerspectiveState`, `hashWorld`,
  `HashWorldOptions`.
- physics: everything in §4.10 except `createPhysicsPlugin` and `physicsErrors` (so
  `defaultPhysicsOptions` is re-exported, like `defaultInputOptions`).
- input: `InputDevice, HapticPreset, HapticPattern, HAPTIC_PRESETS, Haptics, InputRecording,
  INPUT_RECORDING_FORMAT, parseInputRecording` (§9.5).
- render: `CameraRigName, CAMERA_RIG_DEFAULTS, FollowSettings, resolveFollowSettings,
  activeCameraYawDeg, resolveCameraRig`.
- engine: `PlayerInput, CameraZone, LevelControl, replayRecording, ReplayOptions, ReplayResult`,
  `PhysicsOptions` (type).

Game code augments `CollisionLayers` on `"@toyart/engine"` like `InputActions`; the type-map fixture
(`testdata/type_maps/workspace_game.ts`) gains a layer, a `characterIntent` write and a typed
`triggerEntered` read.

---

## 11. Sandbox Levels, recordings and the demo slice

### 11.1 Sandbox (`apps/sandbox/`)

`main.ts` reads two sandbox-owned URL parameters: `?level=` (`hello` default, `platformerCourse`,
`topdownYard`, `thirdpersonPark`, looked up in `sandboxLevels`) and `?paused=1` (calls
`game.time.pause()` right after `createGame`, before `start()`, so no Tick runs until a test steps;
used by `platformer.e2e.ts`). Every sandbox Level sets its Perspective, `helloLevel` included
(`perspective: "topDown"`, added in M02), so switching back to hello after the course restores
`topDown`.

Actions and Bindings can only be declared through `createGame({ input })` (a Plugin cannot add
them), so `src/sandbox_input.ts` exports them once and every sandbox Game uses it:

```ts
// apps/sandbox/src/sandbox_input.ts
declare module "@toyart/engine" {
  interface InputActions {
    levelHello: true;
    levelPlatformer: true;
    levelYard: true;
    levelPark: true;
  }
}
/** The sandbox's input options: the defaults plus the level-switch Actions. */
export const sandboxInputOptions: InputOptions = {
  actions: {
    levelHello: ["Digit1"],
    levelPlatformer: ["Digit2"],
    levelYard: ["Digit3"],
    levelPark: ["Digit4"],
  },
};
```

`main.ts` passes `input: sandboxInputOptions` to `createGame`; `make_recordings.ts`,
`replay_test.ts` (through `replayRecording({ ..., input: sandboxInputOptions })`) and the sandbox
Level tests pass the same constant, and `platformer.e2e.ts` runs `main.ts` itself, so the recording
and replaying Games always have the same Action set (TAE3006 otherwise). Plugin `sandboxPhysics`
has a System that calls `world.resource("level").request(...)` on presses of the four level
Actions; it plays `haptics.play("thud")` on `characterLanded` with `speed > 4 m/s` and counts gears.

**`platformerCourse({ blocks = 200 })`** (sideScroller, Storybook block kit: 1 m units, 0.5 m grid,
3 m deep ground blocks), left to right, all World Positions on lane z = 0:

| Section          | Content                                                                                                                                                                                                                                                                            | Feature exercised    |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Start            | player (`CHARACTER_DEFAULTS.platformer`, `playerInput`) at x = 0; camera `rig: "sideScroller"` with `bounds`                                                                                                                                                                       | REN-05               |
| Gaps             | gaps of 2 m and 3.5 m between ground blocks                                                                                                                                                                                                                                        | PHY-10 jump          |
| Slopes           | ramps of 30° (walkable), 45° (walkable), 50° (blocks; a ledge above it is reachable only by jumping)                                                                                                                                                                               | PHY-09               |
| Steps            | a stair of 0.3 m steps, then one 0.45 m step that blocks walking                                                                                                                                                                                                                   | PHY-09               |
| Moving platforms | horizontal `platformPath` (6 m, 2 m/s, pingPong, 0.5 s pause), vertical one-way lift (4 m, 1.5 m/s) in a shaft whose walls touch it, a circling platform (`loop` path of 8 points on a 2 m circle in the XY plane, 1.5 m/s, no spin: a lane-locked rider is carried exactly, §6.1) | PHY-13               |
| One-way          | three 0.3 m-thick, 3 m-wide one-way caps with tops at 1.5 m, 3.0 m, 4.5 m (each reachable from the one below with the 2.0 m held apex)                                                                                                                                             | PHY-14               |
| Wall-jump shaft  | two 10 m walls 2.5 m apart                                                                                                                                                                                                                                                         | PHY-10 wall jump     |
| Toy bin          | `blocks` dynamic 0.5 m toy blocks (`startAsleep`, layer `prop`) in a walled bin with a bumper (`explode`)                                                                                                                                                                          | PHY-02, PHY-18, perf |
| Gears            | sensor pickups (`layer: "pickup"`) along the course; a camera zone over the shaft (camera with `priority: 1`)                                                                                                                                                                      | PHY-06, REN-06       |

**`topdownYard()`** (topDown, camera `rig: "auto"` → threeQuarter): perimeter walls, an L-wall to
slide along, two dash lanes (straight 12 m corridors with gate triggers), 15° and 30° ramps onto a
deck, a pushable crate pile, a swinging gate on a revolute joint with limits ±90°, gears. Player
`CHARACTER_DEFAULTS.topDown` (dash on, jump off).

**`thirdpersonPark()`** (full3d, camera `rig: "follow"`, `lookInput: true`): grass field, hills
(heightfield 32 × 32), trees (cylinder + sphere compound), a bridge (trimesh), a pendulum (spherical
joint chain of 4 links), a seesaw (revolute), a door on a motorized revolute joint, a disc spinning
45°/s about Y (the rotating-platform ride), a 45° slide, a small staircase (0.3 m), a pond trigger,
gears. Player `CHARACTER_DEFAULTS.thirdPerson` with
`movement.jump.airJumps: 1`.

### 11.2 Recordings (QA-14)

- Files: `apps/sandbox/recordings/<level>.input.json` for `platformer-course`, `topdown-yard`,
  `thirdperson-park`, made from `recordings/input_scripts.ts` (readable scripts: "hold move.x 1 for
  90 Ticks, press jump at Tick 40 for 12 Ticks, ...") by `recordings/make_recordings.ts`
  (`deno task recordings`): it runs each script headless with injection while recording (in a Game
  created with `input: sandboxInputOptions`), then
  replays the recording with `replayRecording` in a fresh Game and stores `expect`: end position of
  the Entity named `player`, tolerance 1e-4, `stateHash`, and a position checkpoint every 120 Ticks.
- Coverage (asserted by `replay_test.ts` from the events seen during the replay): the platformer
  recording includes a coyote jump, a buffered jump, a tapped jump, a landing on a one-way cap from
  below, a one-way drop-through, a ride on the one-way lift and on the circling platform, a jump off
  the moving platform (inherited momentum), a wall jump and a landing; the yard recording includes
  two dashes and a wall slide; the park recording includes camera look input, a ride on the
  spinning disc, a double jump and a ramp. Recordings are made headless, so their `devices` list is
  empty (`tickDevice` "none"); `camera_control_test.ts` covers a gamepad-device replay.
- The 200 toy blocks stay asleep during the recordings (the scripts never enter the bin), so the
  replays depend on the controllers, not on a chaotic pile; the hash still covers them.
- When a deliberate change (Rapier upgrade, knob default) moves an end position or hash, the fix is
  `deno task recordings` plus a reviewed diff of the `expect` blocks; the test failure text says so.

Implementation notes (stream S):

- Extra sandbox files: `src/sandbox_plugins.ts` (`sandboxPlugins = [hello, sandboxPhysics]`, the one
  Plugin list of `main.ts`, the recordings, the replay test and the Level tests, so §14.7's
  `plugins: [sandboxPhysics]` reads `plugins: sandboxPlugins` there),
  `src/physics_components.ts` (Components `gear` with the §14.2 schema `{ collected }` so the
  sandbox and the demo augment `ComponentTypes.gear` identically under `deno check apps/`,
  `bumper`, `goal`, `pond`, `respawn`; Resource `sandboxProgress`),
  `src/levels/park_contraptions.ts` (the park's jointed pendulum, seesaw and revolving door),
  `recordings/run_input_script.ts` (script steps and `runInputScript`; renamed in review from
  `input_script.ts`, one letter away from `input_scripts.ts`), one script file per Level
  (`recordings/*_script.ts`, collected by `input_scripts.ts`), `recordings/recording_json.ts`
  (writes recordings in the layout `deno fmt` keeps, so `deno task recordings` needs no format
  step), `src/testing/replay_coverage.ts` (the replay test's per-Tick observer) and
  `src/sandbox_physics_plugin_test.ts`.
- `sandboxPhysics` also handles a goal flag (`sandboxProgress.goalReached`, the "end" the Level
  tests and scripts aim for), a toy-bin bumper (`explode` in the bin), a pond trigger (haptic buzz)
  and a respawn below `respawn.belowY` (`teleport`).
- Course layout: the 2 m and 3.5 m gaps are 12 m apart (x 10..12 and 24..27.5) so the coyote,
  buffered and gap jumps fit in a row; the one-way lift pauses 1 s at each end (time to step on and
  off; at the bottom its top is level with the floor, and a one-way top above the feet lets a
  walking character through). `COURSE`, `YARD` and `PARK` export the coordinates the scripts
  and tests use.
- Scripts are steps (hold `move`/`look`, press `jump`/`dash` in the first Tick, end after
  `ticks` or when `until` holds), so they can wait for platforms; the recording stores the
  latched input, not the script.

### 11.3 Demo slice (`apps/demo/`, public API only)

The M02 slice of [demo-game.md](../demo-game.md): graybox Tabletop (top-down controller, dash,
ramps) and Shelf 1 (platformer controller: gaps, slopes, moving and one-way platforms); gears as
trigger pickups; a three-quarter camera following the player (Tabletop) and the side-scroller
camera (Shelf 1); rumble on landing. demo-game.md's "follow and side-scroller cameras" is reworded
to this (§17): the new `follow` rig is exercised by the sandbox park, not by the demo.

| Part       | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Player     | `windupPlayer(mode, position)` in `src/player.ts`: Entity named `player` with `characterController: { movement: { mode } }` (per-mode defaults: top-down dash on and jump off; platformer jump), `playerInput: {}`, a capsule `mesh` 0.6 × 1 × 0.6.                                                                                                                                                                                                                                                                                                                                     |
| Tabletop   | Level `tabletop`, `perspective: "topDown"`, camera `rig: "auto"` (the three-quarter rig following the player through `camera.follow`): a 24 m × 16 m table top with wooden-block walls, a toy train track as low walls, two dash lanes with a 2.5 m gap, ramps up to a book stack, 6 gears, a portal to Shelf 1 that needs 3 gears.                                                                                                                                                                                                                                                     |
| Shelf 1    | Level `shelfOne`, `perspective: "sideScroller"`, camera `rig: "sideScroller"` with `bounds`: book gaps (2 m, 3 m), sloped book spines (22.5°, 45°), two drawer platforms (`platformPath`, one horizontal, one vertical), one-way shelf edges (tops at most 1.8 m above the surface below), 5 gears, an exit portal back to the Tabletop named `shelfGoal` (`gearsNeeded: 0`).                                                                                                                                                                                                           |
| Levels map | `src/levels/demo_levels.ts`: `export const demoLevels: Record<string, LevelDefinition> = { tabletop, shelfOne }`; `portal.target` is a key of it.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Components | `gear` (`{ collected: field.boolean() }`, on a sensor collider, layer `pickup`; every gear Entity has a `name` unique across the demo, e.g. `tabletopGear3`), `portal` (`{ target: field.string(), gearsNeeded: field.integer({ min: 0 }) }`, on a sensor collider, layer `trigger`).                                                                                                                                                                                                                                                                                                   |
| Resource   | `progress` (`src/progress.ts`): `{ readonly collected: Set<string> }`, the names of every gear collected in any Level. Resources survive Level loads (M01); each Level's `setup` despawns its gears whose names are in `collected`. `gearsNeeded` is compared with `collected.size` (gears collected in total).                                                                                                                                                                                                                                                                         |
| Systems    | `demo.collectGears` (postTick, after `physicsWriteback`): `triggerEntered` on a `gear` by an Entity with `playerInput` → despawn the gear, add its name to `progress.collected`, `haptics.play("tick")`. `demo.portals` (postTick): `triggerEntered` on a `portal` by the Player with `progress.collected.size >= gearsNeeded` → `world.resource("level").request(demoLevels[target])` (an unknown target logs a warning and does nothing). `demo.landingRumble` (postTick): `characterLanded` with `speed > 3 m/s` → `haptics.play("thud")` and `camera.trauma += 0.2` (clamped to 1). |
| Tasks      | `apps/demo/deno.json` tasks `dev` (port 5174) and `build`; root tasks `dev:demo` and `build` (builds both apps); `serve_and_test.ts` also builds and serves the demo (port 4174) for `demo.e2e.ts`.                                                                                                                                                                                                                                                                                                                                                                                     |

Rule (checked by `demo_imports_test.ts`): every import in `apps/demo/` is `@toyart/engine`, a
relative path inside `apps/demo/`, `@std/assert` (tests) or `npm:playwright`/`npm:vite` (tooling).

Implementation notes (stream D):

- Files beyond the §2 list, all inside `apps/demo/`: one System per file in `src/systems/`
  (`collect_gears.ts`, `portals.ts`, `landing_rumble.ts`, `fall_respawn.ts`); `src/hud/gear_counter.ts`
  (Plugin `demoHud`, a `postRender` System writing "Gears n / 11" into an HTML element over the canvas;
  `main.ts` adds it in browsers); `src/testing/demo_test_kit.ts`; `src/demo_plugin_test.ts` (Level
  invariants, unknown portal target, landing Trauma, HUD); `e2e/demo_route.ts` (the Playwright route as
  one self-contained function over the automation API) and `src/demo_route_test.ts` (the same route
  headless through `game.automation`).
- A fourth Component `fallRespawn` (`{ point: vec3, belowY: number }`, on the Player from
  `windupPlayer`) and System `demo.fallRespawn` (tick, `teleport` back to `point` below `belowY`, default
  −6 m): Shelf 1's book gaps would otherwise drop the toy forever. `demo.portals` runs after
  `physicsWriteback` like `demo.collectGears`.
- The tooling imports are the import-map names the repo uses (`vite`, `@deno/vite-plugin`,
  `playwright`) as well as the `npm:` forms; `demo_imports_test.ts` allows both.
- The smoke tests drive the Player with injected input only, and use `teleport` to skip the walk
  between two checks (the e2e route walks everything).
- `deno check apps/` type-checks both apps as one program, so a Component name both apps augment on
  `"@toyart/engine"` must have the same data type in both: the demo's `gear` is `{ collected: boolean }`
  as specified above, and the sandbox's `gear` must match it (or use another name).
- The e2e reads the demo's URL from `TOYART_E2E_DEMO_URL` (default `http://localhost:4174`).

---

## 12. Errors

All thrown errors are `ToyArtError`s with what/why/fix; logged ones go through the Plugin logger and
reach `__toyart.errors()`. Each code gets a `docs/errors.md` heading (test-enforced). The physics
catalog joins `errors_catalog_test.ts` as `{ pkg: "physics", prefix: /^TAE6\d{3}$/ }`.

| Code    | Name                           | Level | Raised by / when                                                                            | Why (short)                                                                                        | Fix (short)                                                                                           |
| ------- | ------------------------------ | ----- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| TAE6001 | physicsNotReady                | warn  | `physics.sync` before `load` finished (once per Game)                                       | Rapier loads asynchronously; Ticks before `start()` simulate no physics                            | `await game.start()` before stepping                                                                  |
| TAE6002 | rapierLoadFailed               | error | physics `load`, surfacing from `start()` (thrown, `cause` = the import/init error)          | The Rapier module could not be imported or initialized                                             | Check the bundle contains the Rapier chunk and the CSP allows WASM compilation (`'wasm-unsafe-eval'`) |
| TAE6003 | invalidPhysicsOptions          | error | `createGame`/`createPhysicsPlugin` (thrown, all problems)                                   | Gravity, layers, ignored pairs, camera layers or limits are invalid                                | Fix the listed `physics` options                                                                      |
| TAE6004 | physicsWorldPoisoned           | error | logged when Rapier threw; the World is rebuilt from Components                              | A Rapier call failed (usually a removed object was touched)                                        | Report it with the logged cause; a second poison within 60 Ticks stops the System (TAE1107)           |
| TAE6005 | physicsResetWithBodies         | error | `physics.reset()` (thrown) while physics Entities exist                                     | Resetting would orphan live bodies                                                                 | Despawn physics Entities first (`loadLevel` does)                                                     |
| TAE6006 | entityIdBeyondPairKeys         | error | Rapier backend, once per Game, when an Entity with id ≥ 2^26 gets a body                    | Event pair keys (`a × 2^26 + b`) are unique only below 2^26                                        | Pool short-lived Entities instead of spawning new ones                                                |
| TAE6101 | unknownCollisionLayer          | error | body build (logged, body skipped); queries and `explode` (thrown); did-you-mean             | The layer is not registered                                                                        | Add it to `createGame({ physics: { layers } })` and augment `CollisionLayers`                         |
| TAE6102 | invalidColliderShape           | error | body build (logged, collider skipped)                                                       | Shape data is inconsistent (index range, heights count, rejected hull, trimesh on a dynamic body)  | Fix the data or use `convexHull`/`compound` for dynamic bodies                                        |
| TAE6103 | physicsWithoutTransform        | error | logged once per Entity with `rigidBody`/`collider`/`characterController` but no `transform` | Bodies need a pose                                                                                 | Spawn the Entity with `transform`                                                                     |
| TAE6104 | physicsBodyWithParent          | warn  | body build (body skipped)                                                                   | `core.hierarchy` would overwrite the simulated transform                                           | Remove `parent`; use a compound collider or a joint                                                   |
| TAE6105 | conflictingPhysicsComponents   | error | body build (nothing built for the Entity)                                                   | A Character Controller builds its own body and capsule                                             | Remove `rigidBody`/`collider` from the character                                                      |
| TAE6106 | colliderAutoFitWithoutMesh     | error | body build (collider skipped)                                                               | `shape.kind: "auto"` reads `mesh`                                                                  | Add a `mesh` or choose an explicit shape                                                              |
| TAE6107 | noPhysicsBody                  | warn  | queued `applyImpulse`/`applyKnockback` (once per Entity)                                    | The target has no dynamic body or controller (spawned this Tick, fixed, kinematic, none)           | Apply it from the next Tick, or to a dynamic body / character                                         |
| TAE6108 | platformPathNeedsKinematicBody | warn  | `physics.sync` (once per Entity)                                                            | Only `kinematicPosition` bodies follow a `platformPath`                                            | Set `rigidBody.kind: "kinematicPosition"`                                                             |
| TAE6109 | invalidPhysicsHelperArguments  | error | `applyImpulse`, `applyKnockback`, `explode`, `teleport` (thrown, all problems)              | Non-finite vectors, a non-positive radius or a negative stun time                                  | Pass finite values in range                                                                           |
| TAE6201 | invalidCharacterShape          | error | body build (nothing built)                                                                  | `height` must be at least `2 × radius`                                                             | Increase `height` or decrease `radius`                                                                |
| TAE6301 | invalidQueryArguments          | error | `raycast`/`shapeCast`/`overlap`/`explode` query part (thrown, all problems)                 | Non-finite values, zero direction, negative distance or a bad shape                                | Pass finite values and a nonzero direction                                                            |
| TAE6302 | contactEventsDropped           | warn  | `physics.step` (≤ once per second)                                                          | More than `maxContactEventsPerTick` enters or impacts of one type in a Tick                        | Turn off `contactEvents` where not needed, raise `impactThreshold`, or raise the cap                  |
| TAE6401 | invalidJoint                   | error | joint build (logged, joint skipped)                                                         | `other` is the Entity itself or has no body, the axis is zero, or limits are inverted              | Fix the `joint` data                                                                                  |
| TAE1114 | invalidPerspective             | error | `perspective.set`, `loadLevel`/`level.request` Level validation (thrown, did-you-mean)      | The value is not one of `PERSPECTIVES`                                                             | Use `"full3d"`, `"topDown"` or `"sideScroller"`                                                       |
| TAE2007 | invalidCameraSettings          | warn  | `render.camera` (once per camera per change)                                                | `bounds.min` exceeds `bounds.max` on some axis, or `rigSettings.minPitchDeg` exceeds `maxPitchDeg` | Swap or fix the bounds or pitch limits                                                                |
| TAE3006 | invalidInputRecording          | error | `parseInputRecording`, `replay` (thrown, all problems)                                      | Wrong format/version, unsorted Ticks, bad flags, unknown names, tickRate mismatch                  | Re-record, or regenerate with `deno task recordings`                                                  |
| TAE3007 | inputRecordingConflict         | error | `startRecording`/`stopRecording`/`replay` in the wrong state                                | Recording and replay are exclusive, one at a time                                                  | Stop the running recording or replay first                                                            |
| TAE3008 | invalidHapticEffect            | error | `haptics.play`, `haptics.intensity` setter (thrown)                                         | Unknown preset, magnitudes outside 0..1, duration outside 1..5000 ms, or intensity outside 0..1    | Use `thud`/`tick`/`buzz` or a valid `HapticPattern`; keep intensity in 0..1                           |
| TAE3009 | inputConsumeOutsideTick        | error | `input.consume` from a frame phase or outside phases (thrown)                               | Consuming changes Tick-latched state; doing it per Frame breaks replay                             | Call `consume` from a `preTick`/`tick`/`postTick` System                                              |
| TAE9007 | levelRequestReplaced           | warn  | `level.request` called twice before the switch                                              | Only one Level switch happens per Tick boundary                                                    | Request once; the last request wins                                                                   |
| TAE9008 | replayLevelMismatch            | error | `replayRecording` (thrown)                                                                  | `recording.meta.level` names a different Level than `options.level`                                | Pass the Level the recording was made in, or fix `meta.level`                                         |
| TAE9009 | replayStartsAfterTickZero      | error | `replayRecording` (thrown) when `recording.meta.startTick` is set and not 0                 | Press stamps, timers and platform phases count absolute Ticks                                      | Record from Tick 0 of a fresh Game, or replay with `game.input.replay()` in the recording Game        |
| TAE9010 | levelRequestBeforeStart        | error | `level.request` from Plugin setup (thrown), before the Simulation exists                    | There is no Tick boundary to switch at yet                                                         | Pass `createGame({ level })`, call `game.loadLevel()` after `start()`, or request from a System       |

---

## 13. Cross-package seams

| Provider | Exposes                                                                                                                                                     | Used by                                                                                                                                                      |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| core     | `Plugin.load`, `Simulation.load`, `afterTick`, Resource `perspective`, `timer.windowTicks`, `hashWorld`, `DebugDraw` primitives, `quat` additions, units    | physics (load, Axis Locks, windows, debug view), input (`pressedWithin`), render (`auto` rig), engine (Level Perspective, Level requests, stateHash, replay) |
| physics  | Components, events, Resource `physics` (incl. `settle`, `reset`), `applyImpulse`/`applyKnockback`/`explode`/`teleport`, `jumpPhysics`, `CHARACTER_DEFAULTS` | gameplay, engine glue (`characterIntent`, `characterState.grounded/groundY`, `castSphere`, `settle`), sandbox, demo                                          |
| physics  | reads `transform` (incl. scale), `mesh.shape/size/cornerRadius` (auto-fit, by name), Resources `time`, `floatingOrigin`, `perspective`, `debugDraw`         | —                                                                                                                                                            |
| input    | `Input` modifiers, `consume`, Resource `haptics` (incl. `muted`), recording/replay on `GameInput`                                                           | gameplay, engine (`engine.playerIntent`, automation, replay helper), sandbox replay tests                                                                    |
| render   | `camera` fields, rig helpers, `activeCameraYawDeg`, `resolveFollowSettings`, `CameraPhysics` seam, `Renderer.shakeScale`                                    | engine (`engine.playerIntent`, `engine.cameraControl`, seam implementation)                                                                                  |
| input    | `Input.tickDevice` (Tick-latched, recorded)                                                                                                                 | engine (`engine.cameraControl` look scaling)                                                                                                                 |
| engine   | `PlayerInput`, glue Systems, `CameraZone`, Resource `level`, `replayRecording`, `game.physics`, `game.stateHash`, automation additions                      | Game code, Playwright, AI agents                                                                                                                             |

Physics reads `mesh` by name only (`world.get(id)?.mesh` typed through a local structural interface
in `rapier_shapes.ts`), so it never imports render. Render reads physics data only through the
injected `CameraPhysics`.

---

## 14. Usage examples

### 14.1 A platformer Player, a toy block and a gear (spawn data)

```ts
import { defineLevel } from "@toyart/engine";

export const shelfOne = defineLevel({
  name: "shelfOne",
  perspective: "sideScroller",
  entities: [
    {
      name: { value: "ground" },
      transform: { position: { x: 0, y: -0.5, z: 0 } },
      mesh: { shape: "box", size: { x: 40, y: 1, z: 3 }, color: "wood" },
      collider: {},
    }, // auto-fit, static
    {
      name: { value: "player" },
      transform: { position: { x: 0, y: 0.5, z: 0 } },
      mesh: { shape: "capsule", size: { x: 0.6, y: 1, z: 0.6 } },
      characterController: { movement: { mode: "platformer" } }, // platformer defaults
      playerInput: {},
    }, // driven by Actions
    {
      transform: { position: { x: 4, y: 0.25, z: 0 } },
      mesh: { shape: "roundedBox", size: { x: 0.5, y: 0.5, z: 0.5 } },
      rigidBody: {},
      collider: { layer: "prop" },
    }, // dynamic, Z-locked by the Perspective
    {
      name: { value: "shelfOneGear1" },
      transform: { position: { x: 6, y: 1.5, z: 0 } },
      mesh: { shape: "torus", size: { x: 0.6, y: 0.15, z: 0.6 } },
      collider: { shape: { kind: "sphere", radius: 0.4 }, sensor: true, layer: "pickup" },
      gear: {},
    },
  ],
});
```

### 14.2 Collecting gears and rumbling on landing (a Plugin)

```ts
import {
  type ComponentData,
  defineComponent,
  definePlugin,
  defineSystem,
  field,
} from "@toyart/engine";

export const Gear = defineComponent("gear", {
  doc: "A collectible gear.",
  fields: { collected: field.boolean() },
});
declare module "@toyart/engine" {
  interface ComponentTypes {
    gear: ComponentData<typeof Gear>;
  }
}

const collectGears = defineSystem({
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, ctx) {
    for (const hit of ctx.events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue; // entity fields are EntityId | null
      const gear = world.get(hit.trigger);
      if (gear?.gear === undefined || world.get(hit.other)?.playerInput === undefined) continue;
      world.despawn(gear); // despawn takes the Entity
      world.resource("haptics").play("tick");
    }
  },
});

const landingRumble = defineSystem({
  phase: "postTick",
  reads: ["characterLanded"],
  run(world, ctx) {
    for (const landed of ctx.events.read("characterLanded")) {
      if (landed.speed <= 3) continue;
      world.resource("haptics").play("thud");
      const camera = world.findByName("camera");
      if (camera?.camera === undefined) continue;
      camera.camera.trauma = Math.min(1, camera.camera.trauma + 0.2);
      camera.camera.zoomPunch = Math.min(1, camera.camera.zoomPunch + 0.3); // quick push-in
    }
  },
});

export const demoPlugin = definePlugin({
  name: "demo",
  components: [Gear],
  systems: { collectGears, landingRumble },
});
```

### 14.3 A moving platform, a one-way lift in a shaft, a circling platform and a spinning disc

```ts
// Side-scroller course (lane z = 0):
{ transform: { position: { x: 20, y: 2, z: 0 } }, mesh: { shape: "roundedBox", size: { x: 3, y: 0.5, z: 3 } },
  rigidBody: { kind: "kinematicPosition" }, collider: {},
  platformPath: { points: [{ x: 20, y: 2, z: 0 }, { x: 26, y: 2, z: 0 }], speed: 2, mode: "pingPong", pauseSeconds: 0.5 } },
{ transform: { position: { x: 30, y: 0.25, z: 0 } }, mesh: { shape: "box", size: { x: 2.5, y: 0.5, z: 3 } },
  rigidBody: { kind: "kinematicPosition" }, collider: { oneWay: true },   // touches both shaft walls: never stopped by them
  platformPath: { points: [{ x: 30, y: 0.25, z: 0 }, { x: 30, y: 4.25, z: 0 }], speed: 1.5, mode: "pingPong" } },
{ transform: { position: { x: 38, y: 3, z: 0 } }, mesh: { shape: "roundedBox", size: { x: 2, y: 0.4, z: 3 } },
  rigidBody: { kind: "kinematicPosition" }, collider: {},                 // circles in the XY plane: carries lane-locked riders
  platformPath: { points: circlePoints({ x: 36, y: 3, z: 0 }, 2, 8), speed: 1.5, mode: "loop", pauseSeconds: 0, ease: "linear" } },

// Third-person park (full3d): a disc spinning about Y carries planar-mode riders (§6.1).
{ transform: { position: { x: 12, y: 0.5, z: -8 } }, mesh: { shape: "cylinder", size: { x: 4, y: 0.4, z: 4 } },
  rigidBody: { kind: "kinematicPosition" }, collider: {}, platformPath: { spinDegPerS: { x: 0, y: 45, z: 0 } } },
```

`circlePoints(center, radius, count)` is a block-kit helper (`block_kit.ts`) returning `count`
points on a circle in the XY plane.

Tween-driven instead: `platformPath: { points, speed: 0 }` plus
`tween(world, id, "platformPath.progress", { to: 1, duration: 3, repeat: -1, yoyo: true })`.

### 14.4 An NPC driven by script intent

```ts
const patrol = defineSystem({
  queries: { mice: { with: ["characterIntent", "characterState", "windupMouse"] } },
  run(world, ctx) {
    for (const mouse of ctx.queries.mice) {
      mouse.characterIntent.move.x = mouse.windupMouse.direction; // no playerInput, no flag
      if (mouse.characterState.wallSide !== 0) mouse.windupMouse.direction *= -1;
      if (mouse.windupMouse.hopNow) mouse.characterIntent.jumpPressedTick = ctx.time.tick;
    }
  },
});
```

### 14.5 Raycast, explosion and respawn from gameplay

```ts
const hit = world.resource("physics").raycast(eye, forward, 20, {
  layers: ["world", "prop"],
  exclude: self.id,
});
if (hit !== null) ctx.debug.arrow(eye, hit.point, "#FF5C5C");

explode(world, bumper.transform.position, { radius: 3, impulse: 8, characterSpeed: 9 });

if (player.transform.position.y < -10) teleport(world, player.id, checkpoint); // clears ground, carry, coyote
```

### 14.6 Headless test: coyote time (exit criterion)

```ts
Deno.test("a jump pressed 100 ms after leaving a ledge still jumps", async () => {
  const game = createGame({ headless: true, level: ledgeLevel() }); // character without playerInput
  await game.start(); // Level loaded and settled
  const player = game.world.findByName("player")!;
  player.characterIntent!.move.x = 1;
  stepUntil(game, () => !player.characterState!.grounded); // ran Tick G + 1, the first airborne Tick
  const G = player.characterState!.lastGroundedTick;
  game.step(G + 6 - game.time.tick); // the next Tick is G + 6
  player.characterIntent!.jumpPressedTick = game.time.tick; // press in Tick G + 6 (100 ms)
  player.characterIntent!.jump = true;
  game.step(1);
  assert(player.characterState!.velocity.y > 0);
  assertEquals(lastJumpKind(game), "coyote"); // from a characterJumped reader
  game.stop();
});
```

### 14.7 Replaying a recording (QA-14)

```ts
const recording = parseInputRecording(JSON.parse(await Deno.readTextFile(path)));
const result = await replayRecording({
  recording,
  level: sandboxLevels[recording.meta.level!],
  plugins: [sandboxPhysics],
  input: sandboxInputOptions, // same Actions as the recording Game (§11.1)
});
assertEquals(result.hashMatches, true);
assertEquals(result.withinTolerance, true);
assertEquals(result.checkpointFailures, []);
result.game.stop();
```

### 14.8 A third-person camera with look input and a camera zone

```ts
{ name: { value: "camera" }, transform: {}, camera: { follow: playerId, rig: "follow", lookInput: true } },
{ name: { value: "shaftCam" }, transform: {}, camera: { follow: playerId, rig: "sideScroller", active: false, priority: 1,
  bounds: { min: { x: 40, y: 0, z: 0 }, max: { x: 46, y: 12, z: 0 } } } },
{ transform: { position: { x: 43, y: 5, z: 0 } }, collider: { shape: { kind: "box", size: { x: 3, y: 10, z: 3 } }, sensor: true, layer: "trigger" },
  cameraZone: { camera: shaftCamId } },
```

---

## 15. Tests, benches and Playwright plan

### 15.0 Feature IDs → API → tests

Paths relative to `packages/` unless they start with `apps/`.

| ID     | API (section)                                                                       | Test(s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------ | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PHY-01 | `createPhysicsPlugin`, `Plugin.load`, `Simulation.load`, Systems (§3.1, §4.1, §4.9) | `core/src/loop/simulation_load_test.ts`, `physics/src/physics_plugin_test.ts` (schedule, not-ready TAE6001, load after dispose, TAE6002 with a failing backend factory through `createPhysicsPluginWithBackend`), `physics/src/backend/load_rapier_test.ts`, `physics/src/physics_lifecycle_test.ts` (settle: queries hit Level colliders before Tick 0; reset TAE6005; loading a Level twice gives the same hash; **settle and the next Ticks with a one-way collider and a dynamic box on it in the narrow phase: no throw, box rests**)                                                                                       |
| PHY-02 | `rigidBody` (§4.3)                                                                  | `physics/src/sync/body_sync_test.ts` (each kind, mass, damping exponential, gravity scale, CCD flag, sleep, external writes, velocity writes, driven bodies reach targets exactly, **a lift touching both shaft walls reaches every target within 1e-4 m each Tick**; TAE6103 without `transform`, TAE6104 body with `parent`, TAE6105 `characterController` plus `rigidBody`/`collider`)                                                                                                                                                                                                                                        |
| PHY-03 | `collider` shapes, auto-fit, materials (§4.4)                                       | `physics/src/backend/rapier_shapes_test.ts` (every shape kind, auto-fit table, compound, TAE6102/TAE6106), `physics/src/collider_material_test.ts` (friction combine min vs average, restitution)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| PHY-04 | layers, ignored pairs, solver classes (§4.2)                                        | `physics/src/collision_layers_test.ts` (bit layout, symmetry, 16 max, solver class constants, TAE6003/TAE6101 did-you-mean), `body_sync_test.ts` (ignored pair falls through)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| PHY-05 | `raycast`, `shapeCast`, `overlap` (§4.5)                                            | `physics/src/backend/rapier_queries_test.ts` (Entities returned, World Positions with a non-zero test origin, layers, inline layer arrays hit the cache without allocation, exclude, sensors, staleness P4, box `size` is the full size (an `overlap` box of size 1 at the origin finds a 0.01 m sphere at x = 0.49 but not at x = 0.52), TAE6301)                                                                                                                                                                                                                                                                               |
| PHY-17 | writeback + render interpolation (§7.1)                                             | `physics/src/systems/writeback_system_test.ts`, `apps/sandbox/e2e/platformer.e2e.ts` (browser matches headless)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| PHY-06 | `triggerEntered`/`triggerExited` (§4.8)                                             | `physics/src/backend/rapier_events_test.ts` (dynamic and character entering a static sensor, exit `left`, despawn → `despawned`, collider removal / sensor off / rebuild → `disabled`, every enter gets exactly one exit; a sensor on a dynamic body passing through a static sensor on a custom layer emits nothing)                                                                                                                                                                                                                                                                                                            |
| PHY-07 | `contactStarted/Ended/Impact`, sort, cap (§4.8)                                     | `rapier_events_test.ts` (threshold 50 N fires on impact only; a shuffled fake drain gives the same sorted output; cap 64 applied after sorting; exits never capped; an exit whose enter was dropped is dropped; TAE6302 rate limit; dead handles dropped)                                                                                                                                                                                                                                                                                                                                                                        |
| PHY-08 | Axis Locks (§4.3), lane-locked move (§5.3)                                          | `physics/src/axis_locks_test.ts` (bodies: exit criterion; topDown rotation lock; custom locks; velocity writes zero locked components; Perspective change; teleport moves the lane), `physics/src/controllers/character_lane_test.ts` (characters: lane-aligned walls, ramps and steps behave as unlocked; a wall yawed 30° stops the character with z === lane and no tunneling; carry on a circling path keeps the lane)                                                                                                                                                                                                       |
| PHY-14 | `collider.oneWay` (§6.2)                                                            | `physics/src/controllers/one_way_character_test.ts` (character jumps up through and lands; lands on a cap whose top is 1.5 m above the takeoff; drop-through with down + jump; **a rider on a rising one-way lift at 1.5 m/s stays on it for its whole travel**), `physics/src/backend/one_way_test.ts` (dynamic box passes up, lands, rests; axis-locked box; cylinder one-way; hooks call no Rapier, P6)                                                                                                                                                                                                                       |
| PHY-09 | KCC core (§5.3)                                                                     | `physics/src/controllers/controller_core_test.ts` (exit: 45° walkable, 50° not; 0.3 m step walkable, 0.4 m not; **no stalled Tick on flat ground at 1, 2 and 7 m/s** (§5.5 "No stalls"); ground entity found by the downward cast on Ticks without a ground collision; snap down 22.5°/45° ramps at 7 m/s with no airborne Tick; wall slide; pushes a toy block; TAE6201 for `height < 2 × radius`)                                                                                                                                                                                                                              |
| PHY-10 | feel knobs (§5.4, §5.5)                                                             | `controllers/jump_test.ts` (exit: coyote G+6 yes / G+7 no; buffer L−7 fires in L / L−8 not; tap ≤ 60 %; **held apex within 1 cm of `jump.height` (apex hang off) at 60 and 30 Hz, and in [height, height + 0.03] with defaults**; apex hang 80–120 ms; air jump; max fall), `jump_physics_test.ts` (`launchSpeedFor` formula), `controllers/horizontal_test.ts`, `controllers/wall_test.ts`, `controllers/feel_step_test.ts` (fake backend; re-step idempotence P7; physics never writes intent), `components/character_defaults_test.ts` (CHARACTER_DEFAULTS per mode equal createData with the mode)                           |
| PHY-11 | topDown mode, dash, 8-direction (§5.2)                                              | `controllers/topdown_test.ts` (camera-relative wish, eight snap, turn speed, dash moves 2.93 m ± 0.05 during its 11 Ticks, cooldown, dash press used once, wall sliding)                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| PHY-12 | thirdPerson mode (§5.2)                                                             | `controllers/thirdperson_test.ts` (moveYawDeg rotation, facing turns toward movement, per-mode jump defaults)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| PHY-13 | `platformPath`, carry, momentum (§6.1)                                              | `platforms/platform_path_eval_test.ts` (pure; `loop` progress range 0..points.length with the closing segment and wrap, pingPong/once 0..points.length − 1), `platforms/carry_test.ts` (pure), `platforms/moving_platform_test.ts` (exit: rotating platform ≤ 1 cm / 10 s with `thirdPerson` and `topDown` characters in `full3d`; a Z-locked rider on a Y-spinning disc is documented as a turntable; translating platform and lift; tween-driven progress; jumping off a rising lift adds its vy; walking off a sliding platform keeps its vx; `inheritPlatformVelocity: false` adds nothing; TAE6108 on a non-kinematic body) |
| PHY-18 | `applyImpulse`, `applyKnockback`, `explode`, `teleport` (§6.4, §6.5)                | `physics/src/impulses_test.ts` (impulse units, a character's velocity change is impulse / `characterController.mass` whatever `pushMass` is, queued until physics.step, stun blocks input for its duration and discards presses, explosion falloff and ordering, TAE6107, TAE6109), `physics/src/teleport_test.ts` (ground/coyote/carry cleared, keepVelocity, lane moves, body follows at the next sync)                                                                                                                                                                                                                        |
| PHY-15 | `joint` (§6.3)                                                                      | `physics/src/backend/rapier_joints_test.ts` (revolute limits ±45° rest at −45°, velocity motor, prismatic limits and position motor, spherical length, fixed pair, despawned other, TAE6401)                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| PHY-20 | `physics.debugView`, `physics.debugDraw` (§6.6)                                     | `physics/src/systems/debug_system_test.ts` (draws only when both flags are on; primitives from slot data per shape kind with segment counts; `debugRender` only for hull/trimesh/heightfield; colors; ground rays; capacity), `platformer.e2e.ts` (F4)                                                                                                                                                                                                                                                                                                                                                                           |
| REN-03 | follow/orbit/free rigs, avoidance, `rigSettings` (§8.1–§8.3)                        | `render/src/camera/follow_pose_test.ts`, `render/src/camera/rig_settings_test.ts` (defaults without `rigSettings`; overrides for distance, pitch limits, spring; inverted range falls back), `render/src/backend/rigs/follow_rig_test.ts` (stand-in three, fake `CameraPhysics`, custom distance and damping), `engine/src/glue/camera_control_test.ts` (pitch clamp uses `resolveFollowSettings`; look scaling from `tickDevice`: `none`/`keyboardMouse` 0.15 °/px, `gamepad` 180 °/s; **a look input recorded with tickDevice `gamepad` replays headless to the same yawDeg/pitchDeg**; trauma and zoomPunch decay)            |
| REN-05 | side-scroller rig (§8.3)                                                            | `render/src/camera/side_scroller_framing_test.ts` (exit criterion; framing targets groundY; dead zone; look-ahead reversal delay; fall look-down; bounds; **a jump inside the 2.5 m window landing on a ledge 1 m below the takeoff leaves focusY bit-identical until the landing Tick**; leaving the window moves focusY to its edge)                                                                                                                                                                                                                                                                                           |
| REN-06 | trauma shake, zoom punch, blends, zones (§8.3, §8.4, §10.2)                         | `render/src/camera/shake_test.ts` (`traumaShake`; `zoomPunchFovScale` 0 → 1, 1 → 0.85, clamped), `blend_test.ts`, `render/src/backend/camera_rig_test.ts` (blend vs snap rules, priority, FOV × zoom punch × shakeScale, TAE2007 for inverted bounds and inverted pitch limits), `engine/src/glue/camera_zones_test.ts` (Player despawned inside a zone deactivates its camera)                                                                                                                                                                                                                                                  |
| INP-05 | modifiers (§9.2)                                                                    | `input/src/action_timing_test.ts` (each modifier at Tick boundaries, `pressedWithin` uses windowTicks (0.12 s = 7 Ticks), one-Tick taps, consume, TAE3009 outside Tick phases)                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| INP-11 | `haptics` (§9.3)                                                                    | `input/src/haptics_test.ts` (fake gamepad actuator and vibrate; strongest request per Frame; `step(600)` with a play per Tick makes one device call; `muted`; intensity; unsupported no-op; lastPlay; TAE3008)                                                                                                                                                                                                                                                                                                                                                                                                                   |
| INP-12 | recording/replay (§9.4)                                                             | `input/src/recording/recorder_test.ts`, `replayer_test.ts`, `input_recording_test.ts` (round trip; taps; `tickDevice` recorded as sparse `devices` entries and restored by replay, reverting afterwards; TAE3006 all problems incl. unknown device names; TAE3007), `input/src/tick_device_test.ts` (`tickDevice` changes only at latch; frame reads see the last latched value)                                                                                                                                                                                                                                                 |
| QA-14  | replay regression (§10.5, §11.2)                                                    | `engine/src/replay_test.ts` (fresh Game, `ticksPerStep` 1 / 7 / all give the same hash, TAE9008), `apps/sandbox/src/replay_test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### 15.1 Exit criteria → tests

| M02 exit criterion                                                                                                     | Test(s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coyote: jump pressed up to 100 ms after leaving a ledge succeeds                                                       | `physics/src/controllers/jump_test.ts` "a press 6 Ticks (100 ms) after the last grounded Tick jumps with kind coyote; 7 Ticks does not" (real Rapier, ledge Level)                                                                                                                                                                                                                                                                                                                                      |
| Buffer: jump pressed up to 120 ms before landing fires on landing                                                      | `jump_test.ts` "a press in Tick L − 7 fires in the landing Tick L with kind buffered; a press in L − 8 does not fire" (`L` from an unbuffered control run of the same fall; asserts no grounded Tick without upward velocity)                                                                                                                                                                                                                                                                           |
| Tapped jump ≤ 60 % of held apex                                                                                        | `jump_test.ts` "a one-Tick tap reaches between 20 % and 60 % of a held jump's apex"                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 50° slopes not walkable, 0.3 m steps walkable                                                                          | `controllers/controller_core_test.ts` "walking into a 50° ramp for 3 s gains < 0.1 m height", "a 45° ramp is climbed to its top at 1, 2 and 7 m/s", "a 0.3 m step is walked up at 1, 2 and 7 m/s", "a 0.4 m step blocks", "no stalled Tick on flat ground at 1, 2 and 7 m/s"                                                                                                                                                                                                                            |
| sideScroller: body Z within 1e-6 m of its lane after 10 s of collisions                                                | `physics/src/axis_locks_test.ts` "600 Ticks of a Z-locked box hit by 50 free boxes and a tilted deflector, lane 0.3: transform.z === 0.3 exactly and abs(rapierZ − 0.3) ≤ 1e-6"; `controllers/character_lane_test.ts` "a platformer character pushing +X into a wall yawed 30° for 600 Ticks: transform.z === lane exactly every Tick and it never passes the wall" (lane-locked move, §5.3)                                                                                                            |
| Body on a rotating moving platform keeps its platform-relative position within 1 cm over 10 s                          | `platforms/moving_platform_test.ts` "a `thirdPerson` character (and a `topDown` one) standing on a disc spinning 45°/s in the `full3d` Perspective keeps its disc-relative position within 0.01 m over 600 Ticks" (and 90°/s, and spin + travel)                                                                                                                                                                                                                                                        |
| QA-14: each recording replays headless to the same end position (1e-4 m) in the same build                             | `apps/sandbox/src/replay_test.ts` (each of the 3 recordings through `replayRecording`: twice in fresh Games → identical hash; `hashMatches`, `withinTolerance`, no checkpoint failures; coverage of recorded events)                                                                                                                                                                                                                                                                                    |
| Side-scroller camera vertical framing changes only after landing (inside the airborne window, §8.3 recorded exception) | `render/src/camera/side_scroller_framing_test.ts` "focusY stays bit-identical while airborne inside the window and moves only after grounded" (inputs: a recorded headless jump onto a 2 m ledge in the platformer course: target, velocity, grounded, groundY per Tick) and "a jump inside the 2.5 m window plus a 1 m drop does not move focusY before landing"                                                                                                                                       |
| `platformer-course` with 200 dynamic toy blocks at 60 fps on desktop Chromium                                          | manual check with the overlay on desktop Chromium, recorded in the PR (as in M01) with the mean fps **and the longest Frame** over 10 s (Rapier's step garbage, ≈ 8.5 MB/s, §0.1, must not cause visible hitches); automated proxies: `apps/sandbox/src/platformer_course_bench.ts` (mean, p99 and max `step(1)` over 600 Ticks with the bin woken by `explode`, PERF-01 budget 4 ms, report) and `platformer.e2e.ts` (logs mean fps, p99 and max Frame time over 10 s; not asserted under SwiftShader) |

Implementation note (integration): every row above has a passing test of the named behaviour. The
side-scroller framing rows feed `stepSideScrollerFraming` per-Tick samples computed from the §5.4
jump numbers (the controller's own integration, held jump with apex hang, a 7 m/s run, and an apex
asserted in [2, 2.03] m like the real-Rapier jump test) instead of samples recorded from the
platformer course: render's framing is internal to `@toyart/render`, which the sandbox may not
import, and the physics-to-camera path is covered end to end by `platformer.e2e.ts`.

### 15.2 Other tests per package

- **core:** `perspective_test.ts` (set/version, same value keeps the version, unknown value TAE1114
  with did-you-mean, `SimulationOptions.perspective` unknown value TAE1112, corePlugin registers the
  Resource with the option's value),
  `loop/simulation_load_test.ts` (order, once, rejection stops later loads, TAE1110 inside a phase,
  dispose before resolve), `loop/after_tick_test.ts` (runs between the Ticks of `step(3)`, FIFO,
  queued-by-callback runs after the next Tick, structural changes apply at once, a throw follows
  `onSystemError`), `loop/timer_test.ts` additions (`windowTicks`: 0.1 → 6, 0.12 → 7, 0 → 0, NaN → 0,
  30 Hz), `ecs/hash_world_test.ts` (same data spawned in another order with the same ids → same
  hash; the same `record` built with its keys inserted in a different order → same hash; one
  changed float bit, −0 vs 0, a present vs absent optional, a variant case change, a changed enum
  string or vec3 component → a different hash; one fixture Component with every field kind of the
  §3.5 table hashes to a pinned constant; `components`/`exclude`; TAE1001), `ecs/hash_world_alloc_test.ts` (in `test:alloc`:
  no allocation after the first call), `debug/debug_draw_test.ts` additions (segment counts 12 / 16
  / 68, drop-whole), `math/quat_test.ts` additions.
- **physics:** `physics_options_test.ts` (all problems in one TAE6003), `jump_physics_test.ts`,
  `sync/origin_convert_test.ts` (invariant P2 grep), `sync/origin_shift_test.ts`,
  `physics_determinism_test.ts` (two Games, same injection, 600 Ticks with blocks, characters and
  platforms: identical `hashWorld`), `poison_test.ts` (forced Rapier throw → TAE6004, rebuilt bodies
  at the same poses, synthesized `disabled` exits, the post-rebuild settle passes queue and hooks),
  `components/character_intent_test.ts` (physics never writes intent: the intent object is frozen
  during `step` and nothing throws), `collider_material_test.ts`, `stats_test.ts` (`stats.stepMs` is
  filled by the Rapier backend and 0 with the fake; changing it never changes `hashWorld`).
- **render:** `camera/active_camera_test.ts` (priority, ties, `auto` mapping: `full3d` and `topDown`
  → threeQuarter, `sideScroller` → sideScroller; yaw per rig), `components_test.ts` (new fields,
  defaults), `render_plugin_test.ts` (no `perspective` option; the rig follows the core Resource).
- **input:** `default_bindings_test.ts` (dash), `input_alloc_test.ts` gains a scenario with the
  modifiers and `tickDevice` read every Tick.
- **engine:** `glue/player_intent_test.ts` (Actions → intent stamps, camera yaw, only Entities with
  `playerInput`, characterState untouched), `level_control_test.ts` (request inside a System switches
  right after that Tick even inside `step(10)`; `advance()` with catch-up Ticks switches at the same
  Tick as `step`; TAE9007; `loadLevel` calls reset then settle; an invalid `level.perspective`
  throws TAE1114 before anything is despawned), `glue/camera_physics_seam_test.ts` (unbound and
  not-ready answers; bound in setup, unbound in the disposer), `create_game_test.ts` (physics
  Plugin order; a Game Plugin whose `load` rejects rolls `start()` back and rethrows its error;
  unknown `perspective` TAE1112), `automation_test.ts` (stateHash, raycast JSON, physicsDebug,
  recording round trip, haptics.lastPlay), `layering_test.ts` (P10), `type_maps_test.ts` fixture,
  `errors_catalog_test.ts` (physics row).
- **sandbox:** `platformer_course_test.ts`, `topdown_yard_test.ts`, `thirdperson_park_test.ts`
  (Levels load with `sandboxInputOptions`, no logged errors, player reaches the end with a scripted
  run), `hello_level_test.ts` (new schedule table, §4.9; Digit1 after the course restores `topDown`).
- **demo:** `demo_smoke_test.ts` (Tabletop: a scripted dash crosses the lane gap; 3 gears open the
  portal; the portal switches to Shelf 1 with the sideScroller Perspective at a Tick boundary; a
  scripted run collects a shelf gear and `haptics.lastPlay.effect === "thud"` after a high landing;
  the `shelfGoal` portal returns to the Tabletop, which does not respawn collected gears;
  `progress.collected.size` counts gears of both Levels), `demo_imports_test.ts`.

### 15.3 Layering test additions

`ALLOWED_PACKAGE_IMPORTS.physics = ["core"]`; npm imports allowed in physics: none statically
(`@dimforge/rapier3d-compat` only via dynamic `import()` in `load_rapier.ts`, which the test permits
because dynamic imports are not static edges). Two new rules:

1. Engine's static graph must contain no `@dimforge/rapier3d-compat` module, **code or type edge**
   (`staticEdges()` already walks `dependency.type`; a single `import type` from Rapier anywhere
   reachable from engine would fail it, VERIFIED: `deno info --json` reports such an edge as
   `isDynamic: false`). Next to the `three` rule.
2. A source scan of `packages/physics/**/*.ts` finds the specifier `@dimforge/rapier3d-compat` only
   inside the dynamic `import(...)` in `src/backend/load_rapier.ts` (so test files cannot add a
   type edge either). The backend's types come from `src/backend/rapier_types.ts`.

Implementation note (stream 0): the scan matches the specifier as a quoted module string
(`"..."` or `'...'`, subpaths included), which covers every `import`, `import type`,
`export ... from` and `import()`; prose in doc comments may name the package without quotes.

### 15.4 PERF-05: benches and allocation gates

Rapier's JS glue allocates on most calls (§0.1): `world.step` alone allocates ≈ 113–142 KiB per
call with the course's 200 toy blocks, **whether they are awake or asleep** (the cost is per
registered body: ≈ 203 KiB with 1,000 sleeping bodies), so the course produces ≈ 8.5 MB/s of
short-lived garbage at 60 Hz. Sleeping does not make a body free; Levels should not keep thousands
of idle bodies registered. The physics gates therefore separate engine code from Rapier, and the
garbage rate is watched through step-time and Frame-time spikes (item 5 and §15.1):

1. **`physics/src/physics_alloc_test.ts`** (in `deno task test:alloc`): a headless Simulation with the
   physics Plugin built by `createPhysicsPluginWithBackend(options, createFakeBackend)` (§16.2)
   around `src/testing/fake_backend.ts` (allocation-free; flat ground plus AABB
   boxes; a `moveCharacter` that resolves against them). Scenario: 200 dynamic bodies (fake awake),
   2 characters with script intent running back and forth and jumping on a fixed Tick pattern, 1
   platform with a path and spin, `step(1)`, no contact changes. Procedure and limits exactly as M01
   §14.3 (`assertNoAllocation`, warm-up 2,000, 1,000 iterations, < 8 KiB allocated, < 64 KiB
   retained). This gates `physics.sync`, `physics.controllers` (the whole feel state machine), the
   step System's bookkeeping, event sorting with empty buffers and `physics.writeback`.

   Implementation note (stream P2): the warm-up is 20,000 Ticks (V8 keeps tiering the large
   physics functions up well past 2,000; compiler output is not counted, but code that is not
   optimized yet boxes numbers), and the script's jumps stop before the measured window, because
   character event payloads are allocated per emit like every M01 event (§4.8 rule 7). Per-Tick
   vectors of the controllers and the fake live in `FloatVec3`/`FloatQuat`
   (`src/sync/float_vectors.ts`) and Component vectors are written only when they changed: a
   fraction written into a shared `{ x, y, z }` shape can box once V8 generalized that shape.

   Implementation note (integration): that was not enough. Physics itself generalizes the shared
   shapes (`lockTranslation`/`lockRotation` are `{ x, y, z }` of booleans, as data and as schema
   literal), after which every fractional write into a moving body's `transform` or
   `rigidBody.velocity` boxed (≈ 135 bytes per Tick in this gate). Core now builds `vec2`, `vec3`
   and `quat` Component values with constructors whose prototype is `Object.prototype`
   (`core/src/ecs/vector_values.ts`): still plain objects, but with a hidden-class tree no literal
   shares. `core/src/ecs/vector_values_alloc_test.ts` (in `test:alloc`) poisons both shared trees and
   gates fractional writes into `transform` and a `vec3` field.
2. **`physics/src/physics_leak_test.ts`** (in `test:alloc`): the same scene on real Rapier; asserts
   only retained growth after `gc()` < 256 KiB over 1,000 `step(1)` (Rapier's per-call wrappers are
   garbage, not retained; VERIFIED +57.8 KiB, 0.41 ms/Tick, under `deno test` with no permissions).
3. **`core/src/ecs/hash_world_alloc_test.ts`** (in `test:alloc`): `hashWorld` on 1,000 Entities
   allocates nothing after the first call.
4. **Engine-side rules** (review checklist in `packages/physics/README.md`): reused `{x,y,z}` scratch
   objects for every Rapier vector argument and `target` for every Rapier read; one `Ray` and one
   `Shape` per query kind per World; layer masks cached by content; KCC filter predicates and hook
   objects created once per character/World; `isSleeping()` (no allocation) before reading a dynamic
   body; no closures, arrays or object literals per Tick; slot arrays iterated by index.
5. **Benches** (`deno task bench`, report only): `physics/src/physics_bench.ts` (step with 200 /
   1,000 boxes, 50 characters, 1,000 rays), `apps/sandbox/src/platformer_course_bench.ts` (the course
   with 200 blocks: mean, p99 and max `step(1)` over 600 Ticks, plus the heap growth reported by
   `Deno.memoryUsage()` between samples; target mean ≤ 4 ms, PERF-01; a p99 above 2 × mean is
   called out in the PR as a GC-pressure signal). `deno task bench` covers `apps/` from M02 (§17).
   VERIFIED reference: 200 awake boxes ≈ 0.85 ms per `world.step`.

Implementation note (review): `physics_alloc_test.ts` adds a gate for the query argument checks
(valid `raycast`, `shapeCast` and `overlap` allocate nothing before the backend; the follow and
orbit cameras call `shapeCast` every Frame), and `physics_leak_test.ts` adds spawn, step and
despawn-all cycles with and without `physics.reset()` on real Rapier, compared after several
awaited gc() rounds (`heapUsed` and `memoryUsage().external`, limit 2 MiB over 40 cycles of 300
bodies and 20 characters; a despawn that skips `removeRigidBody` fails it).

### 15.5 Playwright plan

- `apps/sandbox/e2e/platformer.e2e.ts` (WebGL2 SwiftShader, in `deno task e2e`): open
  `?level=platformerCourse&automation=1&paused=1`, wait for `state().ready`,
  `__toyart.input.replay(recording)`, `__toyart.step(recording.ticks)`, assert
  `__toyart.stateHash() === recording.expect.stateHash` and the player's end position within 1e-4 of
  `expect.position`, then `physicsDebug(true)`, one Frame, and a non-blank capture; `errors()` empty.
  Then `resume()` and a `page.evaluate` rAF loop records Frame deltas for 10 s; the test logs mean
  fps, p99 and max Frame time (report only, not asserted under SwiftShader).
- `apps/demo/e2e/demo.e2e.ts`: start the demo, scripted injection through `__toyart`: dash down a
  lane, collect three gears, enter the portal, verify Shelf 1 loaded (`__toyart.find({ name:
  "shelfGoal" })` non-empty), collect one gear, no errors.
- `hello.e2e.ts` stays green (the hello Level has no physics Components; Rapier still loads).

Implementation note (stream S): `platformer.e2e.ts` also passes `renderer=webgl2` (like
`hello.e2e.ts`). `serve_and_test.ts` builds both apps with one `deno task build`, serves the sandbox
on port 4173 and the demo on port 4174, runs `apps/sandbox/e2e/*.e2e.ts` and `apps/demo/e2e/*.e2e.ts`
in one `deno test`, and passes the base URLs as `TOYART_E2E_URL` and `TOYART_E2E_DEMO_URL`.
`check_production_bundle.ts` finds Rapier by its inlined WASM (base64 of the `\0asm` magic) and
requires it in exactly one chunk that `dist/index.html` does not load directly.

Implementation note (review): the platformer e2e opens the course with `&debug=1` (the physics
debug view draws only while `debugDraw.enabled`, so without it the old non-blank check passed with
no debug lines at all) and asserts that turning the debug view on changes at least 500 more pixels
of a 640 × 360 capture than one Tick of motion does (measured: about 21,000 against 1,200).

---

## 16. Implementation streams for parallel work

### 16.1 Streams and file ownership

Merge order: **0 → (C, P1, P2, R, I in parallel) → E → (S, D in parallel)**. Files are disjoint;
a stream that needs a change in a file it does not own asks its owner. Every merge keeps
`deno task ci` green on its own, which stream 0 makes possible with three day-1 rules:

1. **Final schedule from day 1.** Stream 0 registers every new System with its final name, phase,
   labels and order as a **no-op stub** (physics in `physics_plugin.ts`, `input.haptics` in
   `input_plugin.ts`, the engine glue Systems in the engine Plugin of `create_game.ts`) and updates
   `apps/sandbox/src/hello_level_test.ts` to the final §4.9 table. Later streams replace stub
   bodies and never change the schedule, so no stream breaks a file another stream owns.
2. **Breaking signature changes land in stream 0.** The removal of `RenderPluginOptions.perspective`
   (render reads the core `perspective` Resource) and the matching `create_game.ts` call sites
   change together in stream 0, so `deno task check` passes at every later merge.
3. **Public surface fixed once.** Stream 0 writes every package's `mod.ts` with the final export
   lists of this document and every Component, event and Resource definition with its complete
   schema (they are data). Afterwards each file has exactly one owner (table below) and an export
   list changes only together with this document.

| Stream                                    | Owns (files are disjoint; paths under the package named first)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Depends on                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **0. Skeleton** (day 1, merged first)     | Core **fully implemented** with tests: `src/schedule/plugin.ts` (`load`), `src/loop/simulation.ts` (`load`, `loaded`, `afterTick`, `perspective` option), `src/perspective.ts`, `src/core_plugin.ts` (Resource `perspective`), `src/errors/core_errors.ts` (TAE1114), `src/loop/time.ts` (`windowTicks`), units, quat additions. Core **stubs** with final signatures: `src/ecs/hash_world.ts`, the three `DebugDraw` methods. Every new public type and signature in physics, render, input and engine as compiling stubs; all Component, event and Resource definitions complete, including `CHARACTER_DEFAULTS`. The stub Systems and `hello_level_test.ts` table (rule 1); the `perspective` option removal in `render_plugin.ts` and `create_game.ts` (rule 2); every `mod.ts` (rule 3). Physics: `src/physics_errors.ts`, `src/package_info.ts`, `src/backend/physics_backend.ts` (complete, §16.2), a first `src/backend/rapier_types.ts`, `src/testing/physics_test_plugin.ts` (`createPhysicsPluginWithBackend`), skeletons of `src/testing/fake_backend.ts` and `src/testing/fake_character.ts`. The new 2xxx/3xxx/9xxx catalog entries and every new `docs/errors.md` heading; `errors_catalog_test.ts` physics row. Root `deno.json` (tasks, workspace entry for `apps/demo`, `bench` covering `apps/`), layering allow-list and the two new rules (§15.3). ADRs 0028–0032, CONTEXT.md terms, `docs/architecture/overview.md`, `docs/adr/README.md`. | —                                                           |
| **C. Core extras**                        | `packages/core/`: `src/ecs/hash_world.ts` (+ `hash_world_test.ts`, `hash_world_alloc_test.ts`), `src/debug/debug_draw.ts` primitives (+ test additions), `mod.ts`. Any later change to stream 0's core files goes through C.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 0                                                           |
| **P1. Physics world**                     | `packages/physics/`: `src/backend/{rapier_types,load_rapier,rapier_backend,rapier_bodies,rapier_shapes,rapier_queries,rapier_events,rapier_joints,one_way,rapier_debug}.ts`, `src/sync/**`, `src/systems/{sync_system,step_system,writeback_system,debug_system}.ts`, `src/physics_world.ts`, `src/physics_plugin.ts`, `src/physics_options.ts`, `src/collision_layers.ts`, `src/impulses.ts`, `src/teleport.ts`, `src/components/{rigid_body,collider,joint}.ts`, `src/contact_events.ts`, `src/testing/fake_backend.ts` (bodies, AABB boxes, queries, event buffers), `src/testing/physics_test_plugin.ts`, `mod.ts`; tests: those next to these files plus `physics_plugin_test.ts`, `physics_lifecycle_test.ts`, `poison_test.ts`, `physics_determinism_test.ts`, `axis_locks_test.ts`, `collider_material_test.ts`, `stats_test.ts`, `physics_options_test.ts`, `backend/one_way_test.ts` (dynamic-body cases), the leak gate, `physics_bench.ts`. Day 1: verify `deno task dev` loads the compat module (§17).                                                                                                                                                                                                                                                                                                                                                                                                                                             | 0 (C for the debug view and the determinism test)           |
| **P2. Character Controllers + platforms** | `packages/physics/`: `src/controllers/**` (incl. `stun.ts` with `knockbackCharacter(state, velocity, stunEndTick)` that P1's `impulses.ts` calls, and `character_lane_test.ts`, `one_way_character_test.ts`), `src/platforms/**`, `src/backend/rapier_character.ts`, `src/systems/controller_system.ts`, `src/jump_physics.ts`, `src/components/{character_controller,character_state,character_intent,platform_path}.ts` and their tests, `src/character_events.ts`, `src/testing/fake_character.ts`, `src/physics_alloc_test.ts`, `packages/physics/README.md`. KCC members P2 needs in `rapier_types.ts` are requested from P1 (day 1 list: §5.3 calls, `computedCollision`, `castShape`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 0 (P1 for Rapier-backed tests; the fake backend until then) |
| **R. Render cameras**                     | `packages/render/`: `src/camera/{rig_defaults,rig_settings,active_camera,side_scroller_framing,follow_pose,shake,blend}.ts`, `src/backend/camera_rig.ts`, `src/backend/rigs/**`, the camera fields in `src/components.ts`, `src/render_plugin.ts` (`cameraPhysics`) and `src/renderer.ts` additions, `src/render_errors.ts` (TAE2007), `mod.ts`, their tests, `packages/render/README.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 0                                                           |
| **I. Input feel**                         | `packages/input/`: `src/{action_timing,haptics,haptics_system}.ts`, `src/recording/**`, `src/input_state.ts` (`tickDevice`, latch hooks), `src/devices/**` additions (gamepad actuator, vibrate), `src/default_bindings.ts`/`src/input_names.ts` (dash), `src/input_plugin.ts`, `src/input_errors.ts`, `mod.ts`, their tests (incl. `tick_device_test.ts`), `packages/input/README.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 0                                                           |
| **E. Engine integration**                 | `packages/engine/`: `src/glue/**` (incl. `camera_physics_seam.ts`), `src/player_input.ts`, `src/level.ts`, `src/level_control.ts`, `src/replay.ts`, `src/game.ts`, `src/game_options.ts`, `src/resolve_options.ts`, `src/create_game.ts`, `src/game_handle.ts`, `src/browser_game_handle.ts`, `src/automation.ts`, `src/dev/**`, `src/engine_errors.ts`, `mod.ts`, every engine test (incl. `layering_test.ts`, `errors_catalog_test.ts` after stream 0) and the type-map fixture, `packages/engine/README.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 0; C, P1, P2, R, I for integration tests                    |
| **S. Sandbox + e2e**                      | `apps/sandbox/**` (`main.ts`, `src/hello_level.ts`, `src/hello_level_test.ts` after stream 0, `src/sandbox_input.ts`, Levels, `sandbox_physics_plugin.ts`, recordings and `make_recordings.ts`, replay test, bench, `platformer.e2e.ts`), `apps/sandbox/e2e/serve_and_test.ts` (also serves the demo), `apps/sandbox/check_production_bundle.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | E (public API only; starts with Levels against stubs)       |
| **D. Demo + docs**                        | `apps/demo/**`, `docs/demo-game.md`, `docs/features.md`, `docs/roadmap/m02-physics-and-controllers.md`, `docs/roadmap/README.md`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | E (public API only)                                         |

### 16.2 The internal backend seam (fixed by stream 0)

```ts
// packages/physics/src/backend/physics_backend.ts (internal; not exported from mod.ts)
// All positions are origin-relative (the Systems and the Resource convert through
// origin_convert.ts, invariant P2). Every out-parameter is reused by the caller.

export interface CharacterMoveRequest {
  readonly entity: EntityId;
  /** Own movement this Tick (no downward stick, §5.5 step 8). */
  readonly desired: Readonly<Vec3>;
  /** Carrier delta (zero when not carried). */
  readonly carry: Readonly<Vec3>;
  /** Excluded from the carry pass. */
  readonly carrier: EntityId | null;
  /** Lane-locked move (§5.3) for both passes. */
  readonly lockZ: boolean;
  /** Prebuilt per character; reads JS caches only (P6). Also used by the ground cast. */
  readonly ignoreOneWay: (collider: number) => boolean;
}
/** Reused by the caller: the backend overwrites every field. */
export interface CharacterMoveResult {
  readonly applied: Vec3;
  kccGrounded: boolean;
  /** Ground per §5.5 step 8 (collision, else downward cast); null when none was found this Tick. */
  ground: EntityId | null;
  readonly groundNormal: Vec3;
  groundIsOneWay: boolean;
  groundIsDriven: boolean;
  /** 0 = no wall. */
  wallNormalX: number;
  ceiling: boolean;
  /** True when the lane-locked fallback replaced a slide this Tick (tests, debug view). */
  laneClamped: boolean;
}
/** One query hit; `entity` is resolved through the slot map (never a dead Entity). */
export interface BackendHit {
  entity: EntityId;
  distance: number;
  readonly point: Vec3;
  readonly normal: Vec3;
}
/** Preallocated pair buffer (capacity grows only at body creation, never per Tick). */
export interface PairBuffer {
  count: number;
  /** trigger (trigger events) or a (contact events). */
  readonly first: Int32Array;
  /** other or b. */
  readonly second: Int32Array;
  /** 0 left, 1 despawned, 2 disabled (exits only). */
  readonly reason: Uint8Array;
}
export interface ImpactBuffer extends PairBuffer {
  readonly force: Float64Array;
  /** x, y, z per entry. */
  readonly direction: Float64Array;
}
/** Filled by step(), settle(), removeEntity() and rebuilds; sorted, capped and emitted by physics.step (§4.8). */
export interface PhysicsEventBuffers {
  readonly triggerEntered: PairBuffer;
  readonly triggerExited: PairBuffer;
  readonly contactStarted: PairBuffer;
  readonly contactEnded: PairBuffer;
  readonly contactImpact: ImpactBuffer;
  /** Empties every buffer after emission. */
  clear(): void;
}
export type DebugBodyClass = "static" | "dynamic" | "sleeping" | "driven" | "character";
/** Created once by physics.debugDraw; the backend calls it for every collider (§6.6). */
export interface DebugVisitor {
  /** Primitive shapes from slot data. size: box = full size; sphere: x = radius; capsule, cylinder, cone: x = radius, y = total height. */
  shape(
    entity: EntityId,
    kind: "box" | "sphere" | "capsule" | "cylinder" | "cone",
    position: Readonly<Vec3>,
    rotation: Readonly<Quat>,
    size: Readonly<Vec3>,
    bodyClass: DebugBodyClass,
    sensor: boolean,
    oneWay: boolean,
  ): void;
  /** debugRender segments of convex hulls, trimeshes and heightfields. */
  line(
    from: Readonly<Vec3>,
    to: Readonly<Vec3>,
    bodyClass: DebugBodyClass,
    sensor: boolean,
    oneWay: boolean,
  ): void;
  /** One solver contact point of an awake pair. */
  contact(point: Readonly<Vec3>): void;
}
/** Mutable counters behind PhysicsWorld.stats (droppedEvents is kept by the step System). */
export interface BackendStats {
  bodies: number;
  awakeBodies: number;
  colliders: number;
  characters: number;
  joints: number;
  /** Rapier backend: measured around world.step (§4.5 exception); fake: 0. */
  stepMs: number;
  steps: number;
}

export interface PhysicsBackend {
  readonly ready: boolean;
  /** Bodies: create/update/remove from Component data (P1). Removal records synthesized exits. */
  syncEntity(entity: Entity): void;
  removeEntity(entity: EntityId, alive: boolean): void;
  /** Driven bodies: target pose for this Tick (P1 applies the velocities in step()). */
  setDrivenTarget(entity: EntityId, position: Readonly<Vec3>, rotation: Readonly<Quat>): void;
  /** Previous and current target pose of a driven body (for carry); false when the Entity is not driven. */
  readDrivenPoses(entity: EntityId, c0: Vec3, q0: Quat, c1: Vec3, q1: Quat): boolean;
  /** Refresh cached tops of one-way colliders on driven bodies from the pose Rapier holds (§6.2); before setDrivenTarget. */
  refreshOneWayTops(): void;
  /** Characters (P2 implements it on Rapier in rapier_character.ts, on the fake in fake_character.ts). */
  moveCharacter(request: CharacterMoveRequest, out: CharacterMoveResult): void;
  setCharacterNextPosition(entity: EntityId, position: Readonly<Vec3>): void;
  /** Queued in call order, applied at the start of step(). */
  queueImpulse(entity: EntityId, impulse: Readonly<Vec3>): void;
  queueVelocity(entity: EntityId, velocity: Readonly<Vec3>): void;
  /** Both go through the one stepRapier(): world.step(eventQueue, hooks) (§4.11). */
  step(): void;
  settle(): void;
  reset(): void;
  /** Translate every body and static collider by `delta` (Floating Origin, §7.2). */
  shiftOrigin(delta: Readonly<Vec3>): void;
  /** false when asleep. */
  readBody(
    entity: EntityId,
    outPosition: Vec3,
    outRotation: Quat,
    outVelocity: Vec3,
    outAngular: Vec3,
  ): boolean;
  /** Queries; `direction` is unit length, `mask` comes from collision_layers.ts (cached by content). */
  castRay(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean;
  castShape(
    shape: QueryShape,
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean;
  /** Writes Entities into `out` (cleared first, ascending id, each once); returns the count. */
  overlap(
    shape: QueryShape,
    position: Readonly<Vec3>,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: EntityId[],
  ): number;
  readonly events: PhysicsEventBuffers;
  readonly stats: BackendStats;
  /** Debug view only (§6.6); at most `maxContacts` contact() calls. */
  visitDebug(visitor: DebugVisitor, maxContacts: number): void;
  /** Frees every Rapier object (Plugin disposer). */
  dispose(): void;
}

/** Creates a ready backend (load_rapier + World for Rapier). Rejects with TAE6002 when Rapier fails to load. */
export type PhysicsBackendFactory = (
  options: ResolvedPhysicsOptions,
  fixedDelta: number,
) => Promise<PhysicsBackend>;
// rapier_backend.ts: export const createRapierBackend: PhysicsBackendFactory;
// testing/fake_backend.ts: export const createFakeBackend: PhysicsBackendFactory;

// packages/physics/src/testing/physics_test_plugin.ts (internal)
/** The physics Plugin with an injected backend. createPhysicsPlugin(o) = createPhysicsPluginWithBackend(o, createRapierBackend). */
export function createPhysicsPluginWithBackend(
  options: PhysicsOptions | undefined,
  createBackend: PhysicsBackendFactory,
): Plugin;
```

Implementation note (stream 0): `createPhysicsPluginWithBackend` is defined in
`src/physics_plugin.ts` next to `createPhysicsPlugin` (so production code never imports
`src/testing/`) and re-exported by `src/testing/physics_test_plugin.ts`, which also holds the
fixtures `physicsTestSimulation` and `physicsTestFailingBackend`. Until stream P1 lands,
`createRapierBackend` rejects with TAE6002.

Implementation note (stream P1): `PhysicsBackend` gains four internal members: `attach(world,
log)` (called by the Plugin's load right after the factory resolved: the backends read
`perspective`, the tracked origin, joint-target liveness and log through the Plugin logger),
`record(entity)` (the backend-independent `SlotRecord` that writeback and `teleport()` use),
`oneWayTop(collider)` (cached top of a one-way collider, NaN otherwise) and `recover()` (§7.5:
drop every slot without touching Rapier, synthesize "disabled" exits, fresh World; the Resource then
rebuilds and settles). The Rapier slot (`RapierSlot`) and the context handed to
`rapier_character.ts` (`RapierCharacterContext`: module, current World, `slotOf`,
`slotOfCollider`) live in `src/backend/rapier_slots.ts`; the body build creates the capsule and
both KCCs with stream P2's `characterColliderDesc` and `configureCharacterControllers`. Test
fixtures added: `physicsTestRapierSimulation`, `physicsTestFloor`, `physicsTestBox`,
`physicsTestEventLog`.

Implementation note (stream P2): `CharacterMoveRequest.ignoreOneWay(collider)` answers "may this
character pass one-way colliders right now?" from its own state only (rising, `velocity.y > 0`, or
inside `dropThroughEndTick`); the feet-below-top part of the §6.2 rule needs the collider's cached
top and is applied by the backend side (`rapier_character.ts` through `slotOfCollider(h).oneWayTop`,
`fake_character.ts` from the box), with the feet height from the start pose of the move. The fake's
character table lives in `testing/fake_character.ts` (`syncFakeCharacter`, `removeFakeCharacter`,
`setFakeCharacterPosition`, `readFakeCharacterPosition`, `moveFakeCharacter`), which the fake
backend calls. Test fixtures of stream P2: `testing/character_harness.ts` (`PhysicsTestCharacter`:
one character stepped through `stepCharacter` against a fake scene) and
`testing/character_scene.ts` (`physicsTestCharacterScene`: a settled Rapier-backed scene with
blocks, characters, event collection and a move-result spy).

Test injection: physics tests (`physics_alloc_test.ts` with `createFakeBackend`,
`physics_plugin_test.ts` with a factory that rejects with TAE6002) build a Simulation with
`createPhysicsPluginWithBackend`. Engine tests never import physics `src/`: engine's start-rollback
test uses a Game Plugin whose `load` rejects (§10.1), which exercises the same code path.

P1 owns the Rapier implementation except `moveCharacter`, and the fake's bodies, queries and event
buffers; P2 owns `rapier_character.ts` (which the Rapier backend delegates to) and
`fake_character.ts` (which the fake delegates to). Both test against the fake first. P2's
exit-criterion tests run on real Rapier once P1's body sync is merged; until then they run on the
fake backend with the same assertions where meaningful (timing rules), and the slope, step, lane
and stall tests wait for P1.

### 16.3 Integration checklist (stream E, then S and D)

1. Wire the physics Plugin and the late-bound seam (§10.1); `start()` awaits `simulation.load()`.
2. `loadLevelNow` with Perspective validation, reset, Perspective and settle; Resource `level` on
   `afterTick`.
3. `playerInput` and the glue System bodies (their stubs and order exist since stream 0;
   `hello_level_test.ts` stays green).
4. `game.physics`, `game.haptics`, `game.stateHash`, `replayRecording`, automation additions.
5. S: `sandboxInputOptions`, Levels, recordings (`deno task recordings`), replay test, e2e with
   `?paused=1`.
6. D: demo slice, smoke test, e2e, docs status.

---

## 17. Doc, ADR and config changes shipped with M02

**New ADRs** (accepted ADRs are not edited):

- **0028 "Rapier compat build loaded on demand through an async Plugin load hook":** compat build
  (inlined WASM, no Vite plugin, narrow Deno permissions) over the separate-`.wasm` build (470 KiB
  smaller gzip but needs asset handling in two apps and read permissions in tests); dynamic import
  keeps engine's static graph and headless tools Rapier-free, with hand-written type-only
  `rapier_types.ts` because a single `import type` would be a static edge; `Plugin.load` /
  `Simulation.load`; `createGame` stays synchronous; one settle step after each Level load; every
  `world.step` passes the queue and the hooks object.
- **0029 "Character Controllers on Rapier's KCC, driven by pure intent data":** KCC for slopes,
  steps, snap and sliding (measured margins; no downward stick, which stalls the KCC with snap);
  our state machine for every feel knob, with launch speeds compensated for the discrete Tick;
  `characterIntent` with press stamps that physics never writes, plus a `playerInput` marker, so
  AI, replay, network and Prediction use one path and re-stepping is idempotent; character bodies
  as Rapier `kinematicPositionBased` bodies, kinematic body kinds as driven dynamic bodies with
  static-excluding solver groups (measured KCC failure on Rapier kinematic ground); two-pass
  platform carry with momentum inheritance; the lane-locked move (first-collision fallback) for
  Z-locked characters, which stop at geometry not aligned with the lane. Resolves the roadmap risk
  "Rapier's controller may not support every knob" without a shape-cast fallback.
- **0030 "Jump buffer default 120 ms":** supersedes only ADR 0007's "jump buffering (default
  0.1 s)"; coyote and buffer are inclusive Tick windows (`timer.windowTicks`), measured from the
  last grounded Tick / to the landing Tick, where a buffered jump fires.
- **0031 "Input recording format v1 and same-build determinism checks":** sparse JSON of latched
  per-Tick values, including the Tick-latched device (`Input.tickDevice`) so device-dependent
  scaling replays; latch-level replay; `hashWorld` over all Component data with a fully specified
  canonical encoding; Level switches at Tick boundaries; physics events sorted per Tick;
  `replayRecording` from a fresh Game with the same input options; regeneration task. Full
  Simulation State capture/restore is deferred to the Prediction milestone.
- **0032 "Camera rig state ownership":** yaw, pitch, zoom, trauma and zoom punch are Tick-written
  Component data computed only from Tick-latched input; springs, framing, blends and shake noise
  are derived render state; physics reaches render only through the injected, late-bound
  `CameraPhysics`; per-camera `rigSettings` for the 3D rigs; `rig: "auto"` keeps the three-quarter
  rig for `full3d`; the side-scroller framing's airborne window (2.5 m above, 1 m below, 1 s of
  fall) as the recorded exception to "vertical framing only moves on landing".

**Other changes:**

- **CONTEXT.md** adds: **Collision Layer** (a named group deciding which colliders interact; avoid:
  physics group, mask), **Trigger** (a sensor collider that reports overlaps; avoid: volume, zone,
  except Camera Zone), **Character Intent** (what a Character Controller is asked to do; avoid:
  command, input state), **Moving Platform**, **One-way Platform**, **Lane** (the fixed Z of a body
  in the sideScroller Perspective), **Camera Rig** (how a camera follows: three-quarter,
  side-scroller, follow, orbit, free; avoid: camera mode), **Camera Zone**, **Trauma** (0..1
  screen-shake amount that decays), **Zoom Punch** (0..1 quick push-in that decays; avoid: zoom
  kick), **Haptic Preset**, **Input Recording**, **State Hash** (a hash of all Component data used
  to check determinism). Perspective's entry notes "a Level may set it".
- **docs/architecture/overview.md:** §2 graph adds `engine → physics` and keeps `physics → core`;
  §4 notes the `phaseEnd` membership of the physics `tick` Systems and Tick-boundary Level switches;
  link this document.
- **docs/roadmap/m02-physics-and-controllers.md:** risks resolved (compat build; KCC adequate with
  our feel layer); a "Feature status" table like M01's; link this document. Exit criteria text is
  unchanged except the camera line, which becomes: "The side-scroller camera's vertical framing
  changes only after landing while the character stays within the airborne window (2.5 m above,
  1 m below the framed ground, at most 1 s of falling) (test on camera state)" (ADR 0032).
- **docs/features.md:** PHY-09 gains "feel state machine in TS on top"; PHY-13 gains
  "`platformPath`; tweens drive `platformPath.progress`; momentum inherited"; INP-05 notes the
  controller buffers from `characterIntent` stamps; REN-05's "vertical framing that only moves on
  landing" gains "(within an airborne window; long falls follow, ADR 0032)"; REN-03 and REN-06 are
  unchanged (configurable distance, pitch limits and damping through `camera.rigSettings`; zoom
  punches through `camera.zoomPunch`); status of each M02 row as it lands.
- **docs/demo-game.md:** dash Binding `Gamepad.R1`; "the demo adds `dash`" becomes "`dash` is an
  input default since M02"; the M02 slice's "follow and side-scroller cameras" becomes
  "a three-quarter camera following the player and the side-scroller camera".
- **docs/errors.md:** headings for every code in §12 (TAE1114 included).
- **AGENTS.md** (added in review): the status line names M02 and both contracts (M02 wins where
  they disagree); the Map adds `packages/physics/` and `apps/demo/`; Commands add `dev:demo`
  and `recordings` and say that `e2e` covers the sandbox and the demo. Every milestone updates
  AGENTS.md with its README and roadmap pages.
- **docs/adr/README.md:** list 0028–0032.
- **Package READMEs:** physics (responsibilities, Must NOT, the per-mode knob table with rationale
  from §5.1/§5.4, the lane-locked move and other KCC limits, the PERF-05 review checklist and the
  per-registered-body step garbage), render (rigs, `rigSettings`, zoom punch), input (modifiers,
  `tickDevice`, haptics, recording), engine (glue Systems, `playerInput`, Level requests, replay
  helper).
- **Root `deno.json`:** workspace adds `./apps/demo`; tasks `dev:demo` (`deno task --cwd apps/demo
  dev`), `recordings` (`deno run --allow-read --allow-write apps/sandbox/recordings/make_recordings.ts`),
  `build` builds both apps, `test:alloc` adds `packages/physics/src/physics_alloc_test.ts`,
  `packages/physics/src/physics_leak_test.ts` and `packages/core/src/ecs/hash_world_alloc_test.ts`,
  `bench` becomes `deno bench packages/ apps/` (for `platformer_course_bench.ts`).
  `deno check apps/` covers the demo.
- **Vite configs (sandbox and demo):** `build.chunkSizeWarningLimit: 4500` (the Rapier chunk is
  4,333 kB raw). Stream P1 checks `deno task dev` loads the compat module on day 1; if the Deno Vite
  plugin fails on it, both configs add `optimizeDeps: { exclude: ["@dimforge/rapier3d-compat"] }`
  and nothing else.

  Implementation note (stream P1, day 1): `deno task dev` (Vite 8.3.8 with @deno/vite-plugin)
  pre-bundles and serves the compat module without changes ("dependency optimized:
  @dimforge/rapier3d-compat"); in the browser `loadRapier()` resolved 0.21.0, a World stepped and a
  dropped ball fell. No `optimizeDeps.exclude` is needed.
- **`check_production_bundle.ts`:** also asserts Rapier is in a separate chunk, not the entry chunk.
  Implementation note (review): the check covers `apps/sandbox/dist` and `apps/demo/dist`, and
  fails when the Rapier chunk is an entry, a `<link rel="modulepreload">` of `index.html` or
  reachable from an entry through static imports. The layering test also reports every static
  edge from `packages/physics/` to anything but physics and core (npm, jsr and https included).
- **Template (`templates/content/toyart-game/`):** no change needed: `rig: "auto"` keeps the
  three-quarter rig for the default `full3d` Perspective.

---

## 18. Deferred to later milestones

| Milestone / item               | Seam left in M02                                                                                                                                   | What plugs in                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M03 Storybook preset           | `CAMERA_RIG_DEFAULTS.sideScroller`; `camera.trauma`; `characterLanded`/`characterJumped` events                                                    | Side-scroller numbers move into `CameraStyle` (additive); ANI-02 squash on landing/jump events; `reduceMotion` feeds `renderer.shakeScale`                                                                                                                                                                                                                                                                                    |
| M04 Level JSON                 | every physics Component is plain data; `LevelDefinition.perspective`                                                                               | Level JSON carries them unchanged; Prefabs for platforms and gears                                                                                                                                                                                                                                                                                                                                                            |
| M05 settings, Binding Contexts | `haptics.intensity`, `renderer.shakeScale` in memory; one input for all `playerInput` Entities                                                     | Persisted accessibility settings; per-player Binding Contexts                                                                                                                                                                                                                                                                                                                                                                 |
| M08 editor                     | `physics.debugView`; schemas with units and ranges                                                                                                 | Physics tools (collider gizmos, layer matrix editor)                                                                                                                                                                                                                                                                                                                                                                          |
| M09 Prediction                 | intent stamps never written by physics; controllers re-steppable from Component data; Tick-latched input; `haptics.muted`; `hashWorld`; recordings | Prediction replays intents per Tick; full Simulation State capture/restore (Rapier snapshots are VERIFIED exact) behind a new ADR; server sanity checks use `ground.maxSpeed`                                                                                                                                                                                                                                                 |
| M10 Saves                      | Components are the source of truth                                                                                                                 | Portable state capture for Saves                                                                                                                                                                                                                                                                                                                                                                                              |
| M13 Recenter (PHY-16)          | `origin_shift.ts` reacts to `floatingOrigin.version`                                                                                               | The Recenter itself                                                                                                                                                                                                                                                                                                                                                                                                           |
| PHY-19 special volumes (Could) | sensors, triggers, synthesized exits                                                                                                               | Water, wind, gravity volumes as sensor-driven forces                                                                                                                                                                                                                                                                                                                                                                          |
| PHY-22 ragdoll (Later)         | joints; multibody not used                                                                                                                         | Multibody joint chains                                                                                                                                                                                                                                                                                                                                                                                                        |
| Not in M02                     | —                                                                                                                                                  | Own collide-and-slide mover (would let Z-locked characters slide along geometry not aligned with the lane); characters standing on characters; reducing Rapier's per-registered-body `world.step` garbage (upstream or a Rapier upgrade); rotated one-way "up"; colliders on child Entities; canonical ascending-id query order; cross-build determinism (`rapier3d-deterministic-compat`); camera rigs computed as Tick data |

# M23 runtime API contract

- Status: accepted for implementation; **binding for M23** (milestone [M23 Performance Hardening](../roadmap/m23-performance-hardening.md)). Where it disagrees with the M01–M24 contracts, this document wins.
- Date: 2026-12-11
- Toolchain: Deno 2.9.5, .NET SDK 11.0.100, three.js 0.187.0 (pinned; no bump), Playwright
  1.63.0. No new npm or NuGet package.

Several engineers implement M23 against this document **in parallel**. It fixes every new type,
member, option, task, constant, error code and test location of M23. The earlier contracts stay
binding for everything this document does not change. Terms follow
[CONTEXT.md](../../CONTEXT.md) exactly; the terms M23 adds are listed in §11.5.

Approach in one paragraph: **measure the showcase games, then remove draws where they are
structural, never by raising a limit.** The workload is every Look Target Level, the three
Starter Templates and the demo Levels; the starters get frame-budget cases of their own inside
`template:smoke`, and the demo Levels join `frame_budget.e2e.ts`. Impostor owners of one species
share instanced draws again, with their fade and a hidden flag as per-instance state and an owner
index instead of a scene walk (ADR 0142); Impostor cards batch per species, and seeded placements of
an Impostor Recipe share a few Impostor Variants. The far shadow cascade skips casters smaller than
a Quality-scaled number of its texels (ADR 0143). Decor is culled on the CPU by cell, not only
shrunk in the vertex stage. Long Frames are found by `probe:fps` and attributed by the engine's
Long Frame record plus the browser's Long Animation Frames; loads are measured by a new
`probe:load`. Mesh Detail gets faster without a larger AO error, the Generation Pool sizes itself
from the Capability Report, and Impostor bakes share the per-Frame bake budget of Texture Bakes.

How to read the signatures (same rules as M06–M24):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public members, options, tasks or CI outputs without updating this
  document.
- MUST, MUST NOT and "fails with TAEnnnn" are binding, and each one has a test (§11.1).
- Numbers marked **TUNED** are starting values; each lives in one named constant, and a tuned value
  is written back here in the same change. **VERIFIED** numbers are measured and recorded on the
  milestone page.

## Contents

0. Decisions at a glance
1. Invariants
2. File layout, exports and bundle
3. Workload and measurement
4. Impostor owner batching (PERF-15)
5. Shadow caster culling (PERF-16)
6. Decor and Open World draws (PERF-01, PERF-06)
7. Long Frames (PERF-18)
8. Load probe and load fixes (PERF-19)
9. Generation on low-end CPUs (PERF-22)
10. Errors
11. Tests, CI, streams, ADRs, terms and doc updates
12. Deferred

## 0. Decisions at a glance

| Question                                      | Decision                                                                                                                                                                                        |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where do the starters get frame-budget cases? | A `frame-budget` step of `template:smoke --mode run` for the three Starter Templates: they exist only as generated Games, and the open-world one needs its Game server (§3.2)                   |
| Where do the demo Levels get theirs?          | `frame_budget.e2e.ts` against the demo build (`DEMO_URL`), one case per demo Level at `high` and `low`; the demo opens `?level=` directly (§3.1)                                                |
| Settle before Room content arrives            | A new Work Queue `room-content`: pending from an auto-join until the first Snapshot of the joined Room (and its first Chunks in an Open World) is applied (§3.3)                                |
| Impostor owner draws                          | One `InstancedMesh` per Owner Batch: Impostor species × part × 64 m cell; per-instance `ownerState` (fade, hidden); an Owner Index by Entity (§4, ADR 0142)                                     |
| Owner index key                               | The owner's `EntityId`, not its Stable ID: Chunk content and spawned Entities have no Stable ID; despawn and moves are by Entity                                                                |
| Hidden owner                                  | `ownerState.y = 1` collapses the instance in the vertex stage: no fragments and no shadow (as `visible = false` did)                                                                            |
| Impostor cards                                | One card batch per species, no 64 m cells: cards are never frustum-culled, so cells only multiplied draws (§4.5)                                                                                |
| Every Open World tree is its own species      | Seeded placements of an Impostor Recipe use one of `impostorVariants` (default 6, TUNED) Impostor Variant seeds; authored Level Entities keep their seed (§4.6)                                 |
| Outline hulls in shadow maps                  | Already never (all three hull builders set `castShadow = false`); M23 adds the test over the shadow pass list (§5.1)                                                                            |
| Far cascade caster culling                    | A render-object filter around the last cascade's `renderShadow`: skip a caster whose world bounding radius is under `shadowFarCasterTexels` (Quality) × the cascade texel size (§5.2, ADR 0143) |
| Decor beyond its cull distance                | Culled on the CPU per Decor Cell (32 m, TUNED) instead of only shrunk in the vertex stage; the shrink stays for the fade band (§6.1)                                                            |
| Long Frame                                    | A worked Frame over `LONG_FRAME_MS = 50` ms (`limits.frame.longFrameMs`); counted after warm-up only (§7)                                                                                       |
| Long Frame attribution                        | The engine's `game.profiler.longFrames()` (top System, render CPU, Work Queues that completed work) joined with the browser's Long Animation Frames by time (§7.3)                              |
| Load probe                                    | A new `deno task probe:load`, headed real GPU, cold (`?nocache=1`, 20 Mbit/s) then warm, per Level (§8.1)                                                                                       |
| Impostor misses at load                       | Baked after the first playable Frame, paced like Texture Bake misses, not inside the warm-up (§8.2)                                                                                             |
| Mesh Detail limit                             | 4 ms for 6,000 vertices as a reference-calibrated absolute limit in `bench:check`, mean AO error ≤ 0.023 against a 256-ray reference (§9.1)                                                     |
| Generation Pool size                          | `generationPoolSize(capabilities)` from cores and device memory (§9.2)                                                                                                                          |
| Bake pacing                                   | One per-Frame bake budget shared by Texture Bakes and Impostor bakes; an Impostor species bakes in slices of views (§9.3)                                                                       |
| Real-phone pass and real-GPU loads            | Manual, recorded on the milestone page with device, browser and date; never estimated                                                                                                           |

### 0.1 Checks the design rests on

- Baseline on the development machine (Edge, real GPU, `renderer=webgl2`, after the Chunks streamed
  in), the open-world starter's `level.meadow`: `high` 855 draws and 19.4 M triangles (scene 290,
  Impostor 311, shadow maps 65 + 146, post 23, outline 10, grass 10; 1,679 generated batches,
  171 Static Batches); `low` 358 draws and 4.17 M triangles (scene 178, Impostor 164). 169 Chunks
  were loaded at `high` (9 simulate, 40 render, 120 low detail).
- The other starters fit the draw limits: `toyart-sidescroller` `level.meadow-1` 150 draws and
  315 k triangles at `high`, 92 and 46 k at `low`; `toyart-topdown` `level.garden` 154 and 497 k
  at `high`, 89 and 138 k at `low`. The demo draws 129 at `high` and 72 at `low`.
- Cold loads through the starters' Development server (Vite, unbundled) on WebGPU at `high`:
  `level.meadow-1` first playable 7.5–9.8 s, of which `warmUpMs` 5.5–5.7 s (meshes 0.7 s, bakes
  0.5–0.65 s, figures 0.6 s, Impostors 0.09 s). The warm-up, not generation, dominates the cold
  load.
- In that scene every Impostor card batch held **one** instance (311 batches, 311 instances): each
  Open World tree placement carries its own seed, so it is its own species, atlas and card batch.
- The meadow's understory (felt `generatedInstanced` draws) held 14 k instances in 245 batches at
  about 1,190 triangles each, 16.7 M triangles. Beyond `LAYER_CULL_DISTANCE.decor` the vertex stage
  only shrinks an instance onto its origin (`generated_vertex.ts`): the draw and its triangles
  still count.
- The glade's trees use 5 species for about 51 owners (seeds 1–5 in `look-glade.level.json`), so
  batching per species and cell removes most of the per-owner draws in its scene pass and its two
  shadow maps (201 shadow draws in M24's table).
- three 0.187's `ShadowNode.updateShadow` sets the shadow render-object function and then calls
  `renderShadow(frame)`; the engine's `ToyCascades` (`cascades.ts`) already reaches each cascade's
  ShadowNode (`_shadowNodes`) and light (`lights[i].shadow.camera`). Wrapping the last cascade's
  `renderShadow` needs no change in three.
- Texture Bakes already pace themselves at `BAKE_FRAME_BUDGET_MS = 3` (`bake_pacing.ts`); Impostor
  bakes run one whole species per Frame with no time budget (`impostor_renderer.ts`).
- `defaultGenerationPoolSize()` reads only `hardwareConcurrency`; the Capability Report already
  carries `deviceMemoryGb` and `hardwareConcurrency` (`platform_service.ts`).
- `mesh_detail_test.ts` holds the AO error under 0.04 (measured 0.0209 at 16 rays); no bench
  baseline exists in `budgets.json` (`"benchmarks": {}`).
- The demo measured the same counts for all three of its Levels with `?level=`: it ignores the
  option and opens its own route.

### 0.2 Considered and not adopted

- **`BatchedMesh` for owners.** It would batch different species into one draw, but three 0.187's
  WebGPU path needs a multi-draw feature the WebGL2 fallback emulates per draw, and per-instance
  attributes beyond the matrix and colour need a data texture per batch. Instanced meshes per
  species keep one graph per Material Family (M21 I3).
- **Shadow layers per caster size.** A shadow camera with its own layer mask works in three, but
  it shows only objects that enable that layer, so every caster site in the engine would have to
  mark itself, and a missed site would lose its far shadow silently. The render-object filter
  needs no marking.
- **Raising `limits.frame.*`.** Not allowed in M23 (milestone exit criteria).

## 1. Invariants

- **I1 No limit is raised.** `tools/perf/budgets.json` keeps every M18–M24 limit; the only new
  entries are `limits.frame.longFrameMs`, `limits.benchmarks` (§9.1) and baselines.
- **I2 Uniforms and attributes, not graphs** (M21 I2 stands). Owner fades, hidden flags and the
  far cascade threshold change instance attributes, uniforms or a per-object test only. Every
  `generatedInstanced` geometry carries `ownerState`, so the kind keeps one graph; no new pipeline
  appears in play (`pipelinesSinceWarmUp` stays 0 in the frame-budget cases).
- **I3 Same picture.** Batching, culling and pacing never change what a Player sees beyond the
  far cascade's sub-threshold shadows and the decor already faded at its cull distance. The M21
  Look Target baselines pass unchanged, or a re-acceptance is reviewed as a contact sheet in its
  own commit.
- **I4 Zero allocation per Frame** (PERF-05). Owner state writes, the Owner Index, the far cascade
  filter, decor cell culling, the Long Frame ring and the bake budget pass `deno task test:alloc`.
- **I5 Cosmetic only** (M21 I5 stands). Impostor Variants change the cosmetic mesh of a placement,
  never its Gameplay Object proxy, collider or Critical Data.
- **I6 Every job in `ci.yml` stays at 10 minutes or less** (M21 I8 stands).

## 2. File layout, exports and bundle

### 2.1 New and changed files

| Path                                                                            | What                                                                                 |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `packages/render/src/backend/impostors/owner_batches.ts`                        | `OwnerBatches`: Owner Batches per species, part and cell, `ownerState` writes (§4.2) |
| `packages/render/src/backend/impostors/owner_index.ts`                          | `OwnerIndex`: Entity → slots (§4.3)                                                  |
| `packages/render/src/impostors/impostor_variants.ts`                            | `impostorVariantSeed` (pure, §4.6)                                                   |
| `packages/render/src/backend/materials/owner_state_term.ts`                     | The `ownerState` vertex collapse and fade mask for `generatedInstanced` (§4.4)       |
| `packages/render/src/backend/shadows/far_caster_filter.ts`                      | `FarCasterFilter` around the last cascade's `renderShadow` (§5.2)                    |
| `packages/render/src/shadows/caster_radius.ts`                                  | `casterRadiusM`, `farCasterMinRadiusM` (pure, §5.2)                                  |
| `packages/render/src/backend/generated/decor_cells.ts`                          | Decor Cell split and CPU culling (§6.1)                                              |
| `packages/render/src/backend/bakes/frame_bake_budget.ts`                        | `FrameBakeBudget` shared by Texture Bakes and Impostors (§9.3)                       |
| `packages/core/src/profiling/long_frames.ts`                                    | `LongFrameRing` and the `LongFrame` type (§7.2)                                      |
| `packages/engine/src/work/room_content_queue.ts`                                | The `room-content` Work Queue (§3.3)                                                 |
| `packages/procgen/src/worker/generation_pool_size.ts`                           | `generationPoolSize(capabilities)` (§9.2)                                            |
| `packages/procgen/src/mesh/mesh_detail.ts`                                      | Faster AO (§9.1)                                                                     |
| `apps/sandbox/perf/long_frames.ts`, `loaf_observer.ts`                          | Long Frame check and Long Animation Frame capture of `probe:fps` (§7.4)              |
| `apps/sandbox/perf/load_probe.ts`, `load_probe_args.ts`, `load_verdict.ts`      | `deno task probe:load` (§8.1)                                                        |
| `apps/sandbox/e2e/frame_budget_cases.ts`                                        | Demo cases, `app` field; `DRAW_CALL_EXCEPTIONS` emptied (§3.1)                       |
| `tools/template/template_smoke_frame_budget.ts`                                 | The starters' `frame-budget` step (§3.2)                                             |
| `tools/template/template_smoke_frame_limits.ts`                                 | Its limits and the starter exceptions (§3.2 note)                                    |
| `tools/perf/bench_check.ts`, `tools/perf/budgets.json`                          | Reference-calibrated absolute TS limits (§9.1)                                       |
| `templates/content/toyart-openworld/client/content/recipes/*.recipe.json`       | Understory tuning (§6.3)                                                             |
| `docs/adr/0142-impostor-owner-batches.md`, `0143-far-cascade-caster-culling.md` | ADRs                                                                                 |

### 2.2 Exports

New public exports, each with a doc comment:

- `@toyart/core`: `LongFrame`, `LongFrameCause`, `LONG_FRAME_MS`.
- `@toyart/render`: `impostorVariantSeed`, `IMPOSTOR_VARIANTS_DEFAULT`, `casterRadiusM`,
  `farCasterMinRadiusM`; `RenderStats.owners` (§4.7). Re-exported from `@toyart/engine`.
- `@toyart/procgen`: `generationPoolSize`.
- `@toyart/engine`: `GameProfiler.longFrames()` (§7.2); the Work Queue name `"room-content"`.

### 2.3 Bundle

All render and core changes are eager (they replace eager code). `check:bundle` stays under the
80 kB eager growth cap of M24 (exit criterion); `perf:check` baselines are re-accepted in the PR if
they move by more than the regression margin.

## 3. Workload and measurement

**Measurement first:** before any optimisation lands, the baseline table of every showcase Level at
`low` and `high` (draw calls, triangles and the per-pass split of M24's Render Pass Report) is
recorded on the milestone page. Starters and demo Levels are measured on the development machine
with `renderer=webgl2` (the CI backend); the Look Targets and sandbox Levels come from M24's CI
table.

### 3.1 Demo cases in `frame_budget.e2e.ts`

```ts
/** One frame budget case (since M23 a Level case names its app). */
export type FrameBudgetCase =
  | {
    readonly kind: "level";
    /** Default "sandbox"; "demo" opens `DEMO_URL` (the demo build). */
    readonly app?: "sandbox" | "demo";
    readonly level: string;
    readonly quality: "high" | "low";
    readonly look?: true;
  }
  | { readonly kind: "remotePlayers" };

/** The demo Levels of the frame budget (M23 §3.1), by their Level names. */
export const FRAME_BUDGET_DEMO_LEVELS: readonly string[]; // ["tabletop", "shelfOne", "windowsill"] (their Level names)
```

- The cases append the demo Levels at `high` and `low` after the Look Target cases.
- The demo MUST open `?level=<name>` directly with `automation=1` (no title Screen, no route
  step), like the sandbox; its own `?level=` handling gets a demo unit test.
- `DRAW_CALL_EXCEPTIONS` becomes an empty array (the `lookGlade` 350 ceiling is removed); the type
  and `drawCallLimit` stay for later milestones.
- Shards: `shard_weights.json` gains the demo cases (weight from one CI run); the frame-budget
  shards keep their count.
- Implementation note (G): the demo's `?level=` takes the names above
  (`apps/demo/src/start_level.ts`, `DEMO_LEVEL_IDS`) or their Asset IDs, and only with
  `automation=1` in a build that allows automation (dev or `VITE_TOYART_AUTOMATION=true`); an
  unknown name starts at the title with a warning. A demo case opens
  `${DEMO_URL}/?level=<name>&quality=<q>&renderer=webgl2&automation=1&seed=1`;
  `serve_and_test.ts` lists `frame_budget.e2e.ts` in `DEMO_USING_E2E`, so every frame-budget
  shard builds and previews the demo (no `ci.yml` change: the shards run `deno task e2e`). The
  weight key of a demo case is `demo:<level>@<quality>`; until a CI run measures them the demo
  weights are TUNED estimates (25–30 s at `high`, 55 s at `low`, from the sandbox cases of a
  similar draw count). A record in `frame-budget-passes.json` carries `app` when it is not the
  sandbox. The outline and far cascade assertions are `shadowOutlineError` and `farCascadeError`
  in `frame_budget_passes.ts`; the outline check runs on every sample of every case.

### 3.2 Starter frame budget in `template:smoke`

`template:smoke --mode run` gains the step `frame-budget` after `download`, for the three Starter
Templates (`toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`; the base template is not
part of the workload and skips it).

- The step opens the template's start Level in SwiftShader Chromium with
  `?automation=1&renderer=webgl2&quality=<q>&level=<start>` for `q` = `low`, then `high`, in one
  page each; it calls `__toyart.settle()` (which since §3.3 waits for the Room's content), then
  samples five Frames three worked Frames apart inside `measureUnchanged` semantics (no Work
  Queue completes work between the first and last sample, else TAE9052).
- The peaks are checked against `limits.frame.desktopHigh` and `limits.frame.mobileLow` (draw
  calls and triangles); a breach fails the step with **TAE9733** naming the largest pass.
- It writes `frame-budget-<template>.json` (the records of `frame_budget_passes.ts`) into
  `TOYART_TEMPLATE_REPORT_DIR`, uploaded by the `template` CI job next to the download report.
- Time: the step has its own deadline of 4 minutes (TUNED) inside the job's 10 minutes; if a
  template job exceeds 9 minutes on CI, its frame-budget step moves into a job of its own that
  reuses the packed feed (recorded as an Implementation note).

- Implementation note (G): the step starts the Game server (`dotnet run`, as the `browser` step
  does, through the shared `withGameServer`), and its 4-minute deadline (`FRAME_BUDGET_STEP_MS`)
  covers that start too. The start Levels are `STARTER_START_LEVELS` (checked against each
  starter's `toyart.project.ts`). `low` is measured before `high`, both cases are written to the
  report before the first breach fails the step, and the report is
  `<TOYART_TEMPLATE_REPORT_DIR>/frame-budget-<template>.json` (`{ template, startLevel, cases }`,
  each record with `app: <template>`); the CI job's existing upload of the report folder carries
  it. A triangle breach is TAE9733 too: `toolchainErrors.starterOverFrameBudget` gained an
  optional `measure: "draw calls" | "triangles"` (the template's copy of `toolchain_errors.ts`
  updated with it). Every sample also passes the I3 sum and the §5.1 outline check.
- Implementation note (template fixes, revised): each case opens its own browser context and loads
  cold. A shared context would let the `low` case's Generation Cache serve `high`, but it also
  shares the guest Account: the `high` page replaces the `low` Player and its join resumes slowly.
  Measured on the top-down starter, the `high` case took 46 s shared against 17–20 s alone.
- Implementation note (template fixes): the limits live in `template_smoke_frame_limits.ts`
  (`starterFrameLimits`, `frameBudgetBreach`). For a while the open-world starter's `high` case
  was held to a 2.3 M triangle ceiling (`STARTER_FRAME_BUDGET_EXCEPTIONS`); since §6.6 it meets
  1.5 M, and the exception mechanism is gone: every starter is held to the Budget File's limits.

```ts
/** The `frame-budget` step of `template:smoke` (M23 §3.2). */
export function checkTemplateFrameBudget(options: {
  readonly template: string;
  readonly origin: string;
  readonly startLevel: string;
  readonly budgets: PerfBudgets;
  readonly reportDir: string | null;
  readonly deadline: number;
}): Promise<readonly FrameBudgetPassRecord[]>;
```

### 3.3 `room-content` Work Queue

M22 left open that `settle()` resolved before a Room's content arrived. M23 adds one engine Work
Queue, registered by `@toyart/engine` like the M24 queues (§3.4 of M24):

- `name: "room-content"`. `pending()` is 1 from the moment the Game starts joining a Room (auto
  join, quick join, an invite, a server-driven Level change) until the first Snapshot of that Room
  is applied, and, in an Open World Room, until every Chunk of the simulate ring of the first
  Snapshot's position has its Critical Data; else 0. `completed()` counts finished joins.
- A failed or cancelled join completes the queue (pending 0) so settle never hangs on an offline
  Game; `whenIdle()` resolves then too.
- Without a Game server (Vite only) the queue never becomes pending.
- Implementation note (G): `packages/engine/src/work/room_content_queue.ts` (`RoomContentQueue`,
  `ROOM_CONTENT_QUEUE`) is registered by the realtime glue (`net/realtime_glue.ts`) in `attach()`,
  not by `registerEngineWorkQueues`: only a Game with realtime (`multiplayer.mode` "auto" and a net
  client) has it, so a Game with `multiplayer.mode` "off" or without a net client never lists it.
  An auto-joining Game is pending from the end of `start()` (`begin()`), because `settle()` may
  run before the restore, the guest sign-in and the first Welcome; with Vite only it is completed
  as a failed join as soon as the room goes offline (the restore found no server, or `/healthz`
  answered like no Game server), so it never outlives the start-up probe. `account.restore: false`
  without an Account completes it too (the join waits for the Game's own sign-in, which starts a
  new one). Joins started by the engine (auto-join, rejoin, `#join=`), by `game.room`
  (`create`, `join`, `quickJoin`) and server-driven Level changes (`LevelChange`, counting
  Snapshots from `LevelStart`) start it; a refused join, `leave()`, offline and `stop()` end it.
  "The first Snapshot is applied" reads the new `ReplicationView.snapshotsApplied` (`@toyart/net`,
  counted by the `net.receive` System). The Open World condition is
  `simulateRingHasCriticalData`: outside an Open World Room (`RoomJoined.openWorld` absent) it
  holds at once; in one it waits for the Open World path to activate and for every Chunk the
  simulate ring wants to hold `full` data (`failed` and `refused` also end the wait). `whenIdle()`
  also polls `pending()` every `ROOM_CONTENT_POLL_MS` = 50 ms (TUNED) while someone waits.
- Implementation note (review fix, engine): "the first Snapshot of that Room" counts from the
  join's Room entry as `net.receive` processes it, not from the request: the old Room keeps
  sending Snapshots during a join's round trip and the server keeps sending them while a Level
  change waits, and the queue applies them in arrival order. `ReplicationView` therefore also
  exposes `roomEntries` (a processed `RoomJoined`, `RoomLeft` or `LevelStart`; never decreases)
  and `snapshotsSinceRoomEntry` (reset at each entry). `joinStarted()` records `roomEntries`, and
  the join completes once a later entry was processed and a Snapshot followed it.
  `snapshotsApplied` stays as the total. `LevelStart` always starts a wait of its own (before only
  while a join was pending), so a Player who joined during a Level change also waits for the new
  Level. A client that goes `closed` (a refused handshake such as another engine version, an
  `unauthorized` refusal after its retry, a kick, `close()`) and a sign-out end a pending join;
  a handshake refusal that keeps reconnecting stays pending, since the join is still retried.

## 4. Impostor owner batching (PERF-15)

### 4.1 Shape

An **Owner Batch** draws every near Impostor owner of one species, one part and one 64 m cell
(`IMPOSTOR_BATCH_CELL_M`, the Chunk grid) in one `InstancedMesh` with the `generatedInstanced`
material. It replaces the per-owner instanced draws M21's integration fix introduced: since M23
`GeneratedDrawables` hands every placement of an Impostor owner (single or multi-instance) to
`OwnerBatches` instead of `InstancedBatches` or the Static Batches.

- Key: `${speciesKey}|${meshKey}|${part}|${cellX},${cellZ}`; the cell is the owner's position.
- Capacity grows by doubling (`InstancedBufferAttribute` replaced, never per Frame); removal is a
  swap with the last instance; an empty batch is disposed after `IMPOSTOR_BATCH_IDLE_FRAMES`.
- Instance attributes: the matrix, the M11 `instanceTint`, `instancePhase`, `instanceOrigin`, and
  `ownerState` (§4.4).
- The batch's bounding sphere is recomputed only when an instance is added, removed or moved.
- Owners that move (a transform revision) rewrite their instances' matrices in the place step; an
  owner that crosses a cell boundary moves its slots to the new cell's batch.
- `hidden` (Component) and editor-hidden owners set their hidden flag; they keep their slots.
- Picking: a batch maps an `instanceId` to its owner Entity (`ownerAt(instanceId)`), and the
  editor's pick path resolves batched owners through it, so selecting a tree in the editor still
  selects its Entity.
- Implementation note (A): generated mesh keys are owner-scoped (`entity:<id>@<rev>/<key>`), so
  `OwnerBatches` caches the species' meshes under its own key
  `${speciesKey}|${meshKey without the owner prefix}|${vertex counts per part}` (the vertex counts
  tell LOD and Mesh Detail variants apart). The batch key is that key plus `|${part}|${cellX},${cellZ}`.
  The cell is the floor of the owner's position over 64 m. Instance matrices are relative to the
  cell's corner, and the mesh sits at `corner − Floating Origin` (float64), like the Static Batch
  Chunks.
- Implementation note (A): growth replaces the batch's geometry and `InstancedMesh` on the same
  material: three.js sizes an `InstancedMesh`'s draw from its attributes at first use, so replacing
  only the attribute is not enough. Growth happens on structural changes only, never per Frame.
- Implementation note (A): `hidden` (Component) and editor-hidden owners are applied by
  `OwnerBatches.sync` (called from the generated content's per-Frame sync, which also places the
  batches, follows moved owners and disposes idle batches). The stored hidden flag is
  `stateHidden || componentOrEditorHidden`.
- Implementation note (A): the decor density thinning of `InstancedBatches` (`decorDensity`) is
  not applied to Owner Batches. Impostor owners are whole Recipe Entities (trees, bushes, rocks),
  not decor scatter. A thinned placement (`thins`) draws without shadow casting, as in
  `InstancedBatches`.
- Implementation note (A): picking goes through an optional `PickCandidate.ownerAt(object,
  instanceId)`. `Picker` resolves each instance hit to its owner, skips hidden owners and passes
  the resolved Entity to `accept`. `pickRectCandidates` aggregates per-instance bounds per owner.
  `GeneratedContent.pickCandidates()` returns the Owner Batches with `ownerAt`.

### 4.2 `OwnerBatches` (internal)

```ts
/** Owner Batches of one backend (M23 §4). Internal to @toyart/render. */
export class OwnerBatches {
  /** Adds or replaces the owner's placements (all parts); old slots are released first. */
  setOwner(owner: GeneratedOwner, species: string, placements: readonly PlacedMesh[]): void;
  removeOwner(owner: EntityId): void;
  /** Per Frame: fade (0..1, 1 = card covers) and hidden for one owner. Allocation-free. */
  setOwnerState(owner: EntityId, fade: number, hidden: boolean): void;
  /** Per Frame after the state writes: uploads only the changed ranges (`addUpdateRange`). */
  flush(): void;
  /** The meshes of a species (for the Impostor baker), empty when none is drawn. */
  speciesMeshes(species: string): readonly Mesh[];
  /** The Entity drawn by instance `instanceId` of `mesh`, or null. */
  ownerAt(mesh: Mesh, instanceId: number): EntityId | null;
  writeStats(out: OwnerBatchStats): void;
  dispose(): void;
}
```

- Implementation note (A): `OwnerBatches` also has the internal members `has(owner)`,
  `sync(origin)`, `setEditorHidden(ids)` and `pickCandidates()`, plus
  `acquireMesh`/`releaseMesh` for the species mesh cache. `PlacedMesh` is the generated content's
  `ReadyPlacement`. `GeneratedDrawables` owns the instance (`drawables.owners`), and
  `createImpostors` passes it to `ImpostorRenderer` as the required option `owners`.
- Implementation note (A): `speciesMeshes(species)` returns bake meshes built from one owner of
  the species: an `InstancedMesh` per placement and part, outside the scene, carrying the owner's
  rotation and scale. The meshes are positioned at the render-space origin, with no fade phase and
  zero `ownerState`. The baker uses the Floating Origin position as the pivot. The meshes are kept
  until the species' meshes change.
- Implementation note (A): `flush()` sets one reused range object in `updateRanges` and needs no
  allocation while the ranges stay set (the headless gate in `owner_batches_alloc_test.ts`, with
  `setOwnerState` over a fade ramp, `flush` and `sync`). three.js clears `updateRanges` after a
  GPU upload, so in a real backend re-adding the range costs one small array slot per changed
  batch per Frame.
- Implementation note (render fixes): three.js uploads an attribute's ranges, and clears them,
  only when it draws the attribute. A batch that is not drawn (frustum-culled in every pass, or
  `visible = false`) keeps its range, so `uploadOwnerBatch` widens a still-pending range instead
  of replacing it, and a whole-buffer upload is queued as one range over the whole buffer (never
  `updateRanges.length = 0`), so a later partial write cannot shrink it. `writeOwnerState`
  compares the fade as the float32 the buffer holds (`Math.fround`): an unchanged fractional fade
  writes and uploads nothing.
- Implementation note (render fixes): `sync(origin)` flushes at its end, so added and removed
  instances, moves and hiding upload even in a Frame in which the Impostor renderer writes no
  state (it returns early when it tracks no owner, and it flushes there too).
- Implementation note (render fixes): `holdSpeciesMeshes(species)` holds the bake meshes for a
  running bake (see §9.3), and `drawsSpecies(owner, species)` is true when the owner has slots of
  that species (§4.3).

### 4.3 Owner Index

`OwnerIndex` maps an owner `EntityId` to its slots (`{ batch, index }[]`, one per part and
instance). It is kept by `OwnerBatches` itself: `setOwner`, `removeOwner` and swaps update it, so
the Impostor renderer never walks the scene and never reads `userData.entityId` for owners.
`ImpostorOwners.findMeshes` and its scene walk are removed; `ImpostorOwners` keeps the owner list
(Entities with an Impostor Recipe) and their species.

Required tests: an owner that moves inside its cell, moves to another cell, despawns (the swapped
instance keeps its owner's state), changes species (Recipe or seed), becomes `hidden`, and two
owners of one species in one cell drawing in one batch.

- Implementation note (A): `ImpostorOwners` takes `(world, isDrawn)`. It tracks owners with their
  Recipe, seed and species, and `refreshSpecies()` follows Recipe and seed changes. Each owner
  exposes `drawn` (it has slots in the Owner Batches). The bake queue's owner is
  `{ species, drawn }`, and a species waits while no owner of it is drawn.
- Implementation note (render fixes): `drawn` means "has slots of its current species"
  (`isDrawn(entity, species)`, `OwnerBatches.drawsSpecies`). After a Recipe or seed change the old
  species' slots stay until the new content lands; counting them baked the new species from no
  meshes and left it marked baked with no atlas. `ImpostorOwners` follows every `recipe` Entity and
  lists those with an Impostor Recipe, checking again when an Entity's Recipe or seed changes and
  when the Recipe library's `revision` changes (a hot reload setting or clearing `impostor`), so
  an Entity that becomes an Impostor owner later gets its card and fade. The renderer refreshes
  the list before its empty check.

### 4.4 `ownerState` and the material

- Every `generatedInstanced` geometry carries the instance attribute `ownerState` (`vec2`, zeros for
  non-owner batches), so the kind keeps one graph (I2).
- Vertex stage: when `ownerState.y ≥ 0.5` (hidden) the position collapses to the instance origin
  (no fragments, no shadow fragments; the shadow depth pass uses the same `positionNode`).
- Fragment mask of `generatedInstanced`: keeps a pixel when `dither ≥ ownerState.x` (the M21
  `impostorMeshCovers` rule, Bayer 4 × 4), reading the instance attribute instead of the per-object
  uniform. The `generated` kind keeps the per-object uniform of M21 (`impostor_fade_term.ts`).
- The Impostor renderer's per-Frame loop calls `setOwnerState(owner, fade, fade >= 1 || hidden)`
  for each owner, then `flush()`; it no longer touches `mesh.visible` or `userData` of owner
  meshes.
- Generated content has no outline hulls (it is outlined by the edge pass), so there is no hull to
  follow. Should a hull ever be built for a `generatedInstanced` mesh, it shares the geometry and
  therefore `ownerState`, and its material MUST read the hidden flag (test in
  `owner_state_term_test.ts` over the hull material builder).
- Implementation note (A): `ownerState` is a `vec3` (x fade, y hidden, z the sway phase). It
  replaces M11's `instancePhase` attribute. A separate `vec2` would make nine vertex buffers per
  instanced draw (eight attributes plus the instance matrix). three.js shares one build between
  instanced meshes only up to eight (`MAX_SHARED_BUILD_VERTEX_BUFFERS`,
  `instanced_batches_test.ts`), so every batch would compile its own programs. The phase is
  written once when an instance is added. The per-Frame upload range covers the instance's three
  floats.
- Implementation note (A): the vertex stage multiplies the fade-scaled offset from the instance
  origin by `1 − step(0.5, ownerState.y)` (`owner_state_term.ts`). The hull material factory takes
  an optional second parameter `ownerState`. With it the hull's clip position becomes a point
  outside the clip volume when the owner is hidden.
- Implementation note (measurement): a batch whose instances are all hidden (every owner behind
  its card or hidden) is not drawn at all: `uploadOwnerBatch` sets `mesh.visible` to "some
  instance has `ownerState.y < 0.5`" whenever the batch uploads (`hasShownInstance` in
  `owner_batch.ts`). The collapsed instances drew no fragment anyway, so the picture is unchanged,
  but each such batch cost one draw in the scene and in every shadow map: on the open-world
  starter's `level.meadow` at `high` the tree and rock Owner Batches drew 231 times per Frame
  (scene and both cascades) for about 40 owners in front of their cards, and the glade at `high`
  went from 288 to 272 draws (`low` 110 to 93). The Impostor renderer still never touches
  `mesh.visible`; fading an owner never adds a draw (`owner_batches_test.ts` now asserts at most
  the starting count, and none once every owner is behind its card).

### 4.5 Card batches per species

`ImpostorBatches` keys card batches by species only (`IMPOSTOR_BATCH_CELL_M` stays for Owner
Batches). Cards are never frustum-culled, so cells only multiplied draws. Card positions stay
relative to the Floating Origin, so a recenter rewrites them as before (`static_far_test.ts`
precision case extended to cards).

- Implementation note (A): Owner Batches set `userData.toyartMaxInstanceScale` (the constant
  `MAX_INSTANCE_SCALE_KEY` in `generated/instance_data.ts`, shared with Stream B's generated
  batches and far cascade filter) to the largest instance scale written. A card batch sets it to
  its largest card radius.

### 4.6 Impostor Variants

A Recipe with `"impostor": true` MAY set `"impostorVariants": n` (integer 1–16, default
`IMPOSTOR_VARIANTS_DEFAULT = 6`, TUNED; Recipe format stays v1, an optional field, schema
regenerated). Every placement of such a Recipe whose seed the engine derives (Critical
placements, decor scatter, Recipe sub-placements) draws with

```ts
/** The Impostor Variant seed of a derived seed (M23 §4.6). Pure, deterministic, integer only. */
export function impostorVariantSeed(recipe: string, seed: number, variants: number): number;
/** The default number of Impostor Variants of a Recipe. */
export const IMPOSTOR_VARIANTS_DEFAULT = 6;
```

which maps `seed` onto one of `variants` fixed seeds of that Recipe (`hash(recipe, seed mod
variants)`). A Level Entity whose `recipe` Component was authored keeps its own seed. The mapping
is cosmetic only (I5): the Gameplay Object proxy, its collider and every Critical Data value are
unchanged; the C# Critical Generators are untouched.

- Implementation note (Seed): the hash is FNV-1a over the Recipe name's UTF-16 code units and the
  four bytes of `seed mod variants` (the non-negative remainder of the truncated seed), finished
  with a 32-bit avalanche mix and masked to 31 bits; `variants` below 1 counts as 1. Pinned values
  are in `impostor_variants_test.ts`. `validateRecipeDocument` throws TAE7966 when every problem of
  a Recipe is its `impostorVariants`; next to other problems it is listed in the one TAE7904, and
  the import pipeline's document check lists it like any other Recipe problem.
- Implementation note (A): the mapping is applied to Critical placements
  (`criticalPlacementSeed` in `packages/engine/src/critical/critical_placement_seed.ts`, used by
  the Critical build), the only derived seeds that create Impostor owners. Decor scatter and Recipe
  sub-placements are drawn inside their owner's meshes, not as Impostor owners, and their seeds
  are already bounded by the Recipe's `variants`, so they are not mapped. Visual baselines of
  Levels with Critical-placed Impostor Recipes (generated yards, Open World samples, starters) may
  need re-acceptance.

### 4.7 Stats

```ts
/** `RenderStats.owners` (since M23 §4.7). */
export interface OwnerBatchStats {
  /** Owner Batches alive (one draw each when visible). */
  readonly batches: number;
  /** Owners with slots. */
  readonly owners: number;
  /** Owners drawn as their mesh (fade < 1 and not hidden). */
  readonly drawnOwners: number;
}
```

### 4.8 Exit tests

- `owner_batches_test.ts`: fading and hiding an owner changes no draw count and builds no pipeline
  (headless with the fake backend: `drawCalls` and the material/graph count constant over a fade
  ramp).
- `impostor_gpu_test.ts` (WebGPU GPU test, local and CI-skipped like M21's): a batched owner at
  fade 0.5 dithers, at hidden draws nothing.
- Implementation note (render fixes): the batched-owner GPU test is `owner_batch_gpu_test.ts`. It
  draws a real `OwnerBatches` batch with the shipped `generatedInstanced` toy material (the vec3
  `ownerState`, the sway and fade position node), with a second owner keeping the batch drawn, and
  checks that at fade 0.5 the owner dithers about half, and that hidden it draws no pixel and casts
  no shadow (the shadow depth pass reuses the collapsing position node). The hand-built material
  test in `impostor_gpu_test.ts` is removed.
- `frame_budget.e2e.ts`: `lookGlade` at `high` ≤ 300 with no exception.
- No Impostor pop or seam: the M21 capture series (`look-glade` fade steps in `visual.e2e.ts`)
  passes unchanged.

## 5. Shadow caster culling (PERF-16)

### 5.1 Outline hulls

All three hull builders (`hull_meshes.ts`, `skinned_hulls.ts`, `cutout_hulls.ts`) already set
`castShadow = false`. M23 adds:

- `shadow_pass_outline_test.ts`: a scene with hulled, skinned and cutout targets rendered through
  the pass counter (fake backend) has no `outline` entry in any `shadowMaps[i].tagged`.
- `frame_budget.e2e.ts` asserts `shadowMaps[i].tagged.outline` is absent or 0 in every case.

### 5.2 Far cascade filter

```ts
/** The world bounding radius of a caster in metres (geometry sphere × max world scale, × the
 *  largest instance scale for an instanced mesh, from `userData.toyartMaxInstanceScale`). Pure. */
export function casterRadiusM(
  geometryRadius: number,
  maxWorldScale: number,
  maxInstanceScale: number,
): number;

/** The smallest caster radius the far cascade draws: `texels × cascadeWidthM / mapSize / 2`. Pure. */
export function farCasterMinRadiusM(texels: number, cascadeWidthM: number, mapSize: number): number;
```

- `QualitySettings.shadowFarCasterTexels: number` (new field): the minimum caster **diameter** in
  far-cascade texels. TUNED: `low` 0 (no shadow maps), `medium` 6, `high` 8, `ultra` 6.
- `ToyCascades._init` wraps the last cascade's ShadowNode `renderShadow`: for that call it sets a
  render-object function that forwards to the one `updateShadow` installed only when
  `casterRadiusM(…) ≥ minRadius`, then restores it. `minRadius` is updated in `update()` from the
  far cascade's orthographic width and the map size, allocation-free.
- With one fitted map (side-scroller and three-quarter rigs) or one cascade nothing is filtered.
- Instanced batches record `userData.toyartMaxInstanceScale` when their instance data is built
  (generated, owner and card batches); a mesh without it counts as 1.
- The Grass Field and Impostor cards keep their own rules (they never cast into cascades; contact
  shadows at `ultra` only) — `grass_materials.ts` and `impostor_batches.ts` stay as they are.
- Risk control: the threshold keeps the cut under one far-cascade texel at the cascade split for a
  caster's own shadow; the capture case `look-glade` at `high` must pass unchanged (I3).

Exit tests: `far_caster_filter_test.ts` (a small and a large caster, the filter installed only
around the last cascade and restored after), `caster_radius_test.ts`, and on the glade
(`frame_budget.e2e.ts`) `shadowMaps[1].drawCalls < shadowMaps[0].drawCalls` at `high`.

- Implementation note (stream BC): `FarCasterFilter` (`backend/shadows/far_caster_filter.ts`)
  is created by `createCascades` and exposed as `KeyLightCascades.farCasters` (internal);
  `KeyLightCascades.update(keyShadow, farCasterTexels = 0)` takes the Quality's
  `shadowFarCasterTexels`, which `LightingRig` keeps from its constructor and `applyQuality`. The
  minimum radius is read from the far cascade's shadow camera (`right − left`) and `mapSize.width`
  in `update`, so it follows three's frustum fit one Frame late. The world scale is the longest
  basis column of `matrixWorld`; a caster whose geometry has no bounding sphere is kept (never
  computed in the filter). With `minRadiusM` 0 the original `renderShadow` runs untouched, and the
  previous render-object function is restored in a `finally`. The `userData` key is
  `MAX_INSTANCE_SCALE_KEY = "toyartMaxInstanceScale"` in `backend/generated/instance_data.ts`
  (`InstanceArrays.maxScale`: uniform scale × the footprint when it widens); `instanced_batches.ts`
  writes it for generated batches; owner and card batches are stream A's. Headless tests:
  `far_caster_filter_test.ts`, `cascades_test.ts` (only the last cascade wrapped, radius from the
  width, one cascade unfiltered), `shadow_pass_outline_test.ts` (§5.1, in `backend/shadows/`, real
  hulls of all three builders through the pass counter with two shadow-map renders, the far one
  through the filter) and the `test:alloc` file `backend/m23_shadow_decor_alloc_test.ts`.

## 6. Decor and Open World draws (PERF-01, PERF-06)

### 6.1 Decor Cells

- A generated instanced placement on the `decor` layer with more than `DECOR_CELL_INSTANCES = 16`
  (TUNED; 64 before the measurement note below) instances is split into one batch per **Decor
  Cell** of `DECOR_CELL_M = 32` m (TUNED) when it is built (instances binned by their origin; each
  bin keeps its rank order, so density still sets `mesh.count`).
- Per Frame each decor batch is culled on the CPU (`mesh.visible = false`) when the nearest point
  of its bounding sphere is farther than `LAYER_CULL_DISTANCE.decor × drawDistanceScale` from the
  camera. The vertex shrink of M11 stays for the fade band.
- The cull loop reads precomputed sphere centres and radii; allocation-free (I4).
- Implementation note (stream BC): "decor" is a generated placement with `fades: true` (Recipe
  content placing a Recipe tagged `decor`; Kit Grids and other content never fade). The split runs
  where draws are built (`PreparedDraws` calls `splitDecorCells` from `decor_cells.ts`), so a
  placement's cache entry is still acquired and released once; cells keep the placement's mesh key
  and share its geometry. Each decor draw keeps its instanced bounding sphere (computed at the full
  instance count, owner space) as `decorSphere`; `GeneratedContent.cullDecor(camera)` runs in
  `render.cull` after `cullByLayer` with the same camera (the View Override's in the editor) and
  the distance `LAYER_CULL_DISTANCE.decor × drawDistanceScale` set by `applyQuality`. The test is
  `dist(camera, centre) > cull + radius × max |owner scale|`, compared squared in one function: a
  fractional number returned across a call was boxed (`test:alloc`). Tests:
  `decor_cells_test.ts`; the cull loop is in `m23_shadow_decor_alloc_test.ts`.
- Implementation note (render fixes): the cull shows again a decor draw that an earlier cull since
  the last sync hid and that is in range now (`InstancedDraw.decorCulled`, reset by the sync). The
  editor's deterministic capture culls twice with no sync between, from the Camera Rig and then
  from the View Override; decor near the editor camera stayed hidden. A `hidden` or editor-hidden
  draw stays hidden.
- Implementation note (measurement): `DECOR_CELL_INSTANCES` is TUNED from 64 to **16**;
  `DECOR_CELL_M` stays 32. With the starter's sparser understory (§6.3) most per-Chunk decor
  placements held 17–64 instances, stayed whole and kept a Chunk-sized sphere that was culled only
  beyond about 105 m. Measured on `level.meadow` with the §6.3 content (development machine,
  WebGL2), draws / triangles at `high`, then `low`: 64 → 252 / 3.25 M, 109 / 449 k; 32 → 269 /
  2.60 M, 116 / 417 k; 16 → 288 / 2.12 M, 124 / 377 k (before the variant cut of §6.3, which
  brought 16 to 261 / 2.16 M and 117 / 262 k with the §6.5 water grid).

### 6.2 Open World ring decor

Render-ring Chunks whose nearest point lies beyond the decor cull distance submit their Recipe
without the decor steps (only terrain dressing and Gameplay Object meshes), like low-detail
Chunks skip everything but the terrain. A Chunk that comes within range regenerates with decor
(the existing change path of `recipe_content.ts`).

- Hysteresis: a Chunk gains decor when its nearest point is within the decor cull distance and
  drops it only beyond the cull distance plus `RING_DECOR_HYSTERESIS_M = 32` m (TUNED, one Decor
  Cell; `backend/generated/ring_decor.ts`).
- Implementation note (stream BC): the job carries the new optional procgen input
  `RecipeInput.decor?: boolean` (default true; `input.decor: false`). `runRecipe` then skips the
  steps whose placed Recipes are all tagged `decor` and, in mixed steps, places nothing on a
  point that picks a `decor` Recipe; every point draws its own seeded pick, so the other instances
  keep their places (they may lose avoid circles of skipped decor, which only later steps that
  `avoid` a decor step read). `isDecorRecipe(library, name)` is exported from
  `@toyart/procgen/generators` so render and procgen share the rule. The rule applies to every
  full-detail Entity with `criticalInput` (simulate and render ring; low detail already has no
  decor) whose Recipe places a `decor` Recipe, so a Gameplay Object's Recipe never regenerates for
  it. The distance is horizontal, camera to the nearest point of the Chunk's 64 m square (never
  larger than the vertex fade's 3D distance), read from the Camera Rig's position of the previous
  Frame; without a camera every Chunk keeps its decor. Implementation note (render fixes): in the
  editor it is the View Override camera's position, as `render.cull` uses
  (`BackendPartsOptions.viewPosition`, `drawnViewCamera`), so ring Chunks near the edited view keep
  their decor while streaming follows the Player. The decor state is part of the Entity's
  signature (`|noDecor`), so it debounces like any change. The open-world starter places
  `fern.clump` and `bush.clump`, which are not tagged `decor`: they stay in ring Chunks (and are
  not thinned or faded); only its flowers and mushrooms are dropped until §6.3 changes that.
- Implementation note (stream BC): `refreshCriticalSignature` looked Critical Data up with a new
  `{ x, z }` per Chunk Entity per Frame (40 bytes each); it now reuses one key object. Covered by
  the ring decor case of `m23_shadow_decor_alloc_test.ts`; `recipe_ring_decor_test.ts` tests the
  rule, the hysteresis and the exemptions.

### 6.3 Starter content

The open-world starter's Recipes may be tuned (understory density, `minDistance`, fern frond
counts at mesh lod 1 and 2) until `level.meadow` meets the budget; each change is recorded with its
before and after counts on the milestone page. No change of Style (M18 I1): the starter keeps its
palette, Mood, silhouettes and composition; the Art Review sheet of the starter is compared before
and after.

- Implementation note (measurement): the starter's tuning, each step measured on the development
  machine (Edge, real GPU, `renderer=webgl2`, after the Chunks streamed in; draws / triangles at
  `high`, then `low`):
  1. Baseline of the integrated tree: 641 / 14.1 M, 222 / 3.20 M. The understory's ferns and
     bushes (not tagged `decor`) drew in every full-detail Chunk: 10 M of the triangles.
  2. Owner Batches with no shown instance not drawn (§4.4 note), the fern's lod 1–2 fronds (below)
     and the starter's own `openworld.fern` and `openworld.bush` (`extends` `fern.clump` and
     `bush.clump` with the `decor` tag, so they fade at the decor cull distance, are culled per
     Decor Cell and are left out of far ring Chunks like the flowers and mushrooms): 288 / 4.11 M,
     128 / 696 k.
  3. Understory `minDistance` 1.6 → 2.4 m: 252 / 3.25 M, 109 / 449 k.
  4. `DECOR_CELL_INSTANCES` 64 → 16 (§6.1 note): 288 / 2.12 M, 124 / 377 k.
  5. The water grid at `low` (§6.5), fern and flower variants 3 → 2: 275 / 2.13 M, 121 / 252 k.
  6. Mushroom variants 2 → 1: **261 / 2.16 M, 117 / 262 k**.
     The palette, Mood and the near composition are unchanged; ferns and bushes now thin out past the
     decor cull distance (60 m at `high`) instead of carpeting the far hills. The Art Review
     comparison of the starter before and after is open (the art sheet covers the Look Targets only).
- Implementation note (measurement): the fern of `plant@2` keeps fewer fronds at mesh lod 1 and 2
  (`fernFronds` in `plant_forms.ts`, TUNED: 60 % and 40 %, at least 3, widened up to 1.4 ×, so a
  9-frond fern draws 5 and 4 fronds of 80 triangles). lod 0 is unchanged (pinned hashes hold),
  so no Look Target moves. The Generator Version is not bumped (the lod 0 output is the
  Generator's contract); a browser's Generation Cache may serve a pre-M23 lod 1–2 fern until the
  engine's next minor version.
- Implementation note (measurement): `high` still misses the 1.5 M triangle limit. Its floor
  without any decor or tree is about 1.46 M: the Grass Field 838 k (the 150,000-blade `high`
  budget, as in the glade), terrain Static Batches 268 k, the shadow maps 221 k (mostly terrain in
  the far cascade) and the sea 131 k. §6.4 does not apply (the draws are within the limit); §6.6
  brings the case under the limit.

### 6.4 Contingency: Low Detail Tiles

If, after §4–§6.3, an Open World starter case is still over its draw limit because of terrain
Static Batches, the low-detail ring's terrain merges into tiles of 2 × 2 Chunks (one draw per tile
and Material Family). This is implemented only on that evidence and then recorded as an
Implementation note with its numbers.

### 6.5 Water grid per Quality (added by the measurement)

Not planned in the contract; added because after §6.1–§6.3 the open world's sea was the largest
single triangle cost at `low` (131 k of the 300 k limit: an 896 m camera-following sea in 2 m
cells, 256 per side).

- `WATER_MAX_SEGMENTS_BY_QUALITY` (TUNED, `water/water_params.ts`, internal): `low` 64,
  `medium`, `high`, `ultra` 256 (unchanged). `waterGridSegments(size, level)` caps the grid at the
  Quality's value; the water renderer rebuilds the grid when a Quality switch changes it (same
  material, no new graph).
- `drawnWaveHeight(water, segments)`: the vertex waves draw only while a grid cell is at most one
  wavelength, else the surface is flat (a coarser grid would show the waves as moving noise). The
  colour bands, foam and rim are per pixel and unchanged. At `low` the 896 m sea draws 8 k
  triangles and no vertex waves; a 64 m pond keeps its 2 m cells and its waves.
- No Look Target or baseline case has water (`water` is only in Open World Levels), so no
  baseline moves. Tests: `water_test.ts`.

### 6.6 Open World triangles (added by the measurement)

Not planned in the contract; added because after §6.1–§6.5 the open-world starter's `level.meadow`
still drew 2.16 M triangles at `high` (limit 1.5 M). Measured on the development machine (Edge, real
GPU, `renderer=webgl2`, after the Chunks streamed in), the Grass Field was 838 k (one field's 150,000
blades of 5 triangles, nearest the camera, behind it as much as in front), the understory decor
827 k (flower clusters alone 347 k: three daisies of 80-triangle petals each, 2,064 triangles a
cluster), terrain 268 k (155 k of it in the shadow maps) and the sea 131 k. Changes, each
measured (draws / triangles at `high`):

1. **Grass tile culling** (engine, `backend/grass/grass_tile_culling.ts`): after `planGrassTiles`
   (unchanged: the budget is still spent nearest first over every tile around the camera), the
   tiles whose bounds lie outside the camera's view frustum (`writeFrustumPlanes`, five planes in
   render space) are marked `GrassTilePlan.visible = 0`, and `writeGrassTileRecords` leaves them
   out. A tile's bounds are its ground rectangle widened by `GRASS_CULL_MARGIN_M` (1 m) and its
   ground height range (`GrassTileHeights`, from the field's height grid, recomputed when
   `heightsVersion` moves) up to `GRASS_CULL_HEIGHT_SHARE` (1.5) blade heights above. Every tile in
   view keeps its counts, records and seeds, so the drawn grass is the same picture;
   `renderer.grass.stats.blades` and `.cards` now count the tiles drawn, `.tiles` the tiles
   planned. Allocation-free (`grass_alloc_test.ts`). 261 / 2.16 M → 258 / 1.84 M (grass 838 k →
   517 k).
2. **Two-segment blades in Open World fields** (engine): an Open World Chunk's implicit field
   (`OPEN_WORLD_BLADE_SEGMENTS = 2`, TUNED, `GrassFieldSource.bladeSegments`) draws
   `SHORT_BLADE_VERTICES`: the root pair, a pair at half height of width 0.8 (the same blade area
   as the three-segment blade) and the tip, 3 triangles instead of 5. Same attributes and the same
   blade material, so no new pipeline; authored fields (every Look Target's) keep three segments.
   → 258 / 1.65 M (grass 320 k).
3. **Water patches** (engine, `water_params.ts`, `water_renderer.ts`): a grid of more than
   `WATER_PATCH_SEGMENTS` (64, TUNED) cells per side is drawn as `waterPatchLayout` patches of at
   most 64 (one mesh each, one shared patch geometry and the surface's material), so three's
   frustum culling skips the patches out of view; the waves read World Positions, so patches join
   without seams. `low`'s 64-cell sea stays one draw. `WaterRenderer.meshesOf(id)` lists the
   patches (`meshOf` is the first). → 264 / 1.57 M (sea 131 k → 57 k, 7 of 16 patches drawn).
4. **The starter's flower** (content, §6.3): the understory places `openworld.flower`, which
   `extends` `flower.cluster` with `clusterCount: 1` (one daisy, 688 triangles) and the `decor`
   tag. From the Open World camera the clusters read as single pink specks; the camp's own flower
   clusters in the Level are unchanged. → **264 / 1,341,167**, and `low` 117 / 169,033.

The terrain's shadow casting (155 k) was measured too: with no terrain caster the capture changes
in 166 of 921,600 pixels, but a general rule (a heightfield whose steepest slope is below the key
light's elevation cannot shadow anything above it) needs the terrain kept apart in the Static
Batch merge; it is not needed for the limit and is left open. Tests: `grass_tile_culling_test.ts`,
`grass_alloc_test.ts`, `water_test.ts`, `template_smoke_frame_limits_test.ts`.

## 7. Long Frames (PERF-18)

### 7.1 Definition

A **Long Frame** is a worked Frame whose duration (from one Frame's start to the next's) is over
`LONG_FRAME_MS = 50` ms. `budgets.json` gains `limits.frame.longFrameMs: 50`; a test checks it
equals the core constant. Warm-up ends when `__toyart.state().ready` is true and
`__toyart.settle()` resolved.

### 7.2 Engine record (core + engine)

```ts
/** Why the engine thinks a Frame was long (M23 §7.2). */
export type LongFrameCause =
  /** One System took at least half the Frame. */
  | "system"
  /** Render CPU took at least half the Frame. */
  | "render"
  /** A Work Queue completed work in this Frame and neither of the above holds. */
  | "work"
  /** The engine's measured time is under half the Frame: GC, the browser or other scripts. */
  | "outside";

/** One Long Frame as the engine saw it (M23 §7.2). */
export interface LongFrame {
  /** The worked Frame counter. */
  readonly frame: number;
  /** `performance.now()` at the Frame's start, ms. */
  readonly startMs: number;
  readonly frameMs: number;
  readonly simulationMs: number;
  readonly renderCpuMs: number;
  /** The slowest System of the Frame, or null. */
  readonly topSystem: { readonly name: string; readonly ms: number } | null;
  /** Work Queues whose `completed()` advanced in this Frame. */
  readonly work: readonly string[];
  readonly cause: LongFrameCause;
}

/** The Long Frame threshold, ms. */
export const LONG_FRAME_MS = 50;
```

- `GameProfiler.longFrames(): readonly LongFrame[]`: the last `LONG_FRAME_RING = 64` Long Frames
  since profiling was enabled (copies; oldest first). Recording runs only while the profiler is
  enabled (`?profile=1`, `game.profiler.enable()`), into a preallocated ring (I4); the Work Queue
  counts are read once per Frame from the registry's existing counters.
- `__toyart.perf()` gains `longFrames: LongFrame[]` (same data).
- Implementation note (D): a Frame's duration runs to the next Frame's start, so the profiler
  judges a Frame at the next `beginFrame` (while `systemMs` and `phaseMs` still hold its numbers);
  `RingSimulationProfiler.beginFrame(lastFrame)` takes the worked Frame counter before the new
  Frame. The Frame after a disabled one is never judged against the gap. `topSystem` is the System
  with the most ms over the whole Frame (any phase). `work` lists the queues whose `completed()`
  grew between the two Frame starts (read once per profiled Frame into a Map keyed by queue; at
  most `LONG_FRAME_MAX_WORK = 16` names). The registry exposes its live list for that as
  `WorkQueuesSeams.liveQueues`, and the core `SimulationProfiler` gains `longFrames()`, which
  `GameProfiler.longFrames()` forwards. When none of the four causes holds (the engine measured at
  least half the Frame, spread over several Systems), the cause is `render` when render CPU is the
  larger part, else `system`.
- Implementation note (core review fix): a gap the loop leaves on purpose is not a Long Frame. The
  core `SimulationProfiler` gains `resetLongFrameClock()`: the Frame that ended last (or the one
  running) is not judged against the gap to the next Frame start. `Simulation.step()` calls it
  before and after its Frame, so a hand-driven Frame is never judged. The browser loop calls it
  when the page becomes visible again and before a Frame worked under the frame-rate reason `idle`
  or `still` (and the Frame after one), so an idle Edit Mode's one Frame per second does not fill
  the ring.

### 7.3 Attribution

The probe joins each Long Frame it measured with the browser's Long Animation Frame entries
(`PerformanceObserver` type `long-animation-frame`, where available) overlapping its time span,
keeping the top three scripts by duration (`sourceURL`, `sourceFunctionName`, `invoker`). The
reported attribution is, in order: `work:<queue>` when the engine cause is `work`;
`system:<name>`; `render` (with the Frame's largest render pass by draw calls); a LoAF script
outside the engine's Frame callback (`script:<function>`); else `gc-or-browser`.

- Implementation note (D): `work:<queue>` joins several queues with `,`; `system:<name>` needs the
  engine cause `system`. The Long Frame record has no per-Frame passes, so the largest render pass
  comes from the Render Pass Report of the probe's last poll. A script is "outside the engine's
  Frame callback" when it is not a `user-callback` whose `invoker` is a `FrameRequestCallback`; it
  is named by `sourceFunctionName`, else `invoker`, else `sourceURL`. Pure logic in
  `apps/sandbox/perf/long_frames.ts`, the in-page observer in `loaf_observer.ts`.

### 7.4 `probe:fps`

- New: after warm-up the probe records every Frame of its window and fails when any Frame is
  over `limits.frame.longFrameMs`, printing each Long Frame with its attribution (§7.3).
- `--mobile` measures a 60 s window by default (`--seconds` still overrides); desktop stays 10 s.
- The record gains `longFrames` (count, the attributed list) and `windowSeconds`.
- Pass rules otherwise unchanged (mobile: mean ≥ 29 fps, p95 ≤ 36 ms; desktop: mean ≥ 58 fps, p95
  ≤ 18.5 ms).
- Implementation note (D): the window starts right after `settle()` (the fixed 3 s warm-up delay is
  gone, §7.1). `probe_window.ts` polls the page every 4 s: `frameTimes()` keeps only 600 Frames,
  so the Frames are stitched by the growth of `state().frame`, and `perf().longFrames` (64) is
  collected and de-duplicated by Frame number. The record also carries `longAnimationFrames`
  (whether the browser reports them) and `missedFrames` (Frames the 600-Frame ring dropped between
  polls, 0 normally). `--ultra` records the Long Frames without failing (no pass mark).

### 7.5 Fixes

The fixes the baseline attribution calls for land in M23, each with a test of its own (a headless
test of the spreading or the allocation, never a timing test). Known before measuring: Impostor
bakes and Generation Pool results applied in one Frame (§9.3). Each fix is listed with its
attribution before and after on the milestone page.

### 7.6 Real phone

A manual pass on a real mid-range phone for each starter and the demo at `low`: 30 fps and no Long
Frame after warm-up, recorded with the device model, browser version and date. The Reference
Hardware phone class of `docs/performance.md` is unchanged unless the owner decides otherwise.

## 8. Load probe and load fixes (PERF-19)

### 8.1 `deno task probe:load`

```text
deno task probe:load [--url <game url>] [--level <name>]... [--throttle-mbit 20] [--quality high]
```

- Headed real GPU (`TOYART_E2E_CHANNEL`, default `chrome`), not in CI, like `probe:fps`.
- Without `--url` it builds the sandbox for automation and probes the four Look Target Levels;
  `--url` probes a running Game (a starter from `dotnet run`, or the demo) at its `--level`s (default
  its start Level).
- Per Level: a **cold** open in a fresh browser context with `?nocache=1` and the network
  throttled to `--throttle-mbit` (default `limits.load.throttleMbit`), then a filling open and a
  **warm** open in one shared context with the cache on; each records the
  `__toyart.generation.loadReport()` phases and `firstPlayableMs`.
- Verdict per Level: cold `firstPlayableMs ≤ limits.load.firstPlayableMs`, and warm generation
  total ≤ `limits.generation.warmCacheRatio` × cold. Records go to
  `apps/sandbox/perf/out/load-*.json`; failures print and the probe exits 1.
- Implementation note (E): "generation total" is measured as `look_load.e2e.ts` measures it: the
  report's `totalMs` without `warmUpMs`, plus the wall time of draining
  `__toyart.generation.whenIdle()` after the report (the deferred Texture Bakes and, since §8.2,
  Impostor bakes); `load_verdict.ts` holds the rule. The filling and warm opens use the same
  network throttle as the cold one (5 Mbit/s up, 40 ms latency, HTTP cache off, as
  `look_load.e2e.ts`), in a 1920 × 1080 desktop context. `--quality` (default `high`) sets the
  Quality of every open. A `--url` run without `--level` records its Level as `start`; records are
  `load-<level>-<yyyy-mm-dd>.json`.

### 8.2 Impostor misses after first playable

The Level warm-up keeps `impostors.loadCached()` (cache hits draw cards from the first playable
Frame) but no longer runs `bakePending()`: misses bake after the first playable Frame under the
shared bake budget (§9.3), like Texture Bake misses (M21 §9.1). Until its atlas exists a species
draws its meshes at every distance (no card), so nothing disappears. `loadReport().impostorsMs`
counts only cache lookups in the load; `look_load.e2e.ts` keeps its warm ratio check.

- Implementation note (E): the warm-up's `bakeImpostors` step is removed from `LevelWarmUpHost`,
  and `BackendImpostors.bakePending` is replaced by `startDeferred()`, which the backend's
  `prewarm()` calls next to `bakes.startDeferred()`. Like the Texture Bakes, the Impostor misses
  are held from a Level change (the `level` Resource's name, read only when a bake waits) until
  that call, and never bake during the hidden warm-up Frames. `ImpostorRenderer.bakePending()`
  stays as the drain of captures and of the `impostor-bakes` Work Queue (every view at once).
- Implementation note (E): so that the card pipeline still compiles inside the warm-up (I2,
  `pipelinesSinceWarmUp` 0) when every species missed, the hidden warm-up Frames lend a shared
  blank 1 × 1 atlas (`Species.warmUpAtlas`) to each drawn species without an atlas; its card
  draws there and the loan ends with the hidden Frames, so play draws the meshes until the real
  atlas is complete. Each play slice renders inside the recompile-guard exemption (the bake scene
  builds node graphs under its own lights, as the warm-up bake did in M21); on WebGPU the first
  slice of a species may still create its bake-scene pipelines synchronously (open for the
  `probe:fps --mobile` attribution, §7.5).

### 8.3 Warm-up split

The baseline (§0.1) shows the warm-up dominating a cold load. `GenerationLoadReport` gains three
optional fields, each part of `warmUpMs`:

```ts
interface GenerationLoadReport {
  // … M21 fields …
  /** Since M23 (§8.3): step 4, `scenePass.compileAsync`, ms. */
  readonly compileMs?: number;
  /** Since M23: step 5, the hidden warm-up Frames, ms. */
  readonly hiddenFramesMs?: number;
  /** Since M23: the presented Frame and the GPU idle wait, ms. */
  readonly presentMs?: number;
}
```

`probe:load` prints them. The fixes the split calls for (for example the step 4 compile starting
while bakes and figures still run, or pipelines the hidden Frames create synchronously compiled
through `compileAsync` first) land with their before and after numbers on the milestone page.
The M21 compile isolation (one scene pass compile at a time, `scene_compile_lock.ts`) and the held
scene draw stay. A fix that does not measurably shorten the cold load on the reference machine is
not merged.

- Implementation note (E): the split reaches the engine through the renderer: `runLevelWarmUp`
  times step 4, step 5 and the present (plus the GPU idle wait, so `presentMs` covers everything
  after the hidden Frames) and returns them with the pipeline count; `Renderer.prewarm()` and
  `RenderBackend.prewarm()` now resolve to `LevelWarmUpTimings | void` (a new exported type of
  `@toyart/render`; the engine reads it structurally as `GenerationWarmUpSplit`), and
  `GenerationLoadRecorder.warmedUp(load, ms, split?)` records it. The fields stay absent when a
  renderer reports no split (test doubles, headless). A Quality switch during the compile reports
  `hiddenFramesMs` 0. Stream E landed only the measurement; the compile-overlap fixes wait for
  the integrator's `probe:load` numbers.
- Implementation note (integration, PERF-03): a browser performance trace of a cold load showed
  where `presentMs` went: the hidden Frames create the pipelines `compileAsync` cannot reach with
  WebGPU's synchronous `createRenderPipeline`, and the GPU process compiled them one after another
  on its main thread (one flush of 1.4 s plus 0.6 s, each D3D12 pipeline 150–580 ms), while the
  `compileAsync` pipelines had compiled side by side on up to 15 worker threads. On WebGPU the
  warm-up now renders the hidden Frames once more before step 5 with every new render pipeline
  created through `createRenderPipelineAsync` (`async_pipelines.ts`: three 0.187's
  `Pipelines.updateForRender` is replaced on the instance by `getForRender(renderObject,
  promises)` for that window; a draw without a ready pipeline is skipped, `Pipelines.isReady`) and
  waits for them; step 5 and the present then find them built. `LevelWarmUpHost` gains
  `buildsPipelinesAsync()` and `prebuildHiddenFrames(frames)`; the pass counts in
  `hiddenFramesMs`, runs inside the exemption with frustum culling off only while it renders, and
  is skipped on WebGL2 (whose backend never marks an asynchronously linked program ready). The
  M21 compile isolation, the held scene draw and step 5's three hidden Frames stay (one Frame
  after the pass measured no faster); `pipelinesSinceWarmUp` stays 0. Before and after, medians
  of interleaved cold opens on the reference machine: `presentMs` 2.0–3.5 s → 64–81 ms,
  `hiddenFramesMs` +0.2–0.4 s, cold first playable 1.4–3.1 s shorter (milestone page, Load).
  Tried and not kept: starting the Rapier download when `start()` begins (the 20 Mbit/s link is
  already full then; Rapier ended at 1.9 s either way) and one hidden Frame after the pass.

## 9. Generation on low-end CPUs (PERF-22)

### 9.1 Mesh Detail

- `computeMeshDetail` MUST measure ≤ 4 ms for the 6,000-vertex case of `mesh_detail_bench.ts` on
  the reference machine, by exact optimisations first (allocation and bounds hoisting, integer
  voxel stepping, earlier exits); any change of the AO values is held to a mean AO error ≤ 0.023
  against the 256-ray reference (`mesh_detail_test.ts`, the threshold tightened from 0.04).
- If AO values change, the Generation Cache keys of generated meshes MUST change (the mesh
  detail version in the cache key is bumped), so no stale detail is read.
- `budgets.json` gains:

```json
"benchmarks": { "...": "baselines as before" },
"limits": {
  "benchmarks": {
    "referenceCalibrationMs": 0,
    "absoluteMs": { "packages/procgen/src/mesh/mesh_detail_bench.ts#computeMeshDetail": 4 }
  }
}
```

`referenceCalibrationMs` is the TS calibration bench's mean on the reference machine (VERIFIED,
written by the stream that measures it). `bench:check` converts a bench mean to reference ms as
`mean × referenceCalibrationMs / runCalibrationMean` and fails with TAE9717 when that is over its
`absoluteMs` limit in the run and its rerun, like the server's PERF-04 limits. The bench's name
states "budget 4 ms".

- Implementation note (Seed): a TS bench id is `<path>#<full bench name>` (`bench_results.ts`), so
  the key is
  `packages/procgen/src/mesh/mesh_detail_bench.ts#computeMeshDetail, 6 000 vertices in two parts (budget 4 ms)`
  (`MESH_DETAIL_BENCH_ID` in `tools/perf/budgets.ts`); the bench was renamed from "budget 5 ms".
  `budgets.ts` checks `limits.benchmarks.absoluteMs` as a record of any bench id to a
  non-negative number.
- Implementation note (Stream F): exact speed-ups, which change no value. The AO tracer moved to
  `mesh_ao.ts` (`AoTracer`). Its per-vertex call takes only integers and arrays, because V8 boxes a
  fractional argument of a call it does not inline. The march is written inline. The origin cell is
  read once per vertex, and a ground hit within reach ends the march. `rasterizePart` computes a
  row's base once, refills its `j / steps` table only when `steps` changes, sizes that table up
  front (its growth path deoptimised the OSR'd loop), and skips the bounds test for triangles inside
  the grid. `hypot3` (`hypot3.ts`) replaces `Math.hypot`: it returns bit-identical results without
  the builtin's per-call allocation (tested on 100,000 values).
- Implementation note (Stream F): the AO values changed. M21's strided Hammersley set put the first
  8 of its 16 rays at even indices, so the open probe only looked at half the hemisphere (φ < π).
  The ray set is now the two-dimensional Sobol sequence, centred in its cells, whose 2^k prefixes
  are stratified over the whole hemisphere. TUNED, and written into `mesh_detail.ts` /
  `mesh_ao.ts`: `rays` 16 → 12 and `PROBE_RAYS` 8 → 4. The Mesh Detail version
  (`MESH_DETAIL_VERSION`, `mesh_detail_version.ts`) is now 2. Every Generation Cache key carries it
  as `meshDetail@2` after the engine's major.minor, so bakes, figures and Impostors cached with
  version 1 values miss. Pinned mesh hashes in `mesh_detail_test.ts`, `toy_figure_generator_test.ts`
  and `nature_recipes_test.ts` were updated; the generators' versions are unchanged because the
  shapes are unchanged.
- Implementation note (Stream F): the 256-ray reference of the error test traces every ray, through
  the internal `traceMeshDetail(mesh, options, openProbe)`. With the open probe, the reference
  itself called a vertex open after its first 8 rays, and against it the M21 code measured 0.0289,
  not the 0.0209 of §0.1. Against the converged reference: M21 (16 rays) measures 0.0213, the
  shipped 12 Sobol rays with a probe of 4 measure 0.0197, and 8 Sobol rays measure 0.0214. The test
  asserts ≤ 0.023 and that 24 rays come closer.
- Implementation note (Stream F): measured on the development machine on 2026-12-11 with
  `deno bench --allow-read`, over four runs side by side: M21 code 4.9–5.1 ms, M23 code 3.4 ms. The
  exact speed-ups alone gave 4.0–4.4 ms, which was not a safe margin under 4 ms; the profile was AO
  ~59 %, voxelizing ~19 %, curvature ~13 %.
- Implementation note (Stream F): `referenceCalibrationMs` is 6.7 (VERIFIED). It is the median of
  seven `tools/perf/calibration_bench.ts` means on the development machine on 2026-12-11 (6.6–6.7 ms
  with the machine quiet; 7.2–9.2 ms while other jobs ran). A limit is checked only when the run and
  its rerun are both over. With `referenceCalibrationMs` 0, `bench:check` lists the unchecked
  limits through the TAE9719 warning (`toolchainErrors.missingBaseline`) and passes.

### 9.2 Generation Pool size

```ts
/** Worker count from the Capability Report (M23 §9.2). Pure. */
export function generationPoolSize(capabilities: {
  readonly hardwareConcurrency: number;
  readonly deviceMemoryGb: number | null;
}): number;
```

- `cores − 1` for up to 5 cores, `cores − 2` from 6, clamped to `1..MAX_GENERATION_WORKERS` (4);
  then at most 2 when `deviceMemoryGb ≤ 4` and 1 when `≤ 2`. A missing core count counts as 2.
- `@toyart/engine` passes it to the procgen Plugin when the Game set no `generationWorkers`;
  `defaultGenerationPoolSize()` stays for headless use and delegates with a null memory.
- Implementation note (Stream F): the procgen Plugin is created before `game.platform` exists, so
  `resolveProcgenOptions` reads `detectCapabilities(globalThis)` itself, as the Capability Report
  does. A Game with `devices: "none"` still gets 0 workers. The capabilities type is exported as
  `GenerationPoolCapabilities` from `@toyart/procgen`. A core count that is not finite or is below
  1 counts as missing.

### 9.3 One per-Frame bake budget

- `FrameBakeBudget` (render internal) holds `BAKE_FRAME_BUDGET_MS` (3, unchanged) per worked
  Frame: Texture Bakes and Impostor bakes after the first playable Frame both draw from it; a
  submit over the budget earns rest Frames (`bakeRestFrames`), whoever submitted it.
- An Impostor species bakes in slices of `IMPOSTOR_VIEWS_PER_FRAME = 8` (TUNED) of its 64 atlas
  views per Frame; the atlas is read back and cached once all views are done; a re-bake (Mood turn)
  keeps showing the old atlas until the new one is complete.
- Generation Pool results are applied in the existing slices (`GENERATION_APPLY_VERTICES`); the
  mobile proxy (4× CPU) shows no Long Frame attributed to `work:impostor-bakes`,
  `work:texture-bakes` or `work:generation` after the first playable Frame.
- Implementation note (E): `createVisualMembers` creates the one `FrameBakeBudget` and hands it to
  both factories (`VisualMemberContext.bakeBudget`); `visualMembersBeforeDraw` begins its Frame
  before the members run (also in the warm-up's hidden Frames and the held Frames of a loading
  Level, where no bake runs). A consumer submits while the Frame's spent time is under 3 ms; the
  Frame closes once it passes, and the Frame's total decides the rest Frames, which now count
  every worked Frame after the submit (the M21 runner counted only Frames in which a bake waited).
  `BakeRunner` and `ImpostorRenderer` keep a budget of their own when none is given (tests). An
  Impostor slice spends its CPU submit time, the first slice of a species including the source
  copies, bounds and atlas clear (`ImpostorBaker.begin`). A sliced bake draws into an atlas of its
  own and freezes its key light and source placement when it begins; an invalidated or dropped
  species cancels it (`impostor_bake_slices.ts`). `IMPOSTOR_VIEWS_PER_FRAME` lives in
  `impostor_baker.ts`.
- Implementation note (integration): with Stream A's Owner Batches a sliced bake begins from
  `OwnerBatches.speciesMeshes(species)` (one owner's meshes at the render-space origin, §4.2), so
  its `at` is the origin and the card offset is the bounds' centre; the owner list no longer holds
  meshes, so the warm-up lends the blank atlas to species with a drawn owner (`owner.drawn`).
- Implementation note (render fixes): a slice's copies share the species meshes' geometry and
  materials, and an owner change of the species invalidates those meshes. Freeing them removed the
  shared attributes and the index from the geometry object (not only the GPU buffers), so later
  slices drew nothing and the incomplete atlas was adopted and cached. A bake now holds its source
  meshes (`OwnerBatches.holdSpeciesMeshes`, released by `ImpostorBakeSlices` when the bake
  finishes, is cancelled or never begins): an invalidation meanwhile only forgets them, so the
  next bake builds anew, and they are freed when the bake lets go. The bake goes on with the meshes
  it began from (`impostor_bake_slices_test.ts`).

## 10. Errors

| Code    | Title                         | Where                     | Why / fix                                                                         |
| ------- | ----------------------------- | ------------------------- | --------------------------------------------------------------------------------- |
| TAE9733 | Starter over the frame budget | `template:smoke` step     | Names the case and its largest pass; reduce draws, never raise the limit (M23 I1) |
| TAE9734 | Long Frame after warm-up      | `probe:fps`               | Lists each Long Frame with its attribution (§7.3)                                 |
| TAE9735 | Load probe over budget        | `probe:load`              | Cold first playable or warm ratio over the Budget File's limit                    |
| TAE7966 | Invalid Impostor Variants     | procgen Recipe validation | `impostorVariants` outside 1–16 or without `"impostor": true`                     |

Each gets its `## TAEnnnn` entry in `docs/errors.md` and its catalog line (`errors_catalog_test`).

- Implementation note (Seed): the factories are `toolchainErrors.starterOverFrameBudget`
  (`{ template, testCase, drawCalls, limit, largestPass, largestPassDraws }`),
  `toolchainErrors.longFrameAfterWarmUp` (`{ app, frames }`, one attributed line per Long Frame),
  `toolchainErrors.loadProbeOverBudget` (`{ app, measure, value, limit, unit }`) and
  `procgenErrors.invalidImpostorVariants` (`{ name, problems }`).

## 11. Tests, CI, streams, ADRs, terms and doc updates

### 11.1 Exit criteria → tests

| Exit criterion (milestone page)                                 | Test                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Showcase Levels ≤ 300 draws at `high`, ≤ 120 at `low`           | `frame_budget.e2e.ts` (Look Targets, sandbox, demo), `template:smoke` `frame-budget` step |
| Glade exception removed                                         | `frame_budget_cases_test.ts` asserts `DRAW_CALL_EXCEPTIONS` is empty                      |
| Fading or hiding an owner adds no draw call or pipeline         | `owner_batches_test.ts`, `owner_batch_gpu_test.ts`                                        |
| Owner index survives move, despawn, species change              | `owner_index_test.ts`                                                                     |
| No outline hull in a shadow map                                 | `shadow_pass_outline_test.ts`; `frame_budget.e2e.ts` per case                             |
| Far cascade draws fewer casters than the near one on the glade  | `frame_budget.e2e.ts` (`lookGlade` `high`); `far_caster_filter_test.ts`                   |
| 30 fps at `low` with no Long Frame after warm-up (mobile proxy) | `probe:fps --mobile`, recorded; `long_frames_test.ts` (probe logic, stubbed)              |
| Long Frames attributed                                          | `long_frame_ring_test.ts` (core), `long_frame_attribution_test.ts` (probe)                |
| Real phone                                                      | manual record                                                                             |
| Cold first playable ≤ 5 s on a real GPU                         | `probe:load`, recorded; `load_verdict_test.ts`                                            |
| Warm generation ≤ 0.5 × cold                                    | `look_load.e2e.ts` (Look Targets), `probe:load` (starters, demo)                          |
| Shards under 8 minutes with the showcase Levels                 | M24's shard report, recorded                                                              |
| Eager growth under 80 kB                                        | `check:bundle`                                                                            |
| Mesh Detail ≤ 4 ms, AO error ≤ 0.023                            | `bench:check` absolute limit; `mesh_detail_test.ts`                                       |
| No bake or pool result Frame over 50 ms under 4× CPU            | `probe:fps --mobile` attribution, recorded; `frame_bake_budget_test.ts`                   |
| Settle waits for Room content                                   | `room_content_queue_test.ts`                                                              |
| M21 baselines unchanged; PERF-01, -02, -13, -14 pass            | `visual.e2e.ts`, `frame_budget.e2e.ts`, `memory.e2e.ts`, `perf:check`, `look_load.e2e.ts` |
| No steady-state allocation                                      | `test:alloc` cases: owner state writes and flush, far filter, decor cull, Long Frame ring |

### 11.2 CI changes

- `template` job: the `frame-budget` step runs inside `template:smoke --mode run`; the report
  directory's `frame-budget-*.json` uploads with the download report.
- `frame-budget-*` shards: the demo cases (shard weights from the first run).
- `bench` job: the absolute TS limit (§9.1).

### 11.3 Streams

| Stream | Scope (disjoint files)                                                                                                                          | Wave |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Seed   | core `LongFrame` types and constant, error codes and `errors.md`, CONTEXT.md terms, ADR 0142/0143 text, `budgets.json` keys, Quality field      | 0    |
| A      | Owner Batches, Owner Index, `ownerState` term, card batches per species, Impostor Variants, generated drawables hand-off, editor pick path (§4) | 1    |
| B      | Far cascade filter, caster radius, outline shadow test (§5)                                                                                     | 1    |
| C      | Decor Cells and CPU cull, Open World ring decor, starter content tuning (§6)                                                                    | 1    |
| D      | Long Frame ring and `game.profiler.longFrames()`, `__toyart.perf()`, `probe:fps` long-frame check and LoAF attribution (§7)                     | 1    |
| E      | `probe:load`, Impostor misses after first playable, `FrameBakeBudget`, Impostor view slices (§8, §9.3)                                          | 1    |
| F      | Mesh Detail speed, AO test, bench absolute limits, Generation Pool size (§9.1, §9.2)                                                            | 1    |
| G      | Workload: demo cases and demo `?level=`, `template:smoke` frame-budget step, `room-content` queue (§3)                                          | 1    |
| H      | Docs: guides, package READMEs, features.md, milestone page                                                                                      | 2    |

Overlaps resolved at integration: A and E both touch `impostor_renderer.ts` → A owns the per-Frame
owner loop, E owns `#bakeOne`, `bakePending` and the warm-up call; E rebases on A. A and B both
touch instance data (`toyartMaxInstanceScale`) → B adds the field in `instance_data.ts`, A writes it
for Owner Batches. A and C both touch `generated_drawables.ts` → A owns the Impostor hand-off, C the
decor split in `instanced_batches.ts` and `decor_cells.ts`.

### 11.4 ADRs

- 0142 Impostor owners share instanced Owner Batches per species, part and cell, with per-instance
  state and an Owner Index; Impostor Variants for derived seeds; card batches per species.
- 0143 The far shadow cascade skips casters under a Quality-scaled texel size through a
  render-object filter; outline hulls never cast.

### 11.5 Terms (`CONTEXT.md`)

- **Owner Batch**: one instanced draw of the near Impostor owners of one species, part and cell.
- **Impostor Variant**: one of a few fixed seeds an Impostor Recipe's derived placements share.
- **Decor Cell**: the 32 m bin a large decor placement is split into for CPU culling.
- **Long Frame**: a worked Frame over 50 ms after warm-up, with its attribution.

### 11.6 Doc updates

`docs/performance.md` (Long Frames and attribution, `probe:load`, starter frame budget, far cascade
culling), `docs/procedural-art.md` (Impostor Variants, Owner Batches), `packages/render/README.md`,
`packages/procgen/README.md`, `packages/core/README.md`, `docs/features.md` (PERF-01, PERF-03,
PERF-06, PERF-10, PERF-14 notes; PERF-15, -16, -18, -19, -22 status), the M23 milestone page,
`AGENTS.md`, `README.md`.

## 12. Deferred

- Per-pass GPU time (timestamp queries per pass): Long Frame attribution uses render CPU and the
  largest pass by draws instead.
- Instanced GPU skinning (PERF-12), unchanged.
- Low Detail Tiles (§6.4) unless the evidence calls for them.

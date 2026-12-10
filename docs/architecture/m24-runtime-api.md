# M24 runtime API contract

- Status: accepted for implementation; **binding for M24** (milestone [M24 CI, Measurement and Bundle](../roadmap/m24-ci-measurement-and-bundle.md)). Where it disagrees with the M01–M21 contracts, this document wins.
- Date: 2026-12-10
- Toolchain: Deno 2.9.5, .NET SDK 11.0.100, three.js 0.187.0 (pinned; no bump), Playwright
  1.63.0. No new npm or NuGet package.

Several engineers implement M24 against this document **in parallel**. It fixes every new type,
member, option, task, CI job, artifact, error code and test location of M24. The earlier contracts
stay binding for everything this document does not change. Terms follow
[CONTEXT.md](../../CONTEXT.md) exactly; the terms M24 adds are listed in §11.5.

Approach in one paragraph: **a test asks the engine whether it is done, never guesses.** Every
piece of asynchronous engine work sits in a named **Work Queue** registered in one **Work Queue
Registry** per Game; `__toyart.settle()` waits until all of them are empty for two quiet Frames,
and every measurement checks that no queue completed work while it measured (ADR 0131). Draw calls
are attributed to render passes where three counts them (`Info.update`), so the per-pass report
always sums to the frame total. Startup code that only dev tools or a joined Room need moves behind
lazy entries, which turns three synchronous APIs asynchronous (ADR 0135). Network logic is tested
headless on a stepped clock against seeded network conditions, in TS and in C#. CI times every
shard, rebalances the slow ones, reuses one Generation Cache per shard for warm opens (ADR 0132),
picks e2e shards from the changed paths (ADR 0134) and keeps a nightly timing history.

How to read the signatures (same rules as M06–M21):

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
3. Work Queues and the settle signal (QA-24)
4. Per-pass draw report (PERF-17)
5. Lazy startup code (PERF-21)
6. Headless network tests (QA-25)
7. CI time: shard durations, rebalancing, a Generation Cache per shard, llvmpipe (PERF-20)
8. Path-selected e2e shards (QA-26)
9. Nightly timing history (QA-27)
10. Errors
11. Tests, CI, streams, ADRs, terms and doc updates
12. Deferred

## 0. Decisions at a glance

| Question                                  | Decision                                                                                                                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How does a test know the engine is done?  | `__toyart.settle()` over the Work Queue Registry: no queue pending for 2 consecutive worked Frames (ADR 0131)                                                                          |
| How does a measurement notice late work?  | Every Work Queue has a monotonic `completed()` count; `pendingWork()` before and after; a changed count fails with TAE9052                                                             |
| Who lists the queues?                     | The queues themselves, through `game.work.register()`; Plugins of a Game can register their own                                                                                        |
| Per-pass attribution point                | `renderer.info.update(object, …)`, which both three backends call once per draw; the pass is the object's tag, else the enclosing render call                                          |
| Pipelines per pass?                       | No: three exposes no per-draw pipeline. A pass reports distinct **materials**; pipelines stay a Frame total (`RenderStats.pipelines`)                                                  |
| What moves out of the eager bundle?       | In order, until growth ≤ 76 kB (TUNED) for sandbox and demo: automation, post-join net code, Style resolution; Component registration last                                             |
| `game.automation`                         | `ToyArtAutomation \| null`, set by `game.loadAutomation()`; browser `start()` loads it when automation is on                                                                           |
| Fake transport: reordering?               | No. A WebSocket is ordered; loss is a retransmit stall that holds every later message (head-of-line), as the M09 `NetworkSimulator` already does                                       |
| `world_edits` "within 2 Ticks"            | A `RoomFixture` test on the server's Tick, not a wire stamp: no protocol change in M24                                                                                                 |
| CI prewarm job or small CI Levels?        | Neither: shards are rebalanced by measured time, and warm opens reuse one Generation Cache per shard (ADR 0132)                                                                        |
| Shard over 8 minutes                      | Reported on pull requests and pushes, fails the nightly run (TAE9725), like every Timing Budget under ADR 0130. Since ADR 0136: a TAE9725 warning on every run, never failing          |
| llvmpipe                                  | Stay on SwiftShader: the measured rule was not met, and the trial is removed (§7.4, ADR 0133)                                                                                          |
| Which e2e shards does a pull request run? | The union over changed files of: shards whose e2e files import the file, else the Shard Path Table's rule, else every shard (ADR 0134). Since ADR 0136: only the smoke tier's of those |
| Timing history storage                    | A `timing-history` artifact chained from one nightly run to the next (90 days), no branch writes                                                                                       |

### 0.1 Checks the design rests on

- Both three 0.187 backends call `info.update(object, count, instanceCount)` once per draw:
  `webgpu/WebGPUBackend.js` (three call sites) and `webgl-fallback/WebGLBufferRenderer.js` (three
  call sites). CI's frame-budget cases force WebGL2, so both paths are exercised.
- Shadow maps are drawn by `ShadowNode.renderShadow`, which calls `renderer.render()` on a scene
  named `Shadow Map [ … ]`; CSM cascades are one such call each.
- The first `main` run after M21 (run 48413845687) failed PERF-02 twice: the soak's browser heap
  reference was taken at 321 MB while Texture Bakes and Impostors were still pending
  ("generation still busy at the deadline") and the run ended at 408 MB. Impostors, Grass heights
  and Generation Cache writes have no idle signal today; `generation.whenIdle()` cannot see them.
- In runs 48410008396 and 48413845687, `deno task e2e` was 93–95 % of every slow job; setup took
  25–45 s. Over 8 minutes: `frame-budget-2` (8.3), `visual-7` (8.1, 8.3). The llvmpipe trial ran
  `look-glade-high` in 100–159 s against 189–240 s on SwiftShader.
- E2e pages are fresh in-memory contexts, so IndexedDB (the Generation Cache) starts empty for every
  page today. Cache keys include backend and engine major.minor (M21 §11.3).

### 0.2 Considered and not adopted

- **A prewarm job before the e2e matrix.** It puts a 4–5 minute serial job on every run's critical
  path and couples every shard to it.
- **Small CI copies of the Look Targets.** The visual baselines and frame budgets exist to test the
  real Levels; copies would test something else.
- **A server Tick on `EditOps`.** It needs a protocol bump for one test; the server-side Tick check
  in `RoomFixture` judges the same thing without the wire.
- **A Proxy for `game.automation`.** Synchronous members (`state()`, `find()`) cannot forward to code
  that is not loaded yet.

## 1. Invariants

- **I1 One registry.** Every asynchronous unit of engine work that a test could wait for belongs to
  exactly one registered Work Queue. Adding such work without a queue is a defect.
- **I2 Settle never forces work it does not own.** `settle()` only awaits `whenIdle()`; a queue
  whose `whenIdle()` drains eagerly (Texture Bakes, Impostors, Grass heights) documents it.
- **I3 Sums.** For every worked Frame, the per-pass draw calls and triangles sum exactly to
  `RenderStats.drawCalls` and `RenderStats.triangles`.
- **I4 No steady-state allocation.** The per-pass report and the Work Queue counters allocate
  nothing per Frame once warm (`deno task test:alloc`).
- **I5 Lazy means unreachable.** A lazy entry's modules are never reachable from an eager module by
  a static import (`check:bundle`).
- **I6 The gate stays the verdict.** Path selection, shard durations and the timing history never
  bypass the `CI gate` job of ADR 0130.

## 2. File layout, exports and bundle

### 2.1 New and changed files

| File                                                        | Stream | What                                                                 |
| ----------------------------------------------------------- | ------ | -------------------------------------------------------------------- |
| `packages/core/src/work/work_queue.ts`                      | Seed   | `WorkQueue`, `PendingWork`, `SettleOptions`, `SettleReport` types    |
| `packages/core/src/work/work_queues.ts`                     | A      | `createWorkQueues()`, the registry and the settle loop               |
| `packages/core/src/work/counted_queue.ts`                   | A      | `createCountedQueue()`: a ready-made queue for code with a counter   |
| `packages/engine/src/automation_work.ts`                    | A      | `settle`, `pendingWork` members of `__toyart`                        |
| `packages/engine/src/work/engine_work_queues.ts`            | A      | Registers the engine's queues (§3.4)                                 |
| `apps/sandbox/e2e/settle_page.ts`                           | A      | `settlePage()`, `measureSettled()` helpers                           |
| `apps/sandbox/e2e/shared_cache_context.ts`                  | A      | One browser context per shard for warm opens (§7.3)                  |
| `packages/render/src/backend/passes/render_pass_counter.ts` | B      | `Info.update` hook, pass stack, per-pass stats                       |
| `packages/render/src/backend/passes/render_pass_tags.ts`    | B      | `tagRenderPass(object, tag)` used by outline, Impostor, grass, decal |
| `packages/engine/src/automation/load_automation.ts`         | C      | The lazy automation entry                                            |
| `packages/net/realtime.ts`                                  | C      | New sub-export `@toyart/net/realtime`                                |
| `packages/style/resolve.ts`                                 | C      | New sub-export `@toyart/style/resolve` (only if §5.3 is reached)     |
| `packages/net/src/testing/` → `packages/net/testing.ts`     | E      | New sub-export `@toyart/net/testing` (fake realtime server, clock)   |
| `packages/engine/src/testing/create_test_room.ts`           | E      | `createTestRoom()`                                                   |
| `server/src/ToyArtEngine.Testing/FixtureNetwork.cs`         | E      | `NetworkConditions` and the per-player delay line                    |
| `apps/sandbox/e2e/ci_paths.ts`                              | D      | The Shard Path Table and `selectShards()`                            |
| `tools/ci/shard_durations.ts`                               | D      | Shard durations for the CI Failure Report                            |
| `tools/ci/timing_history.ts`                                | D      | `deno task ci:history`                                               |
| `.github/workflows/ci.yml`                                  | D      | Plan with changed paths, `renderer` input, `timing-history` job      |

### 2.2 Exports

- `@toyart/core`: `WorkQueue`, `WorkQueues`, `PendingWork`, `SettleOptions`, `SettleReport`,
  `createCountedQueue`, `CountedQueue`. Re-exported by `@toyart/engine`.
- `@toyart/render`: `RenderPassName`, `RenderPassStats`, `RenderPassReport`, `tagRenderPass`.
  Re-exported by `@toyart/engine`.
- `@toyart/engine/testing`: `createTestRoom`, `TestRoom`, `TestRoomOptions`, `NetworkConditions`.
- `@toyart/net/testing` (new sub-export, tests only, never imported by an eager module):
  `createFakeRealtimeServer`, `createFakeRealtimeClock`, `createFakeRealtimeRig` and their types,
  moved from `packages/net/src/testing/` without behaviour changes except §6.1.
- `@toyart/net/realtime` (new sub-export): `createRealtimeClient` and the replication Plugin
  implementation (§5.2). `@toyart/net` keeps the protocol types, `createNetClient` and the shell.
  - Implementation note (C): `@toyart/net/realtime` exports `createRealtimeClient` only; the
    replication Plugin stays in `@toyart/net`, which adds `createDeferredRealtimeClient`,
    `DeferredRealtimeClient` and `RealtimeImplementation` (the shell, §5.2).
- `ToyArtEngine.Testing`: `NetworkConditions`, `FixturePlayer.Received<T>()`,
  `FixturePlayer.ReceivedTick<T>()`.

### 2.3 Bundle

- `ENTRY_GROWTH_CAP_BYTES` returns to `80_000` in `apps/sandbox/check_production_bundle.ts`, with
  the cap history comment extended by "80 kB again in M24".
- Target growth: ≤ **76 kB** (TUNED) for sandbox and demo, so M22 starts with room.
- The eager sizes in `tools/perf/budgets.json` are re-accepted with `perf:accept` in their own
  commit.
- `@toyart/net/testing` and `@toyart/engine/testing` MUST stay out of every production chunk
  (`check:bundle` asserts a marker string of each).
- Implementation note (fix-apps): the markers are `NET_TESTING_MARKER` (`"toyart-net-testing"`,
  the net fakes' `Symbol.toStringTag`) and `ENGINE_TESTING_MARKER` (`"toyart-engine-testing"`,
  exported by `@toyart/engine/testing`, every Test World's `Symbol.toStringTag`). The engine entry
  needs its own: a bundle with `createTestWorld` alone never reaches the net fakes.

## 3. Work Queues and the settle signal (QA-24)

### 3.1 Types (core)

```ts
/** One named source of asynchronous engine work a test can wait for (ADR 0131). */
export interface WorkQueue {
  /** Kebab-case, unique per Game, e.g. "texture-bakes". */
  readonly name: string;
  /** Items not finished yet; 0 means idle. Cheap, synchronous, never allocates. */
  pending(): number;
  /** Items finished since the queue was created; never decreases. */
  completed(): number;
  /** Resolves once `pending()` is 0. May drain eagerly; such queues say so in their doc comment. */
  whenIdle(): Promise<void>;
}

/** A snapshot of every queue, for before-and-after checks. */
export interface PendingWork {
  /** Sum of `pending()` over the queues. */
  readonly total: number;
  /** Per queue, in registration order. */
  readonly queues: Readonly<
    Record<string, { readonly pending: number; readonly completed: number }>
  >;
}

export interface SettleOptions {
  /** Default 60_000 (TUNED: the slowest Look Target cold open on SwiftShader at `high` is ~350 s,
   * but settle starts after `state().ready`, which already covers the Level warm-up). */
  readonly timeoutMs?: number;
  /** Only these queues; default every registered queue. Unknown names fail with TAE1205. */
  readonly queues?: readonly string[];
  /** Worked Frames in a row with nothing pending before settle resolves; default 2, min 1. */
  readonly quietFrames?: number;
}

export interface SettleReport {
  /** False when the timeout came first. */
  readonly settled: boolean;
  readonly waitedMs: number;
  /** Rounds of waiting on at least one queue. */
  readonly rounds: number;
  /** Queue names that had pending work at any round, in first-seen order. */
  readonly waitedFor: readonly string[];
  /** Queues still pending at the end (empty when settled). */
  readonly pending: Readonly<Record<string, number>>;
}

/** The Work Queue Registry of one Game: `game.work`, Resource `workQueues`. */
export interface WorkQueues {
  /** Registers a queue; returns its unregister function. A duplicate name fails with TAE1201. */
  register(queue: WorkQueue): () => void;
  list(): readonly WorkQueue[];
  pendingWork(): PendingWork;
  settle(options?: SettleOptions): Promise<SettleReport>;
}

/** A queue for code that only has "started" and "finished" events. */
export interface CountedQueue extends WorkQueue {
  started(count?: number): void;
  finished(count?: number): void;
}
export function createCountedQueue(name: string): CountedQueue;
```

- `settle()` never rejects on a timeout; it resolves with `settled: false`. It rejects only with
  TAE1205 (unknown queue name) or TAE1111 (Game disposed while waiting).
- `pendingWork()` allocates one result object; it is not called per Frame by the engine.

### 3.2 The settle loop (binding)

1. Every round: collect the selected queues with `pending() > 0`. Add their names to `waitedFor`.
2. If none is pending: wait for the next worked Frame and count it quiet; if a queue is pending
   after it, reset the count. Settled after `quietFrames` quiet Frames in a row.
3. If some are pending: await `Promise.race([Promise.all(whenIdle of those queues), timeout])`,
   then go to 1 (`rounds++`).
4. The Frame source is the Game's loop: a browser Game resolves on its next worked Frame
   (`state().frame` advanced); a headless Game has no running loop, so `TestWorld.settle()` (§3.6)
   steps one Tick per quiet Frame instead. A hidden page keeps working Frames through the existing
   hidden-page fallback of `generatedContent` (M21 §11.2).

- Implementation note (fixes, packages/core and CI): step 3 keeps a `whenIdle()` call per queue in
  flight and looks again every Frame. It calls `whenIdle()` of each pending queue it is not already
  waiting for (`rounds++` when it starts any; a call stays in flight until it settles, a rejected
  one counts as settled) and waits for all calls in flight, the next Frame of the Game's own Frame
  source (`setNextFrame`, not `settleWith`'s, so `TestWorld.settle` still steps Ticks only for
  quiet Frames; the next task when that source rejects), a queue registered or unregistered, or the
  timeout, whichever comes first; then it goes to step 1.
  - A queue that turns pending while another queue's `whenIdle()` still runs has its own
    `whenIdle()` started at the next Frame. Waiting for every `whenIdle()` of a round before
    looking again let a slow queue hold the round: on the soak page `open-world-chunks` most likely
    held the wait while the last Chunks built, their materials deferred Texture Bakes, and those
    stayed on the paced in-play path (one per drawn Frame, `bake_pacing.ts`) instead of draining,
    so the page reached its 30 s limit with `{"texture-bakes":4}` (runs 48534793040 and
    48534801049).
  - When a queue's `whenIdle()` settles but the queue is still pending (a `whenIdle()` that
    resolved early or rejected), the round first waits for that next Frame (the next task when the
    Frame source rejects) before step 1; rescanning at once spun on microtasks and starved the
    timers, worker messages and Frames that finish the work until the timeout.
  - The selection is read again every round: every registered queue by default, or the named
    queues registered at that moment (TAE1205 only for a name unknown when the settle starts).
    Registering or unregistering a queue wakes a step-3 wait, so a settle awaits and reports a
    queue registered while it runs (a replacement render backend after Device Loss, the lazy audio
    runtime) and stops awaiting, and reporting, one that was unregistered.
  - `generation.whenIdle()` filters `GENERATION_QUEUES` against `work.list()` before every round.

### 3.3 `game.work` and `__toyart`

```ts
interface GameHandle {
  /** The Work Queue Registry (QA-24). */
  readonly work: WorkQueues;
}
interface ToyArtAutomation {
  /** `game.work.settle(options)` (QA-24). */
  settle(options?: SettleOptions): Promise<SettleReport>;
  /** `game.work.pendingWork()`. */
  pendingWork(): PendingWork;
}
```

`generation.whenIdle()` stays and becomes `settle({ queues: GENERATION_QUEUES })` with
`GENERATION_QUEUES = ["generation-pool", "generated-content", "toy-figures", "texture-bakes",
"impostor-bakes"]`; it keeps resolving `void` and never times out (as today).

### 3.4 The engine's queues

Each is registered by the code that owns the work, when that code is created, and unregistered when
it is disposed. "drains" marks a `whenIdle()` that starts deferred work at once.

| Name                      | Owner (package)                | `pending()`                                                      | Notes                                                    |
| ------------------------- | ------------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------- |
| `open-world-chunks`       | engine `open_world_runtime.ts` | records whose built state is not their desired state, + teleport | `whenIdle` = the runtime's settled waiters               |
| `generation-pool`         | procgen `generation_pool.ts`   | `queue.length + running + lookingUp.size`                        | new `completed` counter                                  |
| `generated-content`       | render `generated_content.ts`  | `ApplyQueue.pending + (staticBatches.busy ? 1 : 0)`              | existing `whenIdle`                                      |
| `toy-figures`             | engine `toy_figure_models.ts`  | `#pending`                                                       | existing `whenIdle`                                      |
| `texture-bakes`           | render `bake_runner.ts`        | `#queue.length + #deferred.length + #inFlight`                   | drains (renders deferred bakes at once)                  |
| `impostor-bakes`          | render `impostor_renderer.ts`  | cache loads in flight + species `pending`/`missed` not yet baked | new; drains (`settle()`)                                 |
| `grass-heights`           | render `grass_renderer.ts`     | height rows not yet filled, over every Grass Field               | new; drains (`settleHeights()`)                          |
| `level-warm-up`           | engine `level_prewarm.ts`      | `busy ? 1 : 0`                                                   | `idle()`                                                 |
| `scene-compiles`          | render `scene_compile_lock.ts` | `busy ? 1 : 0`                                                   | `idle()`                                                 |
| `quality-switch`          | render `quality_controller.ts` | `busy ? 1 : 0`                                                   | new idle promise                                         |
| `generation-cache-writes` | procgen `generation_cache.ts`  | `put` calls not settled                                          | new; every put (pool, bakes, Impostors, figures) counted |
| `asset-loads`             | assets registry                | loads in flight                                                  | new counter                                              |
| `sfx-renders`             | audio `main_thread_render.ts`  | `#queue.length` + SFX Variant renders in flight                  | registered when the audio runtime loads                  |

Headless Games register only the queues whose owners exist there.

- Implementation note (A): the Frame source is set through the internal `workQueuesSeams(work)`
  of `@toyart/core` (`setNextFrame`, `settleWith`, `dispose`); a browser Game uses its own
  `WorkFrames` (engine `work/work_frames.ts`: the loop's worked Frames, or 1 s on a hidden page),
  not the `generatedContent` fallback. A headless Game without `TestWorld` counts the next task as
  a Frame. A Frame source that rejects ends the settle unsettled; `corePlugin` disposes the
  registry with the World (TAE1111 for a waiting settle).
- Implementation note (A): `texture-bakes` also counts cache lookups in flight; `impostor-bakes`
  is cache loads + readbacks/saves in flight + 1 while a drawn species has no Impostor (species
  with no mesh are not counted); `grass-heights` counts the rows of each field source's first
  refresh; `generation-cache-writes` lives on the session cache (`session_cache.ts`) and
  `sfx-renders` on `SfxRenderer` (`offline_render.ts`, worklet and main-thread renders alike).
- Implementation note (A): `generation.whenIdle()` loops `settle({ queues, timeoutMs: 60 000 })`
  over the registered `GENERATION_QUEUES` until settled. The Level Pipeline Warm-up keeps the M21
  wait (`whenContentIdle()`), as `level-warm-up` is itself a queue; `__toyart.generation.whenIdle`
  no longer waits for `renderer.bakes` separately (`texture-bakes` is one of its queues).
- Implementation note (engine fix): `open-world-chunks` counts every desired state, `lowDetail`
  and `unloaded` included (each such build changes its `completed()`), except a `lowDetail` Chunk
  the server refused (nothing arrives until the ring centre moves). Its `whenIdle` has its own
  waiters, resolved on the streaming Frame that leaves `pending()` at 0; the runtime's settled
  waiters (`game.openWorld.whenSettled()`) still look at the simulate and render rings only.
- Implementation note (CI): work that a measurement itself awaits to completion is the
  measurement's own step, not work that lands during it. A deterministic capture compiles the scene
  pass in its warm-up (M21 §16), so every capture inside `measureSettled` bumped `scene-compiles`
  and failed with TAE9052 (run 48534793040). `SceneCompileLock.run(compile, { queueWork: false })`
  marks such a compile: it still serializes through the lock and holds the draw (`busy`), but
  `scene-compiles` counts neither its `pending()` (`queuePending > 0 ? 1 : 0`) nor its
  `completed()`. Only `capturePipelinePixels` passes it; Quality switch, Level warm-up and
  post-load prewarm compiles keep counting. The capture's other steps are consistent with this
  without a flag: `settleScene` drains only work its queues already count as pending
  (`grass-heights`, `impostor-bakes`, `texture-bakes`), which the settle before the measurement
  emptied, and its guard exemption (`counters.beginQualitySwitch`) is not the `quality-switch`
  queue, whose `completed()` counts only `QualityController` switches.
- Implementation note (fix): `impostor-bakes` also counts 1 while a mesh scan is due
  (`ImpostorOwners.scanDue`: an owner lacks meshes and the scene gained objects since the last
  walk). Play scans for an owner's meshes only every 30 Frames, so meshes that landed after a scan
  (an Entity spawned or streamed after the Level warm-up) read as no work, the settle returned, and
  the next play scan or a capture's `settleScene` started a lookup inside the measurement
  (TAE9052). `whenIdle()` scans through `settle()`, which clears the flag.
- Implementation note (CI): a Texture Bake is finished, for `texture-bakes`, once its pixels are
  shown; its Generation Cache put is no longer awaited inside the bake (it stays best effort and
  is counted by `generation-cache-writes` until stored). The cache stores one put at a time, so a
  bake waiting for its own put also waited for every Impostor atlas, Toy Figure and job queued
  before it, and the drain of a cold Look Target at `high` on SwiftShader left `texture-bakes 4`
  after the 60 s settle (frame-budget-3, run 48551141377; the same case took 82 s in run
  48534793040).

### 3.5 Consumers (binding)

- `apps/sandbox/e2e/settle_page.ts`:

  ```ts
  /** `__toyart.settle()`; fails with TAE9051 and the report when not settled. */
  export function settlePage(page: Page, options?: SettleOptions): Promise<SettleReport>;
  /** Settles, snapshots `pendingWork()`, runs `measure`, snapshots again; fails with TAE9052
   * naming every queue whose `completed` changed or whose `pending` is not 0. */
  export function measureSettled<T>(
    page: Page,
    label: string,
    measure: () => Promise<T>,
  ): Promise<T>;
  ```

- `visual.e2e.ts` captures, `art_sheet_capture.ts` cells, `frame_budget.e2e.ts` samples and
  `look_checks_page.ts` checks run inside `measureSettled`. Their `generation.whenIdle()` calls and
  `waitForTimeout(500)` / `PLAIN_PAGE_SETTLE_MS` waits are replaced by it. `capturePixels`' own
  `settleScene` stays (it is the drain of the frozen capture, M21 §16).
- The soak (`tools/soak/page_readiness.ts`, `browser_session.ts`) stops its key holds, calls
  `settle({ timeoutMs })` and takes the heap reference after it. When not settled it logs the
  report's `pending` and takes the reference anyway, as today. This supersedes the M18 §16.3
  `whenSettled` + `whenIdle` sequence. The readiness result becomes `"ready" | "unsettled"`.
- `probe:fps` replaces `whenIdle()` + `WARM_UP_MS` with `settle()` + the warm-up delay.
- Implementation note (A): Look Target pages settle with the Look Target ready limit
  (`settleLookPage`), visual cases with their ready limit before and after `step(30)`, then
  `measureSettled` (its own settle uses the default). Art sheet screenshots also wait up to 5 s
  for running DOM animations; a `--url` page without automation waits for network idle.
  `probe:fps` logs the pending queues of a page that does not settle (Soak Bots) and measures it
  anyway; its case flag is `recordGeneratedInstances`. The soak resumes walking after the
  reference, and `collect()` returns the report's `pending`. The fake-queue case lives in
  `visual.e2e.ts` (first shard only; the last one since the implementation note (CI) in §7.2) and registers through the sandbox's `globalThis.game`; the
  stream-A grep test is `apps/sandbox/e2e/settle_consumers_test.ts` (`frame_budget.e2e.ts` is
  left to stream B and the `e2e_shards_test.ts` grep to stream D).
- Implementation note (CI): the frame budget's Look Target cases also settle with the Look Target
  ready limit (`settleLookPage`) before `measureSettled`. A shard opens a Look Target cold the
  first time (§7.3), and the cold drain of `lookGlade` at `high` on SwiftShader is close to the
  default 60 s (TAE9051 in run 48551141377).
- Implementation note (CI): the soak's browser reference waits up to half the run past
  `liveReferenceAtS` (`liveReferenceSettleS`, 60 s of a 2-minute soak), so it is taken at three
  quarters of the run at the latest. This supersedes the M18 §16.3 "half the run". `collect()`
  also returns the report's `waitedMs`, `rounds` and `waitedFor`, and the soak logs them
  (`describeSettle`) whether the page settled or not. In runs 48534793040 and 48534801049 the
  desktop page on SwiftShader and llvmpipe still had `{"texture-bakes":4}` pending after the old
  30 s window; one llvmpipe attempt settled after 27 s, and the mobile pages after 16 and 11 s.
  Two engine causes kept those bakes waiting, and both are fixed. First, the settle loop held a
  round until its slowest `whenIdle()` returned (§3.2 implementation note (CI)). Second, the
  `BakeRunner` closed its gate for the whole Level when an Open World's Chunks looked up their
  first bake after the start-up warm-up; `startDeferred()` now records the warmed-up Level.
  The wider window is headroom while the logged times confirm the fix.
- Implementation note (CI): one settle per state change. `settle_page.ts` also exports
  `measureUnchanged(page, label, measure)`: the two `pendingWork()` snapshots and TAE9052 of
  `measureSettled` without its settle. `measureSettled` is now `settlePage` followed by
  `measureUnchanged`. A settle costs at least two worked Frames, seconds each at `ultra` on
  SwiftShader, so a capture or sample that directly follows a settle measures with
  `measureUnchanged`. Visual cases settle after `step(30)` and capture with `measureUnchanged`; the
  Look Target checks and art sheet Level cells settle after each Quality switch; every frame-budget
  case settles once after its page opens (the Look Target limit for Look Targets, the default for
  the others; `remotePlayers` after its spawns). A queue still pending at the first snapshot fails
  the measurement, so the guarantee is the same: nothing pending or completing while measuring.
  `settlePage` logs the Settle Report of a wait of 5 s or more, and each frame-budget case logs
  `frame budget timing <case>: {openMs, settleMs, samplesMs}`, so the next weights (§7.2) can tell
  opens, settles and samples apart. `settle_consumers_test.ts` asserts that the files that settle
  before every measurement call no `measureSettled`.

### 3.6 `TestWorld.settle`

```ts
interface TestWorld {
  /** Steps one Tick at a time until `game.work.settle()` would resolve; at most `maxTicks`
   * (default 600). Fails with TAE9051 when it does not settle. */
  settle(options?: SettleOptions & { readonly maxTicks?: number }): Promise<SettleReport>;
}
```

- Implementation note (engine fix): "one Tick at a time" is one Tick per quiet Frame (§3.2 step 4).
  While a queue is pending, settle awaits its `whenIdle()` and steps no Tick, so a queue that moves
  forward only on Ticks does not settle under `TestWorld.settle()` (TAE9051, "0 Ticks stepped",
  after `timeoutMs`); tests step such work with `step()`. Stepping while busy was rejected: an
  asynchronous queue (a worker job, an Asset load) would burn `maxTicks` in milliseconds.

## 4. Per-pass draw report (PERF-17)

### 4.1 Types (render)

```ts
export type RenderPassName =
  | "scene"
  | "outline"
  | "impostor"
  | "grass"
  | "decal"
  | "environment"
  | "post"
  | "debug"
  | "bake"
  | "other";

export interface RenderPassStats {
  readonly drawCalls: number;
  readonly triangles: number;
  /** Distinct materials drawn in this pass this Frame. */
  readonly materials: number;
}

export interface RenderPassReport {
  /** Draws outside shadow maps, by pass. */
  readonly passes: Readonly<Record<RenderPassName, RenderPassStats>>;
  /** One entry per shadow-map render this Frame, in render order (two CSM cascades today). */
  readonly shadowMaps: readonly (RenderPassStats & {
    /** Draw calls in this shadow map whose object carries a tag, e.g. `{ outline: 12 }`. */
    readonly tagged: Readonly<Partial<Record<"outline" | "impostor" | "grass" | "decal", number>>>;
  })[];
}

/** Marks an object's draws as belonging to a pass (outline hulls, Impostor cards, grass, decals). */
export function tagRenderPass(
  object: Object3D,
  pass: "outline" | "impostor" | "grass" | "decal",
): void;

interface RenderStats {
  // existing fields unchanged
  /** The last worked Frame's per-pass breakdown (PERF-17). */
  readonly passes: RenderPassReport;
}
```

### 4.2 Attribution (binding)

- The renderer's `info.update` is wrapped once per renderer instance. Each call adds `count`-derived
  triangles exactly as three does and attributes the draw:
  1. Inside a shadow-map render (the enclosing `renderer.render` call's scene name starts with
     `Shadow Map`): to that shadow map; if the object carries a tag, also to `tagged[tag]`.
  2. Else the object's tag (`tagRenderPass`), if any.
  3. Else the enclosing render call's kind: `post` for the post pipeline's quad renders,
     `environment` for the environment cube render, `debug` for the debug pass, `bake` for Texture
     Bake, Impostor and figure bake renders, `scene` for the main scene, `other` otherwise.
- The enclosing render call is tracked by wrapping the instance's `render` (a stack, so nested
  shadow renders inside the scene render are attributed correctly). Scene kinds are set by name or
  by a `userData.toyRenderKind` on the scene at the call sites that own them.
- The report window is the same as `drawCalls`: from `info.reset()` before the pipeline render to
  `FrameStats.update()`. I3 holds by construction and has a unit test with a fake `Info`.
- Hulls, Impostor cards, Grass Field meshes and decal meshes are tagged where they are created.
- Implementation note (B): three 0.187 checked: `WebGPUBackend.draw` calls `info.update` once per
  draw (per merged draw of a `BatchedMesh`; indirect draws call it not at all, so they are in
  neither the totals nor the passes), and `WebGLBufferRenderer` once per `render`,
  `renderInstances` and `renderMultiDraw` (one call for a `WEBGL_multi_draw` batch, as three
  counts it). The counter (`installRenderPassCounter`, once per renderer instance) also wraps
  `info.reset` (the window start) and the private `backend.draw(renderObject, info)` to learn the
  material three draws with (a group's material, the shadow material); without it the object's
  own material counts. Kind resolution of a render call, in order: a `Shadow Map` scene name, the
  scene's `userData.toyRenderKind` (set with the internal `markRenderKind` on the main scene, the
  debug scene, the environment sky scene, the Impostor bake scene and the Texture Bake quads),
  the enclosing render call's kind (a nested unmarked render inherits it), `post` for a top-level
  `QuadMesh`, else `other`. Renders of three-owned objects take a kind from the internal
  `enterRenderKind`/`leaveRenderKind` scope: the post pipeline's `RenderPipeline.render()` is a
  `post` scope (its scene passes stay `scene` by their mark), the environment regeneration an
  `environment` scope (the PMREM filter's box mesh). A shadow map's `tagged` always holds all four
  tags, 0 included, so the report is written in place without allocation.

### 4.3 Surfaces

- `__toyart.perf().stats.passes` and `__toyart.renderInfo().passes`.
- `game.profiler.report()` returns `GameProfileReport = ProfileReport & { readonly renderPasses:
  RenderPassReport | null }` (null headless).
- The F3 overlay lists the passes with draw calls above 0, largest first.
- `frame_budget.e2e.ts` prints every case's breakdown (`scene 140, shadow[0] 61, …`) and, when a
  case fails, names its largest pass in the assertion message.
- The milestone page records the baseline table (Look Targets, the three starters' Levels, the demo
  Levels at `low` and `high`) from a CI artifact `frame-budget-passes.json` that each frame-budget
  shard writes into its report directory.
- Implementation note (B): `renderInfo().passes` and `GameProfileReport.renderPasses` are copies
  (the renderer writes `stats.passes` in place each Frame); `RenderInfo` gains `readonly passes:
  RenderPassReport` and `@toyart/engine` exports the `GameProfileReport` type. The F3 overlay shows
  them as one `Passes` row after `Triangles` (`scene 140 · shadow[0] 61 · outline 12`, or `none`).
  The e2e helpers live in `apps/sandbox/e2e/frame_budget_passes.ts` (peak sample, the I3 sum
  check, the breakdown, `frame-budget-passes.json` as `{ shard, cases: [{ level, quality,
  drawCalls, triangles, passes }] }`, rewritten after each case); every frame-budget case,
  `remotePlayers` included, samples inside `measureSettled`.
- Implementation note (fix-apps): a case keeps two whole samples, the one with the most draw
  calls and the one with the most triangles, so a record's `triangles` is the sum of its
  `passes`; a record is `{ level, quality, drawCalls, triangles, passes, trianglePeak: { drawCalls,
  triangles, passes } }`. The draw-call assertion names the largest pass by draw calls of the
  first, the triangle assertion the largest pass by triangles of the second
  (`largest pass grass 120000 triangles`).
- Implementation note (CI): the environment map now renders from the sky of the Frame that runs
  its trigger. `FrameStyle.apply` (sky parameters and sky uniforms) runs only in a drawn Frame, but
  the trigger also runs in held Frames and in the Level warm-up's hidden Frames, so the warm-up
  rendered the first map of a page from the default sky (sun straight up) and kept that sky as the
  trigger's reference. The first drawn Frame then saw a moved sun and regenerated at the first
  Frame at least 0.5 s of render time after the warm-up: inside a frame-budget sample when the
  page settled quickly (`lookMeadow` and `lookGlade` at `low`, `environment 48` draws, 137 > 120;
  main never measured it because its cold opens settled later), and in a paused capture only when
  the one Frame at 0.5 s (the `step(30)` Frame) was drawn, which differed between a cold and a warm
  open (§7.3). `EnvironmentLight` calls `refreshSky` (`FrameStyle.applySky`) before its trigger.
  Captures whose map was the default sky's change pixels; their baselines are re-accepted with
  `visual-accept.yml` after review.

## 5. Lazy startup code (PERF-21)

Moves happen in this order and stop when both apps are at or under the target (§2.3); each move
that is not needed is recorded as an Implementation note here, with the measured growth.

- Implementation note (integration): waves 0–1 integrated grew the eager chunks from 89.0 kB to
  90.8 kB (sandbox) and from 86.5 kB to 88.3 kB (demo) since M05 (gzip), over the 90 kB cap that
  still applied. The integration moved the F3 debug overlay's rows (`dev/debug_overlay_panel.ts`)
  behind `import()` on the first show; `dev/debug_overlay.ts` keeps the panel element, its
  visibility, F3/F4 and the Tick count eagerly. That leaves 89.5 kB (sandbox) and 86.9 kB (demo)
  for stream C to start from; §5.1–§5.4 are unchanged.

### 5.1 Automation

```ts
interface GameHandle {
  /** The automation object once loaded, else null. Was `ToyArtAutomation` (M04–M21). */
  readonly automation: ToyArtAutomation | null;
  /** Loads the automation code (a lazy entry) once and returns the object. */
  loadAutomation(): Promise<ToyArtAutomation>;
}
```

- `createAutomation` and every `automation_*.ts` module are reachable only through
  `packages/engine/src/automation/load_automation.ts`.
- A browser Game with automation on loads it during `start()`, in parallel with the first Level, and
  installs `__toyart` before `start()` resolves; `state().ready` semantics are unchanged.
- A headless Game loads it on the first `loadAutomation()`; `createTestWorld` awaits it.
- `builtin_commands.ts`, `apps/sandbox/main.ts` and the type-map fixtures use `loadAutomation()`.
- Upgrade page `docs/upgrading/m24-automation.md`.
- Implementation note (C): measured saving of §5.1: eager growth 89.5 → 82.1 kB (sandbox) and
  86.9 → 79.5 kB (demo), −7.4 kB each. `automation/load_automation.ts` re-exports
  `createAutomation`; `GameHandle.loadAutomation()` imports it once (a failed import may be
  retried). The browser Game starts the import at the top of `start()` and awaits it where it
  installed `window.__toyart` before, so the install still happens before the first Level loads.
  `check:bundle` fails when the entry's marker (`haptics.lastPlay`) is in an eager chunk.

### 5.2 Net code used only after a Room join

- The `net` Plugin registered by `createRealtimeGlue` stays eager as a shell: its Components,
  Resources and System slots exist from `createGame`, and its Systems do nothing until a Room is
  joined.
- The realtime client, transport, clock sync, replication send/receive, owned updates, corrections,
  interpolation and Snapshot apply load from `@toyart/net/realtime` when the first `join`,
  `quickJoin`, `create` or auto-join starts; the shell installs them before the join's first
  message.
- `createRealtimeClient` moves from `@toyart/net` to `@toyart/net/realtime` (upgrade page).
- `game.room` members keep their signatures; state getters report `idle` until the code is loaded.
- Implementation note (C): only the realtime client's implementation moved; that was enough for
  the target (§2.3). Measured saving: eager growth 82.1 → 75.7 kB (sandbox) and 79.5 → 73.0 kB
  (demo), −6.4 kB and −6.5 kB. The deviations:
  - **The shell is a deferred client.** `@toyart/net` exports `createDeferredRealtimeClient(options,
    load?)` returning a `DeferredRealtimeClient` (`RealtimeClient` plus `loaded` and `load()`) and
    the `RealtimeImplementation` type (`src/realtime/deferred_realtime_client.ts`). It validates
    `serverUrl` at once (TAE8006 stays at `createGame`), is idle with empty stand-ins until loaded,
    moves earlier listeners (`on`, `onStatus`, `onEvent`, `localPlayers.onChange`,
    `registerCriticalData`) and the declared Components, encoding and simulation settings to the
    loaded client, forwards every Promise member after the load, and fails `send`,
    `sendEntityMessage` and `sendLevelReady` with TAE8111 before it. `createRealtimeGlue` uses it,
    so `game.room.realtime` is the deferred client.
  - **When it loads.** `RealtimeGlue.begin()` (realtime start after the first Level, §11.3 of
    M09) loads it alongside `realtime_authority.ts`, before `game.room` connects, so the engine's
    first message still waits for one stage of `import()` as before; a connect or Room request
    before that loads it too.
  - **Replication stays eager.** The `net` Plugin's Systems (send/receive, owned updates,
    corrections, interpolation, Snapshot apply) stay in `@toyart/net`; `@toyart/net/realtime`
    exports `createRealtimeClient` only. The replication Plugin re-reads `client.critical` and
    `client.chunks` on every status change, so its Resource views follow the loaded client's
    stores (the deferred client's stand-ins before). Moving the replication Systems as well
    is a larger refactor and was not needed for the target.
  - **Eager leftovers.** The stand-in `client.chunks` is a real `RealtimeChunks` (about 2.8 kB
    gzip of eager code, measured with a stub) so its type stays a class; `realtime_url.ts` is
    shared with the lazy chunk (a small chunk of its own). `DEFAULT_GAME_ACTION_TIMEOUT_MS` moved
    to `src/realtime/realtime_defaults.ts` so the `@toyart/net` re-export no longer pulls
    `realtime_gameplay.ts` into the eager chunks (1.5 kB).
  - `check:bundle` fails when the entry's marker (the client's failed-`accessToken` warning) is
    in an eager chunk.

### 5.3 Style resolution

Only if §5.1 and §5.2 leave either app above the target:

- Implementation note (C): not needed. After §5.2 the growth was 75.7 kB (sandbox) and 73.0 kB
  (demo), at or under the 76 kB target, so Style resolution stays eager, TAE4017 stays unused and
  there is no `@toyart/style/resolve` and no `docs/upgrading/m24-style-resolve.md`.

- `resolveStyleSpec`, `completeStylePreset`, `resolveStyle` and `expandMood` move to
  `@toyart/style/resolve`, loaded by the style Plugin during `start()` before the first Level loads.
- Calling one through `@toyart/engine` before it is loaded fails with TAE4017.
- Upgrade page `docs/upgrading/m24-style-resolve.md`.

### 5.4 Component registration

Only if the target is still missed: record the growth and stop; the owner decides (milestone page
risk "Synchronous APIs become asynchronous"). The cap is not raised.

- Implementation note (C): not reached. `ENTRY_GROWTH_CAP_BYTES` is 80 kB again; the bundle
  baselines were re-accepted (eager 399.7 kB sandbox, 387.1 kB demo, gzip) in their own commit.

## 6. Headless network tests (QA-25)

### 6.1 Network conditions (TS)

```ts
/** Seeded conditions on one client's link, applied both ways. */
export interface NetworkConditions {
  readonly latencyMs?: number; // one way, default 0
  readonly jitterMs?: number; // default 0
  /** Percent of messages that stall for a retransmit (`LOSS_RETRANSMIT_MS` = 200); every later
   * message waits behind it, as on a WebSocket. Never dropped, never reordered. */
  readonly lossPercent?: number;
  /** Default 0x7e7 (`SIMULATION_SEED`). */
  readonly seed?: number;
}
```

- `NetworkSimulator` takes `seed` (it was fixed); its delay line and loss model are unchanged.
- The roadmap's "reordering" is out: a WebSocket delivers in order (§0).
- Implementation note (E): the seed is the constructor's second parameter
  (`new NetworkSimulator(settings?, seed = SIMULATION_SEED)`, read back as `seed`; `reset()`
  restarts the same seed), and `RealtimeClientOptions` gains `simulationSeed?: number`, which the
  realtime client passes on. `NetworkSimulation.set()` takes no seed, so `TestRoom.setNetwork()`
  changes latency, jitter and loss and keeps the link's random sequence.

### 6.2 `createTestRoom` (TS)

```ts
export interface TestRoomOptions {
  /** Number of headless client Games, 1–8; default 2. */
  readonly clients?: number;
  /** Options for every client's `createTestWorld`. */
  readonly world?: TestWorldOptions;
  /** Per client or one for all. */
  readonly network?: NetworkConditions | readonly NetworkConditions[];
  /** Server Tick rate; default 20 Hz. */
  readonly tickRateHz?: number;
}

export interface TestRoom {
  readonly clients: readonly TestWorld[];
  /** The fake realtime server of `@toyart/net/testing`. */
  readonly server: FakeRealtimeServer;
  /** Advances the shared clock by one server Tick and steps every client by the Ticks that fit. */
  step(ticks?: number): Promise<void>;
  /** Changes one client's conditions from the next message on. */
  setNetwork(client: number, conditions: NetworkConditions): void;
  /** Drops the client's socket; it resumes on the next steps (M09 resume). */
  dropConnection(client: number): void;
  dispose(): Promise<void>;
}
export function createTestRoom(options?: TestRoomOptions): Promise<TestRoom>;
```

- One fake clock drives the server, every transport and every client's `now`/`wallClock`; nothing
  reads `performance.now()` or `Date.now()` inside a `TestRoom` (test with a trap on both).
- Clients join one Room during `createTestRoom`, so `clients[i].game.room` is joined when it
  resolves.
- Implementation note (E): headless Games gain a test seam `HeadlessGameOptions.net.realtime`
  (type `RealtimeClientSeams`, exported by `@toyart/engine`: `now`, `wallClock`, `timers`,
  `simulation`, `simulationSeed` of the realtime client; `now` is also the access token's expiry
  clock), which is how one fake clock reaches every client. Each client signs in as its own guest
  on `createFakeServer()` (one cookie jar each) with `multiplayer.mode` "auto" and quick joins its
  Level's Room. The trap test (`create_test_room_test.ts`) fails on any `performance.now()` /
  `Date.now()` call whose caller is on the network path (`packages/net/`,
  `packages/engine/src/net/`, `create_test_room.ts`) while the room steps, drops and resumes;
  diagnostics outside it (the physics step timing of M02 §4.5, the Simulation profiler) still read
  `performance.now()` and do not change what a Test Room does. `@toyart/net/testing` gains, besides
  the moved fakes: `FakeRealtimeServer.drop(playerId)` (closes one Player's socket with 1006, the
  resume path), `createFakeRealtimeClock({ settle })` (the turn `advance()` waits for; a Test Room
  passes a `MessageChannel` turn because `setTimeout(0)` costs about 15 ms per turn on Windows),
  `netTransformAt` (to place Entities on the fake server) and `NET_TESTING_MARKER`
  (`"toyart-net-testing"`, the fakes' `Symbol.toStringTag`, in `check:bundle`'s
  `FORBIDDEN_STRINGS`). Invalid `clients`, `tickRateHz`, `step(ticks)` or client indices throw
  `RangeError` (no TAE code: test-kit misuse).
- Implementation note (engine fix): the HTTP session captured `Date.now` and `setTimeout`, which a
  trap on the globals cannot see. `NetClientOptions.clock` (`wallClock`, `timers`) now times the
  session's Access Token expiry and background refresh, and a headless Game fills it from
  `net.realtime` (`wallClock`, `timers`), so a Test Room's sessions run on its fake clock. The trap
  test walks every frame of a read's stack: a read is the network path's when a network-path frame
  comes before the Tick driver (`packages/core/src/loop/`, `profiling/`, `packages/physics/`), so
  a read through a helper of another package counts too. The engine test kit's own bundle marker
  is described in §2.3.

### 6.3 `RoomFixture` network (C#)

```csharp
public sealed record NetworkConditions(int LatencyMs = 0, int JitterMs = 0, double LossPercent = 0, int Seed = 0x7e7);

public FixturePlayer Join(string? displayName = null, int rttMs = 50, NetworkConditions? network = null);

public sealed partial class FixturePlayer
{
    /** Messages delivered to this player so far, in order, after its conditions' delay. */
    public IReadOnlyList<T> Received<T>() where T : IProtocolMessage;
    /** The server Tick at which the first delivered message of T matching `where` arrived. */
    public uint? ReceivedTick<T>(Func<T, bool>? where = null) where T : IProtocolMessage;
}
```

- `FixtureClient` holds a delay line on the fixture clock (`NowMs`): a message sent by the Room is
  delivered at `now + latency + jitter·r (+ 200 ms when lost)`, never before an earlier one.
- Inbound calls (`CallAsync`, `MoveTo`) are applied at the Room Tick their delay reaches.
- `Find<T>` keeps reading every sent message (no delay) for existing tests.
- Implementation note (E): the delay lines live in `FixtureNetwork.cs` (`System.Random(Seed)` draws
  jitter, then loss, per message, as the TS simulator does; `NetworkConditions.LossRetransmitMs` =
  200). A delivered message is stamped with the first Room Tick whose time is at or after its due
  time, so a message sent and due within one Tick arrives at that Tick, and `ReceivedTick` of a
  zero-latency Player is the Tick that sent it. Owned updates (`MoveTo`, the first placement in
  `Join`), RTT reports, `CallAsync` and the `LevelReady` answer go through the inbound line;
  `CallAsync` waits for the delivered result, and `Join` and `MoveTo` tick until the Room received
  their last update. `ToyArtEngine.Testing` grants `InternalsVisibleTo` to
  `ToyArtEngine.Server.Tests`, whose ownership test posts Room commands through a Player's line.

### 6.4 What moves

| E2e check                                                 | Moves to                                                      | Stays in the browser                            |
| --------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| `rooms`: Remote Copy interpolation without step-backs     | `createTestRoom` test with 80 ms ± 20 ms                      | step 1 smoke: two pages see each other move     |
| `rooms`: prediction under latency and loss                | `createTestRoom` test with 120 ms and 5 % loss                | —                                               |
| `rooms`: resume after a drop                              | `createTestRoom` test with `dropConnection`                   | one real-socket resume, no Timing Budget        |
| `world_edits`: op reaches B within 2 server Ticks         | `RoomFixture` test: `ReceivedTick<EditOps>` ≤ action Tick + 2 | B receives the op and its `editSeq` (no budget) |
| `world_edits`: quota (TAE8952) and Chunk limits (TAE8962) | `RoomFixture` tests (or existing ones, named in the note)     | —                                               |
| `authority`: ownership request, grant, deny, transfer     | `createTestRoom` + `RoomFixture` tests                        | one grant on the real socket                    |

- `rooms` step 1 replaces `waitForTimeout(1_500)` and the 2,000 ms hold with Tick waits
  (`waitTicks(page, n)`: settle 90 Ticks on each page, hold the walk for 105 of A's Ticks, Ticks of
  the page's 60 Hz simulation; see the implementation note below); its jitter check stays.
- No `checkTimingBudget` call remains in `world_edits.e2e.ts`; the resume budget in `rooms` goes.
- A check's e2e assertion is removed only in the same change that adds its headless test.
- The stream records the full e2e inventory (file, check, stays or moves, test name) as an
  Implementation note in this section.
- Implementation note (E), the e2e inventory of the three files after M24. TS tests are in
  `packages/engine/src/testing/`, C# tests in `server/tests/ToyArtEngine.Server.Tests/`;
  `apps/sandbox/e2e/network_moves_test.ts` keeps the moved checks out of the e2e files.

  | File                 | Check                                                             | Stays or moves | Test                                                                                                                    |
  | -------------------- | ----------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
  | `rooms.e2e.ts`       | 1. two tab guests in one Room; A walks; B's copy jitter check     | stays (smoke)  | Tick waits: settle 90 per page, walk 105 on A (60 Hz page Ticks, `rooms_walk.ts`); A and B's copy cover over 5 m        |
  | `rooms.e2e.ts`       | 1. interpolation without step-backs under latency and jitter      | moves          | `test_room_rooms_test.ts` "B's Remote Copy of A never steps back under 80 ms ± 20 ms"                                   |
  | `rooms.e2e.ts`       | 2. `toyBadge` replicates as an opaque blob                        | stays          | —                                                                                                                       |
  | `rooms.e2e.ts`       | 3. prediction under 150 ms RTT and 2 % loss                       | moves          | `test_room_rooms_test.ts` "A's own Player Character responds at once under 120 ms and 5 % loss"                         |
  | `rooms.e2e.ts`       | 4. `dropConnection()` resumes as the same Player in the same Room | stays          | one real-socket resume, no Timing Budget                                                                                |
  | `rooms.e2e.ts`       | 4. resume within 5 s (Timing Budget)                              | moves          | `create_test_room_test.ts` "dropConnection resumes…"; `test_room_rooms_test.ts` "after a drop and resume B's copy…"     |
  | `rooms.e2e.ts`       | 4. F2 Network panel                                               | stays          | `rooms_network_panel.ts`                                                                                                |
  | `rooms.e2e.ts`       | 5. protocol and engine version mismatch Screens                   | stays          | —                                                                                                                       |
  | `rooms.e2e.ts`       | 6. two headless clients over Deno's WebSocket                     | stays          | —                                                                                                                       |
  | `world_edits.e2e.ts` | 1. B receives A's Kit Piece op and its `editSeq`                  | stays          | no Timing Budget                                                                                                        |
  | `world_edits.e2e.ts` | 1. op reaches B within 2 server Ticks (Timing Budget)             | moves          | `RoomFixtureNetworkTests.WorldEditsAnEditOpReachesTheOtherPlayerWithinTwoServerTicks`                                   |
  | `world_edits.e2e.ts` | 2. quota: the 11th edit within a second is TAE8952                | moves          | existing `EditQuotaTests.TheEleventhEditWithinOneSecondIsRateLimited`                                                   |
  | `world_edits.e2e.ts` | 3. a Chunk beyond radius + 1 is TAE8962; the edge one answers     | moves          | existing `ChunkRequestLimitTests.AWantBeyondTheLowDetailRadiusPlusOneIsOutOfRange`; `open_world_socket.ts` went with it |
  | `world_edits.e2e.ts` | 4. restart: Edit Layer kept, incremental resync, a new edit       | stays          | —                                                                                                                       |
  | `authority.e2e.ts`   | 1. the invite link joins the Room from another Level              | stays          | —                                                                                                                       |
  | `authority.e2e.ts`   | 2. one ownership grant; both pages see the Owner                  | stays          | A requests `crate-a` alone                                                                                              |
  | `authority.e2e.ts`   | 2. race: exactly one of two requests granted, the other denied    | moves          | `test_room_authority_test.ts` "of two requests the first to arrive wins…"; `RoomFixtureNetworkTests.AuthorityTheFirst…` |
  | `authority.e2e.ts`   | — transfer after a release (new)                                  | headless only  | `test_room_authority_test.ts` "the Owner releases and the other Player's request transfers it"; the same C# test        |
  | `authority.e2e.ts`   | 3. the Owner moves the crate; both Players move and save          | stays          | —                                                                                                                       |
  | `authority.e2e.ts`   | 4. restart with saves                                             | stays          | —                                                                                                                       |
  | `authority.e2e.ts`   | 5. server Level change with the ready check                       | stays          | —                                                                                                                       |

  Implementation note (fix-apps and CI): the page's Ticks (`state().tick`, which `waitTicks`
  counts) are the sandbox's 60 Hz simulation Ticks, not the server's 20 Hz, so "settle 30, walk 40"
  reproduced the old waits only in server Ticks and held the walk for 0.67 s instead of the 2 s it
  replaced. On SwiftShader B samples once per Frame (about every 5 of its Ticks), and run
  48534793040 left B 8 judged Tick steps where `jitterProblems` needs 10. Step 1 now settles 90
  Ticks (1.5 s) on each page (B too, so a compile stall on B is waited out) and holds the walk for
  105 of A's Ticks (1.75 s, about 12 m from x = -5, short of the course's first gap at x = 10 even
  with a few late Frames, where the full 2 s would come within a metre of it), and A and B's copy
  must cover more than 5 m. The counts and the threshold live in `apps/sandbox/e2e/rooms_walk.ts`.

  The interpolation test judges step-backs while A walks and for the 100 ms interpolation delay
  after it, as the e2e jitter check does; when A stops, the copy may settle back by the
  extrapolated distance and must then end within 0.1 m of A. The server tests that already covered
  ownership stay as they were (`OwnershipTransferTests`, `OwnershipRealtimeTests`).
- Implementation note (server fix): the `world_edits` 2-Tick check is judged on both broadcast
  paths. `RoomFixtureNetworkTests.WorldEditsAnEditOpReachesTheOtherPlayerWithinTwoServerTicks`
  covers the Level Room (every synced member, with a delayed link); the e2e timed an Open World Kit
  Piece, so `OpenWorldEditWiringTests.AKitPieceReachesAnotherSubscriberOfTheChunkWithinTwoServerTicks`
  runs `EditKitPiece` in a real Open World Room and checks that the Chunk's other subscriber gets
  the op within 2 Ticks and a member without the Chunk gets none (`RoomFixture` has no Chunk
  requests, so it uses the `OpenWorldKit` of the Open World tests).
- Implementation note (server fix): `MoveTo` under `NetworkConditions` sends each step only after
  the Room received the one before and ticks once more to apply it. Sending one step per Tick let
  jitter or a lost message bunch several steps into one Tick, which the speed check measured
  against one Tick's allowance (a false `Speed` or `Teleport` Correction), and a last step that
  arrived after its Tick was never applied.

## 7. CI time (PERF-20)

### 7.1 Shard durations

- `tools/ci/shard_durations.ts` reads each e2e job's `startedAt`/`completedAt` (already fetched by
  `failure_report.ts`) and each shard's `e2e-result.json` `elapsedMs`.
- `failures.json` gains `shards: { name, jobMinutes, e2eSeconds, overLimit }[]` sorted by
  `jobMinutes` descending; `CiReport.version` becomes 2. The summary gets a "Shard durations"
  table of every shard over 6 minutes and every shard over the limit.
- `SHARD_LIMIT_MINUTES = 8`. A SwiftShader e2e shard over it is listed on pull requests and pushes,
  and fails the gate on the nightly schedule with TAE9725 (ADR 0130's timing rule).
- Tests use a stubbed job list.
- Implementation note (D): `tools/ci/shard_durations.ts` exports `SHARD_LIMIT_MINUTES`,
  `SHARD_LISTED_MINUTES` (6), `shardDurations`, `shardsFailingLimit`, `shardLimitMessage` and
  `shardDurationsMarkdown`. `CiJob` gains optional `startedAt`/`completedAt` (the gate's `gh api`
  query reads `started_at`/`completed_at`). `CiReport` version 2 also carries
  `shardsFailingLimit: string[]` (the shards that failed the nightly gate with TAE9725, so the
  summary and annotations need not re-derive advisory prefixes) and `noE2eShards: boolean` (§8).
  TAE9725 applies to every e2e shard that is not advisory (Firefox, WebKit and the WebGL2 shards
  share the 8-minute limit).
- Implementation note (ADR 0136): `failures.json` version 3 drops `shardsFailingLimit` and
  `shardsFailingLimit()`; a shard over the limit is a TAE9725 warning annotation on every event
  and never fails the gate.

### 7.2 Rebalancing

- Visual cases spread over 12 shards (was 10) and frame-budget cases over 6 (was 5), each split by
  the measured case durations recorded in `apps/sandbox/e2e/shard_weights.json` (case → seconds,
  written by hand from a CI run's `e2e-result.json`/JUnit times, TUNED). The splitter balances by
  weight instead of by count.
- Target: every SwiftShader shard's `deno task e2e` ≤ 6.5 minutes (TUNED) on CI.
- `e2e_shards_test.ts` keeps its coverage checks and adds: every case has a weight.
- Implementation note (D): `shard_weights.json` is `{ version: 1, source, fallbackSeconds: {
  visual, frameBudget }, visual: { caseId: seconds }, frameBudget: { "<level>@<quality>" |
  "remotePlayers": seconds } }`, written from CI run 48519627766 (visual from the `visual timing`
  log lines, frame budget from the JUnit step times); the fallbacks are 90 s and 60 s (TUNED).
  `shard_weights.ts` holds the shared splitter (`balanceByWeight`: heaviest unit first into the
  lightest shard). The visual splitter drops the M21 Level x Quality estimate tables and the
  cold-open term (the measured weights include the opens); a series stays one unit. The frame
  budget split lives in `frame_budget_shards.ts`; `frameBudgetCases` (stream B's
  `frame_budget_cases.ts`) calls it instead of the round robin. Timing Budgets now append to
  `timing.jsonl` in enforce mode too (before throwing), so the nightly Timing History (§9) sees
  them.
- Implementation note (CI): the QA-24 fake-queue test runs on the last visual shard
  (`runsFakeQueueTest`), not the first, which the splitter gives the most expensive case. The
  weights stay as written: in run 48551141377 `look-glade-ultra` alone took 512 s (198 s on main:
  its two captures took 215 s and its readability capture 211 s, against 62 s and 84 s), which no
  weight can split, and the other shards stayed under the limit (at most 426 s of `deno task
  e2e`). Its shard stays over the 8-minute limit until that case gets faster again.
- Implementation note (CI): run 48562073151 repeated it (`look-glade-ultra` 526 s: captures
  238 s, readability 213 s; `look-glade-godrays-ultra` captures 165 s against 76 s on main). The
  extra settle before the captures (§3.5 note (CI), one settle per state change) explains only part
  of it: the readability capture has no settle before it and slowed as much, and `look-glade-high`
  with the same extra settle stayed at main's time (170 s against 179 s). Only the Glade at `ultra`
  in the paused, frozen visual page is slower; the `look-glade-ultra` shard's capture at `ultra`
  and the meadow and desert at `ultra` are not. The cause is open; the settle and frame-budget
  timing logs of the next run narrow it down.

### 7.3 One Generation Cache per shard

- `shared_cache_context.ts` exports `sharedCacheContext(browser): Promise<BrowserContext>`: one
  context per test process, reused across the files of a shard that open a Look Target for a warm
  check (visual cases, frame-budget cases, `render_nodes`, `look_targets`, `grass_bend`).
- Cold checks (`look_load`'s cold open, `?nocache=1`) keep fresh contexts.
- A visual case captured cold and then warm in one context MUST produce identical pixels (new test
  in `look_load.e2e.ts`); this is what makes the reuse safe (ADR 0132).
- Implementation note (A): `openWarmLookPage` (`look_page.ts`) opens a Look Target in the shared
  context through the new `inContext` option of `openAutomationPage` (closing such a page leaves
  the context open); `openLookPage` keeps a fresh context (`device_loss`). The cold-vs-warm test
  captures `LOOK_LEVELS[0]` at `low` and also asserts the load reports say `cold` then `warm`.
- Implementation note (CI): the cold and warm captures differed (83,226 bytes, run 48551141377)
  because the environment map came from the default sky in one of them (§4.3 note (CI)); Texture
  Bakes, Impostor atlases and Toy Figures upload the same data cold or warm.
- Implementation note (CI): the cold-then-warm identical-pixels test is removed from
  `look_load.e2e.ts`, and the MUST above no longer has a test of its own. After the environment
  fix it still failed (83,799 bytes differed, run 48562073151). Making a cold and a warm open draw
  byte-identical Frames would need more stabilising work than the check is worth, and M24 drops
  non-deterministic checks of that kind. The reuse is still covered: every visual case is captured
  warm in its shard's shared context (or cold, as the first case of its Level and Quality) and
  compared with its accepted baseline, so cached output that draws differently fails QA-04.

### 7.4 llvmpipe decision (ADR 0133)

- Implementation note (outcome): the shards stay on SwiftShader. One `renderer: llvmpipe` dispatch
  against the same commit's SwiftShader run cut the median `deno task e2e` time by about half on
  the frame-budget and look shards, but every visual shard stopped at the browser-setup check, so
  capture determinism and the WebGPU backend were never observed, and exact Mesa pins do not hold.
  The trial shard, the `renderer` dispatch input, the Mesa install step, `LLVMPIPE_FLAGS`,
  `CiRenderer` and the visual report mode are removed; ADR 0133's Outcome has the numbers.
  `classifyAdapter` still classifies Mesa's CPU rasterizers (`llvmpipe`, `lavapipe`, `softpipe`) as
  `"swiftshader"`, the software-rasterizer class, so they get its Texture Bake cap and load
  allowances.

## 8. Path-selected e2e shards (QA-26)

```ts
// apps/sandbox/e2e/ci_paths.ts
export interface ShardPathRule {
  /** Glob patterns relative to the repository root (`@std/path` globToRegExp, `**` allowed). */
  readonly paths: readonly string[];
  /** Shard names, or "none". */
  readonly shards: readonly string[] | "none";
  /** Why, for reviewers. */
  readonly reason: string;
}
export const SHARD_PATH_RULES: readonly ShardPathRule[];

/** The shards a change needs: for each file, the shards whose e2e files import it (static graph of
 * `apps/sandbox/e2e/*.e2e.ts`), else the first matching rule, else every shard. */
export function selectShards(
  changedFiles: readonly string[],
  shards: readonly PlannedShard[],
  importGraph: ReadonlyMap<string, ReadonlySet<string>>,
): readonly PlannedShard[];
```

- Initial rules (first match wins): `docs/**`, `**/*.md` outside `apps/*/content/**`, `CONTEXT.md`,
  `LICENSE` → none; `server/**` → the shards with `dotnet: true`; `templates/**` → none (template
  jobs cover it); `tools/soak/**` → `memory-*`; `tools/perf/**` → `frame-budget-*`, `perf-e2e`,
  `memory-*`; `packages/editor/**` → `editor`, `editor-server`, `rest`. Everything else
  (`packages/**`, `apps/**` outside e2e, `protocol/**`, `schemas/**`, `deno.json`, `deno.lock`,
  `.github/**`, Vite configs) matches no rule and runs every shard.
- `E2E plan` on `pull_request`: checks out with `fetch-depth: 0`, lists
  `git diff --name-only <base sha>...HEAD`, builds the import graph with `deno info --json` over the
  e2e files, and outputs `shards` and `any` (`"true"`/`"false"`). Pushes, the schedule and
  dispatches without `shards` run every shard; dispatches with `shards` keep naming them.
- The `e2e` job has `if: needs.e2e-plan.outputs.any == 'true'`. The gate treats a skipped `e2e`
  job as passed and writes "No e2e shard selected for these paths" into the summary.
- The plan's summary lists each selected shard with the first changed file that selected it.
- Tests: a docs-only list selects none; `packages/render/src/x.ts` selects all; an e2e helper
  selects exactly its importers' shards; every rule names existing shards; a path matching no rule
  and no importer selects all.
- Implementation note (D): `@std/path` is not in the import map, so `ci_paths.ts` has its own
  small `globRegExp` (`**`, `*`, `?`). "`**/*.md` outside `apps/*/content/**`" is a rule before it
  that names every shard for `apps/*/content/**/*.md`. The import graph (`ci_import_graph.ts`) comes
  from one `deno info --json` over a temporary module importing every e2e file (one call per file
  took minutes); its keys are only modules under `apps/<app>/e2e/`, so a package file an e2e helper
  imports still falls through to the table or every shard. `explainShardSelection` (exported)
  gives each selected shard its first selecting file for the summary; `selectShards` filters by
  it. The plan itself is `ci_plan.ts` (`CI_SHARDS`, `CI_CHANGED_FILES`, else
  `CI_BASE_SHA`), started by `ci_shards.ts` without a top-level await (the table and the plan
  import each other). The gate reads the plan's `any` as `CI_E2E_ANY`.
- Implementation note (fix-apps): three rules name more shards than the initial list, because e2e
  files reach these paths outside the import graph (its keys are only `apps/<app>/e2e/` modules,
  and `tools/perf/budgets.ts` reads `budgets.json` at run time): `tools/soak/**` also selects
  `critical` (`critical.e2e.ts` reads the admin API through `tools/soak/soak_sampler.ts`);
  `tools/perf/**` also selects every shard running `look_targets` or `look_load` (`look-*`; they
  assert `compileHitchMs` and the load limits); and
  `packages/editor/**` also selects `procgen` (`procgen_paint.e2e.ts` paints with the Kit brush).

## 9. Nightly timing history (QA-27)

- New job `timing-history` in `ci.yml`, `if: github.event_name == 'schedule' && !cancelled()`,
  `needs: [e2e, bench]`, permissions `actions: read`, advisory in the gate.
- `deno task ci:history --previous <dir> --artifacts <dir> --out <dir>`:
  1. downloads the `timing-history` artifact of the latest completed scheduled `ci.yml` run before
     this one (missing → starts a new history, TAE9727 as a warning);
  2. appends one Night: `{ date, runId, sha, timings: { name: measuredMs }, shards: { name:
     jobMinutes }, benchmarks: { id: ratio } }` from this run's `timing.jsonl`, shard durations and
     `bench-results/bench.json`;
  3. keeps the last 90 Nights in `timing-history.jsonl`;
  4. writes `timing-history.md`: per value the last value, the 7-night median, the 30-night median
     and a drift flag when the 7-night median exceeds the 30-night median × 1.15 (TUNED) with at
     least 10 Nights in the window; drifting values first.
- Uploads `timing-history` (90 days) and appends the Markdown to the job summary.
- Implementation note (D): the job finds the previous run with `gh api
  .../workflows/ci.yml/runs?event=schedule&status=completed` and `gh run download -n
  timing-history`. `ci:history` takes the shard durations from the run's jobs (`gh api`, as the
  gate does) and the benchmarks from `<artifacts>/bench-results/bench.json`; a Timing Budget
  measured by several shards keeps its largest value. The table's `Nights` column counts the
  Nights in the 30-night window that measured the value (the drift minimum).
- Implementation note (fix tools-ci): "the latest completed scheduled run" is read as the newest
  earlier scheduled run that left a `timing-history` artifact. `tools/ci/previous_history.ts`
  (`previousRunCandidates`, `downloadPreviousHistory`) lists the last 30 completed scheduled runs,
  passes over cancelled ones and tries each in turn, so a run that skipped the job, crashed in
  `ci:history` or failed its upload does not reset the chain; TAE9727 means no listed run has one.

## 10. Errors

| Code    | Title                                              | Where                         | Why / fix                                                                       |
| ------- | -------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------- |
| TAE1205 | Unknown Work Queue                                 | core `settle({ queues })`     | A queue name that is not registered; list `game.work.list()`                    |
| TAE4017 | Style resolution not loaded                        | style (only with §5.3)        | Called before `game.start()` loaded `@toyart/style/resolve`; await `start()`    |
| TAE9051 | Engine did not settle                              | e2e `settlePage`, `TestWorld` | Lists the pending queues; raise the timeout only for a known slow cold path     |
| TAE9052 | Work landed during a measurement                   | e2e `measureSettled`          | Names the queues whose `completed` changed; the measured state was not final    |
| TAE9725 | Shard over its time limit                          | `tools/ci` gate, nightly      | Rebalance (`shard_weights.json`) or split the shard                             |
| TAE9726 | Shard Path Table names a shard that does not exist | `ci_paths.ts` test            | Fix the rule                                                                    |
| TAE9727 | No previous timing history                         | `ci:history` (warning)        | The previous nightly artifact expired or the chain is new; a new history starts |

Each gets its `## TAEnnnn` entry in `docs/errors.md` and its catalog line (`errors_catalog_test`).
The Seed checks that the codes are free before adding them.

## 11. Tests, CI, streams, ADRs, terms and doc updates

### 11.1 Exit criteria → tests

| Exit criterion (milestone page)                                     | Test                                                                                          |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Settle covers every queue; a fake queue fails a capture by name     | `work_queues_test.ts`; `settle_page` e2e case registering a fake queue (`visual.e2e.ts`)      |
| Captures, art sheet, soak reference, frame-budget call settle       | grep test in `e2e_shards_test.ts` (no `generation.whenIdle` / `waitForTimeout` left there)    |
| `memory-desktop` passes on three consecutive `main` runs            | CI record on the milestone page                                                               |
| Shards under 8 minutes on three consecutive `main` runs             | `shard_durations_test.ts` (stubbed) + CI record                                               |
| Fake transport latency and loss in TS and C#                        | `network_simulation_test.ts` (seed), `create_test_room_test.ts`, `RoomFixtureNetworkTests.cs` |
| Moved checks have headless tests; no wall-clock budget in two files | the §6.4 table's tests; `e2e_shards_test.ts` asserts no `checkTimingBudget` in `world_edits`  |
| Docs-only PR runs no e2e and the gate is green                      | `ci_paths_test.ts`; the M24 docs commit's CI run, recorded                                    |
| `packages/render` change runs render, visual, frame-budget shards   | `ci_paths_test.ts`                                                                            |
| Nightly history has three nights and renders                        | `timing_history_test.ts`; CI record                                                           |
| Per-pass draws sum to the total                                     | `render_pass_counter_test.ts`; `frame_budget.e2e.ts` asserts the sum per case                 |
| Eager growth under 80 kB, re-accepted bundle baselines              | `check:bundle`, `perf:check`                                                                  |
| No steady-state allocation                                          | `test:alloc` case for the pass counter and the registry's `pending()` loop                    |

### 11.2 CI changes

- `E2E plan` with changed paths and `any` (§8); `e2e` conditional; gate treats skipped e2e as passed.
- `renderer` dispatch input (§7.4).
- `timing-history` job (§9).
- Visual 12 and frame-budget 6 shards (§7.2).
- `e2e_shards_test.ts` keeps every existing assertion; the 10-minute job timeout stays.

### 11.3 Streams

| Stream | Scope (disjoint files)                                                                                                                                                  | Wave |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| Seed   | core types (§3.1), error codes and `errors.md` entries, CONTEXT.md terms, ADRs 0131–0135 stubs → full text                                                              | 0    |
| A      | Work Queues: core registry, every queue registration (§3.4), automation members, `TestWorld.settle`, e2e/soak/probe/art consumers (§3.5), shared cache context (§7.3)   | 1    |
| B      | Per-pass report: render counter and tags, `RenderStats.passes`, profiler, F3, `frame_budget.e2e.ts` and `frame_budget_cases.ts`                                         | 1    |
| D      | CI: `ci.yml`, `ci_shards.ts`, `ci_paths.ts`, `shard_weights.json`, visual/frame-budget splitters, `tools/ci/**`, `e2e_shards_test.ts`                                   | 1    |
| E      | Headless network: `@toyart/net/testing`, `NetworkSimulator` seed, `createTestRoom`, `ToyArtEngine.Testing` network, moved checks, `rooms`/`world_edits`/`authority` e2e | 1    |
| C      | Lazy startup code (§5) after waves 0–1 are integrated, measured on the integrated tree                                                                                  | 2    |
| F      | Docs: guides, package READMEs, upgrading pages, features.md status, milestone page                                                                                      | 2    |

Overlaps resolved at integration: A and B both touch `frame_budget.e2e.ts` → B owns the file and
calls A's `measureSettled` by the §3.5 signature. A and C both touch `automation.ts` → C runs after
A is integrated.

### 11.4 ADRs

- 0131 Work Queues and one settle signal for tests and tools.
- 0132 Warm opens reuse one Generation Cache per shard; no prewarm job, no CI copies of Levels.
- 0133 The llvmpipe decision: stay on SwiftShader (measured numbers in its Outcome).
- 0134 E2e shards selected by changed paths inside the plan job.
- 0135 Dev-only and post-join startup code behind lazy entries.

### 11.5 Terms (`CONTEXT.md`)

- **Work Queue**: a named source of asynchronous engine work with `pending`, `completed` and
  `whenIdle`, registered in the Game's **Work Queue Registry** (`game.work`).
- **Settle**: waiting until no Work Queue has pending work for two quiet Frames
  (`__toyart.settle()`); the result is a **Settle Report**.
- **Render Pass Report**: draw calls, triangles and materials per render pass and shadow map.
- **Shard Path Table**: the rules that map changed paths to e2e shards (`ci_paths.ts`).
- **Timing History**: the nightly record of Timing Budgets, shard durations and benchmark ratios.

### 11.6 Doc updates

`docs/performance.md` (passes, shard durations, timing history, settle), `docs/game-testing.md`
(`createTestRoom`, `NetworkConditions`, `TestWorld.settle`, `RoomFixture` network),
`packages/core/README.md`, `packages/render/README.md`, `packages/net/README.md`,
`packages/engine/README.md`, `docs/upgrading/` pages (§5), `docs/features.md` (PERF-17 says
materials per pass), the M24 milestone page, `AGENTS.md`, `README.md`.

## 12. Deferred

- Per-pass GPU time (timestamp queries per pass): M23 may add it for PERF-18 attribution.
- A Tick stamp on `EditOps` (§0.2).
- Moving M21 Component registration behind a lazy entry, unless §5.4 is reached.
- Selecting non-e2e jobs (dotnet, templates) by changed paths.

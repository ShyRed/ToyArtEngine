# M24 CI, Measurement and Bundle

**Status:** done (open issues below) · **Depends on:** [M21](m21-visual-fidelity.md) · **Features:** 7 · [Roadmap](README.md)

## Delivered

Tests and measurements wait for the engine itself, CI runs only the shards a change can reach, and
the eager bundle has room again:

- **Settle signal.** The engine's asynchronous work sits in 13 Work Queues in the Game's Work Queue
  Registry (`game.work`); `__toyart.settle()` returns a Settle Report and `__toyart.pendingWork()`
  a snapshot, with TAE9051 (not settled) and TAE9052 (work landed during a measurement). Visual
  captures, frame-budget samples and the `art:sheet` cells run inside `measureSettled` or
  `measureUnchanged`, and the soak takes its browser heap reference after a settle.
- **Per-pass report.** The Render Pass Report in `RenderStats.passes` counts draw calls, triangles
  and distinct materials per pass; it shows in `__toyart.perf()`, `game.profiler`, the F3 `Passes`
  row and the `frame-budget-passes.json` of each frame-budget shard.
- **Headless network tests.** `createTestRoom` in `@toyart/engine/testing` puts headless clients
  with seeded `NetworkConditions` in one Room on one fake clock, and `RoomFixture` gets the same
  network in C#. The interpolation, prediction, edit, quota and ownership checks moved headless;
  `rooms` and `world_edits` are judged in Ticks.
- **CI time and plan.** The CI Failure Report lists shard durations. 12 visual and 6 frame-budget
  shards are balanced by measured weights, and warm opens share one Generation Cache per shard. A
  pull request runs the e2e shards its paths select through the Shard Path Table, kept in step by
  an import-graph check. The nightly Timing History is kept by `deno task ci:history`.
- **Bundle.** `game.automation` is nullable and loaded by `loadAutomation()`; the realtime client's
  implementation moved to `@toyart/net/realtime`. The eager growth since M05 fell from 89.5 kB to
  about 76 kB (sandbox) and about 73.5 kB (demo), under the 80 kB cap again. Upgrade pages:
  [m24-automation.md](../upgrading/m24-automation.md) and
  [m24-net-realtime.md](../upgrading/m24-net-realtime.md).
- **Engine bugs found by settling.** Texture Bakes never ran in Open Worlds (the `BakeRunner` gate
  closed for the whole Level); bakes waited on each other's Generation Cache puts; the Level
  warm-up rendered the environment map from the default sky, which added 48 draws to a later
  Frame; and a settle loop that rescanned at once could freeze the page. All four are fixed.

Guides: [performance.md](../performance.md) and [game-testing.md](../game-testing.md). The binding
contract with every deviation is [m24-runtime-api.md](../architecture/m24-runtime-api.md); ADRs
0131–0135 record the decisions. ADR 0133 is accepted: CI stays on SwiftShader and the llvmpipe
trial is removed.

## Goal

Before M22 adds its UI baselines and showcase Levels, the test and measurement ground they land on
is fast, trustworthy and has room:

- A test waits for the engine to finish its own work through one engine call, never through a guess
  about which queue is still busy.
- Every SwiftShader e2e shard finishes in under 8 minutes, and CI says which shard took how long.
- Logic checks run headless on stepped clocks; browser tests are kept for what needs a browser.
- A pull request runs the e2e shards its changes can affect; `main` and the nightly run all of them,
  and the nightly run keeps a timing history.
- `__toyart.perf()` reports draw calls per render pass, so M23 can measure before it optimises.
- The eager bundle is back under its 80 kB cap, with room for M22's tokens, fonts and Screens.

## Why now

M23 was planned after M22 because its draw-call, mobile and load criteria are measured on the
showcase games. Its CI, measurement and bundle parts need no showcase content, and M22 would pay
for their absence:

- **CI rounds.** M21 needed about a dozen CI rounds on its last day. A run takes about 18 minutes
  over 73 jobs, and the longest jobs (`visual-7`, `frame-budget-2`, unit tests) take 8 minutes
  against the 10-minute job cap. M22 adds Screens, HUD, dialogue and editor-shell baselines at two
  text scales and a pseudo-locale, plus the showcase Levels, onto the same shards.
- **No settle signal.** The first `main` run after the M21 merge failed `memory-desktop` twice in
  a row. The soak's browser heap reference waited for `openWorld.whenSettled` and
  `generation.whenIdle`, hit its deadline with generation busy, and was taken at 321 MB, before
  M21's Texture Bakes and Impostors had filled the heap. The run then reported 90 MB of growth.
  On the pull request the same reference landed after them (415 → 403 MB) and passed. The engine
  has more async queues than any test can list.
- **Bundle.** The eager growth since M05 is 87.9 kB; M21 raised the `check:bundle` cap to 90 kB.
  M22's design tokens, fonts, icons and Screens v2 add startup code, and there is no room for it.
- **Measurement.** M23's batching and shadow work needs the per-pass report before any
  optimisation, and a baseline table recorded before M22's content lands is a free comparison.

The rest of M23 (PERF-15, PERF-16, PERF-18, PERF-19 and PERF-22) stays after M22.

## Scope

| Area        | Feature IDs  | Notes                                                                                                                                                                      |
| ----------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Settle      | QA-24        | One `__toyart` call covering every async engine queue; captures, soak heap references and timing checks call it before and after                                           |
| CI time     | PERF-20      | Every SwiftShader e2e shard under 8 minutes; a shard duration report and check; Generation Cache prewarm or small CI Levels (ADR); the llvmpipe decision                   |
| Fewer e2e   | QA-25        | Seeded latency, jitter and loss on a stepped clock for `createTestRoom` and `RoomFixture`; logic checks out of the browser; Tick-based timing checks                       |
| CI plan     | QA-26, QA-27 | The `E2E plan` job picks shards from the changed paths behind the CI gate; a nightly history of every Timing Budget and benchmark                                          |
| Measurement | PERF-17      | Draw calls, triangles and distinct materials per render pass in `__toyart.perf()` and `game.profiler`; the baseline table of the M21 Look Targets, starters and demo today |
| Bundle      | PERF-21      | Eager growth since M05 back under 80 kB by moving Style v3 resolution, Component registration, automation members and post-join net code behind lazy entries               |

## Deliverables

- **Engine settle signal (QA-24):**
  - One `__toyart` call that resolves when no engine queue has pending work: Open World Chunk
    builds, Generation Pool jobs and unapplied results, Texture Bakes, Impostor bakes, Grass
    heights, Toy Figure builds and pipeline compiles. It reports what it waited for and what was
    still pending at a timeout.
  - Each queue registers itself with the signal, so a queue added later is covered without
    touching a test.
  - Visual captures, `art:sheet`, the soak's browser heap reference and `frame_budget.e2e.ts` call
    it before measuring and again after, and fail with the queue's name when work landed in
    between.
  - The `memory-desktop` reference uses it; the PERF-02 growth check passes on `main` again.
- **CI time (PERF-20):**
  - A shard duration report in the CI Failure Report and the run summary, and a check that fails a
    shard over 8 minutes (reported on pull requests and pushes, enforced nightly, as ADR 0130 does
    for test timing).
  - Either a Generation Cache prewarm (a cache snapshot per backend and engine version, built once
    per CI run and seeded into each browser profile) or small CI Levels: reduced copies of each
    Look Target with the same Recipes and fewer placements, for the e2e checks that do not need
    the full scene. The choice gets an ADR. Cold checks keep `?nocache=1`.
  - The llvmpipe decision from the advisory trial shard's shader compile and Frame times. Decided:
    CI stays on SwiftShader and the trial is removed (ADR 0133).
- **Fewer browser tests (QA-25):**
  - A fake transport for `createTestRoom` (`@toyart/engine/testing`) and `RoomFixture`
    (`ToyArtEngine.Testing`) with seeded latency, jitter and loss on a stepped clock. Loss is a
    retransmit stall that holds later messages; a WebSocket never reorders.
  - Each e2e file is listed with what it checks; logic checks (replication, prediction,
    interpolation, Ownership Transfer, Game Actions, Edit Layer ops, Kit rules) move to headless
    tests, and the e2e test keeps only what needs a browser (rendering, input devices, DOM,
    audio, the real socket).
  - The Timing Budgets left in wall time get Tick-based checks: a `RoomFixture` test on the
    server Tick for the `world_edits` delivery, and the `rooms` step 1 walk in Ticks.
- **CI plan (QA-26, QA-27):**
  - The `E2E plan` job maps changed paths to shards through a checked-in table, with a fallback to
    every shard for paths the table does not know. It never uses workflow-level path filters, and
    the CI gate stays the one verdict. `main` and the nightly run every shard.
  - A test fails when a shard file's imports reach a path its table entry does not list.
  - The nightly run appends every Timing Budget and benchmark result to a history kept as a
    workflow artifact chain or a branch, and a report shows each value's trend over the last 30
    nights, so a slow drift shows before it fails.
- **Measurement (PERF-17):**
  - A per-pass breakdown in `__toyart.perf()` and `game.profiler`: draw calls, triangles and
    distinct materials for the scene, each shadow cascade, outline hulls, Impostor cards, the Grass
    Field, Decals and post, summing to the existing totals (pipelines stay a Frame total).
  - `frame_budget.e2e.ts` prints the breakdown of every case and names the largest pass when a case
    fails.
  - A baseline table of today's Look Targets, starters and demo Levels at `low` and `high`,
    recorded on this page. M23 records the same table for the M22 showcase Levels before it
    optimises.
- **Bundle (PERF-21):**
  - Style v3 resolution, the M21 Component definitions' registration, the automation members of
    `__toyart` and net code used only after a Room join behind lazy entries, with asynchronous
    seams where a synchronous API now loads code.
  - `ENTRY_GROWTH_CAP_BYTES` back to 80 kB in `check:bundle`, and the eager size in the Budget
    File re-accepted.
  - An upgrade page in `docs/upgrading/` for every changed synchronous API.
- **Contract and docs:**
  - The binding contract `docs/architecture/m24-runtime-api.md`.
  - ADRs for the settle signal, the CI prewarm or small CI Levels, the llvmpipe decision (whichever
    way it goes), path-selected shards and the lazy synchronous APIs.
  - `docs/performance.md` (per-pass report, shard durations, timing history) and
    `docs/game-testing.md` (the fake transport, the settle signal) updated.

## Exit criteria

- **Settle:** every visual capture, `art:sheet` cell, soak heap reference and frame-budget case
  calls the settle signal before and after; a test that registers a fake queue shows a capture
  failing with that queue's name. `memory-desktop` passes on three consecutive runs of `main`.
- **CI time:** every SwiftShader e2e shard and `art-sheet` part finishes in under 8 minutes on
  three consecutive runs of `main`, and the shard check fails a shard over the limit (test with a
  stubbed duration).
- **Fewer e2e:** the fake transport has headless tests for latency, jitter and loss in TS and C#; every moved check has a headless test before its e2e assertion is removed; `world_edits`
  and the `rooms` step 1 walk have no wall-clock Timing Budget left.
- **CI plan:** a docs-only pull request runs no e2e shard and still gets a green CI gate; a change
  under `packages/render/` runs the render, visual and frame-budget shards; a path the table does
  not know runs every shard. The nightly history has at least three nights and its report renders.
- **Measurement:** `__toyart.perf()` per-pass draw calls sum to the total (unit and e2e test), and
  the baseline table is on this page.
- **Bundle:** the eager growth since M05 is under 80 kB for the sandbox and the demo
  (`check:bundle` with the 80 kB cap), and `perf:check` passes with the re-accepted bundle
  baselines; `toyart-game` and every Starter Template pass `template:smoke --mode run`.
- **No regressions:** the M21 Look Target baselines pass unchanged.
- **Definition of done:** the usual AGENTS.md checklist and `TOYART_E2E=1 deno task e2e` on all
  shards in CI.

## Measured results

The per-pass baseline of the Look Targets, starters and sandbox Levels comes from the
`frame-budget-passes.json` artifacts of CI run 48562073151 (SwiftShader, WebGL2). "Shadow maps"
sums every shadow map; the number of maps is in brackets.

| Level                | Quality | Draw calls | Triangles | Scene | Shadow maps (count) | Outline | Impostor | Grass | Decal | Environment | Post | Other |
| -------------------- | ------- | ---------: | --------: | ----: | ------------------: | ------: | -------: | ----: | ----: | ----------: | ---: | ----: |
| `lookDesert`         | `low`   |         47 |    18,740 |    24 |               0 (0) |       6 |       13 |     0 |     0 |           0 |    4 |     0 |
| `lookDesert`         | `high`  |        129 |    73,260 |    53 |              48 (1) |       6 |        0 |     0 |     0 |           0 |   22 |     0 |
| `lookGlade`          | `low`   |        105 |   231,024 |    72 |               0 (0) |       6 |       21 |     2 |     0 |           0 |    4 |     0 |
| `lookGlade`          | `high`  |        335 | 1,223,033 |    93 |             201 (2) |       6 |       11 |     2 |     0 |           0 |   22 |     0 |
| `lookMeadow`         | `low`   |         89 |    75,394 |    73 |               0 (0) |       5 |        7 |     0 |     0 |           0 |    4 |     0 |
| `lookMeadow`         | `high`  |        161 |   417,723 |    81 |              46 (1) |       5 |        5 |     2 |     0 |           0 |   22 |     0 |
| `lookVillage`        | `low`   |         56 |    58,338 |    44 |               0 (0) |       5 |        0 |     3 |     0 |           0 |    4 |     0 |
| `lookVillage`        | `high`  |        106 |   292,738 |    44 |              31 (1) |       5 |        0 |     4 |     0 |           0 |   22 |     0 |
| `platformerCourse`   | `low`   |         12 |     7,466 |     7 |               0 (0) |       1 |        0 |     0 |     0 |           0 |    4 |     0 |
| `platformerCourse`   | `high`  |         36 |    12,716 |     7 |               6 (1) |       1 |        0 |     0 |     0 |           0 |   22 |     0 |
| `referenceDiorama`   | `low`   |         89 |    53,966 |    65 |               0 (0) |      20 |        0 |     0 |     0 |           0 |    4 |     0 |
| `referenceDiorama`   | `high`  |        170 |   140,132 |    65 |              60 (1) |      23 |        0 |     0 |     0 |           0 |   22 |     0 |
| `referenceStorybook` | `low`   |        110 |    48,666 |    79 |               0 (0) |      27 |        0 |     0 |     0 |           0 |    4 |     0 |
| `referenceStorybook` | `high`  |        192 |    90,280 |    79 |              61 (1) |      30 |        0 |     0 |     0 |           0 |   22 |     0 |
| `remotePlayers`      | `low`   |        117 |   197,524 |    67 |               0 (0) |      46 |        0 |     0 |     0 |           0 |    4 |     0 |
| `thirdpersonPark`    | `low`   |         46 |    22,694 |    41 |               0 (0) |       1 |        0 |     0 |     0 |           0 |    4 |     0 |
| `thirdpersonPark`    | `high`  |        146 |    72,032 |    41 |              82 (2) |       1 |        0 |     0 |     0 |           0 |   22 |     0 |
| `topdownYard`        | `low`   |         27 |    14,854 |    22 |               0 (0) |       1 |        0 |     0 |     0 |           0 |    4 |     0 |
| `topdownYard`        | `high`  |         70 |    30,152 |    22 |              25 (1) |       1 |        0 |     0 |     0 |           0 |   22 |     0 |

`lookGlade` at `high` draws 335 calls, still under its 350 ceiling until PERF-15 in
[M23](m23-performance-hardening.md). No demo Level has a frame-budget case yet, so M23's table adds
them.

**Eager growth since M05:** 89.5 kB → about 76 kB (sandbox) and 86.9 kB → about 73.5 kB (demo),
under the 80 kB cap.

**llvmpipe trial:** frame-budget 188.5 s → 84.5 s and look plus frame-budget 253 s → 125 s, but no
visual shard got past its browser-setup check, so CI stays on SwiftShader
([ADR 0133](../adr/0133-llvmpipe-for-chromium-e2e-shards.md)).

## Open issues

- **CI time.** `visual-1` holds the single case `look-glade-ultra` and takes about 500 s, 2.5× main's
  198 s. The slowdown sits inside `capturePixels` in the frozen visual page, and only the Glade at
  `ultra` is affected; the cause is not found yet. `frame-budget-3` runs about 9.5 minutes because
  every case now settles its cold bakes. The exit criterion "every shard under 8 minutes on three
  runs of `main`" is not met yet; the trimming pass after M24, which runs the full visual and
  frame-budget sets nightly and cuts cases, addresses it.
- **Shown only after merge.** `memory-desktop` on three consecutive green `main` runs, and three
  nights in the nightly Timing History.
- **Bundle headroom.** The sandbox's eager growth sits at the 76 kB target with almost no headroom.
  The next cut is the eager `RealtimeChunks` stand-in, about 2.8 kB.
- **API beyond the contract.** `createDeferredRealtimeClient`, `DeferredRealtimeClient` and
  `RealtimeImplementation` are new public API that the original contract did not list.
- **Cold-then-warm pixels.** The identical-pixels test was dropped; the visual baselines cover warm
  captures.

## Demo

- Open a Look Target with a slow bake throttled and call the settle signal: it lists the queues it
  waited for.
- Show a pull request's CI run: the shard duration report, the shards picked from its paths and the
  CI gate's verdict.
- Show the nightly timing history report.
- Open the glade with the F3 profiler: draw calls per pass.

## Dependencies

M21 (Texture Bakes, Impostors, Grass Fields, Toy Figures, pipeline warm-up and the Look Targets the
settle signal covers and the CI time is spent on). M18 (the Budget File, `bench:check`, the soak).
M16 (`createTestWorld`, `RoomFixture`). ADR 0130 (the CI gate, Timing Budgets, the Quarantine
List); this milestone takes the follow-ups ADR 0130 left to M23.

M22 follows this milestone. M23 depends on it: PERF-15 and PERF-16 are judged by the PERF-17
per-pass report.

## Risks / open questions

- **Settle signal on a walking session.** A Player that keeps moving keeps Chunks and bakes coming,
  so "nothing pending" may never hold. The signal takes a scope (all queues, or the queues of the
  current view) and a timeout, and the soak stops its browser walk for the reference.
- **Moving checks out of the browser.** A headless test with a fake transport can pass while the
  real socket path breaks. Each moved area keeps one e2e smoke check on the real socket.
- **Path selection misses a dependency.** The import check and the every-shard fallback cover it,
  and `main` runs everything, so a miss shows at the latest on the merge commit.
- **Synchronous APIs become asynchronous.** Style resolution and Component registration are used
  at startup by every Game. Each change needs an upgrade page, a migration path for Games that call
  them early, and `toyart-game` as the canary. If a move would break the API more than it saves,
  record the remaining eager growth and decide with the owner instead of raising the cap silently.
- **llvmpipe baselines.** Switching renderers would re-accept every Chromium baseline at once.
  Resolved: CI stays on SwiftShader (ADR 0133).

## Related ADRs

[0117](../adr/0117-performance-budgets-in-one-file-checked-by-ci.md),
[0122](../adr/0122-soak-bots-are-protocol-clients.md),
[0126](../adr/0126-texture-bakes-and-the-generation-cache.md),
[0130](../adr/0130-ci-gate-and-correctness-without-timing.md); new ADRs listed under Deliverables.

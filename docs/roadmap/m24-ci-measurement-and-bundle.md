# M24 CI, Measurement and Bundle

**Status:** in progress · **Depends on:** [M21](m21-visual-fidelity.md) · **Features:** 7 · [Roadmap](README.md)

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
  - The llvmpipe decision from the advisory trial shard's shader compile and Frame times. If it
    wins, the Chromium shards switch and the baselines are regenerated in one pull request.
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
- **No regressions:** the M21 Look Target baselines pass unchanged (or a llvmpipe re-acceptance is
  reviewed as a contact sheet in its own commit).
- **Definition of done:** the usual AGENTS.md checklist and `TOYART_E2E=1 deno task e2e` on all
  shards in CI.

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
- **llvmpipe baselines.** Switching renderers re-accepts every Chromium baseline at once. That
  happens in its own pull request with a contact sheet, never mixed with other visual changes.

## Related ADRs

[0117](../adr/0117-performance-budgets-in-one-file-checked-by-ci.md),
[0122](../adr/0122-soak-bots-are-protocol-clients.md),
[0126](../adr/0126-texture-bakes-and-the-generation-cache.md),
[0130](../adr/0130-ci-gate-and-correctness-without-timing.md); new ADRs listed under Deliverables.

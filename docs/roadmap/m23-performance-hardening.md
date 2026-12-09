# M23 Performance Hardening

**Status:** planned · **Depends on:** [M22](m22-ui-and-showcase-polish.md) · **Features:** 8 · [Roadmap](README.md)

## Goal

The finished look of M21 and the showcase games of M22 run inside the M18 budgets with headroom,
not by raised caps:

- Draw calls fall back under the PERF-01 limits of the Budget File on every Look Target, starter
  and demo Level.
- Phones hold 30 fps at `low` without long Frames.
- A cold first playable Frame stays within PERF-03 on real GPUs, and every CI shard finishes in
  minutes.
- The eager bundle returns under its 80 kB cap, and generation stays cheap on low-end CPUs.

Every criterion is measured against `tools/perf/budgets.json` with the M22 Starter Templates and
demo as the workload.

## Why now

M21's real-GPU measurements met most budgets but left structural misses that M21 fixed only by
raising limits or by moving work out of CI:

- **Draw calls.** The Look Target glade draws 336 calls at `high` against the 300 desktop limit.
  Impostor owners now draw per owner instead of in their Chunk's Static Batch (an M21 integration
  fix, so the Impostor renderer can find, hide and dither their meshes). Inverted-hull outlines
  and two shadow cascades multiply what is left.
- **Mobile.** The mobile proxy (390 × 844, 4× CPU, `low`) measured 26–27.5 fps against 30 with
  rare 250 ms Frames. M21 traced those Frames to the Level load and judges `probe:fps` on its
  measuring window only, where the Look Targets pass at 30.0 fps. The heavier M22 showcase Levels
  and a real phone have no headroom left.
- **Load and CI.** A cold open of a Look Target at `high` takes 93–350 s on SwiftShader, so M21
  split its shards per Level. PERF-03 is judged on the real GPU by hand.
- **Bundle.** The eager growth since M05 is 87.9 kB; M21 raised the `check:bundle` cap from 80 to
  90 kB. What stays eager is what the M21 contract allows: moving it changes synchronous APIs.
- **Generation.** Mesh Detail measures 4.9 ms for 6,000 vertices against a 4 ms budget; M21 set
  the budget to 5 ms. The Generation Pool and the bakes have not been paced for low-end CPUs.

Raised caps are acceptable for one milestone, not for 1.0. The bundle moves change synchronous
public APIs, and the batching changes renderer internals the release candidate would otherwise
freeze, so they land before M19. The workload has to be the M22 showcase games: they are the
release candidate's test content and the heaviest Levels the engine ships.

## Scope

| Area        | Feature IDs               | Notes                                                                                                                                                                               |
| ----------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draw calls  | PERF-15, PERF-16, PERF-17 | Impostor owners batched per species and Chunk with per-instance fade and hidden state; outline hulls out of shadow passes and small casters out of the far cascade; per-pass report |
| Mobile      | PERF-18                   | 30 fps at `low` in the mobile proxy and on a real phone; no Frame over 50 ms after warm-up                                                                                          |
| Load and CI | PERF-19, PERF-20          | Cold first playable Frame on real GPUs and the warm-cache ratio per showcase Level; every SwiftShader e2e shard under 8 minutes                                                     |
| Bundle      | PERF-21                   | Eager growth since M05 back under the 80 kB cap by moving Style v3 resolution, Component registration, automation members and post-join net code behind lazy entries                |
| Generation  | PERF-22                   | Mesh Detail back to 4 ms for 6,000 vertices; Generation Pool size and bake pacing for low-end CPUs                                                                                  |

## Deliverables

- **Measurement first (PERF-17):**
  - A per-pass breakdown in `__toyart.perf()` and `game.profiler`: draw calls, triangles and
    pipelines for the scene, each shadow cascade, outline hulls, Impostor cards, the Grass Field,
    Decals and post, summing to the existing totals.
  - `frame_budget.e2e.ts` prints the breakdown of every case and names the largest pass when a case
    fails.
  - A baseline table of every showcase Level (Look Targets, the three starters, the demo Levels)
    at `low` and `high`, recorded on this page before any optimisation lands.
- **Impostor owner batching (PERF-15):**
  - Near Impostor owners of one species and Chunk share one instanced draw per part again. Each
    instance carries its Impostor fade and a hidden flag as instance attributes, so the Impostor
    renderer dithers or hides one owner without its own draw and without a new pipeline.
  - The renderer finds an owner's instance by Stable ID through an owner index, not through
    `userData.entityId` on a mesh.
  - Outline hulls of batched owners follow the same instance state.
- **Shadow and outline passes (PERF-16):**
  - Outline hulls never render into a shadow map; a test checks the shadow pass list.
  - The far cascade skips casters whose bounding sphere covers less than a minimum share of a
    cascade texel block (a Quality-scaled threshold in the Style or Quality data, not a constant).
  - The Grass Field and Impostor cards keep their own shadow rules (contact shadows, no cascade
    casting at `low`).
- **Mobile frame stability (PERF-18):**
  - `probe:fps --mobile` gains a long-Frame check after warm-up: no Frame over 50 ms from
    `__toyart.state().ready` plus `generation.whenIdle()` to the end of a 60 s window.
  - Long Frames are attributed to a System, render pass, bake or garbage collection through the
    Long Animation Frames API where the browser has it, and the profiler's Frame trace elsewhere.
  - The fixes the attribution calls for (deferred work spread over Frames, fewer allocations,
    cheaper `low` passes), each with its own test.
  - A real-phone pass on the starters and the demo, recorded with the device model and browser.
- **Load (PERF-19):**
  - A headed real-GPU load probe (`probe:load`, or a `probe:fps` mode) that opens each showcase
    Level cold (`?nocache=1`) and warm and records the load report's phases.
  - Load-phase fixes the report calls for, such as pipeline warm-up in parallel with bakes, or
    Impostor atlases baked after the first playable Frame like Texture Bake misses.
- **CI time (PERF-20):**
  - Either a Generation Cache prewarm (a cache snapshot per backend and engine version, built once
    per CI run and seeded into each browser profile) or small CI Levels: reduced copies of each
    Look Target with the same Recipes and fewer placements, used by the e2e checks that do not
    need the full scene. The choice gets an ADR.
  - A shard duration report in CI and a check that fails a shard over 8 minutes.
- **Bundle (PERF-21):**
  - Style v3 resolution, the M21 Component definitions' registration, the automation members of
    `__toyart` and net code used only after a Room join behind lazy entries, with asynchronous
    seams where a synchronous API now loads code.
  - `ENTRY_GROWTH_CAP_BYTES` back to 80 kB in `check:bundle`, and the eager size in the Budget
    File re-accepted.
  - An upgrade page in `docs/upgrading/` for every changed synchronous API.
- **Generation on low-end CPUs (PERF-22):**
  - Mesh Detail back to ≤ 4 ms for a 6,000-vertex mesh in `mesh_detail_bench.ts`, with the mean
    AO error measured by a test and not above 0.023.
  - Generation Pool size from the Capability Report (cores and device memory), with a 4× CPU
    throttle bench.
  - A per-Frame bake budget, so Texture Bakes and Impostor bakes after the first playable Frame
    never push a Frame over the frame budget.
- **Contract and docs:**
  - The binding contract `docs/architecture/m23-runtime-api.md`.
  - ADRs for Impostor owner batching, shadow caster culling, the CI Level or cache prewarm choice
    and the lazy synchronous APIs.
  - `docs/performance.md` updated (per-pass report, long-Frame attribution, load probe), and
    `features.md` notes for PERF-01, PERF-03, PERF-06, PERF-10 and PERF-14.
- **CI and testing (ADR 0130 follow-ups):** M21's CI round already added the CI gate with its CI
  Failure Report, Timing Budgets recorded on pull requests and enforced nightly, isolated retries
  with the Quarantine List, new visual cases without a red run, single-shard dispatches and an
  advisory llvmpipe trial shard. M23 takes the rest:
  - **Renderer.** Decide on llvmpipe from the trial shard's shader compile and Frame times. If it
    wins, switch the Chromium shards and regenerate the baselines in one PR.
  - **An engine-owned ready signal.** One `__toyart` call covering every async queue (Texture Bakes,
    Impostors, Grass heights, Generation Pool jobs, pipeline compiles). Captures call it before and
    after, and fail loudly when work landed in between.
  - **Fewer browser tests.** Move logic checks into headless stepped-clock tests (`createTestWorld`,
    `RoomFixture`, a fake transport with seeded latency and loss), and keep e2e for what needs a
    browser.
  - **The Timing Budgets left in wall time get deterministic replacements:**
    - a server Tick stamp on Edit Layer ops for `world_edits`
    - the rooms step 1 walk in Ticks
  - **Shards by changed paths.** The `E2E plan` job picks shards from the changed files, always
    behind the CI gate, never with workflow-level path filters.
  - **A nightly timing history.** Keep every Timing Budget and benchmark of the nightly run, so a
    slow drift shows as a trend, not as one red night.

## Exit criteria

The workload is every Look Target Level, the three Starter Templates and the demo Levels of M22.
Limits are the values in `tools/perf/budgets.json`; no limit is raised in this milestone.

- **Draw calls:**
  - Every showcase Level stays at or below `limits.frame.desktopHigh.drawCalls` (300) at `high`
    and `limits.frame.mobileLow.drawCalls` (120) at `low` in `frame_budget.e2e.ts`. The Look
    Target glade at `high` (336 in M21) is one of the cases, and its entry in
    `DRAW_CALL_EXCEPTIONS` (`apps/sandbox/e2e/frame_budget_cases.ts`, a 350 ceiling until PERF-15)
    is removed.
  - `__toyart.perf()` reports draw calls per pass, and the passes sum to the total (unit and e2e
    test).
  - An Impostor owner that fades or hides does not add a draw call (render test), and no Impostor
    pop or seam appears in the M21 capture series.
  - No shadow map contains an outline hull (render test), and the far cascade draws fewer casters
    than the near one on the glade.
- **Mobile:**
  - Each showcase Level holds 30 fps at `low` in the mobile proxy (`probe:fps --mobile`, 390 ×
    844, 4× CPU) with no Frame over 50 ms after warm-up, recorded on this page.
  - The same holds on a real mid-range phone for each starter and the demo, recorded with the
    device model.
- **Load:**
  - The cold first playable Frame of each showcase Level is within `limits.load.firstPlayableMs`
    (5 s at 20 Mbit/s) on the reference desktop GPU, recorded on this page.
  - The warm cache keeps generation at or below `limits.generation.warmCacheRatio` (0.5) of the
    cold run for each showcase Level (`look_load.e2e.ts` and its starter cases).
  - Every SwiftShader e2e shard and `art-sheet` part finishes in under 8 minutes on CI, on three
    consecutive runs of `main`.
- **Bundle:** the eager growth since M05 is under 80 kB for the sandbox and the demo
  (`check:bundle` with the 80 kB cap), and `perf:check` passes with the re-accepted bundle
  baselines.
- **Generation:**
  - `mesh_detail_bench.ts` measures ≤ 4 ms for 6,000 vertices, and `bench:check` enforces it.
  - Under a 4× CPU throttle, no Frame after the first playable Frame passes 50 ms because of a
    bake or a Generation Pool result (mobile proxy trace).
- **No regressions:** the M21 Look Target baselines pass unchanged (or a re-acceptance is reviewed
  as a contact sheet in its own commit), and PERF-01, PERF-02, PERF-13 and PERF-14 still pass.
- **Definition of done:** the usual AGENTS.md checklist, `template:smoke --mode run` for every
  Starter Template, and `TOYART_E2E=1 deno task e2e` on all shards.

## Demo

- Open the glade at `high` with the F3 profiler as an editor panel: draw calls per pass, the total
  under 300.
- Fade a ring of Impostor owners in and out and watch the draw count stay flat.
- Open the `toyart-openworld` starter on a phone at `low`: 30 fps and a flat frame-time graph after
  loading.
- Show the CI run: every shard under 8 minutes, `check:bundle` at the 80 kB cap.

## Dependencies

M22 (the showcase starters and demo are the workload; M21 through it: Impostors, cascades, Texture
Bakes, pipeline warm-up, the Look Targets). M18 (the Budget File, `probe:fps`, `bench:check`, the
mobile and frame-budget shards, Adaptive Quality).

The measurement deliverables (PERF-17, the CI shard report of PERF-20) and the bundle moves
(PERF-21) need no showcase content and may start while M22 is in progress.

## Risks / open questions

- **Batching and fades.** Per-instance fade must not add a pipeline (M21 invariant I2) or bring
  back the Impostor bug M21 fixed (meshes the Impostor renderer could not find). The owner index
  needs tests for owners that move, despawn or change species.
- **Shadow culling pops.** Culling small casters from the far cascade can make shadows appear at
  the cascade split. Pick the threshold so the cut is under a texel at the split, and check it in a
  capture.
- **Synchronous APIs become asynchronous.** Style resolution and Component registration are used
  at startup by every Game. Each change needs an upgrade page, a migration path for Games that call
  them early, and `toyart-game` as the canary. If a move would break the API more than it saves,
  record the remaining eager growth and decide with the owner instead of raising the cap silently.
- **Which phone.** The Reference Hardware phone is a low-end class (4 GB, WebGL2 only). A real
  mid-range phone is easier to obtain and is what this milestone names; the owner decides whether
  the Reference Hardware moves to a mid-range class or both are recorded.
- **CI prewarm validity.** A cache snapshot must be keyed by backend and engine version like the
  live cache, or the cold-path tests stop testing the cold path. Cold checks keep `?nocache=1`.
- **Real-GPU numbers are manual.** Desktop and phone measurements cannot run in CI; they are
  recorded on this page as in M18 and M21, never estimated.
- **Scope pressure.** PERF-20 and PERF-22 are Should and may slip to v1.x before a Must slips; the
  raised M21 values stay in the Budget File with a note if they do.

## Related ADRs

[0036](../adr/0036-outline-methods.md),
[0078](../adr/0078-generated-meshes-carry-palette-slots-and-render-instanced-or-merged.md),
[0079](../adr/0079-cosmetic-generation-runs-in-a-module-worker-pool.md),
[0117](../adr/0117-performance-budgets-in-one-file-checked-by-ci.md),
[0119](../adr/0119-adaptive-quality-resolution-first-then-quality-steps.md),
[0126](../adr/0126-texture-bakes-and-the-generation-cache.md),
[0127](../adr/0127-grass-field-and-impostors.md); new ADRs listed under Deliverables.

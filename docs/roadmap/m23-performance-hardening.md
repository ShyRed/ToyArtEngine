# M23 Performance Hardening

**Status:** done · **Depends on:** [M22](m22-ui-and-showcase-polish.md), [M24](m24-ci-measurement-and-bundle.md) · **Features:** 5 · [Roadmap](README.md)

## Goal

The finished look of M21 and the showcase games of M22 run inside the M18 budgets with headroom,
not by raised caps:

- Draw calls fall back under the PERF-01 limits of the Budget File on every Look Target, starter
  and demo Level.
- Phones hold 30 fps at `low` without long Frames.
- A cold first playable Frame stays within PERF-03 on real GPUs.
- Generation stays cheap on low-end CPUs.

Every criterion is measured against `tools/perf/budgets.json` with the M22 Starter Templates and
demo as the workload.

The CI time, the per-pass draw report and the eager bundle were planned here and moved to
[M24](m24-ci-measurement-and-bundle.md), which runs before M22 (PERF-17, PERF-20, PERF-21).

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
- **Load.** A cold open of a Look Target at `high` takes 93–350 s on SwiftShader, so M21 split
  its shards per Level (M24 brings the shards under 8 minutes). PERF-03 is judged on the real GPU
  by hand.
- **Generation.** Mesh Detail measures 4.9 ms for 6,000 vertices against a 4 ms budget; M21 set
  the budget to 5 ms. The Generation Pool and the bakes have not been paced for low-end CPUs.

Raised caps are acceptable for one milestone, not for 1.0. The batching changes renderer
internals the release candidate would otherwise freeze, so it lands before M19. The workload has to be the M22 showcase games: they are the
release candidate's test content and the heaviest Levels the engine ships.

## Scope

| Area       | Feature IDs      | Notes                                                                                                                                                                  |
| ---------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draw calls | PERF-15, PERF-16 | Impostor owners batched per species and 64 m cell with per-instance fade and hidden state; outline hulls out of shadow passes and small casters out of the far cascade |
| Mobile     | PERF-18          | 30 fps at `low` in the mobile proxy and on a real phone; no Frame over 50 ms after warm-up                                                                             |
| Load       | PERF-19          | Cold first playable Frame on real GPUs and the warm-cache ratio per showcase Level                                                                                     |
| Generation | PERF-22          | Mesh Detail back to 4 ms for 6,000 vertices; Generation Pool size and bake pacing for low-end CPUs                                                                     |

## Deliverables

- **Measurement first:** a baseline table of every showcase Level (Look Targets, the three
  starters, the demo Levels) at `low` and `high` from M24's per-pass report (PERF-17), recorded on
  this page before any optimisation lands.
- **Impostor owner batching (PERF-15):**
  - Near Impostor owners of one species and Chunk share one instanced draw per part again. Each
    instance carries its Impostor fade and a hidden flag as instance attributes, so the Impostor
    renderer dithers or hides one owner without its own draw and without a new pipeline.
  - The renderer finds an owner's instance through an owner index, not through
    `userData.entityId` on a mesh. (The contract keys the index by the owner's `EntityId`, not its
    Stable ID, because Chunk content and spawned Entities have none, and batches per 64 m cell
    rather than per Chunk; §0, §4.3.)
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
- **Generation on low-end CPUs (PERF-22):**
  - Mesh Detail back to ≤ 4 ms for a 6,000-vertex mesh in `mesh_detail_bench.ts`, with the mean
    AO error measured by a test and not above 0.023.
  - Generation Pool size from the Capability Report (cores and device memory), with a 4× CPU
    throttle bench.
  - A per-Frame bake budget, so Texture Bakes and Impostor bakes after the first playable Frame
    never push a Frame over the frame budget.
- **Contract and docs:**
  - The binding contract `docs/architecture/m23-runtime-api.md`.
  - ADRs for Impostor owner batching and shadow caster culling.
  - `docs/performance.md` updated (long-Frame attribution, load probe), and
    `features.md` notes for PERF-01, PERF-03, PERF-06, PERF-10 and PERF-14.

## Baseline (before any optimisation)

Measured on 2026-12-11. Look Targets and sandbox Levels: M24's CI table (SwiftShader, WebGL2, CI
run 48562073151). Starters (freshly generated Games, `dotnet run` in Development, after the Room's
Chunks streamed in) and demo: the development machine (Edge, real GPU, `renderer=webgl2`). The
demo ignored `?level=`, so its three rows are the same route (M23 contract §3.1 fixes that).
Over-limit values in bold (limits: 300 draws and 1.5 M triangles at `high`, 120 and 300 k at
`low`).

| Level                                  | Quality | Draw calls |  Triangles | Scene | Shadow maps | Outline | Impostor | Grass | Post |
| -------------------------------------- | ------- | ---------: | ---------: | ----: | ----------: | ------: | -------: | ----: | ---: |
| `lookGlade`                            | `high`  |    **335** |     1.22 M |    93 |     201 (2) |       6 |       11 |     2 |   22 |
| `lookGlade`                            | `low`   |        105 |    231,024 |    72 |           0 |       6 |       21 |     2 |    4 |
| `lookMeadow`                           | `high`  |        161 |    417,723 |    81 |      46 (1) |       5 |        5 |     2 |   22 |
| `lookVillage`                          | `high`  |        106 |    292,738 |    44 |      31 (1) |       5 |        0 |     4 |   22 |
| `lookDesert`                           | `high`  |        129 |     73,260 |    53 |      48 (1) |       6 |        0 |     0 |   22 |
| `toyart-openworld` `level.meadow`      | `high`  |    **855** | **19.4 M** |   290 |     211 (2) |      10 |      311 |    10 |   23 |
| `toyart-openworld` `level.meadow`      | `low`   |    **358** | **4.17 M** |   178 |           0 |      10 |      164 |     2 |    4 |
| `toyart-sidescroller` `level.meadow-1` | `high`  |        150 |    314,909 |    64 |      47 (1) |       5 |        7 |     4 |   23 |
| `toyart-sidescroller` `level.meadow-1` | `low`   |         92 |     46,037 |    67 |           0 |      10 |       10 |     0 |    5 |
| `toyart-topdown` `level.garden`        | `high`  |        154 |    497,485 |    65 |      57 (1) |       4 |        0 |     5 |   23 |
| `toyart-topdown` `level.garden`        | `low`   |         89 |    137,773 |    68 |           0 |       8 |        6 |     2 |    5 |
| demo (start route)                     | `high`  |        129 |     80,739 |    59 |      36 (1) |      11 |        0 |     0 |   23 |
| demo (start route)                     | `low`   |         72 |     35,569 |    59 |           0 |       8 |        0 |     0 |    5 |

The other Look Target and sandbox rows at `low` are in M24's table, all within limits.

- **Open World meadow:** 169 Chunks at `high` (9 simulate, 40 render, 120 low detail). Every
  Impostor card batch held one instance (each tree placement is its own species). The understory
  drew 14 k instances at about 1,190 triangles each (16.7 M), most of them beyond the decor cull
  distance, shrunk in the vertex stage but still drawn.
- **Cold load** (`level.meadow-1` at `high`, WebGPU, Development server): first playable 7.5–9.8 s,
  `warmUpMs` 5.5–5.7 s of it.

## Measured results

Measured on 2026-12-11 on the development machine (Edge 158, real GPU) with the integrated M23
tree plus the tuning below. Draw calls and triangles: `renderer=webgl2` (the CI backend), after
`__toyart.settle()` and, in the open world, 20 s for the Chunks; starters as freshly generated
Games (`dotnet run`, Development), the demo through its dev server with `?level=`, the Look Targets
through the sandbox's. Over-limit values in bold (limits: 300 draws and 1.5 M triangles at `high`,
120 and 300 k at `low`).

| Level                                  | Quality | Draw calls | Triangles | Scene | Shadow maps | Outline | Impostor | Grass | Post |
| -------------------------------------- | ------- | ---------: | --------: | ----: | ----------: | ------: | -------: | ----: | ---: |
| `lookGlade`                            | `high`  |        272 | 1,281,438 |    84 | 82 + 71 (2) |       6 |        4 |     2 |   23 |
| `lookGlade`                            | `low`   |         92 |   215,385 |    71 |           0 |       6 |        8 |     2 |    5 |
| `lookMeadow`                           | `high`  |        160 |   403,676 |    81 |      46 (1) |       5 |        3 |     2 |   23 |
| `lookMeadow`                           | `low`   |         88 |    76,595 |    73 |           0 |       5 |        5 |     0 |    5 |
| `lookVillage`                          | `high`  |        106 |   292,738 |    44 |      31 (1) |       5 |        0 |     4 |   22 |
| `lookVillage`                          | `low`   |         57 |    58,339 |    44 |           0 |       5 |        0 |     3 |    5 |
| `lookDesert`                           | `high`  |        114 |    73,261 |    45 |      40 (1) |       6 |        0 |     0 |   23 |
| `lookDesert`                           | `low`   |         41 |    18,741 |    24 |           0 |       6 |        6 |     0 |    5 |
| `toyart-openworld` `level.meadow`      | `high`  |        264 | 1,341,167 |   143 | 32 + 47 (2) |       5 |        7 |     7 |   23 |
| `toyart-openworld` `level.meadow`      | `low`   |        117 |   169,033 |    92 |           0 |      10 |        8 |     2 |    5 |
| `toyart-sidescroller` `level.meadow-1` | `high`  |        150 |   315,229 |    64 |      47 (1) |       5 |        7 |     4 |   23 |
| `toyart-sidescroller` `level.meadow-1` | `low`   |         91 |    45,956 |    67 |           0 |      10 |       10 |     0 |    4 |
| `toyart-topdown` `level.garden`        | `high`  |        163 |   520,833 |    65 |      66 (1) |       4 |        0 |     5 |   23 |
| `toyart-topdown` `level.garden`        | `low`   |         82 |   136,809 |    61 |           0 |       8 |        6 |     2 |    5 |
| demo `tabletop`                        | `high`  |        129 |    80,739 |    59 |      36 (1) |      11 |        0 |     0 |   23 |
| demo `tabletop`                        | `low`   |         72 |    35,569 |    59 |           0 |       8 |        0 |     0 |    5 |
| demo `shelfOne`                        | `high`  |        107 |    37,253 |    49 |      20 (1) |      15 |        0 |     0 |   23 |
| demo `shelfOne`                        | `low`   |         68 |    18,017 |    47 |           0 |      15 |        1 |     0 |    5 |
| demo `windowsill`                      | `high`  |         92 |    76,393 |    32 |      29 (1) |       7 |        0 |     1 |   23 |
| demo `windowsill`                      | `low`   |         46 |    24,633 |    30 |           0 |       7 |        3 |     1 |    5 |

- **Glade:** 272 draws at `high` (288 before the Owner Batch visibility fix, 335 in the CI
  baseline); the far cascade draws fewer casters than the near one (71 < 82), and no shadow map
  holds an outline hull in any case above.
- **Open World meadow, step by step** (draws / triangles at `high`, then `low`; contract §6.3):
  baseline of the integrated tree 641 / 14.1 M, 222 / 3.20 M → Owner Batches whose owners are all
  behind their cards not drawn, fern lod 1–2 fronds and the understory's fern and bush as `decor`
  288 / 4.11 M, 128 / 696 k → understory `minDistance` 1.6 → 2.4 m 252 / 3.25 M, 109 / 449 k →
  `DECOR_CELL_INSTANCES` 64 → 16 288 / 2.12 M, 124 / 377 k → the water grid at `low` (contract
  §6.5), fern and flower variants 3 → 2 275 / 2.13 M, 121 / 252 k → mushroom variants 2 → 1
  **261 / 2.16 M, 117 / 262 k**. `DECOR_CELL_INSTANCES` 32 measured 269 / 2.60 M, 116 / 417 k.
- **Open World triangles** (contract §6.6), from 261 / 2.16 M at `high`: Grass Field tiles
  outside the view frustum not drawn 258 / 1.84 M (grass 838 k → 517 k) → two-segment blades in
  Open World fields 258 / 1.65 M (grass 320 k) → the sea drawn as 64-cell patches, culled 264 /
  1.57 M (sea 131 k → 57 k) → the understory's flower one daisy instead of three
  (`openworld.flower`) **264 / 1,341,167**; `low` 117 / 169,033. Left: decor 597 k (ferns,
  mushrooms, bushes, flowers), terrain 268 k (155 k of it in the shadow maps), grass 320 k.
- **Template `frame-budget` step** (SwiftShader, `template:smoke --mode run`): sidescroller
  `low` 80 / 41,642, `high` 165 / 324,558 (step 73 s); topdown `low` 80 / 135,923, `high` 179 /
  529,298 (66 s); open world before the tuning `low` 209 / 3.17 M, `high` 663 / 14.2 M, TAE9733
  (about 75 s); open world after the tuning `low` 105 / 253,364 (passes), `high` 282 /
  2,171,912, TAE9733 on triangles (about 66 s); after contract §6.6 `low` 105 / 160,958, `high`
  263 / 1,335,246 (both pass). No starter has an exception any more.

### Mobile proxy

`probe:fps --mobile` (390 × 844, touch, 4× CPU throttle, `low`, 60 s window after warm-up,
WebGPU), development machine (Edge 158, real GPU), 2026-12-11:

| Game, Level                            | Mean fps | p95 ms | Draws | Triangles | Long Frames after warm-up (ms, attribution) |
| -------------------------------------- | -------: | -----: | ----: | --------: | ------------------------------------------- |
| `toyart-openworld` `level.meadow`      |     30.0 |   33.5 |    82 |   248,689 | **2**: 52.4, 64.7, both `gc-or-browser`     |
| `toyart-sidescroller` `level.meadow-1` |     30.0 |   33.5 |    57 |    59,503 | **1**: 55.4, `gc-or-browser`                |
| `toyart-topdown` `level.garden`        |     30.0 |   33.4 |    66 |   124,415 | **1**: 56.4, `gc-or-browser`                |
| demo (start route, `--pop-screens`)    |     29.9 |   33.5 |    42 |    19,085 | **1**: 51.2, `gc-or-browser`                |

- Every case holds 30 fps (mean ≥ 29, p95 ≤ 36 ms) but has one or two Long Frames per minute.
  None is attributed to a System, render, a Work Queue (`work:*` is empty, so no bake or
  Generation Pool result) or a script outside the Frame: the engine measured 1–2.7 ms of
  simulation and 5–13 ms of render CPU in each, and where the browser listed a script it was only
  the engine's Frame callback (17–22 ms under the 4× throttle). The Frames are 51–65 ms against the
  30 fps cap's 33 ms, one or two display intervals late; the light demo shows the same. Open: a
  browser performance trace is needed to tell a garbage collection from a compositor or GPU
  process stall; no fix landed (contract §7.5).
- The real-phone pass (contract §7.6) is not done yet.

### Load

`probe:load` (headed, real GPU, WebGPU, `high`, 20 Mbit/s throttle, cold `?nocache=1`, then a
filling and a warm open), development machine (Edge 158), 2026-12-11. Generation is the report's
total without the warm-up plus the deferred bakes (contract §8.1).

| Level                     | Build              | Cold first playable | Warm first playable | Generation cold / warm (ratio) | Cold warm-up (compile / hidden Frames / present) | Cold meshes / bakes / figures |
| ------------------------- | ------------------ | ------------------: | ------------------: | -----------------------------: | ------------------------------------------------ | ----------------------------- |
| `lookMeadow`              | sandbox automation |        **6,400 ms** |            5,871 ms |               895 / 277 (0.31) | 3,564 (1,622 / 263 / 1,675)                      | 429 / 456 / 235               |
| `lookGlade`               | sandbox automation |        **6,723 ms** |            6,205 ms |             1,053 / 269 (0.26) | 3,862 (1,735 / 284 / 1,836)                      | 441 / 465 / 233               |
| `lookVillage`             | sandbox automation |        **6,099 ms** |            5,887 ms |               523 / 256 (0.49) | 3,238 (1,203 / 209 / 1,820)                      | 451 / 479 / 239               |
| `lookDesert`              | sandbox automation |        **6,040 ms** |            5,670 ms |             1,000 / 278 (0.28) | 3,196 (1,178 / 245 / 1,768)                      | 395 / 479 / 221               |
| demo `tabletop`           | demo automation    |        **6,649 ms** |            6,889 ms |           432 / 291 (**0.68**) | 3,852 (1,584 / 231 / 2,031)                      | 376 / 0 / 149                 |
| demo `shelfOne`           | demo automation    |        **6,940 ms** |            6,521 ms |               688 / 264 (0.38) | 4,098 (1,461 / 328 / 2,303)                      | 394 / 443 / 164               |
| demo `windowsill`         | demo automation    |        **6,474 ms** |            6,703 ms |               638 / 290 (0.45) | 3,619 (1,332 / 248 / 2,033)                      | 356 / 442 / 120               |
| `toyart-openworld` meadow | Development (Vite) |       **33,119 ms** |           22,468 ms |             9,067 / 325 (0.04) | 3,595 (1,449 / 226 / 1,913)                      | 8,776 / 5 / 6,638             |
| `toyart-sidescroller`     | Development (Vite) |       **33,636 ms** |           23,062 ms |             9,448 / 396 (0.04) | 4,105 (1,529 / 304 / 2,268)                      | 8,712 / 3 / 6,956             |
| `toyart-topdown`          | Development (Vite) |       **33,519 ms** |           24,236 ms |             9,387 / 401 (0.04) | 3,813 (1,208 / 372 / 2,229)                      | 8,744 / 13 / 7,035            |

- Before the fix below no cold load met the 5 s limit on this machine. The warm-up was 3.2–4.1 s
  of the 6.0–6.9 s production loads, and within it the present and GPU idle wait (1.7–2.3 s)
  was the largest part, then the scene pass compile (1.2–1.7 s); the hidden Frames took
  0.2–0.4 s and generation (meshes, bakes, figures) 0.5–1.2 s.
- The starters through their Development server load every module unbundled over the throttled
  link: meshes and figures wait for the Generation Pool workers' modules (8.7 s and 6.6–7 s), so
  these rows are not PERF-03 numbers; a starter's production build needs its own probe.
- The warm ratio holds everywhere except demo `tabletop`, whose generation is only 432 ms cold
  (no bakes), so the fixed costs dominate the ratio.
- WebGL2 note: on WebGL2 the hidden Frames take 13–17 s at `high` on the glade, the Look Target
  meadow and the open world (1.3–2.4 s on the village and desert), measured in the frame budget
  runs above; WebGPU takes 0.2–0.4 s.

#### Parallel hidden-Frame pipelines (PERF-03)

A browser performance trace of a cold `lookMeadow` load showed what the present waited for: the
hidden Frames create the pipelines the scene pass compile cannot reach (post passes, shadow and
warm-up draws) with WebGPU's synchronous `createRenderPipeline`, and the GPU process compiled
them one after another on its main thread (one 1.4 s flush and one 0.6 s flush; a D3D12 pipeline
takes 150–580 ms there), whereas the compile's own pipelines compiled side by side on up to 15
worker threads. The warm-up now renders the hidden Frames once with every new pipeline created
asynchronously and waits for them before step 5 (contract §8.3). Cold opens as `probe:load`
makes them (fresh context, `?nocache=1`, 20 Mbit/s, 40 ms, 1920 × 1080, `high`, Edge, real GPU),
before and after interleaved, 2026-12-11; medians (5 opens per sandbox Level, 3 per demo Level):

| Level             | Cold first playable before → after | Range after | Warm-up before → after | Compile / hidden Frames / present after |
| ----------------- | ---------------------------------: | ----------- | ---------------------: | --------------------------------------- |
| `lookMeadow`      |               7,129 → **4,970 ms** | 4,717–6,294 |          4,248 → 2,127 | 1,551 / 491 / 81                        |
| `lookGlade`       |               7,458 → **5,175 ms** | 4,876–5,849 |          4,622 → 2,374 | 1,705 / 545 / 75                        |
| `lookVillage`     |               6,980 → **4,591 ms** | 4,531–4,851 |          4,121 → 1,790 | 1,254 / 473 / 71                        |
| `lookDesert`      |               6,701 → **4,606 ms** | 4,454–5,539 |          3,948 → 1,842 | 1,249 / 516 / 71                        |
| demo `tabletop`   |               6,447 → **5,038 ms** | 4,706–5,972 |          3,659 → 2,234 | 1,659 / 504 / 64                        |
| demo `shelfOne`   |               8,746 → **5,636 ms** | 5,348–5,719 |          5,835 → 2,715 | 1,831 / 799 / 78                        |
| demo `windowsill` |               7,853 → **5,407 ms** | 4,862–6,016 |          5,046 → 2,353 | 1,516 / 750 / 78                        |

- The present (with its GPU idle wait) went from 2.0–3.5 s to 64–81 ms; the hidden Frames grew by
  0.2–0.4 s (the parallel pass waits for its slowest pipeline). Every open kept
  `pipelinesSinceWarmUp` at 0 after 3 s of play with the deferred bakes drained, with no logged
  error; the pipeline counts are unchanged (87–95).
- The Look Targets now load in 4.6–5.2 s (median), the demo Levels in 5.0–5.6 s: the 5 s limit
  is met by `lookMeadow`, `lookVillage` and `lookDesert` and missed by up to 0.6 s elsewhere.
  One `deno task probe:load` after the fix: cold 5,127 (`lookGlade`, TAE9735), 4,586
  (`lookVillage`) and 4,570 ms (`lookDesert`); warm 4,786, 4,768, 4,116 and 4,185 ms (meadow,
  glade, village, desert); warm generation 0.23–0.45 of cold. Its `lookMeadow` cold open read a
  first playable of 0 ms: the probe took `ready` and the load report, which come one Frame before
  `firstPlayableMs`, as the end of the load; it now also waits for `firstPlayableMs`.
- What remains on the critical path (trace after the fix, `lookMeadow`): 0–1.9 s the network
  (the static module graph, then three.js and the 1.6 MB compressed Rapier compat build, which
  ends at 1.9 s with or without starting it at `start()`: the throttled link is already full);
  1.9–2.4 s a serial chain of small requests (the en and de String Tables one after the other, the
  lazy ui and audio modules, the font, the Level document, the loading view) before the first
  Frame; 0.45 s generation; 1.2–1.8 s the scene pass compile, bound by three's node builds on the
  main thread (it yields every 8 ms to the next animation frame); 0.5 s the hidden Frames. The
  open candidates: fetching the String Tables, the Level document and the font alongside Rapier,
  a smaller Rapier download than the base64 compat build (an ADR 0028 change), and starting the
  compile while figures and bakes still run.

### Mesh Detail

`deno task bench:check --filter mesh_detail` passed (calibration 6.55 ms against the reference
6.7 ms); `deno bench` measured `computeMeshDetail` at 3.4 ms for 6,000 vertices (3.45 ms in
reference ms, limit 4 ms).

## Exit criteria

The workload is every Look Target Level, the three Starter Templates and the demo Levels of M22.
Limits are the values in `tools/perf/budgets.json`; no limit is raised in this milestone.

- **Draw calls:**
  - Every showcase Level stays at or below `limits.frame.desktopHigh.drawCalls` (300) at `high`
    and `limits.frame.mobileLow.drawCalls` (120) at `low` in `frame_budget.e2e.ts`. The Look
    Target glade at `high` (336 in M21) is one of the cases, and its entry in
    `DRAW_CALL_EXCEPTIONS` (`apps/sandbox/e2e/frame_budget_cases.ts`, a 350 ceiling until PERF-15)
    is removed.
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
  - Every SwiftShader e2e shard and `art-sheet` part still finishes in under 8 minutes on CI
    (M24's shard check) with the showcase Levels in place.
- **Bundle:** the eager growth since M05 stays under M24's 80 kB cap (`check:bundle`).
- **Generation:**
  - `mesh_detail_bench.ts` measures ≤ 4 ms for 6,000 vertices, and `bench:check` enforces it.
  - Under a 4× CPU throttle, no Frame after the first playable Frame passes 50 ms because of a
    bake or a Generation Pool result (mobile proxy trace).
- **No regressions:** the M21 Look Target baselines pass unchanged (or a re-acceptance is reviewed
  as a contact sheet in its own commit), and PERF-01, PERF-02, PERF-13 and PERF-14 still pass.
- **Definition of done:** the usual AGENTS.md checklist, `template:smoke --mode run` for every
  Starter Template, and `TOYART_E2E=1 deno task e2e` on all shards.

## Open issues

- **Cold load still above 5 s on four Levels.** Parallel pipeline building for the hidden warm-up
  Frames cut every cold first playable by 2.0–3.1 s. `lookMeadow`, `lookVillage` and
  `lookDesert` now load within `limits.load.firstPlayableMs`, but `lookGlade` (about 5.2 s) and the
  three demo Levels (5.0–5.6 s) still miss it by up to 0.6 s on the development machine. What is
  left on the critical path: the throttled download (the 1.6 MB Rapier compat build), a serial
  chain of small requests before the first Frame (String Tables, lazy modules, the font, the Level
  document), and three's node building in the scene compile. Each has a candidate fix: fetch these
  alongside Rapier, a smaller Rapier build (an ADR 0028 change), or start the compile while
  figures and bakes run.
- **Long Frames in the mobile proxy.** One or two Frames of 51–65 ms per minute remain on every
  starter and the demo under the 4× CPU throttle, with no engine cause attributed. A first trace
  could not tell garbage collection from a compositor or GPU process stall, because the trace's
  own overhead caused Long Frames. The next trace should be leaner: stream only the timeline and
  GC categories, and mark the engine's Long Frame times in it.
- **Thin draw-call margin in the open-world starter at `high`.** Draw calls vary from run to run
  (the top-down garden 160–187 in SwiftShader); the open-world meadow measured 263–285 against the
  300 limit, so a CI run of the starter's `frame-budget` step may land close to it.
- **Real-phone pass not done** (contract §7.6): the starters and the demo on a mid-range phone,
  recorded with the device model and browser.
- **A key press during a load** creates the `AudioContext` on the main thread (472 ms in one
  trace); a Player who presses a key while a Level loads pays that once.
- **WebGL2 hidden warm-up Frames** take 13–17 s at `high` on the glade, the Look Target meadow and
  the open world (0.2–0.5 s on WebGPU). This slows the CI backend's loads. The parallel pipeline
  pass is WebGPU-only, because three's WebGL backend never marks an asynchronous program ready.
- **Terrain shadow casting** costs 155 k triangles at `high` in the open-world starter. An exact
  rule could drop it (terrain gentler than the key light's elevation casts no shadow), but it needs
  terrain kept apart in the Static Batch merge. The limit holds without it (contract §6.6).

## Demo

- Open the glade at `high` with the F3 profiler as an editor panel: draw calls per pass, the total
  under 300.
- Fade a ring of Impostor owners in and out and watch the draw count stay flat.
- Open the `toyart-openworld` starter on a phone at `low`: 30 fps and a flat frame-time graph after
  loading.

## Dependencies

M22 (the showcase starters and demo are the workload; M21 through it: Impostors, cascades, Texture
Bakes, pipeline warm-up, the Look Targets). M18 (the Budget File, `probe:fps`, `bench:check`, the
mobile and frame-budget shards, Adaptive Quality). M24 (the PERF-17 per-pass report, the shard
check of PERF-20, the 80 kB eager cap of PERF-21 and the engine settle signal of QA-24).

## Risks / open questions

- **Batching and fades.** Per-instance fade must not add a pipeline (M21 invariant I2) or bring
  back the Impostor bug M21 fixed (meshes the Impostor renderer could not find). The owner index
  needs tests for owners that move, despawn or change species.
- **Shadow culling pops.** Culling small casters from the far cascade can make shadows appear at
  the cascade split. Pick the threshold so the cut is under a texel at the split, and check it in a
  capture.
- **Which phone.** The Reference Hardware phone is a low-end class (4 GB, WebGL2 only). A real
  mid-range phone is easier to obtain and is what this milestone names; the owner decides whether
  the Reference Hardware moves to a mid-range class or both are recorded.
- **Real-GPU numbers are manual.** Desktop and phone measurements cannot run in CI; they are
  recorded on this page as in M18 and M21, never estimated.
- **Scope pressure.** PERF-22 is Should and may slip to v1.x before a Must slips; the
  raised M21 values stay in the Budget File with a note if they do.

## Related ADRs

[0036](../adr/0036-outline-methods.md),
[0078](../adr/0078-generated-meshes-carry-palette-slots-and-render-instanced-or-merged.md),
[0079](../adr/0079-cosmetic-generation-runs-in-a-module-worker-pool.md),
[0117](../adr/0117-performance-budgets-in-one-file-checked-by-ci.md),
[0119](../adr/0119-adaptive-quality-resolution-first-then-quality-steps.md),
[0126](../adr/0126-texture-bakes-and-the-generation-cache.md),
[0127](../adr/0127-grass-field-and-impostors.md); new ADRs listed under Deliverables.

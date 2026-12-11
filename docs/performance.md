# Performance

How ToyArtEngine keeps its performance budgets: the budget file, the reference hardware, profiling,
the per-pass draw report, the showcase draw calls, the settle signal, the probes, the benchmarks,
the soak, CI time and the manual release checklist. The binding contracts are
[M18 runtime API](architecture/m18-runtime-api.md) §4, §15, §16 and §17; for the per-pass
report, the settle signal and CI time, [M24 runtime API](architecture/m24-runtime-api.md) §3, §4,
§7, §8 and §9; and for the showcase frame budgets, Long Frames, `probe:load` and generation on
low-end CPUs, [M23 runtime API](architecture/m23-runtime-api.md) §3 and §5 to §9.

## Budgets

Every limit lives in one file, `tools/perf/budgets.json` (read by `readBudgets` in
`tools/perf/budgets.ts`). It holds three parts:

- `limits`: absolute budgets, edited by hand in a reviewed change.
  - Frame, desktop `high`: 60 fps, simulation ≤ 4 ms, render CPU ≤ 6 ms, ≤ 300 draw calls,
    ≤ 1.5 M triangles, with 63 Remote Copies.
  - Frame, mobile `low`: 30 fps, ≤ 120 draw calls, ≤ 300 k triangles, with 15 Remote Copies.
  - Long Frame (M23): no worked Frame over `frame.longFrameMs` (50 ms, the core constant
    `LONG_FRAME_MS`) after warm-up.
  - Memory: JS heap ≤ 512 MB on desktop and mobile (M21; it was 256 MB on mobile); textures
    ≤ 1024 MB and ≤ 256 MB.
  - Load: `core` ≤ 1.5 MB gzip; first playable Frame ≤ 5 s at 20 Mbit/s. On a software GPU
    (SwiftShader in CI) the e2e allows the Level's measured Pipeline Warm-up (the load report's
    `warmUpMs`), at least `softwareGpuAllowanceMs` (1.5 s), more, because SwiftShader compiles
    every shader on the CPU.
  - Server: tick ≤ 10 ms at 64 Players, ≤ 16 KB/s downstream per client, a Critical Chunk
    ≤ 20 ms.
  - Soak: live heap growth ≤ 10 % plus 16 MB slack.
  - Download (M22): the First Playable Set of the demo and of every template ≤ 3 MB gzip
    (`download.firstPlayableGzipBytes`).
  - Benchmarks (M23): absolute limits in reference ms per TypeScript bench id
    (`benchmarks.absoluteMs`, for example Mesh Detail ≤ 4 ms for 6,000 vertices) and the
    calibration mean of the reference machine they are converted with
    (`benchmarks.referenceCalibrationMs`); see [Benchmarks](#benchmarks).

No limit is raised to make a check pass (M23 invariant I1): an over-limit case is fixed where its
draws, triangles or milliseconds come from.

- `bundles`: gzip bytes per app (`sandbox`, `demo`) and group (`eager`, `core`, `total`) from the
  last accepted build.
- `benchmarks`: the Calibrated Ratio per bench id from the last accepted CI run.

| Budget                          | Check                                                                    | Where                         |
| ------------------------------- | ------------------------------------------------------------------------ | ----------------------------- |
| fps, simulation, render CPU     | `deno task probe:fps` (sandbox cases, `--url` per Game, `--pop-screens`) | reference machine (recorded)  |
| mobile 30 fps, Long Frames      | `probe:fps --mobile`; the reference phone (release checklist below)      | reference machine, manual     |
| draw calls, triangles           | `frame_budget.e2e.ts` (sandbox, Look Targets, demo Levels)               | CI shards `frame-budget-*`    |
| starter draw calls, triangles   | `frame-budget` step of `template:smoke --mode run` (TAE9733)             | CI job `template`             |
| first playable on a real GPU    | `deno task probe:load` (cold and warm, TAE9735)                          | reference machine (recorded)  |
| JS heap, textures               | `memory.e2e.ts` (2 min)                                                  | CI shards `memory-*`          |
| `core` size, bundle regressions | `deno task perf:check` (after `deno task build`)                         | `ci:static`                   |
| first playable Frame            | `load_budget.e2e.ts` (demo production build, 20 Mbit/s, 40 ms, no cache) | CI shard `perf-e2e`           |
| First Playable Set ≤ 3 MB       | `demo.e2e.ts`, `template:smoke --mode run`; `perf:check --download`      | CI shard `demo`, `template`   |
| tick, downstream, Critical      | `deno task bench:check` (server benches); `deno task soak`               | CI jobs `bench`, `soak-smoke` |
| benchmark regressions, limits   | `deno task bench:check`                                                  | CI job `bench`                |

### Download budget

The **First Playable Set** is what a cold load fetched from its own origin before the first
playable Frame, plus the document: `__toyart.loadReport().resources` in an automation build.
`tools/perf/download_budget.ts` maps each path to its file in `dist/`, gzips text at level 9 and
counts already compressed files (WOFF2, PNG, KTX2, audio) by their bytes. Above
`limits.download.firstPlayableGzipBytes` it fails with **TAE9730**, naming the five largest
resources. The demo smoke e2e and the `download` step of `template:smoke --mode run` write
`download-report.json` (CI artifacts `e2e-report-demo` and `download-report-<template>`), also
when it fails; `deno task perf:check --download <report.json>` checks a saved report again.

### Bundle groups

`perf:check` reads `apps/<app>/dist/` of the last `deno task build` and measures gzip bytes:

- `eager`: the chunks `index.html` loads before the first Frame, gzipped together (the same
  measure as `check:bundle`).
- `core`: every JS chunk except three.js, Rapier and the editor, each gzipped on its own.
- `total`: every JS chunk.

It fails with **TAE9718** when a group grows more than 10 % over its baseline or `core` passes
1.5 MB. A missing baseline is a **TAE9719** warning. After an intended change, accept the new sizes
with `deno task build && deno task perf:accept` and commit `tools/perf/budgets.json`; the review
sees the growth in the diff.

## Reference hardware

- **Desktop reference:** a mid-range discrete GPU of about 8 FP32 TFLOPS with 8 GB memory (or an
  integrated GPU of equal benchmark score), a 6-core CPU of 2020 or later, 16 GB RAM,
  1920 × 1080, a current Chromium-based browser with WebGPU.
- **Low-end phone class:** Android, 4 GB RAM, an 8-core ARM CPU of 2019 class, a GPU of that class
  with WebGL2 only (no WebGPU), 720 × 1600, current Chromium; and iOS Safari on a phone from 2019
  or later.
- The development machine's actual hardware is recorded once on the milestone page with the
  probe numbers (adapter description, CPU threads, memory).

## Profiling

- `?profile=1` turns on the Simulation Profiler (per-System timings in preallocated rings);
  `?profile=marks` also writes User Timing marks for the browser's performance panel.
  `game.profiler.enable()` does the same from code.
- The F3 debug overlay shows one line: simulation, render CPU and GPU ms, the dynamic resolution
  scale and the Quality level. Its `Passes` row (M24) lists the render passes with draw calls,
  largest first (see [Per-pass draw report](#per-pass-draw-report)).
- GPU time comes from WebGPU timestamp queries when the adapter has `timestamp-query`; on WebGL2
  it is absent.
- In automation builds (`?automation=1`), `__toyart.perf()` returns the profile report, render
  stats, Quality, frame-rate state, heap and texture MB, device losses and flash statistics.
- `?luminanceGuard=0` (dev and automation builds only) stops the Luminance Guard's readback. On
  WebGL2 under a software GPU that readback blocks the main thread for 100 to 700 ms, so e2e timing
  checks that are not about flashes turn it off. Production builds ignore it.
- The server's Room tick phases are in the admin Room detail and the Prometheus metrics.

## Per-pass draw report

`RenderStats.passes` (PERF-17, M24) splits the last worked Frame's draw calls and triangles by
render pass, so a frame over its budget says where the draws went. The type is a **Render Pass
Report** (`RenderPassReport` in `@toyart/render`, re-exported by `@toyart/engine`):

- `passes`: `scene`, `outline`, `impostor`, `grass`, `decal`, `environment`, `post`, `debug`,
  `bake` and `other`, each with `drawCalls`, `triangles` and `materials` (distinct materials drawn
  in that pass). three exposes no pipeline per draw, so pipelines stay a Frame total
  (`RenderStats.pipelines`).
- `shadowMaps`: one entry per shadow-map render in render order (two cascades where the Camera Rig
  has them), each with the same counts and `tagged`, the draw calls of tagged objects in that map
  (`{ outline, impostor, grass, decal }`, zeros included).

The renderer counts where three counts: both three backends call `info.update` once per draw, and
the engine wraps it once per renderer. A draw inside a `Shadow Map` render goes to that shadow
map; otherwise to its object's tag; otherwise to the kind of the enclosing render call (the main
scene, the post pipeline, the environment cube, the debug pass, a bake). So the passes and shadow
maps always sum exactly to `drawCalls` and `triangles`, every Frame, and the counter allocates
nothing once warm (`deno task test:alloc`). Indirect draws, which three does not count, are in
neither.

Engine code tags its own draws where it creates them: outline hulls, Impostor cards, Grass Field
meshes and decal meshes. Plugin code that adds such meshes calls
`tagRenderPass(object, "outline" | "impostor" | "grass" | "decal")`; an untagged mesh counts to
the pass of the scene it is drawn in.

Where to read it:

- `__toyart.perf().stats.passes` and `__toyart.renderInfo().passes` (automation builds).
- `game.profiler.report().renderPasses` (`GameProfileReport`; `null` in a headless Game).
- The F3 `Passes` row: `scene 140 · shadow[0] 61 · outline 12`, or `none`.
- `frame_budget.e2e.ts` prints every case's breakdown (`scene 140, shadow[0] 61, …`), checks that
  the passes sum to the totals, and names the largest pass when a case is over its limit. Each
  frame-budget shard writes `frame-budget-passes.json` (`{ shard, cases: [{ level, quality,
  drawCalls, triangles, passes, trianglePeak }] }`: the sample with the most draw calls and, as
  `trianglePeak`, the one with the most triangles, each with its own breakdown) into its e2e
  report folder, uploaded with the shard's
  `e2e-report-*` artifact. The milestone page's baseline table is built from these files.

## Showcase draw calls

M23 holds every showcase Level (the Look Targets, the three Starter Templates and the demo
Levels) to the frame budget's draw calls and triangles, by removing draws where they are
structural; the measured tables are on the
[M23 milestone page](roadmap/m23-performance-hardening.md#measured-results).

### Frame budget cases

- `frame_budget.e2e.ts` runs the sandbox and Look Target cases and, since M23, one case per demo
  Level (`tabletop`, `shelfOne`, `windowsill`) at `high` and `low` against the demo build. A demo
  case opens `?level=<name>&automation=1` directly; its shard weight key is
  `demo:<level>@<quality>`, and its record in `frame-budget-passes.json` carries `app: "demo"`.
  `DRAW_CALL_EXCEPTIONS` is empty: no case has a ceiling above the Budget File.
- Every sample checks that no shadow map draws an outline hull (`shadowMaps[i].tagged.outline` is
  0), and the glade at `high` that the far cascade draws fewer casters than the near one.
- The Starter Templates exist only as generated Games, so `deno task template:smoke --mode run`
  checks them in its `frame-budget` step (after `download`, for `toyart-sidescroller`,
  `toyart-topdown` and `toyart-openworld`; the base template skips it). The step starts the Game
  server, opens the start Level in SwiftShader Chromium at `low`, then `high`, settles (the
  `room-content` queue waits for the Room's content), samples five Frames inside
  `measureUnchanged` and checks the peaks against `limits.frame.mobileLow` and
  `limits.frame.desktopHigh`. A case over its draw call or triangle limit fails with **TAE9733**,
  naming the measure and the largest pass. The records go to
  `<TOYART_TEMPLATE_REPORT_DIR>/frame-budget-<template>.json`, uploaded by the `template` CI job.
  The step has a 4-minute deadline, the server start included. Every starter is held to the Budget
  File's limits; there are no exceptions (`tools/template/template_smoke_frame_limits.ts`).

### Where the draws went

- **Owner Batches** (PERF-15, ADR 0142): near Impostor owners of one species share one instanced
  draw per part and 64 m cell; fading or hiding an owner changes a per-instance attribute, never
  a draw or a pipeline, and a batch whose owners are all behind their cards is not drawn. Cards
  batch per species. `RenderStats.owners` reports the batches, owners and drawn owners
  ([procedural-art.md](procedural-art.md#impostors)).
- **Far cascade culling** (PERF-16, ADR 0143): the last shadow cascade skips a caster whose world
  bounding radius covers fewer far-cascade texels than the Quality's `shadowFarCasterTexels`
  (`medium` 6, `high` 8, `ultra` 6; `low` has no shadow maps). Instanced batches count with their
  largest instance scale. With one fitted shadow map or one cascade nothing is filtered. Outline
  hulls never cast into a shadow map.
- **Decor Cells** (PERF-06): a generated decor placement of more than 16 instances is split into
  32 m Decor Cells, and each cell is culled on the CPU once it is wholly beyond the decor cull
  distance (`LAYER_CULL_DISTANCE.decor × drawDistanceScale`); the vertex shrink stays for the fade
  band. Open World render-ring Chunks beyond that distance generate without their decor steps and
  get them back within range (32 m hysteresis).
- **Water grid per Quality:** the sea's grid is capped at 64 segments at `low` (256 above), with
  flat vertex waves where a cell is longer than a wavelength. A grid of more than 64 segments per
  side is drawn as patches of at most 64 (one draw each, one material), so the patches out of view
  are frustum-culled: `high`'s 896 m sea draws about 7 of its 16 patches.
- **Grass tile culling:** after the blade budget is planned around the camera (nearest first,
  unchanged), the Grass Field tiles whose bounds lie outside the view frustum are left out of the
  draws, so the grass in view is the same and the blades behind the camera cost nothing.
- **Open World blades:** the implicit Grass Fields of Open World Chunks draw two-segment blades (3
  triangles, the same area) instead of three-segment ones (5 triangles); authored fields keep
  three segments.

## Settle and pending work

Every asynchronous piece of engine work that a test could wait for sits in a named **Work Queue**,
registered in the Game's **Work Queue Registry** (`game.work`, the Resource `workQueues`; ADR
0131). A queue reports `pending()` (0 means idle), a monotonic `completed()` and `whenIdle()`. The
engine registers 14: `open-world-chunks`, `generation-pool`, `generated-content`, `toy-figures`,
`texture-bakes`, `impostor-bakes`, `grass-heights`, `level-warm-up`, `scene-compiles`,
`quality-switch`, `generation-cache-writes`, `asset-loads`, `sfx-renders` (once the audio runtime
has loaded) and, in a Game with realtime, `room-content` (M23: from the start of a Room join until
its first Snapshot is applied and, in an Open World Room, the simulate ring's Chunks have their
Critical Data; a failed join or an offline Game completes it). A headless Game registers only the queues whose owners exist there. `texture-bakes`,
`impostor-bakes` and `grass-heights` drain eagerly: waiting on them starts their deferred work at
once.

- `__toyart.settle(options?)` resolves with a **Settle Report** once no selected queue has pending
  work for two worked Frames in a row: `settled`, `waitedMs`, `rounds`, `waitedFor` (every queue it
  waited on) and `pending` (what was still busy when it gave up). It never rejects on a timeout
  (default 60 s); it resolves `settled: false`. Options: `timeoutMs`, `queues` (an unknown name is
  **TAE1205**) and `quietFrames`.
- E2e tests settle through `settlePage` (`apps/sandbox/e2e/settle_page.ts`), which defaults to
  300 s (ADR 0136): a hang guard about 5 to 10 times the slowest CI settle, so a slow runner waits
  longer and only a real hang gives up.
- `__toyart.pendingWork()` is a snapshot: `total` and each queue's `pending` and `completed`.
- `generation.whenIdle()` is the settle of the generation queues (`generation-pool`,
  `generated-content`, `toy-figures`, `texture-bakes`, `impostor-bakes`) and keeps its old
  behaviour: it resolves `void` and never times out.

The e2e helpers in `apps/sandbox/e2e/settle_page.ts`:

- `settlePage(page, options?)` settles the page and fails with **TAE9051** (with the pending
  queues) when it does not settle. A settle of 5 s or more logs its report (`settle: 12.3 s, 2
  rounds, waited for texture-bakes`).
- `measureUnchanged(page, label, measure)` snapshots `pendingWork()`, runs the measurement and
  snapshots again. It fails with **TAE9052**, naming each queue whose `completed` count moved or
  that was pending, when work landed during the measurement: the measured state was not final. It
  does not wait, so settle the page after its last change first.
- `measureSettled(page, label, measure)` is `settlePage` followed by `measureUnchanged`, for a
  measurement that does not follow a settle.

A settle costs at least two worked Frames, which take seconds each at `ultra` on SwiftShader, so
tests settle once after each change of the page (open, `step`, Quality switch) and measure with
`measureUnchanged`. Visual captures, Art Review sheet cells, frame-budget samples and the Look
Target checks work that way; no capture waits a fixed time any more. The soak stops its key
holds, settles and then takes the heap reference (its readiness is `ready` or `unsettled`; an
unsettled page logs its pending queues and is measured anyway). `probe:fps` settles and starts its
measuring window right after (no fixed warm-up delay since M23). Headless tests use
`TestWorld.settle()` ([game-testing.md](game-testing.md#settle)).

A Plugin with its own asynchronous work registers a queue too, so tests wait for it:
`createCountedQueue(name)` from `@toyart/engine` gives a queue with `started()` and `finished()`;
register it with `game.work.register(queue)` (inside a Plugin: the `workQueues` Resource), which
returns the unregister function. A duplicate name fails with **TAE1201**.

## Probes

`deno task probe:fps` runs headed Chromium on a real GPU (`TOYART_E2E_CHANNEL`, default
`chrome`) and is not part of CI:

```text
deno task probe:fps [--case <name>|all] [--url <game url>] [--mobile | --ultra] [--bots <n>]
                    [--seconds <n>] [--pop-screens]
```

- With no `--url` it builds the sandbox for automation and runs the sandbox cases
  (`reference-diorama`, `procgen-grass`); these need the WebGPU backend.
- `--url` probes a running Game, for example a Starter Template from `dotnet run`. The probe adds
  `automation=1`, `quality=high` and `profile=1` unless the URL sets them.
- `--mobile` emulates the phone (390 × 844, touch, device scale 3, 4× CPU throttle) at
  `quality=low` over a 60 s window. It passes at mean ≥ 29 fps and p95 ≤ 36 ms with no Long Frame;
  this is a proxy, not the reference phone.
- `--ultra` measures at `quality=ultra` and records without a pass mark (`ultra` has no frame
  budget); its Long Frames are listed but do not fail.
- `--pop-screens` closes every open Screen once the Game is ready, so a Game whose title Screen
  holds Ticks is measured in play.
- `--bots <n>` (with `--url` of a Game whose start Level is an Open World) runs
  `deno task soak --url <origin> --bots <n>` during the measurement; set `TOYART_SOAK_ADMIN_KEY`.
- Desktop runs pass at mean ≥ 58 fps and p95 ≤ 18.5 ms, with the simulation and render CPU means
  within the budget file's desktop limits.
- The warm-up ends when `__toyart.state().ready` is true and `__toyart.settle()` resolved; the
  measuring window (`--seconds`, default 10, 60 with `--mobile`) starts right after it. The
  statistics cover every Frame of the window, never the Level's load Frames.
- Each record prints as JSON (frame statistics, `simulationMs`, `renderCpuMs`, `gpuMs`, draw
  calls, triangles, dynamic scale, Quality, `windowSeconds`, `longFrames`) and is written to
  `apps/sandbox/perf/out/`. Copy it to the milestone page.

### Long Frames

A **Long Frame** is a worked Frame (from its start to the next Frame's start) over
`limits.frame.longFrameMs`, 50 ms, after warm-up (PERF-18). Any Long Frame in the window fails
`probe:fps` with **TAE9734**, which lists each one with its attribution.

- While the profiler is enabled (`?profile=1`, `game.profiler.enable()`), the engine keeps the
  last 64 Long Frames in a preallocated ring: `game.profiler.longFrames()` and
  `__toyart.perf().longFrames`. Each `LongFrame` (`@toyart/core`) holds its Frame number, start,
  duration, simulation and render CPU ms, the slowest System, the Work Queues that completed work
  in it, and a cause: `system` (one System took at least half the Frame), `render` (render CPU
  did), `work` (a Work Queue completed work and neither holds) or `outside` (the engine measured
  under half the Frame: garbage collection, the browser or other scripts).
- The probe polls every 4 s, stitches the Frame times across polls and joins each Long Frame with
  the browser's Long Animation Frames (where the browser reports them) by time. The reported
  attribution is, in order: `work:<queue>`, `system:<name>`, `render` (with the largest render
  pass by draw calls), `script:<function>` for a script outside the engine's Frame callback, else
  `gc-or-browser`.
- A Long Frame is fixed where it is attributed: slice the named Work Queue, speed up the System or
  the render work, or move the script out of the Frame. Bakes and Generation Pool results are
  already paced (one 3 ms per-Frame bake budget shared by Texture Bakes and Impostor bakes, 8
  Impostor atlas views per Frame).

### `probe:load`

`deno task probe:load` measures loads on a real GPU (PERF-19), headed like `probe:fps`
(`TOYART_E2E_CHANNEL`, default `chrome`) and not part of CI:

```text
deno task probe:load [--url <game url>] [--level <name>]... [--throttle-mbit 20] [--quality high]
```

- Without `--url` it builds the sandbox for automation and probes the four Look Target Levels;
  `--url` probes a running Game (a starter from `dotnet run`, or the demo) at its `--level`s, or
  its start Level.
- Per Level it opens the Level **cold** in a fresh browser context with `?nocache=1`, then a
  filling and a **warm** open in one shared context with the Generation Cache on, all at
  `--throttle-mbit` (default `limits.load.throttleMbit`) in a 1920 × 1080 desktop context.
- Each open waits for `__toyart.state().ready` and records `__toyart.generation.loadReport()`,
  then times draining `__toyart.generation.whenIdle()`. The report splits the warm-up into
  `compileMs` (the scene pass compile), `hiddenFramesMs` (the hidden warm-up Frames) and
  `presentMs` (the presented Frame and the GPU idle wait).
- It passes when the cold `firstPlayableMs` is within `limits.load.firstPlayableMs` and the warm
  generation total (the report's total without the warm-up, plus draining the deferred bakes) is
  at most `limits.generation.warmCacheRatio` × the cold one; otherwise it fails with **TAE9735**
  and exits 1. Records go to `apps/sandbox/perf/out/load-<level>-<yyyy-mm-dd>.json`; copy them to
  the milestone page.
- Impostor misses bake after the first playable Frame (like Texture Bake misses), so a cold load
  waits only for the Impostor cache lookups.

## Benchmarks

`deno task bench:check [--filter <substring>] [--artifact <file>]` runs every `deno bench` under
`packages/` and `apps/` plus the calibration bench `tools/perf/calibration_bench.ts`, and the
server benches (`deno task bench:server`) when the .NET SDK is present. `--filter` keeps the
benches whose id (`<path>#<name>`, for example `packages/ui/` or `world.query`) contains the
literal substring; a filter that matches nothing fails.

- Each mean is divided by the calibration mean of the same run (TypeScript and server each have
  their own): the **Calibrated Ratio**. It removes most of the speed difference between machines.
- A ratio more than 10 % over its baseline is measured once more; only when the rerun is also
  over does the check fail with **TAE9717**. The server's absolute limits (`tick64`,
  `critical.chunk`) fail the same way.
- TypeScript benches can have absolute limits too (M23): `limits.benchmarks.absoluteMs` maps a
  bench id to a limit in reference ms. A mean is converted as
  `mean × referenceCalibrationMs / run calibration mean` and fails with **TAE9717** when it is over
  in the run and its rerun. Mesh Detail is held to 4 ms for 6,000 vertices this way; while
  `referenceCalibrationMs` is 0 the limits are listed as a **TAE9719** warning and not checked.
- A bench without a baseline is a **TAE9719** warning.
- A bench that throws, and a baseline whose bench did not run (renamed or deleted), fail with
  **TAE9717**.
- The CI job `bench` uploads the artifact `bench-results`. To accept new baselines, download the
  artifacts of a few green runs and run `deno task bench:accept <file>...`; it stores the median
  ratio per bench and replaces the whole set.

## Soak

`deno task soak [--url <server>] [--bots 64] [--minutes 2] [--browser desktop|mobile]` runs
protocol-level bots on one Open World with simulated latency and jitter, samples the server
through the Admin API and checks tick time, downstream per client, memory growth, desync and
disconnects (**TAE9720** on a failed check, **TAE9721** on a failed setup).

Memory growth compares live heaps, measured after a full garbage collection at 25 % of the run
(the browser stops walking and settles for up to half the run, until three quarters of it at the
latest, so its Open World is built and its generated content, bakes and loads are done, then logs
how long it waited and for which Work Queues; see [Settle](#settle-and-pending-work)) and at its
end: the server's through `POST /api/admin/gc`, the browser's through CDP
`HeapProfiler.collectGarbage`. A sampled heap still holds garbage that no collection has freed
yet, so in a short run it grows without any leak. The end may exceed the 25 % value by 10 % plus
16 MB; the absolute budgets (tick, downstream) apply to every sample.

The browser heap maximum (512 MB desktop, 256 MB mobile) judges live heaps only (ADR 0136): every
browser sample forces a full collection through CDP before it reads the heap, and the check takes
the peak of those live samples and the growth measurements. A raw `usedJSHeapSize` reading holds
whatever garbage the last collection left (the same code read 424 MB in one run and 605 MB in the
next), so the raw peak is shown next to it but never judged.

- CI: job `soak-smoke` (64 bots, 2 minutes) and the `memory-desktop` and `memory-mobile` e2e
  shards (one 2-minute browser session each) run on pushes to `main`, the nightly run and
  dispatches, not on pull requests.

## E2E coverage

Besides the Chromium suite, CI runs the shards `firefox`, `webkit` and `webgl2`
(`crossbrowser.e2e.ts`, browser from `TOYART_E2E_BROWSER`, `TOYART_E2E_FORCE_WEBGL2=1`), `mobile`
(`mobile.e2e.ts`), `perf-e2e` (frame and load budgets, device loss, flash limiter,
accessibility), `memory-desktop` and `memory-mobile`. The shards are listed in
`apps/sandbox/e2e/ci_shards.ts`. A pull request's e2e jobs keep `timeout-minutes: 10`; a full
run's (push to `main`, nightly, dispatch) get 20, and every other job keeps 10 (ADR 0136).

### Shard tiers: a smoke tier on pull requests (ADR 0136)

Each shard has a `tier`, `"pr"` or `"full"`, and its `why` says why it has that tier.

- A pull request plans only the **smoke tier** (`tier: "pr"`): `capture-hello-quality` (the
  sandbox's first Frame without console errors), `rooms` (the real socket and Rooms),
  `visual-smoke` (five reference QA-04 cases, `VISUAL_SMOKE_CASES`, through `TOYART_VISUAL_CASES`),
  `editor` and `demo`. [Path selection](#path-selected-shards) still narrows it.
- Pushes to `main`, the nightly schedule and dispatches plan every shard: the visual and
  frame-budget shards, Look Targets, `look-load`, the art sheet, memory, Firefox, WebKit, mobile,
  WebGL2, grass, render nodes and the rest. A dispatch can name any shards.
- To run the full set on a branch before merging: `gh workflow run ci.yml --ref <branch>`.
- A new e2e test is only for what needs a browser (rendering, input devices, the DOM, audio, the
  real socket); everything else is a headless unit test.

### Timing Budgets: reported, never failing (ADR 0136)

A wall-clock limit in an e2e test (a load time, a latency, beat lateness, a long task) is a Timing
Budget, checked with `checkTimingBudget` (`apps/sandbox/e2e/timing_budget.ts`), never with `assert`.
A CI runner renders with SwiftShader on 4 shared CPUs, and its wall time varies by 3 to 17 % between
runs (2× outliers), so:

- `report` (the default, and every CI run, the nightly one included): the budget is appended to
  `timing.jsonl` in the e2e report folder, never fails, and the CI gate lists every budget over
  its limit in its summary. The [Timing History](#timing-history) keeps the trend.
- `TOYART_E2E_TIMING=enforce` (an explicit opt-in, for a local run on known hardware): an
  exceeded budget fails the test, as the assert it replaced did.
- The test asserts the deterministic part itself (a revision arrived, a beat number, a resumed
  seat) and times only the latency.

Counts are not Timing Budgets and gate every run they are part of: draw calls, triangles,
programs, pipelines, live heap, bundle sizes. The calibrated benchmarks (`bench:check`) run on
`main`, in the nightly run and in dispatches (advisory there), not on pull requests.
`frame-budget`'s draw-call checks stay blocking.

Waits on engine signals (settle, ready, load reports, Remote Copies, held states) are not Timing
Budgets either: their limits are hang guards about 5 to 10 times the slowest CI time, so a slow
runner never trips them (ADR 0136).

## CI time

PERF-20 (M24) aims to keep every SwiftShader e2e shard under 8 minutes without a prewarm job and without
smaller CI copies of the Look Targets (ADR 0132): the shards are timed, balanced by measured time,
and reuse one Generation Cache each.

### Shard durations

The CI gate's Failure Report (`tools/ci/shard_durations.ts`, `failures.json` version 3) lists every
e2e shard that ran in `shards: { name, jobMinutes, e2eSeconds, overLimit }[]`, slowest first:
`jobMinutes` is the job's wall time from the run's job list, setup included, and `e2eSeconds` the
shard's `deno task e2e` time from its `e2e-result.json`. The job summary has a "Shard durations"
table of every shard over 6 minutes.

The limit is 8 minutes (`SHARD_LIMIT_MINUTES`). Like every Timing Budget (ADR 0136), a shard
over it never fails a run: the gate lists it and writes a **TAE9725** warning annotation, on every
event, the nightly run included. The fix is to rebalance (below) or split the shard.

### Shard weights and rebalancing

The QA-04 visual cases run in 12 shards (`VISUAL_SHARD_COUNT`) and the frame-budget cases in 6
(`FRAME_BUDGET_SHARD_COUNT`), both in `apps/sandbox/e2e/ci_shards.ts`. They are split by weight,
not by count: `apps/sandbox/e2e/shard_weights.json` holds each case's measured CI seconds (visual
cases by id, from a CI run's `visual timing` log lines; frame-budget cases as `<level>@<quality>`,
`demo:<level>@<quality>` for the demo Levels, or `remotePlayers`, from the JUnit step times),
with a fallback (90 s visual, 60 s frame budget) for a case without a weight. `balanceByWeight` (`shard_weights.ts`) puts the heaviest unit first
into the lightest shard; a visual series stays one unit. The target is at most 6.5 minutes of
`deno task e2e` per shard (about 40 s of it is the build and the browser), checked against the
weights by `visual_shards_test.ts` and `e2e_shards_test.ts`, which also fail on a case without a
weight.

To rebalance after cases changed or got slower: take the times of a recent CI run, write them into
`shard_weights.json` (and its `source` line), and run the two tests. If a single case alone is
over the target, it needs its own shard or a cheaper case.

### One Generation Cache per shard

E2e pages used to open in fresh browser contexts, so the IndexedDB Generation Cache started empty
on every page and every Look Target opened cold. Now the files of a shard that open a Look Target
for a warm check (visual cases, frame-budget cases, `render_nodes`, `look_targets`, `grass_bend`)
open their pages in one shared context per test process (`sharedCacheContext` in
`apps/sandbox/e2e/shared_cache_context.ts`, through `openWarmLookPage`): the first open of a Level
and Quality fills the cache and the later ones are warm. Local Settings never carry over (each
page starts with an empty `localStorage`). Cold checks keep fresh contexts: `look_load`'s cold
open, `?nocache=1` and `device_loss`. Cached output that draws differently from fresh output
fails the visual cases, which compare each shared-context capture with its accepted baseline (a
separate cold-then-warm identical-pixels test was dropped in M24).

### Path-selected shards

On a pull request the `E2E plan` job runs only the shards its changed files need (QA-26, ADR
0134), and of those only the smoke tier's (ADR 0136). It lists
`git diff --name-only <base>...HEAD` and, for each file, selects over every shard:

1. the shards whose e2e files import it (a static import graph of `apps/sandbox/e2e/*.e2e.ts` from
   one `deno info --json` call; only modules under `apps/<app>/e2e/` are keys, so an engine file
   falls through to the next steps);
2. else the shards of the first matching rule of the **Shard Path Table** (`SHARD_PATH_RULES` in
   `apps/sandbox/e2e/ci_paths.ts`);
3. else every shard.

| Paths (first match wins)                              | Shards                                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| `apps/*/content/**/*.md`                              | every shard (Content Folder Markdown)                                            |
| `docs/**`, `**/*.md`, `CONTEXT.md`, `LICENSE`         | none                                                                             |
| `server/**`                                           | the shards that start the DevHost                                                |
| `templates/**`                                        | none (the template jobs cover them)                                              |
| `tools/soak/**`                                       | `memory-*`, `critical`                                                           |
| `tools/perf/**`                                       | `frame-budget-*`, `perf-e2e`, `memory-*`, the Look Target and `look-load` shards |
| `packages/editor/**`                                  | `editor`, `editor-server`, `procgen`, `rest`                                     |
| anything else (`packages/**`, `protocol/**`, configs) | every shard                                                                      |

On a pull request only `server/**` (`rooms`) and `packages/editor/**` (`editor`) of these rules
keep a smoke-tier shard; the others select full-tier shards only.

The plan outputs `shards` and `any`. When `any` is `"false"` the `e2e` job is skipped, and the CI
gate treats the skipped job as passed and writes "No e2e shard selected for these paths" into its
summary. The plan's summary names, for each selected shard, the first changed file that selected
it. The selection then keeps the smoke tier's shards, so a file that selects only full-tier
shards (`tools/perf/**`, for example) runs no e2e on a pull request, and an unknown path runs
the whole smoke tier. Pushes, the nightly schedule and dispatches without `shards` run every shard; a dispatch with
`shards` runs the ones it names. The table only narrows the run, and the gate stays the verdict.
A rule that names a shard that does not exist fails `ci_paths_test.ts` with **TAE9726**.

### Timing History

The nightly scheduled run keeps a **Timing History** (QA-27). Its `timing-history` job (advisory in
the gate) downloads the `timing-history` artifact of the previous completed scheduled run and runs

```text
deno task ci:history --previous <dir> --artifacts <dir> --out <dir>
```

which appends one Night (`{ date, runId, sha, timings, shards, benchmarks }`: every Timing Budget
from the shards' `timing.jsonl`, the largest when several shards measured it; each shard's job
minutes; each benchmark's Calibrated Ratio from `bench-results/bench.json`), keeps the last 90
Nights in `timing-history.jsonl` and writes `timing-history.md`. Timing Budgets are recorded in
`timing.jsonl` in every mode, so the nightly run measures them. A missing previous artifact
(expired, or the first night) starts a new history with the warning **TAE9727**.

`timing-history.md`, also on the job summary, lists each value's last value, its 7-night and
30-night medians, the number of Nights that measured it, and a drift flag when the 7-night median
is over 1.15 × the 30-night median with at least 10 Nights in the window; drifting values come
first. The artifact is kept for 90 days and chained from night to night; nothing is written to a
branch. To read it: `gh run download <nightly run> -n timing-history`.

### Renderer: SwiftShader

Every Chromium e2e shard renders on SwiftShader. M24 measured Mesa's llvmpipe against it in one
trial dispatch: about half the e2e time on the frame-budget and look shards, but no visual shard
got past its browser-setup check and the Mesa packages could not be pinned. CI stays on
SwiftShader and the trial is removed; the numbers are in
[ADR 0133](adr/0133-llvmpipe-for-chromium-e2e-shards.md#outcome).

## Look Targets (M21)

M21 adds four Look Target Levels (`lookMeadow`, `lookGlade`, `lookVillage`, `lookDesert`) and
budgets for them. The binding contract is [M21 runtime API](architecture/m21-runtime-api.md) §17,
§18 and §20.

- **Budget File additions** (`limits`): `pipelines` per Quality (64, 96, 128, 160 render pipelines
  after warm-up; a Level over its Quality's budget logs **TAE2023**), `grassBlades` per Quality
  (20 k, 60 k, 150 k, 300 k), `generation.warmCacheRatio` (0.5), `generation.levelGzipBytes`
  (150 kB) and `compileHitchMs` (50 ms).
- **Size**: `apps/sandbox/perf/look_target_size_test.ts` gzips each Look Target Level JSON together
  with every Recipe it names (directly or through other Recipes) and fails over
  `levelGzipBytes`. It also fails on a referenced mesh, texture, audio or MIDI Asset ID outside the
  shared toy set (the sandbox's `content/source/` sidecars). A Level that does not exist yet is
  skipped with a note.
- **Draw calls and triangles**: `frame_budget.e2e.ts` runs each Look Target at `high` and `low`
  against `limits.frame`, settling once after the page opens and sampling inside
  `measureUnchanged`. Its cases are spread over the six
  `frame-budget-*` shards by measured weight ([CI time](#ci-time)).
- **Cold and warm load** (PERF-03, PERF-14): PERF-03 (`firstPlayableMs`, 5 s) is judged on the
  real-GPU reference run recorded on the milestone page, not in SwiftShader. In CI
  `look_load.e2e.ts` (shard `look-load`) loads each Look Target from the production build at the
  M18 throttle at `low`. The cold load (`?nocache=1`, report `cache: "off"`) must reach the first
  playable Frame within `load.lookSoftwareGpuFirstPlayableMs` on SwiftShader (9 s: the slowest CI
  measurement, 7.1 s on lookGlade, × 1.25) and within
  `firstPlayableMs` on a real GPU. Two reloads with the cache on follow (the first fills it); the
  second must report `cache: "warm"`, and its generation work must be at most `warmCacheRatio` ×
  the cold one. Generation work is the report's `totalMs` without the Pipeline Warm-up
  (`warmUpMs`: it compiles the same pipelines on both loads, and no cache stores a pipeline) plus
  the Texture Bakes the cache missed, which render after the first playable Frame (one per Frame,
  about 3 ms of submit each) and which the test times by draining
  `__toyart.generation.whenIdle()`. A warm load answers its generation jobs from the Generation
  Cache (namespace `job`) and starts no worker.
- **Compile hitches**: `look_targets.e2e.ts` opens each Look Target cold at `high` and walks the
  hero for 10 s after warm-up; `__toyart.perf().stats.pipelinesSinceWarmUp` must stay 0. With
  `TOYART_E2E_WEBGPU=1` it also checks that no Frame takes longer than `compileHitchMs`
  (recorded, not in CI).
- **Probes**: `probe:fps` has the cases `look-meadow`, `look-glade`, `look-village` and
  `look-desert` (`high`, WebGPU; `--mobile` runs them at `low`). `--ultra` runs any case at
  `quality=ultra` and records the frame time with no pass mark (the record file gets an `-ultra`
  suffix). A case whose Level does not exist yet is skipped.
- **Look Targets and render smoke Frames**: `look_targets.e2e.ts` runs one page per Look Target
  Level: after the warm-up play it draws the Level at every Quality and the `M21_RENDER_NODES`
  entries on that Level (not black, no logged error). `render_nodes.e2e.ts` (shard
  `render-nodes`, forced WebGL2) draws the entries on the other Levels. A cold Look Target open
  at `high` takes minutes on SwiftShader, so these specs read `TOYART_E2E_LEVELS` and
  `TOYART_E2E_QUALITIES` (`apps/sandbox/e2e/level_shard.ts`): CI runs one Level per shard
  (`look-meadow`, `look-glade-low`, `look-glade-high`, `look-glade-ultra`, `look-village`,
  `look-desert`); locally,
  unset, they run every Level. On SwiftShader Texture Bakes are capped at 128 px, so a Quality
  switch re-bakes nothing there.
- **Visual cases**: the visual run has twelve shards (`visual-1` to `visual-12`), balanced by the
  measured CI time of each case (`apps/sandbox/e2e/visual_shards.ts`, [CI time](#ci-time)); the
  M21 look cases are frozen at render time 12.5 s, settled after `step(30)` and captured inside
  `measureUnchanged`. A case series (the Impostor fade) stays in one shard and its neighbours must
  differ by less than twice `maxMeanDeltaE`.
- **Art Review sheet**: `deno task art:sheet` captures every Look Target at each Quality, the Toy
  Figure crowd, the demo's Levels, the default Screens and the editor shell into one labelled
  contact sheet (`art-sheet.png`, `art-sheet.json`, `cells/`). It runs locally on a real GPU
  (`--renderer webgpu`), not in CI; `--subjects` captures a partial sheet and `--merge` composes
  partial sheets.
  A missing Look Target Level is drawn as "missing"; `--strict` fails on it with **TAE9724**.

## Manual release checklist

Before a stable release, on the real devices (not emulation):

1. **Reference phone (Android, WebGL2 only).** Open each Starter Template on the LAN URL the
   server logs. Confirm the start picks `low`, the game holds 30 fps (F3 line) for 2 minutes of
   play, touch controls respond (stick, A, B, tap to interact), text at 200 % has no clipping,
   and the tab survives going to the background and back.
2. **iOS Safari (2019 phone or later).** The same steps. Also check that audio starts on the
   first tap and that a rotation keeps the layout usable.
3. **Desktop reference machine.** `deno task probe:fps --case all`, then `--url` for each Starter
   Template, and `--url <openworld> --bots 63`. Record the JSON on the release's milestone page.
4. Record the devices, browser versions and results on the release's milestone page; an issue
   found here blocks the release or is listed as a known issue in `CHANGELOG.md`.

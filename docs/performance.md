# Performance

How ToyArtEngine keeps its performance budgets: the budget file, the reference hardware, profiling,
the probes, the benchmarks, the soak and the manual release checklist. The binding contract is
[M18 runtime API](architecture/m18-runtime-api.md) §4, §15, §16 and §17.

## Budgets

Every limit lives in one file, `tools/perf/budgets.json` (read by `readBudgets` in
`tools/perf/budgets.ts`). It holds three parts:

- `limits`: absolute budgets, edited by hand in a reviewed change.
  - Frame, desktop `high`: 60 fps, simulation ≤ 4 ms, render CPU ≤ 6 ms, ≤ 300 draw calls,
    ≤ 1.5 M triangles, with 63 Remote Copies.
  - Frame, mobile `low`: 30 fps, ≤ 120 draw calls, ≤ 300 k triangles, with 15 Remote Copies.
  - Memory: JS heap ≤ 512 MB on desktop and mobile (M21; it was 256 MB on mobile); textures
    ≤ 1024 MB and ≤ 256 MB.
  - Load: `core` ≤ 1.5 MB gzip; first playable Frame ≤ 5 s at 20 Mbit/s. On a software GPU
    (SwiftShader in CI) the e2e allows the Level's measured Pipeline Warm-up (the load report's
    `warmUpMs`), at least `softwareGpuAllowanceMs` (1.5 s), more, because SwiftShader compiles
    every shader on the CPU.
  - Server: tick ≤ 10 ms at 64 Players, ≤ 16 KB/s downstream per client, a Critical Chunk
    ≤ 20 ms.
  - Soak: live heap growth ≤ 10 % plus 16 MB slack.
- `bundles`: gzip bytes per app (`sandbox`, `demo`) and group (`eager`, `core`, `total`) from the
  last accepted build.
- `benchmarks`: the Calibrated Ratio per bench id from the last accepted CI run.

| Budget                          | Check                                                                    | Where                         |
| ------------------------------- | ------------------------------------------------------------------------ | ----------------------------- |
| fps, simulation, render CPU     | `deno task probe:fps` (sandbox cases, `--url` per Starter Template)      | reference machine (recorded)  |
| mobile 30 fps                   | `probe:fps --mobile`; the reference phone (release checklist below)      | reference machine, manual     |
| draw calls, triangles           | `frame_budget.e2e.ts`                                                    | CI shard `perf-e2e`           |
| JS heap, textures               | `memory.e2e.ts` (2 min)                                                  | CI shards `memory-*`          |
| `core` size, bundle regressions | `deno task perf:check` (after `deno task build`)                         | `ci:static`                   |
| first playable Frame            | `load_budget.e2e.ts` (demo production build, 20 Mbit/s, 40 ms, no cache) | CI shard `perf-e2e`           |
| tick, downstream, Critical      | `deno task bench:check` (server benches); `deno task soak`               | CI jobs `bench`, `soak-smoke` |
| benchmark regressions           | `deno task bench:check`                                                  | CI job `bench`                |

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
  scale and the Quality level.
- GPU time comes from WebGPU timestamp queries when the adapter has `timestamp-query`; on WebGL2
  it is absent.
- In automation builds (`?automation=1`), `__toyart.perf()` returns the profile report, render
  stats, Quality, frame-rate state, heap and texture MB, device losses and flash statistics.
- `?luminanceGuard=0` (dev and automation builds only) stops the Luminance Guard's readback. On
  WebGL2 under a software GPU that readback blocks the main thread for 100 to 700 ms, so e2e timing
  checks that are not about flashes turn it off. Production builds ignore it.
- The server's Room tick phases are in the admin Room detail and the Prometheus metrics.

## Probes

`deno task probe:fps` runs headed Chromium on a real GPU (`TOYART_E2E_CHANNEL`, default
`chrome`) and is not part of CI:

```text
deno task probe:fps [--case <name>|all] [--url <game url>] [--mobile] [--bots <n>] [--seconds 10]
```

- With no `--url` it builds the sandbox for automation and runs the sandbox cases
  (`reference-diorama`, `procgen-grass`); these need the WebGPU backend.
- `--url` probes a running Game, for example a Starter Template from `dotnet run`. The probe adds
  `automation=1`, `quality=high` and `profile=1` unless the URL sets them.
- `--mobile` emulates the phone (390 × 844, touch, device scale 3, 4× CPU throttle) at
  `quality=low`. It passes at mean ≥ 29 fps and p95 ≤ 36 ms; this is a proxy, not the reference
  phone.
- `--bots <n>` (with `--url` of a Game whose start Level is an Open World) runs
  `deno task soak --url <origin> --bots <n>` during the measurement; set `TOYART_SOAK_ADMIN_KEY`.
- Desktop runs pass at mean ≥ 58 fps and p95 ≤ 18.5 ms, with the simulation and render CPU means
  within the budget file's desktop limits.
- The statistics cover only the Frames of the measuring window (3 s warm-up, then `--seconds`),
  never the Level's load Frames.
- Each record prints as JSON (frame statistics, `simulationMs`, `renderCpuMs`, `gpuMs`, draw
  calls, triangles, dynamic scale, Quality) and is written to `apps/sandbox/perf/out/`. Copy it
  to the milestone page.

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
(the browser stops walking and waits up to three quarters of the run for its Open World to
settle and its generated content to be applied, then logs how long it waited and for which Work
Queues) and at its end: the server's through `POST /api/admin/gc`, the browser's through CDP
`HeapProfiler.collectGarbage`. A sampled heap still holds garbage that no collection has freed
yet, so in a short run it grows without any leak. The end may exceed the 25 % value by 10 % plus
16 MB; the absolute budgets (tick, downstream, the browser heap maximum) apply to every sample.

- PR CI: job `soak-smoke` (64 bots, 2 minutes) and the `memory-desktop` and `memory-mobile` e2e
  shards (one 2-minute browser session each).

## E2E coverage

Besides the Chromium suite, CI runs the shards `firefox`, `webkit` and `webgl2`
(`crossbrowser.e2e.ts`, browser from `TOYART_E2E_BROWSER`, `TOYART_E2E_FORCE_WEBGL2=1`), `mobile`
(`mobile.e2e.ts`), `perf-e2e` (frame and load budgets, device loss, flash limiter,
accessibility), `memory-desktop` and `memory-mobile`. Every job keeps `timeout-minutes: 10`.
The shards are listed in `apps/sandbox/e2e/ci_shards.ts`.

### Timing Budgets: recorded on pull requests, enforced nightly (ADR 0130)

A wall-clock limit in an e2e test (a load time, a latency, beat lateness, a long task) is a Timing
Budget, checked with `checkTimingBudget` (`apps/sandbox/e2e/timing_budget.ts`), never with `assert`.
A CI runner renders with SwiftShader on 4 shared CPUs, and its wall time varies by 3 to 17 % between
runs (2× outliers), so:

- `TOYART_E2E_TIMING=report` (pull requests, pushes, dispatches by default): the budget is
  appended to `timing.jsonl` in the e2e report folder, never fails, and the CI gate lists every
  budget over its limit in its summary.
- `enforce` (the nightly scheduled run on `main`, a dispatch with `timing=enforce`, and local runs
  with the variable unset): an exceeded budget fails the test, as the assert it replaced did.
- The test asserts the deterministic part itself (a revision arrived, a beat number, a resumed
  seat) and times only the latency.

Counts are not Timing Budgets and gate every run: draw calls, triangles, programs, pipelines,
heap, bundle sizes. The calibrated benchmarks (`bench:check`) are advisory on pull requests and
gate on `main` and in the nightly run. `frame-budget`'s draw-call checks stay blocking.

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
  against `limits.frame`, after `generation.whenIdle()`. Its cases are spread over the five
  `frame-budget-*` shards.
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
- **Visual cases**: the visual run has ten shards (`visual-1` to `visual-10`), balanced by the
  estimated CI time of each case (`apps/sandbox/e2e/visual_shards.ts`); the M21 look cases
  are frozen at render time 12.5 s and wait for generation. A case series (the Impostor fade) stays
  in one shard and its neighbours must differ by less than twice `maxMeanDeltaE`.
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

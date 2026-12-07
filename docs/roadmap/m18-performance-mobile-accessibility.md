# M18 Performance, Mobile and Accessibility

**Status:** done (some measured runs are left to the nightly workflow and a manual pass, see [Open issues](#open-issues)) · **Depends on:** [M13](m13-open-world.md), [M16](m16-gameplay-kit-and-starters.md) · **Features:** 27 · [Roadmap](README.md)

## Delivered

Budgets live in one file, `tools/perf/budgets.json`. CI checks bundle sizes against accepted
baselines (`perf:check`) and benchmarks as calibrated ratios with a confirmation rerun
(`bench:check`, more than 10 % slower fails). New e2e shards run the engine on Firefox, WebKit,
forced WebGL2, a mobile proxy (390 × 844, 4× CPU), frame and load budgets and memory sessions. A
2-minute soak of 64 protocol-level Soak Bots runs in every pull request; the 30-minute soak and
memory sessions run in `.github/workflows/nightly.yml`.

A Game now adapts to its device:

- `game.profiler` and `__toyart.perf()` report per-System, render CPU and GPU times; the server
  reports Room tick phases through the admin API.
- `game.platform` holds the Capability Report and handles fullscreen, orientation and pausing
  when the page is hidden or offline. The start Quality comes from the Capability Report.
- A Frame Rate Cap (`auto`, `display`, `60`, `30`), Dynamic Resolution between 0.5 and the
  Player's resolution scale, and Adaptive Quality that steps down only at the resolution floor and
  up once per Game with GPU timing.
- Device Loss Recovery recreates the renderer and rebuilds render state from Components without
  a reload.
- Animation LOD, far outlines hidden, and on `low` a skipped top texture mip, a mesh LOD bias,
  lower audio bitrates (Asset Manifest v5) and smaller Streaming Rings.

Touch controls are data: one Touch Layout per Perspective in the lazy `@toyart/input/touch`
entry, which Players move, resize, fade and mirror in settings. Taps pick Interactables, and
Target Assist turns the Character toward the nearest target.

Accessibility settings (settings v4) drive engine knobs: text scale up to 200 %, colour vision
modes that override only the signal colours, high contrast, reduced motion for tilt-shift and
camera lag, reduced flashing, hold-to-toggle, game speed offline, jump and aim assist. Every
full-screen flash goes through `renderer.flash`, limited to three onsets per second, and a
Luminance Guard compresses unplanned flashes.

The eager bundle stays under its 80 kB cap because the realtime message codec now loads when a
socket opens. Guides: [mobile.md](../mobile.md), [accessibility.md](../accessibility.md),
[performance.md](../performance.md). The binding contract with every deviation is
[m18-runtime-api.md](../architecture/m18-runtime-api.md); ADRs 0117–0123 record the decisions.

## Goal

Every budget in `docs/features.md` (PERF) is measured and met, mobile browsers are a solid secondary
platform with touch controls and the `low` Quality Preset, and the accessibility options make the
starter games playable for more people.

## Why now

Budgets can only be verified against realistic content: Open Worlds with 64 Players (M13) and the starter
games (M16, which can overlap with this milestone). Hardening before the release candidate leaves time to
fix what the measurements reveal.

## Scope

| Area             | Feature IDs                                          | Notes                                                                                                                                                    |
| ---------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Budgets          | PERF-01, PERF-02, PERF-03, PERF-04, PERF-11, PERF-12 | 60 fps desktop `high` / 30 fps mobile `low`, memory, load (core <= 1.5 MB gzip), server tick <= 10 ms at 64 Players, CI budget checks, 63 remote Players |
| Adaptivity       | PERF-08, REN-24, REN-29, REN-31, ANI-15, AST-18      | Auto quality, dynamic resolution 0.5 to 1.0, device-loss recovery, frame cap, animation LOD, quality-aware asset variants                                |
| Mobile and touch | CORE-17, INP-10, INP-15, INP-16                      | Platform services, on-screen controls, touch layout customization, touch camera/targeting                                                                |
| Accessibility    | A11Y-02, A11Y-03, A11Y-04, A11Y-07, A11Y-08, A11Y-09 | Colorblind palettes, text scale 100 to 200 %, reduced motion, assists, high contrast, flash limiter (<= 3/s)                                             |
| Measurement      | QA-07, QA-08, QA-12, QA-17, DEV-10                   | 64-bot soak (30 min), benchmarks, Chromium/Firefox/WebKit + forced WebGL2, mobile emulation, profiling                                                   |

## Deliverables

- Reference hardware list (desktop mid-range GPU, low-end phone class: 4 GB RAM, WebGL2) in `docs/`.
- Benchmark suite and budget file checked by CI; soak test job (nightly).
- Touch control layouts per Perspective; accessibility settings on the M16 settings screen.

## Exit criteria

- Each starter holds 60 fps on desktop `high` (simulation <= 4 ms, render CPU <= 6 ms) and 30 fps stable on
  the reference phone on `low`.
- JS heap <= 512 MB desktop / <= 256 MB mobile in a 30 min Open World session; first playable frame <= 5 s on
  a 20 Mbit/s throttled connection.
- QA-07: 64 bots for 30 min with simulated latency/loss: server tick <= 10 ms of 50 ms, average downstream
  <= 16 KB/s per client, no memory growth or desync.
- CI fails on a > 10 % regression of any benchmark or bundle size.
- E2E passes on Chromium, Firefox, WebKit and forced WebGL2, and with mobile emulation (390 x 844, 4x CPU throttle).
- A simulated WebGPU device loss restores the scene without a reload.
- Reduced motion disables shake and lowers squash, tilt-shift and camera lag; the flash limiter caps full-screen
  flashes at 3 per second (test with a flashing VFX fixture); text at 200 % reflows without clipping.

## Recorded results

The contract (`docs/architecture/m18-runtime-api.md` §1 I6, §4.2–§4.4, §16.4, §17, §19.1) makes
these exit criteria depend on runs recorded here. An entry marked **pending** has not been run
yet; its exit criterion stays open until a measured result replaces the marker (never an estimate).

| Record                                                                                     | Command                                                                                  | Result                                                                                                                                    |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Development machine hardware (§4.3)                                                        | OS inventory; adapter description from `probe:fps` output                                | see below                                                                                                                                 |
| PERF-01 fps, simulation, render CPU: sandbox reference Levels                              | `deno task probe:fps --case all`                                                         | 2026-12-07, Edge WebGPU, `high`: reference-diorama 60.0 fps mean, p95 16.8 ms, render CPU 0.88 ms mean (vsync-bound; other cases pending) |
| PERF-01 per Starter Template (`toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`) | `deno task probe:fps --url <game url>` against `dotnet run` of each generated Game       | **pending**                                                                                                                               |
| PERF-01 mobile proxy (390 × 844, 4× CPU, `low`)                                            | `deno task probe:fps --mobile`                                                           | 2026-12-07, Edge WebGPU, `low`, 4× CPU: reference-diorama 29.2 fps mean (30 fps cap), p95 33.6 ms, passes                                 |
| PERF-12 63 remote Players                                                                  | `deno task probe:fps --url <open world game url> --bots 63`                              | **pending**                                                                                                                               |
| QA-07 / PERF-04 first full 30-minute soak                                                  | `deno task soak --bots 64 --minutes 30 --browser desktop`                                | **pending** (nightly workflow; the 2-minute soak runs in CI `soak-smoke`)                                                                 |
| PERF-02 30-minute memory session                                                           | `deno task soak --bots 15 --minutes 30 --browser mobile`                                 | **pending** (nightly workflow)                                                                                                            |
| REN-29 WebGPU device loss variant (`hello.webgpu`)                                         | `TOYART_E2E=1 TOYART_E2E_WEBGPU=1 TOYART_E2E_ONLY=device_loss deno task e2e`             | 2026-12-07, Edge WebGPU on the RTX 5090: restored without a reload, passes (3 s)                                                          |
| PERF-03 eager bundle growth since M05 (`check:bundle`, 80 kB cap)                          | `deno task build` then `deno task check:bundle`                                          | +77.9 kB gzip sandbox, +75.5 kB demo (passes)                                                                                             |
| A11Y-09 Luminance Guard ≤ 0.3 ms GPU on `low`                                              | inside the probe's `gpuMs`; no separate gate (contract §13.7 Implementation note (docs)) | —                                                                                                                                         |

**Development machine** (not the Reference Hardware of `docs/performance.md`: it is well above
the desktop reference, so its fps numbers only show headroom): AMD Ryzen 7 9800X3D (8 cores, 16
threads), 94 GB RAM, NVIDIA GeForce RTX 5090 plus the CPU's integrated AMD Radeon Graphics,
Windows 11. The WebGPU adapter description is recorded with the first probe run.

## Demo

Play the Open World starter on a low-end phone with touch controls at 30 fps, then on desktop with 63 bot
Players in view; toggle colorblind palette, high contrast and reduced motion.

## Open issues

- Measured runs not yet done (rows marked **pending** under Recorded results): the
  reference-machine fps probes per Starter Template, 63 remote Players, and the first 30-minute
  soak and memory session. The 30-minute runs happen in the nightly workflow; the fps probes and
  a pass on a real phone belong to the release checklist. Their exit criteria stay open until a
  measured result is recorded.
- Benchmark baselines in `budgets.json` are empty until they are accepted from the first green CI
  `bench-results` artifact (`deno task bench:accept`), so the benchmark half of "CI fails on a
  > 10 % regression" is not enforced yet; bundle baselines are.
- Under SwiftShader the Luminance Guard sees almost no Frames, so CI checks only the Flash Limiter
  half of A11Y-09.
- Device Loss Recovery onto a replacement WebGL2 canvas does not re-attach input devices (REN-29).
- Firefox would not start on the Windows development machine; the Firefox shard runs on Linux CI.
- `Touch.ButtonC` has no default binding; it shows once a Game binds an Action to it.

## Dependencies

M13 (Open World load), M16 (starters as test content), M14 (audio for A11Y-10 already shipped there).

## Risks / open questions

- Real-device testing cannot run in CI: release checklist includes a manual pass on the reference phone.
- WebKit WebGPU status varies; WebGL2 fallback must meet the mobile budget alone.
- Budgets may force changes in earlier milestones' defaults (ring radii, outline method); record them.

## Related ADRs

[0004](../adr/0004-threejs-webgpu-renderer.md), [0019](../adr/0019-action-based-input.md),
[0020](../adr/0020-multiplayer-scale-and-tick-model.md), [0013](../adr/0013-one-style-system-two-presets.md)

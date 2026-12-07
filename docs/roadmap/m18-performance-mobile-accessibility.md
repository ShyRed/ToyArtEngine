# M18 Performance, Mobile and Accessibility

**Status:** in progress (the reference-machine and 30-minute runs are pending, see [Recorded results](#recorded-results)) · **Depends on:** [M13](m13-open-world.md), [M16](m16-gameplay-kit-and-starters.md) · **Features:** 27 · [Roadmap](README.md)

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

| Record                                                                                     | Command                                                                                  | Result                                        |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------- |
| Development machine hardware (§4.3)                                                        | OS inventory; adapter description from `probe:fps` output                                | see below                                     |
| PERF-01 fps, simulation, render CPU: sandbox reference Levels                              | `deno task probe:fps --case all`                                                         | **pending**                                   |
| PERF-01 per Starter Template (`toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`) | `deno task probe:fps --url <game url>` against `dotnet run` of each generated Game       | **pending**                                   |
| PERF-01 mobile proxy (390 × 844, 4× CPU, `low`)                                            | `deno task probe:fps --mobile`                                                           | **pending**                                   |
| PERF-12 63 remote Players                                                                  | `deno task probe:fps --url <open world game url> --bots 63`                              | **pending**                                   |
| QA-07 / PERF-04 first full 30-minute soak                                                  | `deno task soak --bots 64 --minutes 30 --browser desktop`                                | **pending**                                   |
| PERF-02 30-minute memory session                                                           | `deno task soak --bots 15 --minutes 30 --browser mobile`                                 | **pending**                                   |
| REN-29 WebGPU device loss variant (`hello.webgpu`)                                         | `TOYART_E2E=1 TOYART_E2E_WEBGPU=1 TOYART_E2E_ONLY=device_loss deno task e2e`             | **pending**                                   |
| PERF-03 eager bundle growth since M05 (`check:bundle`, 80 kB cap)                          | `deno task build` then `deno task check:bundle`                                          | +77.9 kB gzip sandbox, +75.5 kB demo (passes) |
| A11Y-09 Luminance Guard ≤ 0.3 ms GPU on `low`                                              | inside the probe's `gpuMs`; no separate gate (contract §13.7 Implementation note (docs)) | —                                             |

**Development machine** (not the Reference Hardware of `docs/performance.md`: it is well above
the desktop reference, so its fps numbers only show headroom): AMD Ryzen 7 9800X3D (8 cores, 16
threads), 94 GB RAM, NVIDIA GeForce RTX 5090 plus the CPU's integrated AMD Radeon Graphics,
Windows 11. The WebGPU adapter description is recorded with the first probe run.

## Demo

Play the Open World starter on a low-end phone with touch controls at 30 fps, then on desktop with 63 bot
Players in view; toggle colorblind palette, high contrast and reduced motion.

## Dependencies

M13 (Open World load), M16 (starters as test content), M14 (audio for A11Y-10 already shipped there).

## Risks / open questions

- Real-device testing cannot run in CI: release checklist includes a manual pass on the reference phone.
- WebKit WebGPU status varies; WebGL2 fallback must meet the mobile budget alone.
- Budgets may force changes in earlier milestones' defaults (ring radii, outline method); record them.

## Related ADRs

[0004](../adr/0004-threejs-webgpu-renderer.md), [0019](../adr/0019-action-based-input.md),
[0020](../adr/0020-multiplayer-scale-and-tick-model.md), [0013](../adr/0013-one-style-system-two-presets.md)

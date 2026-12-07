# M18 runtime API contract

- Status: accepted for implementation; **binding for M18** (milestone [M18 Performance, Mobile and Accessibility](../roadmap/m18-performance-mobile-accessibility.md)). Where it disagrees with the M01–M17 and M20 contracts, this document wins.
- Date: 2026-12-07
- Toolchain: Deno 2.9.5, .NET SDK 11.0.100, Playwright 1.63.0 (now with Firefox and WebKit
  besides Chromium). No new npm or NuGet package.

Several engineers implement M18 against this document **in parallel**. It fixes every new option,
setting, TS export, Component, binding name, CSS variable, task, budget file, workflow, error code
and test location of M18. The earlier contracts stay binding for everything this document does not
change. Terms follow [CONTEXT.md](../../CONTEXT.md) exactly; the terms M18 adds are listed in §20.3.

Approach in one paragraph: **budgets become numbers that a tool checks, and the engine adapts to
the device it runs on.** One budget file (`tools/perf/budgets.json`) holds the PERF numbers, the
bundle baselines and the benchmark baselines; CI fails on a regression of more than 10 % (ADR
0117). Profiling (per-System timings, GPU timestamps, User Timing marks, Room tick phases) makes
the frame and tick budgets measurable. The renderer holds its frame budget first by dynamic
resolution and only then by a Quality step, picks a start level from a capability report, caps
the frame rate for heat and battery, and recovers from a lost GPU device without a reload (ADRs
0118, 0119). Touch controls become data: one Touch Layout per Perspective, customised per Player
in Local Settings and loaded lazily (ADR 0120). Accessibility settings (text scale, colour vision,
high contrast, reduced motion, reduced flashing, assists) drive ui, render, input and physics knobs
directly; colour vision uses Style Layers because it changes palette colours (ADR 0121); every
full-screen flash is limited to three per second (ADR 0123). Headless bots soak a 64-Player Open
World; the 30-minute soak runs nightly (ADR 0122). E2E runs on Chromium, Firefox, WebKit, forced
WebGL2 and mobile emulation.

How to read the signatures (same rules as M06–M17):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public members, options, settings, tasks or workflow inputs without
  updating this document.
- MUST, MUST NOT and "fails with TAEnnnn" are binding, and each one has a test (§19).
- Numbers marked **TUNED** are chosen here and live in one named constant or option default;
  **VERIFIED** numbers were measured (CI or the reference machine) and are recorded on the
  milestone page.

## Contents

0. Decisions at a glance
1. Invariants
2. File layout and bundle
3. Settings v4
4. Budgets, the budget file and reference hardware (PERF-01–04, PERF-11, PERF-12)
5. Profiling (DEV-10)
6. Platform services (CORE-17)
7. Frame rate cap and power saving (REN-31)
8. Adaptive quality and dynamic resolution (PERF-08, REN-24)
9. Device loss recovery (REN-29)
10. Animation LOD and far characters (ANI-15, PERF-12)
11. Quality-aware asset variants (AST-18)
12. Touch controls (INP-10, INP-15, INP-16)
13. Accessibility (A11Y-02, A11Y-03, A11Y-04, A11Y-07, A11Y-08, A11Y-09)
14. Settings Screen additions
15. Benchmarks and budget checks (QA-08, PERF-11)
16. Soak tests and bots (QA-07, PERF-04)
17. Cross-browser, mobile, load and memory e2e (QA-12, QA-17, PERF-02, PERF-03)
18. Errors
19. Tests and CI
20. Streams; ADRs; terms; doc updates
21. Deferred

---

## 0. Decisions at a glance

| Topic                   | Decision                                                                                                                                                                                                                                                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Budget file             | `tools/perf/budgets.json`: PERF numbers (frame, memory, load, server), bundle baselines per app (gzip bytes) and benchmark baselines (calibrated ratios). One reader, `tools/perf/budgets.ts`. ADR 0117.                                                                                                                                     |
| Regression rule         | A bundle group or benchmark more than **10 %** above its baseline fails (`deno task perf:check`, `deno task bench:check`). Benchmarks are divided by a calibration bench of the same run and fail only when a confirmation rerun is also over. A missing baseline reports and passes. Baselines are accepted from the CI artifact. ADR 0117. |
| Profiling               | Core `SimulationProfiler` (per-System timings into preallocated rings, zero allocation, off by default); `game.profiler`, `?profile=1\|marks`; User Timing marks only with `marks`; GPU time from WebGPU timestamp queries when the adapter has `timestamp-query`; Room tick phase timings on the server (metrics + admin Room detail).      |
| Platform services       | `game.platform`: one `PlatformCapabilities` report at start, fullscreen, orientation lock, the display rate, auto-pause of offline Games while the page is hidden. Eager facade is small; nothing else at start.                                                                                                                             |
| Frame rate cap          | Setting `graphics.frameRateCap` `"auto" \| "display" \| "60" \| "30"`; `auto` = 30 on `low` with a coarse pointer, else the display rate. Paused or unfocused: at most 30 fps; idle Edit Mode renders on demand (and once per second).                                                                                                       |
| Dynamic resolution      | On by default (`graphics.dynamicResolution`). A pure controller scales the render resolution between 0.5 and the Player's `resolutionScale` on a 0.1 grid, at most one change per 2 s, never changes style. ADR 0119.                                                                                                                        |
| Auto quality            | Start level from capabilities (coarse pointer or ≤ 4 GB device memory → `low`; WebGL2-only desktop → `medium`; else `high`). Step down only when dynamic resolution sits at its floor and frames stay over budget for 3 s; step up once per Game when GPU timing shows headroom for 10 s. ADR 0119.                                          |
| Device loss             | WebGPU `device.lost` (not `destroyed`) or `webglcontextlost`: stop drawing, create a new backend, rebuild render state from Components and loaded assets, warm up, draw. No reload, Ticks keep running. `__toyart.loseDevice()` simulates a loss. ADR 0118.                                                                                  |
| Animation LOD           | In `render.skinning`: sample every Frame < 20 m, every 2nd < 50 m, every 4th beyond (× Quality scale), none off screen; own Player Characters always every Frame. Far characters drop their hull outline beyond 40 m.                                                                                                                        |
| Asset variants          | `low` skips the top KTX2 mip level of textures ≥ 512 px and biases mesh LOD one level coarser; Asset Manifest **v5** records `bitrateKbps` for audio files and alternates, and `low` plays the lowest-bitrate playable one.                                                                                                                  |
| Touch Layouts           | Data per Perspective (`DEFAULT_TOUCH_LAYOUTS`), overridable by the Project Definition; Players move, resize (75–150 %), fade and mirror controls in Local Settings (`input.touchLayout`). Runtime in a lazy entry `@toyart/input/touch`. New bindings `Touch.ButtonC`–`F`, `Touch.Menu`, `Touch.Swipe*`, `Touch.Tap`. ADR 0120.              |
| Touch camera, targeting | Look zones carry drag-to-look, pinch zoom and tap; a tap picks (`renderer.pick`) and emits `touchTapped`, which the Gameplay Kit's Interactables act on; `game.targetAssist` (sticky aim, auto-face nearest `assistTarget`) for touch Players and the aim assist setting.                                                                    |
| Text scale              | `accessibility.textScale` 1–2 in steps of 0.25; one `--toy-text-scale` variable multiplies every UI text size; layouts wrap and scroll instead of clipping.                                                                                                                                                                                  |
| Colour vision           | `accessibility.colorVision` `off \| protanopia \| deuteranopia \| tritanopia`: Style Layers `colorVision.<mode>` override the signal slots (hero, collectible, hazard, UI status colours) and the Player Colours with a checked colour-vision-safe set. Gameplay signals also carry a shape, icon or pattern. ADR 0121.                      |
| High contrast           | `accessibility.highContrast`: a UI Theme variant (text ≥ 7:1, solid panels, 3 px borders, 4 px focus ring) and gameplay outlines × 2 at full opacity (`renderer.accessibility`).                                                                                                                                                             |
| Reduced motion          | The existing layer plus renderer knobs: tilt-shift and stage blur × 0.5, camera follow lag × 0.5; shake 0, motion (squash, bob) × 0.5 as before.                                                                                                                                                                                             |
| Flashes                 | `renderer.flash()` is the one way to flash the whole screen; a limiter allows at most **3 onsets per second**; a luminance guard in every post graph damps any other full-screen brightness onset beyond that rate (VFX included). `reduceFlashing` halves flash intensity and bloom. ADR 0123.                                              |
| Assists                 | `holdToToggle` (for the Game's `input.toggleActions`), `gameSpeed` 50–100 % (offline only), `jumpAssist` (coyote time × 2, jump buffer × 1.5), `aimAssist` (target assist on every device).                                                                                                                                                  |
| Soak                    | `deno task soak`: protocol-level headless bots (default 64) on one Open World with simulated latency and jitter; samples the server through the Admin API; checks tick time, downstream per client, memory growth, desync and disconnects. PR CI: 64 bots for 2 min; nightly workflow: 30 min. ADR 0122.                                     |
| Cross-browser           | New e2e shards `firefox`, `webkit` and `webgl2` run `crossbrowser.e2e.ts`; `mobile` runs `mobile.e2e.ts` with 390 × 844, touch and a 4× CPU throttle; `load_budget.e2e.ts` throttles to 20 Mbit/s; `frame_budget.e2e.ts` checks draw calls and triangles.                                                                                    |
| Open World on `low`     | `QualitySettings.openWorldRings` `low` { render 2, lowDetail 4 } (TUNED); other levels keep M13's 3 / 6.                                                                                                                                                                                                                                     |
| Eager bundle            | The eager growth cap stays **80 kB** if possible and may rise to at most **84 kB** after the lazy splits of §2.3, with the measured reason recorded in `check_production_bundle.ts`.                                                                                                                                                         |

### 0.1 Checks the design rests on

- three's `WebGPURenderer` accepts `trackTimestamp: true` and offers `resolveTimestampsAsync`
  when the device has `timestamp-query`. Stream R confirms the call names on the pinned three
  version and records an Implementation note if they differ.
- A three `Texture`, `CompressedTexture` and `BufferGeometry` keep their CPU data after the first
  upload unless something disposes or closes it, so a new renderer can upload them again. Stream R
  confirms per loader (KTX2, ImageDecoder images, generated meshes) and reloads through the Asset
  registry what does not keep its data (§9.3).
- `WEBGL_lose_context` exists on SwiftShader WebGL2 in headless Chromium; `GPUDevice.destroy()`
  makes `device.lost` resolve with reason `"destroyed"` (so a simulated loss must be marked as
  such). Stream R confirms both.
- Playwright 1.63.0's Firefox and WebKit builds run WebGL2 headless on `ubuntu-latest`. Stream Q
  confirms it in the new shards; if one cannot create a WebGL2 context, the shard records it on
  the milestone page as an open issue and the test asserts the engine's TAE2001 screen instead
  (the exit criterion then stays open, not silently passed).
- CDP `Emulation.setCPUThrottlingRate` and `Network.emulateNetworkConditions` work in headless
  Chromium through `page.context().newCDPSession(page)`. Stream Q confirms.

### 0.2 Considered and not adopted

- **Wall-clock benchmark thresholds without calibration.** Shared runners vary by more than 10 %
  between runs; a calibration ratio plus a confirmation rerun keeps the rule usable (ADR 0117).
- **Instanced skinned characters.** Far characters get animation LOD, mesh LOD and no outline;
  GPU skinning instancing is a renderer rewrite for one budget line (deferred, §21).
- **Touch controls drawn in the canvas.** UI is HTML in Overlay Slots (AGENTS.md).
- **Colour-vision filters over the whole frame (daltonization).** They shift every colour and
  fight the art style; only the signal colours change (ADR 0121).
- **A 30-minute soak in pull-request CI.** It cannot fit the 10-minute job rule; PRs run 2
  minutes, the nightly workflow runs 30 (ADR 0122).
- **Reloading the page after a device loss.** Loses unsaved state and the Room seat (ADR 0118).

---

## 1. Invariants

- **I1 Style is never a budget lever.** Dynamic resolution, frame caps, animation LOD and asset
  variants never change Style Vector values; only Quality switches rebuild (ADR 0035 stands).
- **I2 Zero cost when off.** Profiling, User Timing marks and the flash guard's statistics read
  allocate nothing per Frame; profiling off costs one branch per System. Every new per-Frame or
  per-Tick System passes the PERF-05 allocation gates (`deno task test:alloc`).
- **I3 Accessibility settings never change gameplay state online.** Game speed applies offline
  only; jump assist and aim assist change the local Player's own simulation and intents, which the
  server validates like any input.
- **I4 Settings are additive.** Settings v4 only adds fields; every v3 document migrates with
  defaults that keep its behaviour, except the two new defaults that are the point of M18
  (dynamic resolution on, frame cap `auto`).
- **I5 Gameplay never relies on colour alone.** Every colour-coded gameplay signal the engine
  ships has a second cue (shape, icon, pattern or text); `docs/accessibility.md` lists them and a
  test keeps the list in sync with the signal slots.
- **I6 Budgets are checked, not hoped for.** Every PERF number in `docs/features.md` has a check:
  CI (bundles, benchmarks, draw calls, triangles, load, short soak, short memory session), the
  nightly workflow (30-minute soak and memory session) or the reference-machine probe whose
  result is recorded on the milestone page.
- **I7 Every job in `ci.yml` stays at 10 minutes or less.** The nightly workflow is the one
  exception (ADR 0122): its jobs set `timeout-minutes: 45`.
- **I8 No reload for recoverable faults.** A device loss and a Quality switch keep the World,
  the Room connection and the UI.

---

## 2. File layout and bundle

### 2.1 New and changed files

```text
packages/core/src/profiling/
  system_profiler.ts        SimulationProfiler: rings per System, phase sums, report()
  profile_report.ts         ProfileReport, ProfileStat, SystemTiming, statOf()
  user_timing.ts            performance.mark/measure behind the `marks` flag
packages/core/src/loop/time.ts            + assistScale (§13.6)
packages/core/src/loop/simulation.ts      + profiler hooks (one branch per System when off)

packages/render/src/
  accessibility.ts          RenderAccessibility (§13)
  flash.ts                  ScreenFlashOptions, FLASH_LIMIT_PER_SECOND (§13.7)
  backend/flash/            flash_limiter.ts, flash_overlay.ts, flash_guard.ts
  backend/quality/          dynamic_resolution.ts, adaptive_quality.ts (replaces the
                            step-down rule of auto_quality.ts), display_rate.ts
  backend/device_loss/      device_loss_watcher.ts, renderer_recovery.ts
  backend/gpu_timing.ts     timestamp queries
  backend/skinning/animation_lod.ts
  outline/far_outlines.ts
  backend/assets/mip_skip.ts, lod bias in lod/lod_selection.ts
  quality.ts                + textureMipSkip, meshLodBias, animationLodScale, openWorldRings

packages/input/
  touch.ts                  NEW lazy entry `@toyart/input/touch` (core-only + DOM)
  src/touch/                touch_layout.ts (types, validation), default_touch_layouts.ts,
                            resolve_touch_layout.ts (Perspective + Project + Player overrides,
                            mirroring), touch_view.ts (DOM), touch_zones.ts (sticks, look,
                            swipe, tap), touch_runtime.ts (attach/detach, re-layout)
  src/devices/touch.ts, touch_controls.ts   moved behind the lazy entry (eager keeps only
                            the option types and `touchControlsVisible`)
  src/toggle_actions.ts     hold-to-toggle (§13.6)
packages/ui/src/theme/      text_scale.ts, high_contrast.ts
packages/ui/src/overlay/touch_css.ts        classes of §12.5 (appended with the touch layer)
packages/style/src/accessibility/color_vision_layers.ts, signal_slots.ts
packages/style/src/checks/color_vision.ts   + tritanopia, signal-pair check
packages/physics/src/assists.ts             PhysicsAssists (coyote/buffer scales)
packages/assets/src/manifest/manifest_format.ts   v5 (+ migration and fixture)
packages/audio/src/...      lowest-bitrate pick on `low`
tools/assets/import_audio.ts                bitrateKbps

packages/engine/src/
  platform/                 platform_service.ts (eager facade), capabilities.ts,
                            fullscreen.ts, orientation.ts, auto_pause.ts
  frame_rate/               frame_rate_controller.ts (cap, idle, unfocused)
  profiling/                game_profiler.ts, automation_perf.ts (lazy)
  touch/                    touch_lazy.ts (the one import() of @toyart/input/touch),
                            tap_to_interact.ts, target_assist.ts, assist_target_component.ts
  quality/                  start_quality.ts (capability pick), open_world_rings.ts
  settings/                 v4 format, settingsV3ToV4, appliers (§3)
  screens/settings/         new rows (§14), touch_layout_screen.ts
  kit/                      Interactables read `touchTapped`; enemies carry `assistTarget`

server/src/ToyArtEngine.Server/Diagnostics/RoomTickProfiler.cs
server/src/ToyArtEngine.Server/Admin/…      status: process memory; Room detail: tickProfile
server/bench/ToyArtEngine.Server.Bench/     console benchmarks (not packed)

tools/perf/                 budgets.json, budgets.ts, bench_check.ts, bench_accept.ts,
                            calibration_bench.ts, bundle_budget.ts, perf_check.ts
tools/soak/                 soak.ts (CLI), bot.ts, bot_paths.ts, soak_sampler.ts,
                            soak_report.ts, browser_session.ts
apps/sandbox/e2e/           e2e_browser.ts (launch by TOYART_E2E_BROWSER), crossbrowser,
                            mobile, load_budget, memory, frame_budget, device_loss,
                            flash_limiter, accessibility, touch (*.e2e.ts)
apps/sandbox/perf/          fps_probe.ts: --url, --mobile, --bots; sim/render/GPU columns
apps/sandbox/src/levels/    flashTest (code Level, automation builds only)
.github/workflows/ci.yml    new shards and the bench + soak-smoke jobs
.github/workflows/nightly.yml  NEW: soak-30 and memory-30
docs/performance.md, docs/mobile.md, docs/accessibility.md   NEW guides
```

### 2.2 Exports

`@toyart/engine` re-exports the new public types and values: `PlatformCapabilities`,
`PlatformService`, `FrameRateCap`, `FrameRateState`, `ProfileReport`, `ProfileStat`,
`SystemTiming`, `GameProfiler`, `RenderAccessibility`, `ScreenFlashOptions`,
`FLASH_LIMIT_PER_SECOND`, `DynamicResolution`, `TouchLayoutDefinition`,
`TouchControlDefinition`, `TouchLayoutSettings`, `TouchControlOverride`,
`DEFAULT_TOUCH_LAYOUTS`, `TargetAssist`, `TargetAssistOptions`, `assistTarget` (Component),
`touchTapped` (event), `ColorVisionMode`, `COLOR_VISION_MODES`. `@toyart/input/touch` is
internal to the engine (Games never import it).

### 2.3 Bundle

The eager growth is at 78.7 kB of the 80 kB cap (M16). M18 MUST keep these behind `import()`:
the touch runtime (`@toyart/input/touch`, loaded only when touch controls are visible), the
touch layout Screen, the profiler report and `__toyart.perf` (loaded on `game.profiler.enable()`
or `?profile`), device loss recovery (loaded on the first loss), the dynamic resolution and
adaptive quality controllers' rarely used parts (start pick is eager, the step-up probe lazy),
the colour vision layer data (loaded when the setting is not `off`), the high contrast token set
(loaded when on). Moving the existing eager touch controls behind the lazy entry is expected to
pay for most of the rest. If the cap must still rise, it rises to at most 84 kB with the measured
growth per app and the reason written into the doc comment of `ENTRY_GROWTH_CAP_BYTES`, as
earlier milestones did. The bundle baselines of §15.3 are re-accepted once at the end of M18.

---

## 3. Settings v4

`settingsFormat` formatVersion **4**; migration `settingsV3ToV4` (pure, writes its defaults
literally, never reads `DEFAULT_SETTINGS`) plus fixture `settings.v3.settings.json` →
`settings.v4.settings.json`. Adopting an Account copy reads the new fields like the others (an
invalid value keeps the local one).

```ts
export interface SettingsDocument {
  readonly type: "settings";
  readonly formatVersion: 4;
  // ... every v3 field unchanged ...
  readonly input: {
    // ... v3 fields ...
    /** INP-15: the Player's Touch Layout customisation (§12.4). */
    readonly touchLayout: TouchLayoutSettings;
  };
  readonly accessibility: {
    // ... v3 fields ...
    /** A11Y-03: UI text scale 1–2 in steps of 0.25. Default 1. */
    readonly textScale: number;
    /** A11Y-02: colour vision mode. Default "off". */
    readonly colorVision: ColorVisionMode;
    /** A11Y-08: high-contrast UI Theme and gameplay outlines. Default false. */
    readonly highContrast: boolean;
    /** A11Y-09: halve flash intensity and bloom (the 3-per-second limit is always on). Default false. */
    readonly reduceFlashing: boolean;
    /** A11Y-07: a press toggles the Game's toggle Actions instead of holding them. Default false. */
    readonly holdToToggle: boolean;
    /** A11Y-07: game speed 0.5–1 in steps of 0.1, offline only. Default 1. */
    readonly gameSpeed: number;
    /** A11Y-07: coyote time × 2 and jump buffer × 1.5. Default false. */
    readonly jumpAssist: boolean;
    /** A11Y-07: target assist on every device (always on for touch). Default false. */
    readonly aimAssist: boolean;
  };
  readonly graphics: {
    readonly resolutionScale: number;
    /** REN-24: dynamic resolution below `resolutionScale`. Default true. */
    readonly dynamicResolution: boolean;
    /** REN-31: frame rate cap. Default "auto". */
    readonly frameRateCap: FrameRateCap;
  };
}
export type FrameRateCap = "auto" | "display" | "60" | "30";
export type ColorVisionMode = "off" | "protanopia" | "deuteranopia" | "tritanopia";
export const COLOR_VISION_MODES: readonly ColorVisionMode[];
export const SETTINGS_TEXT_SCALE_MIN = 1,
  SETTINGS_TEXT_SCALE_MAX = 2,
  SETTINGS_TEXT_SCALE_STEP = 0.25;
export const SETTINGS_GAME_SPEED_MIN = 0.5, SETTINGS_GAME_SPEED_STEP = 0.1;
```

`TouchLayoutSettings` and its defaults are in §12.4. Off-grid numbers fail validation like
`resolutionScale` (v3). The appliers in `apply_settings.ts` (field table) map each field:

| Field                             | Applied to                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `input.touchLayout`               | the touch runtime (re-layout on change; stored only for slot 0, M20 §16 stands)                 |
| `accessibility.textScale`         | `ui.theme.textScale`                                                                            |
| `accessibility.colorVision`       | pushes/releases Style Layer `colorVision.<mode>` and sets the Player Colours set                |
| `accessibility.highContrast`      | `ui.theme.highContrast` and `renderer.accessibility.outlineScale/outlineOpacityFloor`           |
| `accessibility.reduceFlashing`    | `renderer.accessibility.flashIntensityScale` 0.5 and `bloomScale` 0.5                           |
| `accessibility.reduceMotion` (v3) | adds `renderer.accessibility.tiltShiftScale` 0.5 and `cameraLagScale` 0.5 to the existing layer |
| `accessibility.holdToToggle`      | `input.toggleMode`                                                                              |
| `accessibility.gameSpeed`         | `time.assistScale` while the Room is offline; 1 while online                                    |
| `accessibility.jumpAssist`        | `physics.assists` (coyote 2, buffer 1.5)                                                        |
| `accessibility.aimAssist`         | `game.targetAssist.alwaysOn`                                                                    |
| `graphics.dynamicResolution`      | `renderer.dynamicResolution.enabled`                                                            |
| `graphics.frameRateCap`           | `game.frameRate.cap`                                                                            |

---

## 4. Budgets, the budget file and reference hardware (PERF-01–04, PERF-11, PERF-12)

### 4.1 `tools/perf/budgets.json`

Canonical JSON (`formatDocument`), `type: "perfBudgets"`, `formatVersion: 1`, read only through
`tools/perf/budgets.ts`. Hand-edited fields are the `limits`; `bundles` and `benchmarks` are
written by `perf:accept` / `bench:accept` only.

```ts
export interface PerfBudgets {
  readonly type: "perfBudgets";
  readonly formatVersion: 1;
  /** Regression tolerance for bundles and benchmarks: 0.10. */
  readonly regression: number;
  readonly limits: {
    readonly frame: {
      readonly desktopHigh: {
        readonly fps: 60;
        readonly simulationMs: 4;
        readonly renderCpuMs: 6;
        readonly drawCalls: 300;
        readonly triangles: 1_500_000;
      };
      readonly mobileLow: {
        readonly fps: 30;
        readonly drawCalls: 120;
        readonly triangles: 300_000;
      };
      readonly remotePlayers: { readonly desktopHigh: 63; readonly mobileLow: 15 };
    };
    readonly memory: {
      readonly desktopHeapMb: 512;
      readonly mobileHeapMb: 256;
      readonly desktopTextureMb: 1024;
      readonly mobileTextureMb: 256;
    };
    readonly load: {
      readonly coreGzipBytes: 1_572_864;
      readonly firstPlayableMs: 5000;
      readonly throttleMbit: 20;
    };
    readonly server: {
      readonly tickMs: 10;
      readonly tickBudgetMs: 50;
      readonly downstreamKBps: 16;
      readonly criticalChunkMs: 20;
      readonly players: 64;
    };
    readonly soak: { readonly heapGrowthRatio: 0.10; readonly heapGrowthSlackMb: 16 };
  };
  /** Gzip bytes per app and group (`eager`, `core`, `total`), from the last accepted build. */
  readonly bundles: Readonly<Record<string, Readonly<Record<"eager" | "core" | "total", number>>>>;
  /** Benchmark baselines: calibrated ratio (bench mean / calibration mean) per bench id. */
  readonly benchmarks: Readonly<Record<string, number>>;
}
export function readBudgets(path?: string): Promise<PerfBudgets>;
```

- `core` (PERF-03) is the sum of gzip sizes of every JS chunk of the app's production build
  except chunks whose modules all come from `three`, `@dimforge/rapier3d-compat` or the editor;
  `total` is every JS chunk. Over `limits.load.coreGzipBytes` fails with TAE9718 regardless of
  the baseline.
- Memory warnings (PERF-02) at run time: the engine logs TAE9050 (warn, once per kind) when
  `performance.memory.usedJSHeapSize` (where present) exceeds the heap budget of the device class
  or `renderer` texture bytes (the Asset registry's `gpuBytes` sum) exceed the texture budget.
  Device class: `mobile` when `platform.capabilities.coarsePointer` is true, else `desktop`.

### 4.2 How each budget is checked

| Budget                                   | Check                                                                                                                                                                                    |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PERF-01 fps, simulation, render CPU      | `deno task probe:fps` on the reference machine (headed, real GPU): sandbox reference Levels and every Starter Template through `--url` (§4.4); recorded on the milestone page (VERIFIED) |
| PERF-01 mobile 30 fps                    | `probe:fps --mobile` (390 × 844, 4× CPU throttle, `low`) as the CI-free proxy; the reference phone in the manual release checklist (`docs/performance.md`)                               |
| PERF-01 draw calls, triangles            | `frame_budget.e2e.ts` (CI): every sandbox reference Level and the three starter-like sandbox Levels at `high` and `low` stay within the limits (`renderer.stats`)                        |
| PERF-02 heap                             | `memory.e2e.ts` (CI, 3 min, desktop + mobile emulation) and the nightly `memory-30` job (30 min Open World with bots)                                                                    |
| PERF-03 core size                        | `perf:check` (CI, after `build`)                                                                                                                                                         |
| PERF-03 first playable frame             | `load_budget.e2e.ts` (CI, demo production build, 20 Mbit/s)                                                                                                                              |
| PERF-04 tick, downstream, Critical chunk | `bench:check` server benches (CI absolute limits), `soak` (CI 2 min, nightly 30 min)                                                                                                     |
| PERF-11 regressions                      | `perf:check` (bundles) in `ci:static`; `bench:check` in the `bench` job                                                                                                                  |
| PERF-12 remote Players                   | `probe:fps --url … --bots 63` on the reference machine (recorded); `frame_budget.e2e.ts` case with 15 Remote Copies at `low`                                                             |

### 4.3 Reference hardware (`docs/performance.md`)

- **Desktop reference:** a mid-range discrete GPU of about 8 FP32 TFLOPS with 8 GB memory (or an
  integrated GPU of equal benchmark score), a 6-core CPU of 2020 or later, 16 GB RAM, 1920 × 1080,
  a current Chromium-based browser with WebGPU.
- **Low-end phone class:** Android, 4 GB RAM, an 8-core ARM CPU of 2019 class, a GPU of that
  class with **WebGL2 only** (no WebGPU), 720 × 1600, current Chromium; and iOS Safari on a phone
  from 2019 or later.
- The development machine's actual hardware is recorded once on the milestone page with the
  probe numbers (adapter description from `renderer` adapter info, CPU threads, memory).

### 4.4 `probe:fps` additions

```text
deno task probe:fps [--case <name>|all] [--url <game url>] [--mobile] [--bots <n>] [--seconds 10]
```

- `--url`: probes any running Game (a Starter Template from `dotnet run`); adds
  `?automation=1&quality=high&profile=1` unless present.
- `--mobile`: viewport 390 × 844, `isMobile`, `hasTouch`, device scale 3, CPU throttle 4×,
  `quality=low`; pass = mean fps ≥ 29 and p95 ≤ 36 ms (cap 30).
- `--bots <n>`: starts `n` soak bots (§16) in the Game's Open World around the probed Player
  Character (spawn within 20 m) before measuring; requires `--url` of a Game with an Open World
  start Level.
- Output adds `simulationMs`, `renderCpuMs`, `gpuMs` (mean, p95) from `__toyart.perf()`, draw
  calls, triangles, the final dynamic resolution scale and Quality level; pass also requires
  simulation and render CPU means within `limits.frame.desktopHigh` on desktop runs.

---

## 5. Profiling (DEV-10)

### 5.1 Core (`@toyart/core`)

```ts
export interface ProfileStat { readonly mean: number; readonly p95: number; readonly max: number }
export interface SystemTiming {
  readonly name: string;
  readonly phase: Phase;
  /** Mean ms per Frame (Tick Systems: summed over the Ticks of that Frame). */
  readonly meanMs: number;
  readonly maxMs: number;
  /** Mean runs per Frame (Tick Systems: Ticks per Frame). */
  readonly runsPerFrame: number;
}
export interface ProfileReport {
  /** Frames in the window (at most PROFILE_WINDOW_FRAMES). */
  readonly frames: number;
  /** Whole Frame work (simulation.advance), ms. */
  readonly frameMs: ProfileStat;
  /** Tick phases (preTick, tick, postTick) per Frame, ms. */
  readonly simulationMs: ProfileStat;
  /** Frame phases input, preRender, render, postRender per Frame, ms (includes render.draw). */
  readonly renderCpuMs: ProfileStat;
  /** GPU time per Frame from timestamp queries; null when unavailable. Filled by render. */
  readonly gpuMs: ProfileStat | null;
  /** Sorted by meanMs, descending. */
  readonly systems: readonly SystemTiming[];
}
export const PROFILE_WINDOW_FRAMES = 120;
export interface SimulationProfiler {
  readonly enabled: boolean;
  enable(options?: { readonly marks?: boolean }): void;
  disable(): void;
  /** Builds a report from the rings (allocates; call at most a few times per second). */
  report(): ProfileReport;
  /** Render reports GPU ms per Frame here (no allocation). */
  recordGpuMs(ms: number): void;
}
// Simulation gains:
readonly profiler: SimulationProfiler;
// SimulationOptions gains:
readonly profile?: boolean | "marks"; // default false
readonly now?: () => number;          // default performance.now; tests inject a clock
```

- Each System gets a preallocated `Float64Array(PROFILE_WINDOW_FRAMES)` ring; the scheduler adds
  `now() − start` to the current Frame's slot when enabled. Disabled: one boolean branch per
  System call, nothing else. `report()` computes stats into new objects (the only allocation).
- `marks`: `performance.mark("toyart:frame")` per Frame and `performance.measure` per phase
  (`toyart:tick`, `toyart:preRender`, …) and for `render.draw`; never per System (too many
  entries). Marks are cleared every 600 Frames.
- `__toyart.systems()` keeps its shape and adds `meanMs` per System while profiling.

### 5.2 Engine

```ts
export interface GameProfiler {
  readonly enabled: boolean;
  enable(options?: { readonly marks?: boolean }): Promise<void>; // loads the report code
  disable(): void;
  report(): ProfileReport;
}
// GameBase gains:
readonly profiler: GameProfiler;
```

- `?profile=1` enables, `?profile=marks` enables with marks (URL options, M03 §12 rules).
- F3 debug overlay adds one line `sim 1.2 · render 3.4 · gpu 5.6 ms · res 0.8 · low` while
  profiling (else `profile off`).
- `__toyart.perf(): PerfSnapshot` (automation, lazy):
  `{ report: ProfileReport, stats: RenderStats, quality, autoQuality, dynamicScale,
  frameRate: FrameRateState, heapMb: number | null, textureMb: number, deviceLosses: number,
  flash: FlashStats }`. It enables profiling on first call.

### 5.3 Render

- GPU time: when the device has `timestamp-query`, the renderer is created with timestamp
  tracking and resolves render timestamps once per Frame while profiling **or** while the
  adaptive controller's step-up probe runs (§8.3), feeding `profiler.recordGpuMs`. WebGL2 and
  devices without the feature report `gpuMs: null`.
- `RenderStats` gains `gpuMs: number | null` (0.5 s mean) and `scale: number` (current effective
  resolution scale).

### 5.4 Server

- `RoomTickProfiler` measures the Room tick's phases with `Stopwatch.GetTimestamp` into fixed
  rings of 600 Ticks: `messages`, `actions`, `simulation` (delegation, flags, transformations,
  spawners), `interest`, `snapshots`, `persistence`, `other`. Stream S maps the existing tick code
  onto these names and records the mapping in an Implementation note.
- Metric `toyart.room.tick.phase.duration` (histogram, ms, tag `phase`), next to M09's
  `toyart.room.tick.duration`.
- `GET /api/admin/rooms/{id}` gains `tickProfile: { [phase]: { meanMs, p95Ms, maxMs } }` and
  `tick: { meanMs, p95Ms, maxMs }` over the ring; `GET /api/admin/status` gains
  `process: { workingSetBytes, gcHeapBytes, gcCollections }` (`GC.GetGCMemoryInfo`,
  `Environment.WorkingSet`). Appended JSON fields only; the admin DTOs' source-generated JSON
  context includes them (AOT).
- Per-client downstream is measured by the bots (§16), not by a metric tagged per Player (that
  would be a high-cardinality metric).

---

## 6. Platform services (CORE-17)

```ts
export interface PlatformCapabilities {
  readonly webgpu: boolean;            // an adapter was obtained
  readonly webgl2: boolean;
  readonly backend: "webgpu" | "webgl2" | "none"; // what the renderer actually uses
  readonly timestampQuery: boolean;
  readonly audioWorklet: boolean;
  readonly gamepad: boolean;           // navigator.getGamepads exists
  readonly touch: boolean;             // maxTouchPoints > 0
  readonly coarsePointer: boolean;     // (pointer: coarse)
  readonly fullscreen: boolean;        // document.fullscreenEnabled
  readonly orientationLock: boolean;   // screen.orientation.lock exists
  readonly deviceMemoryGb: number | null;
  readonly hardwareConcurrency: number;
  readonly reducedMotion: boolean;     // prefers-reduced-motion: reduce at start
  readonly devicePixelRatio: number;
}
export interface PlatformService {
  /** Filled before the first Frame (start() awaits the adapter query). Headless: all false/null. */
  readonly capabilities: PlatformCapabilities;
  /** Display refresh rate estimated from rAF intervals (median of 60 Frames), Hz; 60 until known. */
  readonly displayHz: number;
  readonly fullscreen: {
    readonly active: boolean;
    /** Must run inside a user gesture; false (and TAE9045 warn) when unavailable or refused. */
    request(): Promise<boolean>;
    exit(): Promise<void>;
    toggle(): Promise<boolean>;
  };
  readonly orientation: {
    readonly current: "landscape" | "portrait";
    /** Only in fullscreen on most mobile browsers; false (and TAE9046 info) when refused. */
    lock(orientation: "landscape" | "portrait"): Promise<boolean>;
    unlock(): void;
  };
  /** Hold Ticks while the page is hidden (offline Games only). Default from options. */
  autoPause: boolean;
}
// GameBase gains:
readonly platform: PlatformService;
// BrowserGameOptions gains:
readonly platform?: {
  readonly autoPause?: boolean;                               // default true
  readonly orientation?: "any" | "landscape" | "portrait";    // default "any"; locked on fullscreen entry
};
```

- The report is computed once in `start()` (the WebGPU adapter request is the only async part and
  reuses render's adapter when render requested one). It is logged at `debug` and returned by
  `__toyart.platform()`.
- Auto-pause: on `visibilitychange` to hidden, while `game.room.status === "offline"`, the engine
  takes Tick hold `"platform.hidden"` and releases it on visible; online it holds nothing (the
  Room keeps the authority; audio already suspends, M14). Event `pageVisibilityChanged
  { visible: boolean }` fires either way.
- Orientation: with `orientation` set, `fullscreen.request()` also tries `lock` after entering
  fullscreen. The settings Screen's Graphics tab gets a Fullscreen toggle (§14) when
  `capabilities.fullscreen` is true.

---

## 7. Frame rate cap and power saving (REN-31)

```ts
export interface FrameRateState {
  /** The Player's (or Game's) cap setting. */
  readonly cap: FrameRateCap;
  /** Frames per second the loop aims at now; the display rate when uncapped. */
  readonly targetFps: number;
  readonly reason: "setting" | "paused" | "unfocused" | "idle" | "display";
}
export interface FrameRateControl {
  cap: FrameRateCap;
  readonly state: FrameRateState;
  /** Edit Mode and Games call this when something changed while idle (render on demand). */
  requestFrame(): void;
}
// BrowserGame gains:
readonly frameRate: FrameRateControl;
// BrowserGameOptions gains:
readonly frameRateCap?: FrameRateCap; // default "auto"; the setting wins once the Player chose
```

- `auto` resolves to 30 when the current Quality is `low` **and** `capabilities.coarsePointer`,
  else to the display rate.
- The rAF loop runs every display Frame but does Frame work only when `now − lastWork ≥
  1000 / targetFps − FRAME_CAP_TOLERANCE_MS` (2 ms, TUNED); skipped callbacks do nothing else.
  The simulation's real delta is the time since the last worked Frame.
- `paused` (a Tick hold or `time.paused`): at most 30 fps. `unfocused` (visible but
  `document.hasFocus()` false): at most 30 fps. `idle`: Edit Mode with no input event, camera
  movement, edit or `requestFrame()` for 1 s renders only on those events plus once per second.
  The lowest applicable rate wins.
- Hidden pages: the browser stops rAF; nothing extra.
- Dynamic resolution and auto quality judge frame times against `1000 / targetFps` (§8).

---

## 8. Adaptive quality and dynamic resolution (PERF-08, REN-24)

### 8.1 API

```ts
export interface DynamicResolution {
  /** Settings `graphics.dynamicResolution`. Default true. */
  enabled: boolean;
  /** The controller's current factor on the 0.1 grid, DYNAMIC_RESOLUTION_MIN..ceiling. */
  readonly scale: number;
  /** renderer.resolutionScale: the controller never goes above the Player's choice. */
  readonly ceiling: number;
}
export const DYNAMIC_RESOLUTION_MIN = 0.5;
export const DYNAMIC_RESOLUTION_STEP = 0.1;
// Renderer gains:
readonly dynamicResolution: DynamicResolution;
```

The effective pixel ratio is `cappedPixelRatio(quality) × min(resolutionScale, dynamic scale)`;
it changes through `setPixelRatio` only (no rebuild; ADR 0035's resize exemption covers the size
variants, and the 0.1 grid bounds them to six).

### 8.2 Dynamic resolution controller (`dynamic_resolution.ts`, pure)

Fed once per worked Frame with the frame interval (ms) and, when known, GPU ms. Windows of 0.5 s;
target `T = 1000 / targetFps`.

- Down: two consecutive windows with mean interval > 1.15 T → scale − 0.1 (floor 0.5).
- Up: eight consecutive windows (4 s) with mean interval ≤ 1.05 T and (GPU ms known ⇒ GPU mean
  ≤ 0.7 T) → scale + 0.1 (ceiling).
- At most one change per 2 s (TUNED: `DYNAMIC_RESOLUTION_COOLDOWN_MS`); after a Quality switch,
  a resize or a device restore it resets to the ceiling and waits 120 Frames.
- Disabled: scale = ceiling. Hidden pages feed nothing.

### 8.3 Adaptive Quality (`adaptive_quality.ts`, pure; replaces M03 §8.7's monitor)

- Start level (`auto`, engine `start_quality.ts`): `low` when `coarsePointer` or
  `deviceMemoryGb ≤ 4`; `medium` when the backend is `webgl2` on a fine pointer; else `high`.
  `?quality=` and a stored setting win as before.
- Step down one level (TAE2014 warn, as in M03) when, after the 120-Frame warm-up, dynamic
  resolution is at its floor (or disabled) **and** the mean interval over 3 s exceeds 1.25 T.
  At most once per level per Game.
- Step up one level, **once per Game**, when the level is below `high`, dynamic resolution has
  sat at its ceiling for 10 s, and GPU ms (timestamp queries) stays ≤ 0.4 T and Frame work
  (profiler `frameMs`) ≤ 0.4 T over that time. Without GPU timing it never steps up. Logs TAE2015
  (info, new: "Quality stepped up").
- Both only while `renderer.autoQuality` is true and the page is visible. A switch uses the M03
  warm-up path (no half-compiled Frame).

---

## 9. Device loss recovery (REN-29)

### 9.1 API

```ts
// Renderer gains:
/** Device losses since start (recovered or not). */
readonly deviceLosses: number;
/** True from a loss until the first Frame drawn by the new backend. */
readonly recovering: boolean;
// Events (render plugin):
export const renderDeviceLost: EventType<{ readonly reason: string; readonly simulated: boolean }>;
export const renderDeviceRestored: EventType<{ readonly ms: number }>;
// Automation (dev/automation builds):
__toyart.loseDevice(): Promise<{ restored: boolean; ms: number }>;
```

### 9.2 Behaviour

1. `device.lost` with a reason other than `"destroyed"`, a simulated loss, or
   `webglcontextlost` (`preventDefault`) → TAE2006 warn (existing), `recovering = true`, event
   `renderDeviceLost`, the render Systems skip drawing; Ticks, input, UI and audio continue.
2. The recovery chunk (lazy) disposes what it can of the old backend, creates a new renderer with
   the same backend preference on the same canvas (WebGL2: after `webglcontextrestored`, or a
   replacement canvas when the context is not restored within 2 s), re-runs the Quality warm-up
   for the current level, and rebuilds the render state from Components: every Entity's object
   is re-created by the normal sync path, loaded Assets keep their CPU data and upload again;
   Assets whose CPU data is gone are reloaded through the Asset registry (§9.3).
3. When the first Frame of the new backend is drawn: `recovering = false`, `renderDeviceRestored
   { ms }`, info log. Exit criterion: no reload, same Entities visible, same camera.
4. More than 3 losses within 60 s (TUNED) → TAE2019 error, drawing stays stopped, the engine
   shows the M05 error Screen with a Reload button.
5. A failure while recovering → TAE2018 (error) and the same Screen.

### 9.3 What survives

| Kind                                     | Survives a loss by                                              |
| ---------------------------------------- | --------------------------------------------------------------- |
| KTX2 textures (CompressedTexture)        | their `mipmaps` arrays (after mip skip)                         |
| Decoded images (ImageBitmap)             | kept open by the loader; if closed, reload through the registry |
| Meshes, generated meshes, terrain        | `BufferGeometry` attributes in CPU memory                       |
| Render targets, post graphs, shadow maps | re-created by the warm-up                                       |
| Particles, decals, Static Batches        | re-created by their systems from Components                     |

Stream R records in an Implementation note any kind that needs a reload and why.

### 9.4 Simulation

`__toyart.loseDevice()`: WebGPU calls `device.destroy()` with the loss marked simulated (so the
`"destroyed"` reason is not ignored); WebGL2 calls `WEBGL_lose_context.loseContext()` and
`restoreContext()` 100 ms later. It resolves when the restore finished or failed (timeout 10 s).

---

## 10. Animation LOD and far characters (ANI-15, PERF-12)

```ts
export interface AnimationLodSettings {
  /** Default true. */
  enabled: boolean;
  /** Every Frame below this distance, m. Default 20 (× Quality animationLodScale). */
  nearM: number;
  /** Every 2nd Frame below this, every 4th beyond, m. Default 50 (× scale). */
  midM: number;
}
// Renderer gains:
readonly animationLod: AnimationLodSettings;
// QualitySettings gains:
readonly animationLodScale: number;   // low 0.5, medium 0.75, high 1
// Renderer.models gains:
readonly skinnedSampled: number;       // skinned Entities sampled in the last Frame
```

- Applies in `render.skinning` (sampling, blending and skeleton matrices). The postTick animator
  rows are unchanged (gameplay reads them; I1).
- Distance from the active camera; off-screen = the model's bounding sphere (× 1.1) outside the
  frustum → not sampled; when it re-enters it is sampled that Frame. The stride phase is
  `entity id mod stride`, so the load spreads across Frames. Interpolation by Frame alpha is kept.
- Always every Frame: Entities with `playerInput` (own Player Characters, all Local Players),
  Group Camera targets, and Entities whose `readability.role` is `"player"`.
- Far outlines (PERF-12): the hull outline of a skinned Entity that is not always-every-Frame is
  hidden beyond `FAR_OUTLINE_DISTANCE_M` (40, TUNED, × `drawDistanceScale`) and shown again
  within 36 m (hysteresis). Only hulls that were drawn once may be hidden (no first-visible
  rebuild, ADR 0035).
- Remote Player Characters use the M13 mesh LOD (REN-19) and blob shadow instancing as before.

---

## 11. Quality-aware asset variants (AST-18)

```ts
// QualitySettings gains:
readonly textureMipSkip: number;  // low 1, medium 0, high 0
readonly meshLodBias: number;     // low 1, medium 0, high 0
readonly openWorldRings: { readonly render: number; readonly lowDetail: number }; // low {2,4}, else {3,6}
```

- **Textures:** the `texture` loader drops the top `textureMipSkip` levels of a KTX2 texture whose
  base level is ≥ 512 px and that has at least `skip + 2` levels, before the first upload;
  `gpuBytes` reports the kept bytes. Non-KTX2 textures are unchanged. The skip is read at load
  time: a Quality switch affects textures loaded afterwards (documented).
- **Meshes:** `selectLodLevel` adds `meshLodBias` and clamps to the levels the model has;
  generated meshes' `context.lod` likewise.
- **Audio:** Asset Manifest **formatVersion 5** adds `bitrateKbps: number` to `AudioMeta` and to
  each `AudioAlternate` (importer: `round(size × 8 / durationS / 1000)`). Migration
  `assetManifestV4ToV5` is pass-through (absent bitrate = unknown) with a fixture;
  `deno task assets:import` regenerates every manifest. On `low` the audio loader picks, among the
  playable files (`canPlayType` as before), the one with the lowest known `bitrateKbps`; other
  levels keep the preference order.
- **Open World rings:** the client requests Streaming Rings from `openWorldRings` of the current
  Quality (the server's ring check accepts smaller rings, M13); a Quality switch takes effect at
  the next ring update.

---

## 12. Touch controls (INP-10, INP-15, INP-16)

### 12.1 Bindings

New `TouchBinding` names (button kind unless noted), each with a Glyph in the `Touch.*` Glyph
set and a String Table label:

| Binding                                                                        | Source                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `Touch.Stick` (axis2, existing)                                                | the layout's `stick` control                                                |
| `Touch.Drag` (axis2, existing), `Touch.Pinch` (axis1, existing)                | a `lookZone`                                                                |
| `Touch.ButtonA`, `Touch.ButtonB` (existing), `Touch.ButtonC` … `Touch.ButtonF` | `button` controls                                                           |
| `Touch.Menu`                                                                   | the `menu` button (default bound to the action that opens the pause Screen) |
| `Touch.SwipeUp`, `Touch.SwipeDown`, `Touch.SwipeLeft`, `Touch.SwipeRight`      | a `swipeZone`: pressed for one Frame after a swipe ≥ 48 px within 0.3 s     |
| `Touch.Tap`                                                                    | a `lookZone` tap (≤ `tapSeconds`, ≤ 12 px travel); also emits `touchTapped` |

The default bindings keep `jump` ← `Touch.ButtonA`, `interact` ← `Touch.ButtonB`; the Gameplay
Kit binds its attack-like Actions to `Touch.ButtonC` where it defines them.

### 12.2 Touch Layouts

```ts
export type TouchControlKind = "stick" | "button" | "lookZone" | "swipeZone";
export interface TouchControlDefinition {
  /** Unique in the layout, camelCase. */
  readonly id: string;
  readonly kind: TouchControlKind;
  /** Centre (stick, button) or top-left (zones) in the safe viewport, 0..1 from left/top. */
  readonly x: number;
  readonly y: number;
  /** Zones: size as a fraction of the safe viewport. */
  readonly width?: number;
  readonly height?: number;
  /** Stick and button diameter in rem at scale 1 (stick 7.5, button 4.5, menu 3). */
  readonly sizeRem?: number;
  /** Buttons: the binding they press. */
  readonly binding?: TouchButtonBinding;
  /** Sticks: "floating" centres where the finger lands inside `region`; "fixed" stays. */
  readonly stick?: {
    readonly mode: "fixed" | "floating";
    readonly axes?: "both" | "horizontal";
    /** Floating region (fractions of the safe viewport); default the left half. */
    readonly region?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  };
  /** Look zones: which gestures they feed. Default all three. */
  readonly look?: { readonly drag?: boolean; readonly pinch?: boolean; readonly tap?: boolean };
  /** Label key; default the label of the first Action bound to `binding`. */
  readonly labelKey?: string;
}
export type TouchButtonBinding =
  | "Touch.ButtonA" | "Touch.ButtonB" | "Touch.ButtonC" | "Touch.ButtonD" | "Touch.ButtonE" | "Touch.ButtonF" | "Touch.Menu";
export interface TouchLayoutDefinition { readonly controls: readonly TouchControlDefinition[] }
export const DEFAULT_TOUCH_LAYOUTS: Readonly<Record<Perspective, TouchLayoutDefinition>>;
export function validateTouchLayout(layout: unknown, path: string): TouchLayoutDefinition; // TAE3021
// InputOptions gains (Project Definition `input`):
readonly touchLayouts?: Partial<Readonly<Record<Perspective, TouchLayoutDefinition>>>; // replaces per Perspective
readonly toggleActions?: readonly ActionName[]; // §13.6
```

Default layouts (TUNED, in `default_touch_layouts.ts`):

| Perspective    | Controls                                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sideScroller` | `move` stick floating, horizontal, left 45 %; buttons A (0.88, 0.80), B (0.76, 0.86), C (0.80, 0.64); `menu` (0.95, 0.06); `swipe` zone over the right half (swipe up = `Touch.SwipeUp`) |
| `topDown`      | `move` stick floating, both axes, left 50 %; A, B, C as above; `menu`; `look` zone right 50 % (pinch zoom and tap only)                                                                  |
| `full3d`       | `move` stick floating, left 50 %; `look` zone right 50 % (drag, pinch, tap); A, B, C; `menu`                                                                                             |

- A button whose binding no Action of the active Binding Contexts uses is hidden
  (`data-toy-unbound`), re-evaluated when contexts change; zones always work.
- The layout follows the `perspective` Resource; a change re-lays the controls.
- Validation (TAE3021, every problem at once): unknown kind, duplicate id, coordinates outside
  0..1, `sizeRem` outside 2..12, a button without binding, two buttons with one binding,
  overlapping zones of the same kind.

### 12.3 Runtime (`@toyart/input/touch`, lazy)

```ts
export interface TouchRuntime {
  readonly layout: ResolvedTouchLayout; // after Project override, Player overrides, mirroring
  setPerspective(perspective: Perspective): void;
  setOverrides(settings: TouchLayoutSettings): void;
  /** Customisation mode: controls are draggable, inputs are not fed. */
  setEditing(on: boolean): void;
  detach(): void;
}
export function attachTouchRuntime(input: InputRuntime, overlayLayer: HTMLElement, options: {
  readonly perspective: Perspective;
  readonly layouts: Readonly<Record<Perspective, TouchLayoutDefinition>>;
  readonly settings: TouchLayoutSettings;
  readonly tapSeconds: number;
  readonly onTap: (x: number, y: number) => void;
}): TouchRuntime;
```

- The engine imports it once (`engine/src/touch/touch_lazy.ts`) when touch controls become
  visible (`touchControls` `on`, or `auto` with a coarse pointer or the first touch event).
  `input.touchControls` keeps its M05 meaning.
- Pointer events, `touch-action: none` on controls only; zones cover the canvas area under the
  Overlay and pass through to it otherwise. Multi-touch: one pointer per control; a finger that
  starts on a button never feeds the stick.
- Buttons are real `<button>`s with `aria-label` (Action label) and the Glyph or label text.
- Haptics: a button press calls the existing haptics `tap` on devices with `navigator.vibrate`
  when `input.hapticsIntensity > 0`.

### 12.4 Customisation (INP-15)

```ts
export interface TouchControlOverride {
  readonly x: number; // 0..1, centre
  readonly y: number;
  readonly scale: number; // 0.75..1.5, step 0.05
  readonly opacity: number; // 0.2..1, step 0.05
}
export interface TouchLayoutSettings {
  /** Mirror for left-handed use (x → 1 − x, regions mirrored). Default false. */
  readonly mirrored: boolean;
  /** Overall scale 0.75..1.5, step 0.05. Default 1. */
  readonly scale: number;
  /** Overall opacity 0.2..1, step 0.05. Default 0.7. */
  readonly opacity: number;
  /** Per control, keyed "<perspective>/<controlId>". Default {}. */
  readonly controls: Readonly<Record<string, TouchControlOverride>>;
}
```

- Order: Perspective default (or the Project's layout) → per-control override → mirroring →
  overall scale and opacity (multiplied with per-control values, clamped to 0.75..1.5 and
  0.2..1).
- The **touch layout Screen** (`engine.menu.touchLayout`, `@toyart/engine/screens`, lazy) shows
  the current Perspective's layout in editing mode: drag to move, a scale slider and an opacity
  slider for the selected control, Mirror, Reset (clears `controls` for this Perspective and
  resets mirror/scale/opacity), Done. Every change writes `game.settings.update` (one write per
  gesture end). Reachable from the Controls tab (§14). Keyboard and gamepad can operate it
  (arrow keys move the selected control by 0.01).

### 12.5 Style

Classes `.toy-touch`, `.toy-touch-stick`, `.toy-touch-knob`, `.toy-touch-button`,
`.toy-touch-zone` (`--toy-touch-size`, `--toy-touch-opacity` per control); colours from the UI
Theme (`--toy-color-panel`, `--toy-color-primary`, `--toy-color-on-primary`, `--toy-border-width`),
positions inside `--toy-safe-*`. The CSS is `ui`'s `touch_css.ts`, appended to the Overlay root
when the touch runtime mounts the `touch` layer. Reduced motion removes the press scale.

### 12.6 Touch camera and targeting (INP-16)

- Drag-to-look and pinch zoom come from the layout's `lookZone` (existing `Touch.Drag` and
  `Touch.Pinch` semantics; the hardcoded half-screen split of M01 is gone).
- **Tap-to-interact:** a tap in a look zone calls `renderer.pick(x, y)`; the engine emits

  ```ts
  export const touchTapped: EventType<{
    readonly x: number;
    readonly y: number;
    readonly entity: Entity | null; // the picked Entity (or its pickable ancestor)
    readonly point: Readonly<Vec3> | null;
  }>;
  ```

  The Gameplay Kit's Interactables System treats a `touchTapped` on an Interactable Entity
  within its `range` of the local Player Character as `interact` on that Entity (ignoring focus);
  otherwise it does nothing. Games may read the event too.
- **Target assist:**

  ```ts
  export const assistTarget: ComponentType<{ weight: number /* 1, 0..10 */ }>; // engine Component
  export interface TargetAssistOptions {
    /** Slow look input while the aim ray passes within radiusPx of a target's screen point. */
    readonly stickyAim?: { readonly radiusPx?: number /* 48 */; readonly slowdown?: number /* 0.5 */ };
    /** When one of `actions` is pressed with no move input, face the nearest target within rangeM. */
    readonly autoFace?: { readonly rangeM?: number /* 6 */; readonly actions?: readonly ActionName[] };
  }
  export interface TargetAssist {
    /** True on touch input (input.device === "touch") or when alwaysOn. */
    readonly active: boolean;
    /** Settings `aimAssist`. */
    alwaysOn: boolean;
    configure(options: TargetAssistOptions): void;     // TAE9048 on invalid values
    /** The highest-weight, then nearest, `assistTarget` Entity within rangeM of `from`; null if none. */
    nearestTarget(from: Entity, rangeM: number): Entity | null;
  }
  // GameBase gains:
  readonly targetAssist: TargetAssist;
  // GameOptionsBase gains:
  readonly targetAssist?: TargetAssistOptions; // default: stickyAim on, autoFace with no actions
  ```

  Auto-face writes the Player Character's Character Intent facing for that Tick only (the
  controller turns it as for move input). Sticky aim scales the `look` Axis value before camera
  rigs read it. Kit platformer enemies and NPCs marked hostile get `assistTarget` by default.

---

## 13. Accessibility (A11Y-02, A11Y-03, A11Y-04, A11Y-07, A11Y-08, A11Y-09)

### 13.1 Renderer knobs

```ts
export interface RenderAccessibility {
  /** Multiplies DoF blur (tilt-shift and stage). 0..1. Default 1; reduce motion 0.5. */
  tiltShiftScale: number;
  /** Multiplies camera follow lag. 0.25..1. Default 1; reduce motion 0.5. */
  cameraLagScale: number;
  /** Multiplies hull outline width for gameplay roles. 1..3. Default 1; high contrast 2. */
  outlineScale: number;
  /** Lower bound for gameplay-role outline opacity. 0..1. Default 0; high contrast 1. */
  outlineOpacityFloor: number;
  /** Multiplies flash intensity (§13.7). 0..1. Default 1; reduce flashing 0.5. */
  flashIntensityScale: number;
  /** Multiplies bloom strength. 0..1. Default 1; reduce flashing 0.5. */
  bloomScale: number;
}
// Renderer gains:
readonly accessibility: RenderAccessibility; // values clamped where read; uniform writes only
```

- `cameraLagScale` s scales a follow spring's response time: stiffness ÷ s², damping ÷ s (same
  damping ratio, less lag). Applies to every camera rig with a follow spring and the Group
  Camera's catch-up time.
- All six are uniform or CPU-side values: no rebuild (I1, ADR 0035).

### 13.2 Colour vision (A11Y-02)

- `signal_slots.ts` names the **signal slots**: palette slots `hero-primary`, `hero-accent`,
  `collectible`, `hazard`, `hazard-stripe` and UI colours `success`, `warning`, `danger`,
  `primary`, `secondary`, plus the four Player Colours.
- For each mode, `color_vision_layers.ts` defines Style Layer `colorVision.<mode>` (registered
  in every Style registry, accessibility band, priority 1000) that overrides those slots with a
  fixed colour-vision-safe set (TUNED hexes, one set per mode, shared by both presets), and
  `LOCAL_PLAYER_COLORS_BY_VISION[mode]` for the Player Colours.
- `checkStylePreset` (and a test over both presets × three modes) simulates each mode (Machado
  2009 matrices; tritanopia added) and requires OKLab ΔE ≥ 0.10 between every pair of signal
  slots and ≥ 0.08 between each signal slot and the preset's ground slots (`felt-grass`, `wood`,
  `sand-path`, `cream`, `soil`). A failure is TAE4014.
- Non-colour cues (I5): hazards carry the `hazard-stripe` pattern; collectibles keep their
  shapes; Player badges show the slot number; toasts with `success`/`warning`/`danger` tone show
  an icon (✓, !, ×) besides the colour; Local Player off-screen arrows show the number.
  `docs/accessibility.md` lists each signal and its cue; `signal_cues_test.ts` fails when a
  signal slot has no listed cue.

### 13.3 Text scale (A11Y-03)

- `ui.theme.textScale` (1..2) writes `--toy-text-scale` on every Overlay root. Every text size in
  `BASE_CSS`, the control CSS, the touch CSS, the engine Screens and the editor-free engine HUD is
  `calc(<size> * var(--toy-text-scale))`; `--toy-text-min` becomes
  `calc(max(16px, 1rem) * var(--toy-text-scale) + var(--toy-text-boost))`. Button and row heights
  in rem scale with it.
- Reflow: Screens use flex-wrap and `max-width: min(100%, 40rem)` panels that scroll vertically
  (`overflow-y: auto`), never `text-overflow: ellipsis` or fixed heights on text containers.
  Exit test (§19): at 200 % on 1280 × 720 and 390 × 844, no text element of an open default
  Screen, toast or HUD widget has `scrollWidth > clientWidth + 1` and none extends outside its
  Screen panel or the viewport.

### 13.4 Reduced motion (A11Y-04)

The existing `reduceMotion` layer (motion × 0.5, shake 0, roll 0) stays; while it is active the
settings applier also sets `renderer.accessibility.tiltShiftScale = 0.5` and
`cameraLagScale = 0.5`, and the UI keeps its M05 fades. Test: with reduce motion on, trauma
produces zero shake offset, the feel squash amplitude is half, the DoF blur uniform is half, and
the follow spring's lag (time to 90 % of a step) is half.

### 13.5 High contrast (A11Y-08)

- `ui.theme.highContrast` swaps the eleven colour variables for a high-contrast set derived from
  the current panel lightness: `panel` opaque near-white (L ≥ 0.97) or near-black (L ≤ 0.12),
  `text` the opposite extreme, `border` = `text`, `--toy-border-width` ≥ 3 px, focus ring 4 px,
  `--toy-shadow-soft: none`, status colours adjusted until each label on its fill is ≥ 7:1.
  `data-toy-high-contrast="true"` on the Overlay root. Test: text on panel ≥ 7:1, every button
  label ≥ 7:1, borders ≥ 4.5:1 on both presets.
- Gameplay outlines: `outlineScale` 2 and `outlineOpacityFloor` 1 for roles `characters`,
  `interactive`, `collectibles`, `hazards` (the M03 `colorAssist` row of style-system.md, now a
  setting).

### 13.6 Assists (A11Y-07)

- **Hold-to-toggle:** `input.toggleActions` names button Actions; with `input.toggleMode` true
  (settings `holdToToggle`), a press of such an Action flips its held state (pressed edge on the
  first press, released edge on the second); other readers see an ordinary held Action. TAE3023
  for a name that is not a button Action.
- **Game speed:** `TimeControl.assistScale` (0.5..1, TAE1116 outside) multiplies the existing
  scale (effective scale = `scale × assistScale`); set only while the Room is offline, reset to 1
  on join (I3). The Accessibility tab shows the row disabled with a hint while online.
- **Jump assist:** `physics.assists = { coyoteTimeScale: 2, jumpBufferScale: 1.5 }` (defaults 1);
  the jump step multiplies each Character Controller's `coyoteTime` and `bufferTime` by them for
  Player-input controllers only.
- **Aim assist:** `game.targetAssist.alwaysOn` (§12.6).

### 13.7 Flash limiting (A11Y-09)

```ts
export interface ScreenFlashOptions {
  readonly color?: Color;        // default white
  readonly intensity?: number;   // 0..1, default 0.6 (× accessibility.flashIntensityScale)
  readonly durationS?: number;   // default 0.15, 0.05..1
}
export const FLASH_LIMIT_PER_SECOND = 3;
export interface FlashStats {
  readonly requested: number;            // renderer.flash calls
  readonly suppressed: number;           // refused by the limiter
  readonly guardOnsets: number;          // luminance onsets the guard measured (input)
  readonly guardDamped: number;          // onsets the guard damped
  readonly outputOnsetsMaxPerSecond: number; // highest onsets/s measured after the guard
}
// Renderer gains:
/** Full-screen flash overlay. False when the limiter refused it (more than 3 onsets in 1 s). */
flash(options?: ScreenFlashOptions): boolean;
readonly flashStats: FlashStats;
```

- **Limiter:** onsets are counted in a sliding 1 s window of real time; a `flash` that would be
  the 4th onset is refused (returns false, `suppressed++`); a flash while another is still
  visible extends it without a new onset.
- **Luminance guard:** every post graph (all Quality Presets) ends with a guard stage that
  measures the mean output luminance (a reduction to a tiny target read back asynchronously,
  latency ≤ 3 Frames) and counts onsets (mean OKLab L rising ≥ 0.15 within 0.25 s). When an onset
  would be the 4th within 1 s, a guard weight ramps up that compresses the frame's luminance
  toward the previous mean until the window clears. It is always on, uniform-driven (no
  rebuild), costs ≤ 0.3 ms GPU on `low` (TUNED budget, checked by the probe), and measures the
  guarded output for `outputOnsetsMaxPerSecond`.
- Engine sources: every full-screen flash the engine or Gameplay Kit produces goes through
  `renderer.flash` (`flash_sources_test.ts` greps render, engine and kit for full-screen overlay
  writes outside `flash.ts`).
- Fixture: the sandbox code Level `flashTest` (automation builds) bursts a full-screen white
  particle emitter and calls `renderer.flash` 10 times per second; `flash_limiter.e2e.ts`
  asserts `outputOnsetsMaxPerSecond ≤ 3` and that pixel captures over 2 s show at most 3 onsets
  per second.

---

## 14. Settings Screen additions

- **Graphics:** Fullscreen (toggle, only with `capabilities.fullscreen`), Dynamic resolution
  (toggle), Frame rate cap (`auto` / `display` / 60 / 30 stepper), existing Quality and
  resolution scale.
- **Controls:** Touch controls `auto`/`on`/`off` is not a setting (Game option); when touch
  controls are visible: "Customise touch controls" (opens §12.4's Screen), Mirror (toggle),
  Size (75–150 %), Opacity (20–100 %).
- **Accessibility:** Text size (100–200 %, step 25), Colour vision (stepper of the four modes),
  High contrast, Reduce flashing, Hold to toggle (only when the Game names `toggleActions`), Game
  speed (50–100 %, step 10; disabled online), Jump assist, Aim assist; existing rows unchanged.
- Every row writes `game.settings.update` and takes effect at once; new engine String Table keys
  `engine.settings.*` in `en` and `de`.

---

## 15. Benchmarks and budget checks (QA-08, PERF-11)

### 15.1 TypeScript benchmarks

- Every existing `*_bench.ts` keeps working with `deno bench`. A benchmark's id is
  `<path from the repo root>#<bench name>`.
- `tools/perf/calibration_bench.ts` defines bench `calibration`: a fixed pure-TS workload
  (typed-array float math, a 10,000-element sort, a Map fill) of about 5 ms.
- `deno task bench:check [--artifact <file>] [--filter <substring>]`:
  1. runs `deno bench --json` over `packages/` and `apps/` plus the calibration file and, when
     `dotnet` is on the PATH, `deno task bench:server` (§15.2);
  2. computes each bench's **calibrated ratio** = its mean ÷ the calibration mean of the same run
     (server benches: ÷ the server calibration);
  3. a bench whose ratio exceeds `baseline × (1 + regression)` is rerun alone (`--filter`) with
     its calibration; it fails (TAE9717) only if the rerun's ratio also exceeds the limit;
  4. absolute limits: `server/room.openWorld.tick64` mean ≤ `limits.server.tickMs`,
     `server/critical.chunk` mean ≤ `limits.server.criticalChunkMs` (TAE9717 too);
  5. writes every ratio to `--artifact` (JSON `{ benchmarks: { id: ratio }, raw: … }`);
  6. a bench without a baseline is listed with TAE9719 (warn) and passes.
- `deno task bench:accept <artifact.json…>` writes the artifacts' ratios into `budgets.json`
  `benchmarks` (several artifacts: the median per id). Baselines come from the CI `bench` job's
  artifact (`bench-results`), never from a developer machine.

### 15.2 Server benchmarks

`server/bench/ToyArtEngine.Server.Bench/` (console, `net11.0`, not packed, not AOT), run by
`deno task bench:server [--json <file>]` (`dotnet run -c Release --project …`):

| Id                              | What                                                                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `server/calibration`            | fixed managed workload (like the TS one)                                                                                                 |
| `server/room.openWorld.tick64`  | one Open World Room (the bench's own Level fixture) with 64 in-process members moving, mean ms per Tick over 600 Ticks after 200 warm-up |
| `server/room.snapshot.encode64` | Snapshot encoding for one member with 63 relevant Player Characters, mean µs                                                             |
| `server/critical.chunk`         | `terrain@1` + `layout@1` + `placements@1` + `walkable@1` for one Chunk, mean ms                                                          |

It uses `ToyArtEngine.Testing`'s `RoomFixture` where it fits; stream S records in an
Implementation note what it needed beyond it.

### 15.3 Bundle budgets

- `deno task perf:check` (in `ci:static` right after `build` and `check:bundle`): measures `eager`
  (the existing eager entry group), `core` (§4.1) and `total` for `apps/sandbox/dist` and
  `apps/demo/dist`; fails (TAE9718) on > 10 % over the baseline or `core` over 1.5 MB; missing
  baselines warn (TAE9719).
- `deno task perf:accept` writes the current build's numbers into `budgets.json` `bundles`
  (gzip of deterministic build output, so a local build is fine).
- `check:bundle`'s 80 kB eager growth cap stays (§2.3); the two checks answer different questions
  (absolute growth since M05 vs. regression since the last accepted build).

---

## 16. Soak tests and bots (QA-07, PERF-04)

### 16.1 CLI

```text
deno task soak [--url <server>] [--bots 64] [--minutes 30] [--level <Level Asset ID>]
               [--latency 60] [--jitter 20] [--loss 1] [--browser none|desktop|mobile]
               [--seed 7] [--report <file.json>]
```

- Without `--url` it starts the DevHost (`dotnet run -c Release`) on a free port with a generated
  Admin API Key and soak configuration (guest sign-in and connection rate limits raised through
  configuration only, never by code exemptions), and stops it afterwards. With `--url` it needs
  `TOYART_SOAK_ADMIN_KEY`.
- Default Level: the sandbox's Open World Level (`level.open-world`).
- Network simulation: each bot applies the NET-20 `NetworkSimulation` (`latencyMs`, `jitterMs`,
  `lossPercent`) to its own sends and receives.

### 16.2 Bots (`tools/soak/bot.ts`)

A bot is a protocol-level client: guest sign-in through `@toyart/net`, `createRealtimeClient`
with Deno's `WebSocket`, quick join into the Open World Room, then like a real client it places
its Player Character (the Level's player Prefab), requests Chunks for the `low` Streaming Rings
and discards their content after decoding, and sends owned updates at the client send rate along
a seeded walk (`bot_paths.ts`: 3 m/s, turning every 2–6 s, within 64 m of its spawn, the spawn's
height). It records bytes received, its sent positions by server Tick, disconnects and resumes.
Bots share one Deno process; each runs on its own timer, never in one loop that blocks another.

### 16.3 Sampling and checks (`soak_sampler.ts`, `soak_report.ts`)

Every 10 s: `GET /api/admin/rooms/{id}` (tick and tick profile), `GET /api/admin/status`
(process memory), each bot's received bytes. After a 60 s warm-up:

| Check                   | Pass                                                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Server tick             | every sample's `tick.p95Ms` ≤ `limits.server.tickMs` (10)                                                                        |
| Downstream              | mean over bots of received bytes ÷ seconds ≤ `limits.server.downstreamKBps` (16 KB/s)                                            |
| Server memory           | `gcHeapBytes` at the end ≤ value at 25 % of the run × 1.10 + 16 MB                                                               |
| Desync                  | every 10 s, 8 seeded bot pairs: A's latest Snapshot position of B for server Tick t is within 0.1 m (TUNED) of what B sent for t |
| Connections             | no unexpected disconnect and no refused join                                                                                     |
| Browser (when not none) | heap max ≤ the device class budget; heap at the end ≤ value at 25 % × 1.10 + 16 MB; no console error                             |

`--browser desktop|mobile`: one headless Chromium page (`--enable-precise-memory-info`; mobile:
390 × 844, touch, 4× CPU throttle, `quality=low`) joins the same Room through the sandbox page
and walks its Player Character in a loop; it samples `performance.memory.usedJSHeapSize`.
The report is JSON plus a summary table; any failed check exits 1 with TAE9720 naming it; setup
failures exit 2 with TAE9721.

### 16.4 Where it runs

- `ci.yml` job `soak-smoke` (ubuntu, ≤ 10 min): `deno task soak --bots 64 --minutes 2`.
- `.github/workflows/nightly.yml` (`schedule: cron "0 3 * * *"` and `workflow_dispatch`; jobs
  `timeout-minutes: 45`): `soak-30` (`--bots 64 --minutes 30 --browser desktop`) and `memory-30`
  (`--bots 15 --minutes 30 --browser mobile`); both upload their reports.
- The first full 30-minute run is done on the reference machine before the PR and recorded on
  the milestone page (the nightly workflow runs from `main` only after the merge).

---

## 17. Cross-browser, mobile, load and memory e2e (QA-12, QA-17, PERF-02, PERF-03)

- `apps/sandbox/e2e/e2e_browser.ts`: `launchE2eBrowser(options?: { args?: readonly string[] })`
  launches `TOYART_E2E_BROWSER` (`chromium` default, `firefox`, `webkit`) with the SwiftShader
  flags on Chromium only. Existing specs keep Chromium; only `crossbrowser.e2e.ts` honours the
  variable.
- `crossbrowser.e2e.ts`: sandbox `hello` renders ≥ 60 Frames without console errors and reports a
  backend; the platformer course moves and jumps the character by keyboard; the pause Screen and
  Settings open, text size 200 % applies; `assetsDemo` loads its KTX2 textures and the skinned
  toy; the demo draws its first Frame. With `TOYART_E2E_FORCE_WEBGL2=1` every page gets
  `?renderer=webgl2` and the test asserts `backend === "webgl2"`.
- `mobile.e2e.ts` (Chromium, 390 × 844, `isMobile`, `hasTouch`, scale 3, CPU throttle 4×):
  `quality=auto` resolves to `low`, frame cap target 30; the `topDown` Touch Layout shows (stick,
  A, B; C hidden while unbound); touch pointer drags on the stick move the character; A jumps;
  a tap on a known Entity emits `touchTapped` with it; the customisation Screen moves A, the
  position persists across a reload; mirroring flips the stick to the right; at 200 % text no
  Screen text clips. Frame rate is logged, not asserted.
- `load_budget.e2e.ts`: the demo's production build, cache disabled, CDP throttle 20 Mbit/s down,
  5 Mbit/s up, 40 ms latency; `firstPlayableMs` (new `__toyart.state().firstPlayableMs`: time
  from navigation start to the first Frame after the start Level is ready and input is attached)
  ≤ 5000.
- `memory.e2e.ts`: the soak's browser session for 2 minutes (desktop, then mobile) against a
  DevHost with 8 bots; heap within budget and no growth beyond §16.3.
- `frame_budget.e2e.ts`: §4.2 draw-call and triangle limits; a `low` case with 15 Remote Copies
  (spawned through automation from the windup toy Prefab).
- `device_loss.e2e.ts`: `__toyart.loseDevice()` → restored, same Entity count, a capture close
  to the one before (mean OKLab ΔE ≤ 0.02), the page marker set before the loss still present (no
  reload), Ticks advanced during recovery. WebGL2 in CI; the WebGPU variant runs with
  `TOYART_E2E_WEBGPU=1` (as `hello.webgpu`) and is recorded on the milestone page.
- `flash_limiter.e2e.ts` (§13.7) and `accessibility.e2e.ts` (§13.3 reflow at two viewports,
  §13.5 contrast from computed styles, colour vision layer active, reduced motion zero shake).

New e2e shards in `ci.yml`: `firefox`, `webkit` (each installs its browser), `webgl2`,
`mobile`, `perf-e2e` (frame_budget, load_budget, device_loss, flash_limiter, accessibility) and
`memory` (with .NET). `e2e_shards_test.ts` stays green. The `install-playwright` action gains a
`browsers` input (default `chromium`).

---

## 18. Errors

| Code    | Title                                             | Where                                     |
| ------- | ------------------------------------------------- | ----------------------------------------- |
| TAE1116 | Assist time scale out of range                    | `time.assistScale`                        |
| TAE2015 | Quality stepped up                                | info log (§8.3)                           |
| TAE2018 | Renderer recovery failed                          | error log + error Screen (§9.2)           |
| TAE2019 | GPU device lost too often                         | error log + error Screen (§9.2)           |
| TAE3021 | Invalid Touch Layout                              | `validateTouchLayout`, Project Definition |
| TAE3022 | Toggle Action is not a button Action              | `input.toggleActions`                     |
| TAE4014 | Signal colours too close for a colour vision mode | `checkStylePreset`                        |
| TAE9045 | Fullscreen not available                          | warn, `platform.fullscreen.request`       |
| TAE9046 | Orientation lock refused                          | info, `platform.orientation.lock`         |
| TAE9047 | Invalid frame rate cap                            | `frameRateCap` option or setter           |
| TAE9048 | Invalid target assist options                     | `targetAssist.configure`, option          |
| TAE9049 | Game speed is offline only                        | info when set while in a Room             |
| TAE9050 | Memory budget exceeded                            | warn once per kind (§4.1)                 |
| TAE9717 | Benchmark over budget                             | `bench:check`                             |
| TAE9718 | Bundle over budget                                | `perf:check`                              |
| TAE9719 | No baseline                                       | warn, `bench:check` / `perf:check`        |
| TAE9720 | Soak check failed                                 | `soak`                                    |
| TAE9721 | Soak setup failed                                 | `soak`                                    |
| TAE9722 | Invalid budget file                               | `tools/perf/budgets.ts`                   |

Every code gets its `## <code> <title>` entry in `docs/errors.md` (Seed writes them from this
table and the sections it names) and its catalog entry (`coreErrors`, `renderErrors`,
`inputErrors`, `styleErrors`, `engineErrors`, `toolchain_errors.ts`).

---

## 19. Tests and CI

### 19.1 Exit criteria → tests

| Exit criterion                                                                                                             | Test                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Each starter holds 60 fps on desktop `high` (simulation ≤ 4 ms, render CPU ≤ 6 ms); 30 fps on the reference phone on `low` | `probe:fps --url` per Starter Template on the reference machine (recorded, VERIFIED); `probe:fps --mobile` proxy (recorded); the reference phone in the release checklist (manual, `docs/performance.md`); `frame_budget.e2e.ts` |
| JS heap ≤ 512 MB / ≤ 256 MB in a 30 min Open World session; first playable frame ≤ 5 s at 20 Mbit/s                        | nightly `soak-30` and `memory-30` (first run recorded); `memory.e2e.ts` (CI, 2 min each); `load_budget.e2e.ts` (CI)                                                                                                              |
| QA-07: 64 bots for 30 min with latency/loss: tick ≤ 10 ms, ≤ 16 KB/s per client, no memory growth or desync                | `soak` (CI 2 min `soak-smoke`, nightly 30 min; the first 30 min run recorded); `soak_report_test.ts`, `soak_sampler_test.ts`, `bot_paths_test.ts`; xUnit `Diagnostics/RoomTickProfilerTests.cs`                                  |
| CI fails on a > 10 % regression of any benchmark or bundle size                                                            | `bench_check_test.ts` (calibration, confirmation rerun, absolute limits, missing baselines), `perf_check_test.ts`, `budgets_test.ts`; CI jobs `bench` and `ci:static`                                                            |
| E2E passes on Chromium, Firefox, WebKit, forced WebGL2 and mobile emulation                                                | shards `firefox`, `webkit`, `webgl2`, `mobile` + the Chromium suite                                                                                                                                                              |
| A simulated WebGPU device loss restores the scene without a reload                                                         | `device_loss.e2e.ts` (WebGL2 in CI; WebGPU with `TOYART_E2E_WEBGPU=1`, recorded); `renderer_recovery_test.ts` (fake backend: state machine, limits, TAE2018/2019)                                                                |
| Reduced motion disables shake, lowers squash, tilt-shift and camera lag                                                    | `reduce_motion_test.ts` (engine, extended), `render_accessibility_test.ts` (DoF uniform, spring response), `accessibility.e2e.ts`                                                                                                |
| Flash limiter caps full-screen flashes at 3/s with a flashing VFX fixture                                                  | `flash_limiter_test.ts`, `flash_guard_test.ts` (pure onset logic), `flash_limiter.e2e.ts` with `flashTest`                                                                                                                       |
| Text at 200 % reflows without clipping                                                                                     | `accessibility.e2e.ts`, `mobile.e2e.ts`; `text_scale_test.ts` (variables)                                                                                                                                                        |

### 19.2 Further tests

- Core: `system_profiler_test.ts` (stats, rings, disabled costs nothing), `system_profiler_alloc_test.ts`
  (enabled: zero bytes per Frame), `time_assist_scale_test.ts`.
- Render: `dynamic_resolution_test.ts`, `adaptive_quality_test.ts` (start pick, down only at the
  floor, single step up with GPU headroom, never without GPU timing), `animation_lod_test.ts`
  (strides, off-screen, always-full roles), `far_outlines_test.ts`, `mip_skip_test.ts`,
  `lod_bias_test.ts`, `flash_limiter_test.ts`, `render_accessibility_test.ts`, alloc gates for
  the controller, animation LOD and flash guard Systems.
- Input: `touch_layout_test.ts` (validation, every TAE3021 rule), `resolve_touch_layout_test.ts`
  (Project override, Player overrides, mirroring, scale/opacity clamps), `touch_runtime_test.ts`
  (fake DOM: stick, buttons, zones, swipe, tap, unbound buttons hidden, editing mode),
  `toggle_actions_test.ts`.
- UI: `text_scale_test.ts`, `high_contrast_test.ts` (contrast ratios on both presets),
  toast icon test.
- Style: `color_vision_layers_test.ts` (ΔE rules for 2 presets × 3 modes; tritanopia matrix),
  `signal_cues_test.ts`.
- Engine: `settings_v4_migration_test.ts` + fixture, appliers per field, `platform_service_test.ts`
  (fake navigator/document), `auto_pause_test.ts` (offline holds, online not),
  `frame_rate_controller_test.ts` (cap, paused, unfocused, idle, tolerance), `start_quality_test.ts`,
  `target_assist_test.ts`, `tap_to_interact_test.ts` (kit Interactable in range / out of range),
  default Screen tests for the new rows and the touch layout Screen (headless UI fake),
  `memory_budget_warning_test.ts`.
- Assets/audio: `manifest_v5_test.ts` + fixture, importer bitrate test, low-bitrate pick test.
- Physics: `jump_assist_test.ts` (coyote and buffer windows scaled for Player controllers only).
- Server: `RoomTickProfilerTests.cs` (phases, rings, metric), admin status/Room detail DTO tests,
  the bench project builds in `dotnet build` (it is in the solution).
- Tools: `budgets_test.ts`, `bench_check_test.ts`, `perf_check_test.ts`, `soak_*_test.ts`,
  `fps_probe` argument tests, `e2e_shards_test.ts` (new shards).

### 19.3 CI changes

- `ci.yml`: e2e shards of §17; job `bench` (`bench:check --artifact`, uploads `bench-results`);
  job `soak-smoke`; `perf:check` inside `ci:static`. Every job keeps `timeout-minutes: 10`; a
  new shard that runs over 8 minutes on its first CI run is split.
- New `nightly.yml` (§16.4).

---

## 20. Streams; ADRs; terms; doc updates

### 20.1 Streams

| Stream | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seed   | §3 format + migration + fixture + defaults; §18 codes in every catalog and `docs/errors.md`; every public type and member of this document declared with inert behaviour (renderer members, QualitySettings fields with their values, core profiler disabled, `assistScale`, `physics.assists`, the engine facades `platform`, `frameRate`, `profiler`, `targetAssist`, `assistTarget`, `touchTapped`, render events, new Touch binding names and Glyph keys, InputOptions fields); Asset Manifest v5 bump + migration + fixture + `assets:import`; `tools/perf/budgets.json` skeleton + `budgets.ts`; exports; `deno task codegen`. Tree builds and tests pass |
| R      | `packages/render` except `backend/skinning/`, `outline/`, `backend/assets/`, `lod/`: §5.3, §8 controllers (fed from render's frame times and a `targetFps` seam the engine sets), §9, §13.1 knobs in rigs and post, §13.7                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| V      | §10 and §11: `render/backend/skinning/`, `render/outline/` (+ §13.5 outline scale and floor), `render/backend/assets/`, `render/lod/`, `packages/assets`, `tools/assets`, `packages/audio` loader                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| C      | `packages/core` (§5.1, `assistScale`), engine `platform/`, `frame_rate/`, `profiling/`, `quality/`, `browser_game_handle.ts`, automation members (`perf`, `platform`, `loseDevice`, `firstPlayableMs`), F3 line, TAE9050                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| I      | `packages/input` (§12, hold-to-toggle), engine `touch/` (lazy glue, tap-to-interact, target assist), kit Interactables tap hook and enemy `assistTarget`, the touch layout Screen                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| A      | `packages/ui` (text scale, high contrast, touch CSS, toast icons), `packages/style` (colour vision), `packages/physics` (assists), engine `settings/` appliers (all of §3), settings Screen rows (§14), Player badge numbers check, `docs/accessibility.md`                                                                                                                                                                                                                                                                                                                                                                                                     |
| S      | `server/` (§5.4, bench project, admin DTOs), `tools/soak/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Q      | `tools/perf/` (all but the Seed skeleton), `deno.json` tasks of M18 (`bench:check`, `bench:accept`, `bench:server`, `perf:check`, `perf:accept`, `soak`), `apps/sandbox/e2e/` new specs + `e2e_browser.ts`, the `flashTest` Level, `apps/sandbox/perf/`, `.github/` (ci.yml, nightly.yml, install-playwright), `docs/performance.md`                                                                                                                                                                                                                                                                                                                            |
| E      | After integration: `docs/mobile.md`, package READMEs, `docs/architecture/overview.md`, `CONTEXT.md` (§20.3), `docs/features.md` notes, `docs/art-style/style-system.md` (quality, accessibility layers), `docs/local-coop.md` colour vision note, `templates/README.md` if templates change                                                                                                                                                                                                                                                                                                                                                                     |

Order: Seed; then R ∥ V ∥ C ∥ I ∥ A ∥ S ∥ Q in worktrees on the disjoint folders above (the
engine's `game.ts`, `create_game.ts`, `game_options.ts`, `mod.ts` and `apps/sandbox/main.ts` are
Seed's; later streams change them only through the seams Seed created, and the integrator
resolves any remaining overlap); then integration; then review, verification and fixes; E in
parallel with review. Each deviation is recorded as an "Implementation note" in the section it
changes.

### 20.2 ADRs

| ADR  | Title                                                                                      |
| ---- | ------------------------------------------------------------------------------------------ |
| 0117 | Performance budgets live in one file; CI checks calibrated benchmarks and bundle baselines |
| 0118 | Device loss recovery recreates the renderer and rebuilds render state from Components      |
| 0119 | Adaptive quality: dynamic resolution first, Quality steps second, one step up per Game     |
| 0120 | Touch Layouts are data per Perspective with Player overrides in Local Settings             |
| 0121 | Accessibility settings drive engine knobs; colour vision overrides only the signal colours |
| 0122 | Soak bots are protocol-level clients; the 30-minute soak runs nightly                      |
| 0123 | Full-screen flashes are limited by one flash API and a luminance guard                     |

### 20.3 Terms (`CONTEXT.md`)

**Budget File**, **Calibrated Ratio**, **Reference Hardware**, **Capability Report**, **Frame
Rate Cap**, **Dynamic Resolution**, **Adaptive Quality**, **Device Loss Recovery**, **Animation
LOD**, **Touch Layout**, **Touch Control**, **Look Zone**, **Target Assist** (Assist Target),
**Signal Slot**, **Colour Vision Mode**, **Text Scale**, **High Contrast**, **Assists**
(Hold-to-Toggle, Game Speed, Jump Assist, Aim Assist), **Screen Flash**, **Flash Limiter**,
**Luminance Guard**, **Soak**, **Soak Bot**.

### 20.4 Doc updates

Listed per stream above. The milestone page, `AGENTS.md`, the root `README.md` Status and
`docs/roadmap/README.md` are written by the main session.

---

## 21. Deferred

- Instanced GPU skinning for crowds of far characters (PERF-12 is met by animation LOD, mesh LOD
  and far outlines).
- A startup GPU micro-benchmark before the first Frame (the capability pick plus the adaptive
  controller replace it).
- Touch rebinding of individual Actions to other Touch Controls in the settings Screen (the
  Touch Layout chooses bindings; Games set them).
- Per-Local-Player accessibility settings (M20 §16 stands: one device, one settings document).
- Running the full e2e suite on Firefox and WebKit (the cross-browser suite covers the engine's
  browser surface; Chromium runs everything).
- Storybook scroll-factor parallax cards on `low` and a mobile retune of Style Presets (M03 §19);
  measured need first.
- Cache Storage for repeat loads (AST-15's optional half).

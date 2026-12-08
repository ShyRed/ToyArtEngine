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
World for 2 minutes in CI (ADR 0122). E2E runs on Chromium, Firefox, WebKit, forced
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
| Soak                    | `deno task soak`: protocol-level headless bots (default 64) on one Open World with simulated latency and jitter; samples the server through the Admin API; checks tick time, downstream per client, memory growth, desync and disconnects. PR CI: 64 bots for 2 min. ADR 0122.                                                               |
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

- Implementation note (q): §0.1. Firefox, WebKit, forced WebGL2 and the CDP throttling could not
  be run on the development machine; the CI shards confirm them. When Firefox or WebKit cannot
  create a WebGL2 context on the runner, `crossbrowser.e2e.ts` fails, unless the shard sets
  `TOYART_E2E_ALLOW_NO_WEBGL=<browser>` (the recorded decision that goes with the open issue on the
  milestone page): then it asserts TAE2001, logs the open issue and reports its five cases as
  ignored steps, so a green shard never hides a browser without WebGL2.
- Implementation note (fix): §0.1. Firefox on the CI runner has no GPU and blocklists WebGL2 on
  its software GL ("AllowWebgl2:false restricts context creation on this system"), so the sandbox
  failed with TAE2001. The sandbox logs a failed start and draws no error text, so the test's wait
  for "TAE2001" on the page never matched and it timed out instead of reporting the missing WebGL2.
  The e2e Firefox now launches with `webgl.force-enabled` and `gfx.blocklist.all: -1`
  (`FIREFOX_E2E_PREFS`, the counterpart of Chromium's SwiftShader flags); headless it then still
  found no native GL ("tryNativeGL", also with `gfx.x11-egl.force-enabled`), so the `firefox`
  shard runs it headed under `xvfb-run` (`TOYART_E2E_HEADED=1`), where Mesa serves GLX. The
  test reads TAE2001 from the console and reports the page's console lines with it. If the runner
  still has no WebGL2, the shard fails naming it, and the §0.1 decision (`TOYART_E2E_ALLOW_NO_WEBGL`)
  is the owner's.
- Implementation note (fix): §0.1, §7. The suspected cause of the CI-only timing failures, the
  frame rate rule's 30 fps for a visible page without focus, was ruled out: Playwright's Chromium
  emulates focus, so `document.hasFocus()` is true on every e2e page and the target stays at the
  display rate. The `unfocused` reason is unchanged.
- Implementation note (r): §0.1. The three.js call names were confirmed against 0.187:
  `new WebGPURenderer({ trackTimestamp: true })`, `renderer.resolveTimestampsAsync("render")`
  (resolves to the last Frame's GPU ms) and `renderer.backend.trackTimestamp` to switch the queries
  off while nobody reads them; WebGL2 without `EXT_disjoint_timer_query_webgl2` leaves `gpuMs`
  NaN.

### 0.2 Considered and not adopted

- **Wall-clock benchmark thresholds without calibration.** Shared runners vary by more than 10 %
  between runs; a calibration ratio plus a confirmation rerun keeps the rule usable (ADR 0117).
- **Instanced skinned characters.** Far characters get animation LOD, mesh LOD and no outline;
  GPU skinning instancing is a renderer rewrite for one budget line (deferred, §21).
- **Touch controls drawn in the canvas.** UI is HTML in Overlay Slots (AGENTS.md).
- **Colour-vision filters over the whole frame (daltonization).** They shift every colour and
  fight the art style; only the signal colours change (ADR 0121).
- **A 30-minute soak (nightly or in CI).** A CI job cannot fit the 10-minute job rule and a
  nightly workflow reports only after the merge; PRs run 2 minutes (ADR 0122).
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
  CI (bundles, benchmarks, draw calls, triangles, load, the 2-minute soak, the 2-minute memory
  sessions) or the reference-machine probe whose result is recorded on the milestone page.
- **I7 Every job in `ci.yml` stays at 10 minutes or less.**
- **I8 No reload for recoverable faults.** A device loss and a Quality switch keep the World,
  the Room connection and the UI.

- Implementation note (render): I2, §5.3, §13.7. Two asynchronous GPU readbacks allocate inside
  three.js and stay outside the PERF-05 gates, which cover the engine's own per-Frame code:
  the Luminance Guard's probe readback (`readRenderTargetPixelsAsync`, one in flight, so one
  Promise chain and one result buffer every 1–3 drawn Frames, whether a flash shows or not) and
  `resolveTimestampsAsync` (every drawn Frame while profiling or while Adaptive Quality can still
  step up). The guard has to measure every Frame to catch onsets that do not come from
  `renderer.flash` (particles, emissive bursts), and the step-up check needs every Frame's GPU
  time, so neither is throttled; the steady garbage is a few hundred bytes per Frame, collected by
  the young generation. Probing ends once the step up is spent or the next level is one Adaptive
  Quality already stepped down from (§8.3).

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

- Implementation note (seed): §2.2, §9.1, §12.6. Like every earlier Component and event, the
  exported constants are PascalCase over a camelCase registered name: `AssistTarget`
  (`"assistTarget"`), `TouchTapped` (`"touchTapped"`), `PageVisibilityChanged`
  (`"pageVisibilityChanged"`), `RenderDeviceLost` (`"renderDeviceLost"`) and
  `RenderDeviceRestored` (`"renderDeviceRestored"`).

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

- Implementation note (c): §2.3, §5.2. `game.profiler.enable()` resolves at once: the report code
  is core's synchronous `simulation.profiler.report()` (the contract's `SimulationProfiler.report()`
  must work in core alone), so there is no report chunk to load; `__toyart.perf()` is synchronous
  and stays in the eager automation object. Measured eager growth of stream C on the sandbox
  production build: core about +1.0 kB gzip (rings, phase sums, report), engine about +1.9 kB
  (Frame Rate Cap, display rate estimate, platform facade, `?profile`, F3 line, automation
  members); the sandbox is at +86.8 kB since M05 (Seed: +83.5 kB), the demo at +84.5 kB (Seed:
  +81.3 kB). The page side of platform services (GPU probe, Capability Report completion, start
  Quality correction, fullscreen, orientation lock, auto-pause, idle activity listeners, memory
  warnings and the `platformErrors` text) is behind one `import()` (`platform/browser_platform.ts`).
- Implementation note (r): §2.3. The step-up probe is not a separate lazy chunk: it is a few
  comparisons in `adaptive_quality.ts` inside the backend chunk, which is lazy already; GPU
  timestamps are only resolved while it can still step up.
- Implementation note (integration): §2.3, §15.3. Measured after merging every stream
  (`deno task build`, then `deno task check:bundle`): the eager chunks grew +93.2 kB gzip since
  M05 for the sandbox and +90.8 kB for the demo (Seed: +83.5 kB and +81.3 kB; +94.0 kB and
  +91.7 kB before `validateTouchLayout` moved to the lazy entry, §12.2). The M18 code that
  must run before the first Frame (settings v4 appliers, the `game.platform`, `game.frameRate`,
  `game.profiler` and `game.targetAssist` facades with their Systems, the touch glue and Touch
  Layout settings validation, the theme's Text Scale, High Contrast and Colour Vision knobs, the
  Simulation profiler rings, the device loss coordinator and the flash limiter) adds about 27.6 kB
  minified (about 10.5 kB gzip); moving the M01 touch controls behind `@toyart/input/touch` paid
  back 4.1 kB minified. 84 kB is out of reach without moving code that predates M18 (the net
  client, replication and the protocol codecs, which only a Room join needs, are about 240 kB
  minified of the eager chunks), so the cap stays at 80 kB and `check:bundle` fails until that
  refactor lands.
- Implementation note (bundle): §2.3, §15.3. That refactor landed for its largest part, the
  message codec, and `check:bundle` passes at the 80 kB cap: the eager chunks grew +77.9 kB gzip
  since M05 for the sandbox and +75.5 kB for the demo (from +93.2 kB and +90.8 kB). The protocol
  codegen writes the engine protocol as two modules: `protocol.g.ts` keeps the types, enums,
  `PROTOCOL_VERSION`, `PROTOCOL_SCHEMA_HASH`, `MessageId`, `messageDirection` and the built-in
  descriptors with the payload codecs they need (Games use these before any Room);
  `protocol_codec.g.ts` holds `encodeMessage`, `decodeMessage`, the JSON debug codec and the
  validators of every struct and message (about 126 kB minified that were eager). The realtime
  transport loads it with `import()` (`realtime/protocol_codec_loader.ts`) when the first socket
  is created: it holds back `onOpen`, so `Hello` waits for the codec, and decodes frames that
  arrived before it afterwards; a failed load closes the attempt like a failed socket (TAE8101,
  code 1006) and the reconnect path loads again. `@toyart/net` still exports the four codec
  functions; `toyartVite()` gains the build-only plugin `toyart-lazy-codec`, which marks the
  codec module free of side effects, because Rolldown otherwise places a module that an eager
  module re-exports in the eager chunks even when no eager code uses it. Offline Games never
  load the codec. The rest of the net client and replication stay eager: `createGame` builds the
  replication Plugin before the Simulation exists, and moving it is no longer needed for the cap.
  The M18 code that runs before the first Frame stays as measured above.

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

- Implementation note (a): §3, §12. The touch runtime is lazy (stream I) and not a member the
  settings store can reach at attach. `SettingsTarget` gains an optional
  `touch: { setOverrides(settings: TouchLayoutSettings) }`; the `input.touchLayout` applier calls
  it on attach and on every change. The engine passes no `touch` target (see the integration note below).
- Implementation note (a): §3. `aimAssist` (`game.targetAssist`), `frameRateCap`
  (`game.frameRate`) and the Room status for `gameSpeed` live on the Game handle, which exists
  only after the settings store attached. They go through a `gameLink` Resource that `createGame`
  fills after building the handle (one edit in `create_game.ts`); a field applied before the link
  waits and is applied by the per-Frame `sync()` of the store on the first Frame after it. Once
  linked, the Game Speed applier re-applies on every Room status change (1 in a Room).
- Implementation note (fix): §3, §7. `graphics.frameRateCap` is a required field whose default is
  `"auto"`, so a stored `"auto"` cannot tell "never chose" from "chose auto". The applier treats
  the setting `"auto"` as "the Game's cap": it applies `createGame({ frameRateCap })` (itself
  default `"auto"`); `"display"`, `"60"` and `"30"` apply as they are. So a Game's option holds
  until the Player picks another cap, and picking `auto` again returns to the Game's choice.
- Implementation note (fix): §3, §13.6. `accessibility.holdToToggle` sets `toggleMode` on every
  Local Player's Input, not only the `input` Resource of slot 0: on each change for the slots that
  joined, and in the store's per-Frame `sync()` for slots that joined since (drop-in joins get it
  on the next Frame). `SettingsTarget` gains the optional `localPlayers` Resource for this.
- Implementation note (integration): §3. The settings store merges `input.touchLayout` field
  by field like `audio.volumes`, so `update({ input: { touchLayout: { mirrored: true } } })` keeps
  the other fields (`controls` is a record and replaces).
- Implementation note (integration): §3, §12.4. The engine passes no `SettingsTarget.touch`:
  the touch glue reads `game.settings.value.input.touchLayout` when the runtime loads and follows
  `settings.onChange`, so the `input.touchLayout` applier only validates the field (TAE9020 and
  the default on failure).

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
      readonly softwareGpuAllowanceMs: 1500; // §17 note: load_budget.e2e.ts on SwiftShader only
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

- Implementation note (c): §4.1. The memory warnings check every 5 s (not per Frame); the budgets
  are the `limits.memory` numbers of `tools/perf/budgets.json` repeated as `MEMORY_BUDGETS_MB` (the
  runtime does not read the tools file). The texture bytes are `assets.stats().bytes.texture`.
- Implementation note (q): §4.1, §15.3. `core` leaves out a chunk "whose modules all come from
  `three`, Rapier or the editor". A Vite build has no module list per chunk without a manifest
  plugin, so `tools/perf/bundle_budget.ts` decides from the chunk itself: three.js chunks by file
  name (`three.*`, the PascalCase addon chunks such as `GLTFLoader-*`, `draco_*`,
  `meshopt_decoder.module-*`), Rapier by the markers `isRapierChunk` of
  `check_production_bundle.ts` already uses, and the editor by its marker or module names. A new
  vendor chunk with another name counts towards `core` until the pattern learns it.

### 4.2 How each budget is checked

| Budget                                   | Check                                                                                                                                                                                    |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PERF-01 fps, simulation, render CPU      | `deno task probe:fps` on the reference machine (headed, real GPU): sandbox reference Levels and every Starter Template through `--url` (§4.4); recorded on the milestone page (VERIFIED) |
| PERF-01 mobile 30 fps                    | `probe:fps --mobile` (390 × 844, 4× CPU throttle, `low`) as the CI-free proxy; the reference phone in the manual release checklist (`docs/performance.md`)                               |
| PERF-01 draw calls, triangles            | `frame_budget.e2e.ts` (CI): every sandbox reference Level and the three starter-like sandbox Levels at `high` and `low` stay within the limits (`renderer.stats`)                        |
| PERF-02 heap                             | `memory.e2e.ts` (CI shards `memory-*`, 3 min, desktop + mobile emulation, Open World with bots)                                                                                          |
| PERF-03 core size                        | `perf:check` (CI, after `build`)                                                                                                                                                         |
| PERF-03 first playable frame             | `load_budget.e2e.ts` (CI, demo production build, 20 Mbit/s)                                                                                                                              |
| PERF-04 tick, downstream, Critical chunk | `bench:check` server benches (CI absolute limits), `soak` (CI 2 min, `soak-smoke`)                                                                                                       |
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

- Implementation note (q): §4.4 `--bots`. The probe starts `deno task soak --url <origin> --bots
  n` as a child process and stops it after the measurement; that needs the Game's Admin API Key
  in `TOYART_SOAK_ADMIN_KEY` as the soak CLI does. The bots spawn at the Level spawn, which is
  where the probed Player Character starts, rather than through a separate "within 20 m" option.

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

- Implementation note (c): §5.1. The Simulation loop records into the profiler's typed
  accumulators (`systemMs`, `systemRuns`, `phaseMs`) instead of calling a method with the elapsed
  ms, so no fractional number crosses a call boundary (PERF-05: V8's mid tier boxes them). The
  profiler reads `enabled` once per Frame (`beginFrame`); enabling or disabling inside a Frame takes
  effect at the next one. `enable()` after `disable()` starts a fresh window. `recordGpuMs` lands in
  the slot of the Frame being recorded when render calls it (a GPU time resolved a Frame late is
  attributed to the next Frame). Marks are written with `performance.measure(name, { start, end })`
  on the profiler's clock, so `profile: "marks"` allocates User Timing entries (only `profile: true`
  is allocation-free; `system_profiler_alloc_test.ts` checks both on and off).
- Implementation note (c): §5.1. `__toyart.systems()` keeps its text table and, while profiling,
  appends a `meanMs` header cell and each System's mean ms per Frame (3 decimals) to its row; rows
  of Systems without a timing stay unchanged.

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

- Implementation note (c): §5.2. `firstPlayableMs` is `performance.now()` (ms since navigation
  start) at the end of the first worked Frame after `start()` resolved.

### 5.3 Render

- GPU time: when the device has `timestamp-query`, the renderer is created with timestamp
  tracking and resolves render timestamps once per Frame while profiling **or** while the
  adaptive controller's step-up probe runs (§8.3), feeding `profiler.recordGpuMs`. WebGL2 and
  devices without the feature report `gpuMs: null`.
- `RenderStats` gains `gpuMs: number | null` (0.5 s mean) and `scale: number` (current effective
  resolution scale).

- Implementation note (r): §5.3, §7, §8.2, §9.4. The engine's internal seams are one optional
  member, `renderer.engineSeams` (`RendererEngineSeams`, exported from `@toyart/render` for the
  engine package only): `setTargetFps(fps)` (the frame budget of dynamic resolution and Adaptive
  Quality, default 60), `setProfiler(profiler | null)` (where GPU time goes; resolving timestamps
  is on while a profiler is set or Adaptive Quality may still step up),
  `simulateDeviceLoss()` (the render half of `__toyart.loseDevice()`) and
  `onRecoveryFailed(listener)` (TAE2018/TAE2019 for the engine's error Screen, stream C).
- Implementation note (integration): §5.3, §7, §9.4. One seam name: `renderer.engineSeams`
  (stream R). Stream C's `RendererFacade.setTargetFps` and second `targetFps` field were dropped;
  the Frame loop calls `engineSeams.setTargetFps` when the target changes, `__toyart.loseDevice()`
  calls `engineSeams.simulateDeviceLoss()`, and `glue/render_engine_seams.ts` hands the
  Simulation profiler (`simulation.profiler`, which already has `enabled` and `recordGpuMs`) to
  `engineSeams.setProfiler` at start and `null` at stop.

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

- Implementation note (s): §5.4. The Tick phases map onto the existing Room tick code like this:
  `messages` is the inbox drain and the grace-window expiry; `simulation` is the delegated
  authority step and the Gameplay Kit step; `actions` is the Game Action and Rule Handler step;
  `persistence` is the Game World flush and the Edit Layer step; `interest` is the Chunk index sync
  plus each member's interest set (hoisted out of the per-member Snapshot build); `snapshots` is
  the rest of the Snapshot send; `other` is the Critical Data step, the Open World step, the
  server-tick counter and closing an empty Room. Time is charged to the phase that was entered
  last, so the phases add up to the whole Tick.
- Implementation note (s): §5.4. `tickProfile` and `tick` in the admin Room detail are null when
  the Room does not answer within the snapshot timeout (the same case as `responding: false`).
  In `process`, `gcHeapBytes` is the managed heap size after the last collection
  (`GC.GetGCMemoryInfo().HeapSizeBytes`) and `gcCollections` counts generation-0 collections
  (`GC.CollectionCount(0)`), which include every higher-generation collection.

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

- Implementation note (c): §6. The Capability Report requests its own WebGPU adapter
  (`navigator.gpu.requestAdapter()`, 2 s timeout, never rejects) while the renderer starts, instead
  of reusing render's adapter (render does not expose it). `timestampQuery` is true only when the
  renderer runs on WebGPU and the adapter offers `timestamp-query` (three requests every optional
  feature the adapter offers). `webgl2` is true when the renderer uses it or the page has the
  `WebGL2RenderingContext` API (no extra context is created).
- Implementation note (c): §6. Before start() attached the page (and in headless Games)
  `fullscreen.request()` resolves false and logs TAE9045 ("the Game has not started"),
  `orientation.lock()` resolves false and logs TAE9046 at info level, `orientation.current` is
  `"landscape"`. Fullscreen applies to the Game's container (canvas and Overlay). TAE9046 is
  logged at info with `{ code }` as data (the logger's `info` takes a string).
- Implementation note (c): §6. The display rate is estimated every 60 animation-frame
  intervals, rounded to whole Hz; intervals over 250 ms are ignored and the estimate restarts its
  interval after the page becomes visible again.
- Implementation note (fix): §6, §8. The estimate is not the median interval: when an uncapped
  Game overruns its vsync, rAF fires at the achieved rate, and a median would lower `displayHz`
  (and the `display` target that Dynamic Resolution and Adaptive Quality judge against) to the
  Game's own frame rate, so neither controller would ever step down. The candidate of each window
  is the 6th shortest of the 60 intervals (≈ 10th percentile). The first window and any higher
  candidate are taken at once; a lower candidate that is not a whole multiple of the display period
  is another display and is taken at once; a lower candidate at 2×, 3×, … the period (what an
  overrunning Game looks like) is taken only after 10 such windows in a row
  (`DISPLAY_RATE_FALL_WINDOWS`), which gives the frame-budget controllers time to act first.
- Implementation note (seed): §6. `PlatformOptions` (`createGame({ platform })`) is a named,
  exported type.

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

- Implementation note (c): §7. Uncapped (the target equals the display rate, reason `display`),
  every animation frame does Frame work; the `now − lastWork ≥ 1000 / targetFps − 2 ms` rule
  applies only below the display rate. Otherwise rAF jitter around the estimated display rate would
  drop Frames of an uncapped Game.
- Implementation note (fix): §7. Below the display rate the rule runs on an accumulated schedule:
  a Frame works when `now ≥ due − 2 ms`, and `due` then advances by one period from the previous
  `due` (not from `now`); a loop a whole period behind (a stall, a target change) re-anchors on
  `now` instead of catching up. With `lastWork = now` a display period that does not divide the
  target's worked far below it (cap 60 on 75 Hz gave 37.5 fps, on 144 Hz 48 fps), and the
  frame-budget controllers then stepped down on an idle GPU. Now the worked rate averages the
  target (cap 60 on 75 Hz works 4 of 5 callbacks) and `targetFps` stays the nominal cap.
- Implementation note (fix): §7. `paused` counts `time.paused` and every Tick hold except the
  presentation freezes in `NON_PAUSING_HOLDS` (the Gameplay Kit's `kit.hitStop`): a hit-stop keeps
  the full frame rate, and its real-time release is not quantized to 33 ms Frames.
- Implementation note (c): §7. Idle activity: `pointerdown`, `pointermove`, `wheel`, `keydown`
  and `touchstart` on the window (capture, passive), `game.frameRate.requestFrame()`, and every
  guarded `__toyart` call (automation edits and camera moves) leave idle. Camera moves and edits
  made by the editor UI arrive through those input events. In idle Edit Mode the target is 1 fps
  (`state.targetFps` 1, reason `idle`).
- Implementation note (seed): §7. `game.frameRate` exists on browser Games only (headless Games
  have no Frame loop to cap); `__toyart.perf().frameRate` of a headless Game reports
  `{ cap: "auto", targetFps: 60, reason: "display" }`.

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

- Implementation note (r): §8.2. The PERF-05 gates for the controllers warm up for 20,000 Frames:
  the mid compiler tier boxes some of their doubles and only the optimizing tier is
  allocation-free (a running Game reaches it within seconds). A fractional uniform value is boxed
  while a flash fades or the Luminance Guard ramps; at rest nothing allocates.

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

- Implementation note (c): §8.3. createGame picks the start level before the renderer exists, with
  the backend predicted from the renderer preference (WebGL2 only when forced). Once the renderer
  started, `start()` picks again with the actual backend and lowers the level (for example `high` →
  `medium` after a fallback to WebGL2) only while `renderer.autoQuality` is still on and the level
  is still the one createGame picked, so `?quality=`, a stored setting and a Game's fixed level win.
  `start()` requests that switch without awaiting it: a Quality switch settles in the render
  `quality` System of a Frame, and the Frame loop starts later in `start()`, so the first Frames
  apply it (awaiting it hung `start()` on every browser without a WebGPU adapter).
- Implementation note (r): §8.3. "Frame work" is render's own CPU time of the Frame: from the
  render `quality` System to the end of `draw`. Ticks and other frame Systems are outside it, so
  the step-up check is "GPU and render CPU at most 0.4 T".
- Implementation note (r): §8.3. The once-per-Game memory of Adaptive Quality (levels stepped down
  from, the single step up) lives on the Renderer, not the backend, so a device loss recovery does
  not grant a second step.
- Implementation note (render): §8.3. The step up never goes to a level Adaptive Quality already
  stepped down from (that level measured too slow; stepping back into it would leave the Game
  there with no step down left), and it counts no headroom while the frame-rate target is relaxed
  (reason `paused`, `unfocused` or `idle`, §7): `T` is then the 30 fps or 1 fps background rate,
  not the budget the next level has to fit in play. The engine passes this as the second argument
  of `engineSeams.setTargetFps(fps, relaxed)` (`game.frameRate`'s internal `relaxed` flag).
- Implementation note (seed): §8.3, §18. The contract gives "Quality stepped up" the code TAE2015,
  which M04 already assigned to "Several renderables". The step-up log is **TAE2020**
  (`qualityStepErrors.qualityStepUp`); `docs/errors.md` says so in the entry.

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

- Implementation note (r): §9.1. TAE2006 (device or context lost) is logged as a warning now: the
  loss is recovered; TAE2018/TAE2019 are the errors.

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

- Implementation note (r): §9.2. The new backend uses the backend kind that was running (`webgpu`
  or `webgl2`), not the Game's `auto` preference, so a recovery never switches backends.
- Implementation note (render): §9.2. A loss reported while a recovery runs (the new backend's
  device or context lost while it is created or warmed up) joins that recovery and makes it start
  over once `create` settles: it detaches what it created and creates another backend. WebGPU
  prewarm does not reject on a lost device, so without the retry a dead backend would be
  installed and `recovering` would never clear. The joined loss counts towards the TAE2019 limit.
- Implementation note (r): §9.2. A WebGL2 context that is not restored within 2 s gets an
  attribute-equal replacement canvas in the same place. Input devices bound to the old canvas
  (pointer, touch) do not move by themselves; the engine re-reads `renderer.canvas`.
- Implementation note (integration): §9.2. "The M05 error Screen with a Reload button" is a
  `ui.dialog` (M05 had no error Screen): `glue/render_engine_seams.ts` listens to
  `engineSeams.onRecoveryFailed` and shows the eager ui strings
  `engine.errors.renderRecoveryFailed.title`, `engine.errors.renderRecoveryFailed` and the one
  action `engine.errors.renderRecoveryFailed.reload`, which reloads the page. Input devices are
  not re-attached when a WebGL2 recovery swaps in a replacement canvas (open).

### 9.3 What survives

| Kind                                     | Survives a loss by                                              |
| ---------------------------------------- | --------------------------------------------------------------- |
| KTX2 textures (CompressedTexture)        | their `mipmaps` arrays (after mip skip)                         |
| Decoded images (ImageBitmap)             | kept open by the loader; if closed, reload through the registry |
| Meshes, generated meshes, terrain        | `BufferGeometry` attributes in CPU memory                       |
| Render targets, post graphs, shadow maps | re-created by the warm-up                                       |
| Particles, decals, Static Batches        | re-created by their systems from Components                     |

Stream R records in an Implementation note any kind that needs a reload and why.

- Implementation note (r): §9.3. Every Asset kind render uploads keeps its CPU data (geometry
  arrays, decoded images, KTX2 containers) after the upload, so the rebuild re-uploads from memory
  and the registry is not reloaded. An Asset load that finishes while no backend runs is applied
  by the normal sync path once the new backend is installed.

### 9.4 Simulation

`__toyart.loseDevice()`: WebGPU calls `device.destroy()` with the loss marked simulated (so the
`"destroyed"` reason is not ignored); WebGL2 calls `WEBGL_lose_context.loseContext()` and
`restoreContext()` 100 ms later. It resolves when the restore finished or failed (timeout 10 s).

- Implementation note (fix): §9.4, §17 `device_loss.e2e.ts`. The 10 s timeout counts from the
  call, and on WebGL2 that time includes Chromium tearing down the lost context before it fires
  `webglcontextlost`. On SwiftShader CI runners the page's main thread is blocked 0.7–2 s in that
  teardown (a long animation frame with no script). The engine's recovery, from the event to
  the first drawn Frame, took 514–618 ms in 9 of 9 diagnostic losses. Two CI runs out of about
  ten timed out with exactly 5 Ticks advanced in 10 s: one block of about 10 s, then a single
  catch-up Frame. The timeout stays 10 s. The test keeps waiting when `loseDevice()` times out:
  up to 60 s from the call, until the loss is counted and `recovering` clears. It logs both
  times. A failed recovery (TAE2018, TAE2019) keeps `recovering` true and still fails, and so do
  every other assertion of the case (Entity count, the capture, no reload, one loss). A failed
  assertion appends the page's main-thread log.
- Implementation note (c): §9.4. `__toyart.loseDevice()` calls the renderer's
  `engineSeams.simulateDeviceLoss()` when the renderer has the seams and resolves `{ restored: false, ms: 0 }`
  otherwise (headless, or before R lands).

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

- Implementation note (v): §10. The backend reads `renderer.animationLod` and
  `renderer.accessibility` through two new optional `RenderBackendOptions` fields,
  `animationLod` and `accessibility`; the render Plugin passes the facade's objects (the same way
  `shake` passes the Renderer for `shakeScale`). Stream R may wire its own §13.1 knobs through
  the same `accessibility` option.
- Implementation note (v): §10. `render.skinning` runs before `render.camera`, so Animation LOD
  uses the camera and frustum of the last drawn Frame (`ProjectionSnapshot`, one Frame old). The
  distance is from the rig's pre-shake position, or the editor's View Override position while one
  is set. The frustum test uses the four side planes and the far plane only (the near plane
  differs between WebGPU and WebGL2 depth ranges; the side planes already reject what is behind
  the camera). Until a Frame was drawn every slot counts as on screen.
- Implementation note (v): §10. The off-screen bounding sphere is centred on the interpolated
  transform position with the radius of the bounds' farthest corner from the model root × the
  root's largest scale × 1.1, so it contains the model under any rotation and `model.offset`.
- Implementation note (v): §10. Deterministic captures (`capture({ deterministic })`, the
  thumbnail renderer) sample every bound slot and leave far outlines as they are.
- Implementation note (v): §10. `renderer.models.skinnedSampled` counts the bound skinned slots
  (those with an animator and a compiled graph) sampled in the last Frame, including always-full
  ones.
- Implementation note (v): §10. Far outlines apply to every skinned model slot, with or without an
  animator. "Drawn once" means the hull was left visible in a Frame while its model was visible
  after the previous cull; three's own frustum culling is not observed, so a hull that was never
  inside the view can count as drawn (its program then compiles at a later first draw, as before
  M18). A hull whose material changed while hidden is shown again until it was drawn with the
  new material.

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

- Implementation note (c): §11. A Quality switch re-clamps the rings at the next streaming step and
  hands them to the new `ChunkStreamer.setRings(rings, out)` (in `@toyart/world`), which writes the
  transitions around the unchanged ring centre (upgrades, then downgrades, each by distance), so
  Chunks between the old and the new radii unload or load without a teleport; the move of that
  Frame waits for the next one. Streamer test doubles without `setRings` keep their rings.
- Implementation note (v): §11. "Base level ≥ 512 px" is read as the larger side of the KTX2 base
  level. The skip replaces `mipmaps` with the kept levels and sets the texture's image size to the
  new top level; the loader reads `textureMipSkip` from a new optional
  `RenderAssetContext.textureMipSkip` that the backend fills with the Quality in use.
- Implementation note (v): §11. `selectLodLevel(current, fraction, bias = 0)` and
  `updateModelLods(slots, camera, drawDistanceScale, meshLodBias = 0)` take the bias as an
  optional last parameter; the hysteresis works on the unbiased level, and a model without the
  biased level draws its next finer one. Generated meshes get `biasedMeshLod(lod, bias)` when a
  Recipe job is submitted (`RecipeContentContext.meshLodBias`); Chunk LOD's half decor still
  follows the Chunk's own lod only, and a Quality switch affects jobs submitted afterwards (no
  regeneration).
- Implementation note (v): §11. The importer writes `bitrateKbps` for the entry's `file` and for
  each alternate from that file's own size and header duration (a WAV's header bytes count), and
  leaves it out when the duration is not positive. `IMPORTER_VERSION` is 4, so
  `deno task assets:import` re-imported every manifest.
- Implementation note (v): §11. "Engine tells audio the current Quality": the `audio` Asset
  loader gains `setQuality(level)` (and the option `quality`, default `"high"`). The engine's
  existing audio `QualityGlue` forwards each renderer Quality change to it as well as to the
  `audio` Resource; `registerAudioLoaders` now returns the engine's audio loader (null when a
  Game registered its own). On `low` a playable file with a known bitrate beats one with an
  unknown bitrate; with no known bitrate the preference order stays. `load` reports the MIME type
  of the file `selectFile` chose for the entry, even across a Quality switch.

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

- Implementation note (i): §12.1. Nothing binds `Touch.ButtonC` by default. The Gameplay Kit
  defines no attack-like Action, and its only other gameplay button Action, `dash` (also Build
  Mode's `remove`), keeps its M16 keyboard and gamepad Bindings without a touch one; so the default
  layouts' C button stays hidden (`data-toy-unbound`) until the Game binds an Action to it, as
  `docs/mobile.md` shows. A Game whose touch Players should dash or remove Build Mode pieces adds
  `Touch.ButtonC` to `dash` (`actions: { dash: ["ShiftLeft", "ShiftRight", "Gamepad.R1",
  "Touch.ButtonC"] }`). Binding it by default would make C show in every Game, including those
  that do not use `dash`, and take the button the guide reserves for the Game's own Action.
- Implementation note (templates): §12.1. The Gameplay Kit defines no attack-like Action (a stomp is
  `jump`), so no engine default binds `Touch.ButtonC` and the default layouts hide button C until a
  Game binds it. The Starter Templates bind their own Actions instead: the base template `throwToy`
  ← `Touch.ButtonC` and `dropMarble` ← `Touch.ButtonD`; the Open World starter `toggleBuild` ←
  `Touch.ButtonC`, `dash` (Build Mode removes) ← `Touch.ButtonD` and `menuRight` (next palette
  entry) ← `Touch.ButtonE`, keeping the default keyboard and gamepad Bindings. Both pass
  `input.touchLayouts` that extend `DEFAULT_TOUCH_LAYOUTS` with the extra buttons, and a
  `game_input_test.ts` checks every Action they need has one button in every Perspective's layout.
  Build Mode turns the piece with a pinch (`zoom` ← `Touch.Pinch`). The side-scroller and top-down
  starters use only `jump` and `interact` (A and B).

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

- Implementation note (i): §12.2. `Touch.Menu` is a default Binding of `pause`, so the menu button
  of every default layout does something without Game setup. `Touch.Tap` and `Touch.Swipe*` are
  one-Frame pulses: held for the Frame poll after the gesture, so a Tick in that Frame sees one
  press.

- Implementation note (integration): §12.2, §2.3. `validateTouchLayout` is exported from the
  engine-internal lazy entry `@toyart/input/touch` (in `touch_layout_validate.ts`), not from
  `@toyart/input` or `@toyart/engine`: a re-export from an eager entry put the check and its TAE3021
  text into the chunk the eager layout constants share (0.8 kB gzip). Games never call it; the touch
  glue checks a Project Definition's `input.touchLayouts` with it when the runtime loads.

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

- Implementation note (i): §12.3. `attachTouchRuntime(input, overlayLayer, options)` takes more
  options than the contract lists: `pointer` (the canvas, where the Look and Swipe Zones and the
  floating sticks listen), `follow` (the `perspective` Resource state, so the runtime re-lays
  itself on a Perspective change without engine polling), `onButtonPress` (the engine plays the
  haptics `tick` preset), `actionLabel` (accessible names of buttons from the Action's String Table
  key), and `onSelect` / `onEdit(controlId, x, y)` for editing mode. `TouchRuntime` exposes the
  resolved `layout`, `setPerspective`, `setOverrides`, `setEditing` and `detach`.
- Implementation note (i): §12.3. `touchControls: "off"` now means no touch input at all: the
  M01 canvas gestures (drag-to-look, pinch) moved into the runtime's Look Zone, which only exists
  while the runtime is loaded. With "auto" on a fine pointer the runtime loads on the first touch
  `pointerdown` on the canvas; that first touch is not replayed as a gesture.
- Implementation note (i): §12.3, §12.5. Hit-testing of zones and floating sticks uses fractions of
  the canvas rectangle, not the safe-area box the controls are laid out in; editing drags use
  fractions of the `touch` layer's rectangle. Zones ignore the scale setting (only their opacity
  applies, and only in editing mode, where they show).
- Implementation note (i): §12.3, §18. TAE3021 (invalid Touch Layout in the Project Definition) is
  checked when the lazy runtime loads, not at `createGame`, so the validator stays out of the eager
  bundle. The engine logs it and falls back to `DEFAULT_TOUCH_LAYOUTS`.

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

- Implementation note (i): §12.4. Keyboard and gamepad move the selected control with X and Y
  sliders (0.01 per step) in the Screen's panel rather than with arrow keys on the control itself;
  the arrow keys of the focused slider do the moving. A Choice Stepper picks the selected control;
  dragging a control also selects it. The Screen is not modal and sits in the `center` slot so the
  controls below stay draggable. It is a default Screen (`DefaultScreenName` gains
  `engine.menu.touchLayout`, always installed); the "Customise touch controls" row of the Controls
  tab that opens it is stream A's (§14).

### 12.5 Style

Classes `.toy-touch`, `.toy-touch-stick`, `.toy-touch-knob`, `.toy-touch-button`,
`.toy-touch-zone` (`--toy-touch-size`, `--toy-touch-opacity` per control); colours from the UI
Theme (`--toy-color-panel`, `--toy-color-primary`, `--toy-color-on-primary`, `--toy-border-width`),
positions inside `--toy-safe-*`. The CSS is `ui`'s `touch_css.ts`, appended to the Overlay root
when the touch runtime mounts the `touch` layer. Reduced motion removes the press scale.

- Implementation note (integration): §12.5. The touch runtime writes each control's geometry
  inline (position inside `--toy-safe-*`, size, knob offset, opacity, `display`), so `TOUCH_CSS`
  only gives the look (no position, size or translate rules, which would add to the inline
  transform). The press state is `data-toy-active="true"` on sticks and buttons; editing is the
  presence of `data-toy-editing` on `.toy-touch`. The touch glue mounts the sheet with
  `mountTouchCss` when the runtime loads and removes it on dispose.
- Implementation note (integration): §12.2, §12.5, M05 exit 6. A stick's or button's centre is
  clamped to half its size inside the safe edges (CSS `clamp()`), so the default `menu` at
  (0.95, 0.06) stays inside the insets of a 360 × 640 phone. While a bound `menu` button shows,
  `TOUCH_CSS` hides the M05 `.toy-pause-button` (both open pause, in the same corner); a `menu` in
  the top half carries `data-toy-corner="top-left|top-right"`, the runtime writes its measured
  bottom edge (`ResizeObserver`) as `--toy-touch-menu-bottom` on the Overlay root, and that
  corner's slot starts 8 px below it, as it did below the pause button.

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

- Implementation note (i): §12.6. Character Intent has no facing field, so auto-face writes a move
  of length `AUTO_FACE_MOVE` (0.001) toward the target in the intent's camera-relative move frame
  for the one Tick the Action is pressed without move input; the Character Controller turns toward
  it without visibly moving. Only slot 0's Player Character auto-faces.
- Implementation note (fix): §12.6. "For that Tick only" left a Character with a turn speed
  (platformer 1080°/s, others 720 or 540°/s: 9–18° per Tick) half-turned, and a platformer one
  turned back to its old side on the next Tick. The press starts the auto-face; on the following
  Ticks it writes the same tiny move again while `characterState.facingYawDeg` still changed
  during the previous Tick, at most `AUTO_FACE_MAX_TICKS` (60) Ticks; move input, a lost target or
  a Character without `characterState` end it. The loop takes the `playerInput` Character of slot
  0 only (activity follows slot 0's device), as the note above says.
- Implementation note (fix): §12.6. Sticky aim skips Entities with `playerInput` (the local
  Player Characters): a Game that puts `assistTarget` on its shared Player Prefab for the other
  Players would otherwise slow look almost constantly near the own Character. Remote Copies lose
  `playerInput`, so other Players still count.
- Implementation note (i): §12.6. Sticky aim multiplies the `look` Axis by `1 - slowdown` through
  a per-Axis scale cell of the input runtime (`axisScaleCell`), set in `postTick` and applied from
  the next latch on; slot 0 only, and only in a browser Game (it needs the renderer's projection;
  headless Games never slow look).
- Implementation note (i): §12.6, §15. The Gameplay Kit's platformer enemies and hostile NPCs
  (`patrol`, `stompable` or `contactDamage`) count as Assist Targets of weight 1 through cached
  queries instead of getting an `assistTarget` Component added at runtime, so Level documents and
  replication stay unchanged. An explicit `assistTarget` wins; weight 0 opts an Entity out.
- Implementation note (i): §12.6. `touchTapped.point` is optional (Seed note); `entity` is the
  picked Entity itself. The Gameplay Kit walks up to eight `parent` links to find the Interactable,
  so a tap on a child mesh interacts with its Interactable.
- Implementation note (seed): §12.6. Event fields cannot be `Vec3 | null`; `touchTapped.point` is
  an optional `Vec3` (absent when the tap hit nothing) instead of `null`.
- Implementation note (integration): §12.6, §3. The `accessibility.aimAssist` setting owns
  `game.targetAssist.alwaysOn`: the applier writes it on the first Frame after the Game link and on
  every change, so a Game that sets `alwaysOn` itself should write the setting instead.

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

- Implementation note (r): §13.1. The Group Camera's catch-up is render's `GroupFollow` smoothing:
  its centre and distance rates are divided by `cameraLagScale`, the same factor the follow springs
  use (stiffness ÷ s², damping ÷ s).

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

- Implementation note (a): §13.2, §2.3. The `colorVision.<mode>` Style Layers are not registered
  eagerly in every Style registry: their hexes would sit in the eager bundle. The
  `accessibility.colorVision` applier loads `color_vision_layer_push.ts` with `import()` the first
  time a Player picks a mode other than "off" and registers the three layers then
  (`registerColorVisionLayers`, idempotent). A Game can register them itself with the same call;
  the layer ids are in `ACCESSIBILITY_LAYERS` either way. `game.settings.settled()` (internal)
  resolves when the lazy layer is in place.
- Implementation note (fix): §13.2. The Player Colours (`ui.theme.colorVision`) switch together
  with the world palette: when the mode's layer is pushed (and at once for "off"). If the lazy
  layer fails (a chunk load error, or TAE4013 because a Game registered a `colorVision.<mode>`
  layer with other data), a warning is logged and both sides keep the mode applied before; the
  stored setting is not reset (a transient load error should not undo the Player's choice), and
  the next change of the setting tries again.
- Implementation note (a): §13.2. The ΔE rule is applied in groups, not across all fourteen
  Signal Slots: palette signal slots pairwise and against the ground slots, UI colours pairwise
  only (they never sit on the ground), Player Colours pairwise per mode. A UI colour pair such as
  `primary` and the `hero-primary` palette slot never meet on screen and are not compared. The
  check runs over the preset's own palette and every extra palette passed in
  `options.palettes` (for a mode, the mode's layer applied over each), so a Project palette whose
  ground slots clash with a shipped layer fails; the UI colours are reported once, under the
  preset id. Issues carry the item kind `"colorVision"` and messages `TAE4014 (<mode>): …`.
  Player Colours are not part of `checkStylePreset`: they live in `@toyart/ui`
  (`LOCAL_PLAYER_COLORS_BY_VISION`), which `@toyart/style` does not import, and
  `local_player_colors_by_vision_test.ts` proves them pairwise per mode with the same simulation
  and threshold.
- Implementation note (a): §13.2, §13.3, §13.5. New public exports the contract did not list:
  from `@toyart/style` `SIGNAL_PALETTE_SLOTS`, `SIGNAL_UI_COLORS`, `SIGNAL_PLAYER_COLORS`,
  `SIGNAL_SLOTS`, `GROUND_SLOTS`, `COLOR_VISION_LAYERS`, `COLOR_VISION_LAYER_PRIORITY`,
  `colorVisionLayerId`, `registerColorVisionLayers`, `colorVisionProblems`,
  `assertColorVisionSafe`, `colorVisionError`, `SimulatedColorVision`; from `@toyart/ui`
  `UI_TEXT_SCALE_MIN/MAX`, `mountTouchCss` and `TOAST_ICONS`; `UiTheme` gains `textScale`,
  `highContrast` and `colorVision` (the Player Colour set). The High Contrast variant
  (`high_contrast.ts`), the per-mode Player Colours (`LOCAL_PLAYER_COLORS_BY_VISION`) and the
  touch rules (`TOUCH_CSS`) are deliberately not exported from `mod.ts`: a static re-export put
  them into a shared chunk the eager bundle preloads. The theme and `mountTouchCss` load them with
  `import()`; `mountTouchCss` adds the `<style>` at once and fills it when the rules arrive.
- Implementation note (a): §13.2, §13.5. A UI Theme pinned to a source other than "style" keeps
  its own colours; Colour Vision changes the Style's UI colours (through the layer) and the Player
  Colours (through `ui.theme.colorVision`), and High Contrast applies over any source.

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

- Implementation note (a): §13.3. Panels are `max-width: min(calc(32rem * var(--toy-text-scale)),
  40rem, 100%)` instead of `min(100%, 40rem)`: at Text Scale 1 the default Screens keep their M16
  width (no visual baseline moves), and they widen up to 40 rem as the text grows.
- Implementation note (review): §13.3, §19. The sandbox runs the exit test (`accessibility.e2e.ts`,
  `a11y_page.ts` `clippedTexts`): it keeps its own pause Screen, so automation pages get
  `openDefaultScreen(name)` to push the default settings Screen (every tab) and, on the phone, the
  touch layout Screen; a toast is shown and the HUD slots are checked too. A text counts as cut
  off when its own box hides overflow, an ancestor that hides overflow cuts it, it leaves its
  nearest `.toy-panel` or the viewport; an axis on which a panel or ancestor scrolls is reachable
  and not checked.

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

- Implementation note (v): §13.5. Every hull material gets a `widthScale` uniform (1 by default)
  that multiplies the shared `outline.widthPx`; gameplay roles (every role but `environment`,
  `player` included as a `characters` target) get `outlineScale` (clamped 1..3) and an opacity of
  at least `outlineOpacityFloor` (clamped 0..1). A change of either knob rewrites the hull
  uniforms without a style change. Paper Cutout hulls (`backend/cutouts/cutout_hulls.ts`) are not
  covered.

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

- Implementation note (a): §13.6, §3. `input.toggleMode` belongs to stream I. The
  `accessibility.holdToToggle` applier writes it only when the input runtime has the member
  (`"toggleMode" in input`), so the two streams merge in any order.
- Implementation note (a): §13.6. "Player-input controllers" for Jump Assist are Character
  Controllers whose Entity has a `playerInput` Component; every other controller (NPCs, Remote
  Copies) keeps the default assists.
- Implementation note (i): §13.6. Hold-to-toggle flips a Toggle Action on each device press while
  `input.toggleMode` is on; injection (`press`) is unaffected. Turning the mode off returns each
  Toggle Action to its physical held state; `releaseAll` and losing routing release it.
- Implementation note (seed): §13.6 calls the hold-to-toggle error TAE3023, §18 TAE3022. The §18
  table wins: **TAE3022** (`toggleActionsErrors.toggleActionNotButton`).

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
  per second (see the Implementation note below on when the capture check binds).

- Implementation note (q): §13.7, §17. The `flashTest` code Level has no renderer handle (Level
  setup gets the World), so the 10 Hz `renderer.flash` requests come from `flash_limiter.e2e.ts`
  through `globalThis.game.renderer.flash`. The Level supplies the full-screen white board and
  dark cover tween at 10 Hz and the two sparkle emitters. The Level is only in builds where
  `import.meta.env.DEV` is true or `VITE_TOYART_AUTOMATION=true`; the gate is the module constant
  `FLASH_TEST_IN_BUILD` because Vite folds a constant but keeps a function call, which left the
  Level in the plain production bundle.
- Implementation note (r): §13.7. The luminance probe measures the tone-mapped scene with the flash
  overlay mixed in (a 64×4 reduction, read back asynchronously, one read in flight), not the graded
  output: the guard's ceiling acts before the grade's toe, and the probe would otherwise measure
  its own effect. The guard engages at once (weight 1) when three output onsets fall within 1 s,
  because the next onset may arrive within the probe's latency; it ramps down over 250 ms.
- Implementation note (seed): §13.7. `ScreenFlashOptions.color` is a `ColorRef` (Palette slot or
  hex), the type every other render colour option uses.
- Implementation note (review): §13.7, §17. The pixel-capture onset check of
  `flash_limiter.e2e.ts` cannot fail in CI: SwiftShader reads pixels back about once per second,
  and captures that far apart never show more than one or two onsets in a second, even with the
  limiter removed. The test asserts it only when the page manages at least 8 captures per second
  (a real GPU) and otherwise logs it as not observable; in CI the guard's own counters
  (`suppressed > 0`, `outputOnsetsMaxPerSecond ≤ 3`) decide.
- Implementation note (fix): §13.7, §17. On WebGL2 three.js finishes the probe's readback with
  `gl.getBufferSubData` once a fence signals. That call is a synchronous round trip to the GPU
  process, which still holds the Frames queued after the fence. Under SwiftShader it blocks the
  main thread for 100 to 700 ms. Since M18, about half the `procgen` CI runs had such a long task
  while the village generated or right after; with the readback switched off, 5 of 5 runs had
  none. So dev and automation builds honor `?luminanceGuard=0` (`1` is the default): the URL
  option reaches render through the `setLuminanceReadback` engine seam, and while it is off no
  readback starts and the guard measures and damps nothing. The quad still renders, so the graph
  is unchanged (I1). Production builds ignore the option, and Players always run with the guard.
  Timing e2e checks that are not about flashes use it (`procgen.e2e.ts`, and the music box page of
  `music.e2e.ts`, whose bar-change step failed on the same stalls after #40 covered its beat
  timing); `flash_limiter.e2e.ts` never does.
- Implementation note (docs): §13.7, §4.4. The "≤ 0.3 ms GPU on `low`" budget is not gated by its
  own probe check: `probe:fps` reports the whole Frame's `gpuMs` (mean, p95) and gates fps,
  simulation and render CPU, but it has no switch that turns the guard off for a with/without
  delta, and the guard cannot be removed from a graph without a rebuild (I1). The guard is one
  64 × 4 quad and a 1 KB asynchronous readback per Frame, so its cost stays inside the probe's
  `gpuMs` and the fps verdict; a separate guard measurement (a probe option that forces the guard
  weight and skips the probe quad) is deferred until a reference-machine run shows the guard in a
  GPU profile.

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

- Implementation note (a): §14. Game Speed online is shown disabled (`aria-disabled`, input
  ignored) with the hint `engine.settings.gameSpeed.onlineHint` underneath: `sliderControl` gains
  the options `disabled` and `disabledHintKey`. The Fullscreen row writes no setting: it calls
  `platform.fullscreen.request()` / `exit()` (the press is the user gesture) and shows
  `fullscreen.active`; `DefaultScreensHost` gains an optional `platform`.
- Implementation note (a): §14, §12.4. "Customise touch controls" opens the Screen registered as
  `engine.menu.touchLayout` in the default Screens' table (stream I adds it); without one the row
  is left out. The touch rows show while the Overlay's `touch` layer has children.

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
- Implementation note (fix): §15.1. A bench that throws (`deno bench --json` exits 1 but still
  prints the report, the bench without an `ok` result) fails `bench:check` with TAE9717, and so
  does a baseline in `budgets.json` whose bench did not run (renamed, deleted or crashed); a stale
  baseline is removed by accepting new baselines. Server baselines are not expected when the
  server benches were skipped, nor baselines outside `--filter`.
- Implementation note (fix): §15.1. `--filter <substring>` is a literal substring of the bench id
  `<path>#<name>`, not a regular expression: bench files whose path contains it run whole, the
  other bench files run only the benches whose name contains it (`deno bench --filter` matches
  names only). A filter that matches no bench fails instead of passing with zero benches.
- Implementation note (fix): §15.1, §15.3, §19. Open step before M18 is done: `budgets.json`
  `benchmarks` is still empty, so until baselines are accepted every bench only warns (TAE9719)
  and the "> 10 % benchmark regression fails CI" criterion is not enforced; only the absolute
  server limits can fail the `bench` job. The baselines are accepted with `deno task bench:accept`
  from the `bench-results` artifact of the first green CI runs of the integrated branch (never a
  developer machine). The `bundles` baselines date from before integration and before the
  realtime codec moved behind `import()`; they are re-accepted with `deno task perf:accept` on the
  final integrated build, as §2.3 requires.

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

- Implementation note (q): §15.2. The server bench JSON shape belongs to stream S; `bench_results.ts`
  reads it tolerantly (`{benches: [{id|name, meanMs|meanUs|meanNs|mean + unit}]}`, or a record of
  means at the top level or under `benchmarks`/`results`) and prefixes every id with `server/`.
  The integrator checks it against the bench project's real output. `bench:check` skips the
  server benches with a warning when `server/bench/ToyArtEngine.Server.Bench` is missing or
  `dotnet` is not installed (the plain TypeScript CI jobs), and a server confirmation rerun runs
  all of `bench:server` again (it has no filter flag in the contract).
- Implementation note (q): §15.2. An absolute server limit (`tick64` ≤ `tickMs`,
  `critical.chunk` ≤ `criticalChunkMs`) is also confirmed by the rerun before it fails, like a
  regression, so one noisy sample on a shared runner does not fail the job.
- Implementation note (s): §15.2. The benchmarks use `RoomFixture` for host composition only. The
  Server grants `InternalsVisibleTo` to `ToyArtEngine.Server.Bench`; the Room bench joins 64
  members through the Room manager with its own `IRoomClient` that keeps only `RoomJoined`
  (the fixture client keeps every message, which grows without bound over 800 Ticks) and feeds
  owned updates directly.
- Implementation note (s): §15.2. `server/room.snapshot.encode64` reports `meanMs` like every
  other case; it encodes one full Snapshot with 63 spawns built without the downstream budget, so
  the number does not depend on what the budget let through in the previous Tick.
- Implementation note (s): §15.2. `server/critical.chunk` turns the Critical Data cache off and
  goes through the generation service, one distinct Chunk per run (4 warm-up, 30 measured).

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
deno task soak [--url <server>] [--bots 64] [--minutes 2] [--level <Level Asset ID>]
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

- Implementation note (s): §16.1. The soak DevHost is configured through environment variables
  only: a fresh database under a temp folder, a random Admin API Key, raised auth rate limits,
  `Logging:LogLevel:Default=Warning`, and `MaxPlayersPerWorld` raised when bots plus the browser
  exceed 64.

### 16.2 Bots (`tools/soak/bot.ts`)

A bot is a protocol-level client: guest sign-in through `@toyart/net`, `createRealtimeClient`
with Deno's `WebSocket`, quick join into the Open World Room, then like a real client it places
its Player Character (the Level's player Prefab), requests Chunks for the `low` Streaming Rings
and discards their content after decoding, and sends owned updates at the client send rate along
a seeded walk (`bot_paths.ts`: 3 m/s, turning every 2–6 s, within 64 m of its spawn, the spawn's
height). It records bytes received, its sent positions by server Tick, disconnects and resumes.
Bots share one Deno process; each runs on its own timer, never in one loop that blocks another.

- Implementation note (s): §16.2. Bots send no Components; the first owned update carries the
  `prefab` only. A bot's downstream bytes come from the realtime client's statistics, counted
  before the network simulator.

### 16.3 Sampling and checks (`soak_sampler.ts`, `soak_report.ts`)

Every 10 s: `GET /api/admin/rooms/{id}` (tick and tick profile), `GET /api/admin/status`
(process memory), each bot's received bytes. After a 60 s warm-up:

| Check                   | Pass                                                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Server tick             | every sample's `tick.p95Ms` ≤ `limits.server.tickMs` (10)                                                                        |
| Downstream              | mean over bots of received bytes ÷ seconds ≤ `limits.server.downstreamKBps` (16 KB/s)                                            |
| Server memory           | live heap (`POST /api/admin/gc`) at the end ≤ live heap at 25 % of the run × 1.10 + 16 MB                                        |
| Desync                  | every 10 s, 8 seeded bot pairs: A's latest Snapshot position of B for server Tick t is within 0.1 m (TUNED) of what B sent for t |
| Connections             | no unexpected disconnect and no refused join                                                                                     |
| Browser (when not none) | heap max ≤ the device class budget; live heap at the end ≤ live heap at 25 % × 1.10 + 16 MB; no console error                    |

`--browser desktop|mobile`: one headless Chromium page (`--enable-precise-memory-info`; mobile:
390 × 844, touch, 4× CPU throttle, `quality=low`) joins the same Room through the sandbox page
and walks its Player Character in a loop; it samples `performance.memory.usedJSHeapSize`.
The report is JSON plus a summary table; any failed check exits 1 with TAE9720 naming it; setup
failures exit 2 with TAE9721.

- Implementation note (s): §16.3. The warm-up excluded from the gates is min(60 s, half the run),
  so a one-minute smoke soak still has samples to judge.
- Implementation note (fix): §16.3. The run's clock (`tools/soak/soak_clock.ts`) starts after the
  bots joined and the browser session is up (joined and its first heap sample taken; that sample
  is at 0 s), not before the browser starts. The warm-up, `--minutes`, the report's `durationS`
  and the 25 % growth reference all count from there, so a slow browser join (a throttled phone)
  neither uses up the warm-up nor moves the heap reference onto the join.
- Implementation note (fix): §16.3. The growth checks compare live heaps, not sampled heaps.
  `gcHeapBytes` is the heap after the last collection of any generation and `usedJSHeapSize` is
  whatever V8 has not swept yet; both include garbage that only a full collection frees. In a
  2-minute run the server never needed a full (gen2) collection, so its sampled heap rose linearly
  with garbage (CI: 58.7 MB against a 56.9 MB limit; locally 47.5 MB at 30 s, 25.0 MB live), and
  the browser heap swung by tens of MB between samples (CI: 309.7 → 340.1 MB in one run, 358.2 MB
  in the next). So the soak measures the live heap twice, at 25 % of the run and at the end: the
  server through `POST /api/admin/gc` (a forced, blocking, compacting full collection, then
  `gcHeapBytes`; admin role or Admin API Key, audited as `server.gc`), the browser through CDP
  `HeapProfiler.collectGarbage`, then `usedJSHeapSize`. The limit is unchanged (× 1.10 + 16 MB);
  over the 90 s between the two measurements it fails a leak of about 0.2 MB/s, which a real
  per-Tick or per-message leak at 64 Players exceeds. The absolute budgets (tick, downstream, the
  PERF-02 browser heap maximum over every sample) are always enforced. A live heap that could not
  be measured fails the check. The browser's reference also waits, from 25 % up to half the run,
  for its Open World to settle (`__toyart.openWorld.whenSettled`): a slow runner was still
  building its Streaming Rings at 25 % (CI: 255.3 MB live, then 329.4 MB at the end; locally
  336.0 → 337.0 MB, settled at 25 %), so the Chunks it keeps counted as growth. The end of a run
  that never settled is logged.
- Implementation note (fix): §16.3. A settled Open World is not yet a steady heap. `whenSettled`
  resolves once every simulate and render Chunk has its Entities, but render applies their
  generated meshes and batches over the following seconds. On CI the browser's live heap rose by
  64 to 93 MB within 10 to 25 s after `whenSettled` resolved, while every Chunk's Recipe job was
  already finished (8 parallel diagnostic runs: references of 243 to 272 MB in the 4 that failed,
  then 324 to 334 MB at the end; the others reached 328 to 336 MB before 25 %). So after the
  settle the reference also waits for `__toyart.generation.whenIdle()` (no job pending and no
  result waiting to be applied) within the same deadline (`tools/soak/page_readiness.ts`). The
  walk keeps generation busy on a slow runner, so there the reference is often taken at the
  deadline, half the run, when the applied world is steady: in 8 verification runs generation went
  idle twice (at 41 and 59 s), and all 8 references measured 319 to 340 MB and passed. The log
  names which of the two took the reference; an Open World that never settled is still warned
  about. The limit is unchanged.
- Implementation note (s): §16.3. A desync round compares A's latest Snapshot position of B with
  the positions B sent in the window [T − 3 s, T + 0.5 s] of estimated server time T. A pair in
  which A has not seen B yet (B outside A's interest) is recorded with a null distance and
  skipped; the gate fails when a run makes no comparison at all.
- Implementation note (s): §16.3, §16.1. The desktop browser session uses quality `medium` (SwiftShader
  has no GPU); the mobile session uses low quality, 390×844 with touch at scale 3 and a 4× CPU
  throttle. Without `--url`, the soak DevHost serves the sandbox through its Vite command
  (`deno task dev:vite`, port 5173).

### 16.4 Where it runs

- `ci.yml` job `soak-smoke` (ubuntu, ≤ 10 min): `deno task soak --bots 64 --minutes 2`.
- The e2e shards `memory-desktop` and `memory-mobile` run the 2-minute browser memory sessions
  (§17).

- Implementation note (q): §16.4, install action. The `install-playwright` action's cache key
  includes its new `browsers` input, so the Firefox and WebKit shards do not restore a
  Chromium-only cache.
- Implementation note (owner): §16.4. The owner dropped the 30-minute runs from M18: there is no
  nightly workflow and no 30-minute soak or memory session. The 2-minute `soak-smoke` job and the
  `memory-*` e2e shards are the whole soak (ADR 0122).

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

- Implementation note (fix): §17 `load_budget.e2e.ts`. On CI the first playable Frame mostly
  measures SwiftShader's shader compiler. Over about 20 runs it ranged from 3.5 to 6.2 s, and it
  missed 5 s four times on 8 December 2026 (5059 to 5494 ms). In 8 diagnostic runs every download had finished by about 1.9 s.
  A CPU profile then put 1.8 to 2.2 s of self time in three's WebGL `_completeCompile`, inside the
  first drawn Frame: SwiftShader compiles and links every shader on the CPU, synchronously, and its
  speed follows the runner's load. The Luminance Guard was not a factor (3.6 to 5.1 s with its
  readback off, 4.0 to 6.2 s with it on). So the budget file gains
  `limits.load.softwareGpuAllowanceMs` (1500). The e2e adds it to `firstPlayableMs` only when
  `renderInfo().adapter` is `swiftshader`, and logs the adapter and how the limit was formed.
  Real GPUs keep the 5 s budget. M21's pipeline warm-up (REN-41) and its load budget (PERF-14)
  re-measure this and may lower the allowance.
- Implementation note (fix): §17 `memory.e2e.ts`. The `memory` shard is two shards,
  `memory-desktop` and `memory-mobile`, each running one browser session
  (`TOYART_E2E_MEMORY_BROWSER=desktop|mobile`; unset runs both locally). Each session is a whole
  `deno task soak` (DevHost start, Vite cold start, a browser join of up to 180 s, the 2-minute
  run), so both in one job would risk the 10-minute `timeout-minutes`.

- Implementation note (q): §17 `mobile.e2e.ts`. "A jumps" runs in `platformerCourse`, since
  `topdownYard` has jumping off; the layout customisation writes `input.touchLayout` through
  `__toyart.updateSettings` (what the touch layout Screen writes) instead of driving the Screen;
  touch controls are found by their layout position, not by an id attribute.
- Implementation note (q): §17 `frame_budget.e2e.ts`. The 15 Remote Copies of the `low` case are
  15 local `prefab.windup-toy` spawns through the `spawn` console command (the sandbox build has no
  Room); the "starter-like" Levels are `platformerCourse`, `topdownYard` and `thirdpersonPark`.
- Implementation note (q): §17 `memory.e2e.ts`. The memory session is `deno task soak --browser
  desktop|mobile --minutes 2` run as a child process, so the spec is self-served (in
  `SELF_SERVED_E2E`) and needs the .NET SDK like the other server shards.
- Implementation note (fix): §17 `frame_budget.e2e.ts`. The `perf-e2e` shard hit its 10-minute
  `timeout-minutes`: each frame budget case opens a fresh page whose shader compile on SwiftShader
  takes most of its time. The cases run in three shards `frame-budget-1/2/3`
  (`TOYART_E2E_FRAME_BUDGET_SHARD=i/3`, `frameBudgetCases`), and `perf-e2e` keeps `load_budget`,
  `device_loss`, `flash_limiter` and `accessibility`. `e2e_shards_test.ts` checks that every case
  runs in exactly one shard.
- Implementation note (fix): §17 `mobile.e2e.ts`. The tap target must be a point where the canvas
  is the element hit: the touch zones listen on the canvas, and on CI both pointer events of the
  tap went to an unclassed `span` on the Overlay (by its markup the text of the yard's
  world-anchored goal prompt, shown once the stick drag brings the Player Character near the flag)
  over the picked Entity, so no `touchTapped` followed. Taking the touch is correct for an
  Overlay element; the test picked a covered point.
- Implementation note (fix): §17, M15 §14.1 `music.e2e.ts`. The bar step read "middle of the bar"
  in one page call and set the intensity or Section in the next. On CI the second call landed a
  round trip and several long Frames later, inside the 0.3 s the music is scheduled ahead, so the
  change correctly took one bar more than the step bar the test recorded. `waitForMidBar` now
  makes the change in the same page task that saw the middle of the bar.
- Implementation note (fix): §17, M09 §15.1 `rooms.e2e.ts`. On CI, B's copy of A stepped back
  0.18 m (2 of 4 runs) while A's page had Frames of up to 251 ms: A's path nearly stood still for
  8 Ticks. Past A's newest state the copy extrapolates by velocity for up to 250 ms (M09), so
  after an Owner stall it is corrected back onto A's real path; that is the contract's rule, not a
  jitter bug. `jitterProblems` now also takes A's own samples: a step back within 1 s after a
  Frame gap of A longer than the interpolation delay, and no larger than A's largest per-Tick step
  over the extrapolation limit, is logged as explained. Every other step back still fails.
- Implementation note (fix): §17. The timing-sensitive specs (`mobile`, `music`, `rooms` and the
  platformer case of `crossbrowser`) record a main-thread log (`apps/sandbox/e2e/main_thread_log.ts`:
  long animation frames with their scripts, Dynamic Resolution scale changes and the frame rate
  target) and append it to a failed assertion, so a CI-only timing failure names what held the
  page up. The platformer case also logs the Character's jump state and press stamp around Space:
  its rare "jumped 0 m" in the `webgl2` shard came with an idle main thread.
- Implementation note (q): §17 `crossbrowser.e2e.ts`. "Settings" is the sandbox Controls Screen
  opened from pause; text size 200 % is checked through the Overlay's `--toy-text-scale`.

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

- Implementation note (a): §18. TAE9049 (Game Speed ignored in a Room) is logged at `info` by the
  applier, once per change of the setting while online, as the seed note on info-level codes says.
- Implementation note (seed): §18, §2.3. The new codes do not go into the eager catalogs
  `renderErrors`, `inputErrors`, `styleErrors` and `engineErrors`: the eager bundle had about
  0.5 kB headroom. Each lives in a small tree-shakeable catalog next to its raiser, listed in the
  catalog-docs sync test (`errors_catalog_test.ts`) and in `tools/catalog.ts`:
  `deviceLossErrors` (TAE2018, TAE2019), `qualityStepErrors` (TAE2020), `touchErrors` (TAE3021),
  `toggleActionsErrors` (TAE3022), `colorVisionErrors` (TAE4014), `platformErrors` (TAE9045,
  TAE9046, TAE9050), `frameRateErrors` (TAE9047), `targetAssistErrors` (TAE9048) and
  `gameSpeedErrors` (TAE9049). TAE1116 is in `coreErrors` (its raiser, `time.assistScale`, is
  eager anyway); TAE9717–TAE9722 are in `toolchain_errors.ts`.
- Implementation note (seed): §18. Error catalogs know only the levels `error` and `warn`; the
  info-level codes (TAE2020, TAE9046, TAE9049) have catalog level `warn` and are logged at `info`
  by their raisers. `docs/errors.md` says so in each entry.

---

## 19. Tests and CI

### 19.1 Exit criteria → tests

| Exit criterion                                                                                                                             | Test                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Each starter holds 60 fps on desktop `high` (simulation ≤ 4 ms, render CPU ≤ 6 ms); 30 fps on the reference phone on `low`                 | `probe:fps --url` per Starter Template on the reference machine (recorded, VERIFIED); `probe:fps --mobile` proxy (recorded); the reference phone in the release checklist (manual, `docs/performance.md`); `frame_budget.e2e.ts` |
| JS heap ≤ 512 MB / ≤ 256 MB in an Open World session (2-minute `memory-*` shards); first playable frame ≤ 5 s at 20 Mbit/s                 | `memory.e2e.ts` (CI shards `memory-desktop` and `memory-mobile`, 2 min each); `load_budget.e2e.ts` (CI)                                                                                                                          |
| QA-07: 64 bots with latency/loss, checked by the 2-minute `soak-smoke` job: tick ≤ 10 ms, ≤ 16 KB/s per client, no memory growth or desync | `soak` (CI 2 min `soak-smoke`); `soak_report_test.ts`, `soak_sampler_test.ts`, `bot_paths_test.ts`; xUnit `Diagnostics/RoomTickProfilerTests.cs`                                                                                 |
| CI fails on a > 10 % regression of any benchmark or bundle size                                                                            | `bench_check_test.ts` (calibration, confirmation rerun, absolute limits, missing baselines), `perf_check_test.ts`, `budgets_test.ts`; CI jobs `bench` and `ci:static`                                                            |
| E2E passes on Chromium, Firefox, WebKit, forced WebGL2 and mobile emulation                                                                | shards `firefox`, `webkit`, `webgl2`, `mobile` + the Chromium suite                                                                                                                                                              |
| A simulated WebGPU device loss restores the scene without a reload                                                                         | `device_loss.e2e.ts` (WebGL2 in CI; WebGPU with `TOYART_E2E_WEBGPU=1`, recorded); `renderer_recovery_test.ts` (fake backend: state machine, limits, TAE2018/2019)                                                                |
| Reduced motion disables shake, lowers squash, tilt-shift and camera lag                                                                    | `reduce_motion_test.ts` (engine, extended), `render_accessibility_test.ts` (DoF uniform, spring response), `accessibility.e2e.ts`                                                                                                |
| Flash limiter caps full-screen flashes at 3/s with a flashing VFX fixture                                                                  | `flash_limiter_test.ts`, `flash_guard_test.ts` (pure onset logic), `flash_limiter.e2e.ts` with `flashTest`                                                                                                                       |
| Text at 200 % reflows without clipping                                                                                                     | `accessibility.e2e.ts`, `mobile.e2e.ts`; `text_scale_test.ts` (variables)                                                                                                                                                        |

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
| Q      | `tools/perf/` (all but the Seed skeleton), `deno.json` tasks of M18 (`bench:check`, `bench:accept`, `bench:server`, `perf:check`, `perf:accept`, `soak`), `apps/sandbox/e2e/` new specs + `e2e_browser.ts`, the `flashTest` Level, `apps/sandbox/perf/`, `.github/` (ci.yml, install-playwright), `docs/performance.md`                                                                                                                                                                                                                                                                                                                                         |
| E      | After integration: `docs/mobile.md`, package READMEs, `docs/architecture/overview.md`, `CONTEXT.md` (§20.3), `docs/features.md` notes, `docs/art-style/style-system.md` (quality, accessibility layers), `docs/local-coop.md` colour vision note, `templates/README.md` if templates change                                                                                                                                                                                                                                                                                                                                                                     |

Order: Seed; then R ∥ V ∥ C ∥ I ∥ A ∥ S ∥ Q in worktrees on the disjoint folders above (the
engine's `game.ts`, `create_game.ts`, `game_options.ts`, `mod.ts` and `apps/sandbox/main.ts` are
Seed's; later streams change them only through the seams Seed created, and the integrator
resolves any remaining overlap); then integration; then review, verification and fixes; E in
parallel with review. Each deviation is recorded as an "Implementation note" in the section it
changes.

- Implementation note (v): files outside the stream's folders that changed for the seams above:
  `backend/render_sync.ts`, `backend/frame_work.ts` (a `full` flag on `skinning()`),
  `backend/browser_render_backend.ts`, `backend/render_backend.ts`, `render_plugin.ts`,
  `backend/generated/generated_content.ts`, `backend/generated/recipe_content.ts`,
  `backend/outline/hull_meshes.ts`, `backend/outline/hull_material.ts`,
  `packages/engine/src/audio/audio_wiring.ts`, `audio_quality_glue.ts`, and the `test:alloc` file
  list in `deno.json` (`animation_lod_alloc_test.ts`).

### 20.2 ADRs

| ADR  | Title                                                                                      |
| ---- | ------------------------------------------------------------------------------------------ |
| 0117 | Performance budgets live in one file; CI checks calibrated benchmarks and bundle baselines |
| 0118 | Device loss recovery recreates the renderer and rebuilds render state from Components      |
| 0119 | Adaptive quality: dynamic resolution first, Quality steps second, one step up per Game     |
| 0120 | Touch Layouts are data per Perspective with Player overrides in Local Settings             |
| 0121 | Accessibility settings drive engine knobs; colour vision overrides only the signal colours |
| 0122 | Soak bots are protocol-level clients; CI runs a 2-minute soak                              |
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

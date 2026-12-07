# M18 implementation notes: stream C

Notes of stream C (core profiling and engine platform) on places where
[the M18 contract](../m18-runtime-api.md) could not be followed as written. Each names the contract
section; the contract itself is unchanged.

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
- Implementation note (c): §6. The display rate is the median of the last 60 animation-frame
  intervals, rounded to whole Hz, recomputed every 60 callbacks; intervals over 250 ms are ignored
  and the estimate restarts its interval after the page becomes visible again.
- Implementation note (c): §7. Uncapped (the target equals the display rate, reason `display`),
  every animation frame does Frame work; the `now − lastWork ≥ 1000 / targetFps − 2 ms` rule
  applies only below the display rate. Otherwise rAF jitter around the estimated display rate would
  drop Frames of an uncapped Game.
- Implementation note (c): §7. Idle activity: `pointerdown`, `pointermove`, `wheel`, `keydown`
  and `touchstart` on the window (capture, passive), `game.frameRate.requestFrame()`, and every
  guarded `__toyart` call (automation edits and camera moves) leave idle. Camera moves and edits
  made by the editor UI arrive through those input events. In idle Edit Mode the target is 1 fps
  (`state.targetFps` 1, reason `idle`).
- Implementation note (c): §7. The renderer seam: `RendererFacade.setTargetFps(fps)` and the field
  `targetFps` (default 60) in `packages/render/src/renderer_facade.ts`, internal, not on the public
  `Renderer` interface; the engine calls it through an optional structural type whenever the
  target changes. Stream R reads `targetFps` for §8; the integrator keeps one name if R added its
  own.
- Implementation note (c): §8.3. createGame picks the start level before the renderer exists, with
  the backend predicted from the renderer preference (WebGL2 only when forced). Once the renderer
  started, `start()` picks again with the actual backend and lowers the level (for example `high` →
  `medium` after a fallback to WebGL2) only while `renderer.autoQuality` is still on and the level
  is still the one createGame picked, so `?quality=`, a stored setting and a Game's fixed level win.
- Implementation note (c): §11. A Quality switch re-clamps the rings at the next streaming step and
  hands them to the new `ChunkStreamer.setRings(rings, out)` (in `@toyart/world`), which writes the
  transitions around the unchanged ring centre (upgrades, then downgrades, each by distance), so
  Chunks between the old and the new radii unload or load without a teleport; the move of that
  Frame waits for the next one. Streamer test doubles without `setRings` keep their rings.
- Implementation note (c): §9.4. `__toyart.loseDevice()` calls the renderer's internal
  `simulateDeviceLoss(): Promise<{ restored: boolean; ms: number }>` when the renderer has it
  (stream R adds it; the integrator binds the name) and resolves `{ restored: false, ms: 0 }`
  otherwise (headless, or before R lands).
- Implementation note (c): §4.1. The memory warnings check every 5 s (not per Frame); the budgets
  are the `limits.memory` numbers of `tools/perf/budgets.json` repeated as `MEMORY_BUDGETS_MB` (the
  runtime does not read the tools file). The texture bytes are `assets.stats().bytes.texture`.
- Implementation note (c): §5.2. `firstPlayableMs` is `performance.now()` (ms since navigation
  start) at the end of the first worked Frame after `start()` resolved.

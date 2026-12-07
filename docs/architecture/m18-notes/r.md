# M18 implementation notes: Render (stream R)

Notes of the render stream on places where [the M18 contract](../m18-runtime-api.md) could not be
followed as written, or left a choice open. Each names the contract section; the contract itself is
unchanged.

- Implementation note (r): §5.3, §7, §8.2, §9.4. The engine's internal seams are one optional
  member, `renderer.engineSeams` (`RendererEngineSeams`, exported from `@toyart/render` for the
  engine package only): `setTargetFps(fps)` (the frame budget of dynamic resolution and Adaptive
  Quality, default 60), `setProfiler(profiler | null)` (where GPU time goes; resolving timestamps
  is on while a profiler is set or Adaptive Quality may still step up),
  `simulateDeviceLoss()` (the render half of `__toyart.loseDevice()`) and
  `onRecoveryFailed(listener)` (TAE2018/TAE2019 for the engine's error Screen, stream C).
- Implementation note (r): §0.1. The three.js call names were confirmed against 0.187:
  `new WebGPURenderer({ trackTimestamp: true })`, `renderer.resolveTimestampsAsync("render")`
  (resolves to the last Frame's GPU ms) and `renderer.backend.trackTimestamp` to switch the queries
  off while nobody reads them; WebGL2 without `EXT_disjoint_timer_query_webgl2` leaves `gpuMs`
  NaN.
- Implementation note (r): §8.3. "Frame work" is render's own CPU time of the Frame: from the
  render `quality` System to the end of `draw`. Ticks and other frame Systems are outside it, so
  the step-up check is "GPU and render CPU at most 0.4 T".
- Implementation note (r): §8.3. The once-per-Game memory of Adaptive Quality (levels stepped down
  from, the single step up) lives on the Renderer, not the backend, so a device loss recovery does
  not grant a second step.
- Implementation note (r): §2.3. The step-up probe is not a separate lazy chunk: it is a few
  comparisons in `adaptive_quality.ts` inside the backend chunk, which is lazy already; GPU
  timestamps are only resolved while it can still step up.
- Implementation note (r): §8.2. The PERF-05 gates for the controllers warm up for 20,000 Frames:
  the mid compiler tier boxes some of their doubles and only the optimizing tier is
  allocation-free (a running Game reaches it within seconds). A fractional uniform value is boxed
  while a flash fades or the Luminance Guard ramps; at rest nothing allocates.
- Implementation note (r): §9.2. The new backend uses the backend kind that was running (`webgpu`
  or `webgl2`), not the Game's `auto` preference, so a recovery never switches backends.
- Implementation note (r): §9.2. A WebGL2 context that is not restored within 2 s gets an
  attribute-equal replacement canvas in the same place. Input devices bound to the old canvas
  (pointer, touch) do not move by themselves; the engine re-reads `renderer.canvas`.
- Implementation note (r): §9.3. Every Asset kind render uploads keeps its CPU data (geometry
  arrays, decoded images, KTX2 containers) after the upload, so the rebuild re-uploads from memory
  and the registry is not reloaded. An Asset load that finishes while no backend runs is applied
  by the normal sync path once the new backend is installed.
- Implementation note (r): §9.1. TAE2006 (device or context lost) is logged as a warning now: the
  loss is recovered; TAE2018/TAE2019 are the errors.
- Implementation note (r): §13.1. The Group Camera's catch-up is render's `GroupFollow` smoothing:
  its centre and distance rates are divided by `cameraLagScale`, the same factor the follow springs
  use (stiffness ÷ s², damping ÷ s).
- Implementation note (r): §13.7. The luminance probe measures the tone-mapped scene with the flash
  overlay mixed in (a 64×4 reduction, read back asynchronously, one read in flight), not the graded
  output: the guard's ceiling acts before the grade's toe, and the probe would otherwise measure
  its own effect. The guard engages at once (weight 1) when three output onsets fall within 1 s,
  because the next onset may arrive within the probe's latency; it ramps down over 250 ms.

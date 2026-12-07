# M18 implementation notes: Seed

Notes of the Seed stream on places where [the M18 contract](../m18-runtime-api.md) could not be
followed as written. Each names the contract section; the contract itself is unchanged.

- Implementation note (seed): §8.3, §18. The contract gives "Quality stepped up" the code TAE2015,
  which M04 already assigned to "Several renderables". The step-up log is **TAE2020**
  (`qualityStepErrors.qualityStepUp`); `docs/errors.md` says so in the entry.
- Implementation note (seed): §13.6 calls the hold-to-toggle error TAE3023, §18 TAE3022. The §18
  table wins: **TAE3022** (`toggleActionsErrors.toggleActionNotButton`).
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
- Implementation note (seed): §2.2, §9.1, §12.6. Like every earlier Component and event, the
  exported constants are PascalCase over a camelCase registered name: `AssistTarget`
  (`"assistTarget"`), `TouchTapped` (`"touchTapped"`), `PageVisibilityChanged`
  (`"pageVisibilityChanged"`), `RenderDeviceLost` (`"renderDeviceLost"`) and
  `RenderDeviceRestored` (`"renderDeviceRestored"`).
- Implementation note (seed): §12.6. Event fields cannot be `Vec3 | null`; `touchTapped.point` is
  an optional `Vec3` (absent when the tap hit nothing) instead of `null`.
- Implementation note (seed): §13.7. `ScreenFlashOptions.color` is a `ColorRef` (Palette slot or
  hex), the type every other render colour option uses.
- Implementation note (seed): §6. `PlatformOptions` (`createGame({ platform })`) is a named,
  exported type. Fullscreen and orientation requests resolve `false` without logging TAE9045 or
  TAE9046 until stream C implements them; `displayHz` stays 60.
- Implementation note (seed): §7. `game.frameRate` exists on browser Games only (headless Games
  have no Frame loop to cap); `__toyart.perf().frameRate` of a headless Game reports
  `{ cap: "auto", targetFps: 60, reason: "display" }`.
- Implementation note (seed): §5.1, §5.2. Until the profiling stream lands, the Simulation
  profiler is inert: `enable()` flips the switch and `report()` returns an empty report (`frames`
  0). `__toyart.perf()` enables it on the first call and reports `textureMb` 0;
  `__toyart.loseDevice()` resolves `{ restored: false, ms: 0 }` without touching the GPU.
- Implementation note (seed): §12.2. `validateTouchLayout` and `DEFAULT_TOUCH_LAYOUTS` exist and
  are exported, but resolving a Project Definition's `input.touchLayouts` through
  `validateTouchLayout` is left to the touch stream (it belongs in the lazy touch runtime, not
  the eager Project Definition path).
- Implementation note (seed): §11. Asset Manifest v5 accepts `bitrateKbps` on audio `meta` and
  `alternates` (optional; absent = unknown) and every manifest is now v5, but the importer does
  not compute it yet; that belongs to the stream that owns `tools/assets/import_audio.ts`, with an
  `IMPORTER_VERSION` bump.
- Implementation note (seed): §2.3. The declarations above that must be eager (settings v4 and
  its migration, the `game.platform`, `game.frameRate`, `game.profiler` and `game.targetAssist`
  facades, the createGame checks with TAE9047 and TAE9048, the new Component and events, and the
  inert `__toyart` members) grow the sandbox's eager chunks by about 4.0 kB gzip. That puts it at
  +83.5 kB since M05 and the demo at +81.3 kB, over the 80 kB cap (the base was +79.5 kB and
  +77.1 kB). Module constants are marked `@__PURE__`, so unused tables (DEFAULT_TOUCH_LAYOUTS and
  friends) are dropped. The cap is not raised here: §2.3 expects moving the existing eager touch
  controls (`touch_controls.ts` and `touch.ts`, about 1.8 kB gzip) behind the lazy touch entry,
  plus making `__toyart.perf` and the profiler report lazy, to pay most of it back. Until then
  `deno task check:bundle` fails on this branch.

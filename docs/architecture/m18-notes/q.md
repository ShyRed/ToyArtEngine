# M18 implementation notes: Q (QA tooling and CI)

Notes of the Q stream on places where [the M18 contract](../m18-runtime-api.md) could not be
followed as written. Each names the contract section; the contract itself is unchanged.

- Implementation note (q): §4.1, §15.3. `core` leaves out a chunk "whose modules all come from
  `three`, Rapier or the editor". A Vite build has no module list per chunk without a manifest
  plugin, so `tools/perf/bundle_budget.ts` decides from the chunk itself: three.js chunks by file
  name (`three.*`, the PascalCase addon chunks such as `GLTFLoader-*`, `draco_*`,
  `meshopt_decoder.module-*`), Rapier by the markers `isRapierChunk` of
  `check_production_bundle.ts` already uses, and the editor by its marker or module names. A new
  vendor chunk with another name counts towards `core` until the pattern learns it.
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
- Implementation note (q): §13.7, §17. The `flashTest` code Level has no renderer handle (Level
  setup gets the World), so the 10 Hz `renderer.flash` requests come from `flash_limiter.e2e.ts`
  through `globalThis.game.renderer.flash`. The Level supplies the full-screen white board and
  dark cover tween at 10 Hz and the two sparkle emitters. The Level is only in builds where
  `import.meta.env.DEV` is true or `VITE_TOYART_AUTOMATION=true`; the gate is the module constant
  `FLASH_TEST_IN_BUILD` because Vite folds a constant but keeps a function call, which left the
  Level in the plain production bundle.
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
- Implementation note (q): §4.4 `--bots`. The probe starts `deno task soak --url <origin> --bots
  n` as a child process and stops it after the measurement; that needs the Game's Admin API Key
  in `TOYART_SOAK_ADMIN_KEY` as the soak CLI does. The bots spawn at the Level spawn, which is
  where the probed Player Character starts, rather than through a separate "within 20 m" option.
- Implementation note (q): §16.4, install action. `nightly.yml` runs `soak-30` and `memory-30` as
  two jobs. The `install-playwright` action's cache key includes its new `browsers` input, so the
  Firefox and WebKit shards do not restore a Chromium-only cache.
- Implementation note (q): §17 `crossbrowser.e2e.ts`. "Settings" is the sandbox Controls Screen
  opened from pause; text size 200 % is checked through the Overlay's `--toy-text-scale`.
- Implementation note (q): §0.1. Firefox, WebKit, forced WebGL2 and the CDP throttling could not
  be run on the development machine; the CI shards confirm them. When Firefox or WebKit cannot
  create a WebGL2 context on the runner, `crossbrowser.e2e.ts` asserts TAE2001 and logs an open
  issue instead of failing.

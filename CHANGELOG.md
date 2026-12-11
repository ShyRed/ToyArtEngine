# Changelog

Every user-visible change of ToyArtEngine, newest first. The layout follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/) (before 1.0, a minor version may break the public API,
always with an upgrade page). All five packages (`ToyArtEngine.Server`, `.Protocol`, `.Client`,
`.Templates`, `.Testing`) share one version.

Each version section uses the headings `Added`, `Changed`, `Fixed`, `Removed`, `Security` and
`Breaking`. A `Breaking` list links its upgrade page `docs/upgrading/X.Y.Z.md` (see
[docs/upgrading/](docs/upgrading/README.md)). `deno task release:check` checks this file in CI.

## [Unreleased]

### Added

- Milestone M23 "Performance Hardening": Impostor owners share instanced Owner Batches per
  species, part and 64 m cell with per-instance fade and hidden state, Impostor cards batch per
  species, and Recipes may set `impostorVariants`; the far shadow cascade skips casters below a
  Quality-scaled texel size (`shadowFarCasterTexels`); decor is culled per Decor Cell on the CPU,
  Open World Grass Field tiles outside the view are not drawn and the sea is drawn in culled
  patches; Long Frames with attribution (`game.profiler.longFrames()`, `probe:fps --mobile`
  fails on one, TAE9734); `deno task probe:load` with the warm-up split and parallel pipeline
  building for the hidden warm-up Frames on WebGPU (cold loads 2–3 s shorter); Impostor misses
  bake after the first playable Frame under one per-Frame bake budget; Mesh Detail at 3.4 ms with
  an absolute `bench:check` limit; the Generation Pool sized from the Capability Report; the
  `room-content` Work Queue; the starters' `frame-budget` step in `template:smoke` (TAE9733).
- Milestone M18 "Performance, Mobile and Accessibility": the Budget File with bundle and
  calibrated benchmark checks in CI, `game.profiler`, `game.platform`, `game.frameRate`, Dynamic
  Resolution and Adaptive Quality, Device Loss Recovery, Animation LOD and `low` asset variants,
  Touch Layouts per Perspective with Player overrides, tap-to-interact and `game.targetAssist`,
  accessibility settings (text scale, colour vision, high contrast, reduced motion and flashing,
  hold-to-toggle, game speed, jump and aim assist), `renderer.flash` with the Flash Limiter, Room
  tick phases in the admin API, and `deno task soak`. Guides: `docs/mobile.md`,
  `docs/accessibility.md`, `docs/performance.md`.
- Milestone M21 "Visual Fidelity": Style Preset v3 with Lighting Moods, a procedural environment
  map, sky haze and god rays, the opt-in `ultra` Quality (SMAA, two shadow cascades, PCSS and
  contact shadows), the Level Pipeline Warm-up, Mesh Detail, Texture Bakes, Grass Fields, Impostors,
  `toyFigure@1` Toy Figures, the IndexedDB Generation Cache, four Look Target Levels and
  `deno task art:sheet`. Guide: `docs/procedural-art.md`.
- Milestone M22 "UI and Showcase Polish": Design Tokens in three tiers with a literal colour lint
  and a WCAG contrast test; bundled variable fonts (Nunito, Atkinson Hyperlegible Next, Inter,
  JetBrains Mono) with metric-matched fallbacks and `deno task ui:vendor`; one SVG icon sprite
  with `<toy-icon>`; the Studio Theme (dark and light) for the editor and dev tools; a docking
  editor workspace with Workspace Layouts, a viewport toolbar, a status bar, inspector v2 (mixed
  values, scrubbing, Palette Slots, reset, search), an asset grid with cached thumbnails and a
  labelled History panel; the Dev Tools, profiler, network and console as panels in the editor or
  the Tool Dock; Default Screens v2 (title over a live backdrop, pause blur, settings preview,
  loading tips), default focus and a focus ring by input device; HUD kit v2, dialogue box v2 with
  Toy Figure portraits (`game.figures.portrait`) and typewriter text, toasts v2 and UI sounds; the
  Pseudo-locale `qps`; showcase starters and demo; a First Playable download budget. Guide:
  `docs/ui-design.md`.

### Changed

- The mobile JS heap budget (PERF-02) is 512 MB, like desktop (it was 256 MB): TAE9050 warns and
  the `memory-mobile` soak fails above it. The mobile texture budget stays 256 MB.

- Local Settings move to version 4 and the Asset Manifest to version 5; both migrate on load.
- The realtime message codec is generated into `protocol_codec.g.ts` and loads when a socket
  opens, so offline Games never download it; `@toyart/net` still exports it.
- The soak's memory checks compare live heaps after a full collection; the admin API gains
  `POST /api/admin/gc` (audited as `server.gc`).
- Production builds load less code at start (M24, PERF-21): the automation object and the realtime
  client's implementation moved behind lazy entries, and the eager growth cap of
  `deno task check:bundle` is 80 kB again.
- Local Settings move to version 5 (menu repeat delay and interval) and Style Presets to version 4
  (UI sound roles `uiMove`, `uiBack`, `uiOpen`, `uiClose`); both migrate on load (M22).
- The shipped Style Presets use the bundled Nunito stack for display and body text; the readable
  font is the bundled Atkinson Hyperlegible Next (M22).
- The IndexedDB Generation Cache goes to version 3 with `portrait` and `thumbnail` stores (M22).

### Breaking

Upgrade page: [docs/upgrading/0.1.0.md](docs/upgrading/0.1.0.md).

- `game.automation` is `ToyArtAutomation | null`; `game.loadAutomation()` loads it. Browser Games
  with automation on and `createTestWorld()` load it for you
  ([m24-automation.md](docs/upgrading/m24-automation.md)).
- `createRealtimeClient` moved from `@toyart/net` to `@toyart/net/realtime`; the engine's client is
  a deferred one that loads it when realtime starts
  ([m24-net-realtime.md](docs/upgrading/m24-net-realtime.md)).
- The UI Theme writes primitive tokens (`--toy-p-*`); `--toy-color-*` are defined over them, so
  they are no longer in the Overlay root's inline style, and `UI_THEME_VARIABLES` /
  `themeVariables` use the primitive names ([m22-ui-polish.md](docs/upgrading/m22-ui-polish.md)).
- The default Screens, dialogue box, toasts and HUD widgets change their markup (icon labels in
  `.toy-button__label`, `toy-title`, `toy-pause`, `toy-settings--side`, `.toy-dialog__line`, area
  style sheets) ([m22-ui-polish.md](docs/upgrading/m22-ui-polish.md)).
- The editor keeps its layout per Project in `toyart.<project>.editor.workspace` (the M08
  `toyart.editor.layout` migrates once); `EditorHost` requires `toolPanels` and `status`
  ([m22-ui-polish.md](docs/upgrading/m22-ui-polish.md)).
- The F3 debug overlay is the profiler panel of the Tool Dock (`toyart.<project>.tooldock`) and
  starts closed (`game.debug.overlay` is false by default); Shift+F2 opens the Network panel, and
  in Edit Mode F2 opens the Dev Tools instead of renaming
  ([m22-ui-polish.md](docs/upgrading/m22-ui-polish.md)).

## [0.1.0-preview.1] - 2026-12-07

The first preview of the engine as packages, and the first run of the release pipeline: the five
lockstep packages with milestones M00–M17 and M20 of the
[roadmap](https://github.com/ShyRed/ToyArtEngine/blob/main/docs/roadmap/README.md). Pre-releases go
only to the GitHub Packages staging feed, not to nuget.org; installing from it needs a GitHub token
([Install a preview](https://github.com/ShyRed/ToyArtEngine/blob/main/README.md#install-a-preview)).
Pre-alpha: the public API can still change in any minor version, always with an upgrade page.

### Added

- **Engine core and rendering:** a data-first ECS, the Frame loop, a three.js WebGPU renderer
  with toon materials, outlines and post effects, and the Diorama and Storybook Style Presets
  with blending (M01, M03).
- **Physics and controllers:** Rapier bodies, colliders and queries; platformer, top-down and
  third-person Character Controllers with game-feel settings and cameras (M02).
- **Content:** Asset IDs, glTF and texture import, Levels and Prefabs as Data Documents with
  migrations, skeletal animation (M04).
- **UI:** HTML/CSS Overlay Slots, Bound Values, Screens, Glyphs and String Tables (M05).
- **Server:** the ASP.NET Core server with Accounts, SQLite storage, Project Documents and Asset
  uploads, the dev proxy and Native AOT binaries (M06).
- **Template:** `dotnet new toyart-game` builds and runs against the packed engine (M07).
- **Editor:** the in-place F1 editor with gizmos, inspector, Prefabs, undo and saving to the
  server (M08).
- **Multiplayer:** the MessagePack protocol, Rooms with Join Codes, replication with ownership,
  prediction and interpolation (M09); Ownership Transfer, Game Actions with C# Rule Handlers,
  Edit Layers and Player saves (M10).
- **Procedural generation:** Cosmetic Generators for toy meshes, Kit Pieces, buildings, plants and
  scatter (M11); deterministic C# Critical Generators with a cache (M12); Open Worlds with
  streaming, a Floating Origin and persistent edits (M13).
- **Audio:** a mixer with Buses, spatial sound, music and procedural SFX (M14); procedural music
  with adaptive layers, a Music Clock and MIDI (M15).
- **Gameplay:** the Gameplay Kit, default Screens and the Starter Templates
  `toyart-sidescroller`, `toyart-topdown` and `toyart-openworld` (M16); local co-op for two to
  four Players with a Group Camera (M20).
- **Releases (M17):** a `vX.Y.Z[-pre]` tag builds, tests and packs the five packages once,
  smoke-tests a generated Game against them, publishes them to a staging feed and, for stable
  versions, to nuget.org through Trusted Publishing, with no stored API key (ADR 0110, ADR
  0116).
- **Engine version (M17):** the TypeScript engine knows its version (`ENGINE_VERSION` in
  `@toyart/engine`), and the handshake refuses a client whose engine version differs from the
  server's with an upgrade message (ADR 0111).
- **Server operations (M17):** HTTPS through Kestrel configuration, forwarded headers behind a
  proxy, LAN URLs in the log, an admin API (status, Prometheus metrics, Rooms, kick, broadcast)
  behind the `admin` role or an Admin API Key, optionally on a separate local port, and an audit
  log (ADR 0112).
- **Backups and Project Archives (M17):** scheduled backups that restore into a fresh server (ADR
  0113) and Project Archives that move content between servers (ADR 0115).
- **Docker and deployment (M17):** a `Dockerfile` and `.dockerignore` in every generated Game (ADR
  0114), and deployment guides in `docs/deploy/`.
- **Changelog (M17):** this changelog and the upgrade pages in `docs/upgrading/`.
- **Quiet Native AOT publish:** `ToyArtEngine.Protocol` silences MessagePack's two summary
  trim and AOT warnings (IL2104, IL3053), which the protocol cannot reach, in every Game that
  references it; every other library a Game adds still warns in detail.

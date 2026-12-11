# AGENTS.md

ToyArtEngine is a web game engine for 3D and 2.5D games with a handcrafted **toy art** look:
TypeScript client engine (Deno, three.js WebGPU, Rapier) plus a C# .NET 11 Native AOT server
(ASP.NET Core, SQLite). Status: pre-alpha, milestones M23 "Performance Hardening" (Impostor owners in Owner Batches per species, part and 64 m cell with per-instance `ownerState` and an Owner Index by `EntityId`, card batches per species and Impostor Variants (`impostorVariants`); the far cascade's caster filter (`shadowFarCasterTexels`) and no outline hull in a shadow map; Decor Cells culled on the CPU and Open World ring Chunks without decor; the demo Levels in `frame_budget.e2e.ts` and the starters' `frame-budget` step of `template:smoke` (TAE9733); the `room-content` Work Queue; Long Frames (`LONG_FRAME_MS`, `game.profiler.longFrames()`, `probe:fps` TAE9734 with Long Animation Frame attribution); `deno task probe:load` (TAE9735) and the warm-up split; Impostor misses baked after first playable under one per-Frame bake budget; faster Mesh Detail with a `bench:check` absolute limit and `generationPoolSize`; next is M19) on top of M22 "UI and Showcase Polish" (Design Tokens in three tiers with the UI Theme and the Studio Theme as sources, a literal colour lint and a WCAG contrast test; bundled WOFF2 variable fonts and one SVG icon sprite with `<toy-icon>`, vendored by `deno task ui:vendor` from `tools/ui/`; the docking editor workspace with Workspace Layouts, viewport toolbar, status bar, Inspector v2, asset grid, labelled History panel and the Tool Dock; Default Screens v2 with default focus and settings v5, HUD kit v2, dialogue box v2 with Toy Figure portraits, toasts v2 and UI sounds; the Pseudo-locale `qps`; showcase starters and demo under the First Playable download budget; guide `docs/ui-design.md`) on top of M24 "CI, Measurement and Bundle" (Work Queues and `__toyart.settle()`, the Render Pass Report, `createTestRoom` with NetworkConditions, path-selected e2e shards, shard durations and the nightly Timing History, lazy automation and `@toyart/net/realtime`) on top of M21 "Visual Fidelity" (Style Preset v3 with Lighting Moods expanded before blending; `renderer.environment` (a PMREM'd procedural sky cube and an SH probe), sky haze, god rays at `high`/`ultra` and Shaft Cards below; the opt-in `ultra` Quality (`AUTO_QUALITY_LEVELS` never picks it), SMAA without TAA, two shadow cascades, PCSS and contact shadows at `ultra`, shaped blob shadows; the Level Pipeline Warm-up with `RenderStats.pipelinesSinceWarmUp`, a held scene draw and serialized scene compiles; Mesh Detail (`toyDetail`), eight Bake Recipes for Texture Bakes baked after first playable, the IndexedDB Generation Cache `toyart-generation` (bakes, Impostors, figures, Generation Pool jobs); Grass Fields with Grass Benders, Impostors, Nature Recipes v2; `toyFigure@1` Toy Figures on one Toy Rig with retargeted clips and Face Decals; render time and `?frozen=`, the Look Target Levels `lookMeadow`/`lookGlade`/`lookVillage`/`lookDesert`, visual manifest v2, `deno task art:sheet`, `__toyart.generation.loadReport()`; guide `docs/procedural-art.md`) on top of M18 "Performance, Mobile and Accessibility" (the Budget File `tools/perf/budgets.json` checked by `perf:check` (bundles) and `bench:check` (calibrated benchmarks, >10 % fails); `game.profiler`, `__toyart.perf()` and Room tick phases in the admin API; `game.platform` with the Capability Report, the start Quality from it, fullscreen, orientation and auto-pause; `game.frameRate` with the Frame Rate Cap; Dynamic Resolution and Adaptive Quality; Device Loss Recovery (`__toyart.loseDevice()`); Animation LOD and `low` asset variants (Asset Manifest v5 audio bitrates); Touch Layouts per Perspective in the lazy `@toyart/input/touch` entry with Player overrides, tap-to-interact and `game.targetAssist`; settings v4 accessibility knobs (text scale, colour vision layers over the Signal Slots, high contrast, reduced motion and flashing, hold-to-toggle, game speed, jump and aim assist); `renderer.flash` with the Flash Limiter and the Luminance Guard; the realtime message codec `protocol_codec.g.ts` loaded when a socket opens; Soak Bots (`deno task soak`, 2 minutes in CI); e2e shards for Firefox, WebKit, forced WebGL2, mobile, budgets and memory; guides `docs/mobile.md`, `docs/accessibility.md`, `docs/performance.md`) on top of M17 "Distribution and Operations" (five lockstep NuGet packages released by `.github/workflows/release.yml` on a tag `vX.Y.Z[-pre]`: pre-releases to the GitHub Packages staging feed, stable versions also to nuget.org, each smoke-tested from the feed; `tools/release/` with `deno task release:check`, `CHANGELOG.md` and `docs/upgrading/`; `ENGINE_VERSION` in `@toyart/engine`, stamped with the package version at pack time, and a handshake that refuses another engine version with TAE8978/TAE8123; HTTPS through Kestrel configuration, forwarded headers from `ToyArt:Hosting` known proxies, LAN URLs in the log; the admin API under `/api/admin` (status, Prometheus metrics, Rooms, kick, broadcast as Server Notices, backups, Project export/import, audit) behind the admin role or an Admin API Key, optionally only on `ToyArt:Admin:Port`; the `audit_log` table (migration 0007); scheduled backups with `ToyArt:Backups:RestoreFrom`; Project Archives; a per-Game `Dockerfile` in the base template checked by the `template-docker` CI job; guides in `docs/deploy/`) on top of M16 "Gameplay Kit and Starter Games" (the opt-in `@toyart/engine/kit` with `createKitPlugin`: Interactables, Collectibles, Checkpoints, Signals, health and hit-stop, NPC brains with `pathTo`, Spawners, platformer enemies, Dialogue, Build Mode, World Transformations, Decals, Flags and items, local rules offline and server-validated online through the built-in Game Actions `PickUp`, `ChooseDialogue`, `BuildPlace`, `BuildRemove` and `Defeat` of protocol v6; server Flags, transient Spawner Entities and transformations on the server clock; the Critical Generator `walkable@1` and `findPath` over a Nav Map in `@toyart/world`; default Screens and settings v3 in `@toyart/engine/screens`; `createTestWorld` in `@toyart/engine/testing` and `RoomFixture` in the NuGet package `ToyArtEngine.Testing`; the Starter Templates `toyart-sidescroller`, `toyart-topdown` and `toyart-openworld`; the Examples app `apps/examples/`; guides `docs/gameplay-kit.md` and `docs/game-testing.md`) on top of M20 "Local Co-op" (two to four
Local Players on one device, each with their own Input and exclusive devices, slot 0 being the
`input` Resource and slots 1–3 coming from the lazy `@toyart/input/local` driver, read through
`playerInput.slot`; drop-in join on an unused device, Device Loss with `pausePlayer` or
`pauseGame`, Menu Owners; the Group Camera `groupCamera` with the pure `frameGroup`, framing from
Tick state as the `groupFraming` Resource and the `push`/`catchUp` Keep-in-Frame Rules at its
zoom-out limit; a Character per slot with Player 1's Level patches, `respawnNearGroup`, Player
Colours, corner HUD panels, badges, off-screen arrows and rumble per pad; Input Recording format 2
with one stream per Player; protocol v5 guest seats of one connection counted against Room limits,
with no Save; `game.localPlayers`, `__toyart.localPlayers` and `coop.*` console commands; the
sandbox co-op yard; guide `docs/local-coop.md`) on top of M15 "Procedural Music" (one Music
Score model for stems, procedural songs and MIDI files: six Music Layers chosen by intensity and
Music Sections, both changing only on bar boundaries; the seeded sequencer `generateSong` in the
lazy `@toyart/procgen/music` with the Music Styles `cozy-village` and `bouncy-meadow` and Motifs
per Game World area; eleven Toy Instruments rendered once per Pitch Zone and scheduled 0.3 s ahead
on the audio clock; the Music Clock with the `musicTime` Resource, `musicBeat`/`musicSection`
events and `clock.onBeat` at the heard time; the `midi` Asset type (Asset Manifest v3), `parseMidi`
and the General MIDI map; Music Zones; the sandbox music box; guide `docs/music.md`) on top of M14
"Audio and Procedural SFX" (audio
starts on the first user gesture and suspends while the page is hidden, and its runtime loads on
demand; a mixer with the `master`, `music`, `sfx`, `ui`, `ambience` and `voice` Buses, Ducking and
Mix Snapshots; a 32-voice pool with priority Voice Stealing; spatial sounds on Entities heard from
a configurable Listener; music from decoded `audio` Assets with loop points and crossfades; 16 SFX
Presets rendered by one deterministic DSP (`renderSfx` in `@toyart/procgen/sfx`) into four cached
SFX Variants through the `toy-synth` AudioWorklet; Reverb Zones, Ambience Zones and impacts by
Surface from physics contacts; Audio Feel v2 in Style Presets; Captions, Subtitles, mono and Sound
Cue Indicators in settings v2; `game.audio`, `window.__toyart.audio` and the `audio.sfx` console
tweak; the sandbox sound garden; guide `docs/audio.md`) on top of M13 "Open World" (a Level with
`settings.openWorld` is hosted as one shared Open World Room of up to 64 Players; clients request Chunks within Streaming Rings
(simulate 1 / render 3 / low detail 6) checked by the server, build colliders only in the simulate
ring and hold an owned Entity at the border of a Chunk that is not ready; the Floating Origin
recenters at 1 km onto a 1024 m tile with periodic procedural shading, tested at 1,000 km; Players
build Kit Pieces and editors sculpt terrain through server-computed Edit Layer ops with quotas,
compaction and resync; Chunk slots are evicted after 120 s; Open Worlds pin Generator Versions
until an explicit upgrade; Snapshots follow relevance tiers and a 16 KB/s budget per member; toon
water, mesh and Chunk LOD, per-Chunk asset bundles; the editor's Terrain brush and World Map;
guide `docs/open-worlds.md`) on top of M12 "Critical Generators" (deterministic,
seeded, versioned C# Critical Generators in integer math: `terrain@1`, `layout@1` and
`placements@1` with Gameplay Object proxies, guarded by Golden Hashes on x64 and arm64; a Level names
one Level Recipe in `settings.recipe`; the server runs its critical steps on background workers,
caches the results per Chunk and step in SQLite and sends them as Critical Data; clients dress the
terrain (`terrainDressing@1`) and build heightfield and proxy colliders from Critical Data only;
`game.critical`; the editor's Generation section with Live Preview through the Room; the template's
generated `yard` Level; guide `docs/critical-generators.md`) on top of M11 "Procedural Building
Blocks" (Cosmetic Generators in TypeScript for toy meshes, Kit Pieces with auto-tiling, grammar buildings, plants,
rocks and decor scatter; Recipes and Generator Presets as JSON Data Documents; a seed hierarchy
shared with C#; a Generation Pool of module workers; instanced and Static Batch rendering with wind
sway and Quality-scaled decor density; `game.generation`; the editor's Kit brush, Recipe drops,
overrides and GLB bake; `procgen:preview` contact sheets and `procgen:bake`) on top of M10
"Authority, Game Actions and Saves" (the
server reads the Room's Level and binds its networked Entities, Ownership Transfer by request,
delegated simulation of unowned Entities by the lowest-RTT Player, Entity messages routed to the
Owner, Interest Management within two Chunks, a Game's own `protocol/schema.ts` with Game Actions,
events and Data tables answered by C# Rule Handlers, the built-in inventory, Player saves and Game
World persistence with Edit Layers flushed every 10 s and on graceful shutdown, server-driven
Level change with a ready check, invite links) on top of M09 "Protocol and Rooms" (one WebSocket per
client with MessagePack or JSON debug messages from `protocol/schema.ts`, Rooms with Join Codes and
quick join, owned-Entity replication validated by the server, Remote Copies interpolated on a
shared clock, prediction of the own Player Character, resume after a drop, `game.room` with
auto-join and connection Screens, the F2 Network panel, `deno task dev --clients N`), M08
"Editor v1", M07 "First Game Template", M06 "Server Foundations", M05 "UI Layer", M04 "Assets, Levels and Animation", M03 "Style System v1", M02
"Physics and Character Controllers" and M01 "Hello Toy World". Binding API contracts:
`docs/architecture/m23-runtime-api.md`, `docs/architecture/m22-runtime-api.md`, `docs/architecture/m24-runtime-api.md`, `docs/architecture/m21-runtime-api.md`, `docs/architecture/m18-runtime-api.md`, `docs/architecture/m17-runtime-api.md`, `docs/architecture/m16-runtime-api.md`, `docs/architecture/m20-runtime-api.md`, `docs/architecture/m15-runtime-api.md`, `docs/architecture/m14-runtime-api.md`, `docs/architecture/m13-runtime-api.md`, `docs/architecture/m12-runtime-api.md`, `docs/architecture/m11-runtime-api.md`, `docs/architecture/m10-runtime-api.md`, `docs/architecture/m09-runtime-api.md`,
`docs/architecture/m08-runtime-api.md`, `docs/architecture/m07-runtime-api.md`,
`docs/architecture/m06-runtime-api.md`, `docs/architecture/m05-runtime-api.md`,
`docs/architecture/m04-runtime-api.md`, `docs/architecture/m03-runtime-api.md`,
`docs/architecture/m02-runtime-api.md` and `docs/architecture/m01-runtime-api.md`; where they
disagree, M23 wins, then M22, then M24, then M21, then M18, then M17, then M16, then M20, then M15, then M14, then M13, then M12, then M11, then M10, then M09, then M08, then M07, then M06, then M05, then M04, then M03, then M02.

Readable code and an API that humans and AI agents can both use without guessing are the top goals.

## Map

| Path                                                  | What lives there                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/<name>/`                                    | TS engine packages `@toyart/<name>` (`mod.ts` = public API, `src/` = internals)                                                                                                                                                    |
| `packages/engine/`                                    | Umbrella package: `createGame()`, the public re-exports, local co-op glue in `src/local_coop/` (guide `docs/local-coop.md`), the opt-in entries `kit.ts` (`src/kit/`, guide `docs/gameplay-kit.md`), `screens.ts` and `testing.ts` |
| `packages/physics/`                                   | `@toyart/physics`: Rapier bodies, colliders, queries, events, Character Controllers                                                                                                                                                |
| `packages/style/`                                     | `@toyart/style`: Style Presets (`presets/*.style.json`), Style Vector, blends, layers, zones                                                                                                                                       |
| `packages/audio/`                                     | `@toyart/audio`: `game.audio`, mixer, Buses, voices, spatial sound, music, SFX render, zones, impacts; guides `docs/audio.md`, `docs/music.md`                                                                                     |
| `packages/procgen/`                                   | `@toyart/procgen`: Generators, meshes, Kit Pieces, Recipes, seeds, the Generation Pool, GLB bake, `./music` sequencer                                                                                                              |
| `packages/assets/`                                    | `@toyart/assets`: Asset IDs, the registry, the Asset Manifest, Data Documents and migrations                                                                                                                                       |
| `packages/world/`                                     | `@toyart/world`: Levels, Prefabs, entity documents, Stable ID references, Chunk Keys, World dumps, Nav Maps and `findPath` (`src/nav/`)                                                                                            |
| `packages/ui/`                                        | `@toyart/ui`: Overlay, Bound Values, Screens, widgets, String Tables, Glyphs, UI Theme                                                                                                                                             |
| `packages/net/`                                       | `@toyart/net`: the Game server client (Accounts, authenticated HTTP, the Account copy of the settings)                                                                                                                             |
| `packages/editor/`                                    | `@toyart/editor`: the F1 editor (Preact); never imports `@toyart/engine` or three; guide `docs/editor.md`                                                                                                                          |
| `apps/sandbox/`                                       | Vite app for trying the engine; Input Recordings in `apps/sandbox/recordings/`                                                                                                                                                     |
| `apps/sandbox/baselines/`                             | QA-04 Visual Baselines and `manifest.json` (cases, thresholds, budgets, browser setup)                                                                                                                                             |
| `apps/demo/`                                          | Demo game (public API only, the example Game Developers copy); design in `docs/demo-game.md`                                                                                                                                       |
| `apps/examples/`                                      | Examples app (DEV-05, M16 §21): one small runnable example per Gameplay Kit feature; `deno task dev:examples`                                                                                                                      |
| `apps/*/toyart.project.ts`                            | Each app's Project Definition (`defineProject`): content folder, Plugins, Level Scripts, input                                                                                                                                     |
| `apps/*/content/`                                     | Each app's Content Folder: `source/` (+ `*.asset.json` sidecars), `imported/`, Level/Prefab/graph JSON                                                                                                                             |
| `apps/*/content/strings/`                             | String Tables (`<locale>.strings.json`); Glyph Sets go in `content/glyphs/`                                                                                                                                                        |
| `schemas/`                                            | Generated JSON Schemas, `engine-catalog.json`, the critical catalog `critical-generators.json` and the test vectors in `schemas/fixtures/`                                                                                         |
| `tools/assets/`                                       | `deno task assets:import` (WASM encoders, vendored transforms) and the procedural toy generator                                                                                                                                    |
| `tools/procgen/`                                      | `deno task procgen:preview` (CPU rasterizer, contact sheets, ADR 0081) and `deno task procgen:bake`                                                                                                                                |
| `tools/basis/`                                        | `deno task basis:build`: the vendored Basis transcoder in `packages/render/vendor/basis/` (ADR 0067)                                                                                                                               |
| `tools/visual/`                                       | In-repo OKLab image comparator, PNG codec and baseline acceptance for visual regression                                                                                                                                            |
| `tools/server/`                                       | `deno task server:smoke`: the Native AOT smoke test of a published DevHost (QA-11)                                                                                                                                                 |
| `tools/dev/`                                          | `deno task dev` launcher: the DevHost, and `--clients N` guest tabs in one Room (DEV-22)                                                                                                                                           |
| `tools/toolchain/`                                    | Client Sync script, `import-map.json` codegen, `deno task doctor`, minimum versions, TAE97xx errors                                                                                                                                |
| `tools/template/`                                     | `deno task template:smoke [--template <shortName>]`: generate, build, test, run and publish a Game from any template (QA-15); `check:templates` / `test:templates`                                                                 |
| `tools/release/`                                      | `deno task release:check` (CHANGELOG), the release version and lockstep package checks used by `.github/workflows/release.yml` (ADR 0110)                                                                                          |
| `tools/art/`                                          | `deno task art:sheet`: the Art Review sheet of every Look Target at each Quality (M21 §17.3)                                                                                                                                       |
| `tools/ui/`                                           | `deno task ui:vendor`: vendors the bundled fonts and the icon sprite (`icons.json`, `engine_icons/`) into `packages/ui/assets/`, plus the literal colour lint (M22, ADRs 0138, 0139)                                               |
| `tools/ci/`                                           | The CI gate (ADR 0130): `failure_report.ts` writes the CI Failure Report (`failures.json`, with shard durations) from the e2e reports and job logs; `deno task ci:history` keeps the nightly Timing History (M24)                  |
| `tools/perf/`                                         | The Budget File `budgets.json`, `perf:check`/`perf:accept` (bundle baselines) and `bench:check`/`bench:accept` (calibrated benchmarks, ADR 0117)                                                                                   |
| `tools/soak/`                                         | `deno task soak`: Soak Bots (protocol-level clients) against the DevHost with an optional browser memory session (ADR 0122)                                                                                                        |
| `tools/msbuild/`                                      | MSBuild helpers shared by the packing projects (`ToyArtReplaceInFile`)                                                                                                                                                             |
| `protocol/schema.ts`                                  | Wire messages (single source of truth); `protocol/codegen.ts` emits `*.g.ts` and `*.g.cs`                                                                                                                                          |
| `packages/protocol/`                                  | `@toyart/protocol`: the protocol DSL every `protocol/schema.ts` uses and the Game codegen (TS + C#)                                                                                                                                |
| `server/src/`                                         | NuGet projects: `ToyArtEngine.Server`, `.Protocol` (generated), `.Client` (packs TS), `.Testing` (`RoomFixture`, guide `docs/game-testing.md`)                                                                                     |
| `server/src/ToyArtEngine.Client/`                     | `buildTransitive/` targets every Game build runs (DEV-21 check, Client Sync, client build, embed)                                                                                                                                  |
| `server/hosts/ToyArtEngine.DevHost/`                  | Native AOT executable hosting the engine server during engine development                                                                                                                                                          |
| `server/src/ToyArtEngine.Server/Generation/Critical/` | Critical Generator API, built-in Generators, the Critical Data cache and generation service; guide `docs/critical-generators.md`                                                                                                   |
| `server/src/ToyArtEngine.Server/OpenWorld/`           | `IOpenWorlds` (Game Worlds, Chunks, upgrades, HTTP); the Open World Room is `Rooms/Room.OpenWorld*.cs`; guide `docs/open-worlds.md`                                                                                                |
| `server/tests/`                                       | xUnit v3 tests; Golden Hashes in `ToyArtEngine.Server.Tests/Generation/Golden/critical-golden.json`                                                                                                                                |
| `templates/`                                          | `dotnet new` templates: the base `toyart-game` and the Starter Templates `toyart-sidescroller`, `toyart-topdown`, `toyart-openworld` as overlays on it (ADR 0106); `templates/overlay_test.ts`                                     |
| `docs/`                                               | Vision, architecture, art style, features, roadmap, ADRs; index in `docs/README.md`                                                                                                                                                |
| `docs/deploy/`                                        | Running a Game: single binary, Docker, LAN, backups, operations (admin API, audit, metrics)                                                                                                                                        |
| `CHANGELOG.md`, `docs/upgrading/`                     | Release notes per version and an upgrade page for every release with breaking changes                                                                                                                                              |
| `CONTEXT.md`                                          | Glossary: the vocabulary for code, docs and commits                                                                                                                                                                                |

## Commands

Toolchain: Deno 2.9.5, .NET SDK 11.0.100 (`global.json`). Node.js is not used; run every JS tool
through Deno (`deno task`, `npm:` specifiers).

| Goal                                | Command                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verify everything (TS + C#)         | `deno task verify` (`ci` + `dotnet format --verify-no-changes` + `dotnet build` + `dotnet test`)                                                                                                                                                                                                                                                                                                                  |
| Everything CI runs for TypeScript   | `deno task ci` (`ci:static` + `test` + `e2e`)                                                                                                                                                                                                                                                                                                                                                                     |
| TS CI checks without tests and e2e  | `deno task ci:static` (fmt:check, lint, check, test:alloc, codegen:check, assets checks, procgen:preview --all, build, check:bundle)                                                                                                                                                                                                                                                                              |
| Unit tests only                     | `deno task test` (narrow permissions: read, write, `run=deno`, env)                                                                                                                                                                                                                                                                                                                                               |
| Template clients                    | `deno task check:templates` (type-check every template client, plus the base `client/main.ts` against each starter) / `deno task test:templates` (each template client's headless tests; skipped with `TOYART_SKIP_TEMPLATE_CLIENT_TESTS=1`)                                                                                                                                                                      |
| PERF-05 allocation gates            | `deno task test:alloc` (`--expose-gc`); benches: `deno task bench` (`packages/` and `apps/`)                                                                                                                                                                                                                                                                                                                      |
| Browser e2e (Playwright)            | `TOYART_E2E=1 deno task e2e` (builds and tests sandbox and demo; skipped without it); once: `deno task e2e:install`; subset: `TOYART_E2E_ONLY=` / `TOYART_E2E_SKIP=` (comma-separated filename prefixes; CI's shards are in `apps/sandbox/e2e/ci_shards.ts`; `server`, `editor-server`, `rooms`, `authority` and `critical` run the DevHost, need the .NET SDK); `TOYART_E2E_FILTER`, `TOYART_E2E_TIMING=enforce` |
| Golden Hashes and critical catalog  | after a Generator Version bump: `TOYART_UPDATE_GOLDEN=1 dotnet test -c Release` (adds entries for new versions, never rewrites existing hashes; also rewrites `schemas/critical-generators.json`)                                                                                                                                                                                                                 |
| Production bundle gating check      | `deno task check:bundle`, right after `deno task build`                                                                                                                                                                                                                                                                                                                                                           |
| Budgets, benchmarks, soak (M18)     | `deno task perf:check` (after `build`), `deno task bench:check [--filter <substring>]`, `deno task soak --bots 64 --minutes 2`; accept with `perf:accept` / `bench:accept <artifact files>` (guide `docs/performance.md`)                                                                                                                                                                                         |
| Changelog check / release dry run   | `deno task release:check`; the `release.yml` dry run runs on pull requests that touch the release path                                                                                                                                                                                                                                                                                                            |
| Docker image of a fresh Game        | `deno task template:smoke --mode docker` (needs a Docker engine; CI job `template-docker`); `--packages <dir>` / `--feed <url> --version <v>` reuse packed or published packages                                                                                                                                                                                                                                  |
| Format everything (TS + C#)         | `deno task format` (`deno fmt` + `dotnet format`); check only: `deno task format:check`                                                                                                                                                                                                                                                                                                                           |
| Format one side                     | `deno task fmt` (TypeScript) / `dotnet format` (C#, rules from `.editorconfig`)                                                                                                                                                                                                                                                                                                                                   |
| Sandbox through the DevHost (5080)  | `deno task dev` (DevHost on http://localhost:5080; it starts Vite on 5173 when nothing answers there and proxies it, HMR included); `--clients N` (1-8) also opens N guest tabs in one Room                                                                                                                                                                                                                       |
| Sandbox with Vite alone (port 5173) | `deno task dev:vite` (no Game server: sign-in needs `deno task dev`)                                                                                                                                                                                                                                                                                                                                              |
| Demo game dev server (port 5174)    | `deno task dev:demo`                                                                                                                                                                                                                                                                                                                                                                                              |
| Examples dev server                 | `deno task dev:examples`                                                                                                                                                                                                                                                                                                                                                                                          |
| Visual regression (QA-04)           | `deno task visual` (`-- --local` for local baselines of your backend in `apps/sandbox/baselines/local/`)                                                                                                                                                                                                                                                                                                          |
| Accept CI baselines                 | `gh workflow run visual-accept.yml --ref <branch> -f run_id=<run>` (commits and dispatches CI); locally `deno task visual:accept <artifact dirs>` (the unpacked `visual-regression-*` CI artifacts)                                                                                                                                                                                                               |
| Frame-rate probe (real GPU, headed) | `deno task probe:fps` (`TOYART_E2E_CHANNEL=chrome` by default, or `msedge`; `--mobile` measures 60 s and fails on a Long Frame, TAE9734); load probe: `deno task probe:load` (cold and warm opens, TAE9735)                                                                                                                                                                                                       |
| Regenerate Input Recordings         | `deno task recordings` (after a change that moves a recorded run; review the expect diffs)                                                                                                                                                                                                                                                                                                                        |
| Regenerate generated code           | `deno task codegen` (after every edit to `protocol/schema.ts`, a Component schema, a document format or the Style Preset schema; also regenerates `schemas/`, every `content/schemas/`, the engine catalog and every template's Game protocol from `templates/content/*/protocol/schema.ts`)                                                                                                                      |
| Import content (Assets, manifests)  | `deno task assets:import` (every Project; `--project <dir>` for one; `--migrate` rewrites documents to the current versions); check only: `deno task assets:check` (in `ci`)                                                                                                                                                                                                                                      |
| Regenerate the procedural toys      | `deno task assets:generate` (source GLBs and PNGs under `apps/*/content/source/`; `--check` in `ci`), then `deno task assets:import`                                                                                                                                                                                                                                                                              |
| Generator contact sheets (DEV-24)   | `deno task procgen:preview <recipe-or-generator> [--seed 42] [--count 9] [--style diorama\|storybook] [--glb] [--project <dir>]` (PNG + `.json` sidecar in `--out`); `--all` for every shipped and Project Recipe                                                                                                                                                                                                 |
| Bake a Recipe to GLB (PROC-17)      | `deno task procgen:bake <recipe> --seed N [--override key=value] --out x.glb [--project <dir>]`; `deno task procgen:bake --verify x.glb` regenerates it from its Bake Metadata                                                                                                                                                                                                                                    |
| Vendor UI fonts and icons (M22)     | `deno task ui:vendor` (fonts from the pinned `@fontsource-variable/*` packages and the icon sprite from `tools/ui/icons.json` into `packages/ui/assets/`, plus the generated `font_faces.g.ts`, `font_metrics.g.ts`, `icon_names.g.ts`; needs `deno install` first); `--check` in `ci:static` (TAE9728, TAE9729). Guide: `docs/ui-design.md`                                                                      |
| Engine catalog / JSON Schemas       | `deno task catalog` (`schemas/engine-catalog.json`; `--project <dir>` prints a project catalog) / `deno task schemas`; both also run by `codegen`                                                                                                                                                                                                                                                                 |
| Build / test C#                     | `dotnet build -c Release` / `dotnet test -c Release`                                                                                                                                                                                                                                                                                                                                                              |
| NuGet packages                      | `dotnet pack -c Release -o artifacts/packages`                                                                                                                                                                                                                                                                                                                                                                    |
| Run the server                      | `dotnet run --project server/hosts/ToyArtEngine.DevHost` (`/healthz`, `/readyz`; Development, port 5080)                                                                                                                                                                                                                                                                                                          |
| Native AOT binary                   | `dotnet publish server/hosts/ToyArtEngine.DevHost -c Release -r linux-x64` (`deno task --cwd apps/sandbox build` first embeds the client); smoke test: `deno task server:smoke <binary>`                                                                                                                                                                                                                          |
| Check the toolchain (DEV-21)        | `deno task doctor` (Deno and .NET SDK against the minimum versions, with install instructions; exits 1 on a failure)                                                                                                                                                                                                                                                                                              |
| Generated-Game smoke test (QA-15)   | `deno task template:smoke` (packs to a temp feed, `dotnet new <template>`, builds twice, `deno task check`, `test` (`dotnet test`, `deno task test`), `dotnet run` + first Frame, build without Deno, AOT publish + `server:smoke`); `--template toyart-game                                                                                                                                                      |

`deno task` with no arguments lists every task. CI (`.github/workflows/ci.yml`) runs the same
commands; Native AOT publish on Windows needs the Visual Studio C++ workload (CI publishes win-x64,
linux-x64 and linux-arm64 on native runners).

## CI failures

The **CI gate** job is a run's one verdict (ADR 0130). Pull requests run the e2e smoke tier
(`tier: "pr"` in `apps/sandbox/e2e/ci_shards.ts`); pushes to `main`, the nightly run and
dispatches run every shard (`gh workflow run ci.yml --ref <branch>` for the full set on a branch).
Timing Budgets, shard durations and raw heap peaks are reported and never fail a run (ADR 0136).
Work from its CI Failure Report, not from job logs:

1. **Read the report.** `gh run download <run> -n ci-failures`, then read `failures.json`. It lists
   every failed job, and every failed, flaky, quarantined or cut-off e2e test with its shard,
   file, line, error and a rerun command. Timing Budgets over their limit and new visual cases are
   listed there too; neither fails a pull request.
2. **Fix all of them in one change.** Reason from the report and the code. Do not run SwiftShader
   e2e locally: it saturates the machine. Run unit tests and `deno check` locally; at most one
   real-GPU e2e spec (`TOYART_E2E_CHANNEL=msedge`, headed) at a time.
3. **Rerun only what failed.**
   - One test: its `rerun` command, i.e.
     `gh workflow run ci.yml --ref <branch> -f shards=<shard> -f filter=<test>`.
   - Only the failed jobs of a run: `gh run rerun <run> --failed`.
   - A flake hunt: add `-f repeat=20`.
4. **New visual cases.** Review their captures, then
   `gh workflow run visual-accept.yml --ref <branch> -f run_id=<run>`. It commits the baselines and
   dispatches CI.
5. **A flaky test is not fixed by a retry.** Look at the diff first. If it is unrelated, add it to
   `apps/sandbox/e2e/quarantine.json` with a reason and a date, and open a follow-up.

Write e2e waits in engine terms (worked Frames with `waitFrames`, Ticks, revisions, counts), never
as animation frames or sleeps. A wall-clock limit goes through `checkTimingBudget`, never `assert`.

## Conventions

- **Readability first.** Clear names over short ones, small files (~300 lines; exceptions in DEV-06),
  one concept per file, doc comments on every public API, no clever tricks. Strict TypeScript; C# builds with warnings as errors.
- **Formatting is automatic.** Run `deno task format` before committing; never hand-tune layout. `deno fmt`
  owns TypeScript, `dotnet format` owns C# (whitespace, style and naming rules in `.editorconfig`).
- **Data-first ECS.** Components are plain serializable objects; systems are functions; three.js
  objects are derived render state, never the source of truth. Editor, saves, networking and AI all
  read and write the same component data.
- **Authority.** The server owns world state, ownership, persistence and validation; clients simulate
  the entities they own. Gameplay feel code is TS; C# holds critical generators and rule handlers.
- **Critical vs cosmetic generation.** Anything that affects gameplay or must match across clients
  (terrain collision, layouts, nav, spawns, loot) is a _critical_ generator: C#, server-side, seeded,
  versioned, deterministic. Visual and audio variation (grass, decor, textures, particles, music
  variation) is _cosmetic_: TS, client-side, seeded from critical data.
- **UI is HTML/CSS** in DOM overlay slots, never drawn into the canvas. Editor UI: Preact + signals.
- **Protocol.** Edit `protocol/schema.ts`, run `deno task codegen`, commit the generated files; never
  hand-edit `*.g.ts` / `*.g.cs`. Message ids are stable; only append fields.
- **Persisted data.** Levels, Prefabs, Animation Graphs and manifests are Data Documents (ADR 0042):
  canonical JSON (`formatDocument`), a complete `componentVersions`, Stable IDs on every entry.
  Changing a Component's fields or defaults, or a document format, bumps its version and ships a
  migration plus a fixture. Assets are referenced by Asset ID only, never by path. Generated files
  (`schemas/**`, `content/schemas/**`, manifests, `imported/**`) are never hand-edited. In a
  `*.asset.json` sidecar only `aliases` and `import` are written by hand; `asset` never changes.
- **Naming.** TS packages `@toyart/<name>` (not published to npm/JSR); C# namespaces
  `ToyArtEngine.*`; all NuGet packages share one version (`VersionPrefix` in
  `Directory.Build.props`). NuGet versions live only in `Directory.Packages.props`; npm/JSR versions
  only in the root `deno.json` import map. Pin exact versions.
- **Vocabulary.** Use the terms in `CONTEXT.md` exactly (Game Developer, Player, Level, Chunk,
  Style Preset, ...). Add a term there when you introduce a new domain concept.
- **Art style.** Describe looks in neutral technical and artistic terms, as `docs/art-style/` does.
  Name no commercial game, franchise, publisher or character as a reference, in code, docs or commits.
- **Tests.** TS: `*_test.ts` next to the code, `deno test`, `@std/assert`. C#: xUnit v3 in
  `server/tests/`. Every behaviour change ships with a test. A new e2e test only for what needs a
  browser (rendering, input devices, the DOM, audio, the real socket); everything else is tested
  headless (ADR 0136).
- **Commits.** Imperative subject of at most 72 characters, wrapped body that says why, one
  trailer block at the end; a squash merge gets a fresh summary, never GitHub's list of branch
  commits (rules in `CONTRIBUTING.md`).
- **Decisions.** A choice that is costly to reverse gets an ADR in `docs/adr/NNNN-<slug>.md`
  (format: `docs/adr/0001-record-architecture-decisions.md`). Accepted ADRs are not edited; a new
  ADR supersedes the old one.

## Where to look

- Before designing a subsystem: `docs/architecture/overview.md` and the ADRs it touches (`docs/adr/README.md`).
- Before implementing a feature: its ID in `docs/features.md` and its milestone in `docs/roadmap/README.md`.
- Before anything visual or audible: `docs/art-style/README.md` (principles, presets, numbers).
- Goals and non-goals: `docs/vision.md`.

## Definition of done

1. `deno task verify` passes (TS checks + C# format check, build and tests); run `deno task format` first.
2. `dotnet pack -c Release -o artifacts/packages` passes, and `deno task template:smoke` passes: a
   freshly generated Game builds, checks, runs and publishes against the packed engine. Native AOT
   publish needs the C++ toolchain, which Windows machines often lack (the Visual Studio C++
   workload); run `deno task template:smoke --mode run` there and leave `aot` to CI. Also run
   `deno task template:smoke --template <starter> --mode run` for every Starter Template whose
   overlay (`templates/content/toyart-<starter>/`) or shared base file
   (`templates/content/toyart-game/` outside the overlay paths) the change touches.
3. Generated files are up to date (`deno task codegen:check`: protocol, JSON Schemas, engine catalog,
   the Client package's `import-map.json` and `templates/check.deno.json`;
   `deno task assets:check`: imported content and manifests).
4. New public APIs have doc comments; new behaviour has tests.
5. Docs that describe the changed behaviour are updated: package `README.md`, `docs/features.md`
   status, roadmap milestone, `CONTEXT.md` for new terms, a new ADR for a new decision.

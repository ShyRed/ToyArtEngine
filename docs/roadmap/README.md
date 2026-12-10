# Roadmap

How ToyArtEngine gets from an empty scaffold to 1.0. The roadmap groups the features of
[features.md](../features.md) into milestones, orders them by dependency and states for each one what
"done" means. Product goals are in [vision.md](../vision.md), structure in
[architecture/overview.md](../architecture/overview.md), decisions in [adr/](../adr/README.md).

## How milestones work

- **Vertical slices.** Each milestone cuts through every layer it needs (TS packages, C# server, docs,
  tests) and ends in something you can run: a sandbox Level, a generated Game or a CI job. No milestone
  is "just infrastructure" except M00.
- **Demoable and testable.** Every milestone file has a **Demo** (what to show) and **Exit criteria**
  (concrete checks, most of them automated in CI). A milestone is `done` only when all exit criteria pass.
- **One feature, one milestone.** Each Must and Should feature ID is assigned to exactly one milestone:
  the one that completes it. An earlier milestone may lay groundwork for a feature (marked "groundwork" in
  its file) without owning it.
- **Dogfooding.** From M07 on, every milestone is also verified inside a freshly generated Game
  (`dotnet new toyart-game`), not only in `apps/sandbox`.
- **File layout.** One file per milestone, `mNN-<slug>.md`, with the sections Goal, Why now, Scope,
  Deliverables, Exit criteria, Demo, Dependencies, Risks / open questions, Related ADRs. The Scope table's
  second column ("Feature IDs") is the authoritative assignment.
- **Status values.** `planned`, `in progress`, `done`. Update the status in the milestone file header and in
  the table below in the same change. Order is the default serial order; the graph shows what can overlap.

## Milestones

| ID                                             | Milestone                             | Goal                                                                                                 | Depends on    | Features | Status      |
| ---------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------- | -------- | ----------- |
| [M00](m00-foundations.md)                      | Foundations                           | Monorepo, toolchains, CI, docs; stub packages build and test                                         | -             | 12       | done        |
| [M01](m01-hello-toy-world.md)                  | Hello Toy World                       | ECS, loop, WebGPU renderer, toon material, top-down camera, Actions in the sandbox                   | M00           | 35       | done        |
| [M02](m02-physics-and-controllers.md)          | Physics and Character Controllers     | Rapier, platformer/top-down/third-person controllers with game-feel knobs and cameras                | M01           | 25       | done        |
| [M03](m03-style-system.md)                     | Style System v1                       | Diorama and Storybook presets, blending, outlines, post FX, toy materials, Quality Presets           | M01           | 25       | done        |
| [M04](m04-assets-levels-animation.md)          | Assets, Levels and Animation          | Asset IDs, glTF/textures, Level/Prefab JSON with migrations, skeletal animation                      | M03           | 32       | done        |
| [M05](m05-ui-layer.md)                         | UI Layer                              | HTML/CSS Overlay Slots, bindings, screen stack, Binding Contexts, Glyphs, localization               | M04           | 24       | done        |
| [M06](m06-server-foundations.md)               | Server Foundations                    | Hosting, dev proxy, accounts, SQLite, asset/project storage, Native AOT binaries                     | M05           | 30       | done        |
| [M07](m07-first-game-template.md)              | First Game Template                   | `dotnet new toyart-game` builds and runs against packed engine packages                              | M06           | 8        | done        |
| [M08](m08-editor-v1.md)                        | Editor v1                             | In-place F1 editor: select, gizmos, inspector, Prefabs, undo/redo, save to server                    | M02, M06      | 22       | done        |
| [M09](m09-protocol-and-rooms.md)               | Protocol and Rooms                    | MessagePack protocol, Rooms, replication with ownership, prediction, interpolation                   | M06           | 28       | done        |
| [M10](m10-authority-actions-saves.md)          | Authority, Game Actions and Saves     | Ownership Transfer, delegated simulation, Rule Handlers, Edit Layers, Saves                          | M07, M09      | 19       | done        |
| [M11](m11-procedural-building-blocks.md)       | Procedural Building Blocks            | Cosmetic TS Generators: toy meshes, Kit Pieces, grammars, plants, rocks, scatter                     | M08           | 17       | done        |
| [M12](m12-critical-generators.md)              | Critical Generators                   | Deterministic C# terrain/layout/spawn Generators, cache, delivery, live regeneration                 | M09, M11      | 15       | done        |
| [M13](m13-open-world.md)                       | Open World                            | Streaming rings, Floating Origin, persistent Edit Layers, Interest Management at scale               | M10, M12      | 28       | done        |
| [M14](m14-audio-and-sfx.md)                    | Audio and Procedural SFX              | Mixer, spatial audio, music playback, toy SFX synth, physics-driven sound                            | M02, M05      | 15       | done        |
| [M15](m15-procedural-music.md)                 | Procedural Music                      | Generative sequencer, adaptive layers, music clock, MIDI via toy synth                               | M14           | 5        | done        |
| [M16](m16-gameplay-kit-and-starters.md)        | Gameplay Kit and Starter Games        | Gameplay building blocks, default screens, side-scroller/top-down/Open World starters                | M13, M15      | 20       | done        |
| [M17](m17-distribution-and-operations.md)      | Distribution and Operations           | Lockstep NuGet releases, version check, Docker, HTTPS, backups, admin, deploy guides                 | M09           | 12       | done        |
| [M18](m18-performance-mobile-accessibility.md) | Performance, Mobile and Accessibility | All PERF budgets met, touch controls and mobile `low`, accessibility options                         | M13, M16      | 27       | done        |
| [M19](m19-release-candidate.md)                | 1.0 Release Candidate                 | API docs, how-to recipes, RC soak, 1.0.0 published                                                   | M16, M17, M23 | 2        | planned     |
| [M20](m20-local-coop.md)                       | Local Co-op                           | Two to four Players on one device with one shared Group Camera; drop-in join                         | M05, M10      | 7        | done        |
| [M21](m21-visual-fidelity.md)                  | Visual Fidelity                       | Environment light, haze, Texture Bakes, Grass Field, Toy Figures, `ultra`, four Look Targets         | M18           | 19       | done        |
| [M22](m22-ui-and-showcase-polish.md)           | UI and Showcase Polish                | Design tokens, fonts, icons, a professional editor workspace, Screens v2, showcase starters and demo | M21           | 17       | in progress |
| [M23](m23-performance-hardening.md)            | Performance Hardening                 | Draw calls, mobile Frames, load, generation back in the M18 budgets on the showcase games            | M22, M24      | 5        | planned     |
| [M24](m24-ci-measurement-and-bundle.md)        | CI, Measurement and Bundle            | Engine settle signal, e2e shards under 8 min, fewer browser tests, per-pass draws, 80 kB eager cap   | M21           | 7        | done        |

Total: 456 features (321 Must + 135 Should).

## Dependency graph

An arrow `A --> B` means B needs features completed in A. Edges are derived from the `Depends on` column
of [features.md](../features.md) (transitively reduced), plus M09 --> M12 because Critical Data delivery
and live regeneration need the WebSocket transport, and M24 --> M22 because M22's baselines and
showcase Levels need M24's settle signal, shard check and eager bundle headroom.

```mermaid
flowchart TD
  M00["M00 Foundations"] --> M01["M01 Hello Toy World"]
  M01 --> M02["M02 Physics and Controllers"]
  M01 --> M03["M03 Style System v1"]
  M03 --> M04["M04 Assets, Levels, Animation"]
  M04 --> M05["M05 UI Layer"]
  M05 --> M06["M06 Server Foundations"]
  M06 --> M07["M07 First Game Template"]
  M06 --> M08["M08 Editor v1"]
  M02 --> M08
  M06 --> M09["M09 Protocol and Rooms"]
  M07 --> M10["M10 Authority, Actions, Saves"]
  M09 --> M10
  M08 --> M11["M11 Procedural Building Blocks"]
  M09 --> M12["M12 Critical Generators"]
  M11 --> M12
  M10 --> M13["M13 Open World"]
  M12 --> M13
  M02 --> M14["M14 Audio and SFX"]
  M05 --> M14
  M14 --> M15["M15 Procedural Music"]
  M13 --> M16["M16 Gameplay Kit and Starters"]
  M15 --> M16
  M05 --> M20["M20 Local Co-op"]
  M10 --> M20
  M20 --> M16
  M09 --> M17["M17 Distribution and Operations"]
  M16 --> M18["M18 Performance, Mobile, A11y"]
  M18 --> M21["M21 Visual Fidelity"]
  M21 --> M22["M22 UI and Showcase Polish"]
  M16 --> M19["M19 1.0 Release Candidate"]
  M17 --> M19
  M21 --> M24["M24 CI, Measurement and Bundle"]
  M24 --> M22
  M22 --> M23["M23 Performance Hardening"]
  M24 --> M23
  M23 --> M19
```

**Critical path:** M00 → M01 → M03 → M04 → M05 → M06 → M08 → M11 → M12 → M13 → M16 → M18 → M21 → M24 → M22 → M23 → M19.

**Parallel tracks** (when more than one person or agent is working):

- M02 (physics) alongside M03 (style) after M01.
- M07 (template), M08 (editor) and M09 (protocol) in parallel after M06.
- M14 and M15 (audio) any time after M02 and M05.
- M17 (distribution and operations) any time after M09.
- M20 (local co-op) any time after M10 and before M16; its Group Camera any time.
- M22's engine-tools and Player-facing UI tracks alongside M21; only its showcase track waits for M21.
- M24 needs no showcase content and runs before M22, so M22's baselines and Levels land on a fast CI
  with room in the eager bundle; M23 measures the M22 showcase games and waits for them.

## Changes to the suggested sequence

The initial sequence (foundations, hello world, physics, style, assets, UI, server, editor, multiplayer,
procedural, open world, audio, music, distribution, hardening, RC) was refined as follows:

1. **Minimal game template pulled forward to M07**, right after the server, so the engine is dogfooded
   through real NuGet packages and Client Sync from M08 on. Release work (protocol package, lockstep version
   check, release pipeline, Docker, ops) stays in M17.
2. **Multiplayer split into M09 and M10.** M09 (transport, Rooms, replication, prediction) is already a full
   slice; M10 adds Ownership Transfer, delegated simulation, Game Actions/Rule Handlers and persistence.
3. **Procedural split into M11 (cosmetic, TS) and M12 (critical, C#).** Different runtimes, different risks
   (worker throughput vs cross-platform determinism); each ends in its own demo.
4. **New M16 Gameplay Kit and Starter Games.** The GPK features, default menus/settings screens and the
   template variants need multiplayer, Critical Data and audio, so they come after M13-M15.
5. **Features pulled earlier because of dependencies:**
   - STY-01 (Style Preset data model) into M01: the toon material REN-08 reads its parameters from it.
   - PROC-01 and PROC-12 into M03: the toy material library STY-08 needs procedural detail to read as toy art.
   - WLD-08 and WLD-12 into M04: Levels are single Chunks from day one, so Open Worlds reuse one code path.
   - WLD-13 and NET-11 into M10: delegated simulation (NET-25) picks Owners by proximity.
   - NET-02 and DEV-19 into M00: the scaffold already ships the schema DSL, codegen and CI check.
6. **Saves (WLD-06) in M10, not in server foundations:** Game World persistence (SRV-12) is built on Edit
   Layers (PROC-27), and single-player runs as a one-Player Room (SRV-29, M09).
7. **Settings and default screens (UI-15, UI-04) in M16:** settings need audio buses (AUD-02, M14).
8. **New M20 Local Co-op (added after M05).** Several Players on one device share one Group Camera,
   as in party games and platformers. True split-screen (a viewport per Player) is not planned: it
   would cost roughly twice as much (a camera, HUD, audio listener and streaming focus per view) for
   fewer Games. M20 is numbered last but finishes before M16, so the starter Games build on it.
9. **New M21 Visual Fidelity and M22 UI and Showcase Polish (added after M18), before M19.** The
   engine worked but did not yet look finished: scenes lacked environment light, haze, baked surface
   detail and density; the starters and the demo were built from boxes; the engine tools had three
   styles and no icons or bundled fonts. Art and UI changes invalidate baselines and change public
   APIs (Style Presets, tokens, Screens), so they land before the release candidate freezes them.
   Rendering (GPU budgets) and UI (usability) carry different risks, so they are two milestones;
   the showcase games need both and close M22.
10. **New M23 Performance Hardening (added during M21), between M22 and M19.** M21's real-GPU
    measurements met its budgets partly by raising caps (eager growth 90 kB, Mesh Detail 5 ms) and
    left structural misses: 336 draw calls on the glade at `high` against 300, no headroom at
    30 fps in the mobile proxy, and Look Target opens of minutes on SwiftShader. The fixes change
    renderer internals and synchronous public APIs, so they land before the release candidate
    freezes them, measured on the M22 showcase games, the heaviest content the engine ships.
11. **New M24 CI, Measurement and Bundle (split from M23 after M21), before M22.** M23's CI time,
    per-pass draw report and eager bundle moves need no showcase content, and M22 would pay for
    their absence: M21 needed about a dozen CI rounds, the first `main` run after it failed a heap
    check whose reference was taken while bakes were still running, and the eager bundle had no
    room left for M22's tokens, fonts and Screens. M24 adds an engine settle signal, headless
    network tests, path-selected e2e shards and a nightly timing history (the ADR 0130 follow-ups),
    so M22 starts on fast, trustworthy CI.

## Traceability

Every Must and Should feature ID in [features.md](../features.md) is assigned to exactly one milestone,
listed in the "Feature IDs" column of that milestone's Scope table. Check it with (empty output = OK):

```sh
diff <(grep -E '^\| [A-Z0-9]+-[0-9]+ ' docs/features.md | awk -F'|' '$5 ~ /Must|Should/ {gsub(/ /,"",$2); print $2}' | sort) \
     <(grep -h '^| ' docs/roadmap/m*.md | awk -F'|' '{print $3}' | grep -oE '[A-Z0-9]+-[0-9]{2}' | sort)
```

When a feature is added to `features.md`, assign it to a milestone in the same change. When a feature moves,
move its ID between Scope tables and update both `Features` counts.

**Intentionally unscheduled** (done when cheap, or after v1):

| Priority | Feature IDs                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| Could    | CORE-19, REN-30, STY-12, PHY-19, INP-14, ANI-07, ANI-11, ANI-12, GPK-09, GPK-10, NET-22, EDT-20, QA-13, SEC-15 |
| Later    | PHY-22, AUD-14, ANI-14, EDT-23                                                                                 |

A Could feature may be picked up inside any milestone whose dependencies it shares, if it does not
delay that milestone's exit criteria; record it in that milestone's Scope when you do.

## Later (after 1.0)

Not planned for v1, tracked in [features.md](../features.md#out-of-scope--later):

- Static export: a Game without a server, including offline play (also for the installable web app, CORE-19).
- Sharding or clustering an Open World across processes or machines.
- Fully server-authoritative simulation (server-side physics and rollback), server-side NPC simulation.
- OAuth and external identity providers behind the existing auth provider interface.
- Real-time collaborative editing (EDT-23) and a touch-optimized editor.
- WebTransport as an alternative transport; voice chat, skill matchmaking, leaderboards, achievements.
- Audio occlusion (AUD-14), toy ragdolls (PHY-22), root motion (ANI-14), right-to-left localization.
- Mod support and user scripting beyond the shipped editor; visual scripting.
- Native or console clients; publishing engine packages to npm or JSR.

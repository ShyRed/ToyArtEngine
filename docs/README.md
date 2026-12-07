# ToyArtEngine documentation

Start with the [vision](vision.md), then the [architecture overview](architecture/overview.md).
Vocabulary used everywhere: [CONTEXT.md](../CONTEXT.md). Conventions and commands: [AGENTS.md](../AGENTS.md).

## Product

| Document                                         | Contents                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [vision.md](vision.md)                           | Goals, non-goals, target users (human Game Developers and AI agents)                                                                                                                                                                                                                                            |
| [features.md](features.md)                       | Complete feature overview with stable feature IDs (e.g. `PHY-10`)                                                                                                                                                                                                                                               |
| [demo-game.md](demo-game.md)                     | The demo game (`apps/demo/`): concept, scope, one slice per milestone                                                                                                                                                                                                                                           |
| [editor.md](editor.md)                           | User guide of the in-game editor (F1): keys, panels, saving, Extensions                                                                                                                                                                                                                                         |
| [multiplayer.md](multiplayer.md)                 | Guide to Rooms and multiplayer: options, replicated Components, ownership, Networked Entities, Interest Management, Saves, Level changes, invite links, diagnostics                                                                                                                                             |
| [critical-generators.md](critical-generators.md) | Guide to Critical Generators (C#, determinism, Golden Hashes), Level Recipes, Critical Data on the client and live editing                                                                                                                                                                                      |
| [open-worlds.md](open-worlds.md)                 | Guide to Open Worlds: `settings.openWorld`, Streaming Rings, building and sculpting, permissions, Generator upgrades, large coordinates, water                                                                                                                                                                  |
| [audio.md](audio.md)                             | Guide to audio: playing sounds, Sound References, importing audio, Buses, Ducking and Mix Snapshots, spatial sound, music tracks, SFX Presets and the console tweak, zones, impacts, captions and accessibility settings                                                                                        |
| [music.md](music.md)                             | Guide to music: Music Scores, layers and Intensity, sections, the Music Clock, `musicTime` and beat events, procedural Music Styles and areas, Toy Instruments, MIDI and the General MIDI mapping, Music Zones, stems, the console                                                                              |
| [local-coop.md](local-coop.md)                   | Guide to local co-op: enabling it, devices and joining, keyboard halves, Device Loss, Menu Owners, the Group Camera and its Keep-in-Frame Rules, spawns and respawn, HUD panels, Player Colours, arrows, rumble, recordings, Guest Seats online                                                                 |
| [accessibility.md](accessibility.md)             | Guide to accessibility: the settings and their effects, Signal Slots and their non-colour cues, Colour Vision Modes, Text Scale and reflow, High Contrast, Assists, touch controls                                                                                                                              |
| [game-protocol.md](game-protocol.md)             | Guide to a Game's own protocol: `protocol/schema.ts`, codegen, Game Actions and C# Rule Handlers, errors, data tables, Entity messages, inventory                                                                                                                                                               |
| [gameplay-kit.md](gameplay-kit.md)               | Guide to the Gameplay Kit: Interactables, Collectibles, Checkpoints, Signals, Flags, health and Hit-Stop, NPCs, pathfinding, Spawners, platformer enemies, Dialogue, Build Mode, World Transformation Events, Decals, Default Screens; offline and online rules, replacing a piece, Starter Templates, Examples |
| [deploy/README.md](deploy/README.md)             | Deployment guides: the production checklist, a single binary with `systemd`, Docker, a LAN, Backups and restore, operations (admin API, metrics, Audit Log, Project Archives)                                                                                                                                   |
| [upgrading/README.md](upgrading/README.md)       | Upgrading a Game to a new engine version: versioning policy, upgrade steps, one Upgrade Page per breaking Release                                                                                                                                                                                               |
| [game-testing.md](game-testing.md)               | Guide to testing a Game: `createTestWorld` (input injection, Tick stepping, event capture), `RoomFixture` for Rule Handlers, the template tests                                                                                                                                                                 |
| [performance.md](performance.md)                 | Performance budgets, reference hardware, profiling, `probe:fps`, benchmarks, the soak and the manual release checklist                                                                                                                                                                                          |

## Architecture

| Document                                                           | Contents                                                                                                                                                                                                                |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [architecture/overview.md](architecture/overview.md)               | Client packages, server modules, data flow and authority (diagrams)                                                                                                                                                     |
| [adr/README.md](adr/README.md)                                     | Index of architecture decision records (`adr/NNNN-<slug>.md`)                                                                                                                                                           |
| [architecture/m01-runtime-api.md](architecture/m01-runtime-api.md) | Binding API contract of the M01 runtime (ECS, loop, style, input, render, engine)                                                                                                                                       |
| [architecture/m02-runtime-api.md](architecture/m02-runtime-api.md) | Binding API contract of M02 (physics, Character Controllers, camera rigs, input feel, replay)                                                                                                                           |
| [architecture/m03-runtime-api.md](architecture/m03-runtime-api.md) | Binding API contract of M03 (Style Vector, blends, toy materials, outlines, post, Quality Presets, visual regression)                                                                                                   |
| [architecture/m04-runtime-api.md](architecture/m04-runtime-api.md) | Binding API contract of M04 (Data Documents, Asset registry and import, Levels, Prefabs, Chunk Keys, skeletal animation)                                                                                                |
| [architecture/m05-runtime-api.md](architecture/m05-runtime-api.md) | Binding API contract of M05 (Overlay, Bound Values, Screens, Binding Contexts, rebinding, Glyphs, String Tables, settings)                                                                                              |
| [architecture/m06-runtime-api.md](architecture/m06-runtime-api.md) | Binding API contract of M06 (hosting, dev proxy, Accounts and tokens, SQLite storage, Project Documents, Asset uploads, security headers, `@toyart/net`)                                                                |
| [architecture/m07-runtime-api.md](architecture/m07-runtime-api.md) | Binding API contract of M07 (the Game template, Client build targets, Client Sync and Managed Imports, doctor, `toyartVite`, template smoke test)                                                                       |
| [architecture/m08-runtime-api.md](architecture/m08-runtime-api.md) | Binding API contract of M08 (the in-game editor: Edit State, Test Runs, commands, picking, Gizmos, View Override, inspector, saving, Level format v3)                                                                   |
| [architecture/m09-runtime-api.md](architecture/m09-runtime-api.md) | Binding API contract of M09 (protocol DSL and codecs, WebSocket handshake and resume, Rooms, single-player, Entity store, replication, `game.room`, network diagnostics)                                                |
| [architecture/m10-runtime-api.md](architecture/m10-runtime-api.md) | Binding API contract of M10 (Game protocols and codegen, Rule Handlers, ownership, delegated simulation, Interest Management, persistence, Edit Layers, shutdown, Level flow, invite links)                             |
| [architecture/m11-runtime-api.md](architecture/m11-runtime-api.md) | Binding API contract of M11 (Generators, meshes, Recipes and Generator Presets, seeds, Generation Pool, Kit Pieces and Kit Grid, rendering, editor, preview and bake)                                                   |
| [architecture/m12-runtime-api.md](architecture/m12-runtime-api.md) | Binding API contract of M12 (Critical Generators in C#, Level Recipes, the Critical Data cache and protocol, client dressing and colliders, Live Preview)                                                               |
| [architecture/m13-runtime-api.md](architecture/m13-runtime-api.md) | Binding API contract of M13 (Open Worlds: Level format v5, Streaming Rings, Floating Origin, Chunk requests, Edit Layer ops, compaction, Generator pins, bandwidth, water, LOD)                                         |
| [architecture/m14-runtime-api.md](architecture/m14-runtime-api.md) | Binding API contract of M14 (audio lifecycle, mixer, voices, spatial sound, music tracks, SFX Presets and the synth, zones, impacts, captions)                                                                          |
| [architecture/m15-runtime-api.md](architecture/m15-runtime-api.md) | Binding API contract of M15 (Music Scores, the Music Clock and Beat Events, adaptive layers, Toy Instruments, the sequencer, MIDI, Music Zones)                                                                         |
| [architecture/m16-runtime-api.md](architecture/m16-runtime-api.md) | Binding API contract of M16 (the Gameplay Kit, Flags, Walkable Data and pathfinding, Dialogue, Build Mode, World Transformations, Decals, Default Screens, protocol v6, the Game test kit, Starter Templates, Examples) |
| [architecture/m17-runtime-api.md](architecture/m17-runtime-api.md) | Binding API contract of M17 (engine version check, Server Notices, hosting, admin API, Audit Log, Backups, Project Archives, releases, Docker)                                                                          |
| [architecture/m20-runtime-api.md](architecture/m20-runtime-api.md) | Binding API contract of M20 (Local Players, joins and Device Loss, Menu Owners, per-Player haptics, Input Recordings v2, the Group Camera, slot spawns, HUD panels, Guest Seats)                                        |
| [errors.md](errors.md)                                             | Every `TAE` error code with level and where it is raised                                                                                                                                                                |

## Art style

The visual and audio style spec. Describe looks with these documents' terms and numbers.

| Document                                                     | Contents                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------- |
| [art-style/README.md](art-style/README.md)                   | Overview: one style system, two presets                    |
| [art-style/principles.md](art-style/principles.md)           | Shared principles: shapes, color, light, materials, motion |
| [art-style/style-system.md](art-style/style-system.md)       | The `StylePreset` data model and its parameters            |
| [art-style/diorama.md](art-style/diorama.md)                 | "Diorama" preset (top-down / three-quarter toy world)      |
| [art-style/storybook.md](art-style/storybook.md)             | "Storybook" preset (side-scrolling platformer)             |
| [art-style/audio-style.md](art-style/audio-style.md)         | Sound effects and music feel                               |
| [art-style/asset-authoring.md](art-style/asset-authoring.md) | Rules for imported and procedural assets                   |

## Planning

| Document                               | Contents                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| [roadmap/README.md](roadmap/README.md) | Milestones, dependency graph, status table; one `roadmap/mNN-<slug>.md` per milestone |

## Code-level docs

Each package and project has its own `README.md`: `packages/<name>/README.md`,
`server/src/<Project>/README.md`, `server/hosts/ToyArtEngine.DevHost/README.md`,
`templates/README.md`.

# M16 Gameplay Kit and Starter Games

**Status:** done · **Depends on:** [M13](m13-open-world.md), [M15](m15-procedural-music.md), [M20](m20-local-coop.md) · **Features:** 20 · [Roadmap](README.md)

## Delivered

The Gameplay Kit is the opt-in entry `@toyart/engine/kit`: `createKitPlugin` installs
Interactables with Glyph prompts, Collectibles with a magnet, Checkpoints and a respawner with a
screen fade, Signals (switches, pressure plates, timers, gates, movers), health with
`applyDamage` and hit-stop, NPC brains with steering and `pathTo`, Spawners with Waves, patrol,
stomp and contact-damage enemies, Dialogue, Build Mode, World Transformations and Decals, plus
world and Player Flags and an item tally. Offline the kit applies its own rules; online the
server decides through the built-in Game Actions `PickUp`, `ChooseDialogue`, `BuildPlace`,
`BuildRemove` and `Defeat` (protocol v6), tracks Flags (SQLite migration `0006_flags.sql`),
spawns transient delegated Entities for Spawners, checks build range, permissions and cost, and
starts World Transformations on the server clock for every member in one Tick. The Critical
Generator `walkable@1` (Critical Data tag 203) gives every Chunk a 0.5 m Walkable grid, and
`findPath` in `@toyart/world` runs A* over a Nav Map of them on the client that simulates the
NPC. `@toyart/engine/screens` adds default main, pause, settings (graphics, audio, controls,
accessibility, language; settings v3 with `graphics.resolutionScale`), Room browser and account
Screens on four new `@toyart/ui` controls. Games test with `createTestWorld` from
`@toyart/engine/testing` and `RoomFixture` from the new NuGet package `ToyArtEngine.Testing`.
`dotnet new toyart-sidescroller`, `toyart-topdown` and `toyart-openworld` are overlays on the
base template, each with its own TS and C# tests; `apps/examples/` holds 14 kit Examples under
300 lines. Guides: [gameplay-kit.md](../gameplay-kit.md) and [game-testing.md](../game-testing.md);
the binding contract with every deviation is [m16-runtime-api.md](../architecture/m16-runtime-api.md),
its exit criteria map to tests in §23.1, and ADRs 0103–0108 record the decisions.

## Goal

Reusable gameplay building blocks (interactables, pickups, checkpoints, health, NPCs, dialogue, spawners,
player building) and three playable starter templates, one per game shape: side-scroller, top-down and
Open World. Default menus and settings screens make each starter feel like a finished small game.

## Why now

The kit combines nearly everything before it: physics, UI, Game Actions, Critical Data (navigation,
proxies), Edit Layers and audio. Building the starters proves the engine end to end and gives Game
Developers and AI agents a working example for every Perspective before the release candidate.

## Scope

| Area              | Feature IDs                                     | Notes                                                                                                                    |
| ----------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Interaction       | GPK-01, GPK-02, GPK-03, GPK-04, GPK-12          | Interactables with Glyph prompts, pickups (server-confirmed), checkpoints, logic wiring, server-validated item pickup    |
| Combat and NPCs   | GPK-05, GPK-06, GPK-13, GPK-14, PROC-23, WLD-16 | Health and hit-stop (60 ms), NPC state machines/steering, spawners, platformer enemy helpers, walkable data, pathfinding |
| Story and world   | GPK-07, GPK-11, STY-06, REN-16                  | Dialogue graphs, player building mode, World Transformation Events, decals                                               |
| Screens           | UI-04, UI-15                                    | Default main/pause/settings/Room browser/login screens; graphics, audio, controls, accessibility, language settings      |
| Starters and docs | DIST-06, DEV-05, QA-16                          | `toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`; examples under 300 lines; Game test kit                     |

## Deliverables

- Gameplay kit Components, Behaviors and Rule Handlers (`packages/engine` + `ToyArtEngine.Server`).
- Three template variants under `templates/content/`, each with its own tests using QA-16 helpers.
- Small per-feature examples (folder under `apps/` fixed here), each under 300 lines.

## Exit criteria

- CI generates each variant (`dotnet new toyart-sidescroller|toyart-topdown|toyart-openworld`), builds it,
  runs its own TS (`createTestWorld()`) and C# (`RoomFixture`) tests and passes the QA-15 boot check.
- Side-scroller starter: 3 short Levels with patrol/stomp enemies, checkpoints and collectibles; with two
  Players, enemies are simulated by the delegated Owner and hand over on disconnect.
- Top-down starter: an NPC finds a path across the Level using Critical walkable data; a dialogue with a
  choice changes a server-tracked flag; picking up an item is validated by the server (range, existence).
- Open World starter: Players build with Kit Pieces under SEC-18 permissions; a World Transformation Event
  changes Preset Blend, music layers and VFX for all clients within one server tick.
- Every setting on the default settings screen applies immediately and persists per device and Account.

## Demo

Three short play sessions, one per starter, with two Players each; then change a setting on the default
settings screen and watch it apply across all three.

## Feature status

From the [M16 runtime API contract](../architecture/m16-runtime-api.md), confirmed against the
code and tests on the milestone branch (deviations are Implementation notes in the contract).
Deferred parts follow contract §24.

| Feature | Status                                                                                                                                                                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GPK-01  | Implemented (`interactable`, the `interactionFocus` Resource, Glyph prompts per Local Player; `interaction_test.ts`, `interaction_alloc_test.ts`)                                            |
| GPK-02  | Implemented (`collectible` with magnet and `respawnS`, optimistic online pickup with rollback; `pickups_test.ts`, `magnet_alloc_test.ts`)                                                    |
| GPK-03  | Implemented (`checkpoint`, `respawner`, the `screenFade` Resource, falls below `killY`; `checkpoints_test.ts`, `fall_out_test.ts`)                                                           |
| GPK-04  | Implemented (the `signals` Resource, switches, pressure plates, timers, gates and movers; `signals_test.ts`, `signals_alloc_test.ts`)                                                        |
| GPK-05  | Implemented (`health`, `applyDamage`, the Entity message `Damage` validated by the Owner, hit-stop; `apply_damage_test.ts`, `hit_stop_test.ts`)                                              |
| GPK-06  | Implemented (`npcBrain` state machines, seek, flee, arrive, wander, `pathTo`; `npc_brain_test.ts`, `steering_test.ts`); behavior trees deferred                                              |
| GPK-07  | Implemented (`dialogue` Data Documents, speech bubbles, the `engine.kit.dialogue` Screen, `ChooseDialogue` with node and choice conditions; `dialogue_test.ts`, `KitActionTests.cs`)         |
| GPK-11  | Implemented (`createBuildMode` with ghost, snapping and palette, `BuildPlace`/`BuildRemove` with range, permissions and cost; `build_mode_test.ts`, `BuildActionTests.cs`)                   |
| GPK-12  | Implemented (`PickUp` checks existence, range plus 1.5 m and inventory space, then despawns and grants atomically; `KitActionTests.cs`, `pickups_test.ts`)                                   |
| GPK-13  | Implemented (`spawner` with points, areas, `maxAlive`, `total` and Waves; one schedule shared by TS and C# through `spawn-schedule.json`; `spawner_system_test.ts`, `ServerSpawnerTests.cs`) |
| GPK-14  | Implemented (`patrol` with ledge and wall turns, `stompable`, `contactDamage`, `Defeat` online; `enemies_test.ts`, `patrol_alloc_test.ts`)                                                   |
| PROC-23 | Implemented (`walkable@1`, Golden Hashes, `ICriticalWorld.TryGetWalkable`; `WalkableGeneratorTests.cs`, `critical_walkable_decode_test.ts`)                                                  |
| WLD-16  | Implemented (`findPath` over a Nav Map, 8 neighbours, node cap, string pulling; `find_path_test.ts`, `nav_map_test.ts`, `nav_map_resource_test.ts`); flow fields deferred                    |
| STY-06  | Implemented (`worldTransformation` documents, the stage player, server-clock start, late join to the final state; `transformation_player_test.ts`, `TransformationTests.cs`)                 |
| REN-16  | Implemented (`decal`, `spawnDecal`, the lazy surface-conforming renderer, caps 32/64/128 with fades; `decal_renderer_test.ts`, `decal_lifecycle_test.ts`, `spawn_decal_test.ts`)             |
| UI-04   | Implemented (`installDefaultScreens`: main, pause, settings, Room browser, account; `default_screens_test.ts`, `room_browser_test.ts`, `account_screen_test.ts`)                             |
| UI-15   | Implemented (five settings tabs that apply on change and persist per device and Account, settings v3; `settings_screen_test.ts`, `resolution_scale_test.ts`)                                 |
| DIST-06 | Implemented (three overlay starters, `overlay_test.ts`, `template:smoke --template`, a CI matrix of four templates)                                                                          |
| DEV-05  | Implemented (`apps/examples/` with 14 Examples, `size_test.ts`, `examples.e2e.ts` in its own CI shard)                                                                                       |
| QA-16   | Implemented (`createTestWorld`, `RoomFixture` and `FixturePlayer` in `ToyArtEngine.Testing`; `create_test_world_test.ts`, `RoomFixtureTests.cs`, tests in every template)                    |

## Dependencies

M13 (Open World, Edit Layers), M15 (adaptive music for STY-06), M12 (walkable data, proxies), M10 (Game
Actions), M07 (template infrastructure).

## Verification record

Local runs at the final state after review fixes (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright Chromium with SwiftShader).

| Command                                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOYART_E2E=1 deno task verify`                | TypeScript part: format check, lint, check, 5,327 TS tests, `test:alloc` (58 gates), `codegen:check`, assets checks, `procgen:preview --all`, build, `check:bundle`, and all 33 e2e files (`examples.e2e.ts` included). C# format check, build and 1,433 tests: passed                                                                                                                                                                                              |
| `deno task check:bundle`                       | Pass: eager chunks +78.7 kB (sandbox) and +76.4 kB (demo) gzip since M05, under the 80 kB cap raised in M16                                                                                                                                                                                                                                                                                                                                                         |
| `dotnet pack -c Release -o artifacts/packages` | Passed (five packages, `ToyArtEngine.Testing` included)                                                                                                                                                                                                                                                                                                                                                                                                             |
| `deno task template:smoke --mode run`          | Passed for all four templates: `toyart-game` 111 s, `toyart-sidescroller` 48 s, `toyart-topdown` 47 s, `toyart-openworld` 50 s (each runs the template's own C# and TS tests)                                                                                                                                                                                                                                                                                       |
| Browser check                                  | Sandbox through `deno task dev` (Room joined), demo through `deno task dev:demo` (main menu, Play) and the Examples app through `deno task dev:examples` (the dialogue Example: prompt, choice Screen, the choice sets the Flag and lights the lantern). No console errors. The check found two problems, both fixed: the interaction prompt covered the speech bubble during a dialogue, and hovering a choice button showed scrollbars on Screens without a panel |
| `deno task template:smoke --mode aot`          | Not run locally (no Visual Studio C++ tools); left to the CI `template-aot` job                                                                                                                                                                                                                                                                                                                                                                                     |

The exit criteria map to their tests in §23.1 of the
[M16 runtime API contract](../architecture/m16-runtime-api.md).

## Open issues

- Nobody has played the starters with two people: the two-Player exit criteria (enemy handover,
  Flags reaching a second Player, transformations in one Tick, builds under permissions) are
  covered by `RoomFixture` tests in each starter and by the engine's C# tests, not by people.
- The eager chunks grew to +78.7 kB gzip since M05 and the cap went from 76 kB to 80 kB, with
  the reason in `apps/sandbox/check_production_bundle.ts` (mostly the protocol v6 codecs). The
  kit, Screens, test kit, decal renderer and engine strings are opt-in or lazy. The next milestone
  that adds startup code needs another lazy split first.
- CI: the `deno` job would have taken about 10.5 min, so its unit tests run in a new
  `unit-tests` job and the template clients in `template-clients`; the `template` job is a matrix
  of four. Watch `unit-tests` against the 10-minute limit.
- Games that use the kit must augment `ComponentTypes`, `ResourceTypes` and `EventTypes` on
  `"@toyart/core"`; augmenting `"@toyart/engine"` makes TypeScript drop the kit's augmentations.
  The templates and guides say so; the demo and sandbox (no kit) still augment `"@toyart/engine"`.
- Changing `mesh.color` at runtime (the dialogue Example's lantern) logs TAE2013 once: the new
  material makes the shadow pass node-build again (M03 behaviour, not new in M16).
- TAE9036 (a kit Component missing from `multiplayer.replicate`) is defined but not raised; the
  contract wording would warn wrongly for the starters (Implementation note in §3.1).
- Follow-ups noted by the starters: an engine option for portals that follow the Room's Level
  (`levelPortal`), and a `createTestWorld` seam for Critical Data, so the top-down NPC test no
  longer needs its Walkable snapshot (`garden_walkable.json`, checked against the server by
  `GardenWalkableTests`; §20.2 notes).
- Deferred per contract §24: behavior trees, flow fields, physics-baked Walkable grids, PROC-30
  loot pickup, offline Saves of kit progress, material swaps and reversal in transformations,
  per-Local-Player settings, touch layout of the settings Screen, Native AOT publish of the
  starters in CI.

## Risks / open questions

- Keep each kit feature small and replaceable; Games must be able to ignore the kit entirely.
- Three templates triple maintenance: share code through the engine, keep templates thin.
- Crafting/trading (GPK-09) and quests (GPK-10) are Could features and stay unscheduled.

## Related ADRs

[0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md), [0008](../adr/0008-distributed-authority-multiplayer.md),
[0014](../adr/0014-nuget-only-distribution.md), [0012](../adr/0012-html-css-ui-with-preact-editor.md),
[0103](../adr/0103-gameplay-kit-is-an-opt-in-engine-entry.md), [0104](../adr/0104-flags-are-server-tracked-integers.md),
[0105](../adr/0105-walkable-data-is-critical-and-pathfinding-runs-on-clients.md),
[0106](../adr/0106-starter-templates-are-overlays-on-the-base-template.md),
[0107](../adr/0107-game-test-kit-in-a-fifth-lockstep-package.md),
[0108](../adr/0108-world-transformations-start-on-the-server-clock.md)

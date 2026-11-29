# M16 Gameplay Kit and Starter Games

**Status:** planned · **Depends on:** [M13](m13-open-world.md), [M15](m15-procedural-music.md), [M20](m20-local-coop.md) · **Features:** 20 · [Roadmap](README.md)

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

## Dependencies

M13 (Open World, Edit Layers), M15 (adaptive music for STY-06), M12 (walkable data, proxies), M10 (Game
Actions), M07 (template infrastructure).

## Risks / open questions

- Keep each kit feature small and replaceable; Games must be able to ignore the kit entirely.
- Three templates triple maintenance: share code through the engine, keep templates thin.
- Crafting/trading (GPK-09) and quests (GPK-10) are Could features and stay unscheduled.

## Related ADRs

[0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md), [0008](../adr/0008-distributed-authority-multiplayer.md),
[0014](../adr/0014-nuget-only-distribution.md), [0012](../adr/0012-html-css-ui-with-preact-editor.md)

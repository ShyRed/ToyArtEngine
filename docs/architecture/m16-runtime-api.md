# M16 runtime API contract

- Status: accepted for implementation; **binding for M16** (milestone [M16 Gameplay Kit and Starter Games](../roadmap/m16-gameplay-kit-and-starters.md)). Where it disagrees with the M01–M15 and M20 contracts, this document wins.
- Date: 2026-12-06
- Toolchain: unchanged (Deno 2.9.5, .NET SDK 11.0.100). New NuGet references for Game test projects
  only (`xunit.v3`, `Microsoft.NET.Test.Sdk`, `xunit.runner.visualstudio`, already pinned for the
  engine's own tests); no new npm package.

Several engineers implement M16 against this document **in parallel**. It fixes the gameplay kit
(interactables, collectibles and the server-validated pickup, checkpoints and respawn, Signals and
logic wiring, health and damage, NPC state machines and steering, walkable data and pathfinding,
Spawners, platformer enemies, dialogue and Flags, Build Mode, World Transformation Events), decals,
the default Screens and settings Screens, protocol v6 and its server side, the Game test kit
(`createTestWorld()` and `RoomFixture`), the three starter templates, the examples app, error codes
and test locations. The earlier contracts stay binding for everything this document does not
change. Terms follow [CONTEXT.md](../../CONTEXT.md); the terms M16 adds are listed in §23.3.

Approach in one paragraph: **an opt-in kit of small Behaviors, local when offline, validated by the
server when online.** Every kit feature is a Component plus Systems in the new
`@toyart/engine/kit` entry; a Game that does not import it pays nothing and can replace any piece
(ADR 0103). Kit code simulates an Entity only where this client may (offline, or online when the
Entity is owned here: the delegated Owner of an NPC, the Player's own Character). Rules that must
resist cheating go through built-in Game Actions answered by engine Rule Handlers: picking up an
item, choosing a dialogue answer (which writes server-tracked **Flags**, ADR 0104), defeating a
spawned enemy, building. NPCs find paths with client-side A* over **Walkable Data**, a new Critical
Generator output (ADR 0105). A World Transformation Event starts on the server clock for every
member in the same Tick, and late joiners skip to its end state (ADR 0108). The three starters are
overlays on the base template (ADR 0106) and test themselves with the new Game test kit, whose C#
half ships as a fifth lockstep NuGet package (ADR 0107).

How to read the signatures: same rules as M01–M20 (code blocks are the public contract; MUST and
"fails with TAEnnnn" are binding and tested; **TUNED** numbers live in one named constant).

## Contents

0. Decisions at a glance
1. Invariants
2. Entries, layering, bundle and file layout
3. Kit foundations: the kit Plugin, ownership rule, events, Flags and items on the client
4. Interactables (GPK-01)
5. Collectibles and the server-validated pickup (GPK-02, GPK-12)
6. Checkpoints, respawn and the screen fade (GPK-03)
7. Signals and logic wiring (GPK-04)
8. Health, damage and hit-stop (GPK-05)
9. NPC state machines and steering (GPK-06)
10. Walkable Data and pathfinding (PROC-23, WLD-16)
11. Spawners (GPK-13)
12. Platformer enemy helpers (GPK-14)
13. Dialogue (GPK-07)
14. Build Mode (GPK-11)
15. World Transformation Events (STY-06)
16. Decals (REN-16)
17. Default Screens and settings Screens (UI-04, UI-15)
18. Protocol v6 and the server
19. The Game test kit (QA-16)
20. Starter templates (DIST-06)
21. Examples (DEV-05)
22. Errors
23. Tests, exit criteria, streams, ADRs, docs
24. Deferred

---

## 0. Decisions at a glance

| Question                | Decision                                                                                                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where the kit lives     | `@toyart/engine/kit` (`packages/engine/kit.ts`, code in `packages/engine/src/kit/`), opt-in: `createKitPlugin(options)` in a Project's `plugins`. Nothing eager imports it (ADR 0103)                                      |
| Replaceability          | Each feature is its own Plugin (`kitPlugins.interaction`, ...); `createKitPlugin({ features })` picks a subset; every Component is plain data a Game's own System may drive instead                                        |
| Who simulates           | `kitSimulatesHere(world, entity)`: true offline, or online when `ownershipOf` is `local`, or `none` for non-networked Entities. Kit Systems skip the rest                                                                  |
| Offline vs online rules | Offline the client applies the rule itself (counts, Flags, spawns, defeats). Online the same rule is a built-in Game Action or a server built-in; the client gives optimistic feedback and rolls back on rejection         |
| Pickup                  | Online, a `collectible` on a networked Entity is picked up with built-in `PickUp` (tag 114): exists, within `collectRadius` + 1.5 m, inventory space, then despawn and grant atomically. Item and count come from content  |
| Flags                   | Server-tracked int32 values, scope `world` (per Game World, persisted with it) or `player` (in the Player Save). Synced by `FlagsChanged` (tag 152). Written by dialogue effects, transformations and Rule Handlers        |
| Signals                 | Named booleans per Level (`signals` Resource), driven by `signalSwitch`, `pressurePlate`, `signalTimer`, `signalGate`; read by `signalMover` (doors, lifts). Online, a switch's state replicates through its Owner         |
| Health and damage       | `health` Component; `applyDamage(world, target, hit)` applies locally or sends the engine Entity message `Damage` (tag 160) to the Owner (NET-26). Invulnerability window, knockback, `died`                               |
| Hit-stop                | 60 ms (TUNED). Offline: `time.hold("kit.hitStop")` for real time. Online (Ticks cannot be held): presentation only, `squash(impact)` and camera trauma, no freeze                                                          |
| NPCs                    | `npcBrain`: a state machine as data (states with a steering mode and target, transitions with conditions). Steering writes `characterIntent.move`. Behavior trees are deferred (§24)                                       |
| Walkable Data           | Critical Generator `walkable@1` (C#), data tag 203: a 0.5 m grid per Chunk from terrain slope, layout cells and placement proxies (ADR 0105)                                                                               |
| Pathfinding             | Pure TS in `@toyart/world` (`findPath` over a `NavMap` of Chunk grids): 8-neighbour A*, node cap 4096 (TUNED), string-pulling smoothing. The kit fills the `navMap` Resource from `game.critical`                          |
| Spawners                | `spawner` Component: points or an area, `maxAlive`, `total`, `respawnS`, waves. Offline the kit spawns Prefabs; online the server spawns transient networked Entities with delegated simulation                            |
| Defeats online          | The enemy's Owner sets `health.current` 0 (replicated), then calls built-in `Defeat` (tag 118); the server despawns it and frees the Spawner slot                                                                          |
| Dialogue                | `dialogue` Data Documents (Asset type `dialogue`): nodes, choices, conditions on Flags, effects on Flags, String Table keys. Lines without choices show as speech bubbles; choices open the Screen `engine.kit.dialogue`   |
| Dialogue online         | A choice with effects or conditions calls built-in `ChooseDialogue` (tag 115); the server re-reads the document, checks node, choice, conditions and range, applies effects, answers the next node                         |
| Build Mode              | Client Build Mode (ghost, snap, rotate, palette) over the existing `EditKitPiece`/`EditTerrain` (SEC-18) plus `BuildPlace`/`BuildRemove` (tags 116, 117) for Prefabs the Game registered as buildable, with cost and range |
| World Transformations   | `worldTransformation` Data Documents: timed stages of style, music, SFX, particles, Signals and Component patches. Online: `IGameRoom.Transformations.Start(id)` → `WorldTransformationStarted` (tag 153), same Tick       |
| Decals                  | `decal` Component (visual), `spawnDecal()`; meshes conforming to the surface built once, toon-lit, cap per Quality (32/64/128, TUNED), oldest fades first; renderer code behind `import()`                                 |
| Default Screens         | `@toyart/engine/screens`: main menu, pause, settings, Room browser, account Screens, `installDefaultScreens(game, options)`; any of them replaceable by a Game Screen of the same name                                     |
| Settings                | Settings v3 adds `graphics.resolutionScale` (0.5–1, step 0.05); the settings Screen writes `game.settings.update` on every change (no Apply button); storage and Account sync are M05/M06 as is                            |
| Test kit                | TS: `createTestWorld()` in `@toyart/engine/testing` (headless Game, input injection, Tick stepping, event capture). C#: `RoomFixture` in the new NuGet package `ToyArtEngine.Testing` (ADR 0107)                           |
| Starters                | `toyart-sidescroller`, `toyart-topdown`, `toyart-openworld` under `templates/content/`, each an overlay of the base template's Game-specific folders; packed by MSBuild; one CI `template` job per short name (ADR 0106)   |
| Examples                | `apps/examples/` (Vite, port 5175, `deno task dev:examples`): one example per kit feature, each one file under 300 lines with a headless test; one e2e shard `examples`                                                    |
| Protocol                | Engine protocol v6: actions 114–118, events 152–155, Entity message 160, Critical Data 203 (§18)                                                                                                                           |
| Bundle                  | Eager growth ≤ 0.8 kB (the headroom under 76 kB): the kit, screens, testing, nav and decal renderer are opt-in or lazy; the v6 codecs are paid for by a lazy split first (§2.3)                                            |

### 0.1 Considered and not adopted

- **Kit Components in the umbrella `@toyart/engine` entry.** Every Game would pay for them and the
  eager cap has no room; an opt-in entry keeps "ignore the kit entirely" literal.
- **A separate `@toyart/kit` package.** The kit needs `game.actions`, `game.room` and the settings
  store, which live in the engine; a package that imports the umbrella would invert the layering.
- **Client-trusted pickups and Flags online.** Inventory and quest-like state must resist cheating
  (ADR 0008); content-sourced item ids plus server range checks cost one round trip.
- **A server-side NPC simulation.** ADR 0008 has clients simulate; NPCs are delegated (NET-25).
- **Navmeshes.** A grid per Chunk is deterministic in integer math, small (16 kB per Chunk at one
  byte per cell, leaving room for costs) and enough for toy-scale Levels.
- **Separate full copies of the base template per starter.** Triples the boilerplate; overlays
  keep shared files in one place (ADR 0106).
- **Holding Ticks for hit-stop online.** A Room cannot pause for one client.

---

## 1. Invariants

1. M01–M20 invariants hold. Every existing test, Input Recording, Visual Baseline and allocation
   gate passes unchanged. A Game that does not import `@toyart/engine/kit`,
   `@toyart/engine/screens` or `@toyart/engine/testing` behaves exactly as before (State Hashes
   included).
2. Nothing eager imports the kit, screens or testing entries, the decal renderer or the nav code
   (`packages/engine/src/layering_scan_test.ts` gains the rule).
3. Kit Tick Systems are deterministic: they read input, simulation state, `ctx.random` and Tick
   time only; they never read wall time, render state or the network inside a Tick. A kit Input
   Recording replays to the same State Hash headless (offline rules).
4. Kit code never simulates an Entity another client owns (`kitSimulatesHere`, §3.2). It changes
   such an Entity only through Owner-routed messages (`Damage`) or server Game Actions.
5. Online, every item grant, Flag write, Spawner spawn, defeat despawn and Prefab build is decided
   by the server. Item ids, counts, dialogue graphs and transformation stages come from Project
   content read by the server, never from client payloads.
6. Steady-state per-Tick and per-Frame kit work (interaction focus, magnets, Signals, steering,
   path following, prompts, decal fades) allocates nothing on the main thread (PERF-05). Spawning,
   path searches, dialogue and Screen opening may allocate.
7. `decal` is visual (excluded from `hashWorld`); headless Games keep decal Entities and draw nothing.
8. Every setting on the default settings Screen applies within the Frame it changes and persists
   through `game.settings` (device storage and the Account copy, M05/M06).

### 1.1 Implementation notes

(Streams record deviations here.)

---

## 2. Entries, layering, bundle and file layout

### 2.1 Entries

| Specifier                | File                         | Loaded | M16 content                                                                                                                       |
| ------------------------ | ---------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/engine/kit`     | `packages/engine/kit.ts`     | opt-in | §3–15: Components, events, Resources, `createKitPlugin`, `kitPlugins`, helpers (`applyDamage`, `startDialogue`, `spawnDecal` ...) |
| `@toyart/engine/screens` | `packages/engine/screens.ts` | opt-in | §17: the default Screens, `installDefaultScreens`, the settings Screen and its tabs                                               |
| `@toyart/engine/testing` | `packages/engine/testing.ts` | opt-in | §19.1: `createTestWorld`, `TestWorld`                                                                                             |
| `@toyart/world`          | `packages/world/mod.ts`      | eager  | §10.2 pure nav functions and types (tree-shaken unless imported)                                                                  |
| `@toyart/render`         | `packages/render/mod.ts`     | eager  | `Decal` Component definition, `DECAL_LIMITS`; the renderer part loads on the first decal (§16)                                    |
| `@toyart/ui`             | `packages/ui/mod.ts`         | eager  | §17.2 control widgets (tree-shaken unless imported)                                                                               |
| `@toyart/assets`         | `packages/assets/mod.ts`     | eager  | Asset types `dialogue` and `worldTransformation`, Asset Manifest v4 (§13.1, §15.1)                                                |

The three engine entries are registered wherever `@toyart/input/local` is: `packages/engine/deno.json`
exports, Client Sync's package list and `import-map.json`, `templates/check.deno.json` and the
template client's Managed Imports.

### 2.2 Layering

`kit.ts`, `screens.ts` and `testing.ts` may import anything the umbrella `mod.ts` exports and
`src/` internals of the engine; nothing under `packages/engine/src/` outside `src/kit/`,
`src/screens/` and `src/testing/` imports them. `render`, `world`, `ui` and `assets` gain no new
package edges. The kit reaches the Game handle (actions, room, ui, audio, critical, settings) through
one internal Resource `engine.gameLink` (`packages/engine/src/game_link.ts`, eager, a few lines)
that `createGame` fills; it is not exported from `mod.ts`.

- Implementation note (seed): registry names are camelCase without dots (`NAME_PATTERN` in
  `@toyart/core`), so the Resource is named `gameLink`, not `engine.gameLink`. Kit code reads the
  handle with `linkedGame(world)` (allocation-free; null without `createGame`).

### 2.3 Bundle

`ENTRY_GROWTH_CAP_BYTES` (76 kB) had about 0.8 kB left after M20. M16's eager additions are only:
the `engine.gameLink` Resource, the settings v3 field and migration, `renderer.resolutionScale`,
the `decal` Component definition and lazy hook, the two Asset types, and the protocol v6 codecs. The
integration measures the growth first. The protocol codecs alone are expected to exceed the
headroom, so the integration **first moves rarely used eager code behind `import()`** (candidates
in order: the account Screens' copy, dev-only automation members, net code used only after a Room
join, the connection Screens) until the growth is back under the cap, and records what moved and
the measured numbers in §2.5. Raising the cap is the last resort, with the doc comment that lists
what M16 added, as M10–M20 did.

### 2.4 File layout

```text
packages/engine/
  kit.ts, screens.ts, testing.ts           opt-in entries (§2.1)
  src/game_link.ts                         engine.gameLink Resource (§2.2)
  src/kit/  kit_plugin.ts                  createKitPlugin, kitPlugins, KitOptions (§3.1)
            kit_components.ts              seeded: every Component of §4–15 (definitions only)
            kit_events.ts                  seeded: every event of §3.3
            kit_simulates_here.ts          §3.2
            flags/      flags_resource.ts, flag_names.ts               §3.4
            items/      items_resource.ts                              §3.5
            interaction/ interaction_system.ts, interaction_prompts.ts §4
            pickups/    collect_system.ts, magnet_system.ts, pickup_online.ts  §5
            checkpoints/ checkpoint_system.ts, respawn_system.ts, screen_fade.ts §6
            signals/    signals_resource.ts, signal_sources.ts, signal_mover.ts §7
            combat/     apply_damage.ts, health_system.ts, hit_stop.ts, damage_message.ts §8
            npc/        npc_brain_system.ts, steering.ts, path_follower.ts §9
            nav/        nav_map_resource.ts (fills navMap from game.critical) §10.3
            spawners/   spawner_system.ts, spawn_schedule.ts           §11
            enemies/    patrol_system.ts, stomp_system.ts, contact_damage.ts §12
            dialogue/   dialogue_runtime.ts, dialogue_screen.ts, dialogue_conditions.ts §13
            building/   build_mode.ts, build_ghost.ts, build_palette.ts §14
            transformations/ transformation_player.ts, transformation_online.ts §15
  src/screens/ default_screens.ts, main_menu.ts, pause_menu.ts, room_browser.ts, account_screen.ts,
               settings/ settings_screen.ts, graphics_tab.ts, audio_tab.ts, controls_tab.ts,
                         accessibility_tab.ts, language_tab.ts            §17
  src/settings/                            (M05) v3 + migration (§17.4)
  src/testing/ create_test_world.ts, input_injection.ts, event_capture.ts §19.1
  src/glue/level_fade.ts                   (M04) drives --toy-fade from max(level.fade, screenFade) (§6.3)
packages/world/src/nav/ walkable_grid.ts, nav_map.ts, find_path.ts, smooth_path.ts §10.2
packages/render/src/decals/ decal_component.ts (eager), decal_renderer.ts (lazy), decal_geometry.ts (lazy) §16
packages/render/src/backend/resolution_scale.ts §17.4
packages/ui/src/widgets/ slider_control.ts, toggle_control.ts, tab_strip.ts, menu_list.ts §17.2
packages/assets/src/                       dialogue + worldTransformation types, manifest v4 + migration
packages/net/                              v6 descriptors are generated; no hand-written changes expected
protocol/schema.ts                         protocol v6 (§18.1)
server/src/ToyArtEngine.Server/Gameplay/   built-in actions, Flags, transformations, build rules (§18)
server/src/ToyArtEngine.Server/Rooms/      transient spawns, Spawners, defeats (§18)
server/src/ToyArtEngine.Server/Generation/Critical/BuiltIn/Walkable* walkable@1 (§10.1)
server/src/ToyArtEngine.Testing/           RoomFixture (§19.2), packed as ToyArtEngine.Testing
templates/content/toyart-{sidescroller,topdown,openworld}/ starters (§20)
templates/content/toyart-game/Server.Tests/ the base template's example C# test (§19.3)
apps/examples/                             examples app (§21)
docs/gameplay-kit.md, docs/game-testing.md guides
```

Files over ~300 lines are split (DEV-06). Every public symbol has a doc comment.

### 2.5 Implementation notes

(Bundle numbers and moves are recorded here by the integration.)

- Implementation note (integration): eager growth over the M05 builds (gzip, `deno task
  check:bundle`) was 75.2 kB (sandbox) and 73.1 kB (demo) after M20, 79.6 kB for the sandbox after
  the seed, and 81.0 kB and 78.7 kB after merging streams A–E, over the 76 kB cap. Three moves
  came first:
  1. The 93 texts of the kit prompts and dialogue, the default Screens and the settings Screen moved
     from the eager engine String Tables of `@toyart/ui` into the opt-in engine tables
     `packages/engine/strings/{en,de}.strings.json` (`src/opt_in_strings.ts`). The kit's
     interaction and dialogue Plugins and the default Screens add them through the new
     `ui.localization.addEngineTable(table)`, which ranks them with the engine tables so Game
     tables still override them. The nine `engine.kit.*` Game error keys stay eager next to the
     protocol that names them.
  2. `defineErrors` and `errorTemplate` are marked `@__NO_SIDE_EFFECTS__`, and the nav and control
     catalog entries `@__PURE__`, so the unused TAE7601 and TAE9410 catalogs no longer ship eagerly.
  3. The engine's connection Screens (their content, mount code and definitions) moved into
     `src/net/connection_screen_views.ts`, loaded by `import()` once the Room leaves `offline`. A
     Screen that is due before the chunk arrives is pushed when it does.

  That brought the growth to 78.7 kB (sandbox) and 76.3 kB (demo), about 3.3 kB over M20. The rest
  is M16's eager seams: the protocol v6 codecs (+1.4 kB gzip of `protocol.g.ts`), the `decal`
  Component and decal hook, settings v3 and `renderer.resolutionScale`, `gameLink`,
  `game.critical.walkable()` and the built-in `walkable` decoder, the two Asset types and manifest
  v4, and the ui value-control registry. The other candidates §2.3 lists change synchronous APIs:
  the automation members are synchronous `__toyart` calls, and net code used only after a Room
  join is part of `@toyart/net`'s client. So `ENTRY_GROWTH_CAP_BYTES` was raised once, to 80 kB,
  with the doc comment listing these numbers.

---

## 3. Kit foundations

### 3.1 The kit Plugin

```ts
/** Every kit feature; `createKitPlugin` installs all of them unless `features` narrows it. */
export type KitFeature =
  | "interaction" | "pickups" | "checkpoints" | "signals" | "combat" | "npc" | "nav"
  | "spawners" | "enemies" | "dialogue" | "building" | "transformations" | "decals";

export interface KitOptions {
  readonly features?: readonly KitFeature[];     // default: all; dependencies are added (enemies → combat, npc → nav)
  readonly hitStopMs?: number;                   // default 60 (KIT_DEFAULTS.hitStopMs, TUNED), 0 turns it off
  readonly respawn?: { readonly fadeOutS?: number; readonly holdS?: number; readonly fadeInS?: number }; // 0.25 / 0.15 / 0.25
  readonly interaction?: { readonly maxPrompts?: number };  // default 4 (one per Local Player)
}

export function createKitPlugin(options?: KitOptions): Plugin;     // name "kit"
export const kitPlugins: Readonly<Record<KitFeature, (options?: KitOptions) => Plugin>>; // names "kit.<feature>"
export const KIT_DEFAULTS: Readonly<{ hitStopMs: 60; pickupToleranceM: 1.5; interactRangeM: 1.5; ... }>;
/** Component names a Game adds to `multiplayer.replicate` so kit state reaches Remote Copies. */
export const KIT_REPLICATED_COMPONENTS: readonly ["health", "signalSwitch", "npcBrain"];
```

- System names are `kit.<feature>.<name>`. Tick Systems run in `tick` after `physics.step`
  (they read trigger events) unless stated; prompt, fade and decal presentation run in `preRender`.
- Online with the kit installed, a kit replicated Component missing from `multiplayer.replicate`
  logs TAE9036 once (warning).
- Implementation note (integration): TAE9036 is defined (`kitErrors.kitComponentNotReplicated`)
  but not raised in M16. Checked as written, it would warn for every Game whose kit features carry
  a replicated Component it never uses online (the top-down starter installs `signals` for a
  `signalMover` and has no `signalSwitch`; the Open World starter replicates none of the three).
  A useful check needs the narrower rule "a networked Entity carries the Component", which is left
  to a later milestone; until then Games list the names they use themselves.
- Implementation note (seed): Plugin names are camelCase without dots: `kit` and `kit<Feature>`
  (`kitInteraction`, `kitPickups`, ..., `kitDecals`), so System names are `kit<Feature>.<name>`
  (`kitSpawners.run`, `kitCombat.hitStop`). Two always-installed base Plugins `kitFlags` (the
  `flags` Resource, `flagChanged`) and `kitItems` (the `kitItems` Resource) are module singletons
  so every `createKitPlugin` result shares one object (the registry dedupes Plugins by identity).
  `createKitPlugin` adds the feature dependencies; a single `kitPlugins.<feature>()` factory adds
  neither dependencies nor the base Plugins (install `kitPlugins.combat()` next to
  `kitPlugins.enemies()`). Option errors
  are TAE9031 (`resolveKitOptions`). One file per feature: `src/kit/<feature>/<feature>_plugin.ts`
  exporting `create<Feature>Plugin(options: ResolvedKitOptions)`; the file is owned by its stream.

### 3.2 Who simulates

```ts
/** True when kit Systems may change this Entity's simulation state on this client. */
export function kitSimulatesHere(world: World, entity: EntityId): boolean;
```

Offline (no Room joined, or headless without net): true. Online: true when
`ownershipOf(world, entity)` is `local`, or `none` and the Entity has no `networked` Component.
Every kit Tick System that writes an Entity checks it first.

### 3.3 Events (registered by the feature that emits them)

| Event                    | Fields                                                                           | Emitted by |
| ------------------------ | -------------------------------------------------------------------------------- | ---------- |
| `interacted`             | `entity`, `actor`, `slot`                                                        | §4         |
| `itemCollected`          | `entity` (may be despawned), `actor`, `item: string`, `count`, `confirmed: bool` | §5         |
| `itemRejected`           | `entity`, `actor`, `item`, `code: string`                                        | §5         |
| `checkpointReached`      | `checkpoint`, `actor`                                                            | §6         |
| `respawned`              | `entity`, `checkpoint` (null: spawn point)                                       | §6         |
| `signalChanged`          | `name: string`, `on: bool`                                                       | §7         |
| `damaged`                | `target`, `source`, `amount`, `remaining`, `kind: string`                        | §8         |
| `died`                   | `entity`, `source`, `kind`                                                       | §8         |
| `npcStateChanged`        | `entity`, `from: string`, `to: string`                                           | §9         |
| `spawned`                | `spawner`, `entity`, `wave`                                                      | §11        |
| `waveStarted`            | `spawner`, `wave`                                                                | §11        |
| `stomped`                | `enemy`, `actor`                                                                 | §12        |
| `dialogueStarted`        | `dialogue: string`, `speaker`, `slot`                                            | §13        |
| `dialogueEnded`          | `dialogue`, `speaker`, `slot`, `node: string`                                    | §13        |
| `flagChanged`            | `name`, `scope: "world"\|"player"`, `value`                                      | §3.4       |
| `transformationStarted`  | `id: string`, `startedTick`                                                      | §15        |
| `transformationFinished` | `id`                                                                             | §15        |

Events emitted from Frame code (Game Action results, server events) are emitted at the start of
the next Tick by the kit's `kit.net.drain` System, so Tick readers see them deterministically
relative to the Tick that applies them.

- Implementation note (A): there is no shared `kit.net.drain` System. Each feature drains its own
  Frame results in a preTick System (`kitCombat.damageInbox` for `Damage` messages,
  `kitPickups.news` for `PickUp` answers and `ItemPickedUp`), which gives the same guarantee. Kit
  Systems that read trigger events or this Tick's positions run in postTick after the
  `physicsWriteback` label: the physics tick Systems carry the `phaseEnd` label and run after
  every other tick System, so a tick System would see last Tick's triggers. Systems that write
  `characterIntent`, a kinematic transform or a mover run in tick, before physics. A feature reads
  another feature's event (`died`, `interacted`) through an external reader attached in Plugin
  setup, so it works when that feature is not installed.

### 3.4 Flags on the client (`flags` Resource)

```ts
export type FlagScope = "world" | "player";
export interface FlagsResource {
  get(name: string, scope?: FlagScope): number; // default scope "world"; missing → 0
  /** Offline: sets at once and emits flagChanged. Online: rejects with TAE9037 (Flags change through Game Actions). */
  set(name: string, value: number, scope?: FlagScope): void;
  readonly version: number;
  entries(scope: FlagScope): ReadonlyMap<string, number>;
  onChange(listener: (name: string, scope: FlagScope, value: number) => void): () => void;
}
export const FLAG_NAME_PATTERN: RegExp; // ^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*$, ≤ 64 characters (TAE9038)
```

Online the Resource mirrors `FlagsChanged` (§18.2): `full: true` replaces a scope, otherwise the
listed names change. Values are int32. A Room leave clears the online mirror and restores the
offline values that existed before the join.

- Implementation note (B): kit Plugin setup runs before `createGame` fills the `gameLink` Resource,
  so `kitFlags.drain` (preTick) attaches to `game.room` and `FlagsChanged` on its first run. A
  change written inside a Tick phase emits `flagChanged` at once; one written outside (a server
  event, a join or a leave) is queued and emitted at the next preTick. Joining and leaving report
  every value that differs as `flagChanged`.

### 3.5 Items on the client (`kitItems` Resource)

```ts
export interface KitItems {
  count(itemId: string): number; // online: game.room.inventory.count; offline: the local tally
  readonly version: number;
  onChange(listener: () => void): () => void;
}
```

Offline the tally is unbounded and session-only (no Save in M16).

- Implementation note (B): the offline tally is written through the kit-internal
  `kitItemsControlOf(world).add(itemId, count)` (the pickups feature calls it); `kitItems.link`
  (preTick) switches `count` to `game.room.inventory` while in a Room.

---

## 4. Interactables (GPK-01)

```ts
interactable: {
  promptKey: string; // String Table key of the verb ("kit.prompt.talk"); default "kit.prompt.interact"
  action: string; // Input Action, default "interact"
  rangeM: number; // default 1.5 (TUNED default), 0.1–20
  enabled: boolean; // default true
  once: boolean; // default false: after one interaction enabled turns false
  offset: Vec3; // prompt anchor offset, default {0, 1.2, 0}
}
```

- `kit.interaction.focus` (Tick): for each Player Character with `playerInput` that the kit
  simulates here, the focused interactable is the nearest enabled one within `rangeM` of the
  Character (ties: lower Entity id). The focus per slot is kept in the `interactionFocus` Resource
  (`focus(slot): EntityId | null`).
- When that slot's Input has `action` pressed this Tick and a focus exists, the System emits
  `interacted { entity, actor, slot }` once and consumes nothing else.
- Prompts (`kit.interaction.prompts`, preRender, browser only): one anchored element per focused
  slot (`.toy-kit-prompt`, `ui.anchor` at `offset`) with a `<toy-glyph action player>` and the
  localized `promptKey`; Player-colour border when two or more Local Players are joined. Hidden
  while a Screen of that slot's Menu Owner is open.
- Remote Player Characters never focus or interact on this client.

---

- Implementation note (seed): String Table keys used by engine code must start with `engine.`
  (I15), so the prompt keys are `engine.kit.prompt.interact` (the `promptKey` default),
  `engine.kit.prompt.talk` (§13) and `engine.kit.prompt.pickUp`.
- Implementation note (A): `kitInteraction.focus` runs in postTick after `physicsWriteback`; ties
  go to the lower Entity id; an unknown Action counts as not pressed and warns once. Prompts are
  `<span class="toy-kit-prompt">` elements (a `<toy-glyph>` with `label="none"` plus the verb via
  `data-toy-text`) anchored with `ui.anchor`; in co-op the border uses `var(--toy-player-N)`.

## 5. Collectibles and the server-validated pickup (GPK-02, GPK-12)

```ts
collectible: {
  item: string; // item id (inventory id, ≤ 64 chars), required
  count: number; // integer ≥ 1, default 1
  collectRadiusM: number; // default 0.6
  magnetRadiusM: number; // default 2 (0 = no magnet)
  magnetSpeedMps: number; // default 8
  respawnS: number; // 0 = never (default)
  vfx: string; // Particle Preset, default "collectBurst"; "" none
  sfx: string; // SoundRef, default "feel.pickup"; "" none
  serverConfirmed: boolean; // default true: online on a networked Entity → PickUp
}
```

1. **Magnet** (`kit.pickups.magnet`, Tick): within `magnetRadiusM` of a Player Character the kit
   simulates here, the collectible's `transform.position` moves toward the Character at
   `magnetSpeedMps` (kinematic; a body is set kinematic while pulled). Remote Characters pull only
   on their own client.
2. **Collect** (`kit.pickups.collect`, Tick): within `collectRadiusM` (or a sensor trigger enter)
   of such a Character.
   - Offline, or not `serverConfirmed`, or the Entity is not networked: the Entity is despawned
     (or hidden and its collider disabled for `respawnS`), the local tally adds `count`,
     `itemCollected { confirmed: true }` is emitted, VFX/SFX and `haptics "tick"` play.
   - Online and confirmed: the Entity is hidden at once with VFX/SFX (optimistic),
     `itemCollected { confirmed: false }` is emitted, and `PickUp { netId, playerId }` is sent.
     Success: `itemCollected { confirmed: true }` (the server despawns it). Rejection (TAE8966
     gone, TAE8967 too far, TAE8935 full, TAE8968 not collectible): the Entity is shown again,
     `itemRejected` is emitted and the localized error shows as a toast.
   - An Entity awaiting a result is not collected again.
3. Other clients see the despawn by replication and play the VFX on `ItemPickedUp` (§18.2).

Server rule (§18.3): see `PickUp`.

- Implementation note (A): the generated `PickUp` request carries only `netId`; the Player comes
  from the call's seat option (`game.actions.call(PickUp, { netId }, { player: slot })`). A
  confirmed collectible stays hidden until replication despawns it. Online the magnet also pulls
  server-owned collectibles (visual only; the review note below bounds how far). The offline
  tally calls `kitItems.addLocal(item, count)` when the items feature provides it.
- Implementation note (integration): the offline tally goes through
  `kitItemsControlOf(world).add(item, count)` of the items Plugin (§3.5); there is no `addLocal`.
- Implementation note (review): online the magnet keeps a server-checked collectible that is not
  simulated here within `MAGNET_LEASH_M` (half of `Gameplay:PickupTolerance`) of its home, which
  replaces "the server's distance tolerance absorbs it" of note A. A refused `PickUp` moves the
  collectible back home and blocks collecting it for `PICKUP_RETRY_S` (1 s). A collectible is
  collected at most once per Tick (its record stays inactive until the despawn flushes). A guest
  seat's own `ItemPickedUp` plays no effects (the Local Player already played them).

---

## 6. Checkpoints, respawn and the screen fade (GPK-03)

```ts
checkpoint: {
  order: number /* int, default 0 */;
  respawnOffset: Vec3 /* {0,0.5,0} */;
  sfx: string /* "feel.checkpoint" */;
  vfx: string; /* "sparkle" */
}
respawner: { // on Player Characters (and anything that respawns)
  checkpoint: EntityId | null; // runtime: last reached
  onFallOut: boolean; // default true: kill plane respawns here instead of the Level spawn point
  onDeath: boolean; // default true
  restoreHealth: boolean; // default true
}
```

- A `checkpoint` Entity has a sensor collider (the Prefab provides it). `triggerEntered` by an
  Entity with `respawner` sets its `checkpoint` when the new checkpoint's `order` is ≥ the current
  one's (or no current) and emits `checkpointReached` (VFX/SFX on the client that simulates the
  actor).
- **Respawn** (`kit.checkpoints.respawn`, Tick, Tick-timed): on `levelFellOut` (with `onFallOut`)
  or `died` (with `onDeath`) for an Entity with `respawner` that the kit simulates here: a respawn
  sequence `fadeOut → hold → teleport → fadeIn` timed in Ticks from `KitOptions.respawn`. During it
  the Character's `characterIntent` is neutral. The teleport goes to the checkpoint position +
  `respawnOffset`, else to the Level spawn point; with two or more Local Players joined and
  `respawnNearGroup` succeeding, it goes beside the group instead and skips the fade. Health is
  restored to `max`. `respawned` is emitted.
- The M04 fall-out teleport (`engine.levelFellOut`) is skipped for Entities with
  `respawner.onFallOut` true; the kit owns their respawn.
- **Screen fade:** the kit's `screenFade` Resource (`value` 0–1, Tick state, written by respawns
  only for slot 0's Character, the one whose view the full screen shows) is combined by
  `engine` glue: `--toy-fade` = max(`level.fade`, `screenFade.value`). The glue reads an optional
  Resource and works without the kit.
- Implementation note (A): the fall-out skip needs no glue hook. `kitCheckpoints.fallOut` (postTick,
  after `physicsWriteback`, before `world.levelSettings`) starts the respawn of a respawner below
  `killPlaneY` and holds it 0.05 m above the plane each Tick, so `engine.levelFellOut` never sees
  it. The checkpoint `sfx` default `"feel.checkpoint"` is not a valid Sound Reference (no such feel
  role); it is skipped with one warning.
- Implementation note (integration): the `checkpoint.sfx` default is `"sfx.sparkle"` (a shipped SFX
  Preset) instead of `"feel.checkpoint"`. The Component has not shipped before M16, so its version
  stays 1 and no migration is needed.

---

## 7. Signals and logic wiring (GPK-04)

A **Signal** is a named boolean of the current Level (names match `FLAG_NAME_PATTERN`). Signal
names are plain string fields, edited in the inspector like any string.

```ts
signals (Resource): { get(name): boolean; set(name, on): void /* Tick phases only */; readonly version: number }
signalSwitch:   { signal: string; mode: "toggle" | "momentary"; on: boolean /* replicated state */; momentaryS: number /* 1 */ }
pressurePlate:  { signal: string; minCount: number /* 1 */; layers: string[] /* ["player","npc","prop"] */ }
signalTimer:    { input: string; output: string; delayS: number /* 1 */; mode: "delay" | "pulse" | "repeat"; periodS: number /* 1 */ }
signalGate:     { inputs: string[] /* ≤ 8 */; op: "and" | "or" | "not" | "xor"; output: string }
signalMover:    { signal: string; offset: Vec3 /* open position relative to the closed one */; speedMps: number /* 2 */; invert: boolean }
```

- Evaluation (`kit.signals.evaluate`, Tick, once per Tick in this order): plates (count of
  overlapping Entities on the listed layers from trigger enter/exit, including Remote Copies),
  switches (`signalSwitch.on`), timers, gates (in Entity order, one pass; a gate reading a later
  gate's output sees last Tick's value). A changed value emits `signalChanged`.
- `signalSwitch` + `interactable` on the same Entity: `interacted` flips `on` (toggle) or sets it
  for `momentaryS`. Online, a networked switch the client does not own first gets ownership with
  `game.room.requestOwnership` (M10), then flips; `signalSwitch` is replicated, so every client
  evaluates the same Signal.
- `signalMover` moves its Entity (kinematic body or transform) toward closed + `offset` while the
  Signal (xor `invert`) is on, else back, at `speedMps`. It runs on every client for non-networked
  Entities (derived state), and only on the Owner for networked ones.
- `signals` is cleared when a Level loads; initial values come from the sources on the first Tick.
- Implementation note (A): timer modes: `delay` is on from `delayS` after the input rose while it
  stays on; `pulse` is on for `periodS` from that moment; `repeat` alternates on and off every
  `periodS` from that moment; every mode is off while the input is off. Gate `not` is on when no
  input is on (NOR). A Level change is detected by `level.current` and `level.document` identity.
- Implementation note (review): Signals reset on every Level load, a reload of the same Level
  included: the kit reads the LevelControl load serial (`kit/level_load.ts`) instead of the
  identity check of note A. Signal movers read the new Level before moving, so an inverted mover's
  closed position is not shifted by a load.

---

## 8. Health, damage and hit-stop (GPK-05)

```ts
health: {
  max: number; // > 0, default 3
  current: number; // runtime-authored, default = max (replicated, KIT_REPLICATED_COMPONENTS)
  invulnerableS: number; // default 0.8
  invulnerableUntilTick: Tick; // runtime
  knockbackScale: number; // default 1
  defeatDelayS: number; // default 0.4: time between died and despawn for non-respawners
}

export interface DamageHit {
  readonly amount: number; // > 0
  readonly source?: EntityId | null;
  readonly kind?: string; // "contact" | "stomp" | "hit" | game-defined; default "hit"
  readonly knockback?: Vec3 | null; // velocity; scaled by knockbackScale
  readonly stunS?: number; // default 0.25
  readonly ignoreInvulnerable?: boolean;
}
/** Applies here, or sends `Damage` to the target's Owner; returns "applied" | "sent" | "ignored". */
export function applyDamage(
  world: World,
  target: EntityId,
  hit: DamageHit,
): "applied" | "sent" | "ignored";
```

- Applied: ignored while invulnerable or `current` ≤ 0; else `current -= amount` (floor 0),
  invulnerable for `invulnerableS`, `applyKnockback` (M02) when given, `damaged` emitted, hit-stop
  requested; at 0, `died` emitted. A non-respawner is despawned after `defeatDelayS` offline (VFX
  `hitStars`), or online by the Owner calling `Defeat` (§18.3) after `defeatDelayS`.
- Sent: when `ownershipOf` is `remote`, `game.room.sendEntityMessage(target, Damage, ...)` with
  amount, kind, knockback and the source's Stable ID. The Owner's kit handler applies it as above
  (NET-26). Games may validate it on the server with
  `AddEntityMessageHandler<DamageMessage, THandler>(EngineActions.Damage)`.
- **Hit-stop** (`kit.combat.hitStop`): offline, at most one hold at a time:
  `time.hold("kit.hitStop")` released after `hitStopMs` of real time by a Frame System. Online,
  `squash(target, "impact")` and camera `trauma += 0.2` only. `hitStopMs` 0 disables both.
- Implementation note (A): TAE9035 (no `health`) is logged as a warning once per Entity. Online
  `Defeat` is fire-and-forget. Kit per-Tick vectors use `scratchVec3` (a class with `declare`d
  fields), because `{ x, y, z }` literals share a hidden-class tree that boxes fractional writes.
- Implementation note (F3): `health.current` defaults to 3, not to `max` (Component defaults are
  static), so a Level or Prefab that sets `max` sets `current` too (the examples do).
- Implementation note (review): `kitCombat.damageInbox` drops a received `Damage` payload unless
  `amount` is finite and > 0, caps it at `DAMAGE_MAX_AMOUNT` (1e6), zeroes non-finite knockback
  components and clamps them to ±50 m/s, and clamps `stunS` to 0..10 s.

---

## 9. NPC state machines and steering (GPK-06)

```ts
npcBrain: {
  initial: string;
  states: Array<{ // ≤ 16 states
    name: string; // camelCase
    steer: "idle" | "wander" | "seek" | "flee" | "arrive" | "patrol" | "pathTo";
    target: "nearestPlayer" | "home" | "point" | "entity" | "none";
    point: Vec3; // for target "point" (World Position)
    entity: EntityId | null; // for target "entity"
    speed: number; // 0–1 of the controller's max speed, default 0.6
    transitions: Array<{ // ≤ 8, checked in order, first match wins
      to: string;
      when:
        | "playerWithin"
        | "playerBeyond"
        | "afterSeconds"
        | "signal"
        | "damaged"
        | "arrived"
        | "flag";
      value: number; // metres, seconds or the flag value
      name: string; // signal or flag name
    }>;
  }>;
  state: string; // runtime, replicated (Remote Copies read it for animation)
  stateEnteredTick: Tick; // runtime
  home: Vec3; // runtime: position at spawn
}
pathFollower: {
  repathS: number /* 1 */;
  arriveRadiusM: number /* 0.4 */;
  maxSearchNodes: number; /* 4096 */
}
```

- `kit.npc.brain` (Tick) runs for Entities the kit simulates here: evaluates the current state's
  transitions (`playerWithin`/`playerBeyond`: nearest Player Character, local or remote; `damaged`:
  a `damaged` event this Tick; `arrived`: the steering target within `arriveRadiusM`; `flag`:
  `flags.get(name) === value`), switches state (emits `npcStateChanged`), then steers.
- Steering functions are pure and exported: `seek`, `flee`, `arrive`, `wander` (seeded from
  `ctx.random` per Entity), each `(out: Vec2, from: Vec3, to: Vec3, params) => void`. The result is
  written to `characterIntent.move` (the NPC has a `characterController`) or, without a controller,
  moves the transform.
- `patrol` uses the Entity's `patrol` Component (§12) when present. `pathTo` uses `pathFollower`:
  `findPath` from the `navMap` Resource (§10.3), re-searched every `repathS` or when the target
  moved more than 1 m; waypoints are followed with `arrive` on the last one. No path (`blocked`,
  `noData`) falls back to `seek`.
- Behavior trees are deferred (§24).

- Implementation note (B): `wander` takes an optional `leashM` (default 6). The farther the NPC is
  from its centre (the target, else `home`), the more its heading bends back toward it, fully at
  `leashM`. Its random source is
  `SeededRandom(deriveSeed(world.seed, "npcWander", <Stable ID or name>))` per Entity instead of
  `ctx.random`, so the walk does not depend on the order of other draws. A brain whose `state`
  names no state enters `initial` on first sight and records `home` there. `patrol` steering
  leaves the Entity to the enemies feature's patrol System when it has a `patrol` Component, and
  idles otherwise. Without a controller the transform moves at `NPC_FREE_SPEED_MPS` (3 m/s) ×
  `speed`. The path follower also re-searches when the `navMap` version changes.
- Implementation note (review): a Player Character, local or remote, is an Entity with
  `playerInput` or a stripped default Remote Copy (`netRemote` + `characterState`, no
  `playerInput` or `characterController`, a collider on the `player` layer;
  `kit/player_characters.ts`). `nearestPlayer` and patrol chase (§12) see both, so online they
  also react to other Players.

---

## 10. Walkable Data and pathfinding (PROC-23, WLD-16)

### 10.1 `walkable@1` (C#, server)

- Generator `walkable`, version 1, data tag 203, payload `WalkableData` (§18.1). Registered with
  the built-ins (`BuiltInCriticalGenerators.Add`); catalogued in `schemas/critical-generators.json`;
  at least six Golden Hash entries in `critical-golden.json`.
- Params: `cellSizeMm` (Integer, 250–2000, default 500), `maxSlopeDeg` (Integer, 0–60, default 40),
  `agentRadiusMm` (Integer, 0–2000, default 300), `clearanceMm` (Integer, 0–4000, default 1800,
  height above ground a proxy must leave free).
- Grid: Chunk size / cell size cells per side (128 at 500 mm), row-major from the Chunk origin
  (−x, −z corner), cell centres at half-cell offsets.
- A cell is walkable (value 1) when: every earlier step it reads allows it — `layout` output
  present → the layout cell under the centre is walkable (`LayoutCells.IsWalkable`); `terrain`
  output present → the height difference to each 4-neighbour inside the Chunk ≤ cellSize ×
  tan(maxSlope) computed with an integer tangent table; `placements` output present → the centre is
  outside every blocking proxy footprint grown by `agentRadiusMm`. Otherwise 0. Values 2–255 are
  reserved for costs (M16 writes only 0 and 1).
- Earlier steps are found by generator name in `ctx.Earlier` (whatever step ids the Recipe uses);
  with none of them every cell is walkable. Integer math only (ADR 0082).
- `ICriticalWorld` gains `bool TryGetWalkable(double x, double z, out bool walkable)`.
- Implementation note (C2): the generation context carries step ids, not generator names, so
  `walkable@1` finds its inputs by the Critical Data type they hold (`TerrainData`, `LayoutData`,
  `PlacementData`), in ordinal step id order (internal `CriticalGenerationContext.EarlierOfType`;
  the ADR 0082 scan bans iterating `Earlier` directly). Every matching output must allow a cell.
- Implementation note (C2): the grid has `ceil(64000 / cellSizeMm)` cells per side, so it covers
  the whole Chunk (214 at 300 mm). A cell centre past the Chunk edge samples terrain clamped to the
  edge and reads the layout as empty. Terrain heights at cell centres are bilinear
  (`IntGeometry.SampleHeightMm`). The tangent table is `round(tan(d°) · 10⁶)` for d = 0..60
  (`WalkableRules.TangentMicros`). A 4-neighbour pair with `|Δh| · 10⁶ > cellSizeMm · tan` blocks
  both cells.
- Implementation note (C2): proxy footprints are circles, as in M12's avoid circles
  (`PlacementKind.Footprint`: sphere and capsule radius, half the box diagonal), grown by
  `agentRadiusMm`. A cell centre strictly inside one blocks when the proxy reaches the band from
  the ground to `clearanceMm` above it (`bottom < ground + clearance` and `top > ground`). Bottom
  is the object's `yMm`; height is the box's y size, the sphere's diameter or the capsule height.
  The ground is the first terrain output's cell height, else 0. Proxies of kind `none` never block.
- Implementation note (C2): nine Golden Hash entries cover the four seeds, the three Chunks, empty
  and non-empty params, and the chains terrain, layout, layout + terrain, terrain + placements,
  layout + placements and terrain + layout + placements. `CriticalDataFormats` now registers
  `WalkableData` in its static constructor (the seed had it only in the generated
  `RegisterCriticalData`). The output validator checks `cells.length = width · depth`.
  `OpenWorldCriticalWorld.TryGetWalkable` reads the walkable output as generated, so terrain
  edits do not change it.
- Implementation note (review): ADR 0109 amends ADR 0105 with the lookup by Critical Data type of
  the first C2 note above; ADR 0105's "found by generator name" no longer applies.

### 10.2 Nav in `@toyart/world` (`packages/world/src/nav/`, pure, three-free)

```ts
export interface WalkableGrid {
  readonly originX: number;
  readonly originZ: number; // World Position of the grid's −x/−z corner (metres)
  readonly cellSize: number; // metres
  readonly width: number;
  readonly depth: number;
  readonly cells: Uint8Array; // width × depth, row-major (x fastest); 0 blocked, ≥ 1 walkable (cost)
}
export function createWalkableGrid(
  options: {
    originX: number;
    originZ: number;
    cellSize: number;
    width: number;
    depth: number;
    fill?: 0 | 1;
  },
): WalkableGrid;
export function walkableGridFromCritical(
  data: { cellSizeMm: number; width: number; depth: number; cells: Uint8Array },
  chunk: ChunkKey,
): WalkableGrid;

export interface NavMap {
  add(key: string, grid: WalkableGrid): void; // replaces a grid with the same key
  remove(key: string): void;
  readonly version: number;
  isWalkable(x: number, z: number): boolean; // false outside every grid
}
export function createNavMap(): NavMap;

export type PathStatus = "found" | "partial" | "blocked" | "noData";
export interface FindPathOptions {
  readonly maxNodes?: number /* 4096 */;
  readonly smooth?: boolean /* true */;
  readonly allowDiagonal?: boolean; /* true */
}
/** Writes waypoints (World Positions, y = from.y) into `out` (cleared first); "partial" ends at the reachable cell nearest the goal. */
export function findPath(
  map: NavMap,
  from: Vec3,
  to: Vec3,
  out: Vec3[],
  options?: FindPathOptions,
): PathStatus;
export const NAV_DEFAULTS: Readonly<{ maxNodes: 4096 }>;
```

- A* over cell centres, 8 neighbours (diagonals only when both orthogonal neighbours are
  walkable), octile heuristic, deterministic tie-break (lower f, then lower h, then lower cell
  index). Grids of one map must share `cellSize`; adding a mismatched grid fails with TAE7601.
- Smoothing is string pulling with grid line-of-sight (supercover). `from` or `to` on a blocked
  cell snaps to the nearest walkable cell within 2 cells, else `blocked`.

- Implementation note (B): step costs are uniform (1 orthogonal, √2 diagonal); per-cell costs
  are not modelled. `maxNodes` counts expanded nodes. `partial` ends at the expanded node with the
  lowest h. A goal outside every grid is searched toward and ends `partial`. `noData` means no
  grid lies under `from`. Waypoints leave out the start cell, take `from.y`, and the exact `to`
  replaces the last cell centre when the path is `found` and `to` was not snapped. The first grid
  added to an empty map sets its `cellSize`; once every grid is removed, another size may follow.
  Snapping searches Chebyshev rings up to 2 cells and takes the nearest centre (ties: the lower
  cell index).
- Implementation note (review): `WalkableGrid` gains an optional `extent` (metres from the origin
  that the grid answers for). `walkableGridFromCritical` sets it to the Chunk size (64 m), and Nav
  Map lookups ignore cells at or past it. When `cellSizeMm` does not divide 64000, the
  overhanging last column and row of a Chunk grid therefore never shadow the next Chunk's cells.
  Lattice centres in a neighbouring Chunk read that Chunk's cell under them, which can be up to
  one cell size off its own centres.

### 10.3 The kit's `navMap` Resource

`kit.nav` subscribes to `game.critical` Chunk data arrivals and evictions: a Chunk whose Critical
Data has a `walkable` output is added under its Chunk Key string, and removed on eviction. Games may
`add` their own grids (hand-authored Levels).

- Implementation note (B): the feed is the preTick System `kitNav.feed`. Instead of subscribing,
  it resyncs from `game.critical.current()` and the Open World's Chunks (through the
  `criticalData` store) whenever the store's revision or the current Chunk changes. It removes
  only the keys it added, so a Game's grids stay. Until the net decoder maps tag 203, the walkable
  output is read from either a `walkable` output or a `game` output with tag 203
  (`WALKABLE_DATA_TAG`).

---

## 11. Spawners (GPK-13)

```ts
spawner: {
  prefab: AssetId<"prefab">;   // required
  points: Vec3[];              // offsets from the Spawner (≤ 16); empty → area
  area: Vec3;                  // half extents of the spawn box when points is empty, default {2,0,2}
  maxAlive: number;            // default 3
  total: number;               // 0 = unlimited (default)
  respawnS: number;            // delay after a spawned Entity is gone, default 5
  startDelayS: number;         // default 0
  waves: Array<{ count: number; delayS: number }>; // ≤ 16; empty → continuous by maxAlive/respawnS
  enabled: boolean;            // default true
  signal: string;              // "" or a Signal that must be on to spawn
  seed: number;                // area positions: `${seed}/${spawnIndex}`
}
spawnedBy: { spawner: EntityId | null; index: number }  // runtime, authored: false
```

- `spawnSchedule` (pure, `spawn_schedule.ts`) decides from `(spawner, aliveCount, spawnedSoFar,
  elapsed ticks, wave state)` whether to spawn this Tick and where. Points are used round-robin
  starting at index 0; area positions come from the seed (deterministic).
- Offline (`kit.spawners.run`, Tick): preloads the Prefab on Level start, spawns with
  `spawnPrefab` (root gets `spawnedBy`), emits `spawned` and `waveStarted`. An Entity that despawns
  frees its slot; the next spawn waits `respawnS`.
- Online, the client System does nothing: the server runs the same rules (§18.4) from the Level
  content and spawns transient networked Entities with `simulation: delegated`.

- Implementation note (seed): `spawnSchedule` is implemented in the seed with this signature:
  `spawnSchedule(config: SpawnScheduleConfig, state: SpawnScheduleState, input: SpawnScheduleInput,
  out: SpawnDecision): SpawnDecision`, with `createSpawnScheduleState(config, tickRateHz)`,
  `createSpawnDecision()`, `secondsToTicks(s, hz) = floor(s × hz + 0.5)` and
  `spawnAreaOffset(config, spawnIndex, out)`. The exact algorithm (bit-identical in TS and C#) is
  the module doc of `packages/engine/src/kit/spawners/spawn_schedule.ts`: the initial `readyAtTick`
  is `ticks(startDelayS)` plus the first wave's `ticks(delayS)`; without waves the initial fill
  spawns one per Tick up to `maxAlive`, and `respawnS` applies only after a spawned Entity is gone
  (`readyAtTick = max(readyAtTick, tick + ticks(respawnS))`); with waves `respawnS` is unused, a
  wave spawns its `count` (one per Tick, at most `maxAlive` alive) and the next wave starts
  `ticks(delayS)` after every Entity of the current wave is gone; `total > 0` and the last cleared
  wave set `done`. Area offsets are `SeededRandom(deriveSeed(0, "<seed>/<spawnIndex>"))` drawing
  `range(-x, x)`, `range(-y, y)`, `range(-z, z)` in that order. The shared vectors are
  `schemas/fixtures/spawn-schedule.json` (10 vectors: `tickRateHz`, `ticks`, `config`, `despawns`
  as `[tick, count]` applied before the Tick, `inactive` as `[from, to)` Tick ranges, `expect` with
  offsets in millimetres rounded `floor(v × 1000 + 0.5)`, `doneAtTick`); the harness is
  `spawn_schedule_test.ts`, which the C# Spawner tests mirror.
- Implementation note (B): offline, `kitSpawners.run` (tick) asks `game.assets.preload` for the
  Prefab when it first sees a Spawner. The schedule starts (its Tick 0) once the Prefab is loaded.
  Point and area offsets are World offsets: the Spawner's rotation is not applied. A spawned root
  gets `spawnedBy: { spawner, index }`. Online the System does nothing.

---

## 12. Platformer enemy helpers (GPK-14)

```ts
patrol:        { pointA: Vec3; pointB: Vec3 /* offsets from home */; speed: number /* 0.5 */; turnAtLedges: boolean /* true */; turnAtWalls: boolean /* true */; chaseRangeM: number /* 0 = never */; chaseSpeed: number /* 0.8 */; direction: number /* runtime ±1 */ }
stompable:     { bounceSpeed: number /* 9 m/s */; damage: number /* 99 */; marginM: number /* 0.15 */ }
contactDamage: { amount: number /* 1 */; knockbackSpeed: number /* 6 */; layers: string[] /* ["player"] */ }
```

- `kit.enemies.patrol` (Tick, simulated here only): moves between `home + pointA` and
  `home + pointB` along the controller's run axis by writing `characterIntent.move`; turns at a
  ledge (down-raycast 0.6 m ahead of the feet finds no ground within 1.2 m) and at a wall (the
  controller reports a wall contact, or a 0.4 m forward raycast hits `world`). With `chaseRangeM`
  > 0 and a Player Character within range on the same lane, it moves toward it at `chaseSpeed`.
- **Stomp** (`kit.enemies.stomp`, Tick, runs on the client that simulates the _Player Character_):
  a Character falling (`velocity.y` < 0) whose feet are above the enemy's top minus `marginM` when
  they touch: the Character bounces (`velocity.y = bounceSpeed`), `applyDamage(enemy, { amount:
  damage, kind: "stomp", source })` (sent to the enemy's Owner when remote), `stomped` emitted.
- **Contact damage** (`kit.enemies.contact`, Tick, runs where the _enemy_ is simulated): touching
  a Character on `layers` that did not stomp it this Tick → `applyDamage(character, { amount,
  kind: "contact", knockback: away from the enemy × knockbackSpeed })` (sent to the Character's
  Owner when remote).
- Enemies in starters are networked with `simulation: "delegated"`: with two Players the delegated
  Owner simulates them and they hand over when it disconnects (M10 NET-25, unchanged).
- The guide documents these Behaviors as the starting point for custom enemies.
- Implementation note (A): stomp and contact run in postTick after `physicsWriteback` (contact
  after stomp), comparing upright boxes built from the controller capsule or the collider shape
  (8 cm touch slop), so they need no trigger colliders. A stomp also counts when the Character
  stands on the enemy (`characterState.ground`). Contact knockback adds a lift of half
  `knockbackSpeed`. Patrol turns at points always, at ledges only while grounded, and at walls
  and ledges only when the physics World is ready.
- Implementation note (review): contact damage and stomps reach every Player Character as defined
  in the §9 review note, remote ones included; the layer is read as
  `characterController?.layer ?? collider?.layer`.

---

## 13. Dialogue (GPK-07)

### 13.1 The `dialogue` Data Document

File `content/dialogues/<name>.dialogue.json`, Asset type `dialogue`, Asset ID `dialogue.<name>`,
canonical JSON, Stable IDs on nodes and choices:

```json
{
  "type": "dialogue",
  "formatVersion": 1,
  "id": "dialogue.gardener",
  "start": "hello",
  "nodes": [
    {
      "id": "hello",
      "speakerKey": "npc.gardener",
      "textKey": "dialogue.gardener.hello",
      "choices": [
        {
          "id": "help",
          "textKey": "dialogue.gardener.help",
          "next": "thanks",
          "conditions": [{ "flag": "metGardener", "scope": "world", "op": "eq", "value": 0 }],
          "effects": [{ "flag": "metGardener", "scope": "world", "op": "set", "value": 1 }]
        },
        { "id": "bye", "textKey": "dialogue.common.bye", "next": null }
      ]
    },
    { "id": "thanks", "textKey": "dialogue.gardener.thanks", "next": null }
  ]
}
```

- Node: `id`, `speakerKey?`, `textKey`, either `choices` (1–6) or `next` (node id or null = end),
  `conditions?` (a node whose conditions fail is skipped to its `next`). Choice: `id`, `textKey`,
  `next`, `conditions?`, `effects?`. Condition ops: `eq`, `ne`, `gte`, `lte`. Effect ops: `set`,
  `add` (int32 saturating). At most 64 nodes, 8 conditions and 8 effects each.
- `dialogueFormat` (Data Document format, `packages/world/src/dialogue/` or the kit; schema
  generated into `schemas/` and `content/schemas/`), validated on import (`deno task
  assets:import`) and on load (TAE9039 with the path of the problem). The Asset Manifest goes to
  formatVersion 4 with a no-op migration from 3 (both new Asset types).

- Implementation note (seed): the `dialogue` Asset type does not exist yet (stream B adds it with
  the document format), so `dialogueSpeaker.dialogue` is declared with an untyped
  `field.assetId()`; B narrows it to `"dialogue"` when the type is registered.
- Implementation note (B): `@toyart/assets` knows the Asset types `dialogue` (prefix `dialogue`,
  `.dialogue.json`) and `worldTransformation` (prefix `transformation`, `.transformation.json`).
  Core's Asset ID rule (`AssetTypeName`, the string format and the JSON Schema prefixes) does not
  know them yet. `kit_components.ts` is not B's either, so `dialogueSpeaker.dialogue` stays
  untyped until integration applies both changes. `AssetManifestDocument.formatVersion` is typed
  `3 | 4`, so manifests built in code at 3 still type-check; written manifests are 4. Both formats
  carry their JSON Schema in `jsonSchema`; `tools/schemas.ts` still has to list
  `dialogue.schema.json` and `world-transformation.schema.json`. `assets:import` registers both
  formats for every Project. A registry load of an invalid dialogue reports TAE7201;
  `startDialogue` rethrows it as TAE9039 with the first problem's path.
- Implementation note (integration): core's `AssetTypeName`, the Asset ID string format, the JSON
  Schema prefixes, the sample data and the C# `DocumentIds` rule know `dialogue` and
  `transformation`, and `dialogueSpeaker.dialogue` is `field.assetId("dialogue")` (the Component
  has not shipped before M16, so its version stays 1). `tools/schemas.ts` writes
  `dialogue.schema.json` and `world-transformation.schema.json` into `schemas/` and every
  Project's `content/schemas/`. The editor's Assets panel groups both types (glyphs `DG`, `WT`).

### 13.2 Runtime

```ts
dialogueSpeaker: {
  dialogue: AssetId<"dialogue">;
  bubbleS: number; /* 3: hold time of choice-less lines */
}
export interface DialogueSession {
  readonly dialogue: string;
  readonly node: string;
  readonly slot: number;
  readonly closed: Promise<string /* last node */>;
  choose(choiceId: string): Promise<void>;
  close(): void;
}
export function startDialogue(
  world: World,
  dialogue: AssetId<"dialogue">,
  options: { speaker?: EntityId | null; slot?: number },
): Promise<DialogueSession>;
```

- `dialogueSpeaker` + `interactable` (prompt `kit.prompt.talk`): `interacted` starts the dialogue
  for that slot (one session per slot; a second start while open is ignored).
- A node without choices shows as `ui.speech` over the speaker for `bubbleS` (or until the slot's
  `interact`/`menuConfirm`), then follows `next`. A node with choices opens the Screen
  `engine.kit.dialogue` (bottom slot, Menu Owner = the slot, `holdTicks` false) listing the choices
  whose conditions pass; headless, choices are made through `DialogueSession.choose`.
- Choosing: offline, effects apply to `flags` at once. Online, a choice with effects or conditions
  calls `ChooseDialogue` (§18.3) and waits; the server's `next` wins; a rejection closes the
  dialogue with a localized toast. Choices without effects or conditions advance locally.
- Events `dialogueStarted`, `dialogueEnded`.

- Implementation note (B): a line with a bubble advances when the bubble closes, because
  `holdSeconds: bubbleS` counts after the typewriter (the `ui.speech` rule), or on the slot's
  `interact`/`menuConfirm`. A press while the text is still typing reveals the rest first. Without
  a bubble (headless, or no speaker Entity) the line holds `bubbleS` of Tick time. The Screen is
  non-modal and opens only when `ui.document` exists. `choose` with a choice that is not open (or
  while an answer is pending) rejects with TAE9039. A refused `ChooseDialogue` shows the toast,
  closes the dialogue and rejects `choose` with the `GameActionError`. `ChooseDialogue` is called
  for the session's slot, with `speakerNetId` from the speaker's `netEntity` (0 without one).
  Start and end events are queued and emitted by `kitDialogue.run` (preTick).

---

## 14. Build Mode (GPK-11)

```ts
export interface BuildModeOptions {
  readonly slot?: number; // default 0
  readonly palette: readonly BuildPaletteEntry[];
  readonly rangeM?: number; // default 8 (client hint; the server checks its own)
  readonly gridM?: number; // Entity snap, default 0.5
}
export type BuildPaletteEntry =
  | {
    readonly kind: "kitPiece";
    readonly kit: string;
    readonly piece: string;
    readonly labelKey: string;
  }
  | { readonly kind: "prefab"; readonly prefab: AssetId<"prefab">; readonly labelKey: string }
  | {
    readonly kind: "terrain";
    readonly mode: "raise" | "lower" | "flatten" | "paint";
    readonly labelKey: string;
  };
export interface BuildMode {
  readonly active: boolean;
  readonly selected: number;
  enter(): void;
  exit(): void;
  select(index: number): void;
  rotate(steps: number): void;
  place(): Promise<void>;
  remove(): Promise<void>;
  dispose(): void;
}
export function createBuildMode(game: GameBase, options: BuildModeOptions): BuildMode;
```

- While active: a translucent ghost of the selected entry follows the aim point (camera-centre
  raycast for third-person, cursor for top-down), snapped to the Kit Piece cell grid or `gridM`;
  green when within range, red otherwise. Input: the Game's chosen Actions (defaults `interact`
  place, `dash` remove, `menuLeft`/`menuRight` cycle, `zoom` rotate); a palette strip in the
  `bottom` slot.
- `place`/`remove` call the existing `EditKitPiece`/`EditTerrain` (SEC-18 permission, quotas, M13)
  or `BuildPlace`/`BuildRemove` (§18.3). Rejections show a localized toast. Others see the result
  through Edit Layer replication (M13).
- Offline, Build Mode applies Kit Pieces and Prefabs locally (no persistence).

- Implementation note (B): `BuildMode` adds `target` (the snapped position and whether it is in
  range) and `aimAt(point | null)`. A Game passes its own camera or cursor raycast through
  `aimAt`. Without one, the `kitBuilding` Plugin aims 2 m in front of the slot's Player Character,
  dropped to the ground by a raycast. The ghost is an opaque tinted `roundedBox` (no translucent
  material family exists) and appears only when the render `mesh` Component is registered.
  - Range: out of range (or without an aim point), `place`/`remove` refuse on the client with
    TAE8967 `engine.kit.tooFar` and a toast.
  - Kit Pieces: they snap to the first Kit Grid of their Kit Set (its position, `cellSize`,
    `layerHeight`), else to the Kit Grid defaults. Offline, a Kit Grid is spawned at the origin
    when none exists. Online outside an Open World Room, Kit Piece and terrain entries refuse with
    `engine.kit.notBuildable`.
  - Prefabs: offline they get the Stable IDs `build-<n>`. `remove` finds a built Prefab within
    1 m of the aim point.
  - Terrain: offline, terrain entries do nothing.
- Implementation note (review): `BuildModeOptions.actions` overrides `BUILD_MODE_ACTIONS` (place
  `interact`, remove `dash`, previous `menuLeft`, next `menuRight`, rotate `zoom`). Online
  `BuildPlace`/`BuildRemove` carry `{ player: slot }`; Kit Piece and terrain edits are refused
  online (`engine.kit.notBuildable`) for slots other than 0. Online `remove` targets built roots
  only (no parent, and `editPlaced` or a Stable ID that `BuildPlace` answered) within 1 m in 3D.
  `dispose()` despawns the ghost and unmounts the palette strip.

---

## 15. World Transformation Events (STY-06)

### 15.1 The `worldTransformation` Data Document

File `content/transformations/<name>.transformation.json`, Asset type `worldTransformation`, Asset
ID `transformation.<name>`:

```json
{
  "type": "worldTransformation",
  "formatVersion": 1,
  "id": "transformation.spring",
  "flag": "springArrived",
  "stages": [
    {
      "id": "start",
      "atS": 0,
      "style": { "blend": { "storybook": 1 }, "durationS": 4 },
      "music": { "intensity": 0.8, "layers": { "bells": true } },
      "sfx": "sfx.chime",
      "particles": [{ "preset": "confetti", "position": [0, 2, 0], "count": 64 }]
    },
    {
      "id": "bloom",
      "atS": 3,
      "signals": { "gardenOpen": true },
      "patches": [{ "entity": "tree-1", "component": "hidden", "remove": true }]
    }
  ]
}
```

- Stage fields (all optional): `style` (`StyleSpec` + `durationS`, through `style.transition`),
  `music` (`intensity`, `section`, `layers` name→bool|null, through `game.audio.music`), `sfx`
  (SoundRef, 2D), `particles` (≤ 8 bursts), `signals` (name→bool), `patches` (≤ 32: Stable ID of a
  non-networked Level Entity, Component name, `data` to merge or `remove: true`). `atS` is
  non-decreasing; at most 16 stages; the last stage's `atS` + its `style.durationS` is the length.
- `flag` (required, Flag name): the world Flag that records that the transformation happened.

### 15.2 Playing

```ts
export interface WorldTransformations {
  play(id: AssetId<"worldTransformation">): Promise<void>; // offline only; online rejects TAE9041 (start it from a Rule Handler)
  readonly active: readonly string[];
  applied(id: string): boolean; // flags.get(doc.flag) !== 0
}
// Resource "transformations"
```

- The player runs stages from Tick time (offline) or from the server start time on the shared
  clock (online): stage effects apply in the Tick where their `atS` is reached; effects that are
  presentation only (style, music, SFX, particles) apply on the client, Signals and patches are
  simulation state.
- Online: `WorldTransformationStarted { id, serverTick, startTimeMs }` (§18.2) is received by every
  member in the same server Tick; each client starts the player at `startTimeMs` (stages already
  due are applied at once, in order, with style transitions shortened by the elapsed time).
- Late join: a transformation whose `flag` is set and that is not running is applied in its final
  state instantly on the first Tick after the Level and Flags are ready (no SFX, no particles).
- Offline `play` sets the world Flag locally at stage 0.

- Implementation note (B): `play` resolves when the run finishes (a second `play` of a running
  id returns the same promise). Online time is `game.room.realtime.clock.serverNow() −
  startTimeMs`.
  - Final state: `kitTransformations.play` applies it after a Level change, a join or a leave. It
    waits until every `worldTransformation` Asset of the manifest has loaded, or failed with
    TAE9040, and until the Flags have arrived (online: the first Flag change or 2 s). It applies
    once per id per Level, offline too, so a reloaded Level keeps an earlier transformation.
  - Implementation note (review): the settled final states reset on every Level load, a reload of
    the same Level included (the LevelControl load serial, as for Signals in §7). A run still
    going across a Level change remembers its Level; when it finishes after the change it applies
    its full final state silently (no SFX, no particles) instead of marking the new Level settled.
  - Effects: a music `section` applies only while a score plays. Particles need the render
    `particleBurst` event and a known preset. Patches shallow-merge `data` into the Component.

---

## 16. Decals (REN-16)

```ts
decal: { // visual: true
  texture: AssetId<"texture">;
  size: Vec3; // projector box (x, y = depth along the normal, z), default {1, 0.5, 1}
  color: Color; // default white
  opacity: number; // 0–1, default 1
  lifetimeS: number; // 0 = permanent, default 0
  fadeOutS: number; // default 1
  order: number; // draw order among overlapping decals, default 0
}
export interface SpawnDecalOptions {
  readonly texture: AssetId<"texture">;
  readonly position: Vec3;
  readonly normal: Vec3;
  readonly rotationDeg?: number;
  readonly size?: Vec3;
  readonly color?: Color;
  readonly opacity?: number;
  readonly lifetimeS?: number;
}
export function spawnDecal(world: World, options: SpawnDecalOptions): EntityId; // a decal Entity (transform faces −normal)
export const DECAL_LIMITS: Readonly<{ low: 32; medium: 64; high: 128 }>;
```

- The renderer (`decal_renderer.ts`, loaded by `import()` on the first decal Entity) builds a mesh
  that conforms to the surfaces inside the box, once per decal (three's decal-geometry method
  against the static and terrain meshes the box overlaps), with the toon material (lit by the
  Style's toon lighting, alpha-tested edges, polygon offset), drawn after opaque geometry.
- Over the Quality's limit the oldest decal starts its fade at once. `lifetimeS` > 0 fades over
  `fadeOutS` and despawns the Entity (render-side fade; the despawn is a Frame-phase command).
- Decal Entities are not saved (`persist: false`) and not replicated.
- Implementation note (seed): the `decal` Component is defined in
  `packages/render/src/decals/decal_component.ts` and registered by the render Plugin
  (`RENDER_COMPONENTS`), so Levels can author decals without the kit; `kitDecals` registers only
  its Systems. Its errors live in `decal_errors.ts` (TAE2017), outside the eager render catalog.
- Implementation note (E): `kitDecals` registers no Systems. The renderer owns limits, fades and
  despawn, so Level-authored decals behave the same without the kit; ages advance by the simulated
  Frame delta (`time.delta`), and the despawn runs from the render hook in the Frame phase.
- Implementation note (E): the backend registers a small eager `backend/decal_hook.ts`. On the
  first decal Entity it loads `decal_renderer.ts`, `decal_material.ts` and `decal_geometry.ts` by
  `import()` and injects the geometry builder (`buildGeometry`), so no static import of the
  renderer or geometry exists anywhere; shared types live in `decal_types.ts`.
- Implementation note (E): the geometry is an in-house clip of the overlapped triangles against
  the box (Sutherland–Hodgman, at most 4096 triangles, triangles facing away from the normal
  skipped), not three's `DecalGeometry`. Decal-local +Y is the surface normal; u follows local +X
  and v local +Z. A box that finds no surface yet (terrain still streaming) retries every 30
  Frames, up to 5 builds.
- Implementation note (E): the decal material reuses the toy material cache's `paper` entry for
  `color` (its uniforms and the toon lighting model), alpha-tests the texture at 0.5, draws with
  `renderOrder` 10 + `order`, polygon offset −1/−4 and no depth write. A failed texture logs
  TAE2017 once per Asset and draws nothing.
- Implementation note (E): `decalRotation` (normal plus spin to a quaternion) lives in
  `packages/engine/src/kit/decals/spawn_decal.ts`; `spawnDecal` fails with TAE9032 for a zero or
  non-finite normal.

---

## 17. Default Screens and settings Screens (UI-04, UI-15)

### 17.1 `@toyart/engine/screens`

```ts
export type DefaultScreenName =
  | "engine.menu.main" | "engine.menu.pause" | "engine.menu.settings" | "engine.menu.rooms" | "engine.menu.account";
export interface DefaultScreensOptions {
  readonly mainMenu?: boolean | { readonly titleKey?: string /* "game.title" */; readonly onPlay?: () => void | Promise<void> };
  readonly pause?: boolean;          // default true: ui.screens.openOn("pause", pause Screen)
  readonly roomBrowser?: boolean;    // default true when a net client exists
  readonly account?: boolean;        // default true when a net client exists
  readonly settingsTabs?: readonly SettingsTab[];  // default all five
  readonly replace?: Partial<Record<DefaultScreenName, ScreenDefinition<any>>>;
}
export type SettingsTab = "graphics" | "audio" | "controls" | "accessibility" | "language";
export interface DefaultScreens {
  readonly names: readonly DefaultScreenName[];
  open(name: DefaultScreenName, options?: { readonly player?: LocalPlayerSlot }): ScreenHandle;
  dispose(): void;
}
export function installDefaultScreens(game: BrowserGame | HeadlessGame, options?: DefaultScreensOptions): DefaultScreens;
export const MAIN_MENU_SCREEN, PAUSE_SCREEN, SETTINGS_SCREEN, ROOM_BROWSER_SCREEN, ACCOUNT_SCREEN: ScreenDefinition<...>;
```

- **Main menu** (`holdTicks: true` offline, not dismissible): title, Play (closes; runs `onPlay`,
  default `game.room.quickJoin()` when `multiplayer.mode` is not `off` and a net client exists,
  else nothing), Multiplayer (Room browser), Settings, Account. Shown once at start when enabled.
- **Pause** (`holdTicks: true` offline only): Resume, Settings, Multiplayer, Account, Leave Room
  (in a Room), Leave (for a non-slot-0 Menu Owner, M20 §5).
- **Room browser**: `game.room.list()` refreshed every 5 s while open (TUNED), one row per Room
  (level, players/max, join), join by Join Code, create (public/private), quick join; errors as
  localized toasts.
- **Account**: guest, sign in, create account, keep this guest account (upgrade), sign out, through
  `game.net.auth`; shows the signed-in name. Password fields are plain `<input type=password>`.
- **Settings**: a `tabStrip` of the five tabs; every control writes `game.settings.update(patch)`
  on change (keyboard, pointer, gamepad):
  - Graphics: Quality (`auto`/`low`/`medium`/`high`, `choiceStepper`), resolution scale (50–100 %,
    step 5, `sliderControl`).
  - Audio: six bus sliders (0–100 %), mono (`toggleControl`).
  - Controls: Binding Preset stepper, one row per rebindable Action with its current Bindings per
    device kind and a Rebind button (capture through `input.bindings.rebind`, Escape cancels,
    conflicts shown), reset all, gamepad Glyph style, haptics intensity.
  - Accessibility: reduce motion (system/on/off), readable font, camera shake, subtitles, captions,
    subtitle size, subtitle background, sound cues, UI Theme.
  - Language: every locale of the String Tables plus "Follow the browser" (`locale` removed).
- All text through String Tables: new engine keys `engine.menu.*` and `engine.settings.*` in
  `packages/ui/strings/en.strings.json` and `de.strings.json`.
- A Game replaces a default Screen by passing its own definition with the same name in `replace`,
  or by not installing that Screen.
- Implementation note (D): the main menu and pause definitions carry `holdTicks: true`;
  `installDefaultScreens` pushes a variant with `holdTicks: false` while `game.room.status` is not
  `"offline"` and re-registers the pause trigger whenever the Room status crosses between offline
  and online. A Game's replacement keeps its own `holdTicks`.
- Implementation note (D): "multiplayer on" for the default Play is read as a net client existing
  and `game.room.status !== "offline"` (the Room is offline exactly when `multiplayer.mode` is
  `off` or no server answers), so the Screens do not read the Project Definition.
- Implementation note (D): the Controls tab's preset, Rebind and reset go through
  `input.bindings.applyPreset`, `input.captureNext` + `input.bindings` and
  `input.bindings.reset()`; the settings store's existing Bindings write-back turns them into
  `input.bindings` settings (one write per change), so they persist and upload like the other
  controls without a second `settings.update`. Rebindable Actions are the `gameplay` context's
  Actions whose defaults are buttons; capture listens to keyboard, mouse and gamepad and is
  cancelled when the tab or Screen closes.
- Implementation note (D): a default Screen pushed by a Game without `installDefaultScreens`
  reads the Game through `linkedGame(world)` and offers no links to other default Screens. The
  Room browser's Room rows and Join Code row form one focus group (so an empty Room list never
  leaves an empty group, TAE9407); the action buttons are the second. The settings tab strip
  selects a tab on focus (automatic activation); the tab panel is the second focus group.
- Implementation note (D): ten engine keys were added beyond the seeded ones:
  `engine.menu.failed` (the failure toast), `engine.settings.preset.{default, gamepadLeftHalf,
  keyboardLeftHand, keyboardRightHand}`, `engine.settings.glyphStyle.{numbered, position}` and
  `engine.settings.theme.{style, diorama, storybook}`. A Game's own Binding Preset `<name>` is
  labelled by the key `engine.settings.preset.<name>`, which the Game adds to its String Tables.
- Implementation note (D): `installDefaultScreensWith(host, options)` (internal, not exported from
  `@toyart/engine/screens`) takes an explicit host with a fake `game.room`, `game.net.auth`, Local
  Players and interval timers; the default Screen tests use it.
- Implementation note (review): the Controls tab works on the Menu Owner's Input (changes by
  slots other than 0 last for the session; M20 §16). Rebind captures a mouse button by a pointer
  down on the row's keyboard-and-mouse cell (marked `data-toy-capturing` while it waits); a click
  anywhere else cancels. The default main menu is pushed without `holdTicks` and holds Ticks
  through its own hold that follows the Room status while it is open, which replaces the first
  note D above for the main menu. A pause Screen opened by its trigger is tracked and closed on a
  Room join and on `dispose()`. A failed import of the connection Screens chunk is retried on the
  next use. The Account Screen clears typed credentials once they are used and when the section
  changes.

### 17.2 Control widgets in `@toyart/ui`

```ts
export function sliderControl(
  ui: UiRuntime,
  options: {
    labelKey: string;
    min: number;
    max: number;
    step: number;
    value: Selector<number>;
    format?: (value: number) => string;
    onChange(value: number): void;
  },
): HudWidget;
export function toggleControl(
  ui: UiRuntime,
  options: { labelKey: string; value: Selector<boolean>; onChange(on: boolean): void },
): HudWidget;
export function tabStrip<T extends string>(
  ui: UiRuntime,
  options: {
    tabs: readonly { id: T; labelKey: string }[];
    value: Selector<T>;
    onChange(id: T): void;
  },
): HudWidget;
export function menuList(
  ui: UiRuntime,
  options: {
    items: readonly { id: string; labelKey: string; disabled?: Selector<boolean> }[];
    onPress(id: string): void;
  },
): HudWidget;
```

Native semantics (`role="slider"` with `aria-valuetext`, `role="switch"`, `role="tablist"`,
buttons), focusable in Screen focus groups, left/right adjust sliders by `step`, styled by the UI
Theme (`.toy-slider`, `.toy-toggle`, `.toy-tabs`, `.toy-menu-list`).

- Implementation note (D): the controls' CSS is not part of `BASE_CSS`; the first control a
  UiRuntime builds appends one `<style data-toyart-controls>` to the Overlay root
  (`ensureControlCss`), so Games that never build a control do not ship it. Sliders also take
  Home/End/PageUp/PageDown and pointer drag; menu/left/right step them through a value-control
  registry in `ui.navigation` (`registerValueControl`), the same path the `choiceStepper` uses.
  Invalid options (non-finite or `min >= max`, a non-positive `step`, fewer than two tabs, no menu
  items) throw TAE9410.

### 17.3 Headless

`installDefaultScreens` works with the UI test document (M05 fake): Screens mount and controls
respond to synthetic events, so the settings tests run headless.

### 17.4 Settings v3 and resolution scale

- `settingsFormat` formatVersion 3: `graphics: { resolutionScale: number }` (0.5–1, multiples of
  0.05, default 1). Migration `settingsV2ToV3` adds the default. Adopting an Account copy reads the
  new unit like the others (an invalid value keeps the local one).
- `renderer.resolutionScale` (browser renderer): multiplies the device pixel ratio after the
  Quality Preset's `pixelRatioCap`; applies on the next Frame without re-creating the renderer
  (canvas size only). The settings applier sets it; a URL `?resolution=` is not added.
- Implementation note (D): the scale lives in `packages/render/src/backend/resolution_scale.ts`
  (`clampResolutionScale`, `scaledPixelRatio(cap, scale)`); the browser backend applies it with
  `renderer.setPixelRatio` on the next resize pass. Besides the backend folder, `renderer.ts` (the
  `resolutionScale` property) and `renderer_facade.ts` (holding the scale until the backend
  exists) changed. A value off the 0.05 grid fails validation; a headless renderer stores it.
- Implementation note (D): `settings.attach` keeps its earlier applier only when every member of
  the new target is the same object as before (it used to compare the target object), so tests and
  Games can re-attach with a different renderer or audio target.

---

## 18. Protocol v6 and the server

### 18.1 `protocol/schema.ts` (engine protocol version 6)

| Tag | Kind           | Name                         | Fields                                                                                                                                  |
| --- | -------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 114 | Game Action    | `PickUp`                     | request `netId: uint32`; result `itemId: string(64)`, `count: int32`; errors §22                                                        |
| 115 | Game Action    | `ChooseDialogue`             | request `dialogue: string(128)`, `node: string(64)`, `choice: string(64)`, `speakerNetId: uint32`; result `next: string(64)` ("" = end) |
| 116 | Game Action    | `BuildPlace`                 | request `prefab: string(128)`, `xMm, yMm, zMm: int32`, `yawMdeg: int32`; result `stableId: string(512)`                                 |
| 117 | Game Action    | `BuildRemove`                | request `stableId: string(512)`; result empty                                                                                           |
| 118 | Game Action    | `Defeat`                     | request `netId: uint32`; result empty                                                                                                   |
| 152 | Game event     | `FlagsChanged`               | `scope: enum(world, player)`, `full: bool`, `flags: array(FlagValue{name: string(64), value: int32}, 256)`                              |
| 153 | Game event     | `WorldTransformationStarted` | `id: string(128)`, `serverTick: uint32`, `startTimeMs: int64`                                                                           |
| 154 | Game event     | `ItemPickedUp`               | `netId: uint32`, `playerId: int32`, `itemId: string(64)`, `count: int32`                                                                |
| 155 | Game event     | `Defeated`                   | `netId: uint32`, `byPlayerId: int32`                                                                                                    |
| 160 | Entity message | `Damage`                     | `amount: float32`, `kind: string(32)`, `kx, ky, kz: float32` (knockback), `stunS: float32`, `source: string(512)`                       |
| 203 | Critical Data  | `WalkableData`               | `cellSizeMm: int32`, `width: int32`, `depth: int32`, `cells: bytes(65536)`                                                              |

`protocolVersion` 6; tags only appended; `deno task codegen` regenerates every `*.g.ts`/`*.g.cs`.
Engine Entity message tags live in the engine range 100–199 (160 is the first).

- Implementation note (seed): the generated Critical Data descriptor is exported as
  `WalkableDataDescriptor` (payload type `WalkableData`), like the M12 descriptors. `PickUp` and
  `Defeat` bound `netId` to min 1; `WalkableData` bounds `cellSizeMm` to 250–2000 and
  `width`/`depth` to 1–256. Every action declares its errors (codes and `engine.kit.*` keys, plus
  `engine.inventory.full` and the edit errors for Build Mode). The TS engine codegen header now
  imports `defineEntityMessage`, `EntityMessageDescriptor` and `GameErrorDef` (first engine Entity
  message and first engine action errors). The C# code for TAE8974 is
  `ToyArtErrorCodes.DefeatNotOwner` (`NotOwner` already names TAE8906); the Game error stays
  `EngineGameErrors.NotOwner`.

### 18.2 Events to clients

- `FlagsChanged`: on join (both scopes, `full: true`), then at the end of every Tick in which Flags
  changed (`full: false`, the changed names; world scope to every member, player scope to that
  Player).
- `WorldTransformationStarted`: to every member in the Tick `Start` is called; to a joining member
  for each transformation still running (original `startTimeMs`).
- `ItemPickedUp`, `Defeated`: to every member in the Tick they happen.

### 18.3 Built-in actions (`Gameplay/Internal/KitActions.cs`, registered with the built-ins)

| Action           | Checks (in order) → error                                                                                                                                                                                                                                                                                                       | Effect                                                                                                                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PickUp`         | Entity exists and is not picked up this Tick → TAE8966 `engine.kit.gone`; its content (Level entry, else its Prefab root) has `collectible` → TAE8968; Player Character placed and within `collectRadiusM` + `Gameplay:PickupTolerance` (1.5 m, TUNED) → TAE8967 `engine.kit.tooFar`; `Inventory.CanAdd(item, count)` → TAE8935 | despawn (persisted removal through the Edit Layer when the Game World persists and `respawnS` is 0; transient despawn and a respawn timer otherwise), `Inventory.Add`, `ItemPickedUp`, same Tick |
| `ChooseDialogue` | document `dialogue` exists in content → TAE8969; node and choice exist → TAE8970; speaker (when ≠ 0) exists and within `Gameplay:DialogueRange` (4 m, TUNED) → TAE8967; choice conditions hold on server Flags → TAE8971 `engine.kit.conditionsFailed`                                                                          | apply effects to Flags, answer `next`                                                                                                                                                            |
| `BuildPlace`     | `prefab` registered with `AddBuildable` → TAE8972; edit permission (SEC-18, `OpenWorld:EditPermission`) → TAE8951; position within `Gameplay:BuildRange` (8 m, TUNED) of the Character → TAE8967; quota → TAE8952; `IBuildRules.Check` (cost) → its error                                                                       | `Edits.Place(prefab, ...)`, charge the cost (`Inventory.Remove`), answer the Stable ID                                                                                                           |
| `BuildRemove`    | Entity placed by Build Mode (Edit Layer op with `builtBy`) → TAE8973; permission → TAE8951; range → TAE8967                                                                                                                                                                                                                     | `Edits.Remove`, refund per `IBuildRules`                                                                                                                                                         |
| `Defeat`         | Entity exists → TAE8966; caller is its Owner → TAE8974                                                                                                                                                                                                                                                                          | transient despawn, Spawner slot freed, `Defeated`                                                                                                                                                |

`EditKitPiece`/`EditTerrain` gain the `Gameplay:BuildRange` check (0 turns it off; default 8 m only
for Player calls, never for editors in Edit Mode) and the `IBuildRules` hook.

- Implementation note (review): TAE8971 also answers a node the Player cannot be at: one not
  shown from `start` or from the node the server answered last for that Player and dialogue
  (`PlayerGameplay.DialogueNodes`), following line `next`s and choices without conditions and
  effects, and skipping nodes whose conditions fail. The server reads the document's `start`. A
  dialogue id the content does not have is neither cached nor logged as a warning (only documents
  that exist but are invalid are cached and reported once).

### 18.4 Server APIs (`ToyArtEngine.Server.Gameplay`)

```csharp
public interface IGameRoom   // additions
{
    IWorldFlags Flags { get; }
    IWorldTransformations Transformations { get; }
}
public interface IRoomPlayer { IWorldFlags Flags { get; } }   // player scope (in the Player Save; a guest seat shares its primary Player's)

public interface IWorldFlags
{
    int Get(string name);                       // missing → 0
    void Set(string name, int value);           // TAE8975 for an invalid name or more than 256 Flags
    int Add(string name, int delta);            // saturating int32, returns the new value
    IReadOnlyDictionary<string, int> All { get; }
}

public interface IWorldTransformations
{
    /// <summary>Starts a transformation for every member in this Tick; false when the Flag is already set (idempotent).</summary>
    bool Start(string transformationId);        // TAE8976 when the document does not exist
    IReadOnlyList<string> Running { get; }
}

public interface IRoomEntities  // additions
{
    uint Spawn(string prefab, Vector3d position, QuaternionD? rotation = null, SpawnOptions? options = null);  // transient networked Entity
    bool Despawn(uint netId);                   // transient despawn (Level Entities return on the next Room start)
}
public sealed record SpawnOptions(bool Delegated = true, bool Transferable = false, string? StableIdPrefix = null);

public interface IInventory { bool CanAdd(string itemId, int count); }   // addition

public interface IBuildRules
{
    ValueTask<GameError?> CheckAsync(BuildContext context);   // null = allowed
    void Charge(BuildContext context);
    void Refund(BuildContext context);
}
public sealed record BuildContext(IGameRoom Room, IRoomPlayer Player, string What, Vector3d Position, bool Removing)
{
    public IReadOnlyList<(string ItemId, int Count)>? Charged { get; init; }   // a removal's recorded charge (review note)
}

public static class ToyArtGameplayExtensions  // additions
{
    public static ToyArtEngineBuilder AddBuildable(this ToyArtEngineBuilder builder, string prefab, params (string ItemId, int Count)[] cost);
    public static ToyArtEngineBuilder AddBuildRules<TRules>(this ToyArtEngineBuilder builder) where TRules : class, IBuildRules;
}
```

- **Flags persistence:** migration `0006_flags.sql` adds `world_flags(world_id, name, value,
  primary key(world_id, name))`; world Flags load with the Game World and flush with its Edit Layer
  (10 s, shutdown). Without persistence they live as long as the Room. Player Flags are stored in
  `IPlayerData` under `flag.<name>` (int32 codec) and saved with the Player Save.
- **Server Spawners** (`Rooms/Room.Spawners.cs`): the server's Level reader collects Level entries
  with a `spawner` Component (fields as §11) into `LevelInfo.Spawners`; the Room runs the same
  schedule as `spawn_schedule.ts` each Tick (shared fixture `schemas/fixtures/spawn-schedule.json`
  checked by both TS and C# tests), spawning with `Entities.Spawn(prefab, ..., new SpawnOptions(
  Delegated: true))`. An Entity counts as gone when despawned (`Defeat`, Level change).
- **Transformations:** the server reads `worldTransformation` documents by Asset ID through
  `IContentDocuments` (cached), sets the world Flag at start, keeps running ones until their length
  passes.
- **Content reads:** dialogue, transformation and collectible data are read from Project content by
  the server (Level entry, then Prefab root), never from client state (invariant 5).
- Implementation note (C1): the interface additions (`IGameRoom.Flags`/`Transformations`,
  `IRoomPlayer.Flags`, `IRoomEntities.Spawn`/`Despawn`, `IInventory.CanAdd`) are default interface
  members that throw `NotSupportedException`, so existing implementations outside the engine keep
  compiling; the engine's own views implement all of them.
- Implementation note (C1): the options live in `ToyArt:Gameplay` (`GameplayKitOptions`:
  `PickupTolerance` 1.5, `DialogueRange` 4, `BuildRange` 8; finite and ≥ 0, a range of 0 turns its
  check off). The build range measures from the placed Player Character (an unplaced one is
  TAE8967), horizontally for terrain brushes; Project editors (`IProjectEditorCheck`, else the
  Critical Live Preview permission) are exempt for `BuildPlace`/`BuildRemove` as well as for
  `EditKitPiece`/`EditTerrain`.
- Implementation note (C1): Build Mode marks its `place` op with the reserved Edit op entry
  `$builtBy` (the building Account id in UTF-8, `EditOpPayloads.BuiltByEntry`). Like `$terrain` and
  `$kitPiece` it is stored with the op and never sent to clients or set on the Entity (Component
  names never start with `$`). `BuildRemove` takes no quota token (the table lists none) and any
  Player with permission may remove any build. `BuildContext.What` is the Prefab for
  `BuildPlace`/`BuildRemove`, `kitPiece:<kit>/<piece>` and `terrain:<mode>` for the edits; removing
  an empty Kit Piece cell (no op) neither charges nor refunds. The default `IBuildRules` charges the
  `AddBuildable` cost of `What`, so a Game may also price `kitPiece:…` keys; refunds use the charge
  recorded with the build (review note below), not the current price.
- Implementation note (C1): `Defeat` accepts the caller or the primary Player of its guest seat as
  the Owner (an Owner of 0 is nobody); it refuses Player Characters as TAE8966.
- Implementation note (C1): a picked-up collectible whose `respawnS` > 0 comes back as the same
  Level Entity (same Stable ID, Prefab and `networked` settings) at the position it had when
  picked up. A persisted removal falls back to a transient despawn when the Edit Layer refuses it
  (TAE8940, or a Chunk that is not loaded). A Level entry's `collectible` merges over its Prefab
  root's field by field; a Prefab spawned at runtime uses its root's collectible, read once per
  Room through the Level catalog. A `spawner` is read from the Level entry itself.
- Implementation note (C1): a dialogue document is read off the Room thread on first use and then
  cached for the Room's life; a missing or invalid one answers TAE8969; an invalid one logs its
  problem once, and a missing one is not cached (§18.3 review note).
  A `worldTransformation` document is read synchronously on the first `Start` of its id (then
  cached); an invalid one is TAE8976 like a missing one. Effects that would break the 256-Flag
  limit answer TAE8923 (`engine.errors.gameActionFailed`); effects applied before stay.
- Implementation note (C1): Player Flags are engine entries of the Player's Game data and bypass
  its 64-character key and 256-entry limits (they have their own 256-Flag limit). World Flags of a
  Room without persistence survive Level changes within the same Room; an Open World Room loads
  them with `IWorldStore.LoadFlagsAsync` (its default reads the whole Game World).
- Implementation note (C1): server Spawners ignore `signal` (the server has no Signals yet), do
  not rotate point or area offsets by the Spawner's rotation (the spawn takes the Spawner's
  rotation) and set no `spawnedBy` Component on their spawns (the Room tracks it). A spawn's Stable
  ID is `<spawner id>-<n>`, or `t-<n>` when that would exceed 40 characters. Spawners restart with
  every Level activation; a spawn that fails stops its Spawner for that Level (TAE8977 logged).
- Implementation note (review): `<n>` is the Room's transient counter (a uint shared by every
  spawn, never reset), so a Spawner keeps its own id as the prefix only when `<id>-4294967295`
  fits in 40 characters (ids of at most 29 characters); a longer id uses `t-<n>` from the start.
- Implementation note (review): `BuildPlace` and a Player's `EditKitPiece` store the reserved op
  entry `$charged` (`EditOpPayloads.ChargedEntry`: the `What` and the `AddBuildable` cost at
  charge time, UTF-8 JSON) next to `$builtBy`. `BuildContext` gains
  `IReadOnlyList<(string ItemId, int Count)>? Charged { get; init; }`, set on removals to that
  record. A removal's `What` is the recorded one (a Kit Piece removal never prices the client's
  piece). `IBuildRules.Refund` is called only for ops with a record, never for Rule Handler or
  editor placements. The default rules refund exactly `Charged` and ask nothing of a removal in
  `CheckAsync`.
- Implementation note (review): a guest seat (Local Player 2-4) shares its primary Player's
  player-scope Flags: `FlagsChanged` carries no Local Player slot and the client's `flags`
  Resource has one player scope per connection, so every Local Player of a device reads and
  writes that scope (saved with the primary's Player Save). Separate per-slot player Flags would
  need a slot field appended to `FlagsChanged` and a per-slot player scope in the client's `flags`
  Resource and DialogueSession.

### 18.5 Client (`@toyart/net`, engine)

The v6 descriptors are generated; the engine exports `PickUp`, `ChooseDialogue`, `BuildPlace`,
`BuildRemove`, `Defeat`, `FlagsChanged`, `WorldTransformationStarted`, `ItemPickedUp`, `Defeated`,
`Damage` and `WalkableData` from `mod.ts` (descriptor objects only). The kit listens with
`game.actions.onEvent`. `game.critical` exposes the decoded `walkable` output of a Chunk like the
other critical outputs.

- Implementation note (seed): the descriptor value is `WalkableDataDescriptor` (see §18.1); the
  engine `mod.ts` also exports the v6 payload types.
- Implementation note (C2): `game.critical.walkable(chunk?)` returns a `CriticalWalkable`
  (`chunk`, `stepId`, `cellSizeMm`, `width`, `depth`, `cells`) for the Level's Chunk, or for any
  Chunk the `criticalData` store holds (an Open World's Active Chunks), ready for
  `walkableGridFromCritical(data, data.chunk)`; undefined without a walkable output. Results are
  cached per decoded Chunk, so `kit.nav` can compare by reference. It reads an output of kind
  `walkable`, or a `game` output of tag 203. Until `@toyart/net` decodes tag 203 as a built-in
  `walkable` output (requested at integration), the payload only decodes when a Game registers
  `WalkableDataDescriptor` with `registerCriticalData`.
- Implementation note (integration): `@toyart/net` decodes tag 203 itself into the built-in output
  kind `{ kind: "walkable", data: WalkableCells }` (core `critical_types.ts`; `WALKABLE_DATA_TAG`,
  TAE8119 when the cell count is not `width × depth`), so no Game registration is needed. The
  engine `mod.ts` exports the `CriticalWalkable` type.

---

## 19. The Game test kit (QA-16)

### 19.1 TS: `createTestWorld()` (`@toyart/engine/testing`)

```ts
export interface TestWorldOptions {
  readonly project?: ProjectDefinition; // its plugins, levelScripts, input and content folder
  readonly plugins?: readonly Plugin[];
  readonly level?: string | LevelDefinition; // default: project.startLevel
  readonly levels?: Readonly<Record<string, LevelDefinition>>;
  readonly seed?: number; // default 1
  readonly localPlayers?: 1 | 2 | 3 | 4; // joined at start, default 1
  readonly contentRoot?: string | URL; // default: the project's content folder
}
export interface TestWorld {
  readonly game: HeadlessGame;
  readonly world: World;
  step(ticks?: number): void; // default 1
  stepSeconds(seconds: number): void;
  press(action: string, options?: { readonly slot?: number; readonly ticks?: number }): void; // held for `ticks` (default 1) Ticks of the next step(s), then released
  hold(action: string, slot?: number): void;
  release(action: string, slot?: number): void;
  axis(name: string, x: number, y: number, slot?: number): void;
  player(slot?: number): EntityId; // the slot's Player Character; TAE9042 if none
  entity(stableId: string): EntityId; // TAE9042 if missing
  events<K extends keyof EventTypes>(name: K): readonly EventTypes[K][]; // captured since start or clearEvents
  clearEvents(): void;
  dispose(): Promise<void>;
}
export function createTestWorld(options?: TestWorldOptions): Promise<TestWorld>;
```

Built on `createGame({ headless: true })` with an injected input source per slot (no devices),
`onSystemError: "throw"`, assets loaded from the content folder through the file loader. Event
capture registers readers for every registered event lazily on first `events(name)` call and from
then on keeps payload copies.

- Implementation note (E): event capture opens one reader per registered event when the Test World
  starts (not on the first `events(name)` call), so `events(name)` returns everything since start
  as the signature comment says; an event type registered later is opened on its first
  `events(name)` call. Each call returns fresh `structuredClone` copies; unknown names fail with
  TAE1204.
- Implementation note (E): `step(n)` runs one Frame per Tick (`game.step(1)` n times) and drains
  the capture after each, so event backlogs never reach their cap. `stepSeconds(s)` runs
  `floor(s × tickRate)` Ticks.
- Implementation note (E): a `contentRoot` string resolves against `project.projectUrl`; the
  manifest `assets.manifest.json` there loads through `httpAssetSource` (Deno's `fetch` of `file:`
  URLs). `level` may name a key of `levels`. Slots 1 to n − 1 join as `{ kind: "none" }` Local
  Players (raising `localPlayers.max` when the project's is lower); injecting into a slot that has
  not joined fails with TAE9042.

### 19.2 C#: `RoomFixture` (`ToyArtEngine.Testing`, namespace `ToyArtEngine.Testing`)

```csharp
public sealed class RoomFixtureOptions
{
    public required string ContentRoot { get; init; }   // the Game's client/content folder
    public required string Level { get; init; }         // Level Asset ID
    public int TickRateHz { get; init; } = 20;
    public bool Persistence { get; init; }              // default false (in-memory SQLite when true)
    public Action<ToyArtOptions>? Configure { get; init; }
}

public sealed class RoomFixture : IAsyncDisposable
{
    public static Task<RoomFixture> StartAsync(RoomFixtureOptions options, Action<ToyArtEngineBuilder>? addGame = null);
    public IGameRoom Room { get; }
    public uint ServerTick { get; }
    public long NowMs { get; }                           // manual clock
    public FixturePlayer Join(string? displayName = null, int rttMs = 50);   // placed at the Level's spawn point, synced
    public void Tick(int count = 1);
    public void Advance(TimeSpan time);                  // ticks as many as fit
    public Task<GameActionOutcome<TRes>> CallAsync<TReq, TRes>(FixturePlayer player, GameActionDescriptor<TReq, TRes> action, TReq request);
    public void Disconnect(FixturePlayer player);
    public Task<CriticalChunkResult> GenerateAsync(ChunkKey chunk, string? recipe = null);   // Critical Generators in-process
}

public sealed class FixturePlayer
{
    public int PlayerId { get; }
    public IRoomPlayer Player { get; }
    public int RttMs { get; set; }
    public void MoveTo(Vector3d position);              // walks in steps the speed check accepts, one Tick each; throws when corrected
    public IReadOnlyList<T> Events<T>(GameEventDescriptor<T> gameEvent);
    public bool Owns(uint netId);
    public IReadOnlyList<uint> Owned { get; }
}
```

- No networking: fake clients on the internal Room seams (the engine test kit's approach), so
  ownership, delegation, Game Actions, events, Spawners and Flags run exactly as in a host.
- `ToyArtEngine.Testing` references `ToyArtEngine.Server` (InternalsVisibleTo it); same
  `VersionPrefix`; packed by `dotnet pack` with the other four; no test-framework dependency (it
  works with any runner).
- Implementation note (C2): the fixture composes `AddToyArtEngine` plus the Game's registrations
  on a slim `WebApplication` builder that is built but never started (the Game's `Program.cs`
  calls work unchanged). `RoomManager` is replaced by one without tick loops; only the persistence
  writer and the critical generation workers start. `StartAsync` runs the migrations and
  `GameplayServices.Validate`, so TAE8925 throws there as at a host's startup. Storage
  (`Persistence = true` included) is a temp-file SQLite database in a temp folder deleted on
  dispose, not `:memory:`: the engine opens one connection per operation, and each `:memory:`
  connection would get its own empty database. Engine logging is off.
- Implementation note (C2): the Room opens with the first `Join`; `Room` throws
  InvalidOperationException before it and `ServerTick` is 0. Later joins use `JoinRoom` with that
  Room's id. `Join` ticks until `RoomJoined` arrives (one Tick without off-thread loads, at most
  10 s of wall time), reports the RTT and ticks once more to place the Character at
  `RoomJoined.Spawn`. `NowMs` is `RoomFixture.StartTimeMs` (1000) + Ticks · 1000 / `TickRateHz`.
  `CallAsync` ticks until the result arrives and throws TimeoutException for a dropped call;
  `Disconnect` ticks once and `MoveTo` once per step (review: it walks in a straight line in steps
  within one Tick's speed allowance and throws InvalidOperationException when the Room corrects
  one); setting `RttMs` posts the report for the next Tick.
  `GenerateAsync` uses the Level Recipe's seed and overrides (another Recipe name gets that seed,
  or 0, and no overrides) and world id "". Additions to the signatures: `RoomFixture.Services`,
  `RoomFixture.StartTimeMs`, `FixturePlayer.CharacterNetId` and `FixturePlayer.Connected`.
- Implementation note (C2): the tests live in
  `server/tests/ToyArtEngine.Server.Tests/Testing/`, so `ToyArtEngine.Server.Tests.csproj` gains a
  `ProjectReference` to `ToyArtEngine.Testing`. The test packages were already pinned in
  `Directory.Packages.props` (`xunit.v3` 4.0.3, `Microsoft.NET.Test.Sdk` 18.12.0,
  `xunit.runner.visualstudio` 4.0.1).
- Implementation note (integration): the fake clients answer every `LevelChange` with
  `LevelReady` (applied on the next Tick), so a Level change reaches `LevelStart` and
  `IRoomHooks.OnLevelStartedAsync`. `RoomFixture` gains `void ChangeLevel(string level,
  LevelChangeReason reason = Change)`: it changes the Level as `IGameRoom.ChangeLevelAsync` would,
  ticks until every connected Player received `LevelStart`, places each Character at its new spawn
  with an owned update and ticks once more; a refusal throws the `ToyArtException` (TAE8932,
  TAE8958).

### 19.3 Templates

Every template (the base `toyart-game` and the three starters) contains:

- `client/src/*_test.ts` using `createTestWorld` (base: one example test; starters: their own).
- `Server.Tests/ToyGame.Server.Tests.csproj` (xUnit v3, references the Server project and
  `ToyArtEngine.Testing`) with RoomFixture tests; `ToyGame.slnx` lists it; the template's
  `Directory.Packages.props` pins the test packages.
- Implementation note (F1a): the template turns central package management off
  (`Directory.Packages.props` only sets `ManagePackageVersionsCentrally=false`) and pins versions
  in each `PackageReference`, so `Server.Tests/ToyGame.Server.Tests.csproj` pins `xunit.v3`,
  `Microsoft.NET.Test.Sdk` and `xunit.runner.visualstudio` there, at the engine's
  `Directory.Packages.props` versions (`tools/template/template_server_project_test.ts` keeps them
  equal), and references `ToyArtEngine.Testing` at `TOYART_ENGINE_VERSION`. The csproj writes the
  absolute path of `../client/content` into an `AssemblyMetadata` attribute
  (`ToyGame.ContentRoot`) that `GameContent.Root` reads, so `RoomFixtureOptions.ContentRoot` works
  from any working directory. The base template's tests are `MarbleRulesTests.cs` (`CollectMarble`
  in and out of reach and twice, `DropMarble` empty and after a collect, the event to a second
  Player).
- Implementation note (F1a): xunit.v3 under `dotnet test` on the .NET 10+ SDK needs Microsoft
  Testing Platform mode, so the template's `global.json` gains `"test": { "runner":
  "Microsoft.Testing.Platform" }` (as the engine's has), and the smoke runs `dotnet test --solution
  <Game>.slnx`.
- Implementation note (F1a): the base template's client test is `client/src/playroom_test.ts`
  (`createTestWorld({ project: gameProject })`: walk Player 1 into marble 1, which is collected and
  despawned); its `createGame({ headless: true })` tests stay. The base template does not adopt
  `installDefaultScreens` (§19.3 and §20 do not ask for it); a template that does adds a
  `game.title` key to its String Table (TAE9502 otherwise).
- Implementation note (F1a): a Game that imports `@toyart/engine/kit` and augments
  `ComponentTypes`, `ResourceTypes` or `EventTypes` on `"@toyart/engine"` fails `deno check`:
  TypeScript then drops the kit's augmentations of `"@toyart/core"` (`entity.collectible`, the
  `transformations` Resource). The templates therefore augment the type maps on `"@toyart/core"`,
  the module that declares them (`InputActions` stays on `"@toyart/engine"`, which is safe), and the
  `@toyart/engine` module comment now says so. The demo and sandbox, which do not import the kit,
  keep their `"@toyart/engine"` augmentations.

---

## 20. Starter templates (DIST-06)

### 20.1 Overlay packing (ADR 0106)

- `templates/content/toyart-<starter>/` contains `.template.config/` (identity
  `ToyArtEngine.Templates.<Starter>`, its short name, `sourceName: "ToyGame"`, the same symbols as
  the base) and exactly the **overlay paths**: `client/src/`, `client/content/`,
  `client/toyart.project.ts`, `protocol/`, `Server/Rules/`, `Server/Generated/`, `Server.Tests/`,
  `README.md`.
- `ToyArtEngine.Templates.csproj` packs each starter's own files plus every base template file not
  under an overlay path into `content/toyart-<starter>/`. `templates/overlay_test.ts` checks that
  each starter has every overlay path and nothing else outside `.template.config/`.
- Starters use engine primitives, Kit Pieces and Recipes only: no binary source assets.
- `deno task codegen` regenerates every template's Game protocol; `deno task check`, `test`,
  `lint` and `fmt` cover `templates/content/*/client/`; `deno task assets:import` imports every
  template Project.
- Implementation note (F1a): `ToyArtEngine.Templates.csproj` lists the overlay paths once
  (`_StarterOverlayPaths`), finds the starters by their `.template.config/template.json` (every
  template folder but `toyart-game`) and adds the shared base files once per starter in a target
  before `_GetPackageFiles`; the lockstep `EngineVersion` check runs on every `template.json`.
  `templates/overlay_test.ts` also checks that the pack's list equals the test's, that each starter's
  `template.json` equals the base's but for `identity`, `shortName`, `name`, `description` and
  `classifications` (and its `dotnetcli.host.json` equals the base's), and that each starter
  provides what shared base files name: `client/main.ts` imports `gameProject` from
  `./toyart.project.ts`, `gameUiPlugin` from `./src/ui/game_ui_plugin.ts` and `connectOnline` from
  `./src/online.ts`, and `ToyGame.slnx` lists `Server.Tests/ToyGame.Server.Tests.csproj`. The starters
  start as copies of the base overlay; their identities are `ToyArtEngine.Templates.Sidescroller`,
  `.Topdown` and `.Openworld`.
- Implementation note (F1a): every template's Project keeps the name `toygame`: `sourceName`
  turns it into the Game's name, which must equal the shared `Server/appsettings.json`
  `ToyArt:Project:Id`. `findProjects` (`tools/assets/projects.ts`) therefore finds every
  `templates/content/*/client/toyart.project.ts` and checks name uniqueness only for the other
  Projects; tool output names template Projects `toygame (<template>)` (`projectLabel`).
- Implementation note (F1a): `deno task check` and `test` run `deno task check:templates` and
  `test:templates` (`tools/template/template_clients.ts`): each template client is its own `deno`
  program with `templates/check.deno.json` (the templates declare the same Components), run in
  parallel. `templates/overlay_test.ts` runs with the package tests. The root `deno.json` excludes
  `templates/` and re-includes `templates/*.ts` and each template client folder by name (an exclude
  negation with a `*` matches nothing in Deno 2.9), so a new starter adds its line there; `lint`,
  `fmt` and `fmt:check` take `templates/content/*/client/`. `protocol/codegen.ts` generates the Game
  protocol of every `templates/content/*/protocol/schema.ts` (`templateGames()`).

### 20.2 The starters

| Starter               | Perspective  | Content                                                                                                                                                                                                                                                                 | Server rules                                                                     |
| --------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `toyart-sidescroller` | sideScroller | 3 short Levels (`level.meadow-1..3`) joined by `levelPortal`s; `patrol`+`stompable`+`contactDamage` enemies (networked, delegated) incl. one Spawner; checkpoints; collectibles (`coin`); hearts HUD; default Screens                                                   | built-ins only (PickUp, Defeat); a `LevelComplete` event example                 |
| `toyart-topdown`      | topDown      | a generated Level (Recipe with `layout`, `placements`, `walkable`); a gardener NPC with `npcBrain` (`pathTo` a point across the Level); a dialogue with a choice that sets world Flag `metGardener`; collectible items (`key`, `flower`) via PickUp; a door on a Signal | built-ins; a Rule Handler `OpenGate` that requires the `key` item                |
| `toyart-openworld`    | thirdPerson  | the Open World Level (M13); Build Mode with a Kit Piece palette and two buildable Prefabs (cost in `wood`); `wood` collectibles; a bell Interactable whose Game Action `RingBell` starts `transformation.spring` (style blend, music layer, confetti)                   | `AddBuildable` + `IBuildRules` cost; `RingBellHandler` → `Transformations.Start` |

Each starter's tests (its own, run by template smoke):

- sidescroller: TS — stomp defeats an enemy, contact damage and checkpoint respawn, collect coins,
  portal to Level 2; C# — two Players: enemies get a delegated Owner and hand over on disconnect;
  `Defeat` by a non-Owner is refused.
- topdown: TS — the NPC reaches its target with a path over the walkable grid; dialogue choice sets
  the Flag offline; C# — `ChooseDialogue` sets `metGardener` and a second Player receives
  `FlagsChanged`; `PickUp` refused out of range and for a gone Entity, granted in range.
- openworld: TS — Build Mode places a Kit Piece offline; ringing the bell offline plays the
  transformation (style transition started, music layer on, particles emitted); C# — `BuildPlace`
  refused without permission (`EditPermission: None`) and charges the cost; `RingBell` sends
  `WorldTransformationStarted` to both Players in the same Tick.
- Implementation note (topdown): the garden Level `level.garden` names the Recipe `garden.maze`
  (`layout`, `placements` with boulders and `spawns: 0`, `walkable`; no terrain step) with seed 7;
  an authored lawn box gives the ground, a Level `spawnPoint` in the start room takes precedence
  over Critical spawns (generated spawns fell into the room behind the gate), and the gardener,
  key, flowers and gate sit at positions that fit the rooms of seed 7. The gardener has no
  `characterController` (the kit moves his transform) and is `networked` with simulation
  `delegated`; the Project replicates `npcBrain`.
- Implementation note (topdown): the server has no Signals, so the door is driven by a world Flag:
  `OpenGate` (Game Action 10001, error `TOY1101` `game.errors.needKey`) checks the `key` item and
  sets the world Flag `gateOpen`; the Game's System `gateFromFlag` sets the gate's `signalMover`
  Signal from it on every client (offline the client applies the same rule through `kitItems` and
  `flags.set`). The key is not consumed and `OpenGate` has no range check.
- Implementation note (topdown): headless and offline there is no Critical Data, so the TS NPC test
  adds `client/src/testdata/garden_walkable.json` (the `walkable@1` output of `level.garden` at
  1 m, a cell walkable when all four 0.5 m cells are) to `navMap`; the C# test
  `GardenWalkableTests` regenerates the Walkable Data with `RoomFixture.GenerateAsync` and fails
  when the file no longer matches. The C# tests walk Players in 2 m steps half a second apart, so
  Room time passes on the way (`FixturePlayer.MoveTo` itself walks in accepted steps). The starter
  opens the engine's `PAUSE_SCREEN` with `ui.screens.openOn` instead of `installDefaultScreens`
  (no main menu, so nothing delays the automatic Room join).

- Implementation note (sidescroller): a Level portal is a local Level switch in a Room (M10 D1
  note), so the starter's `client/src/room_portals.ts` turns `levelPortal.enabled` off while a Room
  is joined and calls `game.room.changeLevel(portal.level)` when the local Player enters one.
  `AddToyGameRules` sets `ToyArt:Realtime:LevelChange` to `AnyPlayer` unless the configuration sets
  it, so whoever reaches the portal moves the Room. `LevelComplete { completed, next }` (Game event
  10200) is sent by an `IRoomHooks.OnLevelStartedAsync` (`LevelCompleteHooks.cs`) when a Room starts
  a Level other than the one it played last; the Room's first Level sends nothing. The enemies are
  ladybugs (`prefab.ladybug`, a 0.6 m Character Controller on layer `npc`), the nest is a `spawner`
  on Meadow 2 (`maxAlive` 2, `total` 6). The default Screens are installed with `mainMenu: false`
  (the Game auto-joins a Room and plays at once) from `connectOnline`, which the shared `main.ts`
  calls with the Game handle. Extra tests beyond the list: the Room portal (TS), the nest spawning
  two delegated ladybugs (C#) and `LevelCompleteHooks` (C#), through a Room with
  `RoomFixture.ChangeLevel` (§19.2 integration note) and against a stand-in `IGameRoom` for the
  per-Room bookkeeping.

- Implementation note (openworld): the starter's Level is `level.meadow` (the M13 Recipe
  `openworld.meadow`, perspective `full3d`, a `thirdPerson` Character); its home Chunk holds a camp
  deck whose top (3 m) sits just above the generated ground, the bell and six logs. The bell and the
  logs are networked with `simulation: "server"`, so `RingBellHandler` checks the reach (3 m) against
  the bell's server position and `PickUp` reads the `collectible`; a log returns after 30 s. The cost
  in wood uses the default `IBuildRules` (the `AddBuildable` costs: crate 2, barrel 3); Kit Pieces
  (picket fence, stone wall, stone path) are free, so editors' Kit brush is never charged. The
  palette's Prefabs are single-Entity (`prefab.crate`, `prefab.barrel`). A `game` Resource
  `building` holds Build Mode, created on the first B press from a factory that `connectOnline`
  sets (a System has no Game handle). The music layer is `sparkle` of the `cozy-village` Music Style
  played by a `musicZone` over the camp. In the C# tests, `RoomFixture` loads an Open World Chunk
  only once a Player Character stands near it, so the tests tick until the bell exists, and they walk
  in 2 m steps (`FixturePlayer.MoveTo` walks in steps within the speed allowance, about 3.6 m per
  Tick, by itself). The offline TS tests run on the home Chunk only (TAE9025 and TAE9021 are
  warnings).

### 20.3 Template smoke and CI

- `deno task template:smoke --template <shortName>` (default `toyart-game`): the game name is
  derived per template; steps add `test` (`dotnet test` of the generated solution, then
  `deno task test` in `client/`) in run mode after `check`. The browser boot check (QA-15) runs for
  every template: ready, Room join, F1 toggles, no console errors; the base template keeps its
  `yard` and `openworld` checks.
- CI job `template` becomes a matrix over the four short names (each ≤ 10 min); `template-aot`
  stays on the base template only.
- If adding the starters' client tests pushes the `deno` job over 9 minutes, the template client
  tests move to their own job.
- Implementation note (F1a): they moved. The `deno` job took about 8.9 minutes before M16, and M16
  already adds the kit, screens, nav and test-kit tests to it; four template clients add four more
  type-checked test programs (about 5 s locally in parallel, more on a cold runner). The new job
  `template-clients` runs `deno task test:templates`; the `deno` job's `deno task ci` sets
  `TOYART_SKIP_TEMPLATE_CLIENT_TESTS=1`, which makes `test:templates` skip (it still type-checks
  every template client through `check:templates`). The `template` matrix jobs run each template's
  tests again inside the generated Game.
- Implementation note (integration): the `deno` job still would not fit. On pull requests it took
  8.9 minutes before M16, 5 min 45 s of it the unit tests (5006 tests); M16 brings them to 5286
  and adds the examples and three template client type-check programs and the examples build,
  about 10.5 minutes in all. `deno task ci` is now `deno task ci:static && deno task test && deno
  task e2e`; the `deno` job runs `ci:static` (everything but the unit tests and e2e, about 3.5
  minutes) and the new `unit-tests` job runs `deno task test` with
  `TOYART_SKIP_TEMPLATE_CLIENT_TESTS=1` (about 7 minutes). `e2e_shards_test.ts` checks the split.
- Implementation note (F1a): the argument parsing and step list moved to
  `tools/template/template_smoke_arguments.ts`. The browser step starts the Game server with
  `--ToyArt:Dev:ViteUrl` and two extra `ViteArguments` (`--port <free port>`), so its Vite never
  uses the fixed 5173; with the per-run temp folder (feed, custom hive, NuGet and .NET CLI folders,
  the Game) smoke runs of different checkouts can run at the same time. The generated Game is
  `SmokeGame` for the base and `SmokeSidescroller`, `SmokeTopdown` and `SmokeOpenworld` for the
  starters; the boot check (ready, Room join within 10 s, F1 round trip, no console errors) runs
  for every template, the yard and Open World checks for the base only.
- Implementation note (review): `check:templates` also type-checks the base `client/main.ts` once
  per starter, in the starter's program, through a temp copy whose `./` imports point at the
  starter (`sharedMainShim` in `tools/template/template_clients.ts`). `templates/overlay_test.ts`
  checks that the shared base files (AGENTS.md, CLAUDE.md, `client/main.ts`) name only files and
  Level or Prefab Asset IDs every generated Game has, that each starter exports what `main.ts`
  imports and has `AddToyGameRules` in `ToyGame.Server.Rules`, and that each starter's
  `Server.Tests/ToyGame.Server.Tests.csproj` and `GameContent.cs` equal the base's.
  `tools/template/template_lists_test.ts` keeps `TEMPLATE_SHORT_NAMES`, the CI `template` matrix
  and the root `deno.json` template client entries equal to the template folders. The CI job that
  sets `TOYART_SKIP_TEMPLATE_CLIENT_TESTS` is `unit-tests` (the F1a wording "the `deno` job"
  predates the integration split).

---

## 21. Examples (DEV-05)

- `apps/examples/`: a Project (`toyart.project.ts`, Vite, port 5175, `deno task dev:examples`,
  built by `deno task build` and e2e) whose page shows a list of examples and runs the one named by
  `?example=<name>`.
- One file per example in `apps/examples/src/examples/<name>.ts`, each under 300 lines, exporting
  `defineExample({ name, titleKey, doc, level: LevelDefinition, plugins, setup? })`, built from code
  Levels and engine primitives: `interactables`, `collectibles`, `checkpoints`, `logic-wiring`,
  `health-and-damage`, `npc-steering`, `pathfinding`, `spawners`, `platformer-enemies`, `dialogue`,
  `build-mode`, `world-transformation`, `decals`, `default-screens`.
- Each example has `<name>_test.ts` (headless, `createTestWorld`). `apps/examples/size_test.ts`
  fails when an example file exceeds 300 lines.
- `apps/examples/e2e/examples.e2e.ts` opens every example and checks ready and no console errors;
  its own CI shard `examples` (and the `rest` skip list).
- "One sample Game per Perspective" is the three starters (§20); the guide links both.
- Implementation note (F3): the whole kit is a Plugin of the examples Project
  (`plugins: [createKitPlugin()]`), because content documents (the crate Prefab, the bloom World
  Transformation) use kit Components and `assets:import` validates them; an example's `plugins`
  are its extra Plugins. `setup` is `(game: Game) => void | Promise<void>`, called after
  `game.start()` (Build Mode, decals, Default Screens). An unknown `?example=` logs a warning and
  shows the list. The e2e uses the sandbox's `SWIFTSHADER_FLAGS` and runs from the preview build
  (`SERVED_APPS` gained `examples` on port 4175, `TOYART_E2E_EXAMPLES_URL`). The tools tests that
  list Projects (`import_test`, `projects_test`, `schemas_test`) now include `examples`.
- Implementation note (F3): `deno task check` type-checks `apps/examples/` as its own program. In
  one program with the sandbox and demo, whose roots augment `@toyart/engine` first, the kit's
  later-discovered `declare module "@toyart/core"` augmentations are dropped (the M01 §3.1
  root-order effect) and the examples fail with about 230 errors. Retargeting the kit's
  augmentations to the engine module fixes `apps/` but breaks the engine's own test Plugin in
  `packages/`, so the task is split instead. `deno task test` (one program that starts with
  `packages/`) is unaffected, but `deno test apps/ tools/` alone meets it too. A generated Game
  that augments `@toyart/engine` and imports the kit can meet the same effect; a
  root-order-independent fix belongs to the kit's owners.

---

## 22. Errors

| Code    | Package | Name                               | When                                                                                      |
| ------- | ------- | ---------------------------------- | ----------------------------------------------------------------------------------------- |
| TAE9031 | engine  | Invalid kit option                 | `createKitPlugin` option out of range or unknown feature                                  |
| TAE9032 | engine  | Invalid kit Component data         | a kit Component fails its semantic checks (e.g. Spawner without points and zero area)     |
| TAE9033 | engine  | Unknown Signal source              | (warning) a `signalMover`/`spawner` names a Signal no source drives, once per name        |
| TAE9034 | engine  | NPC state unknown                  | `npcBrain.initial` or a transition `to` names no state                                    |
| TAE9035 | engine  | Damage to an Entity without health | (debug) `applyDamage` on an Entity without `health`                                       |
| TAE9036 | engine  | Kit Component not replicated       | (warning) online, a `KIT_REPLICATED_COMPONENTS` name missing from `multiplayer.replicate` |
| TAE9037 | engine  | Flags are server-owned online      | `flags.set` while in a Room                                                               |
| TAE9038 | engine  | Invalid Flag or Signal name        | name fails `FLAG_NAME_PATTERN`                                                            |
| TAE9039 | engine  | Invalid dialogue                   | a dialogue document fails validation (path in the message)                                |
| TAE9040 | engine  | Invalid World Transformation       | a transformation document fails validation                                                |
| TAE9041 | engine  | Transformation play online         | `transformations.play` while in a Room                                                    |
| TAE9042 | engine  | Test World lookup failed           | `TestWorld.player`/`entity` found nothing                                                 |
| TAE9043 | engine  | Build Mode unavailable             | `createBuildMode` without a palette, or an entry whose kit/prefab is unknown              |
| TAE9044 | engine  | Default Screen replaced wrongly    | `replace` entry whose name is not the key                                                 |
| TAE7601 | world   | Nav grid mismatch                  | `NavMap.add` of a grid with another `cellSize`, or invalid grid dimensions                |
| TAE2017 | render  | Decal texture unavailable          | (warning) the decal's texture failed to load, once per Asset                              |
| TAE9410 | ui      | Invalid control options            | `sliderControl` (min ≥ max, step ≤ 0), `tabStrip` (fewer than 2 tabs), `menuList` (empty) |
| TAE8966 | server  | Pickup target gone                 | §18.3                                                                                     |
| TAE8967 | server  | Too far                            | pickup, dialogue speaker or build range                                                   |
| TAE8968 | server  | Not collectible                    | §18.3                                                                                     |
| TAE8969 | server  | Unknown dialogue                   | §18.3                                                                                     |
| TAE8970 | server  | Unknown dialogue node or choice    | §18.3                                                                                     |
| TAE8971 | server  | Dialogue conditions failed         | §18.3                                                                                     |
| TAE8972 | server  | Not buildable                      | §18.3                                                                                     |
| TAE8973 | server  | Not removable                      | §18.3                                                                                     |
| TAE8974 | server  | Not the Owner                      | `Defeat` by a non-Owner                                                                   |
| TAE8975 | server  | Invalid Flag                       | bad name or more than 256 Flags in a scope                                                |
| TAE8976 | server  | Unknown World Transformation       | `Transformations.Start` with a missing document                                           |
| TAE8977 | server  | Invalid Spawner                    | a Level `spawner` entry the server cannot read (logged, Spawner skipped)                  |
| TAE9710 | tooling | Unknown template                   | `template:smoke --template` with an unknown short name                                    |

Engine keys and English/German text: `engine.kit.*` (errors, prompts), `engine.menu.*`,
`engine.settings.*`. Each code gets its `docs/errors.md` entry and catalog text.

### 22.1 Implementation notes

- Implementation note (seed): to keep opt-in text out of the eager bundle (§2.3), the new codes
  live in separate catalogs added to `tools/catalog.ts` and the errors catalog test:
  `packages/engine/src/kit/kit_errors.ts` (TAE9031–TAE9044, kit, default Screens and test kit),
  `packages/world/src/nav/nav_errors.ts` (TAE7601), `packages/render/src/decals/decal_errors.ts`
  (TAE2017) and `packages/ui/src/widgets/control_errors.ts` (TAE9410). TAE9033, TAE9035 and
  TAE9036 are level `warn`. TAE9710 lives in `tools/toolchain/toolchain_errors.ts` (copied to the
  template client). The server codes are in `ToyArtErrorCodes.cs`, the Game errors in
  `EngineGameErrors.cs` and the non-action factories in `ServerErrors.Kit.cs`.
- Implementation note (seed): Screen names such as `engine.menu.pause` match the I15 key scan, so
  the engine String Tables hold them as Screen titles: `engine.menu.main`, `engine.menu.pause`,
  `engine.menu.rooms` and `engine.kit.dialogue` (with `engine.menu.settings` and
  `engine.menu.account`, which were already labels).
- Implementation note (integration): those Screen titles, the `engine.menu.*` and
  `engine.settings.*` texts and the kit prompt and dialogue texts live in the opt-in engine tables
  `packages/engine/strings/{en,de}.strings.json` (§2.5), not the eager `@toyart/ui` tables. The I15
  key test accepts them only for code under `src/kit/` and `src/screens/`.

---

## 23. Tests, exit criteria, streams, ADRs, docs

### 23.1 Exit criteria → tests

| Exit criterion                                                                                          | Test                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI generates each variant, builds it, runs its own TS and C# tests and passes the QA-15 boot check      | CI `template` matrix (`template:smoke --template <name> --mode run`: `new`, `build`, `check`, `test`, `browser`); `templates/overlay_test.ts`                     |
| Side-scroller: 3 Levels, patrol/stomp enemies, checkpoints, collectibles; delegated enemies hand over   | starter TS tests (§20.2); starter C# `DelegatedEnemiesTests`; engine `kit/enemies/*_test.ts`; server `Authority/DelegatedSimulationTests.cs` (M10)                |
| Top-down: NPC path over Critical walkable data; dialogue choice changes a server Flag; validated pickup | `server/tests/.../Generation/Critical/WalkableGeneratorTests.cs` + Golden; `packages/world/src/nav/find_path_test.ts`; starter TS + C# tests; `KitActionTests.cs` |
| Open World: building with Kit Pieces under SEC-18; a transformation reaches all clients in one Tick     | `server/tests/.../Gameplay/BuildActionTests.cs`, `TransformationTests.cs`; starter tests; `packages/engine/src/kit/transformations/transformation_player_test.ts` |
| Every default setting applies immediately and persists per device and Account                           | `packages/engine/src/screens/settings/settings_screen_test.ts` (every control → store value → applied target → device storage → Account upload, with fakes)       |

- Implementation note (review): no class `DelegatedEnemiesTests` exists. The side-scroller's
  delegated enemies are tested in `templates/content/toyart-sidescroller/Server.Tests/LadybugTests.cs`
  (`ALadybugGetsADelegatedOwnerAndIsHandedOverOnDisconnect`, `OnlyTheOwnerMayDefeatALadybug`,
  `TheNestOnMeadow2SendsTwoDelegatedLadybugs`); read the table's "starter C#
  `DelegatedEnemiesTests`" as that file.

### 23.2 Streams

| Stream | Scope                                                                                                                                                                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seed   | §2 entries and registrations, `engine.gameLink`, `kit_components.ts` + `kit_events.ts` (definitions only), nav types, `decal` Component, protocol v6 in `protocol/schema.ts` + codegen, error codes reserved in catalogs; the tree type-checks |
| A      | Kit interaction and combat: §3.1–3.3 plugin assembly for its features, §4, §5 (client), §6 (incl. the level_fade glue), §7, §8, §12; tests and alloc gates                                                                                     |
| B      | Kit world: §3.4–3.5, §9, §10.2–10.3, §11 (client + `spawn_schedule` + shared fixture), §13 (incl. the `dialogue` format and Asset type), §14, §15 (incl. its format and Asset type), Asset Manifest v4; tests                                  |
| C1     | Server gameplay: §18.2–18.4 (built-in actions, Flags + migration, transient spawns, server Spawners using the shared fixture, defeats, transformations, build rules, `CanAdd`); C# tests                                                       |
| C2     | §10.1 `walkable@1` + Golden Hashes + catalog + `ICriticalWorld.TryGetWalkable` (`Rooms/RoomCriticalWorld.cs`, `OpenWorldCriticalWorld.cs`); §19.2 `ToyArtEngine.Testing` + RoomFixture + its tests; `Directory.Packages.props` pins            |
| D      | §17: `@toyart/ui` controls, `@toyart/engine/screens`, settings v3 + migration + fixture, `renderer.resolutionScale`, engine strings; tests (incl. the settings exit test)                                                                      |
| E      | §16 decals (Component wiring, lazy renderer, limits, fades) and §19.1 `createTestWorld`; tests                                                                                                                                                 |
| F1     | After integration: §20.1 overlay packing, §19.3 base template tests, template smoke `--template` + `test` step, CI matrix, codegen/check/test coverage of all templates; the side-scroller starter                                             |
| F2     | After integration (parallel to F1, only its two folders): the top-down and Open World starters                                                                                                                                                 |
| F3     | After integration: §21 examples app + e2e shard; guides `docs/gameplay-kit.md`, `docs/game-testing.md`; READMEs; `docs/features.md`, `docs/errors.md`, `CONTEXT.md`                                                                            |

Order: Seed, then A ∥ B ∥ C1 ∥ C2 ∥ D ∥ E in worktrees (A owns `src/kit/{interaction,pickups,
checkpoints,signals,combat,enemies}` and `src/glue/level_fade.ts`; B owns `src/kit/{flags,items,npc,
nav,spawners,dialogue,building,transformations}`, `packages/world/src/nav`, `packages/assets`; C1
owns `server/src/ToyArtEngine.Server/{Gameplay,Rooms (except the two critical world files),
Persistence,Storage,World}`; C2 owns `Generation/`, the two critical world files,
`server/src/ToyArtEngine.Testing`; D owns `packages/ui`, `src/screens`, `src/settings`,
`packages/render/src/backend/resolution_scale.ts`; E owns `packages/render/src/decals`,
`src/testing`), then integration (merge, `kit_plugin.ts` assembly, codegen, bundle measurement and
lazy split, the tree type-checks, every package's tests green, C# green), then F1 ∥ F2 ∥ F3. Each
deviation is recorded as an "Implementation note" in the section it changes.

### 23.3 ADRs and terms

| ADR  | Title                                                                                          |
| ---- | ---------------------------------------------------------------------------------------------- |
| 0103 | The gameplay kit is an opt-in engine entry: local rules offline, server-validated rules online |
| 0104 | Flags are server-tracked integers per Game World and per Player                                |
| 0105 | Walkable Data is a Critical Generator output and pathfinding runs on clients                   |
| 0106 | Starter templates are overlays on the base template                                            |
| 0107 | The Game test kit: `createTestWorld()` and `RoomFixture` in a fifth lockstep package           |
| 0108 | World Transformation Events start on the server clock; late joiners skip to the end state      |

CONTEXT.md terms: **Gameplay Kit**, **Interactable**, **Collectible**, **Checkpoint**, **Signal**,
**Spawner**, **Wave**, **Flag** (World Flag, Player Flag), **Dialogue** (Dialogue Node, Choice),
**Walkable Data**, **Nav Map**, **Build Mode**, **Buildable**, **Hit-Stop**, **Decal**, **Default
Screen**, **Test World**, **Room Fixture**, **Starter Template**, **Example**; **World
Transformation Event** updated (document, Flag, late join).

### 23.4 Doc updates

New guides `docs/gameplay-kit.md` (each kit feature with a snippet, offline vs online, replacing a
piece, starters and examples) and `docs/game-testing.md` (createTestWorld, RoomFixture, template
tests). Updates: READMEs of engine, world, render, ui, assets, net, `server/` and the templates
README (the four short names, overlay rule); `docs/features.md` status for the 20 features;
`docs/errors.md`; `CONTEXT.md`; `docs/architecture/overview.md` (engine entries, Testing package);
`docs/game-protocol.md` (RoomFixture now exists); `docs/critical-generators.md` (`walkable@1`).
The milestone page, `AGENTS.md` and the root `README.md` Status are written by the main session.

---

## 24. Deferred

- Behavior trees for NPCs (state machines only in M16); flow fields for crowds (WLD-16 mentions
  them); baking walkable grids for hand-authored Levels from physics.
- Picking up Critical placement objects with `loot` (PROC-30) through `PickUp`; Saves of offline
  progress (items, checkpoints).
- Material swaps in World Transformation Events beyond Component patches; reversible
  transformations.
- Per-Local-Player settings and Bindings (M20 §16 stands); touch layout in the settings Screen (M18);
  text scale, colour-blind palettes, high contrast (M18).
- Native AOT publish of the starters in CI (`template-aot` stays on the base template).
- Crafting and trading (GPK-09) and quests (GPK-10), as the milestone page says.

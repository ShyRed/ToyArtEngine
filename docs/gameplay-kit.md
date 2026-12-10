# Gameplay Kit

The **Gameplay Kit** is a set of ready-made gameplay pieces: Interactables, Collectibles,
Checkpoints, Signals, health and damage, NPCs, pathfinding, Spawners, platformer enemies, Dialogue,
Build Mode, World Transformation Events and Decals. Every piece is plain Component data plus a
small Plugin. It works offline, and the same Level works online with the server deciding the rules.

The binding contract is [architecture/m16-runtime-api.md](architecture/m16-runtime-api.md). The
decisions behind it are ADRs 0103 to 0108. Every feature has a runnable Example in
[`apps/examples/`](../apps/examples/) (see [Examples](#examples)).

## Installing the kit

The kit is opt-in: nothing in `@toyart/engine` imports it, so a Game that does not use it pays
nothing for it. Add `createKitPlugin()` to the Project's `plugins`. The kit has to be a Project
Plugin when Levels or Prefabs in the Content Folder use kit Components, because
`deno task assets:import` validates them.

```ts
// toyart.project.ts
import { defineProject } from "@toyart/engine";
import { createKitPlugin } from "@toyart/engine/kit";

export default defineProject({
  name: "garden",
  projectUrl: import.meta.url,
  plugins: [createKitPlugin()],
});
```

`createKitPlugin({ features })` installs only some features and adds the features they need
(`enemies` brings `combat`; `npc` brings `nav`). The features are `interaction`, `pickups`,
`checkpoints`, `signals`, `combat`, `npc`, `nav`, `spawners`, `enemies`, `dialogue`, `building`,
`transformations` and `decals`. Other options are `hitStopMs` (default 60, 0 turns it off),
`respawn` (fade timings) and `interaction.maxPrompts`. A bad option throws TAE9031.

Importing `@toyart/engine/kit` (even `import type {} from "@toyart/engine/kit"`) also adds the kit
Components, events and Resources to the engine's types. The kit adds them to the type maps of
`@toyart/core`, so a Game that uses the kit declares its own Components, Resources and events on
`"@toyart/core"` too. Augmenting `ComponentTypes`, `ResourceTypes` or `EventTypes` on
`"@toyart/engine"` hides the kit's entries, and `deno task check` then fails with errors such as
`entity.collectible` not existing:

```ts
declare module "@toyart/core" {
  interface ComponentTypes {
    gardenGate: GardenGate;
  }
}
```

`InputActions` stays on `"@toyart/engine"`. The starters and `apps/examples/` follow this rule. A
Game that started without the kit (the demo, the base template) and augments `"@toyart/engine"`
moves those declarations to `"@toyart/core"` when it adds the kit; the interfaces are the same.

Kit texts (prompts, the dialogue Screen, menus and settings) come from the engine's opt-in String
Tables. A Game's own String Table overrides any of their keys.

## Offline and online

| Rule                    | Offline (no Room)                       | Online (in a Room)                                                       |
| ----------------------- | --------------------------------------- | ------------------------------------------------------------------------ |
| Who runs kit Systems    | this client, for every Entity           | the Owner of each Entity (`kitSimulatesHere`)                            |
| Collect an item         | counted in the local tally (`kitItems`) | built-in Game Action `PickUp`; the server checks and grants              |
| Set a Flag              | `flags.set` at once                     | only the server (Rule Handlers, dialogue effects, transformations)       |
| Damage someone's Entity | applied here                            | the Entity message `Damage` goes to its Owner                            |
| Hit-Stop                | time holds for 60 ms                    | squash and camera trauma only (a Room cannot pause for one client)       |
| Spawners                | the kit spawns Prefabs                  | the server spawns transient networked Entities with delegated simulation |
| A dialogue choice       | applied here                            | `ChooseDialogue`; the server re-reads the document and checks range      |
| Build Mode              | placed locally, not persisted           | `EditKitPiece`, `EditTerrain`, `BuildPlace`, `BuildRemove`               |
| World Transformation    | `transformations.play(id)`              | `IGameRoom.Transformations.Start(id)` in a Rule Handler                  |

Online, the client shows optimistic feedback (the coin pops, the count goes up) and rolls back if
the server rejects it. Item ids, counts, dialogue graphs and transformation stages are read by the
server from Project content, never from what a client sends. Add the kit's
`KIT_REPLICATED_COMPONENTS` (`health`, `signalSwitch`, `npcBrain`) to the Project's
`multiplayer.replicate` so Remote Copies see that state.

A `levelPortal` stays a local Level switch in a Room (it would move only this client). A Game whose
Room should follow a portal turns the portals off while a Room is joined and calls
`game.room.changeLevel(level)` instead, the built-in `ChangeLevel`; every member then loads the next
Level together. The server allows that only for the Room's host by default
(`Realtime:LevelChange` is `Host`; `AnyPlayer` lets every Player change Level, `ServerOnly` only Rule
Handlers). The side-scroller starter shows the pattern in `client/src/room_portals.ts` and sets
`Realtime:LevelChange` to `AnyPlayer` unless the configuration sets it.

## Interactables

An `interactable` Entity shows a prompt with the `interact` Glyph when it is the nearest one in
range of a Player Character. Pressing `interact` emits `interacted`. What happens is up to the
Game: read the event in a System.

```ts
{ name: { value: "lamp" }, interactable: { promptKey: "engine.kit.prompt.interact", rangeM: 1.8 } }

// in a System that runs after "kitInteraction.focus"
for (const used of events.read("interacted")) {
  if (used.entity !== null && world.get(used.entity)?.name?.value === "lamp") toggleLamp(world);
}
```

`once: true` makes it usable one time. The `interactionFocus` Resource tells which Entity each
Local Player would use.

## Collectibles

```ts
{ collectible: { item: "coin", magnetRadiusM: 2 } }
{ collectible: { item: "gem", respawnS: 3, vfx: "sparkle" } }
```

Touching a `collectible` emits `itemCollected` and counts it in `world.resource("kitItems")`. A
magnet radius pulls it to the Player Character first. With `respawnS` it hides and comes back.
Online, the built-in `PickUp` Game Action checks that the Entity still exists, that the Player is
within the collect radius plus 1.5 m, and that the inventory has space. It then despawns the
Entity and grants the item in one step. A rejection emits `itemRejected`.

## Checkpoints and respawn

```ts
{ checkpoint: { order: 1 }, collider: { shape: { kind: "box", size }, sensor: true, layer: "trigger" } }
// the Player Character
{ respawner: {}, health: { max: 3, current: 3 } }
```

A `respawner` that enters a `checkpoint` sensor respawns there after it falls out of the world or
dies, behind a screen fade. A lower `order` never replaces a higher one. Events: `checkpointReached`,
`respawned`.

## Signals and logic wiring

Signals are named booleans of the running Level (`world.resource("signals")`). Wire them with data:

```ts
{ signalSwitch: { signal: "lever" }, interactable: {} }          // interact toggles it
{ pressurePlate: { signal: "plate", layers: ["player", "prop"] } } // on a sensor collider
{ signalGate: { inputs: ["lever", "plate"], op: "or", output: "doorOpen" } }
{ signalTimer: { input: "doorOpen", output: "blink", mode: "repeat", periodS: 0.5 } }
{ signalMover: { signal: "doorOpen", offset: { x: 0, y: 2.2, z: 0 } } } // a kinematic door
```

`signalChanged` reports every change. A `signalMover` that names a Signal nothing drives logs
TAE9033. Signals are not saved; use a Flag for state that must last.

## Flags

Flags are named int32 values: a World Flag belongs to the Game World, a Player Flag to one Player
(in their Save).

```ts
const flags = world.resource("flags");
if (flags.get("metGardener") === 0) showHint();
flags.set("metGardener", 1); // offline only; online it throws TAE9037
```

Online, change Flags on the server: `room.Flags.Set("metGardener", 1)` or
`player.Flags.Add("coinsSpent", 5)` in a Rule Handler. Dialogue effects and World Transformations
write them too. `flagChanged` reports every change on the client.

## Health, damage and Hit-Stop

```ts
{ health: { max: 3, current: 3, invulnerableS: 0.8 } }

applyDamage(world, target, { amount: 1, kind: "hit", source: attacker, knockback: { x: 0, y: 4, z: 6 } });
```

Set `current` together with `max`: `current` defaults to 3. `applyDamage` returns `"applied"`,
`"sent"` (online, to the target's Owner) or `"ignored"` (invulnerable, already at 0, or no
`health`, TAE9035). It emits `damaged`, and `died` at 0. A dead Entity without `respawner` is
despawned after `defeatDelayS`. A Game can check damage on the server with
`AddEntityMessageHandler<DamageMessage, THandler>(EngineActions.Damage)`.

## NPCs

An `npcBrain` is a small state machine as data. Each state has a steering mode (`idle`, `wander`,
`seek`, `flee`, `arrive`, `patrol`, `pathTo`), a target (`nearestPlayer`, `home`, `point`,
`entity`) and transitions checked in order (`playerWithin`, `playerBeyond`, `afterSeconds`, `signal`,
`damaged`, `arrived`, `flag`). It
writes `characterIntent.move`, so any Character Controller walks it.

```ts
const here = { x: 0, y: 0, z: 0 };
npcBrain: {
  initial: "wander",
  states: [
    {
      name: "wander", steer: "wander", target: "none", point: here, entity: null, speed: 0.5,
      transitions: [{ to: "run", when: "playerWithin", value: 3, name: "" }],
    },
    {
      name: "run", steer: "flee", target: "nearestPlayer", point: here, entity: null, speed: 1,
      transitions: [{ to: "wander", when: "afterSeconds", value: 2, name: "" }],
    },
  ],
}
```

Items of the `states` and `transitions` arrays are whole objects (the schema's defaults do not fill
array items). The Examples use small helpers for that. An unknown state name is TAE9034. In
multiplayer one Player's client simulates each NPC (delegated simulation). The pure steering
functions `seek`, `flee`, `arrive` and `wander` are exported for Game Systems.

## Walkable Data and pathfinding

In a generated Level the Critical Generator `walkable@1` writes Walkable Data: a 0.5 m grid per
Chunk (see [critical-generators.md](critical-generators.md#walkable1)). The kit adds each Chunk's
grid to the `navMap` Resource. `steer: "pathTo"` with a `pathFollower` walks the path, and
`findPath` answers it directly:

```ts
const waypoints: Vec3[] = [];
const status = findPath(world.resource("navMap"), from, to, waypoints); // "found", "partial", "blocked" or "noData"
if (status === "found") drawPebbles(waypoints);
```

A hand-made Level adds its own grid: `navMap.add("garden", createWalkableGrid({ originX, originZ,
width, depth, cellSize: 1, fill: 1 }))`, then sets blocked cells to 0. Every grid of one Nav Map
has the same cell size (TAE7601).

## Spawners

```ts
spawner: { prefab: "prefab.beetle", points: [{ x: -1.5, y: 0, z: 0 }, { x: 1.5, y: 0, z: 0 }], maxAlive: 3, respawnS: 2 }
spawner: { prefab: "prefab.beetle", area: { x: 3, y: 0, z: 2 }, waves: [{ count: 2, delayS: 0 }, { count: 4, delayS: 1 }], signal: "hive" }
```

A Spawner keeps up to `maxAlive` spawned Entities, with an optional `total`, and spawns again
`respawnS` after one is gone. With `waves`, each Wave starts after every Entity of the one before
is gone. `signal` makes an offline Spawner wait for a Signal. Spawned roots carry `spawnedBy`;
events are `spawned` and `waveStarted`. Online the server runs the same schedule, but it has no
Signals in M16 and ignores `signal`: a Spawner in a Room starts when the Level starts. To gate an
encounter online, gate the way to it instead of the Spawner: the top-down starter's gate is a Game
Action whose Rule Handler (`OpenGateHandler`) sets the world Flag `gateOpen`, and that Flag drives
the gate's Signal on every client. Put the Spawner behind such a gate and let `maxAlive` limit what
waits there.

## Platformer enemies

```ts
patrol: { pointA: { x: -2, y: 0, z: 0 }, pointB: { x: 2, y: 0, z: 0 }, chaseRangeM: 3 },
stompable: { bounceSpeed: 9 },
contactDamage: { amount: 1, knockbackSpeed: 6 },
health: { max: 1, current: 1 },
```

A `patrol` walks between two points, turns at ledges and walls and chases a Player within range.
Landing on a `stompable` bounces the Player and defeats it (`stomped`). `contactDamage` hurts on
side contact. They are a starting point: copy the Components into a Game's own Behavior when it
needs more.

## Dialogue

A Dialogue is a `dialogue` Data Document in the Content Folder:

```json
{
  "type": "dialogue",
  "formatVersion": 1,
  "id": "dialogue.gardener",
  "start": "hello",
  "nodes": [
    {
      "id": "hello",
      "speakerKey": "garden.gardener",
      "textKey": "garden.hello",
      "choices": [
        {
          "id": "help",
          "textKey": "garden.help",
          "conditions": [{ "flag": "metGardener", "op": "eq", "scope": "world", "value": 0 }],
          "effects": [{ "flag": "metGardener", "op": "set", "scope": "world", "value": 1 }],
          "next": "thanks"
        },
        { "id": "bye", "textKey": "garden.bye", "next": null }
      ]
    },
    { "id": "thanks", "textKey": "garden.thanks", "next": null }
  ]
}
```

Give the speaker `dialogueSpeaker: { dialogue: "dialogue.gardener" }` and an `interactable`.
Lines without choices show as speech bubbles. Choices open the Screen `engine.kit.dialogue` for the
Local Player who talked. `startDialogue(world, ...)` starts one from code. An invalid document is
TAE9039. Online a choice with conditions or effects goes through `ChooseDialogue`; the server
checks the node, the choice, the conditions and the range, then applies the effects.

Since M22 the Screen is the dialogue box v2: a speaker plate, the line typing at 45 characters per
second (a confirm or a tap shows the whole line; reduced motion shows it at once), then the
choices. When the speaker has a `toyFigure`, its portrait (`game.figures.portrait(entity)`) shows
in a rounded frame on the first speaker's lines, with the speaker's initial while it renders.

## Build Mode

```ts
const build = createBuildMode(game, {
  palette: [
    { kind: "prefab", prefab: "prefab.crate", labelKey: "build.crate" },
    { kind: "kitPiece", kit: "kit.hedge", piece: "auto", labelKey: "build.hedge" },
  ],
  gridM: 1,
});
build.enter();
```

While active, a ghost follows the aim point, snapped to the grid, with a palette strip in the
`bottom` slot. `interact` places, `dash` removes, `menuLeft`/`menuRight` choose, `zoom` rotates.
A Game with its own camera or cursor raycast passes the point to `build.aimAt(point)`. Offline,
placed Prefabs get the Stable IDs `build-<n>` and are not saved. Online, a Prefab is placeable when
the server registered it as a Buildable:

```csharp
builder.AddBuildable("prefab.crate", ("wood", 2));
```

Range, edit permission (SEC-18), quotas and cost are checked on the server, and other Players see
the result through Edit Layer replication.

## World Transformation Events

A `worldTransformation` Data Document lists timed stages: a Style Preset blend, music, SFX,
particles, Signals and Component patches on Entities by Stable ID. It sets its World Flag, so it
happens once per Game World.

```json
{
  "type": "worldTransformation",
  "formatVersion": 1,
  "id": "transformation.bloom",
  "flag": "gardenBloomed",
  "stages": [
    {
      "id": "start",
      "atS": 0,
      "style": { "blend": { "storybook": 1 }, "durationS": 3 },
      "sfx": "sfx.sparkle"
    },
    {
      "id": "bloom",
      "atS": 1.5,
      "patches": [{ "entity": "flower-1", "component": "hidden", "remove": true }]
    }
  ]
}
```

Offline: `world.resource("transformations").play("transformation.bloom")`. Online, start it in a
Rule Handler with `room.Transformations.Start("transformation.bloom")`. Every client starts it on
the same server Tick, and a Player who joins later sees the end state at once. In a code Level,
give a patched Entity a Stable ID with `uid: { value: "flower-1" }`.

## Decals

```ts
spawnDecal(world, {
  texture: "texture.felt-dots",
  position: { x: 0, y: 0, z: 0 },
  normal: { x: 0, y: 1, z: 0 },
  size: { x: 1.2, y: 0.4, z: 1.2 },
  color: "coral",
  lifetimeS: 4,
});
```

A Decal conforms to the surface under it, is toon-lit and is capped per Quality Preset (32, 64 or
128; the oldest fades first). It is visual only: headless Games keep the Entity and draw nothing.
The decal renderer loads on demand.

## Default Screens

```ts
import { installDefaultScreens } from "@toyart/engine/screens";

installDefaultScreens(game, { mainMenu: { titleKey: "game.title" } });
```

This adds the main menu, the pause menu on `pause`, the settings Screen (Graphics, Audio, Controls,
Accessibility, Language), and with a Game server the Room browser and the account Screen. The main
menu reads `game.title` from the Game's String Table. Every setting applies in the Frame it changes
and persists through `game.settings`.

## Replacing a piece

Every piece can be replaced without forking the engine:

- **A feature.** Leave it out of `createKitPlugin({ features })` and install a Plugin of your own.
  The Components are plain data, so your Systems can drive the same `collectible` or `health`.
- **One System.** Install the single feature Plugins (`kitPlugins.combat()` and so on) and add
  your System next to them, ordered by the kit's System names (`kitCombat.hitStop`,
  `kitInteraction.focus`, `kitSignals.evaluate`, ...). A single feature Plugin adds neither its
  dependencies (`enemies` needs `combat`, `npc` needs `nav`) nor the two base Plugins every
  `createKitPlugin` brings: `kitFlags` (the `flags` Resource and `flagChanged`) and `kitItems`
  (the local item tally). Without them dialogue effects change no Flag, offline pickups are not
  counted and `world.resource("flags")` throws. Add them with `createKitPlugin({ features: [] })`,
  which installs only the base Plugins:

  ```ts
  plugins: [
    createKitPlugin({ features: [] }),
    kitPlugins.dialogue(),
    kitPlugins.pickups(),
    myPlugin,
  ];
  ```
- **A Screen.** `installDefaultScreens(game, { replace: { "engine.menu.pause": myPause } })`.
  The replacement's name must be the key (TAE9044).
- **Text.** Put an `engine.kit.*`, `engine.menu.*` or `engine.settings.*` key in the Game's String
  Table.
- **A server rule.** Register an `IBuildRules`, a Rule Handler for an Entity message, or your own
  Game Action instead of the built-in one.

## Starter templates

Three Starter Templates add a playable starter to the base template:

| Template              | Perspective  | Shows                                                                                                                          |
| --------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `toyart-sidescroller` | sideScroller | three short Levels, platformer enemies and a Spawner, Checkpoints, coins, Default Screens                                      |
| `toyart-topdown`      | topDown      | a generated Level with Walkable Data, a gardener walking a path, a Dialogue setting a Flag, a door on a Signal, a Rule Handler |
| `toyart-openworld`    | thirdPerson  | the Open World Level, Build Mode with Buildables and a cost, a bell that starts a World Transformation                         |

Each has client tests with `createTestWorld` and server tests with `RoomFixture` (see
[game-testing.md](game-testing.md)). [templates/README.md](../templates/README.md) explains how
to create one.

## Examples

`apps/examples/` is a Project with one Example per kit feature. Each is one file under 300 lines
with a headless test next to it.

```sh
deno task dev:examples   # http://localhost:5175, the list
# http://localhost:5175/?example=logic-wiring runs one
```

| Example                | Shows                                                            |
| ---------------------- | ---------------------------------------------------------------- |
| `interactables`        | a lamp that toggles, a chest that opens once                     |
| `collectibles`         | magnetic coins and a gem that respawns                           |
| `checkpoints`          | two Checkpoints and a pit that respawns the Player               |
| `logic-wiring`         | a lever and a pressure plate open a door through a gate; a timer |
| `health-and-damage`    | a training dummy, thorns with knockback, respawn on death        |
| `npc-steering`         | a hen that wanders, a puppy that follows, a mouse that runs      |
| `pathfinding`          | a gardener walking around hedges on a hand-made Walkable Grid    |
| `spawners`             | a nest with `maxAlive`, a hive with Waves behind a switch        |
| `platformer-enemies`   | patrolling, stompable beetles with contact damage                |
| `dialogue`             | a Dialogue with a choice, a condition and a Flag effect          |
| `build-mode`           | placing crates and hedges                                        |
| `world-transformation` | a bell that blooms the garden once                               |
| `decals`               | ground and wall Decals, stamps that fade                         |
| `default-screens`      | the main menu, pause menu and settings Screen                    |

The e2e test `apps/examples/e2e/examples.e2e.ts` opens each one in a browser (CI shard
`examples`).

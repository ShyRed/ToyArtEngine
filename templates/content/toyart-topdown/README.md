# ToyGame

A top-down game built with ToyArtEngine (the `toyart-topdown` starter): a C# server and a Deno +
Vite TypeScript client. You walk through a garden of hedge-walled rooms that the Game server
generates. A gardener walks between his shed and a flower bed on paths he finds himself. Ask him
what is wrong: he lost the key to the gate in front of the flower room. Find the key in his shed,
open the gate and pick the flowers.

The garden is dressed as a toy village: cottages, a fenced garden, Grass Fields, flowers and critter
villagers around the hedges, and a desert behind the gate (cacti, sandstone tiers, fan palms) with a
hotter colour grade. Everything you see is generated from Recipes and Toy Figures in the Level, and
the Game opens on a title Screen over the live garden.

Almost all of it is the engine's Gameplay Kit (`@toyart/engine/kit`), configured with data in the
Level. The Game's own code is one rule, the gate, in about a hundred lines.

## What it shows

| Feature                     | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A generated Level           | `client/content/recipes/garden.maze.recipe.json`: Critical Generators on the server make the rooms and paths (`layout`), boulders (`placements`) and the Walkable Data NPCs find paths on (`walkable`). `client/content/levels/garden.level.json` names the Recipe and its seed and places everything else.                                                                                                                                                                                                                                      |
| An NPC with a state machine | The gardener's `npcBrain`: walk to the bed (`pathTo` a point), tend it, walk home (`pathTo` home), tend the shed, and stop to chat when a Player comes close. `pathFollower` searches paths over the Walkable Data. In a Room he is `networked` with simulation `delegated`: one Player's client walks him, the others see him move.                                                                                                                                                                                                             |
| A dialogue with a Flag      | `client/content/dialogues/gardener.dialogue.json`: talking (`interactable` + `dialogueSpeaker`) opens the dialogue; the answer "I'll find the key" sets the world Flag `metGardener`. In a Room the server checks the answer (the built-in Game Action `ChooseDialogue`) and every Player gets the Flag.                                                                                                                                                                                                                                         |
| Server-checked pickups      | `client/content/prefabs/key.prefab.json` and `flower.prefab.json`: `collectible` items. In a Room the server checks distance and inventory space (the built-in `PickUp`) and removes them for everyone; the HUD shows the counts (`client/src/ui/item_counters.ts`).                                                                                                                                                                                                                                                                             |
| A dressed Level             | `garden.level.json` around the gameplay: shipped Recipes (`house.cottage`, `tree.round-oak`, `cliff.tier`, ...), the Game's scatter Recipes `garden.village-flowers` and `garden.desert-scatter`, Grass Fields, a picket fence Kit Grid and Toy Figures (the Player, the gardener on a child Entity, critter villagers). The Style Zone `desert-zone` blends in the Style Layer `garden.desert` (`client/src/desert.ts`) while the Player is behind the gate. `client/src/look_size_test.ts` keeps the Level with its Recipes under 150 kB gzip. |
| A door on a Signal          | The gate in the Level: `interactable` for the prompt, `signalMover` to sink it while Signal `gateOpen` is on, and `gardenGate` (`client/src/gate.ts`). Opening it is the Game Action `OpenGate`: its Rule Handler (`Server/Rules/OpenGateHandler.cs`) requires the key and sets the world Flag `gateOpen`, which drives the Signal everywhere.                                                                                                                                                                                                   |

## Where to start changing

- **Move things or add more:** press F1 in the running Game, edit, Ctrl+S (the editor saves
  `garden.level.json`). The positions fit the rooms of seed 7; change `settings.recipe.seed` and the
  rooms move, so move the gardener, key, flowers and gate with them.
- **A different garden:** change the `layout` params (`columns`, `rows`, `roomCount`, ...) in the
  Recipe. `Server.Tests/GardenWalkableTests.cs` then fails and prints the new map for
  `client/src/testdata/garden_walkable.json`, the map the TS tests walk on.
- **More to say:** add nodes and choices to the dialogue (texts are keys in
  `client/content/strings/en.strings.json`), with `conditions` and `effects` on Flags.
- **A new rule:** copy the pattern of the gate: a Component and Systems in `client/src/` (registered
  in `client/src/game_plugin.ts`), a Game Action in `protocol/schema.ts` (then `deno task codegen`
  in `client/`) and its Rule Handler in `Server/Rules/` (registered in `ToyGameRules.cs`).
- **More kit features:** `client/toyart.project.ts` installs the kit features the garden uses;
  `createKitPlugin()` without `features` adds all of them (checkpoints, health and damage, Spawners,
  Build Mode, ...). The engine repository's `docs/gameplay-kit.md` covers each one.

## Before you start

You need [Deno](https://docs.deno.com/runtime/getting_started/installation/) 2.9.5 or newer and the
[.NET SDK](https://dotnet.microsoft.com/download) 11.0.100 or newer. Check both:

```sh
cd client
deno task doctor
```

## Run

```sh
dotnet run --project Server    # http://localhost:5000/healthz
```

Open http://localhost:5000. The first build copies the engine into `client/.toyart/engine/` (Client
Sync) and the server starts the Vite dev server in `client/` and proxies it: saving a file in
`client/` or `client/content/` updates the running Game.

Controls: WASD / arrows / left stick move, E talks, opens the gate and confirms, Escape / Start
pauses. Dev builds add the developer tools: F1 opens the in-game editor, and F2 (Dev Tools), F3
(profiler) and Shift+F2 (Network) toggle panels in the Tool Dock. The title Screen shows when the
page opens the garden; a page opened with `?level=` skips it.

The garden needs the Game server: it generates the hedges and paths. Without it
(`cd client && deno task dev:vite`) the Level loads with only the village and the lawn (TAE9021
tells you so) and the gardener walks straight lines.

## Multiplayer

With the Game server running, every tab joins a Room of the garden on its own. Open
http://localhost:5000/#tab-guest in two tabs (each tab its own guest): the key, the flowers, the
Flags and the gate are the same for both, and one tab walks the gardener for both. The engine
repository's `docs/multiplayer.md` explains Rooms, Join Codes and the Network panel (Shift+F2).

## Check and test

```sh
dotnet test --solution ToyGame.slnx   # the server tests in Server.Tests/ (RoomFixture)
cd client
deno task check                       # type-check the client
deno task test                        # headless tests (src/*_test.ts)
```

`client/src/garden_test.ts` uses `createTestWorld()` from `@toyart/engine/testing`: the gardener
reaches the bed on a path over the walkable map, helping him sets `metGardener`, and the gate opens
only with the key. `Server.Tests/GardenRulesTests.cs` uses `RoomFixture` from the
`ToyArtEngine.Testing` package: `ChooseDialogue` sets `metGardener` and the second Player receives
`FlagsChanged`, `PickUp` is refused out of reach and once the key is gone, and `OpenGate` needs the
key. The guide is `docs/game-testing.md` in the ToyArtEngine repository.

## Publish

```sh
dotnet publish Server -c Release -r linux-x64    # or win-x64, osx-arm64, ...
```

Publishing builds the client and embeds it in one Native AOT binary that serves the Game. Outside
Development the server needs `TOYART__AUTH__SIGNINGKEY` (a base64 key of at least 32 bytes) and
stops at startup with **TAE8501** without one.

## Layout

| Path                       | Content                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `Server/Rules/`            | `OpenGateHandler.cs`, the item catalog and their registration (`ToyGameRules.cs`).                        |
| `Server/Generated/`        | `GameProtocol.g.cs`, generated from `protocol/schema.ts` by `deno task codegen`. Do not edit.             |
| `Server.Tests/`            | xUnit tests with `RoomFixture` (`ToyArtEngine.Testing`).                                                  |
| `protocol/`                | The Game protocol: `schema.ts` (the `OpenGate` Game Action, the `items` data table) and the lock.         |
| `client/toyart.project.ts` | The Project Definition: the kit features, the Game's Plugin, the first Level, String Tables, multiplayer. |
| `client/src/`              | The gate (`gate.ts`), the Room link (`online.ts`), the HUD (`ui/`), the tests and the generated protocol. |
| `client/content/`          | The Level, its Recipe, the dialogue, the Prefabs, the items table and the String Tables.                  |
| `client/.toyart/engine/`   | Engine source copied by Client Sync on `dotnet build`. Generated: do not edit or commit.                  |

## Upgrade the engine

Set the new version in both `PackageReference`s of `Server/ToyGame.Server.csproj` and in the
`ToyArtEngine.Testing` reference of `Server.Tests/ToyGame.Server.Tests.csproj`, then run
`dotnet build Server`.

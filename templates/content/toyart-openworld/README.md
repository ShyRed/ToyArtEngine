# ToyGame

A game built with ToyArtEngine from the **Open World starter**: a C# server and a Deno + Vite
TypeScript client. Players share one endless, misty forest glade, generated Chunk by Chunk on the
Game server. At the camp they gather logs of wood, build fences, walls, paths, crates and barrels in
Build Mode, and ring a bell whose first ring brings spring to everyone at once: the colours turn
storybook, the music gains a sparkle layer and confetti flies. Most of it is the engine's Gameplay
Kit (`@toyart/engine/kit`); the Game's own code is a few small files.

The glade is built only from the engine's procedural art: the `diorama` Style in the
`misty-morning` Lighting Mood (soft light through haze, light shafts and drifting motes), layered
trees and stone stacks, an understory of ferns, flower clusters, bushes and small mushrooms, the
terrain's own grass, and a hero that is a Toy Figure. The game opens on a title over the glade
itself, with the camera slowly circling the camp.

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

Open http://localhost:5000 (`cd client && deno task dev` does the same). The first build copies the
engine into `client/.toyart/engine/` (Client Sync) and the server starts the Vite dev server in
`client/` and proxies it: saving a file in `client/` or `client/content/` updates the running Game.

Controls: WASD / arrows / left stick move, the mouse or right stick looks around, Space jumps, E
rings the bell, B enters and leaves Build Mode, Escape / Start opens the pause menu with the
settings. In Build Mode E places, Shift
removes, the arrow keys pick a palette entry and the mouse wheel turns the piece. F1 opens the
in-game editor, and F2 (Dev Tools), F3 (profiler) and Shift+F2 (Network) toggle panels in the Tool
Dock in dev builds. On a touch screen the left half is a stick,
the right half looks around, A jumps, B rings and places, C enters and leaves Build Mode, D removes
(dash), E picks the next palette entry and a pinch turns the piece (`client/src/game_input.ts`).

The meadow needs the Game server: without it (`deno task dev:vite`) only the camp exists, floating
in the sky, and the generated land around it is missing (TAE9025).

## What the starter shows

| Feature                   | Where                                                                                     | Offline                 | In a Room (the server decides)                                              |
| ------------------------- | ----------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------- |
| An Open World             | `client/content/levels/meadow.level.json`, `content/recipes/openworld.meadow.recipe.json` | only the home Chunk     | Chunks generated around every Player, shared by up to 64 Players            |
| Wood (`collectible`)      | `client/content/prefabs/wood.prefab.json`                                                 | counted locally         | built-in `PickUp`: range and inventory checked, the log returns after 30 s  |
| Build Mode                | `client/src/building.ts` (palette), `Server/Rules/ToyGameRules.cs` (costs)                | built locally, not kept | `EditKitPiece`, `BuildPlace`, `BuildRemove`: permission, range, quota, cost |
| The bell (`interactable`) | `client/src/bell.ts`, `client/content/prefabs/bell.prefab.json`                           | plays spring here       | Game Action `RingBell` → `Server/Rules/RingBellHandler.cs`                  |
| Spring (a transformation) | `client/content/transformations/spring.transformation.json`                               | style, music, confetti  | starts for every Player in the same Tick; later joiners see spring at once  |
| HUD                       | `client/src/ui/`: the wood counter and the spring objective (HUD kit v2, with icons)      | the wood picked up      | the wood in the server's inventory; the objective ends with the Flag        |
| Title, pause, settings    | `client/src/ui/screens.ts`: the engine's default Screens, the title over a live backdrop  | the same                | the same; the Room join runs behind the title                               |
| The look                  | the Level's `settings.style`, its camp plants and light shafts, the Recipe's understory   | the camp only           | the whole glade                                                             |

Building costs wood in a Room: a crate 2, a barrel 3 (Kit Pieces are free). The server keeps every
build, the inventory and the `springArrived` Flag in its SQLite database across restarts
(`ToyArt:Persistence:Scope` in `Server/appsettings.json`).

## Where to start changing

- **Build something else:** add a Prefab to `client/content/prefabs/`, an entry to `BUILD_PALETTE`
  in `client/src/building.ts` and a label to `client/content/strings/en.strings.json`, then price it
  with `AddBuildable` in `Server/Rules/ToyGameRules.cs` (unregistered Prefabs are refused, TAE8972).
  For prices that depend on more than the Prefab, write an `IBuildRules` and register it with
  `AddBuildRules<TRules>()`.
- **Change spring:** edit the stages of `spring.transformation.json` (style, music, sound,
  particles, Signals, Component patches). To ring it in again on your machine, delete the server's
  database (`Server/toygame.db`) or use a new `flag`.
- **Make the camp yours:** press F1, move the deck, the bell and the logs, and save with Ctrl+S.
  Everything in the Level document lives in the home Chunk; the generated land comes from the Recipe
  (`openworld.meadow`: seed, hills, trees, rocks).
- **Change the look:** the Level's `settings.style` picks the Style and its Lighting Mood
  (`warm-afternoon` or `bright-noon` instead of `misty-morning`); the Recipe's cosmetic
  `understory` step lists the plants every client scatters over the land. The critical steps
  (`terrain`, `objects`) decide where the ground, trees and rocks are for every Player, so changing
  them changes the world itself.
- **Rename the game or the glade:** `game.title` and `level.meadow` (the name the loading Screen
  shows) in `client/content/strings/en.strings.json`; the loading tips are listed in
  `client/src/ui/screens.ts`.
- **Who may build:** `ToyArt:OpenWorld:EditPermission` is `Players` (everyone), `Editors` or `None`.
- **Add a rule of your own:** declare a Game Action in `protocol/schema.ts`, run `deno task codegen`
  in `client/`, call it with `game.actions.call(...)` and answer it with a Rule Handler in
  `Server/Rules/`, as `RingBell` does.

The engine repository's guides go further: `docs/gameplay-kit.md` (every kit feature),
`docs/open-worlds.md` (rings, bounds, edits, permissions), `docs/game-protocol.md`,
`docs/editor.md`, `docs/multiplayer.md` and `docs/music.md`.

## Multiplayer

With the Game server running, every tab joins the meadow's one Open World Room on its own. To try
it, open http://localhost:5000/#tab-guest in two tabs: `#tab-guest` signs each tab in as its own
guest (dev builds only). Shift+F2 opens the Network panel: the connection rows, simulated latency
and loss.

## Check and test

```sh
dotnet test        # the server tests in Server.Tests/ (RoomFixture)
cd client
deno task check    # type-check the client
deno task test     # headless tests (src/*_test.ts)
```

The client tests use the Game test kit, `createTestWorld()` from `@toyart/engine/testing`: a
headless Game of the Project Definition with input injected into Player 1's slot.
`src/building_test.ts` places a Kit Piece offline, `src/bell_test.ts` rings in spring offline and
`src/online_test.ts` checks that a ring in a Room asks the server instead. `src/glade_look_test.ts`
checks the look (Style, Lighting Mood, the Toy Figure hero, the Recipe's critical terrain) and
`src/look_size_test.ts` keeps the Level with its Recipe within 150 kB gzip.

The server tests use `RoomFixture` from the `ToyArtEngine.Testing` package: the meadow's Open World
Room runs in-process with the Game's own registrations, a manual clock and fake Players.
`BuildTests.cs` checks the edit permission and the wood cost of `BuildPlace`, `BellTests.cs` that
`RingBell` reaches both Players in the same Tick. The guide is `docs/game-testing.md`.

## Publish

```sh
dotnet publish Server -c Release -r linux-x64    # or win-x64, osx-arm64, ...
```

Publishing builds the client (`deno task build` in `client/`) and embeds `client/dist/` in one
Native AOT binary that serves the Game. Outside Development the server needs
`TOYART__AUTH__SIGNINGKEY` (a base64 key of at least 32 bytes) and stops at startup with **TAE8501**
without one.

## Layout

| Path                       | Content                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `Server/`                  | C# server (`ToyGame.Server.csproj`) on the `ToyArtEngine.Server` and `ToyArtEngine.Client` packages.          |
| `Server/Rules/`            | `RingBellHandler.cs`, the item catalog and their registration with the buildable Prefabs (`ToyGameRules.cs`). |
| `Server/Generated/`        | `GameProtocol.g.cs`, generated from `protocol/schema.ts` by `deno task codegen`. Do not edit.                 |
| `Server.Tests/`            | xUnit tests with `RoomFixture` (`ToyArtEngine.Testing`); `dotnet test` runs them.                             |
| `protocol/`                | The Game protocol: `schema.ts` (`RingBell`, the `items` table) and `protocol.lock.json`.                      |
| `client/main.ts`           | The page: creates the Game, adds the HUD and links the Room (`src/online.ts`).                                |
| `client/toyart.project.ts` | The Project Definition: the kit features, the Game's Plugin, input, first Level, String Tables.               |
| `client/src/`              | The bell, Build Mode, the Room link, the UI (`src/ui/`) and the generated Game protocol (`src/generated/`).   |
| `client/content/`          | Level, Prefab, Recipe and transformation documents, the items table, String Tables, the Asset Manifest.       |
| `client/.toyart/engine/`   | Engine source copied by Client Sync on `dotnet build`. Generated: do not edit or commit.                      |

## Upgrade the engine

Set the new version in both `PackageReference`s of `Server/ToyGame.Server.csproj` and in the
`ToyArtEngine.Testing` reference of `Server.Tests/ToyGame.Server.Tests.csproj`, then run
`dotnet build Server`. The build copies the new engine into `client/.toyart/engine/` and updates the
`@toyart/*` and engine npm entries of `client/deno.json`; your own entries there stay as they are.

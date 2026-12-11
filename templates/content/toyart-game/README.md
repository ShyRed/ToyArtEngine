# ToyGame

A game built with ToyArtEngine: a C# server and a Deno + Vite TypeScript client. The starter is a
small top-down toy that collects marbles on a felt playroom floor, carries and throws toy boxes and
dodges a toy car, with a title Screen over the live playroom, a HUD counter and the engine's pause
and settings Screens. With the Game server the marbles go into a server-side inventory that is
saved, like the Player's position and the dropped marbles, across server restarts.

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
`dotnet run` uses the Development profile (`Server/Properties/launchSettings.json`): a generated
signing key and the Content Folder `client/content/` (`Server/appsettings.Development.json`).

Controls: WASD / arrows / left stick move, E grabs the nearest toy box (E again puts it down), Q
throws it, R drops a marble (with the server), Escape / Start pauses. Dev builds add the developer
tools: F1 opens the in-game editor, and F2 (Dev Tools), F3 (profiler) and Shift+F2 (Network) toggle
panels in the Tool Dock. On a touch screen a stick moves, A jumps, B grabs, C throws and D drops a
marble (`client/src/game_input.ts`).

Without the server (no sign-in): `cd client && deno task dev:vite`, then http://localhost:5173.

## Edit the Level

Press **F1** in the running Game to open the in-game editor: Ticks stop and the Level reloads as
authored. Select Entities, move them with the Gizmos (W, E, R), change their Components in the
inspector, then press **Ctrl+S**. With `dotnet run` (Development) saving writes the Level's JSON in
`client/content/`, so the change shows up in git. Press F1 to play the edited Level and F1 again to
return to the editor exactly as you left it. Ctrl+K lists every editor command.

Saving needs the Game server: with `deno task dev:vite` the editor opens, but Save is disabled. The
full guide (keys, panels, conflicts, Drafts, Prefabs, side-scroller layers) is `docs/editor.md` in
the ToyArtEngine repository.

Add your own editor panels, field editors, Gizmos and commands as Editor Extensions: list them in
`client/toyart.project.ts` as `editor: { extensions: [() => import("./editor_ext.tsx")] }` and
default-export `defineEditorExtension({ name, panels, commands, ... })` from `@toyart/editor` in
that file. Extension code loads with the editor and never reaches the Game's bundle. Changes to your
Plugins' Systems and Behaviors reload in place while the editor is open; your unsaved edits stay.

The editor is not in a published build. To ship it to trusted Players, build with
`toyartVite({ editor: true })`, create the Game with `editor: "ship"` in `client/main.ts`, and give
those Accounts the `editor` role.

## Multiplayer

With the Game server running, every tab joins a Room of the current Level on its own: each Player
moves their own toy at once, and the other Players' toys follow smoothly. To try it, open
http://localhost:5000/#tab-guest in two tabs: `#tab-guest` signs each tab in as its own guest (dev
builds only; two plain tabs share one Account and the second replaces the first). Shift+F2 opens the
Network panel: the connection rows (status, Join Code, round-trip time, bytes/s), simulated latency
and loss, and readable JSON messages. `#join=CODE` in the URL joins a given Room.

Without the server (`deno task dev:vite`) the Game runs offline. Settings live in the Project
Definition (`multiplayer: { mode, join, replicate, playerPrefab, ... }`; `mode: "off"` disables it),
in `game.room` for code (`list`, `create`, `join`, `quickJoin`, `leave`), and on the server under
`ToyArt:Realtime` (`Mode: "SinglePlayer"` for one-Player Rooms). The guide is `docs/multiplayer.md`
in the ToyArtEngine repository.

In a Room the server places each Player at the Level's spawn point (or where they left off), and
hands the toy boxes and the car to Players: the Player who grabs a box owns it until they put it
down or throw it, and one Player drives the car for everyone (the others see it move).

## Game Actions and Rule Handlers

Gameplay that must be fair (who gets a marble, what is in the world) is decided by the server. The
Game protocol in `protocol/schema.ts` declares it once for both sides:

- **Game Actions** a client calls and the server answers: `CollectMarble` and `DropMarble`, each
  with its coded errors (`TOY1001` not in reach, `TOY1002` already collected, `TOY1003` no marbles),
  whose texts are String Table keys (`game.errors.*` in `client/content/strings/en.strings.json`).
- an **Entity message** (`Bump`) a client sends to whoever simulates a toy box or the car;
- a **Game event** (`MarbleCollected`) the server sends to every Player in the Room;
- a **data table** (`items`, the rows in `client/content/tables/items.table.json`).

After changing the schema, regenerate the code and commit it:

```sh
cd client
deno task codegen          # writes src/generated/game_protocol.g.ts, ../Server/Generated/GameProtocol.g.cs
deno task codegen:check    # fails when a generated file is out of date
```

`protocol/protocol.lock.json` records what shipped: append fields and new tags (10000 and up), never
change or reuse one, or raise `protocolVersion`. The client calls an action with
`game.actions.call(CollectMarble, { stableId })`; the server's **Rule Handlers** live in
`Server/Rules/` (`CollectMarbleHandler.cs`, `DropMarbleHandler.cs`, `BumpHandler.cs`, the item
catalog) and are registered in `Server/Rules/ToyGameRules.cs`. A handler runs on its Room's thread,
checks the request against the server's state (the Player Character's position, the marble still
there) and answers with a result or a `GameError`; the engine checks rate, cooldown and the
protocol's limits before it runs. The guide is `docs/game-protocol.md` in the ToyArtEngine
repository.

## Saves

`ToyArt:Persistence:Scope` is `Level` (`Server/appsettings.json`): each Level is a Game World saved
in the server's SQLite database. The server writes every 10 s and when it stops (Ctrl+C or SIGTERM,
within 10 s): each Player's position and inventory, and the Game World's Edit Layer (the marbles
collected and dropped). Joining the Level again after a restart continues where the Player left.
`Scope: "None"` turns saving off.

## A generated Level

`client/content/levels/yard.level.json` (`level.yard`) is generated by the Game server: its Level
Recipe `yard.dungeon` (`client/content/recipes/`) makes terrain, a small dungeon of rooms and
corridors, and trees, rocks, chests and spawn points on the server (Critical Generators in C#);
every client dresses them with a felt ground and a meadow. Open it with
http://localhost:5000/?level=level.yard while `dotnet run --project Server` runs; without the server
it has no ground (TAE9021). In the editor (F1) the Level settings' Generation section changes the
seed and params live for everyone in the Room. Your own Critical Generators go in `Server/`
(`AddCriticalGenerator<T>()`); the engine repository's `docs/critical-generators.md` explains the
rules (integer math only, Golden Hashes).

## An Open World

`client/content/levels/openworld.level.json` (`level.openworld`) is an Open World: its
`settings.openWorld` makes the Game server generate the Level Recipe `openworld.meadow` (meadow
hills with ponds below a sea at height 0, trees and rocks) Chunk by Chunk, and every client streams
the Chunks around its Player: colliders within one Chunk, full detail within three, a low-detail
terrain up to six. All Players share one Open World Room (up to 64). Open it with
http://localhost:5000/?level=level.openworld while the server runs; `game.openWorld` reports Chunks
and stats, `game.openWorld.editKitPiece` and `editTerrain` let Players build and sculpt (10 edits
per second each, saved with the Game World), and the editor's Terrain brush (`T`) and World Map use
the same actions. The engine repository's `docs/open-worlds.md` explains rings, bounds, the sea,
permissions (`ToyArt:OpenWorld`) and Generator upgrades.

## Sound

The Game has audio by default; no code is needed to switch it on. Sound starts with the first click
or key press (browsers allow nothing earlier). Play a sound from code with
`game.audio.play("sfx.plink")` (one of the shipped SFX Presets), or from a System with
`world.resource("audio").play("feel.jump", { entity })` to follow the Style Preset's Audio Feel. The
`audioSource`, `ambienceZone`, `reverbZone` and `impactSound` Components add sound to a Level.

Adaptive music needs no assets: `game.audio.music.playStyle()` generates a song of the Style
Preset's Music Style, played by Toy Instruments, and `game.audio.music.intensity = 0.8` brings in
more Music Layers on the next bar (0 is calm, 1 is busy). A `musicZone` Component changes the music
where the Player walks. The engine repository's `docs/audio.md` and `docs/music.md` explain buses,
music, captions and the rest.

## Local co-op

Two Players can share one screen: uncomment `localPlayers: { max: 2 }` in
`client/toyart.project.ts`, and a face button on a second gamepad drops Player 2 in beside Player 1,
with one shared camera (add a `groupCamera` Component to the Level's camera) and a corner panel per
Player. Player 2 leaves through Leave in the pause menu they open (Escape / Start on their pad). The
engine repository's `docs/local-coop.md` explains devices, joining, the Group Camera, spawns, HUD
panels and recordings.

## Check and test

```sh
dotnet test        # the server tests in Server.Tests/ (RoomFixture)
cd client
deno task check    # type-check the client
deno task test     # headless tests (src/*_test.ts)
```

The client tests start the Game headless from the Project Definition. `src/playroom_test.ts` uses
the Game test kit, `createTestWorld()` from `@toyart/engine/testing`: it injects input into a Local
Player's slot (`axis`, `press`, `hold`), steps Ticks (`step`, `stepSeconds`), finds Entities by
Stable ID (`entity("marble-1")`) and captures events (`events("triggerEntered")`).

The server tests in `Server.Tests/` use `RoomFixture` from the `ToyArtEngine.Testing` package: a
Room of the playroom Level runs in-process with the Game's own registrations (`AddToyGameRules()`),
a manual clock and fake Players, so `MarbleRulesTests.cs` joins Players, moves them and calls
`CollectMarble` and `DropMarble` as clients would, in milliseconds. The guide is
`docs/game-testing.md` in the ToyArtEngine repository.

## Publish

```sh
dotnet publish Server -c Release -r linux-x64    # or win-x64, osx-arm64, ...
```

Publishing builds the client (`deno task build` in `client/`) and embeds `client/dist/` in one
Native AOT binary that serves the Game. Outside Development the server needs
`TOYART__AUTH__SIGNINGKEY` (a base64 key of at least 32 bytes) and stops at startup with **TAE8501**
without one.

## Layout

| Path                       | Content                                                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Server/`                  | C# server (`ToyGame.Server.csproj`) on the `ToyArtEngine.Server` and `ToyArtEngine.Client` packages. Critical generators and authoritative rules go here. |
| `Server/Rules/`            | The Rule Handlers of the Game Actions and Entity messages, the item catalog, and their registration (`ToyGameRules.cs`).                                  |
| `Server/Generated/`        | `GameProtocol.g.cs`, generated from `protocol/schema.ts` by `deno task codegen`. Do not edit.                                                             |
| `Server.Tests/`            | xUnit tests of the Rule Handlers with `RoomFixture` (`ToyArtEngine.Testing`); `dotnet test` runs them.                                                    |
| `protocol/`                | The Game protocol: `schema.ts` (actions, events, Entity messages, data tables) and `protocol.lock.json`.                                                  |
| `client/main.ts`           | The page: creates the Game, adds the HUD and links the Room; `client/src/online.ts` installs the menus (`src/ui/game_screens.ts`).                        |
| `client/toyart.project.ts` | The Project Definition: Content Folder, Plugin, Level Scripts, first Level, String Tables.                                                                |
| `client/src/`              | Gameplay (Components, Resources, Systems in a Plugin), the UI (`src/ui/`) and the generated Game protocol (`src/generated/`).                             |
| `client/content/`          | Level and Prefab documents, data tables, String Tables, the Asset Manifest. Assets are referenced by Asset ID.                                            |
| `client/vite.config.ts`    | `toyartVite()`: every Vite plugin the Game needs.                                                                                                         |
| `client/.toyart/engine/`   | Engine source copied by Client Sync on `dotnet build`. Generated: do not edit or commit.                                                                  |

## Upgrade the engine

Set the new version in both `PackageReference`s of `Server/ToyGame.Server.csproj` and in the
`ToyArtEngine.Testing` reference of `Server.Tests/ToyGame.Server.Tests.csproj`, then run
`dotnet build Server`. The build copies the new engine into `client/.toyart/engine/` and updates the
`@toyart/*` and engine npm entries of `client/deno.json`; your own entries there stay as they are.

Keep `PrivateAssets="all"` on the `ToyArtEngine.Client` reference: it keeps Client Sync and the
client embed out of projects that reference `Server/`, such as a test project.

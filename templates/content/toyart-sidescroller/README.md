# ToyGame

A side-scroller made with ToyArtEngine: a C# server and a Deno + Vite TypeScript client. Run and
jump through three short mushroom meadows, hop across giant mushroom caps, collect coins, jump on
patrolling ladybugs, touch checkpoints and step through the portal at the end of each meadow.
Hearts and a coin counter sit in the corner; the game opens on a title over the first meadow, and
Escape opens the engine's pause menu with settings. With the Game server the meadows are
multiplayer: coins go into a server-side inventory, ladybugs are simulated by one Player for
everyone, and a portal takes the whole Room to the next meadow.

The meadows are built only from the engine's procedural art: the `storybook` Style in the
`golden-backlight` Lighting Mood (a warm light low behind the scene, amber haze, light shafts and
drifting motes), ground faced with rounded stone lumps under a grass lip, real grass, giant
mushrooms whose caps are the ledges, props along the path, layers of mushrooms and hills behind,
and a hero and ladybugs that are Toy Figures.

Almost all of it comes from the engine's **gameplay kit** (`@toyart/engine/kit`): the Levels are
JSON documents that put kit Components on blocks, coins, ladybugs, checkpoints and portals. The
Game's own code is a few small files you can read in one sitting.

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
engine into `client/.toyart/engine/` (Client Sync); the server starts the Vite dev server in
`client/` and proxies it, so saving a file in `client/` updates the running Game. Without the
server (no sign-in, offline only): `cd client && deno task dev:vite`, then http://localhost:5173.

Controls: A / D, the arrows or the left stick run, Space or gamepad South jumps, Escape or Start
pauses. Dev builds add the developer tools: F1 opens the in-game editor, and F2 (Dev Tools), F3
(profiler) and Shift+F2 (Network) toggle panels in the Tool Dock. `?level=level.meadow-2`
in the URL starts another meadow.

## What it shows

| Where                                           | What                                                                                                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client/content/levels/meadow-{1,2,3}.level.json` | The three meadows (Perspective `sideScroller`, Style `storybook`, Mood `golden-backlight`): ground from `prefab.block`, collider-only ledges each dressed by a `mushroom.giant`, coins, ladybugs, a checkpoint and a portal; the Player Character, a `toyFigure` humanoid with `health` and `respawner`; the dressing (`*-face` Kit Grids, `*-grass` Grass Fields, `*-props`, shafts, `backdrop-*`) is visual only |
| `client/content/recipes/`                       | `meadow.ledge-face` (the stone face in front of the ground) and `meadow.props` (props along the path)                                                                                                     |
| `client/content/prefabs/coin.prefab.json`       | `collectible` (item `coin`): offline the kit counts it, in a Room the built-in `PickUp` asks the server                                                                                                  |
| `client/content/prefabs/ladybug.prefab.json`    | A `toyFigure` critter with `patrol` + `stompable` + `contactDamage` + `health` on a small Character Controller; `networked` delegated                                                                     |
| `client/content/prefabs/checkpoint.prefab.json` | `checkpoint` on a sensor: falling off or losing every heart respawns there with full hearts                                                                                                              |
| `client/content/prefabs/portal.prefab.json`     | `levelPortal` to the next meadow (the last one leads back to the first)                                                                                                                                  |
| Meadow 2's `ladybug-nest`                       | A `spawner`: two ladybugs at a time, six in all; in a Room the server runs it                                                                                                                            |
| `client/toyart.project.ts`                      | The Project Definition: `createKitPlugin({ features })` with the five kit features this Game uses, the Game Plugin, multiplayer                                                                           |
| `client/src/room_portals.ts`                    | In a Room a portal changes the Room's Level (`game.room.changeLevel`) instead of only this client's                                                                                                      |
| `client/src/online.ts`                          | Links `game.room` to the Systems, installs the default Screens (`@toyart/engine/screens`) and toasts `LevelComplete`                                                                                     |
| `client/src/ui/hud.ts`                          | `hudHearts` and `hudCounter` (with a coin icon) read the Player's `health` and `kitItems.count("coin")`                                                                                                  |
| `client/src/ui/screens.ts`                      | The default Screens' options: the title over a live backdrop and the loading tips                                                                                                                        |
| `protocol/schema.ts`                            | The `items` table (what `PickUp` may grant) and the Game event `LevelComplete`; no Game Actions of its own                                                                                               |
| `Server/Rules/`                                 | The item catalog and `LevelCompleteHooks.cs`, which sends `LevelComplete` when a Room starts its next meadow                                                                                             |

## Where to start changing it

- **Move things around:** press F1, drag blocks, coins and ladybugs with the Gizmos, Ctrl+S (needs
  `dotnet run`). The documents in `client/content/levels/` change, so the edit shows up in git.
- **Tune a ladybug:** its `patrol` (`pointA`, `pointB`, `speed`, `chaseRangeM`), `contactDamage`
  (`amount`, `knockbackSpeed`) and `stompable` (`bounceSpeed`) in `ladybug.prefab.json`, or per
  ladybug in a Level by overriding the field on its entry.
- **Tune the hero:** the Player entry in each Level: `health.max` for more hearts,
  `characterController.movement` (`ground.maxSpeed`, `jump.height`, `jump.airJumps: 1` for a double
  jump).
- **Move a ledge:** a ledge is an invisible box collider (`ledge-N`) with a giant mushroom
  (`ledge-N-mushroom`) whose cap top meets it; move both, and keep the mushroom's `height` override
  reaching the ledge's top (`src/meadow_look_test.ts` checks it).
- **Change the look:** the Level's `settings.style` picks the Style and its Lighting Mood
  (`soft-daylight` or `bright-noon` instead of `golden-backlight`); the dressing Entities
  (`*-face`, `*-grass`, `*-props`, `shaft-*`, `backdrop-*`) only draw, so they can change freely.
- **Add a meadow:** copy `meadow-3.level.json` to `meadow-4.level.json`, change its `id` to
  `level.meadow-4`, point Meadow 3's portal at it, add its name `level.meadow-4` (the loading
  Screen shows it too) to `client/content/strings/en.strings.json`. The dev server picks the new file up at once (`AGENTS.md`
  explains what a release build ships).
- **New enemy behaviour:** the kit's Components are plain data. Write a System in `client/src/` that
  drives `characterIntent.move` for Entities with your own Component, list it in
  `src/game_plugin.ts`, and keep `stompable`, `contactDamage` and `health` for the rest.
- **More kit features:** add `"interaction"`, `"signals"` (switches, doors, lifts) or `"dialogue"`
  to `features` in `toyart.project.ts`. The engine repository's `docs/gameplay-kit.md` lists them.

## Multiplayer

With the Game server running every tab joins a Room of the current meadow by itself. To try it,
open http://localhost:5000/#tab-guest in two tabs (`#tab-guest` signs each tab in as its own guest
in dev builds). Shift+F2 opens the Network panel: the connection rows, simulated latency and loss.

- **Coins** are server-owned (`networked` with `simulation: "server"`). Touching one hides it at
  once and calls the built-in `PickUp`; the server checks that it still exists and that the Player
  is close enough, then removes it and adds it to the Player's inventory (the `items` table in
  `client/content/tables/items.table.json` says what may be granted).
- **Ladybugs** are delegated: the server picks one Player (the lowest round-trip time) to simulate
  each, and hands it to another when that Player leaves. A stomp on a ladybug someone else
  simulates is sent to its Owner as the engine's `Damage` message; the Owner then reports the defeat
  with the built-in `Defeat`, which only the Owner may call.
- **The nest** on Meadow 2 is run by the server from the Level document, which spawns its ladybugs
  for everyone.
- **Portals** change the Room's Level for every member (`client/src/room_portals.ts`). By default
  the engine lets only a Room's host change Level; `Server/Rules/ToyGameRules.cs` lets every Player
  do it unless `ToyArt:Realtime:LevelChange` is set in `Server/appsettings.json`. When the next
  meadow starts, the server sends `LevelComplete` and every client shows a toast.

## Check and test

```sh
dotnet test        # the server tests in Server.Tests/ (RoomFixture)
cd client
deno task check    # type-check the client
deno task test     # headless tests (src/*_test.ts)
```

The client tests use the Game test kit, `createTestWorld()` from `@toyart/engine/testing`: a
headless Game of the Project Definition that steps Ticks one by one. `src/meadow_test.ts` stomps a
ladybug, runs into one and respawns at the checkpoint after a fall, collects coins and walks through
the portal to Meadow 2; `src/room_portals_test.ts` checks the portal in a Room.
`src/meadow_look_test.ts` checks the look (Style, Lighting Mood, Toy Figures, the mushroom caps on
the ledges) and `src/look_size_test.ts` keeps each meadow with its Recipes within 150 kB gzip.

The server tests in `Server.Tests/` use `RoomFixture` from the `ToyArtEngine.Testing` package: a
Room of a meadow runs in-process with the Game's registrations, a manual clock and fake Players.
`LadybugTests.cs` checks that a ladybug gets a delegated Owner and is handed over on a disconnect,
that only its Owner may `Defeat` it and that the nest spawns; `LevelCompleteTests.cs` checks the
event. The guide is `docs/game-testing.md` in the ToyArtEngine repository.

## Publish

```sh
dotnet publish Server -c Release -r linux-x64    # or win-x64, osx-arm64, ...
```

Publishing builds the client (`deno task build` in `client/`) and embeds `client/dist/` in one
Native AOT binary that serves the Game. Outside Development the server needs
`TOYART__AUTH__SIGNINGKEY` (a base64 key of at least 32 bytes) and stops at startup with
**TAE8501** without one.

## Upgrade the engine

Set the new version in both `PackageReference`s of `Server/ToyGame.Server.csproj` and in the
`ToyArtEngine.Testing` reference of `Server.Tests/ToyGame.Server.Tests.csproj`, then run
`dotnet build Server`. The build copies the new engine into `client/.toyart/engine/` and updates the
`@toyart/*` and engine npm entries of `client/deno.json`; your own entries there stay as they are.

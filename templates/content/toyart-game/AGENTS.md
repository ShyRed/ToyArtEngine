# AGENTS.md

ToyGame is a game made with ToyArtEngine: a C# server (`Server/`, ASP.NET Core, Native AOT) and a
TypeScript client (`client/`, Deno + Vite, three.js WebGPU, Rapier physics) with a handcrafted toy
look. The client uses only the engine's public API: `@toyart/engine`, `@toyart/engine/vite` and
`@toyart/engine/preact`, plus `@toyart/editor` in Editor Extension files only.

This file is the same in every Game made from a ToyArtEngine template. `README.md` describes this
Game's own content: what it shows, its controls, its Levels, Prefabs, Systems and Rule Handlers,
and where to start changing it. Read it next.

## Map

| Path                       | What lives there                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `client/main.ts`           | The page: `createGame({ container: "#game", project })`, the UI Plugin, `start()`                                           |
| `client/toyart.project.ts` | The Project Definition (`defineProject`): Plugin, Level Scripts, first Level, strings                                       |
| `client/src/`              | Gameplay: Components, Resources and Systems (one concept per file; `README.md` lists them) in the Plugin (`game_plugin.ts`) |
| `client/src/online.ts`     | Resource `online`: `game.room` and `game.actions` for Systems (`connectOnline(game)` in `main.ts`)                          |
| `client/src/generated/`    | `game_protocol.g.ts`, generated from `protocol/schema.ts` by `deno task codegen`. Never edit                                |
| `client/src/ui/`           | HUD widgets and Screens in the UI Plugin (`game_ui_plugin.ts`)                                                              |
| `client/src/*_test.ts`     | Headless tests: `createTestWorld({ project })` (`@toyart/engine/testing`) or `createGame({ headless: true })`               |
| `client/content/`          | Content Folder: `levels/*.level.json`, `prefabs/*.prefab.json`, `recipes/*.recipe.json`, `strings/`, `assets.manifest.json` |
| `client/vite.config.ts`    | `plugins: toyartVite()`                                                                                                     |
| `client/.toyart/engine/`   | Engine source copied by Client Sync. Generated: never edit, never commit                                                    |
| `client/tools/doctor.ts`   | `deno task doctor` (a copy shipped by the engine; do not edit)                                                              |
| `Server/Program.cs`        | `AddToyArtEngine().UseEmbeddedClient(...).AddToyGameRules()`, `MapToyArtEngine()`                                           |
| `Server/Rules/`            | Rule Handlers (`*Handler.cs`) and their registration (`ToyGameRules.cs`)                                                    |
| `Server/Generated/`        | `GameProtocol.g.cs`, generated from `protocol/schema.ts` by `deno task codegen`. Never edit                                 |
| `Server.Tests/`            | xUnit tests of the Rule Handlers with `RoomFixture` (`ToyArtEngine.Testing`): a Room in-process, fake Players               |
| `Server/appsettings*.json` | Server settings (`ToyArt:*`, `Persistence:Scope` `Level`); Development runs Vite in `client/` through the Dev Proxy         |
| `protocol/`                | The Game protocol: `schema.ts` (Game Actions, events, Entity messages, data tables) and `protocol.lock.json`                |

## Commands

| Goal                          | Command                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Check the tools are installed | `deno task doctor` (in `client/`)                                              |
| Run the Game (server + Vite)  | `dotnet run --project Server`, open http://localhost:5000                      |
| Client only, without a server | `deno task dev:vite` (in `client/`), http://localhost:5173                     |
| Edit the Level in the Game    | F1 in the running Game, Ctrl+S saves (needs the server), Ctrl+K lists commands |
| Type-check the client         | `deno task check` (in `client/`)                                               |
| Headless tests                | `deno task test` (in `client/`)                                                |
| Server tests                  | `dotnet test` (in the Game folder; `Server.Tests/`)                            |
| Regenerate the Game protocol  | `deno task codegen` (in `client/`; `codegen:check` only compares)              |
| Format and lint               | `deno fmt` and `deno lint` (in `client/`); `dotnet format` (C#)                |
| Build the server              | `dotnet build Server` (also runs Client Sync when the engine version changed)  |
| Publish one binary            | `dotnet publish Server -c Release -r linux-x64` (builds and embeds the client) |

## Rules

- **Data first.** Components are plain serializable data (`defineComponent`), Systems are functions
  (`defineSystem`), Resources hold shared state (`defineResource`). Register them in a Plugin
  (`definePlugin`) that the Project Definition lists. three.js objects are derived render state,
  never the source of truth.
- **Levels and Prefabs are JSON documents** in `client/content/`. Place Entities there; reference
  Assets by Asset ID (`prefab.<name>` for `prefabs/<name>.prefab.json`, `level.<name>` for
  `levels/<name>.level.json`), never by path. Keep the canonical form:
  sorted keys, a complete `componentVersions`, a Stable ID (`id`) on every entry.
- **Content in dev and in release.** The dev server scans `client/content/` live, so new and edited
  documents work at once. A release build ships the files listed in the committed
  `assets.manifest.json`; the tools that regenerate it for Games come with a later engine version.
- **The in-game editor.** F1 in a dev build opens Edit Mode on the current Level (Ticks held,
  Level Script not run); F1 again starts a Test Run and returns to the edits afterwards. With
  `dotnet run` (Development) Ctrl+S saves through the Game server into `client/content/` as
  canonical JSON, so editor saves and hand edits produce the same files; without the server
  (`deno task dev:vite`) saving is disabled (TAE9606). Prefer the editor or the documents for
  Level layout; keep the Level documents canonical either way.
- **Editor Extensions.** Custom panels, field editors, Gizmos, tools and palette commands go in an
  extension file you add (for example client/editor_ext.tsx) that default-exports
  `defineEditorExtension(...)` from `@toyart/editor`, listed lazily in the Project Definition:
  `editor: { extensions: [() => import("./editor_ext.tsx")] }`. Never import `@toyart/editor`
  from gameplay code or `main.ts`; change the World from an extension only through Editor Commands
  (`session.commands.run(...)`) and address Entities by Stable ID.
- **Shipping the editor** needs `toyartVite({ editor: true })`, `createGame({ editor: "ship" })`
  and Accounts with the `editor` role; by default a published build contains no editor code.
- **UI is HTML/CSS** on the engine's Overlay, never drawn into the canvas. Texts come from String
  Tables: put the key in `data-toy-text` or a HUD widget's `key`, add the English text to
  `content/strings/en.strings.json`. Create elements through `ui.document`, not the global
  `document`, so headless tests can use a fake one.
- **Server authority.** The server owns persistence, Accounts and validation. Anything that affects
  gameplay across clients belongs on the server; visual variation stays on the client.
- **Game protocol and codegen.** Game Actions, Game events, Entity messages and data tables are
  declared once in `protocol/schema.ts` (tags 10000 and up, unique, never reused; append fields
  only, or raise `protocolVersion`). After every edit run `deno task codegen` in `client/` and
  commit `protocol/protocol.lock.json`, `client/src/generated/game_protocol.g.ts` and
  `Server/Generated/GameProtocol.g.cs`; never edit those by hand.
- **Rule Handlers.** One `IGameActionHandler<TRequest, TResult>` per Game Action in
  `Server/Rules/`, registered in `ToyGameRules.cs`. It runs on the Room thread: read and change the
  Room only through its context (`context.Room`, `context.Player`), never block or use
  `ConfigureAwait(false)`, and validate everything the client sends against the server's state
  (positions, what still exists). Refuse with `GameError.From(GameProtocol.<Action>Errors.<Name>)`;
  each error's key needs an English text in `client/content/strings/en.strings.json`. Change the
  world through `context.Room.Edits` (Edit Layer `Place`/`Remove`, saved with the Game World) and
  items through `context.Player.Inventory` (checked against the `items` table).
- **Client side of actions.** Systems reach `game.actions` and `game.room` through the `online`
  Resource (`joinedRoom(world)`); offline (`null`) they play locally. Call actions with
  `actions.call(Descriptor, request)` and show failures with `actions.localize(error)`.
- **Networked Entities.** A Level or Prefab Entity with `networked` is bound by the server: its
  Owner simulates it, everyone else holds a `netRemote` copy. Systems that move Entities skip
  `netRemote` ones; to move another Player's Entity send an Entity message
  (`game.room.sendEntityMessage`) or ask for ownership (`game.room.requestOwnership`).
- **Persistence.** `Persistence:Scope` `Level` saves each Level as a Game World (positions,
  inventories, Player data, Edit Layer ops) every 10 s and on shutdown. Keep Stable IDs of
  networked Level entries stable: saves refer to them.
- **Multiplayer.** With the server running, the Game joins a Room of the current Level by itself
  (`multiplayer` in the Project Definition; `mode: "off"` disables it; `game.room` for code).
  Each client simulates only its own Player Character; other Players appear as Remote Copies
  marked `netRemote`, without `playerInput` or a Character Controller. Gameplay Systems that react
  to the Player require `playerInput` or exclude `netRemote`. To share a Component of the Player
  Character with other Players, list it in `multiplayer.replicate` and keep it small plain data
  (at most 4 KB). Test with several tabs at `http://localhost:5000/#tab-guest`; headless tests run
  offline: a headless Game has no server connection unless `account.enabled` is set; then pass
  `multiplayer: { mode: "off" }` to `createGame` (this Project sets `mode: "auto"`).
- **Generated Levels.** A Level may name a Level Recipe in `settings.recipe` (a
  `content/recipes/*.recipe.json`; `README.md` says whether this Game has one). Its `critical` steps (terrain, layout, placements)
  run on the server in C# and decide collision and spawns; its `cosmetic` steps dress them on each
  client. Never compute gameplay from cosmetic output, and never add a TS Generator named like a
  Critical Generator. New Critical Generators implement `ICriticalGenerator` in `Server/` with
  integer math only and are registered with `AddCriticalGenerator<T>()`. Read the Level's data
  through `game.critical` (client) and `context.Critical` (Rule Handlers). Such a Level needs the
  server; offline it has no ground (TAE9021).
- **Open Worlds.** A generated Level with `settings.openWorld` streams: the server generates its Level Recipe
  per Chunk and hosts one shared Open World Room; each client builds the Chunks in its Streaming
  Rings (`rings.simulate` 1, `render` 3, `lowDetail` 6 by default; optional `bounds` and
  `seaLevel`). Read it through `game.openWorld` (`chunk`, `stats`, `whenSettled`, `teleport`).
  Players build and sculpt only through `game.openWorld.editKitPiece` / `editTerrain` (server
  checked: `ToyArt:OpenWorld:EditPermission`, `EditsPerSecond`); Rule Handlers use
  `context.Room.Edits.Terrain`, `PlaceKitPiece` and `RemoveKitPiece`. Never read absolute float
  positions in procedural shaders or seeds (use Chunk Keys and Chunk-local positions: the Floating
  Origin Recenters every kilometre), and never unregister a Generator Version an Open World is
  pinned to (TAE8955).
- **Do not edit generated files:** `client/.toyart/`, `client/dist/`, `client/content/schemas/`,
  `client/content/assets.manifest.json`, and the `@toyart/*` and engine npm entries of
  `client/deno.json` (Client Sync rewrites them on an engine upgrade; your own entries stay).
- **Gameplay Kit.** `createKitPlugin()` from `@toyart/engine/kit` adds ready-made features
  (collectibles, health, checkpoints, NPCs, dialogue, Spawners, Build Mode, ...) configured by
  Components in the Level. A file that imports the kit and declares its own Components, Resources
  or events augments `ComponentTypes`, `ResourceTypes` and `EventTypes` on `"@toyart/core"`
  (`declare module "@toyart/core" { interface ComponentTypes { ... } }`), not on
  `"@toyart/engine"`: augmenting the engine's re-export hides the kit's own entries and
  `deno task check` fails. `InputActions` stays on `"@toyart/engine"`.
- **Tests.** Every behaviour change gets a headless test next to the code (`*_test.ts`).
- **Errors** carry a `TAEnnnn` code; the engine's error catalog explains each one and how to fix it.

## Engine upgrade

Set the new version in both `PackageReference`s (`ToyArtEngine.Server`, `ToyArtEngine.Client`) of
`Server/ToyGame.Server.csproj` and in the `ToyArtEngine.Testing` reference of
`Server.Tests/ToyGame.Server.Tests.csproj`, then run `dotnet build Server`. The build copies the new
engine into `client/.toyart/engine/` and updates the engine entries of `client/deno.json`.

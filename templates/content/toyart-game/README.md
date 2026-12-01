# ToyGame

A game built with ToyArtEngine: a C# server and a Deno + Vite TypeScript client. The starter is a
small top-down toy that collects marbles on a felt playroom floor, with a HUD counter and a pause
Screen.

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

Open http://localhost:5000 (`cd client && deno task dev` does the same). The first build copies the engine into `client/.toyart/engine/` (Client
Sync) and the server starts the Vite dev server in `client/` and proxies it: saving a file in
`client/` or `client/content/` updates the running Game. `dotnet run` uses the Development profile
(`Server/Properties/launchSettings.json`): a generated signing key and the Content Folder
`client/content/` (`Server/appsettings.Development.json`).

Controls: WASD / arrows / left stick move, Escape / Start pauses. F1 opens the in-game editor and
F3 toggles the debug overlay in dev builds.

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
default-export `defineEditorExtension({ name, panels, commands, ... })` from `@toyart/editor` in that
file. Extension code loads with the editor and never reaches the Game's bundle. Changes to your
Plugins' Systems and Behaviors reload in place while the editor is open; your unsaved edits stay.

The editor is not in a published build. To ship it to trusted Players, build with
`toyartVite({ editor: true })`, create the Game with `editor: "ship"` in `client/main.ts`, and give
those Accounts the `editor` role.

## Multiplayer

With the Game server running, every tab joins a Room of the current Level on its own: each Player
moves their own toy at once, and the other Players' toys follow smoothly. To try it, open
http://localhost:5000/#tab-guest in two tabs: `#tab-guest` signs each tab in as its own guest (dev
builds only; two plain tabs share one Account and the second replaces the first). F3 shows the
connection rows (status, Join Code, round-trip time, bytes/s); F2 → Network simulates latency and
loss and switches to readable JSON messages. `#join=CODE` in the URL joins a given Room.

Without the server (`deno task dev:vite`) the Game runs offline. Settings live in the Project
Definition (`multiplayer: { mode, join, replicate, playerPrefab, ... }`; `mode: "off"` disables
it), in `game.room` for code (`list`, `create`, `join`, `quickJoin`, `leave`), and on the server
under `ToyArt:Realtime` (`Mode: "SinglePlayer"` for one-Player Rooms). The guide is
`docs/multiplayer.md` in the ToyArtEngine repository.

## Check and test

```sh
cd client
deno task check    # type-check the client
deno task test     # headless tests (src/*_test.ts)
```

## Publish

```sh
dotnet publish Server -c Release -r linux-x64    # or win-x64, osx-arm64, ...
```

Publishing builds the client (`deno task build` in `client/`) and embeds `client/dist/` in one
Native AOT binary that serves the Game. Outside Development the server needs
`TOYART__AUTH__SIGNINGKEY` (a base64 key of at least 32 bytes) and stops at startup with
**TAE8501** without one.

## Layout

| Path                       | Content                                                                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Server/`                  | C# server (`ToyGame.Server.csproj`) on the `ToyArtEngine.Server` and `ToyArtEngine.Client` packages. Critical generators and authoritative rules go here. |
| `client/main.ts`           | The page: creates the Game and adds the HUD and pause Screen.                                                                                             |
| `client/toyart.project.ts` | The Project Definition: Content Folder, Plugin, Level Scripts, first Level, String Tables.                                                                |
| `client/src/`              | Gameplay (Components, Resources, Systems in a Plugin) and the UI (`src/ui/`).                                                                             |
| `client/content/`          | Level and Prefab documents, String Tables, the Asset Manifest. Assets are referenced by Asset ID.                                                         |
| `client/vite.config.ts`    | `toyartVite()`: every Vite plugin the Game needs.                                                                                                         |
| `client/.toyart/engine/`   | Engine source copied by Client Sync on `dotnet build`. Generated: do not edit or commit.                                                                  |

## Upgrade the engine

Set the new version in both `PackageReference`s of `Server/ToyGame.Server.csproj`, then run
`dotnet build Server`. The build copies the new engine into `client/.toyart/engine/` and updates the
`@toyart/*` and engine npm entries of `client/deno.json`; your own entries there stay as they are.

Keep `PrivateAssets="all"` on the `ToyArtEngine.Client` reference: it keeps Client Sync and the
client embed out of projects that reference `Server/`, such as a test project.

# ToyArtEngine.Templates

`dotnet new` templates for ToyArtEngine games.

```sh
dotnet new install ToyArtEngine.Templates
dotnet new toyart-game -n MyGame          # optional: --EngineVersion 0.1.0, --engine-source <folder>
cd MyGame
deno task --cwd client doctor             # checks Deno and the .NET SDK
dotnet run --project Server               # http://localhost:5000, starts Vite behind the Dev Proxy
```

| Short name            | Identity                              | Creates                                                                                                  |
| --------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `toyart-game`         | `ToyArtEngine.Templates.Game`         | The base Game: `Server/` (C#), `Server.Tests/` (RoomFixture tests), `client/` (Deno + Vite), `AGENTS.md`, `Dockerfile` |
| `toyart-sidescroller` | `ToyArtEngine.Templates.Sidescroller` | The same layout with a side-scroller: Levels joined by portals, enemies to stomp, checkpoints, coins     |
| `toyart-topdown`      | `ToyArtEngine.Templates.Topdown`      | The same layout with a top-down Game: a generated Level, an NPC with paths, a dialogue, a gated door     |
| `toyart-openworld`    | `ToyArtEngine.Templates.Openworld`    | The same layout with an Open World: Build Mode with a Kit Piece palette and a World Transformation Event |

Every template creates `MyGame.slnx` with `Server/` and `Server.Tests/`, so `dotnet test` in the
Game folder runs its RoomFixture tests (`ToyArtEngine.Testing`), and `deno task test` in `client/`
runs its headless `createTestWorld` tests (`@toyart/engine/testing`).

| Parameter         | Default            | Effect                                                                                          |
| ----------------- | ------------------ | ----------------------------------------------------------------------------------------------- |
| `--EngineVersion` | the engine version | Version of the `ToyArtEngine.Server`, `ToyArtEngine.Client` and `ToyArtEngine.Testing` packages |
| `--engine-source` | empty              | A folder with packed engine packages; its `nuget.config` takes `ToyArtEngine.*` from it only    |

Released versions are on nuget.org (`dotnet new install ToyArtEngine.Templates`). To try the
engine's current code instead, pack it from the engine repo and point the template at the folder:

```sh
dotnet pack -c Release -o artifacts/packages
dotnet new install artifacts/packages/ToyArtEngine.Templates.0.1.0.nupkg
dotnet new toyart-game -n MyGame -o ../MyGame --engine-source "$(pwd)/artifacts/packages"
```

The `-o ../MyGame` keeps the Game outside the engine repository; inside it, the Game would pick up
the repo's Deno workspace (and, without the Game's own `Directory.*.props` files, its MSBuild
settings and central package management).

A repacked package with an unchanged version is not picked up while NuGet has the old one in its
cache; `deno task template:smoke` avoids that with its own `NUGET_PACKAGES` folder.

## Docker

Every template creates a `Dockerfile` and a `.dockerignore` in the Game folder (ADR 0114; the
Starter Templates take them from the base template). The image is a Native AOT build of `Server/`
with the client embedded, on a chiseled Ubuntu base without a shell, run as the non-root user
`app`, with every file the server writes in the volume `/data`:

```sh
cd MyGame
docker build -t mygame .
docker run -d -p 8080:8080 -v mygame-data:/data \
  -e TOYART__AUTH__SIGNINGKEY=$(openssl rand -base64 32) mygame
```

The guide (reverse proxy with `compose.yaml`, forwarded headers, health probes, upgrades) is
[docs/deploy/docker.md](../docs/deploy/docker.md); the other ways to deploy are in
[docs/deploy/](../docs/deploy/README.md). `deno task template:smoke --mode docker` builds the base
template's image, checks that it stays at or below 100,000,000 bytes, runs it on a volume and
checks that an Account survives a container replacement; CI runs it as the `template-docker` job.
The build context is the Game folder, so an `--engine-source` folder must be inside it for
`docker build` to find the packages.

## Starter Templates are overlays

The three starters are overlays on the base template (ADR 0106). A starter folder
`content/toyart-<starter>/` holds its `.template.config/` and exactly these **overlay paths**:

| Overlay path               | What the starter supplies                                                           |
| -------------------------- | ----------------------------------------------------------------------------------- |
| `client/src/`              | Its gameplay, UI and tests (`*_test.ts`)                                            |
| `client/content/`          | Its Levels, Prefabs, Recipes, String Tables and Asset Manifest                      |
| `client/toyart.project.ts` | Its Project Definition (`gameProject`, named `toygame` like every template)         |
| `protocol/`                | Its Game protocol (`schema.ts`, `protocol.lock.json`)                               |
| `Server/Rules/`            | Its Rule Handlers and `ToyGameRules.cs` (`AddToyGameRules`, called by `Program.cs`) |
| `Server/Generated/`        | Its generated `GameProtocol.g.cs`                                                   |
| `Server.Tests/`            | Its RoomFixture tests (`ToyGame.Server.Tests.csproj`)                               |
| `README.md`                | Its README                                                                          |

Everything else (`Server/Program.cs`, the `.csproj` files of `Server/`, `client/main.ts`,
`client/deno.json`, `client/vite.config.ts`, `client/index.html`, `client/tools/`, `ToyGame.slnx`,
`AGENTS.md`, the build props and `global.json`) comes from `content/toyart-game/`:
`ToyArtEngine.Templates.csproj` packs every base file outside the overlay paths into each starter's
package folder. So **to read a starter, read its folder for the Game and the base folder for the
shared frame**. The shared `client/main.ts` imports `gameProject` from `toyart.project.ts`,
`gameUiPlugin` from `src/ui/game_ui_plugin.ts` and `connectOnline` from `src/online.ts`, so every
starter provides those three; `templates/overlay_test.ts` checks that, the overlay paths, and that
each starter's `template.json` matches the base but for its identity, short name and texts. A
change to a shared file changes all four templates.

## Working on the templates

- Template sources live in `content/<template>/`; `ToyArtEngine.Templates.csproj` packs them and
  never compiles them (`EnableDefaultItems=false`).
- `sourceName` is `ToyGame`: every occurrence in file names and contents becomes the `-n` name, and
  its lower-case form (`toygame`) becomes the Project id.
- `TOYART_ENGINE_VERSION` is replaced by the `EngineVersion` parameter. Its `defaultValue` must equal
  `VersionPrefix` in `Directory.Build.props`; the build fails otherwise (lockstep versioning).
- Every `content/<template>/client/` is a Project of the engine repo: `deno task assets:import`
  imports its Content Folder (the imported files and the manifest are committed, so a new Game runs
  without the import tools), `deno task codegen` regenerates its Game protocol, and `deno task fmt`,
  `lint`, `check` and `test` cover it (`check:templates` and `test:templates` run each client as its
  own program against the repo's `packages/` through the generated `templates/check.deno.json`).
- The Managed Imports in the committed `client/deno.json` equal what Client Sync writes for the
  current engine, so a new Game's first sync changes no import (tested).
- `deno task template:smoke [--template <shortName>]` packs the engine, generates a Game from the
  packed template and builds, checks, tests, runs and publishes it (QA-15); CI runs it once per
  template. `--mode run|aot|all|docker` picks the steps (`docker` builds and runs the Game's
  image), `--packages <dir>` tests already packed files instead of packing, and
  `--feed <url> --version <v>` installs the template and the engine from a feed (with
  `TOYART_FEED_TOKEN` as the feed's password, as the release workflow does with the staging feed).
  Try the base template by hand without publishing:
  `dotnet new install ./templates/content/toyart-game`, then `dotnet new uninstall` with the same
  path when done. A starter folder is not a complete template on its own: install it from the
  packed `ToyArtEngine.Templates` package.

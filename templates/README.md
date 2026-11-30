# ToyArtEngine.Templates

`dotnet new` templates for ToyArtEngine games.

```sh
dotnet new install ToyArtEngine.Templates
dotnet new toyart-game -n MyGame          # optional: --EngineVersion 0.1.0, --engine-source <folder>
cd MyGame
deno task --cwd client doctor             # checks Deno and the .NET SDK
dotnet run --project Server               # http://localhost:5000, starts Vite behind the Dev Proxy
```

| Short name    | Identity                      | Creates                                                                                     |
| ------------- | ----------------------------- | ------------------------------------------------------------------------------------------- |
| `toyart-game` | `ToyArtEngine.Templates.Game` | `Server/MyGame.Server.csproj` (C#) + `client/` (Deno + Vite starter Game), `global.json`, `AGENTS.md` |

| Parameter         | Default            | Effect                                                                                     |
| ----------------- | ------------------ | ------------------------------------------------------------------------------------------ |
| `--EngineVersion` | the engine version | Version of the `ToyArtEngine.Server` and `ToyArtEngine.Client` packages                    |
| `--engine-source` | empty              | A folder with packed engine packages; the Game gets a `nuget.config` that uses it first    |

The packages are not on nuget.org yet (M17). Until then, pack them from the engine repo and point
the template at the folder:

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

Planned variants: `toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`.

## Working on the templates

- Template sources live in `content/<template>/`; `ToyArtEngine.Templates.csproj` packs them and
  never compiles them (`EnableDefaultItems=false`).
- `sourceName` is `ToyGame`: every occurrence in file names and contents becomes the `-n` name, and
  its lower-case form (`toygame`) becomes the Project id.
- `TOYART_ENGINE_VERSION` is replaced by the `EngineVersion` parameter. Its `defaultValue` must equal
  `VersionPrefix` in `Directory.Build.props`; the build fails otherwise (lockstep versioning).
- `content/toyart-game/client/` is a Project of the engine repo: `deno task assets:import` imports
  its Content Folder (the imported files and the manifest are committed, so a new Game runs without
  the import tools), and `deno task fmt`, `lint` and `check` cover it (`check` against the repo's
  `packages/` through the generated `templates/check.deno.json`).
- The Managed Imports in the committed `client/deno.json` equal what Client Sync writes for the
  current engine, so a new Game's first sync changes no import (tested).
- `deno task template:smoke` packs the engine, generates a Game from these files and builds, checks,
  runs and publishes it (QA-15). Try the template by hand without publishing:
  `dotnet new install ./templates/content/toyart-game`, then `dotnet new uninstall` with the same
  path when done.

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

Controls: WASD / arrows / left stick move, Escape / Start pauses. F3 toggles the debug overlay in dev builds.

Without the server (no sign-in): `cd client && deno task dev:vite`, then http://localhost:5173.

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

# ToyArtEngine

A web game engine for games that look like **handmade toys brought to life**: painted vinyl, soft
clay, felt, lacquered wood and paper-craft, lit softly and animated with snap and bounce.

- **3D and 2.5D**: top-down / three-quarter adventures, side-scrolling platformers and full 3D, in
  level-based scenarios or large streamed open worlds.
- **Procedural everything**: meshes and building blocks, textures, sound effects and music, plus
  import of glTF meshes, textures, audio and MIDI.
- **In-game editor**: press F1 inside the running game to edit levels; changes save to the server
  ([guide](docs/editor.md)).
- **Multiplayer built in**: a C# .NET Native AOT server handles Rooms, Open Worlds, persistence,
  accounts and asset storage, with distributed authority over a MessagePack protocol.
- **Readable by design**: a small data-first ECS and a plain API that humans and AI agents can use
  without guessing.

Client: TypeScript on Deno, three.js `WebGPURenderer` (WebGL2 fallback), Rapier physics, HTML/CSS UI.
Server: C# .NET 11, ASP.NET Core, SQLite. Distributed as NuGet packages, with a `dotnet new` template.

## Status

**Pre-alpha, milestone M11 "Procedural Building Blocks".** Cosmetic Generators in TypeScript
build toy-scale meshes: rounded primitives, Kit Pieces that auto-tile, houses from a small shape
grammar, trees, flowers, rocks and decor scatter. Recipes and Generator Presets are JSON files, so
a new tree or house type is data, not code (`tree.tall-pine.recipe.json` extends a shipped fir and
shows up in the catalog). Generation runs in a pool of module workers; render draws the results
instanced with wind sway or merged into Static Batches per Chunk, with decor density following the
Quality Preset (10,000 grass tufts in 3 batches). In the F1 editor, the Kit brush paints Kit
Pieces with auto-tiling and undo, Recipes drop into the Level, their params are tuned live in the
inspector, and a Recipe bakes to a GLB that records how to regenerate it. `deno task
procgen:preview` draws contact sheets of every Generator Preset on the CPU (in CI too). Seeds
follow one hierarchy in TypeScript and C#. Guide: [docs/art-style/asset-authoring.md](docs/art-style/asset-authoring.md).

M10 added Authority, Game Actions and Saves: the server reads each Room's
Level, binds its networked Entities and places every Player Character itself. Ownership moves by
request (two Players asking for the same box: exactly one gets it), Entities no Player owns are
simulated by the nearest Player, Entity messages reach their Owner, and each client receives only
the Entities within two Chunks of its Player Character. A Game declares its own Game Actions,
events, Data tables and server-visible Components in its own `protocol/schema.ts`; `deno task
codegen` writes TypeScript and C#, and C# Rule Handlers answer with results or stable, localizable
error codes (a built-in inventory included). Player saves and the Game World, with its Edit Layers,
survive a server restart (flushed every 10 s and on graceful shutdown); the Host changes the Level
with a ready check, and invite links (`/#join=K7QP`) join a Room directly. Guides:
[docs/game-protocol.md](docs/game-protocol.md), [docs/multiplayer.md](docs/multiplayer.md).

M09 added Protocol and Rooms: two browser tabs join the same Room and see
each other's characters move smoothly. Messages come from one shared schema and travel as
MessagePack (or JSON for debugging) over one WebSocket per client; Rooms are listed, created, joined
by Join Code or quick joined. Each client simulates the Entities it owns and the server validates
their updates (speed limits, Corrections); Remote Copies are interpolated on a shared clock, the
own Player Character is predicted, and a dropped connection resumes into the same Room. A Game
joins a Room of its Level by itself, single-player included (a one-Player Room); the F2 Network
panel simulates latency and loss, and `deno task dev --clients 2` opens two guest tabs in one Room.
Guide: [docs/multiplayer.md](docs/multiplayer.md).

M08 added the in-game editor: press F1 in a running Game to open it:
Ticks stop and the Level reloads as authored; select Entities by clicking or box select, move,
rotate and scale them with snapping Gizmos that respect the Level's 2.5D Perspective, edit any
Component in the schema-driven inspector, make and edit Prefabs, and undo every change. Play
starts a Test Run from the edited Level and Stop restores it exactly. Saving goes through the Game
server with revision checks (a conflict shows a diff and offers merge or overwrite, Drafts keep
unsaved edits); in Development it writes the Content Folder, so edits land in git. Level
management, an asset browser with upload, Style and physics panels, side-scroller layer tools, a
problems panel, a command palette, Editor Extensions and Behavior hot reload complete it. A
production build contains no editor unless the Game opts in, and then only Accounts with the
`editor` role may use it. Guide: [docs/editor.md](docs/editor.md).

Before M08: the ECS core, game loop, input, toon renderer
(WebGPU with WebGL2 fallback), Rapier physics with Character Controllers and camera rigs, the Style
System with its Diorama and Storybook presets, Assets, Levels and skeletal animation, and the HTML/CSS
UI layer run in the sandbox and the demo game. The C# server hosts the built client, proxies Vite in
development, stores guest and password Accounts, Project content and uploaded Assets in SQLite and
on disk, and publishes as a Native AOT binary for win-x64, linux-x64 and linux-arm64. M07 added
`dotnet new toyart-game`: a small playable Game that builds against the packed engine packages, syncs
the engine source and its npm versions into `client/` on `dotnet build`, runs with one command and
publishes as one binary; CI generates and runs such a Game on every change. See the [roadmap](docs/roadmap/README.md).

## Make a Game

Requirements: [Deno](https://deno.com) 2.9.5+ and the [.NET SDK](https://dotnet.microsoft.com)
11.0.100+. The packages are not on nuget.org yet, so pack them from a clone of this repository
first and point the template at that folder:

```sh
dotnet pack -c Release -o artifacts/packages                                # in this repository
dotnet new install artifacts/packages/ToyArtEngine.Templates.0.1.0.nupkg
dotnet new toyart-game -n MyGame -o ../MyGame --engine-source "$(pwd)/artifacts/packages"
cd ../MyGame
deno task --cwd client doctor                                               # checks Deno and the .NET SDK
dotnet run --project Server                                                 # http://localhost:5000
```

Generate the Game outside the engine repository, as `-o ../MyGame` does: inside it, the Game
would pick up the repo's Deno workspace.

The first build copies the engine into `client/.toyart/engine/` (Client Sync); the server then
starts Vite in `client/` and serves the Game on one port. `dotnet publish Server -c Release -r
linux-x64` builds the client and embeds it in one Native AOT binary. The Game's `README.md` and
`AGENTS.md` explain the layout. Once the packages are published, the first step becomes
`dotnet new install ToyArtEngine.Templates`.

## Quick start (engine development)

Requirements: [Deno](https://deno.com) 2.9.5+ and the [.NET SDK](https://dotnet.microsoft.com) 11.0.100+.
Node.js is not needed.

```sh
deno task verify                                           # everything: TS checks + C# format check, build, tests
deno task format                                           # format TS (deno fmt) and C# (dotnet format)
deno task ci                                               # TS: format, lint, type-check, test, codegen check, build
deno task dev                                              # sandbox through the DevHost at http://localhost:5080
deno task dev:vite                                         # sandbox on Vite alone at http://localhost:5173
deno task dev:demo                                         # demo game at http://localhost:5174
dotnet build -c Release && dotnet test -c Release          # C# build + tests
dotnet run --project server/hosts/ToyArtEngine.DevHost     # server alone; health at http://localhost:5080/healthz
dotnet pack -c Release -o artifacts/packages               # NuGet packages
deno task doctor                                           # checks the Deno and .NET SDK versions
deno task template:smoke                                   # generates, builds, runs and publishes a Game
```

The sandbox's start Level comes from `?level=`: `hello` (default), `platformerCourse`,
`topdownYard` or `thirdpersonPark` (spelled exactly so; Digit1..Digit4 switch Levels while
playing).

## Repository layout

```
packages/     TypeScript engine packages (@toyart/core, render, physics, ..., engine)
apps/sandbox/ Vite app for trying the engine
apps/demo/    demo game "Windup Playroom", built on the public engine API only (docs/demo-game.md)
protocol/     wire message schema + codegen (TS and C#)
server/       C# projects: ToyArtEngine.Server, .Protocol, .Client, DevHost, tests
templates/    dotnet new toyart-game template
docs/         vision, architecture, art style, features, roadmap, ADRs
```

## Documentation

- [Docs index](docs/README.md): vision, architecture, art style, features, roadmap, ADRs
- [CONTEXT.md](CONTEXT.md): glossary
- [AGENTS.md](AGENTS.md): conventions, commands and definition of done (for humans and AI agents)
- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute; [SECURITY.md](SECURITY.md): reporting vulnerabilities

## License

[MIT](LICENSE)

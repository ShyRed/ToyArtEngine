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

**Pre-alpha.** Milestones M00–M18, M20–M22 and M24 of the [roadmap](docs/roadmap/README.md) are done: a Game
built with the engine runs in the browser with toon rendering, physics, Character Controllers,
Levels, UI and an in-game editor, plays online in server-hosted Rooms with saves, and dresses its
Levels with procedural toy meshes on top of terrain, layouts and spawns that the server generates
deterministically. A Level can also be a shared Open World that streams Chunks around each Player,
keeps Players' building and sculpting, and stays precise 1,000 km from the origin. Games sound like
toys: a mixer, spatial sound, procedural sound effects, physics-driven impacts and captions, and
music that a seeded sequencer composes, that gains layers with the action and that plays MIDI files
on toy instruments. Two to four Players can share one device and one camera that keeps them all in
frame, with drop-in join on a free gamepad or keyboard half. An opt-in Gameplay Kit adds the usual
pieces of a small game (pickups, checkpoints, switches, health, NPCs that find their way, spawners,
dialogue, building, staged world changes, decals), checked by the server online, plus ready-made
menus and settings Screens and test helpers for both sides. `dotnet new toyart-game` creates such a
Game, or a side-scroller, top-down or Open World starter, and publishes it as one Native AOT binary
or a small Docker image, with HTTPS, an admin API, an audit log, scheduled backups and Project
export for running it in production; the engine ships as five lockstep NuGet packages from a
tagged release pipeline. Games adapt to the device: touch controls per camera style, a start
Quality from the device's capabilities, dynamic resolution, a frame rate cap and recovery from a
lost GPU, plus accessibility settings for text size, colour vision, high contrast, motion,
flashes and assists, with performance budgets checked in CI. Scenes look finished without a
download: environment light and haze, light shafts, baked surface detail, dense grass that bends
around Characters, distant Impostors and generated Toy Figures, at up to an opt-in `ultra`
Quality. Tests wait for the engine's own work queues to settle, and CI runs only the browser
tests a change can reach. The UI shares design tokens, bundled fonts and icons; the editor is a
docking workspace in a dark or light studio theme; menus, HUD and dialogue look finished; and the
showcase starters and demo stay under a 3 MB first download. M23 (performance hardening) brings
the showcase Levels' draw calls back under the frame budget by batching distant trees, culling
small far shadows and decor, and adds probes for long Frames and real-GPU loads; next is M19, the
1.0 release candidate. What each milestone delivered is on its roadmap page.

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

### Install a preview

Previews (`0.1.0-preview.1` and later) are on the GitHub Packages feed of this repository, not on
nuget.org. GitHub Packages needs a token even for public packages: a personal access token
(classic) with the `read:packages` scope. Register the feed once under the name `toyart-local`,
the name the template's `nuget.config` gives the engine source, so NuGet finds the credentials:

```sh
dotnet nuget add source https://nuget.pkg.github.com/ShyRed/index.json --name toyart-local --username <github-user> --password <token> --store-password-in-clear-text
dotnet new install ToyArtEngine.Templates::0.1.0-preview.1
dotnet new toyart-game -n MyGame -o MyGame --engine-source https://nuget.pkg.github.com/ShyRed/index.json
```

`--store-password-in-clear-text` is needed on Linux and macOS; on Windows NuGet encrypts the token
without it.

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

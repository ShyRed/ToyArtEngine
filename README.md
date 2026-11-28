# ToyArtEngine

A web game engine for games that look like **handmade toys brought to life**: painted vinyl, soft
clay, felt, lacquered wood and paper-craft, lit softly and animated with snap and bounce.

- **3D and 2.5D**: top-down / three-quarter adventures, side-scrolling platformers and full 3D, in
  level-based scenarios or large streamed open worlds.
- **Procedural everything**: meshes and building blocks, textures, sound effects and music, plus
  import of glTF meshes, textures, audio and MIDI.
- **In-game editor**: press F1 inside the running game to edit levels; changes save to the server.
- **Multiplayer built in**: a C# .NET Native AOT server handles Rooms, Open Worlds, persistence,
  accounts and asset storage, with distributed authority over a MessagePack protocol.
- **Readable by design**: a small data-first ECS and a plain API that humans and AI agents can use
  without guessing.

Client: TypeScript on Deno, three.js `WebGPURenderer` (WebGL2 fallback), Rapier physics, HTML/CSS UI.
Server: C# .NET 11, ASP.NET Core, SQLite. Distributed as NuGet packages, with a `dotnet new` template.

## Status

**Pre-alpha, milestone M01 "Hello Toy World".** The ECS core, game loop, input, tweens, toon
renderer (WebGPU with WebGL2 fallback) and the automation API run in the sandbox; physics,
networking and the editor come in later milestones. See the [roadmap](docs/roadmap/README.md).

## Quick start (engine development)

Requirements: [Deno](https://deno.com) 2.9.5+ and the [.NET SDK](https://dotnet.microsoft.com) 11.0.100+.
Node.js is not needed.

```sh
deno task verify                                           # everything: TS checks + C# format check, build, tests
deno task format                                           # format TS (deno fmt) and C# (dotnet format)
deno task ci                                               # TS: format, lint, type-check, test, codegen check, build
deno task dev                                              # sandbox at http://localhost:5173
dotnet build -c Release && dotnet test -c Release          # C# build + tests
dotnet run --project server/hosts/ToyArtEngine.DevHost     # server at http://localhost:5080/api/health
dotnet pack -c Release -o artifacts/packages               # NuGet packages
```

Making a game (once packages are published):

```sh
dotnet new install ToyArtEngine.Templates
dotnet new toyart-game -n MyGame
```

## Repository layout

```
packages/     TypeScript engine packages (@toyart/core, render, physics, ..., engine)
apps/sandbox/ Vite app for trying the engine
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

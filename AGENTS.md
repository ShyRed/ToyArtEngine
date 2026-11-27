# AGENTS.md

ToyArtEngine is a web game engine for 3D and 2.5D games with a handcrafted **toy art** look:
TypeScript client engine (Deno, three.js WebGPU, Rapier) plus a C# .NET 11 Native AOT server
(ASP.NET Core, SQLite). Status: pre-alpha, milestone M00 (scaffold only; no engine features yet).
Readable code and an API that humans and AI agents can both use without guessing are the top goals.

## Map

| Path                                 | What lives there                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| `packages/<name>/`                   | TS engine packages `@toyart/<name>` (`mod.ts` = public API, `src/` = internals)           |
| `packages/engine/`                   | Umbrella package: `createGame()` and the public re-exports                                |
| `apps/sandbox/`                      | Vite app for trying the engine                                                            |
| `protocol/schema.ts`                 | Wire messages (single source of truth); `protocol/codegen.ts` emits `*.g.ts` and `*.g.cs` |
| `server/src/`                        | NuGet projects: `ToyArtEngine.Server`, `.Protocol` (generated), `.Client` (packs TS)      |
| `server/hosts/ToyArtEngine.DevHost/` | Native AOT executable hosting the engine server during engine development                 |
| `server/tests/`                      | xUnit v3 tests                                                                            |
| `templates/`                         | `dotnet new toyart-game` template (`Server/` C# + `client/` Deno)                         |
| `docs/`                              | Vision, architecture, art style, features, roadmap, ADRs; index in `docs/README.md`       |
| `CONTEXT.md`                         | Glossary: the vocabulary for code, docs and commits                                       |

## Commands

Toolchain: Deno 2.9.5, .NET SDK 11.0.100 (`global.json`). Node.js is not used; run every JS tool
through Deno (`deno task`, `npm:` specifiers).

| Goal                              | Command                                                                    |
| --------------------------------- | -------------------------------------------------------------------------- |
| Verify everything (TS + C#)       | `deno task verify` (`ci` + `dotnet build` + `dotnet test`)                 |
| Everything CI runs for TypeScript | `deno task ci` (fmt:check, lint, check, test, codegen:check, build)        |
| Format TypeScript                 | `deno task fmt`                                                            |
| Sandbox dev server (port 5173)    | `deno task dev`                                                            |
| Regenerate protocol code          | `deno task codegen` (after every edit to `protocol/schema.ts`)             |
| Build / test C#                   | `dotnet build -c Release` / `dotnet test -c Release`                       |
| NuGet packages                    | `dotnet pack -c Release -o artifacts/packages`                             |
| Run the server                    | `dotnet run --project server/hosts/ToyArtEngine.DevHost` (`/api/health`)   |
| Native AOT binary                 | `dotnet publish server/hosts/ToyArtEngine.DevHost -c Release -r linux-x64` |

`deno task` with no arguments lists every task. CI (`.github/workflows/ci.yml`) runs the same
commands; Native AOT publish on Windows needs the Visual Studio C++ workload, so CI does it on Linux.

## Conventions

- **Readability first.** Clear names over short ones, small files, one concept per file, doc comments
  on every public API, no clever tricks. Strict TypeScript; C# builds with warnings as errors.
- **Data-first ECS.** Components are plain serializable objects; systems are functions; three.js
  objects are derived render state, never the source of truth. Editor, saves, networking and AI all
  read and write the same component data.
- **Authority.** The server owns world state, ownership, persistence and validation; clients simulate
  the entities they own. Gameplay feel code is TS; C# holds critical generators and rule handlers.
- **Critical vs cosmetic generation.** Anything that affects gameplay or must match across clients
  (terrain collision, layouts, nav, spawns, loot) is a _critical_ generator: C#, server-side, seeded,
  versioned, deterministic. Visual and audio variation (grass, decor, textures, particles, music
  variation) is _cosmetic_: TS, client-side, seeded from critical data.
- **UI is HTML/CSS** in DOM overlay slots, never drawn into the canvas. Editor UI: Preact + signals.
- **Protocol.** Edit `protocol/schema.ts`, run `deno task codegen`, commit the generated files; never
  hand-edit `*.g.ts` / `*.g.cs`. Message ids are stable; only append fields.
- **Naming.** TS packages `@toyart/<name>` (not published to npm/JSR); C# namespaces
  `ToyArtEngine.*`; all NuGet packages share one version (`VersionPrefix` in
  `Directory.Build.props`). NuGet versions live only in `Directory.Packages.props`; npm/JSR versions
  only in the root `deno.json` import map. Pin exact versions.
- **Vocabulary.** Use the terms in `CONTEXT.md` exactly (Game Developer, Player, Level, Chunk,
  Style Preset, ...). Add a term there when you introduce a new domain concept.
- **Art style.** Describe looks in neutral technical and artistic terms, as `docs/art-style/` does.
  Name no commercial game, franchise, publisher or character as a reference, in code, docs or commits.
- **Tests.** TS: `*_test.ts` next to the code, `deno test`, `@std/assert`. C#: xUnit v3 in
  `server/tests/`. Every behaviour change ships with a test.
- **Decisions.** A choice that is costly to reverse gets an ADR in `docs/adr/NNNN-<slug>.md`
  (format: `docs/adr/0001-record-architecture-decisions.md`). Accepted ADRs are not edited; a new
  ADR supersedes the old one.

## Where to look

- Before designing a subsystem: `docs/architecture/overview.md` and the ADRs it touches (`docs/adr/README.md`).
- Before implementing a feature: its ID in `docs/features.md` and its milestone in `docs/roadmap/README.md`.
- Before anything visual or audible: `docs/art-style/README.md` (principles, presets, numbers).
- Goals and non-goals: `docs/vision.md`.

## Definition of done

1. `deno task verify` passes (TS checks + C# build and tests).
2. `dotnet pack -c Release -o artifacts/packages` passes.
3. Generated protocol files are up to date (`deno task codegen:check`).
4. New public APIs have doc comments; new behaviour has tests.
5. Docs that describe the changed behaviour are updated: package `README.md`, `docs/features.md`
   status, roadmap milestone, `CONTEXT.md` for new terms, a new ADR for a new decision.

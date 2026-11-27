# 0002. Single monorepo for engine, server, protocol and templates

- Status: Accepted
- Date: 2026-11-27

## Context

The engine has a TypeScript client, a C# server, a shared wire protocol generated for both, `dotnet new`
templates and docs. A protocol change touches TS, C# and generated code at once.

## Decision

One repository with this top-level layout:

| Path         | Contents                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/*` | TS engine packages `@toyart/<name>` (core, render, style, physics, input, audio, animation, assets, procgen, world, net, ui, editor, engine) |
| `apps/*`     | Hosts for engine development (`apps/sandbox`), later examples                                                                                |
| `server/`    | .NET sources: `src/` (libraries), `hosts/` (DevHost), `tests/`                                                                               |
| `protocol/`  | `schema.ts` (message DSL) and `codegen.ts`                                                                                                   |
| `templates/` | `ToyArtEngine.Templates` (`dotnet new toyart-game`)                                                                                          |
| `docs/`      | Vision, architecture, art style, features, roadmap, ADRs                                                                                     |

The repo root holds both the Deno workspace (`deno.json`) and the .NET solution (`ToyArtEngine.slnx`,
`Directory.Build.props`, `Directory.Packages.props`, `global.json`). One CI workflow builds and tests both.

## Consequences

Positive:

- A protocol or API change lands atomically across TS, C# and generated files in one PR.
- Samples and templates build against source projects; no publishing needed for development.
- One place for agents to search.

Negative:

- Two toolchains at the root (Deno and .NET); contributors need both installed.
- CI runs both stacks on every change unless path filters are added later.

## Alternatives considered

- **Separate repos for client, server and protocol.** Cross-repo version skew on every protocol change.
- **Monorepo with a heavyweight build orchestrator.** Unnecessary at this size; `deno task` and
  `dotnet` are enough.

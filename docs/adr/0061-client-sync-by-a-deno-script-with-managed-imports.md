# 0061. Client Sync by a Deno script, with Managed Imports

- Status: Accepted
- Date: 2026-11-30

## Context

ADR 0014 decided that a Game gets the TS engine from the `ToyArtEngine.Client` NuGet package: on
restore or build an MSBuild target copies it into `client/.toyart/engine/`, and the Game's
`client/deno.json` import map points `@toyart/*` there. DIST-03 adds that the copy happens only
when the version changed, and DIST-12 that the same step writes the engine's npm dependency
versions (three.js, Rapier, MessagePack, Preact, Vite) into the Game's import map, so a Game never
pins versions that mismatch its engine. Packages also have subpath exports
(`@toyart/engine/vite`, `@toyart/engine/preact`), and the engine source contains a few `.tsx`
files that need the JSX compiler options. MSBuild can copy files but has no JSON editing, and the
`dotnet` CI job packs without Deno.

## Decision

- **A Deno script does the sync.** `tools/client_sync.ts` ships in the package (relative imports
  only). The MSBuild target compares `client/.toyart/engine.stamp` with the package version and,
  only when they differ, runs the script, which replaces `.toyart/engine/` completely, rewrites
  `client/deno.json` and writes the stamp last. An unchanged build starts no process and writes no
  file.
- **Managed Imports are owned by key, not by markers.** Client Sync owns every `imports` key
  starting with `@toyart/` and every npm name the engine depends on, plus
  `compilerOptions.jsx` and `jsxImportSource`. It writes exactly those (removing stale `@toyart/`
  keys) and keeps every other key, value and its order.
- **The package carries a generated `import-map.json`** (engine exports with their subpaths, the
  npm pins that packed engine files import, the compiler options). `deno task codegen` writes it
  into `server/src/ToyArtEngine.Client/`; `codegen:check` keeps it current, so `dotnet pack` needs
  no Deno.
- **Deno is checked before the sync:** a missing or too-old Deno fails the build with TAE9701 or
  TAE9702 and install instructions (DEV-21).

## Consequences

Positive:

- The sync logic is plain TypeScript with unit tests; MSBuild only decides whether to run it.
- A Game cannot drift from its engine's npm versions; upgrading the engine is one
  `EngineVersion` bump and a build.
- Builds without an engine change cost one file read.

Negative:

- A Game that wants a different version of a managed npm package cannot pin it in `deno.json`; it
  must use another import name.
- Every Game build needs Deno on the machine, even a server-only build (already true for publish;
  `ToyArtClientSync=false` opts out).
- The stamp is the version only: a repacked package with the same version is not picked up unless
  the stamp is deleted (the engine repo's smoke test uses an isolated NuGet folder).

## Alternatives considered

- **MSBuild `Copy` plus an inline C# task for JSON.** Two implementations of one feature and no
  unit tests without MSBuild.
- **Comment markers around a managed block.** Edits between the markers are lost silently, and the
  markers depend on JSONC handling by every tool.
- **A Deno workspace over `.toyart/engine/*`.** Mirrors the repo, but the Game's own `fmt`,
  `lint`, `check` and `test` would walk the engine source.

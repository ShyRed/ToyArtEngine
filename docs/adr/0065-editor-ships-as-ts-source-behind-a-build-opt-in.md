# 0065. The editor ships as TS source behind a build-time opt-in

- Status: Accepted
- Date: 2026-11-30

## Context

DIST-02 planned a prebuilt editor bundle in `ToyArtEngine.Client`. EDT-14 and PERF-09 require that
production builds contain no editor unless a Game opts in, and then only for Accounts with the
`editor` role. Games already compile the engine's TS source with their own Vite (ADR 0061), the
packed `import-map.json` already maps `@toyart/editor`, and the CI `dotnet` job packs without
Deno.

## Decision

- **No prebuilt bundle.** `@toyart/editor` ships as TS source like every engine package; the
  Game's Vite builds it into a lazy chunk.
- **One build-time gate.** The engine imports the editor only inside
  `if (DEV || VITE_TOYART_AUTOMATION === "true" || VITE_TOYART_EDITOR === "true")`, a literal
  Vite folds away. `toyartVite({ editor: true })` sets `VITE_TOYART_EDITOR` for builds.
- **One runtime policy.** `createGame({ editor: "dev" | "ship" | false })`, default `"dev"`;
  `"ship"` in a production build needs the `editor` or `admin` role before Edit Mode opens, and
  the server checks every write anyway (M06 `ProjectEditor`).
- `check:bundle` fails when the editor marker appears in any chunk of a plain build.

## Consequences

Positive:

- One copy of Preact and the engine per Game; the editor always matches the engine version.
- `dotnet pack` stays Deno-free; no second build pipeline.

Negative:

- A Game's production build compiles the editor when it opts in (a few seconds).
- DIST-02's "prebuilt editor" wording changes; the feature table records it.

## Alternatives considered

- **Prebuilt ES bundle in the package**: duplicates Preact and engine modules or needs an import
  map contract between bundle and Game; needs Deno at pack time.
- **Runtime-only flag**: the editor code would ship to every Player.

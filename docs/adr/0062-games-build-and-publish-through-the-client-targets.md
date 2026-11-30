# 0062. Games build and publish through the ToyArtEngine.Client targets

- Status: Accepted
- Date: 2026-11-30

## Context

DIST-09 asks that `dotnet publish` of a Game runs the client build and embeds its output, giving one
deployable per platform (ADR 0059: the client is embedded as `toyart-client/…` resources). In M06
the embed logic lives only in the DevHost project and points at `apps/sandbox/dist/`, and CI builds
the sandbox before publishing. DIST-10 requires that the engine repo keeps building against source
without packing. Two copies of the embed logic (one for Games, one for the DevHost) would drift.

## Decision

- **The `ToyArtEngine.Client` targets own the Game build:** the prerequisite check, Client Sync
  (ADR 0061), `ToyArtBuildClient` (runs `deno task build` in the client folder while publishing)
  and `ToyArtEmbedClient` (embeds the client's `dist/` in Release builds). Their behaviour is set by
  public MSBuild properties (`ToyArtClientDirectory`, `ToyArtBuildClient`, `ToyArtEmbedClient`, …).
- **The DevHost imports the same targets file from source** with sync, prerequisite check and
  client build turned off and the client folder set to `apps/sandbox/`. There is one embed
  implementation, and the M06 `aot` job keeps proving it on three platforms.
- **The template's `Program.cs` calls `UseEmbeddedClient(typeof(Program).Assembly)`**; in
  Development no resources exist and the Dev Proxy serves the client (ADR 0058).

## Consequences

Positive:

- `dotnet publish -r <rid>` of a fresh Game gives the binary plus `e_sqlite3` with no extra
  step.
- A change to embedding is tested by the engine repo's own AOT job and by the template smoke test.

Negative:

- Publishing a Game runs Deno and Vite inside MSBuild; their errors surface as TAE9706 with a hint
  to run `deno task build` directly for the full output.
- The client package now carries build logic, not only source; a Game that does not use the
  engine client still needs it for embedding (all Games do today).

## Alternatives considered

- **Embed targets in `ToyArtEngine.Server`.** The server package would need to know the client
  folder and Deno; the client package already does.
- **A separate `ToyArtEngine.Build` package.** One more package in lockstep for two targets.
- **A Deno script that builds and then calls `dotnet publish`.** `dotnet publish` alone would not
  produce a working Game, contrary to DIST-09.

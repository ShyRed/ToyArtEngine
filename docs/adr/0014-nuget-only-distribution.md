# 0014. Distribute everything through NuGet, versioned in lockstep

- Status: Accepted
- Date: 2026-11-27

## Context

Every Game has a C# server project and a Deno client project (ADR 0021). Shipping the TS engine through
npm or JSR and the server through NuGet would let the two halves drift to incompatible versions, and the
protocol must match exactly on both sides.

## Decision

- TS workspace packages are named **`@toyart/<name>`** and are **not published** to npm or JSR.
- Four NuGet packages, all with the **same version** (lockstep):

| Package                  | Contents                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `ToyArtEngine.Server`    | ASP.NET Core library: hosting, WebSockets, Rooms/Game Worlds, persistence, auth, asset API, Critical Generator framework |
| `ToyArtEngine.Protocol`  | Generated C# message types                                                                                               |
| `ToyArtEngine.Client`    | TS engine source (`packages/**`) and the prebuilt editor, plus `buildTransitive` MSBuild targets                         |
| `ToyArtEngine.Templates` | `dotnet new toyart-game` (later `toyart-sidescroller`, `toyart-topdown`, `toyart-openworld`)                             |

- **Client Sync**: on restore/build, the `ToyArtEngine.Client` MSBuild target copies the TS engine into
  `<game>/client/.toyart/engine/` (gitignored). The game's `client/deno.json` import map points
  `@toyart/*` at that folder.
- Inside the engine repo, samples and the DevHost reference source projects and `packages/` directly.

## Consequences

Positive:

- One version number for the whole engine; upgrading = bump one `PackageReference`.
- Client and server can never disagree about the protocol.

Negative:

- Unusual for TS developers: the engine source arrives via `dotnet restore`, not `deno add`.
- Using the TS engine without the .NET SDK is not supported (consistent with ADR 0021).
- The synced folder must be regenerated after an upgrade (`dotnet build` does it).

## Alternatives considered

- **npm or JSR for TS + NuGet for C#.** Familiar, but two registries, two version numbers and drift risk.
- **Git submodule / copy the engine into each game.** No versioning story, painful upgrades.
- **Independent package versions.** More flexible, but compatibility matrices are a burden for no gain.

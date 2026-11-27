# 0023. Target .NET 11

- Status: Accepted
- Date: 2026-11-27
- Supersedes: the ".NET 10" version choice in [0009](0009-csharp-native-aot-backend.md) (everything else in 0009 stands)

## Context

ADR 0009 picked .NET 10 when the scaffold was created. .NET 11 (SDK 11.0.100) is now generally available
and installed on the development machine. The engine is pre-alpha, so moving the target framework now
costs almost nothing, while moving it after games ship would mean a breaking package release.

## Decision

- All C# projects and the `toyart-game` template target `net11.0`.
- `global.json` pins SDK `11.0.100` with `rollForward: latestFeature`.
- Microsoft packages that track the runtime (`Microsoft.Data.Sqlite`, `Microsoft.AspNetCore.Mvc.Testing`)
  use the matching `11.0.x` versions in `Directory.Packages.props`.

## Consequences

- Positive: newest runtime, ASP.NET Core and Native AOT improvements; no later framework jump before 1.0.
- Negative: contributors and CI need the .NET 11 SDK (CI reads `global.json`, so it follows automatically).
  Game projects created from the template require .NET 11.

## Alternatives considered

- Stay on .NET 10 (LTS): longer support window, but the engine reaches 1.0 well inside .NET 11's support
  period and can move to the next LTS then.

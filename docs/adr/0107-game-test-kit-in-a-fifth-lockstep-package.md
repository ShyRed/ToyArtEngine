# 0107. The Game test kit: `createTestWorld()` and `RoomFixture` in a fifth lockstep package

- Status: Accepted
- Date: 2026-12-06
- Amends: [0014](0014-nuget-only-distribution.md) (adds a package to its list)

## Context

QA-16 ships test helpers to Games: a headless TS World with input injection and Tick stepping, and
a C# fixture that runs Rule Handlers and Critical Generators in-process without networking. The
engine's own C# test kits (`RoomTestKit`, `AuthorityKit`, `GameplayTestKit`) are internal to the
test assembly; Games so far test handlers only end to end through `WebApplicationFactory`. ADR
0014 lists four NuGet packages.

## Decision

- **TS:** `createTestWorld()` in the opt-in entry `@toyart/engine/testing`: a headless Game from a
  Project Definition, injected input per Local Player, `step`/`stepSeconds`, Entity lookup by
  Stable ID and event capture. Shipped with the engine source through Client Sync like every TS
  package.
- **C#:** a fifth lockstep NuGet package **`ToyArtEngine.Testing`** with `RoomFixture` and
  `FixturePlayer`: a real Room on fake clients and a manual clock, Game registration through the
  same `ToyArtEngineBuilder` extensions as a host, Game Actions, events, ownership and delegation,
  Spawners, Flags and in-process Critical Generation. It references `ToyArtEngine.Server` (which
  grants it internals access) and no test framework.
- Every template has a `Server.Tests` project (xUnit v3) and TS tests using these helpers.

## Consequences

Positive:

- Games test Rule Handlers in milliseconds without sockets, and the starters show how.
- The fixture exercises the real Room code, not a mock of it.

Negative:

- One more package to version and pack; the Room's internal seams become a compatibility surface
  for the fixture (same version only, lockstep).

## Alternatives considered

- **Putting the fixture in `ToyArtEngine.Server`.** Ships test code in every production server.
- **Making the engine's internal kits public.** They grew around engine tests and expose internals.

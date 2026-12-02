# 0082. Critical Generators use integer math and are guarded by golden hashes

- Status: Accepted
- Date: 2026-12-02

## Context

ADR 0017 makes Critical Generators C# code that runs only on the server and must give the same
output for the same seed and params on every server platform (win-x64, linux-x64, linux-arm64) and
in every release with the same Generator Version: cached Critical Data, Edit Layers placed on top
of it and Player saves positioned on it would all break silently otherwise. .NET math functions
such as `Math.Sin` or `Math.Pow` are not specified to round identically on every platform and
runtime, and nothing stops a refactoring from changing output without anyone noticing.

## Decision

- A Critical Generator implements `ICriticalGenerator`: a camelCase name, a Generator Version, a
  doc line, a typed parameter schema and `Generate(context)` returning one tagged Critical Data
  payload. Games register their own through DI (`AddCriticalGenerator<T>()`).
- Inside a Critical Generator only integer arithmetic, the engine's fixed-point helpers
  (`Fixed16`, Q16.16) and the engine's integer noise and seeded random are used. Doubles appear only
  where parameters are read and converted to integers (millimetres, permille) at the start of
  `Generate`. Banned in Generator code: `Math`/`MathF` transcendental functions, `float`,
  `System.Random`, time, culture-sensitive formatting, `Environment`, and iteration over unordered
  `Dictionary` or `HashSet` that decides output. A test scans the engine's Generator sources for
  the banned APIs.
- Output is an exact integer encoding (heights and positions in millimetres), so the payload bytes
  are the canonical output.
- **Golden hashes** (QA-05): a checked-in file lists, per Generator, Generator Version, seed, Chunk
  and params, the SHA-256 of the payload. The xUnit test recomputes every entry on every CI
  runner, including a native linux-arm64 runner. Update mode (`TOYART_UPDATE_GOLDEN=1`) may add
  entries for a version the file does not have and drop entries of versions no longer registered,
  but it refuses to change the hash of an existing (generator, version) entry: changed output
  needs a Generator Version bump.

## Consequences

Positive:

- Output is identical across x64 and arm64 by construction, and CI proves it per commit.
- A changed algorithm cannot reach Players without a version bump, which also invalidates exactly
  that Generator's cache rows (ADR 0083).

Negative:

- Generators are written in fixed-point style, which is less natural than floating point.
- Every intentional output change needs a version bump and a fixture update.

## Alternatives considered

- **Doubles with "careful" operations only.** Basic IEEE operations are deterministic, but one
  library call or a changed expression order is enough to drift; integer math leaves no doubt.
- **Golden files of full outputs.** Large diffs, slow reviews; hashes plus a version gate say the
  same thing.
- **A Roslyn analyzer.** Stronger than a source scan, but a new build component for a few files.

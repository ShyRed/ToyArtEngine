# Stream B notes: built-in Critical Generators

Files: `server/src/ToyArtEngine.Server/Generation/Critical/BuiltIn/` (Generators, helpers, validator,
registration), the tests in `server/tests/ToyArtEngine.Server.Tests/Generation/Critical/`, the golden
file `server/tests/ToyArtEngine.Server.Tests/Generation/Golden/critical-golden.json` and
`schemas/critical-generators.json`. Both data files are written by the tests with
`TOYART_UPDATE_GOLDEN=1 dotnet test -c Release` and verified by every plain `dotnet test`.

- Implementation note (B): the public `IntNoise`, `IntGeometry.Isqrt`/`SampleHeightMm` and
  `Fixed16.SmoothStep` were stubs in this worktree, so the Generators use private integer helpers in
  `BuiltIn/BuiltInMath.cs`: `Lattice` = MurmurHash3 of `(x, z)` as two little-endian int64s, top 16
  bits; `ValueNoise` = smoothstep-weighted bilinear lattice values (floor division for negative
  coordinates); `Fractal` = octave `i` with seed `seed + i · 0x9E3779B9`, half the cell, amplitude ×
  persistence/1000, normalized by the amplitude sum and clamped below 1.0; `SampleHeightMm` =
  bilinear with floor division, clamped to the grid; `Isqrt` digit by digit. When the integrator
  routes the Generators through stream A's helpers, the golden hashes change unless the formulas
  are identical; since `terrain@1`, `layout@1` and `placements@1` have never shipped, regenerate the
  file then (delete it and run in update mode) instead of bumping versions.
- Implementation note (B): `terrain.sandBelow` declares `Min = -1000` (contract: −100..100 m), so
  its default −1000 ("none in range") is inside its own range; `placements.margin` gets the range
  0..32 m (the contract gives none).
- Implementation note (B): terrain details the contract leaves open: soil uses value noise with seed
  `GeneratorSeed(GeneratorSeed(worldSeed, "terrain"), "soil")` and cell `featureSize`, soil when the
  value exceeds 0.7; the rock slope is the largest rise to a 4-neighbour sample; `flatten` puts
  samples on or inside a walkable cell at the floor height and blends linearly (by integer distance
  to the nearest walkable cell) back to the noise height over `flattenBlend`.
- Implementation note (B): layout details: rooms keep a one-cell border to the grid edge (so walls
  fit) and their sides are clamped to `columns − 2` / `rows − 2`; two rooms keep at least one cell
  between them; each corridor paints a `corridorWidth`² block at every centreline cell (clamped to
  the inner grid); the bend direction takes one `NextUInt32()` bit per corridor, tree edges first,
  then loops sorted by (length, lower id, higher id); a door is the first centreline cell outside the
  room when it is a corridor cell.
- Implementation note (B): placements details: spawn points keep 2 m spacing; object kinds without
  `spacing` keep 1 m; with a layout, candidates on a wall cell are always rejected; `where:
  "outside"` without a layout means anywhere, `"rooms"`/`"corridors"` without one are TAE8944; a
  box's footprint radius is `ceil((isqrt(x² + z²) + 1) / 2)`; metre values in `objects` convert
  with `decimal` (no floating point); yaw is `Int(0, 23) · 15000`; a `[min, max]` count uses
  `new SeededRandom(ParamSeed(stepSeed, "<kind index>")).Int(min, max)`.
- Implementation note (B): bad params inside a Generator (layout larger than the Chunk, invalid
  object kinds, a `flatten`/`ground`/`layout` param naming no earlier step of the right kind) throw
  `CriticalGenerationException` with code TAE8944 and the message "Step "<id>" (<gen>@<v>) cannot
  run: <every problem>." The context has no Recipe name, so `ServerErrors.InvalidLevelRecipe` is not
  used.
- Implementation note (B): `CriticalOutputValidator` (internal, `BuiltIn/`) has
  `Validate(stepId, generator, payload, maxPayloadBytes, layout = null)` (TAE8945) and
  `Problems(payload | data, layout = null)`. The wall check of placements needs the layout the step
  read: the generation service (stream A) should pass `Earlier[params.String("layout")]` for the
  `placements` Generator. Note that the generated codecs already refuse values outside the schema
  limits in `CriticalPayload.From` (e.g. `xMm > 64000`), so such Generator bugs surface there first.
- Implementation note (B): registration is `BuiltInCriticalGenerators.Add(services)` (internal,
  `BuiltIn/`), called with one line at the end of `AddToyArtEngine` in
  `Hosting/ToyArtEngineHostingExtensions.cs`; the integrator may move the call into stream A's
  generation services. The three Generators are `internal sealed` classes.
- Implementation note (B): `CriticalGoldenSet` was a stub, so the golden test uses test-side
  `CriticalGoldenFile` (load, compute with chained `earlier`, verify, save) and
  `CriticalGoldenCases` (the cases update mode adds; refuses a changed existing hash). The test
  builds `CriticalParams` directly from spec defaults plus the entry's params (`CriticalHarness`);
  range sampling is the resolver's and unused by the cases. The integrator can switch the test to
  `CriticalGoldenSet` once stream A lands, keeping the file format of §9.1.
- Implementation note (B): the catalog JSON (`schemas/critical-generators.json`) is written by the
  test (`CriticalCatalogTests.Catalog`): two-space indent, LF, trailing newline, lower-case kinds,
  `default` as raw JSON, numbers in .NET's shortest form. Stream A's `GET /api/critical-generators`
  should produce the same document (the integrator may make the test use A's serializer).
- Implementation note (B): in update mode on a first run, `GoldenEntriesCoverTheRequiredSeedsChunksAndChains`
  can run before the file is written; run the tests again.

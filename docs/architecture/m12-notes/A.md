# Stream A notes (server framework)

- Implementation note (A): the internals live in namespace
  `ToyArtEngine.Server.Generation.Critical.Internal` (folder `Internal/`): `CriticalGeneratorRegistry`,
  `CriticalRecipeSource` (+ `ICriticalRecipeSource`, `CriticalRecipe`, `CriticalStep`),
  `CriticalParamResolver`, `CriticalStepPlanner` (§5.3 step 1, §5.4 seeds, and the §6.2
  `InputHash`), `CriticalChunkRunner` (one request's steps), `CriticalGenerationService`
  (queues, workers, in-flight sharing; `Flight` is its shared run), `CriticalCacheJanitor`,
  `CriticalCatalog` + `CriticalCatalogEndpoint`, `CriticalGoldenFile` (the golden set's
  internals), `CanonicalJsonText`, `NameSuggestions`, `CriticalGenerationLog` and
  `CriticalGenerationServices` (DI).
- Implementation note (A): `ICriticalRecipeSource` has `TryGet(name, out recipe)` as in §5.2 plus
  `Get(name)`, which throws the TAE8944 `CriticalGenerationException` listing why the Recipe is
  missing or invalid (TryGet cannot carry the problems). A Recipe step whose `side` is not
  `"critical"` counts as cosmetic; a missing `params` is `{}`.
- Implementation note (A): payload validation (§8.4) is a seam: `internal interface
  ICriticalOutputValidator { IReadOnlyList<string> Validate(CriticalPayload payload); }`. The service
  runs every registered validator on every generated payload (problems → TAE8945, together with the
  size check and a check that the payload's tag equals the Generator's `DataTag`). Stream B
  registers its `CriticalOutputValidator` with
  `services.AddSingleton<ICriticalOutputValidator, CriticalOutputValidator>()` and the built-in
  Generators with `AddCriticalGenerator<…>()`, both in `CriticalGenerationServices.Add` (the comment
  there marks the spot). Until then no Generator and no validator is registered.
- Implementation note (A): the `CriticalChunkRequest.Overrides` dictionary is the merged override set
  (Level overrides with the live preview's on top, §5.3 step 2): stream C merges them before calling
  `GetAsync`. The resolver applies only keys of the form `<criticalStepId>.<param>`; keys of other
  (cosmetic) steps are ignored, unknown params of a critical step are TAE8944.
- Implementation note (A): Integer params accept integral JSON numbers such as `4.0` (normalized to
  `4`). `CriticalParams.Canonical` writes integers as integers, other numbers in the shortest
  round-trip form, object keys sorted ordinally (also inside Json params), relaxed string escaping.
- Implementation note (A): a Generator is run with `Task.Run(...).WaitAsync(StepTimeout, stepToken)`
  where the step token is linked to the request's token and cancelled after `StepTimeout`; a
  Generator that ignores its token is abandoned after the timeout (TAE8947) instead of holding the
  worker. A `CriticalGenerationException` thrown by a Generator keeps its code; any other exception
  is TAE8946. A cache read or write that fails (SQLite error, undecodable row) is logged as a
  Warning and the step is generated without the cache; a cached row is a hit only when generator,
  version, seed, input hash and data tag match and its bytes still hash to `payload_hash`.
- Implementation note (A): in-flight sharing keeps the first caller's priority: a `Now` request that
  joins a queued `Ahead` run waits in the `Ahead` queue (M12 has no `Ahead` callers).
- Implementation note (A): the janitor runs once, on the first worker start (host start, or the first
  `GetAsync` when the service is used without hosting), and every worker awaits it before taking a
  request. TAE8942 surfaces at host start because the hosted `CriticalGenerationService` needs the
  registry. With `Generation:Cache` off there is no janitor and no cache read or write.
- Implementation note (A): on stop the service refuses new requests (`OperationCanceledException`),
  cancels queued and running ones and waits for its workers within the host's stop token. It is
  registered after the realtime services, so it stops before the Rooms.
- Implementation note (A): `toyart.critical.generation.duration` records cache misses only (the time
  a Generator ran); `toyart.critical.generations` counts every served step with `cache` `hit`/`miss`.
  The instruments live in `Diagnostics/ToyArtMetrics.Generation.cs`; `ToyArtMetrics.cs` gained one
  line in its constructor.
- Implementation note (A): `CriticalCatalogEndpoint` is mapped by `MapToyArtEngine`, and
  `CriticalGenerationServices.Add` is called by `AddToyArtEngine` (one line each in
  `Hosting/ToyArtEngineHostingExtensions.cs`). The endpoint writes the document with
  `Utf8JsonWriter` (no `ToyArtJsonContext` types). `CriticalCatalog.ToJson(generators)` returns the
  same indented text (LF, final newline) for stream B's `CriticalCatalogTests` and
  `schemas/critical-generators.json`. Numbers in `min`/`max`/`default` are written as integers
  when integral.
- Implementation note (A): `CriticalGoldenSet.Load` of a missing file is an empty set. An entry with
  `"hash": ""` (or no `hash`) is a template: `Verify` reports it ("no hash yet"), `Update` fills in
  `hash` and `bytes`. For a registered version without entries, `Update` copies the entries of the
  newest older version of that Generator (seeds, Chunks, params, `earlier`), or, for a Generator
  with no entries at all, writes 12 defaults (seeds 0, 1, 42, 4294967295 on Chunks (0, 0), (−1, 3),
  (33554431, −33554431), default params, step id = Generator name, no `earlier`). Entries of
  unregistered versions are removed and `earlier` indexes renumbered; a removed source is replaced
  by its copy. Because a chained entry then reads the new upstream output, bumping `terrain` also
  needs a `placements` bump when its hash changes (Update refuses otherwise). Stream B writes the
  non-default-param and chained entries as templates and runs the update once. Entry params are
  resolved like step params (defaults filled, ranges sampled with the step seed).
- Implementation note (A): `IntNoise.Lattice` hashes x then z as little-endian int64 (16 bytes) with
  MurmurHash3 and the seed, and returns the top 16 bits. `IntNoise.Fractal` uses seed
  `seed + octave · 0x9E3779B9` per octave, cell `max(1, cellMm >> octave)`, amplitudes starting at 1
  and multiplied by `persistencePermille / 1000`, and divides by the sum of the amplitudes
  (`octaves` 1..16, persistence 0..1000). `Fixed16.FromMilli` rounds half away from zero and throws
  `OverflowException` outside Q16.16; `SmoothStep` clamps t to [0, 1]; `Lerp` is
  `a + ((b − a) · t >> 16)` in long arithmetic.
- Implementation note (A): `IntGeometry.YawFromDirection` uses yaw 0 = +Z and 90 000 = +X (a rotation
  about +Y turns (0, 0, 1) into (sin yaw, 0, cos yaw)), with a 65-entry atan table and linear
  interpolation (error ≤ 2 millidegrees). `SampleHeightMm` clamps positions to the Chunk and rounds
  half away from zero; sample (i, j) sits at `i · chunkSizeMm / (samples − 1)`.
- Implementation note (A): `after-0003.sql` repeats `after-0002.sql` (which is never edited) plus the
  third `schema_migrations` row, the `critical_data` table, its index and two rows.
  `CriticalDataRepositoryTests` reads them back; `MigrationRunnerTests` lists the new table and
  version.

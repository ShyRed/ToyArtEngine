# 0083. Critical Data travels as tagged millimetre payloads and is cached per Chunk and step

- Status: Accepted
- Date: 2026-12-02

## Context

PROC-28 asks for compact Critical Data messages in the protocol schema, PROC-26 for a SQLite cache
keyed by (Game World, Chunk Key, generator, Generator Version, seed) in which a version bump
invalidates only that Generator's rows. Games add their own Critical Generators, so their output
types cannot all be engine messages. Live editing (PROC-29) regenerates the same Chunk with many
parameter sets in a row.

## Decision

- One engine message `CriticalData` per Chunk carries the Chunk Key, a revision, the Level Recipe
  name and up to 16 `CriticalOutput`s (step id, generator, Generator Version, seed, data tag,
  payload bytes), as Game Actions do (ADR 0072). Engine data tags are 200–299 (`TerrainData`,
  `LayoutData`, `PlacementData`); Games declare theirs with `criticalData(tag, ...)` in their own
  `protocol/schema.ts` (tags ≥ 10000), and codegen writes the codecs on both sides.
- Lengths and positions are integers in millimetres (Chunk-local x and z, absolute y), angles in
  millidegrees, heights unsigned 16-bit steps over a base: lossless for the integer Generators of
  ADR 0082. A 65 × 65 terrain is about 12.7 KB.
- The cache table `critical_data` has one row per (Game World, Chunk, Recipe, step). A row is a hit
  only when generator, Generator Version, seed and input hash (resolved params plus the hashes of
  the earlier outputs the step reads) all match; a miss regenerates and overwrites the row. At
  start the server deletes the rows of every registered Generator whose stored version differs
  from the registered one, and only those.
- Generation runs on a fixed set of background workers fed by a priority channel; identical
  requests in flight share one task. The Room thread only posts requests and receives results as
  Room commands.

## Consequences

Positive:

- Engine and Game Critical Data share one envelope, one cache and one delivery path.
- Live editing does not grow the cache: each new parameter set overwrites its step's row.

Negative:

- A Chunk switched back to an earlier parameter set regenerates instead of hitting an older row.
- Payload decoding needs the codegen output on both sides, as for Game Actions.

## Alternatives considered

- **One engine message per output type.** No way for Games to add types without engine changes.
- **Cache key including params, many rows per step.** Grows without bound while a slider is dragged.
- **Float heights.** Larger, and quantization would hide differences the golden hashes should see.

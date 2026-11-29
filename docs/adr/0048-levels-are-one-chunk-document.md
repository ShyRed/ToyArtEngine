# 0048. Levels are one Chunk document

- Status: Accepted
- Date: 2026-11-28

## Context

ADR 0016 fixed a Chunk grid (64 m × 64 m cells, unbounded height) for Open Worlds, and WLD-12 says a
Level is exactly one Chunk so Levels and Open Worlds share code. M04 is the first milestone that
persists Levels, so the Level document decides now what an Open World Chunk document (M13) will look
like. Existing Levels are larger than 64 m (Shelf 1 has positions beyond 64 m on X). Chunk Key math
must be identical in TypeScript and C# (the server hands out Critical Data per Chunk, ADR 0017) and
must hold for every finite World Position, including negative ones and positions far beyond 1e7 m.

## Decision

- **A Level's Entities belong to its `chunk`**, a field of the Level document, regardless of their
  positions; Levels may exceed 64 m. `levelChunkKey(level)` returns it.
- **Chunk Key math:** `ChunkKey { x, z }` integers, `CHUNK_SIZE_M = 64`,
  `chunkKeyOf(p) = (⌊p.x / 64⌋, ⌊p.z / 64⌋)` with `-0 → 0` (exact for every finite float64, since
  division by 64 is exact). The playable range is |x|, |z| < 2^25 Chunks (about ±2.1e9 m); outside it
  is TAE7501.
- **One packed id shared by TS and C#:** `chunkKeyId = (x + 2^25)·2^26 + (z + 2^25)`, a safe integer.
  `chunkKeyToString` exists for logs and documents only; hot paths use the packed id and `out`
  parameters (allocation-free).
- **Shared vectors.** `schemas/fixtures/chunk-keys.json` holds the test vectors; the TypeScript tests
  and the C# `ChunkKeyTests` both read it.
- **The Level `entities` section is the Chunk Content shape M13 reuses**, with absolute World
  Positions; a later `origin` field may opt into Chunk-local positions.

## Consequences

Positive:

- Level documents are already Chunk documents; M13 adds more Chunks, not a second format.
- TS and C# can never disagree about a key, at any coordinate the range allows.
- Level authors do not have to cut Levels at 64 m boundaries.

Negative:

- A Level larger than 64 m reports one Chunk Key for Entities whose positions fall in other cells;
  code must ask the Level for its Chunk, not compute it from a position.
- Absolute positions in Chunk Content mean moving a Chunk rewrites every position (until `origin`).

## Alternatives considered

- **`(x + 2^26)·2^27 + (z + 2^26)` with a 2^26 range.** The result reaches 2^54, beyond
  `Number.MAX_SAFE_INTEGER`.
- **String keys `"x,z"` as Map keys, and neighborhood helpers returning new arrays.** Both allocate
  on what becomes a hot path in M13.
- **Splitting large Levels into several Chunks.** Levels never stream, so splitting adds work and no
  benefit.

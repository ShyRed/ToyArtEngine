# 0089. Terrain and Kit Piece Edit Layer ops, server-computed deltas, compaction and resync

- Status: Accepted
- Date: 2026-12-03

## Context

Players build in Open Worlds (Kit Pieces) and editors sculpt and paint terrain (EDT-10). Edits must
appear for every nearby client within two Ticks, survive restarts and Generator Version upgrades
(PROC-32), be compacted (PROC-31) and let a reconnecting client resync from its last sequence
number. ADR 0075 reserved `terrain` and `kitPiece` op kinds and allowed compaction.

## Decision

- **Requests are Game Actions.** `EditKitPiece` and `EditTerrain` are built-in Game Actions
  (engine tags 112 and 113). The server checks the edit permission and the per-Account quota
  (10 edits/s, SEC-18), applies the edit on the Room thread, appends ops and broadcasts them in the
  same Tick.
- **Terrain ops are deltas.** The server runs the brush (raise, lower, smooth, flatten, paint) on the
  Chunk's current heights and stores the result as a sparse list of height deltas in millimetres and
  material changes per sample. A brush that crosses a Chunk border writes one op per Chunk, and
  shared border samples are written to both. Clients only add deltas; they never run a brush.
  Deltas apply to whatever the Generator produces, so they survive a version upgrade.
- **Kit Piece ops** set or clear one cell (kit, cell size, x, y layer, z, piece, rotation) of a
  per-Chunk runtime Kit Grid.
- **Ordering.** The Room applies edits per Game World in arrival order on its thread (single
  writer); each Chunk numbers its ops with a monotonic sequence.
- **Compaction.** After every 256 new ops in a Chunk the server folds the Chunk's layer: a place and
  its remove vanish, modifies merge into their place, terrain deltas sum per sample, the last Kit
  Piece op per cell wins. Surviving ops keep their sequence numbers; the Chunk records
  `compactedThrough` (the last folded sequence number).
- **Resync.** A request with `knownEditSeq ≥ compactedThrough` gets the ops after it; otherwise the
  whole compacted layer with `reset`.

## Consequences

Positive:

- One authoritative brush (C#); no TS/C# determinism contract for sculpting.
- Op lists stay bounded under repeated sculpting of the same place.

Negative:

- A terrain op can be several KB (up to 4225 samples); a large brush is several ops.
- Compaction loses the authorship of folded ops.

## Alternatives considered

- **Brush parameters on the wire, run on every client.** Small messages, but a determinism contract
  between TS and C# for every brush.
- **Full height grids per edit.** Simple, 8 KB per op, and they would not survive a Generator
  upgrade as deltas.

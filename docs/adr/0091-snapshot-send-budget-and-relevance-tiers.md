# 0091. A per-member Snapshot send budget with relevance tiers

- Status: Accepted
- Date: 2026-12-03

## Context

PERF-04 sets an average downstream of at most 16 KB/s per client; NET-19 asks for delta compression
against acknowledged Snapshots, a per-client send budget and relevance-based update rates. M10
sends Snapshot deltas against a per-member baseline over WebSocket, with distance-2 Entities every
second Tick.

## Decision

- **Acknowledged baseline.** WebSocket delivery is reliable and ordered, so a Snapshot the server
  wrote to the connection is acknowledged by the transport; deltas against the last written Snapshot
  are deltas against an acknowledged one. Slow consumers keep the M10 skip and timeout.
- **Tiers.** Updates of non-owned Entities go every Tick at Chunk distance ≤ 1, every 2nd Tick at
  distance 2 and every 4th Tick beyond (when `InterestRadius` > 2). Spawns, despawns and owner
  changes are never delayed.
- **Budget.** Each member has a token bucket of `Realtime:Bandwidth:BytesPerSecond` (16 KB/s) with a
  1 s burst. Snapshot entries are written nearest first; when the bucket is empty, the remaining
  updates stay pending (their changes merge into the next delta), far ones first. Spawns, despawns,
  owner changes and the member's own Entities are always sent. Chunk replies have their own
  per-Tick limit (ADR 0087) and their own per-member bucket of `ToyArt:OpenWorld:ChunkBytesPerSecond`
  (128 KiB/s), because terrain streaming at flight speed needs several Chunks per second.

## Consequences

Positive:

- Bandwidth per client is bounded regardless of crowding.

Negative:

- In crowds, far Entities update less often than their tier promises.
- Total downstream while streaming exceeds 16 KB/s; PERF-04's 16 KB/s applies to Snapshots.

## Alternatives considered

- **Explicit Snapshot acknowledgements.** Needed over UDP; redundant over WebSocket.
- **permessage-deflate.** CPU per connection; reconsider with M17 operations.

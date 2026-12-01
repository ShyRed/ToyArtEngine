# 0076. Interest Management by Chunk rings with update tiers

- Status: Accepted
- Date: 2026-12-01

## Context

NET-11 limits what each client receives to Entities near its Player; WLD-13 asks for a spatial
index by Chunk Key. Every transform on the wire already carries its Chunk Key (ADR 0071). M13
streams Open Worlds with the same Chunks (ADR 0016).

## Decision

- **Index.** The server keeps a Room-wide index from Chunk Key to Net Ids, updated when a stored
  transform changes Chunk.
- **Relevance.** A member receives the Entities whose Chunk lies within `InterestRadius` Chunks
  (Chebyshev distance, default 2) of its Player Character's Chunk, plus every Entity it owns. A
  member without a placed Player Character receives none.
- **Tiers.** Chunk distance 0–1 updates every Tick; distance 2 and beyond every `FarUpdateInterval`
  Ticks (default 2). Spawns and despawns are never delayed.
- **Leaving relevance** despawns the copy on that client; a Level-bound Entity is unbound and
  frozen instead of being removed, since the client's Level still contains it.
- The client keeps its own Chunk-keyed spatial index (`@toyart/world`) for Game queries; the server
  index is separate C# code tested against the same Chunk Key vectors.

## Consequences

Positive:

- Bandwidth scales with what is near; the same rule serves Open Worlds later.
- Levels that fit one Chunk behave exactly as before.

Negative:

- Entities at a ring border pop in and out; hysteresis is a later tuning step.

## Alternatives considered

- **Euclidean radius per Entity.** More precise, but per-Entity distance work each Tick and no
  reuse for streaming.
- **No Interest Management in Rooms.** Fails the 5 × 5 Chunk exit criterion and NET-11.

# 0020. Multiplayer scale: Rooms, shared Open Worlds, 20 Hz tick, single process

- Status: Accepted
- Date: 2026-11-27

## Context

Target games range from small co-op Levels to shared persistent Open Worlds. We need sensible defaults
without hard caps, and a server design that stays simple in v1 but can scale later.

## Decision

- **Rooms**: room-based Levels, default limit **8 players per Room**.
- **Shared Open Worlds**: default limit **64 concurrent players per Game World process**.
- Limits are **developer-configurable** with no hard cap (for example 32 players in one Room is fine).
- **Interest Management**: clients receive only Entities in Chunks near their Player (the server uses
  the same Chunk Keys as streaming, ADR 0016).
- Server **Tick: 20 Hz**. Clients **interpolate** non-owned Entities (default delay ~100 ms, two Ticks)
  and **predict** owned Entities (ADR 0008).
- **Single process in v1**: no sharding or clustering. Seams are kept clean (Rooms and Game Worlds are
  isolated objects communicating through interfaces) so they can move to separate processes later.

## Consequences

Positive:

- Simple deployment and debugging; one process holds everything.
- Defaults suit typical co-op and casual MMO-lite games.

Negative:

- A single process caps the total concurrent players per server machine.
- 20 Hz is coarse for fast competitive games; configurable, but not tuned for twitch shooters.

## Alternatives considered

- **Sharded/clustered worlds from day one.** Big complexity cost before any game needs it.
- **Higher default tick (30–60 Hz).** Smoother, but more bandwidth and CPU; owned-entity prediction already
  makes local movement feel instant.
- **Hard player caps.** Unnecessary; developers know their game's budget.

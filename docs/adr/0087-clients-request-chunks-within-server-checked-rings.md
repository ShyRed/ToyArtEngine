# 0087. Clients stream Chunks by request within server-checked Streaming Rings

- Status: Accepted
- Date: 2026-12-03

## Context

In an Open World each client needs Critical Data and Edit Layers for the Chunks around its Player
(WLD-09, WLD-11, NET-23), low-detail terrain farther out (WLD-10), and must never make the server
generate the whole Game World (SEC-17). M12 pushed the one Chunk of a Level to every member.

## Decision

- **The client decides what it wants.** Streaming Rings (simulate 1, render 3, low-detail 6 Chunks,
  Chebyshev distance from a ring centre that follows the Player with 16 m hysteresis) are computed
  on the client, which sends `ChunkRequest` for Chunks entering a ring and `ChunkRelease` for
  Chunks leaving the rings that need them.
- **Two details.** `full` returns `CriticalData` plus the Chunk's Edit Layer (`ChunkEdits`) and
  subscribes the connection to the Chunk's later ops and revisions; `low` returns one
  `ChunkSummary`: the terrain step downsampled to 17 × 17 samples with terrain edits applied, in the
  `TerrainData` encoding (about 1 KB), and no subscription.
- **The server checks.** A request is refused (`ChunkRefused`) outside the Game World bounds, beyond
  the low-detail radius + 1 from the server-known Chunk of the member's Player Character, or when
  the connection already has 32 queued requests. Subscriptions that drift beyond radius + 1 are
  released by the server.
- **Flow control.** Requests carry a priority: `now` (a Chunk the Player is entering, WLD-17) goes to
  the front of the connection's queue and to the generation service's `Now` queue; `ahead` waits.
  The server sends at most 4 Chunk replies per connection per Tick.
- **Resync.** Requests carry the client's known revision and last edit sequence number, so a
  reconnecting client gets only what changed.

## Consequences

Positive:

- Ring radii and hysteresis live in one place (the client); the server only enforces a bound.
- Low-detail Chunks cost about 1 KB each; full Chunks about 13 KB plus edits.

Negative:

- A client whose ring centre lags its Player Character by a Chunk is still served (slack of 1).
- Low-detail summaries do not follow later edits until the Chunk is requested again.

## Alternatives considered

- **Server-pushed rings.** The server would need every client's Quality and camera; clients could
  not prefetch.
- **Full Critical Data for low-detail Chunks.** 169 Chunks × 13 KB on every join.

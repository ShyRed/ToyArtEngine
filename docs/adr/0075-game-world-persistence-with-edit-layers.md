# 0075. Game World persistence: sequenced Edit Layers, Player saves, write-behind flush

- Status: Accepted
- Date: 2026-12-01

## Context

SRV-12, PROC-27, WLD-06 and SRV-25 make Player and Game World state survive a restart. Rooms come
and go, M13 Open Worlds will stream thousands of Chunks, the Room thread must never wait for disk,
and SQLite is the store (ADR 0011).

## Decision

- **Game World.** Persistent state belongs to a Game World, named by a World id. In Rooms mode the
  World id is the Room's Level key (`Persistence:Scope = Level`, the default; `None` turns
  persistence off). Rooms of the same Level share one Game World.
- **Edit Layers** are per-Chunk, append-only lists of operations with a sequence number:
  `place` (Prefab, Stable ID, transform, Component blobs), `remove` (Stable ID), `modify` (Stable ID,
  blobs); `terrain` and `kitPiece` kinds are reserved for M12/M13. Clients apply them on top of the
  Level in sequence order. Compaction (folding a Chunk's ops) is allowed later without changing the
  op format.
- **Persistent Entity state.** Networked Entities with `networked.persist` store their last
  accepted transform (Chunk Key plus Chunk-local double metres) and blobs per Game World.
- **Player saves** per Account and Game World: Level, transform, inventory and Game data blobs.
- **Write-behind.** Rooms mark changes dirty; every `FlushInterval` (10 s) a Room hands immutable
  copies of its dirty records to one persistence writer, which commits them in one transaction.
  Leaving Players are queued at once. Reads (World load, Player save) happen on the connection's
  task before a command reaches the Room. The worst-case loss on a crash is one flush interval.
- **Graceful shutdown.** On SIGTERM the server refuses new connections, tells clients, collects the
  final state of every Room, drains the writer and closes connections, all within
  `ShutdownTimeout` (10 s).

## Consequences

Positive:

- The Room thread never blocks on SQLite; a crash loses at most 10 s.
- The Edit Layer format already fits streaming (Chunk-keyed, sequenced deltas).

Negative:

- Two Rooms of the same Level write the same Game World; per record, the last flush wins.
- Op lists grow until compaction exists; acceptable at Room scale.

## Alternatives considered

- **Synchronous writes per change.** Disk latency in the tick loop.
- **Snapshots of whole Chunks.** Larger writes, and lost intent (who placed what, in which order).

# 0086. An Open World is a Level with `settings.openWorld`, hosted as one shared Room

- Status: Accepted
- Date: 2026-12-03

## Context

M13 adds Open Worlds: one persistent Game World, many Chunks streamed around each Player, up to 64
Players by default (NET-07, NET-16, SRV-07). Levels, Rooms, ownership, Game Actions, Edit Layers,
persistence and Interest Management already exist for single-Chunk Levels (M04, M09, M10, M12).
ADR 0016 asks for one code path for Levels and Open Worlds, and the overview says both use the same
Game World module.

## Decision

- **Document.** An Open World is described by a Level document whose `settings.openWorld` is set
  (Level format v5): Streaming Ring radii, optional bounds as a Chunk Key range, sea level. Its
  `chunk` is the home Chunk (spawn and first activation); its `entities` are authored content of
  the home Chunk; `settings.recipe` is the Recipe every Chunk runs. No new document type.
- **Host.** The server hosts at most one Room per Open World Level, created on the first join and
  shared by every join, quick join or create for that Level (an **Open World Room**). Its seat limit
  is `ToyArt:MaxPlayersPerWorld` (64); Rooms keep `MaxPlayersPerRoom` (8). Join Codes and invite
  links keep working.
- **Chunks in the Room.** An Open World Room holds Chunk slots: a slot activates when a Player
  Character is near or a member subscribes to it, loads its Edit Layer and persistent Entities
  from SQLite and its Critical Data from the cache, and is flushed and evicted after 120 s without
  Players (SRV-35). Everything else (Ticks, ownership, Rule Handlers, the writer, shutdown) is the
  M10 Room code.
- **One process.** All Open World Rooms run in the one server process (ADR 0020); a Room stays the
  seam for later sharding.

## Consequences

Positive:

- The editor, Level loading, Room join, the Game World id (the Level key), Rule Handlers and saves
  work for Open Worlds without a second implementation.
- A Game turns a Level into an Open World by adding one setting.

Negative:

- One Room thread runs a whole Open World; 64 Players must fit the 10 ms Tick budget (PERF-04),
  which bounds per-Tick work per Chunk.
- `chunk` means "the Level's Chunk" for a Level and "the home Chunk" for an Open World.

## Alternatives considered

- **A separate Open World document and host type.** Clearer names, but a second loader, catalog,
  editor path and persistence path for the same concepts.
- **One Room per region.** Sharding before any Game needs it; seams between Rooms move Entities
  across threads.

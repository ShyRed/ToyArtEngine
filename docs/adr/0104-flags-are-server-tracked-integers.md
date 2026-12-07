# 0104. Flags are server-tracked integers per Game World and per Player

- Status: Accepted
- Date: 2026-12-06

## Context

Dialogue choices must change server-tracked state (M16 exit criterion), World Transformation
Events must be remembered so that late joiners see the transformed world, and Rule Handlers need a
simple place for progress such as "gate opened". The server so far keeps per-Player data
(`IPlayerData`, blobs in the Player Save) and Edit Layers, but no per-world key-value state.

## Decision

- A **Flag** is a named int32. Names match `^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*$` (at most 64
  characters); a missing Flag reads 0.
- Two scopes: **world** Flags belong to the Game World (or the Room when persistence is off) and
  persist in a new `world_flags` table flushed with the Edit Layer; **player** Flags live in
  `IPlayerData` under `flag.<name>` and are saved with the Player Save (session-only for guest
  seats, ADR 0102). At most 256 per scope.
- The server writes Flags (`IGameRoom.Flags`, `IRoomPlayer.Flags`, dialogue effects,
  transformations) and syncs them with the engine event `FlagsChanged` (full on join, changed names
  at the end of each Tick). Clients read them through the kit's `flags` Resource; online they
  cannot set them directly. Offline the Resource is local.

## Consequences

Positive:

- Dialogue conditions, NPC transitions and transformations share one small, inspectable state
  model that works offline and online.
- Late joiners get the world's state in their first Flags sync.

Negative:

- Integers only: richer progress (lists, structs) stays in Game-defined `IPlayerData` entries or
  Data tables.
- A new SQLite migration and one more event per Tick when Flags change.

## Alternatives considered

- **Flags as Edit Layer ops.** Edit Layers are per Chunk and spatial; Flags are world-wide.
- **Arbitrary JSON values.** Harder to compare in dialogue conditions and to validate.

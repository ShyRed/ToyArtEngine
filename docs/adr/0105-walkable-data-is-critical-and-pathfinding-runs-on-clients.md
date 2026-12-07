# 0105. Walkable Data is a Critical Generator output and pathfinding runs on clients

- Status: Accepted
- Date: 2026-12-06

## Context

NPCs need paths across Levels (GPK-06, WLD-16). Clients simulate NPCs as their delegated Owner
(ADR 0008, NET-25), so whichever client simulates an NPC must see the same walkable area as every
other client. Generated Levels already get deterministic Critical Data per Chunk (terrain, layout,
placements) from the server (ADR 0082).

## Decision

- **Walkable Data** is produced by a new built-in Critical Generator `walkable@1` (C#, integer
  math, Golden Hashes, data tag 203): a grid per Chunk, 0.5 m cells by default (128 x 128 bytes),
  0 blocked and 1 walkable (2–255 reserved for costs). A cell is walkable when the layout allows
  it, the terrain slope to its neighbours stays under `maxSlopeDeg`, and no placement proxy grown
  by the agent radius covers it. Earlier steps are found by generator name.
- Pathfinding is pure TypeScript in `@toyart/world`: A* over the union of the loaded Chunk grids
  (a Nav Map), 8 neighbours, a node cap, deterministic tie-breaks and string-pulling smoothing. It
  runs on the client that simulates the NPC. The kit fills its Nav Map from `game.critical`.
- Hand-authored Levels may add their own grids; physics-baked grids are deferred.

## Consequences

Positive:

- Every client and the server agree on walkability; the server can query it too
  (`ICriticalWorld.TryGetWalkable`).
- No server CPU per path; paths follow the delegated Owner when ownership moves.

Negative:

- A Recipe must include the `walkable` step for generated Levels to have nav data.
- Grids are coarse; gaps narrower than one cell are not represented.

## Alternatives considered

- **Navmeshes.** Harder to make deterministic in integer math and to patch per Chunk.
- **Server-side pathfinding.** Adds latency and server load for client-simulated NPCs.
- **Client-baked grids from physics.** Could differ between clients; kept for later, for
  hand-authored Levels only.

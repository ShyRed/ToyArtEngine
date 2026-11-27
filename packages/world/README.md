# @toyart/world

Scenes, levels, prefabs and open-world chunk streaming around a floating origin.

Status: stub. No engine features yet; the placeholder export is `worldInfo`.

## Responsibilities

- Levels and prefabs as JSON assets; (de)serialization of ECS component data.
- Chunk grid (default 64 m x 64 m, unbounded height); a chunk = procedural recipe + seed + edit layer.
- Streaming by distance rings: simulate, render, low-detail LOD, unloaded.
- Floating origin: recenter when the player is more than 1 km (default) from the origin and emit one shift event.
- Level-based games are a single chunk with no streaming (same code path).

## Must NOT

- Generate critical chunk data (it receives it from the server via `@toyart/net`).
- Open network connections itself.

## Dependencies

- `@toyart/core`
- `@toyart/assets`

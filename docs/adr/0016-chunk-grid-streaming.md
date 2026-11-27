# 0016. Fixed-size Chunk grid streamed by distance rings

- Status: Accepted
- Date: 2026-11-27

## Context

Open Worlds must load, simulate, render and persist only what is near Players. Levels should not need a
separate system.

## Decision

- Game Worlds are divided into a **fixed-size Chunk grid**: default **64 m x 64 m**, unbounded height,
  addressed by integer **Chunk Key** `(x, z)`.
- A Chunk is defined as **Recipe + Seed + Edit Layer**. Generated content is reproduced from Recipe and
  Seed; the Edit Layer holds changes made by Players or the editor.
- Chunks are streamed by **Streaming Rings** around each Player (defaults, in Chunks from the Player's
  Chunk): **simulate** (radius 1), **render** (radius 3), **low-detail** (radius 6), **unloaded** beyond.
  Radii are configurable per Game and per Quality Preset.
- Client-side Cosmetic generation runs in **Web Workers** so streaming never blocks the main thread.
- A **Level is a single Chunk** with no streaming (one code path).
- The server uses the same Chunk Keys for persistence and Interest Management (ADR 0020).

## Consequences

Positive:

- Simple, predictable addressing for streaming, persistence, caching and networking.
- Edits are small and stored per Chunk; unedited Chunks cost nothing to persist.

Negative:

- Content crossing Chunk borders (large buildings, rivers) needs generators that are border-aware.
- Fixed size is a compromise between too many small Chunks and too-coarse streaming.

## Alternatives considered

- **Quadtree / variable-size regions.** Adaptive, but harder to reason about, cache and address.
- **Hand-placed streaming zones.** Works for authored worlds, not for procedural unbounded ones.
- **Separate level system and open-world system.** Two code paths for the same concepts.

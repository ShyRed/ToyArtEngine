# 0015. float64 World Positions with a Floating Origin

- Status: Accepted
- Date: 2026-11-27

## Context

Open Worlds can be many kilometers across. GPUs and Rapier use float32, which loses precision (visible
jitter, unstable physics) beyond a few kilometers from the origin. Level-based games never get that far,
and we do not want two code paths.

## Decision

- ECS `transform` Components store **World Positions as float64** (JS numbers).
- Rendering and physics run **relative to a Floating Origin** near the active camera/player.
- When the player is more than a threshold from the origin (default **1 km**, configurable), the engine
  **Recenters**: the origin moves, and all Rapier bodies and three.js objects are shifted by the offset
  in one step between Ticks. ECS World Positions do not change.
- Level-based games use the same code and simply never trigger a Recenter.
- The server stores positions as `double` plus the Chunk Key.

## Consequences

Positive:

- Stable precision anywhere in an unbounded world; one code path for Levels and Open Worlds.
- Network and save data stay in absolute coordinates.

Negative:

- Every system that converts between World Positions and render/physics positions must use the provided
  helpers; raw `object.position` writes are a bug.
- A Recenter touches every body and object once (a short spike, rare in practice).

## Alternatives considered

- **float32 everywhere, limit world size.** Simple, but caps Open Worlds at a few km.
- **Camera-relative rendering only (physics in absolute float32).** Fixes visual jitter, not physics.
- **Per-chunk local coordinates for every entity.** Precise, but complicates every system and the editor.

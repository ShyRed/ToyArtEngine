# 0085. Clients dress Critical Data with runtime Entities; collision comes from Critical Data only

- Status: Accepted
- Date: 2026-12-02

## Context

Clients receive terrain heights, layouts and gameplay objects with collision proxies (PROC-21,
PROC-22, PROC-30). They must collide with exactly what the server generated (PHY-21, PHY-23) and
draw toy-looking content on top of it (PROC-10) with the M11 Generators, render path and editor,
without any client regenerating Critical Data.

## Decision

- Decoded Critical Data types live in `@toyart/core` (`src/critical/`), so net (decoding), procgen
  (dressing), render, physics and the engine share them. Net stores decoded Chunks in the Resource
  `criticalData`.
- The engine System `engine.criticalContent` turns each Chunk's Critical Data into **runtime
  Entities** (no `uid`, never saved, rebuilt per revision): a fixed heightfield collider for the
  terrain; a fixed box, sphere or capsule collider per gameplay object proxy, with a `recipe`
  Component for its visual; fixed box colliders for layout walls plus runtime Kit Grids for their
  look; and one Level Recipe Entity whose `recipe` and `criticalInput` Components make render run
  the Recipe's cosmetic steps (terrain dressing, decor scattered on the heights, avoiding proxies
  and walls).
- Colliders are built only from Critical Data. Runtime Kit Grids of a layout build no colliders of
  their own; cosmetic params never change a collider.
- Until the Level's Critical Data has arrived and its colliders exist, the engine holds Player
  Characters in place, so nobody falls through missing ground.

## Consequences

Positive:

- The M11 render path, instancing, Static Batches and the editor's hide and pick work unchanged
  on generated Levels.
- Collision is identical for every client and the server by construction.

Negative:

- A few hundred runtime Entities per generated Chunk.
- A visual can stick out of its proxy when its Generator Preset is larger than the proxy; preset
  authors keep visuals inside.

## Alternatives considered

- **Colliders from the dressed meshes.** Cosmetic output would decide gameplay (ADR 0017).
- **A dedicated render path for Critical Data.** Duplicates instancing, batching and editor hooks.

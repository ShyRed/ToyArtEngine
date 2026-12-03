# 0088. Recenters snap the Floating Origin to a 1024 m tile; procedural shading is periodic on it

- Status: Accepted
- Date: 2026-12-03

## Context

ADR 0015 keeps World Positions in float64 and renders and simulates relative to a Floating Origin
that Recenters beyond 1 km. Render and physics must shift in one step without a pop (REN-07,
PHY-16), and procedural shading (detail noise, wind sway, water waves) must not swim or band 20 km
or more from the World origin (PROC-18). Shading reads float32 render-space positions.

## Decision

- **When.** The System `engine.recenter` runs first in `preTick`. When the focus (the local Player
  Character, else the active camera) is more than `floatingOrigin.threshold` (1000 m) from the
  origin in x or z, the origin moves to the focus rounded to the nearest multiple of
  `floatingOrigin.tile` (1024 m) in x and z; y stays 0. The `floatingOrigin` Resource's `version`
  increments once per Recenter.
- **Physics** shifts every body and static collider by the delta when it sees the new version, in
  the same Tick, keeping velocities and contacts (M02 already does this).
- **Render** derives every render position from the World Position minus the origin each Frame, or
  shifts cached render state by the delta in the Frame that sees the new version: meshes, instances,
  static batches, particles, trails, decals, lights, water and debug draw.
- **Shading.** Every procedural pattern sampled in world-like space is periodic with period
  `PROCEDURAL_TILE_M` (1024 m) in x and z. Because the origin is always a multiple of the tile,
  render-space positions give the same pattern before and after a Recenter and anywhere in the
  world. Patterns in object space are unaffected.

## Consequences

Positive:

- The shader needs no origin uniform; float32 render positions stay within about 1.5 km.
- Recenters are rare (about one per km of travel) and leave every pixel of a static view unchanged.

Negative:

- Procedural patterns repeat every 1024 m; under terrain variation the repeat is not visible, but it
  is a hard limit for shading authors.
- Shading code must use the periodic helpers; a plain `positionWorld` noise is a bug.

## Alternatives considered

- **An origin uniform with split float64 (high/low) positions.** Exact, but every material and vertex
  stage pays for it.
- **Recenter to the exact focus position.** Smaller render coordinates, but patterns jump at each
  Recenter.

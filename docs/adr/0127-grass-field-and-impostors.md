# 0127. Grass Field blades are built in the vertex stage from a density grid; Impostors are octahedral atlases

- Status: Accepted
- Date: 2026-12-08

## Context

REN-38 (Must) asks for dense grass (300k/150k/60k/20k blades at `ultra`/`high`/`medium`/`low`)
that takes its colour from the ground, bends around Characters and is painted by the editor's
brushes. REN-39 (Should) replaces distant trees, bushes and rocks with Impostors that cross-fade
without a pop. WebGL2 has no compute shaders, the post and material graphs must not change with
density, and the existing felt tufts are one CPU-filled instanced mesh per Entity.

## Decision

- **Blades from the instance index.** A Grass Field is split into 8 m tiles; a pure planner picks
  tiles nearest first and spends the Quality's blade budget by density coverage. One instanced
  draw per field material builds each 7-vertex blade in the vertex stage from instance index, tile
  and seed; blades in cells under a hashed density threshold collapse to zero area. No per-blade
  CPU data, one graph on both backends. Cards with a dithered fade continue the field beyond the
  blade range.
- **Density as data.** `grassField.density` is a byte grid (base64) painted by a `grass` mode of
  the Kit and Terrain brushes through local Editor Commands; Open Worlds grow grass from the
  terrain's `grass` material weight instead (existing server ops).
- **Bending by uniforms.** The 16 nearest `grassBender`s go into a fixed uniform array each Frame;
  a pure `grassBendOffset` is the shared reference.
- **Impostors.** Recipes mark a species with `impostor: true`; at load each species is rendered
  from 8 × 8 hemi-octahedral directions into an atlas (cached). Beyond the Impostor distance an
  instanced card per species and Chunk takes over, with a 4 m complementary screen-door dither
  between mesh and card: no transparency, no sorting, no pop.

## Consequences

Positive:

- Grass costs one draw per field material and scales by instance count only; Quality switches
  never rebuild for it.
- Impostors keep distant forests at one draw per species and Chunk.

Negative:

- Blades follow a height texture sampled at load, so ground edited at runtime updates grass only
  when its field rebuilds its height samples.
- Impostors bake the current Mood's key direction and re-bake when it turns more than 15°.

## Alternatives considered

- **Compute grass with indirect draws.** WebGPU only; WebGL2 would need a second path.
- **CPU instance buffers per blade.** 150k blades of attribute data per change is too much upload
  and memory on `low` devices.
- **Billboard Impostors with azimuth views only.** The Diorama camera looks down at 50° and more;
  a hemi-octahedral atlas covers elevation too.

# 0078. Generated meshes carry Palette Slots and render instanced or merged

- Status: Accepted
- Date: 2026-12-02

## Context

Cosmetic Generators run in Web Workers and must not touch three.js (ADR 0038). Colors must follow
the active Style Preset, its blends and zones (asset-authoring.md: Recipes use Palette Slots, never
hex). REN-18 asks for instancing with wind sway, per-instance tint and distance fade; PERF-06 asks
for merged static geometry and few draw calls; PROC-11 asks for decor density by Quality Preset.

## Decision

- Generators return `MeshData`: typed arrays for positions, normals, uvs and indices, a Palette Slot
  index and a shade per vertex, a sway weight per vertex and one Material Family per part. A
  `GeneratedMesh` has at most four parts and named sockets.
- Render resolves slots to colors against the active Palette Vector when it builds a geometry, and
  again when the palette changes; generation never reruns for a color change.
- A mesh with two or more instances renders as an `InstancedMesh` with per-instance yaw, scale, tint
  and phase; sway and distance fade run in the vertex stage. A mesh with one instance goes into a
  **Static Batch** per Chunk and Material Family, merged in a worker.
- Scatter instances carry a rank and are sorted by it; the new Quality field `decorDensity` (0.25,
  0.6, 1) sets the instance count. Felt tufts keep `scatterDensity`.
- Main-thread apply work is sliced to a per-Frame budget.

## Consequences

Positive:

- Style changes recolor in place; workers stay three-free; draw calls stay proportional to distinct
  meshes, not to objects.
- Density changes cost nothing but a count.

Negative:

- A vertex color attribute and a sway attribute add a material variant (bounded per family).
- Static Batches rebuild when one member changes; fine for M11 Levels, revisited with streaming.

## Alternatives considered

- **Baked hex colors in workers.** Regeneration on every style change.
- **`BatchedMesh` for everything.** Newer API with more moving parts; instancing plus merging covers
  the M11 cases.
- **A separate decor density without ranks.** A Quality change would regenerate the scatter.

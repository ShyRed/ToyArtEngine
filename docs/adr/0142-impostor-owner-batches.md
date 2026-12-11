# 0142. Impostor owners share instanced Owner Batches with per-instance state

- Status: Accepted
- Date: 2026-12-11
- Supersedes: the per-owner draws of the M21 integration fix in
  [0127](0127-grass-field-and-impostors.md) (everything else in 0127 stands)

## Context

M21's Impostor renderer finds an owner's meshes by `userData.entityId`, hides a mesh behind its
card with `visible = false` and dithers it through a per-object uniform. A Static Batch has no
mesh per Entity, so the M21 integration fix kept every Impostor owner on instanced draws of its
own. Each tree then costs one draw per part in the scene pass and in every shadow cascade: the
Look Target glade drew 335 calls at `high` against the 300 limit, 201 of them in its two shadow
maps.

The open-world starter showed a second problem. Its trees are Critical placements, and each one
carries its own seed, so each tree is its own species: its own atlas bake, its own Impostor card
batch holding one instance, and nothing to share. The meadow drew 311 card batches at `high`, with
311 instances in them. Card batches were keyed by species and 64 m cell, but cards are never
frustum-culled, so the cells only multiplied the draws.

## Decision

- **Owner Batches.** The near Impostor owners of one species, part and 64 m cell share one
  `InstancedMesh` with the `generatedInstanced` material. Each instance carries
  `ownerState = (fade, hidden)`. The fragment mask dithers by `fade` with the M21 Bayer rule. The
  vertex stage collapses a hidden instance to its origin, which removes it from the scene and from
  every shadow map. Every `generatedInstanced` geometry carries the attribute (zeros elsewhere),
  so the kind keeps one graph, and a fade or hide never builds a pipeline (M21 I2).
- **Owner Index.** `OwnerBatches` keeps an index from owner Entity to its slots and updates it on
  add, remove, swap, move and species change. The Impostor renderer writes state through it and
  never walks the scene. The index is keyed by `EntityId`, not Stable ID: Chunk content and
  spawned Entities have no Stable ID, and despawn and moves arrive by Entity.
- **Card batches per species.** Cell keys are dropped for cards; Owner Batches keep them, because
  mesh draws are frustum-culled per batch.
- **Impostor Variants.** A Recipe with `"impostor": true` may set `impostorVariants` (1–16,
  default 6). Placements whose seed the engine derives (Critical placements, decor scatter,
  Recipe sub-placements) map that seed onto one of the Recipe's variant seeds. Authored Level
  Entities keep their seed. The mapping is cosmetic only: proxies, colliders and Critical Data are
  unchanged.

## Consequences

- Fading or hiding an owner changes one instance attribute; the draw count stays flat.
- Owners that move rewrite their matrices, and an owner that crosses a cell moves to the other
  cell's batch. Editor picking resolves an instance to its Entity through the batch.
- A derived forest shows at most `impostorVariants` different tree meshes per Recipe. A Game that
  wants more variety raises the number and pays in atlases and draws.
- Generated content still has no outline hulls. A future hull on a `generatedInstanced` mesh
  shares the geometry and must read the hidden flag.

## Alternatives considered

- **`BatchedMesh`.** It would merge different species into one draw. But per-instance attributes
  beyond the matrix and colour need a data texture per batch, and the WebGL2 fallback emulates
  multi-draw.
- **Static Batches with a per-vertex owner id.** The fade would sit in a texture lookup per
  vertex, and a hidden owner would still cost its vertices. Rebuilding a Chunk batch on a species
  change is also expensive.
- **Per-placement seeds kept, atlases shared by Recipe.** The meshes would differ from the card,
  and the fade band would show the swap.

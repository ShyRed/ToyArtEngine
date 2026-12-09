# 0126. Texture Bakes are tileable RGBA8 detail textures baked on the GPU at load, cached best effort

- Status: Accepted
- Date: 2026-12-08

## Context

PROC-33 (Must) finishes the deferred half of PROC-12: Generators declare texture outputs (albedo
variation, normal, AO, curvature, mask) baked on the GPU at load and cached in IndexedDB. Surface
detail today is per-pixel TSL noise only (the M03 Detail Recipes), which gives micro detail but no
pattern scale (stitching, grain, strata, ripples). Generated meshes use world-scale UVs
(1 uv = 1 m) and have no unwrap. Every distinct node graph is a render pipeline, so bakes must not
change material graphs. Mobile devices may lack `EXT_color_buffer_half_float`.

## Decision

- **Tileable, not unwrapped.** A Texture Bake is a tileable RGBA8 texture: R albedo variation,
  G/B tangent-space normal XY, A cavity or mask. Object-specific AO, curvature and wear come from
  per-vertex Mesh Detail (PROC-34), so the two scales combine without UV unwraps.
- **Fixed recipes.** Eight engine Bake Recipes (`stitching`, `grain`, `ripples`, `layerLines`,
  `glaze`, `paintedStrokes`, `speckle`, `lumps`), each one fixed TSL graph; seed and params are
  uniforms. Sizes 256/512/512/1024 px by Quality; a GPU byte cap per Level halves the largest
  bakes if needed and never drops one.
- **One bake slot per material graph.** Every toy material samples exactly one bake texture; a
  family without a bake binds a 1×1 neutral texture. Style picks each family's default bake, and a
  mesh part may name its own spec.
- **Generation Cache.** IndexedDB database `toyart-generation` with namespaces `bake`, `impostor`
  and `figure`, keyed by a hash of recipe or Generator id and version, params, seed, size, backend
  kind and the engine's major.minor version; 96 MB with least-recently-used eviction. It is best
  effort: any failure disables it for the session and generation proceeds; it never holds data
  that gameplay or the server depends on.

## Consequences

Positive:

- Large surfaces get pattern-scale detail with zero download cost and no pipeline churn.
- A warm cache turns bakes, Impostor atlases and figures into uploads, which is how PERF-14's
  "warm halves generation" is reached.

Negative:

- Bakes differ slightly between GPU vendors; allowed because they are cosmetic, and baselines are
  captured only on the pinned CI backend.
- Games cannot add Bake Recipes in v1 (deferred); they choose and parameterize the eight.

## Alternatives considered

- **Per-mesh UV-unwrapped bakes.** Needs an unwrapper and a bake per object; too slow at load.
- **Half-float targets.** Not available everywhere on mobile; RGBA8 suffices for detail.
- **Cache Storage or OPFS.** IndexedDB is available in every target browser and stores binary
  values directly.

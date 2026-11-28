# 0034. One toy uber-material

- Status: Accepted
- Date: 2026-11-28
- Supersedes: only the material-class line of principles.md §5 ("`MeshPhysicalNodeMaterial` on
  medium/high, `MeshStandardNodeMaterial` on low"); the families' looks stand.

## Context

STY-08 asks for eight material archetypes (plastic, felt, wood, paper, clay, painted metal, fabric,
glass marble) with procedural micro detail (PROC-12); principles.md §5 already defines eleven
Material Families. The art spec planned sheen and clearcoat through `MeshPhysicalNodeMaterial` on
medium and high. The three.js research for M03 measured that turning a physical feature on or off,
or changing any cache-keyed material property, builds a new node graph and GPU program, while
writing a `uniform().value` never does. A Preset Blend or palette swap would then rebuild every
material whose family turns sheen or clearcoat on or off.

## Decision

- **One material class.** Every Material Family renders through `ToyMaterial` (a
  `MeshStandardNodeMaterial` with the custom `ToyLightingModel`). Sheen, clearcoat, wrap, toon bands,
  toon specular, rim, shadow tint and the colored-shadow floor are **terms of the toy lighting model
  driven by uniforms**, never material features. Material numeric properties are fixed at creation;
  roughness and metalness reach the shader through per-material uniforms.
- **Archetypes are Material Families.** The glossary term stays. Two families are appended to
  `MATERIAL_FAMILIES`: `paintedMetal` and `glassMarble` (13 total; existing `mesh.family` data stays
  valid). STY-08's plastic maps to `glossyPlastic` and `vinyl`, paper/cardboard to `paper`,
  fabric/yarn to `fabric`.
- **Fixed detail recipe per family.** Each family has one Detail Recipe (`speckle`, `bumps`, `fuzz`,
  `grain`, `weave`, `fiber`, `glints`, `brush` or `none`); style tunes only its `scale` and
  `strength` (uniforms). A recipe is a TSL graph in `@toyart/render` with its own version.
- **One graph per recipe and Quality class.** Graphs differ only by recipe, material class (`lite` on
  `low`: no sheen or clearcoat terms, albedo-only detail; `full` otherwise) and kind (surface, hull,
  cutout, particle, tuft). Materials are cached by `family | colorRef | roleClass | parallaxLayer |
  rimScale`, never by a color value, so palette changes and blends are uniform writes.

## Consequences

Positive:

- A style change cannot build a material, by construction (ADR 0035); identical graphs deduplicate
  to a handful of GPU programs.
- One code path for both Style Presets and every Quality Preset; the families look the same on
  `medium` and `high`.

Negative:

- No physically based sheen or clearcoat lobes from three.js; the toy terms are approximations tuned
  against the art spec.
- `glassMarble` has no refraction and `gelWater` no transmission in M03 (transmission would be a
  physical-feature switch; M13 revisits water).

## Alternatives considered

- **`MeshPhysicalNodeMaterial` per family (principles.md §5 as written).** Correct lobes, but a blend
  that changes sheen or clearcoat presence rebuilds materials.
- **`MeshToonNodeMaterial`.** Its gradient-map ramp cannot crossfade with soft shading or carry
  sheen and clearcoat.
- **Detail recipes as Generators that output uniforms.** Moves GPU work to the CPU for no gain.

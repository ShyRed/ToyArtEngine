# 0128. Toy Figures share one Toy Rig and one rotation-only clip set retargeted by hip height

- Status: Accepted
- Date: 2026-12-08

## Context

PROC-35 (Must) generates skinned toy characters from a seed and a spec in two archetypes (a toy
humanoid and a round critter), and ANI-16 (Must) gives them one shared clip set authored once and
retargeted to every archetype and proportion, with face expressions as Face Decal swaps driven by
Animation Graph events. Skinned content exists today only as GLBs generated offline in
`tools/assets/toys`; there is no retargeting, and Animation Graph documents compile against a mesh
Asset's bone and clip meta.

## Decision

- **One Toy Rig.** Both archetypes use the same 14 bone names (root, hips, spine, chest, neck,
  head, upper arms, hands, upper legs, feet); a critter simply has short limbs and a blob body.
- **Runtime Generator.** `toyFigure@1` runs in the Generation Pool and emits a `GeneratedFigure`
  (M11 mesh parts plus skin indices and weights, bones, hip height, face quad, triangle count),
  bounded by a triangle budget per Quality detail level. The engine builds a `SkinnedMesh` with
  skinned outline hulls.
- **Rotation-only clips.** The 11 clips are authored once in TS as bone rotations plus a hips
  height ratio. Retargeting scales the hips translation by each figure's hip height; rotations
  apply unchanged. A built-in mesh meta `mesh.toy-figure` and the built-in graph `anim.toy-figure`
  let Games write their own graphs for figures.
- **Face Decals as an atlas.** Each figure gets a procedural 4×2 expression atlas on a head quad
  skinned to `head`; the expression is a uniform cell index, switched by `animationEvent`s named
  `face.<expression>`, with a seeded blink between events.

## Consequences

Positive:

- Crowds of distinct characters cost no download; any seed gives a valid, animated figure.
- One clip set animates every figure; adding a clip adds it for all of them.

Negative:

- Rotation-only retargeting cannot fix foot sliding for extreme proportions; proportions are
  clamped to ranges where the shared clips read well.
- The windup player and mouse remain GLBs until M22 decides per Game.

## Alternatives considered

- **Generating figures offline into GLBs.** Loses seed variety and adds download size.
- **Full IK retargeting.** Too much runtime cost and complexity for toy proportions.
- **Projected Decals (M16) for faces.** Projected decals do not follow skinned bones.

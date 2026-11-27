# M03 Style System v1

**Status:** planned · **Depends on:** [M01](m01-hello-toy-world.md) · **Features:** 25 · [Roadmap](README.md)

## Goal

The toy art look, end to end: one style system with the two shipped Style Presets, "Diorama"
(top-down toy world) and "Storybook" (side-scrolling platformer), blendable and tweakable at runtime,
plus Quality Presets, the toy material library and the animation feel profile.

## Why now

The look is what makes ToyArtEngine distinct. Locking down the Style Preset data, the toon/outline/post
pipeline and the reference Levels early means every later feature (assets, editor, procgen) is judged
against the real style rather than placeholder shading.

## Scope

| Area                 | Feature IDs                                            | Notes                                                                                                                                                                 |
| -------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Presets and blending | STY-02, STY-03, STY-04, STY-05, STY-07, STY-09, STY-10 | Diorama, Storybook, Preset Blend + overrides, 2 s transitions, style zones, palettes, animation feel                                                                  |
| Materials            | STY-08, PROC-01, PROC-12                               | 8 archetypes (plastic, felt, wood, paper, clay, painted metal, fabric, glass marble) with TSL detail; PROC-01 pulled in as the small Generator contract PROC-12 needs |
| Render pipeline      | REN-09, REN-11, REN-12, REN-13, REN-21, REN-22, REN-23 | Rim + outlines, shadows + blob shadows, AO, post stack (tilt-shift, bloom, grading, grain), sky, fog, Quality Presets                                                 |
| Cutouts and VFX      | REN-14, REN-15                                         | Paper Cutouts (edge thickness, outline), GPU particles with toon/paper materials                                                                                      |
| Animation feel       | ANI-02, ANI-03, ANI-09, ANI-10                         | Squash and stretch, spring secondary motion, toy locomotion, cutout flip/fold/flutter                                                                                 |
| Reference and QA     | STY-13, QA-04                                          | Reference Levels per preset; visual regression in CI                                                                                                                  |

## Deliverables

- `packages/style` with `diorama.json` and `storybook.json` Style Presets validated against the schema.
- TSL toon, outline, rim and post nodes in `packages/render`; material archetypes in `packages/style`.
- Reference Levels (material sphere grid, character lineup, Kit Piece set) for each preset in the sandbox.
- Screenshot baselines per Style Preset x Quality Preset under `apps/sandbox/baselines/`.

## Exit criteria

- Both reference Levels pass the checklist in `docs/art-style/README.md`, reviewed against
  `docs/art-style/diorama.md` and `docs/art-style/storybook.md`; the review is recorded in this file.
- QA-04 compares every reference Level x Quality Preset to its baseline in CI with a perceptual threshold
  and uploads diffs as artifacts.
- `style: { blend: { diorama: 0.7, storybook: 0.3 }, overrides: {...} }` renders a mix; a 2 s runtime
  transition causes zero shader recompiles (renderer program count unchanged).
- Switching `low`/`medium`/`high` at runtime works; `low` disables AO and uses inverted-hull outlines.
- The Diorama reference Level runs at 60 fps on `high` on desktop Chromium with a mid-range GPU.
- The controllable toy from M02 squashes on landing using amounts from the animation feel profile.

## Demo

A split view of the same toy table rendered as Diorama, as Storybook and as a 50/50 blend; a slider
animates the Preset Blend live; a parallax cutout background behind the platformer course.

## Dependencies

M01 (renderer, toon material, Style Preset model). M02 is needed only for the squash demo on landing.

## Risks / open questions

- Headless CI renders through SwiftShader WebGL2: keep separate baselines per backend and a loose
  threshold, and add a GPU runner later.
- Post FX cost on mobile `low` (tilt-shift, AO) must stay within PERF-01; tune again in M18.
- Art direction is subjective: the art-style checklist is the acceptance test, not personal taste.

## Related ADRs

[0013](../adr/0013-one-style-system-two-presets.md), [0004](../adr/0004-threejs-webgpu-renderer.md),
[0018](../adr/0018-asset-formats-and-3d-first-representation.md). Spec: `docs/art-style/`
(`principles.md`, `style-system.md`, `diorama.md`, `storybook.md`).

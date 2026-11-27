# 0013. One toy art style system with two shipped presets

- Status: Accepted
- Date: 2026-11-27

## Context

The engine's identity is its handcrafted toy art look. Top-down "toy world on a table" games and
side-scrolling "illustrated book" platformers need different lighting, camera and post effects, but share
materials, outlines, animation feel and audio feel. Separate pipelines per look would fork the renderer.

## Decision

- One **style system** in `@toyart/style` defines every style parameter in one typed, serializable
  object: lighting, materials, outlines/rim, post effects, animation feel, audio feel, UI CSS variables.
- Two **Style Presets** ship:
  - **Diorama**: top-down/three-quarter toy world (miniature depth-of-field, warm key light, soft
    contact shadows, felt/wood/plastic materials).
  - **Storybook**: side-scrolling platformer (layered parallax depth, paper and painted textures,
    gentle vignette, Paper Cutout backgrounds).
- Games use a **Preset Blend**: weights over presets plus per-parameter overrides, editable live.
- Style can change at runtime (for example during a **World Transformation Event**) by blending parameters.
- The detailed spec lives in `docs/art-style/`. Inspirations are described in neutral artistic terms only.

## Consequences

Positive:

- Consistent look across all games with very little setup; tweaks are data, not shader code.
- Renderer, animation and audio read one parameter object, keeping their code paths single.

Negative:

- Every style parameter must be blendable (numbers, colors, enums with defined blending rules).
- A game wanting a radically different look (photorealism) is out of scope.

## Alternatives considered

- **Per-game custom shaders only.** Maximum freedom, no shared identity, lots of repeated work.
- **Two separate render pipelines (one per preset).** Simpler per preset, but duplicated code and no mixing.
- **Many small presets.** Harder to maintain quality; two strong presets plus blending covers the range.

# 0143. The far shadow cascade skips casters under a Quality-scaled texel size

- Status: Accepted
- Date: 2026-12-11

## Context

At `medium` and above, the follow, orbit, free and open-world rigs render two shadow cascades
(M21). three's cascaded shadow node draws every caster into every cascade. The glade's two shadow
maps cost 201 draw calls at `high` in M24's Render Pass Report. Most of them were small casters in
the far cascade, such as flowers, mushrooms, ferns and small rocks 20 m or more away, whose
shadows cover a few texels at most.

Outline hulls were a suspected second multiplier. All three hull builders already set
`castShadow = false`, but nothing tested it.

## Decision

- `QualitySettings.shadowFarCasterTexels` sets the smallest caster diameter, in far-cascade texels,
  that the far cascade draws: `medium` 6, `high` 8, `ultra` 6 (TUNED). `low` has no shadow maps.
- The engine's cascade node wraps the last cascade's `renderShadow`. For that call only, it
  installs a render-object function that forwards to three's shadow function when the caster's
  world bounding radius is at least `texels × cascadeWidthM / mapSize / 2`, then restores the
  previous one. The radius is the geometry's bounding sphere times the largest world scale, and,
  for instanced meshes, times the largest instance scale the batch recorded.
- The near cascade, one fitted map (side-scroller, three-quarter) and the Grass Field and Impostor
  card rules are unchanged.
- A test over the Render Pass Report checks that no shadow map ever contains an outline hull.

## Consequences

- Every caster is filtered without marking: a caster site that forgets a flag loses nothing.
- A small caster's shadow ends at the cascade split. The threshold keeps that cut near a texel,
  and the Look Target captures guard it.
- The filter depends on three 0.187's `ShadowNode.updateShadow` calling `renderShadow` after it
  installs the shadow render-object function. A three bump must keep the
  `far_caster_filter_test.ts` contract green.

## Alternatives considered

- **Shadow camera layers.** three honours a shadow camera's own layer mask, but only objects that
  enable the layer are drawn, so every caster site would have to mark itself, and a missed site
  would lose its far shadow silently.
- **A third, coarser cascade instead of culling.** It adds a pass, which runs against the draw
  budget.
- **Dropping the far cascade at `medium`.** That makes Quality a Style lever (M18 I1): the
  landscape would lose its long shadows.

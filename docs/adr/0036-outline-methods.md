# 0036. Outline methods

- Status: Accepted
- Date: 2026-11-28

## Context

Outlines carry gameplay readability: principles.md §3.5 makes an outline mandatory for any
gameplay object that fails the ΔL ≥ 0.15 test with its body color, and diorama.md and storybook.md
list which targets each preset outlines. REN-09 described the outline width in world units,
REN-23 let `low` use a different outline method than `medium`/`high`, and the art spec also lists
optional environment ink lines. three.js's `toonOutlinePass` only outlines toon materials with one
color and width, and box-like geometry with split normals cracks. A Quality Preset must never
change the art direction.

## Decision

- **Clip-space inverted hull on every Quality Preset** for the gameplay Readability Roles
  (`character`, `player`, `interactive`, `collectible`, `hazard`): own hull meshes with a smoothed
  `outlineNormal` attribute (no cracks), width in screen pixels at the 1080 p reference with a 1 px
  floor (principles.md §7 wins over REN-09's world units).
- **Color:** the base color with `L × darken`, `C × chroma`, hue pulled toward `outline.hueDeg` by
  `outline.huePull` (0.5 in both presets), L ≥ 0.22. Never black.
- **Faded, never hidden:** per-role opacity comes from the `outline.targets` weights through
  uniforms; hulls stay in the scene at opacity 0 when a preset hides them, because an object hidden
  at load has no build and would compile on first show (ADR 0035). `styleOverride.outline`
  (`always`/`never`) forces or removes a hull per Entity.
- **`low` limits hulls** to `player`, `collectible` and `hazard` (the mandatory ones); the hulls
  that remain look the same as on `medium` and `high`.
- **Screen-space depth+normal edge pass on `high` only**, for optional environment ink lines,
  weighted by `outline.targets.environment` (off in both shipped presets).

## Consequences

Positive:

- Outlines look identical on every Quality Preset; the mandatory outlines survive `low`.
- Presets fade outlines in and out during blends without recompiles.

Negative:

- +1 draw call and +1× triangles per outlined object; hulls hidden by a preset are still drawn at
  opacity 0 (far-character simplification is PERF-12).
- Environment ink lines exist only on `high`.

## Alternatives considered

- **Screen-space ID-edge outlines on `medium`/`high`, hulls on `low`.** Cheaper per object, but
  outlines would differ per Quality Preset.
- **`toonOutlinePass`.** Toon materials only, one color and width, cracks on hard edges.
- **World-unit width (REN-09 as written).** Outlines would thin out with distance and vanish on
  small objects.

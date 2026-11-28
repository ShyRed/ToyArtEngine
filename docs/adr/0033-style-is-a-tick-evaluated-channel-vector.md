# 0033. Style is a Tick-evaluated channel vector

- Status: Accepted
- Date: 2026-11-28

## Context

M03 makes the style system real (STY-04, STY-05, STY-07, STY-09): Preset Blends with overrides,
2 s Style Transitions, Style Layers pushed by gameplay and accessibility settings, Style Zones and
palette swaps. ADR 0013 promised that every parameter blends, but M01 resolved the style as a nested
`StylePreset` object, switched booleans and enums at weight 0.5 (so a crossfade popped halfway) and
applied it per Frame. Render needs every style knob as a GPU uniform (a style change must never
rebuild a shader, ADR 0035), replays and headless tests need the same style on the same Tick, and
one discrete field, the camera projection, is part of three.js's render-object key.

## Decision

- **One flat vector.** `StyleState` gains the **Style Vector**: a `Float64Array` whose layout
  (`STYLE_LAYOUT`) is generated once from the Style Preset schema. Channel kinds are `scalar`,
  `angle` (degrees, shortest-path lerp), `color` (three floats, OKLab) and `weight` (0..1).
  Palette Slots live in a parallel Palette Vector (OKLab triples).
- **Enums become weights.** Every render-facing boolean or enum (`shading.mode`, `outline.enabled`,
  each `outline.targets` member, `post.ao.enabled`, `post.bloom.enabled`, the one-hot `post.dof.mode`
  and `post.dof.focus`, `lighting.shadows.enabled`, `lighting.key.space`) is a weight that fades.
  This generalizes style-system.md's `toonMix` exception to all render-facing switches.
- **One blend rule.** Preset Blends are a normalized weighted mean of presets; static overrides,
  transitions, Style Layers and Style Zones are masked lerps `v = lerp(v, layer, w · mask)` applied
  bottom-up by priority. Variant branches (`post.dof.tiltShift.*`, `post.dof.stage.*`) blend only
  among contributors that have the branch. Discrete strings (fonts, music style, recipe ids,
  `vfx.palette`) come from the heaviest contributor and never reach render.
- **Style Colors follow palettes.** Colors outside `palette` that a palette swap should move
  (`rim.color`, grade lift and gain, vignette, sky, fog) are Style Colors: a hex, a Palette Slot id or
  a palette key, resolved per contributor; a contribution that changes the palette re-resolves the
  references below it.
- **Evaluated in a Tick phase.** The System `style.evaluate` runs in `postTick` (after physics
  writeback, before animation). Transitions and layer fades count Ticks, so they are deterministic,
  replay identically and match headless runs. It keeps `previous` and `current` vectors; render
  lerps them by the Frame's interpolation alpha, like transforms.
- **`camera.projection` cannot blend.** three.js keys render objects by camera type, so the
  projection stays discrete. Only `style.set` (and an instant Level style) may change it, and render
  treats that change like a Quality switch; a blend, transition, layer or zone that would change it
  throws TAE4012.
- `StyleState` keeps M01's `preset`, `version` and `set` and adds `transition`, `push`, `layers()`,
  `registry`, `vector`, `previousVector`, `paletteVector` and `transitioning`. String palette ids
  work in overrides (TAE4004 is retired).

## Consequences

Positive:

- Every blend, transition, zone and palette swap is the same arithmetic on one array: no per-type
  special cases, and render reads numbers by fixed offsets without allocating.
- Crossfades never pop: outlines, shadows, AO, bloom and DoF fade smoothly between presets.
- Style is part of the deterministic Tick state; split views, captures and replays agree.

Negative:

- A schema change moves channel offsets; nothing may persist offsets (the layout is rebuilt per build).
- Every render-facing switch must be implemented as a weight, so effects a preset turns off still
  cost their passes (ADR 0035).
- One field (`camera.projection`) is an exception that callers have to know about.

## Alternatives considered

- **Blend nested preset objects per Frame (M01).** Allocates, switches enums at 0.5 and is not
  deterministic per Tick.
- **Step style per Tick without interpolation.** Visible stepping at high refresh rates.
- **Let the projection blend.** Would rebuild every render object mid-transition (ADR 0035).

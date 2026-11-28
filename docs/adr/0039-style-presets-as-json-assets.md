# 0039. Style Presets as JSON assets

- Status: Accepted
- Date: 2026-11-28

## Context

M01 shipped Diorama as a TypeScript object, and style-system.md planned presets as `*.style.json`
assets. M03 adds Storybook and many required sections (`sky`, `fog`, `parallax`, blob shadows,
feel values, per-family emissive and specular). Agents and the M08 editor read and write preset
data, and both presets must render the same content (the split view, the demo's Diorama Tabletop
and Storybook shelves) without missing colors. The project is pre-alpha: no presets exist outside
the repository.

## Decision

- **The shipped presets are JSON assets:** `packages/style/presets/diorama.style.json` and
  `storybook.style.json`, the source of truth. Loaders validate them at import (TAE4001) and export
  the deep-frozen `dioramaPreset` and `storybookPreset`.
- **Generated JSON Schema.** `deno task codegen` writes `presets/style-preset.schema.json` from the
  schema fields (`tools/style_schema.ts`); `codegen:check` fails when it is stale. Each preset file
  starts with `"$schema": "./style-preset.schema.json"`.
- **Additive fields keep `version: 1`.** M03's required additions do not bump the version while the
  project is pre-alpha. `completeStylePreset(partial)` fills a custom preset's missing fields from
  Diorama and validates it.
- **Palette-following colors are Style Colors** (a hex, a Palette Slot id or a palette key, ADR 0033).
- **Shared numbers and slots:** both shipped presets carry identical three-quarter `camera.*`
  numbers (Diorama's) and identical side-scroller numbers in `camera.sideScroller`, so a blend never
  swings the camera. Both, and every shipped palette, define the 28 **Shared Palette Slots**; demo
  and Reference Level content uses only those, so it renders under either preset and every blend.

## Consequences

Positive:

- Presets are plain data editors and agents can diff, validate against a schema and tune without
  touching code.
- The review of exit criterion 1 can retune values in JSON without a contract change.

Negative:

- A pre-alpha preset written against M01's shape no longer validates without
  `completeStylePreset`.
- storybook.md's camera table describes the side-scroller rig, not the shared three-quarter numbers.

## Alternatives considered

- **Keep TypeScript preset objects.** No schema for tools, harder for agents and the editor.
- **Bump to `version: 2` with a migration.** Migration machinery for data that exists nowhere else.
- **Per-preset camera numbers.** A Diorama/Storybook blend would swing the camera through the
  midpoint.

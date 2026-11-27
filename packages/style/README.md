# @toyart/style

The one shared "toy art" style system and its two presets, "diorama" (top-down toy world) and "storybook" (side-scrolling platformer).

Status: stub. No engine features yet; the placeholder export is `styleInfo`.

## Responsibilities

- Plain-data style definitions: lighting, material palette, outline and rim, post effects, animation feel, audio feel.
- The `diorama` and `storybook` presets plus helpers to mix and tweak presets per game or per level.
- Validation of style data so the editor can expose every knob with a range.

## Must NOT

- Create three.js objects, shaders or Web Audio nodes; `render`, `animation` and `audio` consume the data.
- Contain game-specific values; games override presets in their own data files.

## Dependencies

- `@toyart/core`

Spec: [`docs/art-style/`](../../docs/art-style/).

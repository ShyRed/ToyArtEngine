# @toyart/render

Turns ECS component data into pixels with the three.js WebGPURenderer (automatic WebGL2 fallback).

Status: stub. No engine features yet; the placeholder export is `renderInfo`.

## Responsibilities

- Renderer setup, resize handling and quality presets (`low` for mobile up to `high`).
- Cameras: free 3D, three-quarter top-down and side-scroller rigs.
- TSL node materials for the toon look, outlines and rim light, post effects, all driven by `@toyart/style` data.
- Render sync systems that derive `Object3D`s from components every frame.
- Floating-origin rendering: objects are placed relative to the current origin (float32-safe), shifted in one step on recenter.
- Paper-craft cutout renderable (flat card with edge thickness and outline).

## Must NOT

- Treat three.js objects as the source of truth; they are derived render state only.
- Run physics, gameplay or networking.
- Draw UI into the canvas (all UI is HTML/CSS, see `@toyart/ui`).

## Dependencies

- `@toyart/core`
- `@toyart/style`

npm: `three`.

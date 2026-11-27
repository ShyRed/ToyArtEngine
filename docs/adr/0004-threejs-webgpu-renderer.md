# 0004. three.js WebGPURenderer with TSL node materials

- Status: Accepted
- Date: 2026-11-27

## Context

The toy art look needs custom toon lighting, outlines/rim light, soft shadows and post effects
(tilt-shift, bloom, grain). We need a renderer that runs in Chromium, Firefox and Safari, works on
mobile, and lets us write shaders once.

## Decision

- Render with **three.js `WebGPURenderer`**, which falls back to WebGL2 automatically.
- Write all custom materials and post effects in **TSL** (three.js shading language node graphs) so the
  same code targets WGSL and GLSL.
- three.js objects are derived render state owned by `@toyart/render`; they are never the source of
  truth (see ADR 0005).

## Consequences

Positive:

- One shader codebase for WebGPU and WebGL2; future compute (particles, procedural textures) on WebGPU.
- Large ecosystem: glTF loader, KTX2/Basis, Meshopt/Draco decoders.

Negative:

- WebGPURenderer and TSL APIs still change between three.js releases; we pin an exact version and
  upgrade deliberately.
- Some community examples are WebGL-only (`ShaderMaterial`) and must be ported to TSL.

## Alternatives considered

- **three.js `WebGLRenderer` only.** Stable, but no WebGPU path and separate shader work later.
- **Raw WebGPU.** Maximum control, far too much code to write and read.
- **Babylon.js / PlayCanvas.** Capable, but heavier opinions (own scene/entity model) that clash with
  our data-first ECS, and a smaller pool of examples for agents.

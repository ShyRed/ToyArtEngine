# 0064. Screen-space SVG gizmos and a render View Override for the editor camera

- Status: Accepted
- Date: 2026-11-30

## Context

The editor needs move, rotate and scale gizmos with snapping and 2.5D axis locks (EDT-04), and a
fly/orbit camera with orthographic top and side views that works while Ticks are held (EDT-15).
three.js `TransformControls` is unproven with `WebGPURenderer`, needs direct Scene and camera
access, and would put three.js into the editor bundle. Render keeps three.js objects as derived
state behind a small facade (M01 §7). Camera Component fields may only be written inside Ticks
(M02 invariant P9), and camera projections are perspective only.

## Decision

- **Gizmos are SVG in the editor's Overlay layer**, positioned with render's projection
  (`projectPoint`) and dragged with a new world-space `screenRay`. The drag math is pure TS with
  tests. The editor imports no three.js module (layering test).
- **The editor camera is a render View Override** (`renderer.setViewOverride(view | null)`): a
  pose with perspective or orthographic projection that render draws, projects and picks through
  while set. No camera Entity, nothing to save, no Tick needed.
- Picking (`pick`, `pickRect`), the selection outline and editor hide/lock are further render
  seams; Gameplay may use picking too (REN-25).

## Consequences

Positive:

- The editor stays independent of three.js and of the render backend; gizmos look the same on
  WebGPU and WebGL2 and are testable without a GPU.
- Orthographic views arrive without changing the camera Component or its rigs.

Negative:

- SVG gizmos are not depth-tested against the scene (they always draw on top), which is the
  usual expectation for gizmos but differs from in-scene handles.
- Render gains editor-only API surface (documented as such, optional members).

## Alternatives considered

- **three.js `TransformControls`**: see Context.
- **Gizmo meshes on the `editor` mesh layer**: needs a way to create and drive three.js objects
  from the editor and per-backend hit testing.
- **A camera Entity with `rig: "free"`**: blocked by P9 while Ticks are held, leaks into saves
  without `editorOnly`, and has no orthographic projection.

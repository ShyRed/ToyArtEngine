# @toyart/render

Turns ECS Component data into pixels with the three.js `WebGPURenderer` (automatic WebGL2 fallback):
procedural toy meshes, the three-quarter camera rig, style-driven lighting and the toon material
(REN-01, 02, 04, 08, 10, 20, 26, 27). The binding API contract is
[docs/architecture/m01-runtime-api.md §7](../../docs/architecture/m01-runtime-api.md#7-toyartrender-ren-01-02-04-08-10-20-26-27).

Status: M01. Components `mesh`, `camera` and `light`, renderer bootstrap, render sync with
interpolation, three-quarter camera, key/hemisphere/ambient and capped local lights, toon material,
per-layer distance culling, debug draw and PNG capture.

## Responsibilities

- **Components** (three-free, registered in headless Games too so Level data validates): `mesh`
  (shape, size, palette color, material family, visual-only `offset`, shadows, layer), `camera`
  (follow target, zoom, yaw) and `light` (point or spot).
- **`createRenderPlugin`.** Headless: Components only. Browser: also the render Systems
  (`render.snapshot` in postTick, `render.style/sync/camera/lights/cull` in preRender, `render.draw`
  in render), and `start(world, container)`, which creates the canvas and loads three.js through the
  one dynamic `import("three/webgpu")` in `src/backend/load_backend.ts`.
- **`Renderer`** (`game.renderer`): active backend, canvas, per-Frame stats, `capture()` (PNG Blob)
  and `capturePixels()` at a fixed size (REN-27).
- **Render sync.** Object3Ds are derived state: created and removed through query hooks, written
  every Frame from Components (interpolated by `time.alpha`, relative to the Floating Origin), never
  read back. Only `render_sync.ts` writes `Object3D.position` (ADR 0015).
- **Pure, headless-testable helpers:** `toonParamsFromStyle`, `threeQuarterPose`,
  `keyLightDirection`, `selectNearestLights`, `isLayerVisible`, `qualitySettings`, `encodePng`.

## Must NOT

- Import three.js statically from `mod.ts` (engine's static import graph stays three-free; checked
  by `packages/engine/src/layering_test.ts`).
- Treat three.js objects as the source of truth, or write Component data from frame-phase Systems
  (camera spring and interpolation state live here).
- Run physics, gameplay or networking.
- Draw UI into the canvas (all UI is HTML/CSS in the Overlay, see `@toyart/ui`).
- Register Resources (render reads `time`, `style`, `floatingOrigin` and `debugDraw`).

## Later milestones

- Outlines and rim light (REN-09), shadows tuning (REN-11), post FX (REN-13), Paper Cutouts
  (REN-14), particles (REN-15), other camera rigs (REN-03, REN-05).

## Dependencies

- `@toyart/core`
- `@toyart/style`

npm: `three` (loaded only through the dynamic import).

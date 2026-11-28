# @toyart/render

Turns ECS Component data into pixels with the three.js `WebGPURenderer` (automatic WebGL2 fallback):
procedural toy meshes, Camera Rigs with blends and screen shake, style-driven lighting and the toon
material (REN-01, 02, 03, 04, 05, 06, 08, 10, 20, 26, 27). The binding API contracts are
[docs/architecture/m01-runtime-api.md §7](../../docs/architecture/m01-runtime-api.md#7-toyartrender-ren-01-02-04-08-10-20-26-27)
and, for the M02 cameras,
[docs/architecture/m02-runtime-api.md §8](../../docs/architecture/m02-runtime-api.md#8-toyartrender-camera-rigs-shake-blends-ren-03-ren-05-ren-06).

Status: M02. Components `mesh`, `camera` and `light`, renderer bootstrap, render sync with
interpolation, five Camera Rigs (three-quarter, side-scroller, follow, orbit, free) with camera
avoidance, blends, Trauma shake and Zoom Punch, key/hemisphere/ambient and capped local lights, toon
material, per-layer distance culling, debug draw and PNG capture.

## Responsibilities

- **Components** (three-free, registered in headless Games too so Level data validates): `mesh`
  (shape, size, palette color, material family, visual-only `offset`, shadows, layer), `camera`
  (follow target, rig, zoom, yaw, pitch, priority, collision, look input, trauma, zoom punch,
  bounds, rigSettings, blendSeconds) and `light` (point or spot).
- **`createRenderPlugin`.** Headless: Components only. Browser: also the render Systems
  (`render.snapshot` in postTick, `render.style/sync/camera/lights/cull` in preRender, `render.draw`
  in render), and `start(world, container)`, which creates the canvas and loads three.js through the
  one dynamic `import("three/webgpu")` in `src/backend/load_backend.ts`. The Perspective comes from
  the core `perspective` Resource; `cameraPhysics` is the injected physics seam (below).
- **`Renderer`** (`game.renderer`): active backend, canvas, per-Frame stats, `capture()` (PNG Blob),
  `capturePixels()` at a fixed size (REN-27), and `shakeScale` (accessibility: multiplies shake and
  zoom punch; 0 when `prefers-reduced-motion` is set when `createGame` runs).
- **Render sync.** Object3Ds are derived state: created and removed through query hooks, written
  every Frame from Components (interpolated by `time.alpha`, relative to the Floating Origin), never
  read back. Only `render_sync.ts` writes `Object3D.position` (ADR 0015).
- **Pure, headless-testable helpers:** `toonParamsFromStyle`, `threeQuarterPose`,
  `keyLightDirection`, `selectNearestLights`, `isLayerVisible`, `qualitySettings`, `encodePng`, and
  the camera helpers listed below.

## Cameras (M02)

`render.camera` picks the **used camera** with `selectActiveCamera` (active, highest `priority`,
then lowest id; ties at the top priority log TAE2003) and its rig with `resolveCameraRig`:

| `camera.rig`   | Behaviour                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto`         | `sideScroller` in the sideScroller Perspective, else `threeQuarter` (so M01 Games look unchanged).                                                               |
| `threeQuarter` | The M01 rig: `style.camera` pitch, FOV, distance × `zoom`, dead zone, look-ahead and spring; `yawDeg` and `pitchDeg` add to the style values.                    |
| `sideScroller` | 20° FOV, 30 m × `zoom` back along 4°, aimed 1.5 m above the framed ground (`stepSideScrollerFraming`), soft X spring, `bounds` clamp with a 0.5 s soft stop.     |
| `follow`       | Aim 0.5 m above the target on a spring, `rigSettings.distance` (6 m) × `zoom` at 20° + `pitchDeg` (clamped to the pitch limits), yaw `yawDeg`, camera avoidance. |
| `orbit`        | Like `follow` without the spring.                                                                                                                                |
| `free`         | At the camera's own `transform`, looking along `yawDeg`/`pitchDeg` (±89°); `engine.cameraControl` flies it.                                                      |

- **`rigSettings`** (REN-03) overrides distance, pitch limits and spring of follow/orbit (free reads
  only the pitch limits). `resolveFollowSettings` gives the effective values; engine's
  `engine.cameraControl` clamps pitch with the same function. An inverted pitch range (and inverted
  `bounds`) logs TAE2007 once per camera per change and falls back to the defaults.
- **Side-scroller framing** (REN-05) targets the ground height from `CameraPhysics.groundY`, not the
  target's height. While airborne the vertical framing does not move as long as the feet stay
  within the airborne window (2.5 m above, 1 m below the framed ground); outside it, or after 1 s of
  falling (fall look-down −2 m over 0.4 s), it follows (ADR 0032).
- **Camera avoidance:** follow/orbit cast a 0.2 m sphere from the aim to the camera through
  `CameraPhysics.castSphere` (only `cameraBlockingLayers`, the followed Entity ignored); the camera
  pulls in at once and recovers at 4 m/s, never closer than 0.6 m.
- **Blends** (REN-06): when the used camera changes while the previous one is alive, or its rig
  changes, the view blends over the new camera's `blendSeconds` (0.5 s) with `blendPose`
  (easeInOutSine); it snaps after a despawn (Level load) or with `blendSeconds: 0`.
- **Trauma and Zoom Punch** (REN-06): gameplay adds to `camera.trauma` / `camera.zoomPunch` in Tick
  phases, `engine.cameraControl` decays them. Render shakes position and look-at point by
  `traumaShake` (trauma² × 0.15 m, roll trauma² × 3°, 18 Hz seeded value noise) and narrows the FOV
  by `zoomPunchFovScale` (−15 % at a full punch), both × `renderer.shakeScale`.
- **`CameraPhysics`** is what render needs from physics (`castSphere`, `grounded`, `groundY`).
  Engine injects a late-bound implementation; render never imports physics. Without it, avoidance
  is off and side-scroller framing treats the target as grounded at `target.y`.
- **`activeCameraYawDeg(world)`** is the World yaw of the used camera (engine's `engine.playerIntent`
  turns it into `characterIntent.moveYawDeg`, so camera-relative movement replays exactly).

Rig state (springs, framing, avoidance distance, blends, shake noise) is derived render state in
`src/backend/rigs/` and `src/backend/camera_rig.ts`; yaw, pitch, zoom, trauma and zoom punch are
Component data written only in Tick phases (invariant P9, ADR 0032). Review rule for
`src/backend/rigs/`: a rig reads Component data and never writes it.

## Must NOT

- Import three.js statically from `mod.ts` (engine's static import graph stays three-free; checked
  by `packages/engine/src/layering_test.ts`).
- Import `@toyart/physics` (physics data arrives only through the injected `CameraPhysics`).
- Treat three.js objects as the source of truth, or write Component data from frame-phase Systems
  (camera rig, spring and interpolation state live here).
- Run physics, gameplay or networking.
- Draw UI into the canvas (all UI is HTML/CSS in the Overlay, see `@toyart/ui`).
- Register Resources (render reads `time`, `style`, `perspective`, `floatingOrigin` and
  `debugDraw`).

## Later milestones

- Side-scroller numbers move into `CameraStyle` with the Storybook preset (M03); Outlines and rim
  light (REN-09), shadows tuning (REN-11), post FX (REN-13), Paper Cutouts (REN-14), particles
  (REN-15).

## Dependencies

- `@toyart/core`
- `@toyart/style`

npm: `three` (loaded only through the dynamic import).

# @toyart/render

Turns ECS Component data into pixels with the three.js `WebGPURenderer` (automatic WebGL2 fallback):
procedural toy meshes, Camera Rigs with blends and screen shake, the toy uber-material with
procedural detail, outlines, shadows, sky and fog, the post pipeline, Quality Presets, Paper
Cutouts and particles (REN-01 to 06, 08 to 15, 20 to 23, 26, 27; STY-08; PROC-12). The binding API
contracts are
[docs/architecture/m01-runtime-api.md §7](../../docs/architecture/m01-runtime-api.md#7-toyartrender-ren-01-02-04-08-10-20-26-27),
for the M02 cameras
[docs/architecture/m02-runtime-api.md §8](../../docs/architecture/m02-runtime-api.md#8-toyartrender-camera-rigs-shake-blends-ren-03-ren-05-ren-06),
for everything M03 added §6–§9 and §11 of
[docs/architecture/m03-runtime-api.md](../../docs/architecture/m03-runtime-api.md), and for the M04
models, loaders and skinning §12 of
[docs/architecture/m04-runtime-api.md](../../docs/architecture/m04-runtime-api.md#12-render-additions-ren-28-ast-03-ast-04-ast-13).

Status: M03. Components `mesh`, `camera`, `light`, `readability`, `paperCutout`, `parallaxLayer`,
`particleEmitter` and `feltTufts`, renderer bootstrap, render sync with interpolation and the Feel
Pose, five Camera Rigs, the toy uber-material for 13 Material Families, inverted-hull outlines and the
`high` edge pass, directional and blob shadows, sky and fog, one post graph per Quality Preset,
runtime Quality switches, analytic GPU particles, render counters with a recompile guard, debug
draw and deterministic capture. M04 adds the `model` Component for imported glTF, the `mesh` and
`texture` Asset loaders, skinned and morph meshes with skinned hulls, the pose sampler
(`render.skinning`) and the checker toy block Placeholder (REN-28, AST-03, AST-04, AST-13). M21
adds the `ultra` Quality, SMAA, the render clock, environment light, light shafts, cascaded and
PCSS shadows, shaped contact shadows, the Pipeline Warm-up, Texture Bakes, Grass Fields, Impostors
and the Toy Figure draw (REN-33 to REN-41; [below](#visual-fidelity-m21)). M24 adds the per-pass
draw report and the renderer's Work Queues ([below](#per-pass-draw-report-and-work-queues-m24)).
M23 batches Impostor owners in Owner Batches again, culls small casters from the far shadow
cascade, culls decor per Decor Cell on the CPU and shares one per-Frame bake budget between
Texture Bakes and Impostor bakes ([below](#performance-hardening-m23)).

## Responsibilities

- **Components** (three-free, registered in headless Games too so Level data validates): `mesh`
  (shape, size, palette color, material family, visual-only `offset`, shadows, layer), `camera`
  (follow target, rig, zoom, yaw, pitch, priority, collision, look input, trauma, zoom punch,
  bounds, rigSettings, blendSeconds) and `light` (point or spot).
- **`createRenderPlugin`.** Headless: Components only. Browser: also the render Systems
  (`render.snapshot` in postTick, `render.style/sync/camera/lights/cull` in preRender, `render.draw`
  in render), and `start(world, container)`, which creates the canvas and loads three.js through the
  one dynamic `import("three/webgpu")` in `src/backend/load_backend.ts`. The Perspective comes from
  the core `perspective` Resource; `cameraPhysics` is the injected physics seam (below). The
  backend module itself (`src/backend/browser_render_backend.ts`: scene parts, post pipeline, editor
  seams) is a lazy chunk too, fetched while the renderer initialises (M08 §22.6).
- **`Renderer`** (`game.renderer`): active backend, canvas, per-Frame stats, `capture()` (PNG Blob),
  `capturePixels()` at a fixed size (REN-27), `shakeScale` (accessibility: multiplies shake and
  zoom punch; 0 when `prefers-reduced-motion` is set when `createGame` runs) and `resolutionScale`
  (M16: 0.5–1 in steps of 0.05, other values snapped and clamped, default 1; multiplies the capped
  device pixel ratio and applies on the next Frame without re-creating the renderer; the settings
  applier sets it from `graphics.resolutionScale`).
- **Render sync.** Object3Ds are derived state: created and removed through query hooks, written
  every Frame from Components (interpolated by `time.alpha`, relative to the Floating Origin), never
  read back. Only `render_sync.ts` writes `Object3D.position` (ADR 0015).
- **Pure, headless-testable helpers:** `toonParamsFromStyle`, `threeQuarterPose`,
  `keyLightDirection`, `selectNearestLights`, `isLayerVisible`, `qualitySettings`, `materialKey`,
  `encodePng`, and the camera helpers listed below. The used camera is read with
  `selectUsedCamera` and `usedCameraYawDeg` (the deprecated M02 names `selectActiveCamera` and
  `activeCameraYawDeg` were removed in M04).

## Models, loaders and skinning (M04)

- **`model`** (visual): `{ asset, texture?, family?, color?, offset, castShadow, receiveShadow, layer }`
  draws an imported glTF by Asset ID (`mesh` keeps its procedural shapes). One
  `SkeletonUtils.clone` per Entity; imported materials become toy materials keyed by the importer's
  family and Palette Slot (manifest `meta.materials`), plus an optional base-color map (material
  kind `solidTextured`).
- **Loaders.** `registerRenderAssetLoaders(assets, renderer)` registers the `mesh` loader
  (`GLTFLoader` with `MeshoptDecoder` and three's glTF-only Draco decoder through
  `setDecoderPath(DRACO_GLTF_CONFIG)`) and the `texture` loader (`KTX2Loader` with
  `detectSupport` after renderer init, PNG, JPG, WebP; color space from the manifest). KTX2 runs the
  engine's own Basis transcoder build from `vendor/basis/`, which generates no code at run time, so
  it works under the Game server's Content-Security-Policy (ADR 0067; rebuild with
  `deno task basis:build`). All addons load
  through the one dynamic import in `src/backend/assets/load_gltf_addons.ts`, on the first acquire;
  none is in the entry chunk. The mesh loader de-interleaves quantized morph attributes once per
  Asset (three's WebGPU morph path ignores interleaved ones) and adds `outlineNormal` and
  `toyBindPosition`.
- **`toyBindPosition`.** The bind-pose position in meters, computed through the skin at the rest
  pose and mapped into the model's unit box, so detail patterns and gradients do not swim on skinned
  or quantized meshes.
- **Skinned hulls.** Outline hulls of skinned meshes are `SkinnedMesh`es bound to the same skeleton
  and morph arrays, offset along the skinned smooth normal (0 gaps at a 90° head turn and full
  squash, `skinned_hull_gpu_test.ts`).
- **Pose sampling.** `render.skinning` (preRender, after `render.sync`) samples the GLB's tracks
  for the Animator Pose's Pose Rows with an engine-owned, allocation-free sampler (LINEAR and STEP),
  blends override and additive layers with bone masks, writes morph weights to every primitive and
  interpolates row times by the Frame alpha. A stepped Entity (Stop-motion Stepping) shows its rows
  and Feel Pose without interpolation; its `transform` keeps interpolating unless
  `animator.holdTransform` is set. No `AnimationMixer` (ADR 0047).
- **Placeholders.** A `model` whose Asset is unknown or failed draws the checker toy block (0.25 m
  checker of `cream` and `hazard`) at the manifest bounds (a 0.6 m cube when unknown) and logs
  TAE7004 once per Entity with the Asset ID, the Entity and its Stable ID; while the Asset is loading
  only the blob shadow is drawn. When the Asset arrives (an import, a hot reload) the slot swaps to
  the model. `renderer.models` / `renderInfo().models` count skinned, loading and placeholder slots.

## Style, materials and Quality Presets (M03)

- **Style is uniforms.** `render.style` interpolates the Style Vector (`previousVector` → `vector` by
  the Frame alpha) and writes each channel it uses to one shared TSL uniform (`STYLE_BINDINGS`); no
  style value ever enters a node factory as a JS number. A style change therefore never builds a
  node, a program or a pipeline (ADR 0033, ADR 0035).
- **One toy uber-material.** Every Material Family renders through `ToyMaterial` (standard node
  material + toy lighting model: wrap, toon bands blended by `toonMix`, toon specular, sheen and
  clearcoat terms, rim, shadow tint and the colored-shadow floor). Each family has one Detail Recipe
  (`DETAIL_RECIPE_VERSIONS`); materials are cached by `materialKey`
  (`family | colorRef | roleClass | parallaxLayer | rimScale`), never by a color value (ADR 0034).
  `styleOverride` (from `@toyart/style`) changes family, tint, rim or outline per Entity.
- **Outlines.** Clip-space inverted hulls on the Readability Roles `character`, `player`,
  `interactive`, `collectible`, `hazard` on every Quality Preset (width in px at 1080 p, 1 px floor,
  colored, faded by the `outline.targets` weights, never hidden by style); `low` keeps hulls only for
  player, collectible and hazard. A depth + normal edge pass for environment ink exists on `high`
  (ADR 0036).
- **Shadows and lights.** One texel-snapped directional shadow map (PCF, toon-banded through the
  lighting model), instanced blob shadows on every Quality Preset, and a fixed light pool per Quality
  Preset (points 1/4/8, spots 0/1/2) so spawning a `light` never rebuilds a material.
- **Sky, fog, Parallax Layers.** One `scene.backgroundNode` (world and screen gradients, sun disc,
  Tick-time clouds) and one fog node, both created once per renderer. `parallaxLayer` (L0–L5) tints
  Entities toward the horizon by `style.parallax`.
- **Post graph per Quality Preset:** scene pass (MRT color, normal, emissive, shadow floor) → GTAO →
  edge ink (`high`) → tilt-shift and stage DoF → bloom (emissive only) → Neutral tone mapping → FXAA →
  grade (OKLab) → vignette → grain → L floor 0.22. Preset-disabled effects are weighted to 0;
  Quality-dropped effects are absent.
- **Quality Presets.** `qualitySettings(level)` is the pure table; `renderer.setQuality(level)`
  switches at the next Frame boundary, pre-compiles through the new scene pass and renders once off
  screen before it shows; `autoQuality` turns on Adaptive Quality (since M18, see below; M03 stepped
  down when Frames averaged over 20 ms for 3 s).
  `renderer.effects` reports the graph actually built (`ao`, `edgePass`, `bloom`, `dof`,
  `antialias`, `outline`, `hullRoles`, `shadowMapSize`).
- **Paper Cutouts and particles.** `paperCutout` extrudes a vector polygon or a `cutoutOutline`
  Generator shape with edge thickness, a lighter edge band and a 1 px hull. Particles are analytic
  GPU particles: `emitParticles` / the `particleBurst` event and `particleEmitter` Components write
  Tick-stamped spawn records that the vertex stage evaluates from Tick time (`PARTICLE_PRESETS`,
  storybook.md's table; ADR 0041). `feltTufts` scatters felt grass tufts by Quality Preset.
- **Counters and guard.** `renderer.stats` adds `programs`, cumulative `nodeBuilds` and
  `pipelinesCreated`; the recompile guard logs TAE2013 when an existing render object is node-built
  again outside a Quality switch, a resize or a capture.
- **Capture.** `capturePixels({ width, height, deterministic, debug })` renders the same pipeline the
  player sees through a capture target of its own size; `deterministic` builds the model slots whose
  asset became ready, waits for the Texture Bakes, snaps rig state and warms up first (once per
  pipeline and size while nothing is built), so QA-04 captures are byte-identical (ADR 0037). Debug draw is left out unless `debug: true`.
  `frameTimes()` and `screenRect(entity, w, h)` serve the fps probe and the pixel probes;
  `prewarm()` compiles a freshly loaded Level before its first visible Frame.

## Cameras (M02)

`render.camera` picks the **used camera** with `selectUsedCamera` (active, highest `priority`,
then lowest id; ties at the top priority log TAE2003) and its rig with `resolveCameraRig`:

| `camera.rig`   | Behaviour                                                                                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auto`         | `sideScroller` in the sideScroller Perspective, else `threeQuarter` (so M01 Games look unchanged).                                                                                                       |
| `threeQuarter` | The M01 rig: `style.camera` pitch, FOV, distance × `zoom`, dead zone, look-ahead and spring; `yawDeg` and `pitchDeg` add to the style values.                                                            |
| `sideScroller` | `style.camera.sideScroller` (both presets: 20° FOV, 30 m × `zoom` back along 4°), aimed 1.5 m above the framed ground (`stepSideScrollerFraming`), soft X spring, `bounds` clamp with a 0.5 s soft stop. |
| `follow`       | Aim 0.5 m above the target on a spring, `rigSettings.distance` (6 m) × `zoom` at 20° + `pitchDeg` (clamped to the pitch limits), yaw `yawDeg`, camera avoidance.                                         |
| `orbit`        | Like `follow` without the spring.                                                                                                                                                                        |
| `free`         | At the camera's own `transform`, looking along `yawDeg`/`pitchDeg` (±89°); `engine.cameraControl` flies it.                                                                                              |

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
- **`usedCameraYawDeg(world)`** is the World yaw of the used camera (engine's `engine.playerIntent`
  turns it into `characterIntent.moveYawDeg`, so camera-relative movement replays exactly).

Rig state (springs, framing, avoidance distance, blends, shake noise) is derived render state in
`src/backend/rigs/` and `src/backend/camera_rig.ts`; yaw, pitch, zoom, trauma and zoom punch are
Component data written only in Tick phases (invariant P9, ADR 0032). Review rule for
`src/backend/rigs/`: a rig reads Component data and never writes it.

## Editor seams (M08)

Small, optional `Renderer` members the editor uses (contract `docs/architecture/m08-runtime-api.md`
§6.1, §6.3, §8.1, §14.3, §15.3); gameplay may use the picking ones too (click-to-move). All of it is
derived render state: nothing is written to Components and nothing is saved.

- **Picking** (REN-25): `pick(x, y, options)` is CPU ray picking with three's `Raycaster` on the
  derived meshes, glTF models and Paper Cutouts of the last drawn Frame (bounding spheres, then
  triangles; a child mesh maps to its Entity; hulls, the selection outline, debug lines and
  editor-hidden or editor-locked Entities are never hit). `pickRect(rect)` returns the Entities whose
  projected bounds touch a CSS-px rectangle, nearest first; `screenRay(x, y, out)` writes the
  World-space ray through a canvas point (allocation-free). `PickOptions` limit to mesh layers or
  skip Entities. Budget ≤ 2 ms for 500 Entities (`src/picking/pick_bench.ts`).
- **View Override** (`setViewOverride(view)`, `currentView()`): draws through an editor camera pose
  instead of the used camera, perspective or a real `OrthographicCamera` (its own post pipeline;
  DoF off). While set, the `editor` mesh layer is drawn and layer distances are measured from it.
  `currentView()` is the view of the last drawn Frame, the game camera's included.
- **Selection outline** (`setSelectionOutline(entities)`): a screen-constant 2 px outline in the
  editor accent `#FFB020` for meshes, models and Paper Cutouts, independent of Style outlines and
  Quality; `capture({ editor: false })` leaves it out.
- **Editor hide and lock** (`setEditorHidden`, `setEditorLocked`): hidden Entities are neither drawn
  nor pickable; locked ones are drawn but not pickable (side-scroller layer tools).
- **Thumbnails** (`thumbnail({ mesh } | { prefab }, size = 96)`): a PNG data URL of a mesh Asset or
  a Prefab rendered alone in a three-quarter view with the active Style; one at a time.

## Generated content (M11)

Recipes and Kit Grids drawn as derived render state (contract `docs/architecture/m11-runtime-api.md`
§11, ADR 0078; code in `src/backend/generated/`). Nothing is written to Components or saved.

- **Trackers.** Each `transform + recipe` Entity runs one `{ kind: "recipe" }` job in the Generation
  Pool (group `entity:<id>`); a change of the Component, of a Recipe in its closure or of its avoid
  shapes cancels the group and resubmits after `REGENERATE_DEBOUNCE_MS` (100 ms). Each
  `transform + kitGrid` Entity is auto-tiled on the main thread; every distinct
  `(kit, piece, sides, opening, variant)` mesh is generated once (`kitPiece` job) and shared.
  Render reaches the pool only through `generationPoolOf(world).get()`, called when the first job is
  submitted, so a Level without `recipe` and `kitGrid` Components creates no worker.
- **Draws.** A mesh with two or more instances becomes one `InstancedMesh` per (mesh key, part,
  owner) with the family's `generatedInstanced` toy material: vertex colors, wind sway from
  `toyart_tickTime` (`WIND_DEFAULTS`, CPU reference `generatedSway`), an OKLab instance tint and a
  distance fade between 0.8 × and 1 × the decor cull distance (Kit Grids never fade). A mesh with
  one instance joins its 64 m Chunk's Static Batch, merged by a `{ kind: "merge" }` job into one
  draw per (Chunk, Material Family) with the `generated` material.
- **Colors.** Meshes carry Palette Slots; vertex colors are the slot's OKLab with lightness × shade,
  resolved against the Frame's Palette Vector. A palette change recolors, never regenerates.
- **Density.** Scatter instances are sorted by rank; Quality's `decorDensity` (0.25 / 0.6 / 1)
  sets `count` only. Felt tufts keep `scatterDensity`.
- **Budget and stats.** Results are applied under `GENERATION_APPLY_BUDGET_MS` (4 ms) per Frame,
  colors (and each part's bounding sphere) in slices of `GENERATION_APPLY_VERTICES` (16 384), then
  the instanced draws one per slice, staged in the scene at instance count 0 (they draw nothing,
  but their first-draw work happens while the rest is built) until the owner's swap. `renderer.stats.generated` and the browser
  Resource `generatedContent` (`whenIdle()`, `stats()`) report batches, instances, visible
  instances, Static Batches, pending and applied jobs.
- **Avoid shapes** (`recipe.avoid = "auto"`): circles for `collider` and `spawnPoint` Entities, rects
  for path, floor and line Kit Grid cells, read by Component name (render imports neither physics
  nor world). The ground under the Recipe (a box whose top is at the Recipe's height) and the
  engine's Kit Grid collider Entities are skipped.
- **No compiles while generating.** Instanced draws carry 7 attributes (no `uv`, no
  `outlineNormal`), so with the instance matrix they fit three.js's 8 vertex buffers and every
  batch shares its family's program instead of compiling one per instance count. A Level prewarm
  with `recipe` or `kitGrid` Entities adds one invisible warm-up draw per Material Family and
  variant (`generated_warm_up.ts`), so those programs compile before the Level is ready.
  `whenIdle()` waits for one `render.sync` after it was called, so a change made just before it
  counts.

## Must NOT

- Import three.js statically from `mod.ts` (engine's static import graph stays three-free; checked
  by `packages/engine/src/layering_test.ts`).
- Import `@toyart/physics` or `@toyart/world` (physics data arrives only through the injected
  `CameraPhysics`; avoid shapes read their Components by name).
- Treat three.js objects as the source of truth, or write Component data from frame-phase Systems
  (camera rig, spring and interpolation state live here).
- Run physics, gameplay or networking.
- Draw UI into the canvas (all UI is HTML/CSS in the Overlay, see `@toyart/ui`).
- Register Resources other than `generatedContent` (browser Games, M11); render reads `time`,
  `style`, `perspective`, `floatingOrigin`, `debugDraw`, `generators`, `recipes`,
  `generationPool` and (M21) the engine-registered `toyFigureModels`.

## Open Worlds: origin shift, periodic shading, water and LOD (M13)

- **Floating Origin.** In the first Frame that sees a new `floatingOrigin.version`, every render
  object keeps its World Position: meshes, skinned meshes, instanced and static batches, world-space
  particles and trails, decals, lights and the shadow camera, water, debug draw and the editor's
  gizmos and grid (REN-07).
- **Periodic shading** (PROC-18). Procedural patterns that sample world-like positions use the TSL
  helpers `periodicNoise`, `periodicFractalNoise` and `periodicPhase`
  (`src/backend/materials/periodic.ts`), periodic in x and z with `FLOATING_ORIGIN_TILE_M`
  (1024 m), so a Recenter never moves them; `large_coordinate_shading_test.ts` fails on raw
  `positionWorld` outside its allowlist.
- **Water** (`water` Component, REN-17): flat color bands by depth, foam lines, gentle periodic
  waves, toon rim, a sky Fresnel reflection on `high`; drawn after opaque geometry, no shadows.
  Since M23 a grid of more than 64 cells per side draws as frustum-culled patches.
  Colors and numbers: [docs/art-style/principles.md](../../docs/art-style/principles.md#101-water).
- **Mesh LOD** (REN-19): imported `<name>_LOD1` / `<name>_LOD2` nodes are picked by projected size
  (`LOD_SCREEN_FRACTIONS`, 10 % hysteresis, scaled by the Quality Preset's draw distance).
  **Chunk LOD** (WLD-10): render Chunks two or more from the ring centre use `lod = 1` and half the
  decor density; low-detail Chunks draw one static terrain mesh.

## Group Camera (M20)

Contract: [docs/architecture/m20-runtime-api.md §8](../../docs/architecture/m20-runtime-api.md#8-the-group-camera-ren-32),
decision: [ADR 0101](../../docs/adr/0101-group-camera-frames-players-from-tick-state.md).

- **Components.** `groupCamera` on the camera Entity (`minDistance`, `maxDistance` (0 = the rig's
  distance × zoom × 1.8), `margin`, `keepInFrame`, `catchUpSeconds`, `progress`) and
  `groupCameraTarget` on companions (`weight`). It applies with the `threeQuarter` and
  `sideScroller` rigs; with `follow`, `orbit` or `free` it is ignored with TAE2016 once per camera.
- **`frameGroup(targets, view, settings, out)`** (pure, three-free, allocation-free once `out` is
  sized; `createGroupFraming()` makes `out`): the weighted centre, the smallest distance that fits
  every target inside `frameHalfExtents` (margin applied, depth included), clamped to
  `[max(minDistance, baseDistance), maxDistance]`; one target gives `baseDistance` exactly. Past
  `maxDistance` it frames the **anchor subset** (the largest subset that fits; ties farthest along
  `progress`, then the lowest slot) and `inFrame` marks who is outside. Up to
  `GROUP_FRAMING_EXHAUSTIVE_TARGETS` (10) targets every subset is tried, beyond that a greedy pass
  drops the most demanding target.
- **`groupFraming` Resource** (`{ tick, centre, distance, atLimit }`, registered headless and in the
  browser): the latest Tick framing the engine's co-op glue publishes with `publishGroupFraming`;
  `tick` null means none.
- **Render** (`src/backend/rigs/group_follow.ts`): targets are every Entity with `playerInput`
  (read by name; render never imports engine) and `transform`, plus `groupCameraTarget` Entities,
  at their drawn positions. The goal is the published Tick framing, else `frameGroup` over the
  drawn positions; the centre is damped with `centreLambda` (6), the distance with `pullOutLambda`
  (4) while growing and `pushInLambda` (1.5) while shrinking. The smoothed centre becomes the
  rig's followed point and the smoothed distance its distance (`RigFrame.groupDistance`). Numbers:
  `GROUP_CAMERA_DEFAULTS`.

## Decals (M16)

The `decal` Component (registered by the render Plugin, `persist: false`, not replicated) projects
a texture along its Entity's local −Y inside a box of `size`. A small eager hook
(`backend/decal_hook.ts`) watches decal Entities and, on the first one, loads the renderer, its
material and its geometry builder by `import()`; scenes without decals never download them.

- Each decal builds once a mesh clipped to the static and terrain meshes its box overlaps, drawn
  with the toon `paper` material for its `color`: alpha-tested, polygon offset, after opaque.
- `DECAL_LIMITS` per Quality (32/64/128): over the limit the oldest decal fades out at once;
  `lifetimeS` > 0 fades over `fadeOutS`, then the renderer despawns the Entity.
- A texture that fails to load logs TAE2017 once and draws nothing.
- Spawn one from gameplay with `spawnDecal` from `@toyart/engine/kit`
  ([docs/gameplay-kit.md](../../docs/gameplay-kit.md#decals)).

## Adaptivity, device loss, Animation LOD, accessibility and flashes (M18)

Contract: [docs/architecture/m18-runtime-api.md](../../docs/architecture/m18-runtime-api.md) §5.3,
§8–§11, §13; guides [docs/performance.md](../../docs/performance.md) and
[docs/mobile.md](../../docs/mobile.md). None of these changes a Style Vector value.

- **Dynamic Resolution and Adaptive Quality.** `renderer.dynamicResolution` (`enabled`, `scale`,
  `ceiling`; `DYNAMIC_RESOLUTION_MIN` 0.5, `DYNAMIC_RESOLUTION_STEP` 0.1) scales the pixel ratio
  between 0.5 and `resolutionScale` to hold `1000 / targetFps` (at most one change per 2 s, no
  rebuild). With `autoQuality`, Adaptive Quality steps down one level (TAE2014) only when the scale
  sits at its floor and Frames stay over 1.25 × the budget for 3 s, and up once per Game (TAE2020,
  info) when GPU time shows headroom for 10 s (ADR 0119). `renderer.stats` adds `gpuMs` (WebGPU
  timestamp queries, else null) and `scale`.
- **Device Loss Recovery.** WebGPU `device.lost` or `webglcontextlost` emits `renderDeviceLost`
  (`RenderDeviceLost`) and sets `renderer.recovering`; a lazy chunk creates a new backend of the
  same kind, re-runs the Quality warm-up and rebuilds every render object from Components and the
  Assets' CPU data, then emits `renderDeviceRestored { ms }`. `renderer.deviceLosses` counts
  losses; more than 3 in 60 s is TAE2019, a failed rebuild TAE2018 (ADR 0118).
- **Animation LOD and far characters.** `renderer.animationLod` (`enabled`, `nearM` 20, `midM` 50,
  × the Quality's `animationLodScale`): `render.skinning` samples skinned models every Frame below
  `nearM`, every 2nd below `midM`, every 4th beyond and not at all off screen; Entities with
  `playerInput`, Group Camera targets and `player` roles always every Frame
  (`renderer.models.skinnedSampled`). The hull outlines of other skinned models hide beyond 40 m
  and show again within 36 m (both × the Quality's draw distance scale).
- **Quality-aware assets.** `QualitySettings` gains `textureMipSkip` (`low` drops the top mip of
  KTX2 textures of 512 px and more at load), `meshLodBias` (`low` one level coarser in
  `selectLodLevel` and generated meshes), `animationLodScale` and `openWorldRings`.
- **Accessibility knobs.** `renderer.accessibility` (`RenderAccessibility`): `tiltShiftScale`,
  `cameraLagScale` (follow springs and the Group Camera), `outlineScale` and
  `outlineOpacityFloor` (gameplay-role hulls; Paper Cutout hulls excluded), `flashIntensityScale`
  and `bloomScale`. All are uniforms or CPU values; the engine's settings appliers write them.
- **Screen Flashes.** `renderer.flash({ color, intensity, durationS })` is the one full-screen
  flash; the Flash Limiter refuses a 4th onset within 1 s (`false`,
  `FLASH_LIMIT_PER_SECOND` 3), and a Luminance Guard at the end of every post graph damps any other
  full-screen brightness onset beyond that rate. `renderer.flashStats` counts both (ADR 0123).
- `renderer.engineSeams` (`RendererEngineSeams`) is the engine's internal seam (target fps,
  profiler, simulated device loss, recovery failures); Games never call it.

## Visual fidelity (M21)

Contract: [docs/architecture/m21-runtime-api.md](../../docs/architecture/m21-runtime-api.md)
§3, §5–§9, §11.2, §12, §13, §15.2 and §16; guide
[docs/procedural-art.md](../../docs/procedural-art.md); ADRs 0124, 0126, 0127 and 0129. Every new
pass varies by uniforms, textures and instance counts only (invariant I2): only a Quality switch or
a Level load (inside the warm-up) builds a pipeline. Everything below lives under `src/backend/`
(the lazy backend chunk); `mod.ts` adds only Components, types, constants and pure helpers.

- **`ultra` Quality.** `QualityLevel` gains `"ultra"` (last in `QUALITY_LEVELS`; the engine picks
  only from `AUTO_QUALITY_LEVELS`). `QualitySettings` gains `environmentMapSize`,
  `environmentReflections`, `lightShafts`, `godRayResolution`, `shadowCascades`, `shadowFilter`,
  `contactShadows`, `aoResolution`, `textureBakeSize`, `textureBakeGpuBytes`, `grassBlades`,
  `grassBladeRangeM`, `impostorDistanceM`, `impostorViewSize`, `figureDetail`, `figureTriangles`
  and `pipelineBudget` (M23 adds `shadowFarCasterTexels`) (values: `docs/art-style/style-system.md`, Quality presets). `antialias`
  is `AntialiasMethod` (`fxaa | smaa | msaa4`): SMAA (`SMAANode`) replaces the FXAA downgrade
  wherever the scene pass cannot multisample; `renderer.effects.antialias` reports the result.
- **`renderer.time`** (`RenderTime`: `nowS`, `frozen`, `freeze(atS)`, `unfreeze()`): the one
  render clock every shader time input reads (wind, grass, clouds, water, grain, motes, particle
  phase, emissive pulses). `render_time_scan_test.ts` fails on another time source in the backend.
- **`renderer.environment`** (`RenderEnvironment`: `weight`, `mapSize`, `probe`, `stats`,
  `invalidate()`): a sky-only cube of the resolved style PMREM'd into one persistent target when
  the light moves more than `ENVIRONMENT_CHANGE_DELTA_E` (at most every
  `ENVIRONMENT_MIN_INTERVAL_S`), and a CPU L2 SH probe every Frame, both read by the toy lighting
  model's indirect term (`lighting.environment.intensity` / `.reflection`; TAE2021).
- **Light shafts.** `fog.skyAmount` haze in the sky node; the god-ray post stage on `high`/`ultra`;
  Component `shaftCard` (`ShaftCard`: `size`, `strength`, `alignToLight`, `seed`) drawn as one
  instanced additive mesh on `low`/`medium`; `shaftMotes` particles through the particle system.
- **Shadows.** `shadowMode(quality, rig, backend)` picks 0 maps, one fitted map or two cascades
  (a `CSMShadowNode` subclass for the follow, orbit, free and Open World rigs) and PCF or PCSS.
  Component `contactShadow` (`ContactShadow`: `shape`, `scale`, `ao`, `aoStrength`) shapes the
  instanced blob shadows (disc, capsule, oval; squash with the body) and adds contact-AO patches
  under static props in the same draw; a screen-space contact shadow stage runs at `ultra`.
- **Pipeline Warm-up.** `renderer.prewarm()` sets the shadow mode, regenerates the environment,
  compiles the scene pass, renders `WARM_UP_FRAMES` (3) hidden Frames with culling off and one
  Frame to the canvas, then waits for the GPU to finish them (WebGPU), so the pipelines those
  Frames created compile before play. From a Level change until then `render.draw` keeps the
  last Frame.
  `renderer.stats.pipelines` and `pipelinesSinceWarmUp` count live and late pipelines; above
  `pipelineBudget` after warm-up is TAE2023.
- **Texture Bakes** (`renderer.bakes`, `TextureBakes`: `stats`, `whenIdle()`, `whenCached()`):
  cache hits upload before the first playable Frame (the Level warm-up awaits `whenCached()`);
  misses render after it under the per-Frame bake budget shared with Impostor bakes (M23), and
  swap in by value; `whenIdle()`
  renders the rest at once (deterministic captures wait for it). One fixed TSL
  graph per Bake Recipe renders a mipmapped RGBA8 `DataTexture` of `textureBakeSize`, cached in the
  World's session Generation Cache (`sessionGenerationCacheOf`; `?nocache=1` and
  `game.generation.cache = false` bypass it); a family whose bake strengths are 0 bakes nothing;
  identical specs share one texture; a Level over
  `textureBakeGpuBytes` halves its largest bakes (TAE2024); a failed bake keeps the neutral one
  (TAE2022). Every toy material samples exactly one bake (triplanar in metres) and, in the
  `generated` kind, the `toyDetail` vertex attribute (Mesh Detail AO, curvature, wear).
- **Grass Fields** (`renderer.grass`, `RenderGrass`, `GrassStats`): Components `grassField`
  (`GrassField`) and `grassBender` (`GrassBender`); blades built in the vertex stage per
  `GRASS_TILE_M` tile from a tile records texture, cards beyond the blade range, the
  `GRASS_MAX_BENDERS` nearest benders in a fixed uniform array (`grassBendOffset` is the pure
  reference). Open World Chunks get implicit fields from the terrain's `grass` weight, drawn with
  two-segment blades (M23). Since M23 tiles outside the view frustum are planned but not drawn.
  An invalid
  density grid is TAE2025. The density helpers are re-exported from `@toyart/procgen`.
- **Impostors** (`renderer.impostors`, `RenderImpostors`, `ImpostorStats`): Entities whose Recipe
  sets `impostor: true` never join a Static Batch; since M23 they draw in Owner Batches (below).
  Each species gets an 8 × 8 hemi-octahedral atlas (from the Generation Cache, or baked on the
  GPU after the species first draws and then stored; re-baked when the key light turns more than
  15°) and its owners switch to the species' instanced card draw (one per species since M23)
  beyond `impostorDistanceM`, card and mesh dithered complementarily over `IMPOSTOR_FADE_M`.
- **Toy Figures.** The engine fills the Resource `toyFigureModels` (`ToyFigureModelSource`,
  `TOY_FIGURE_MODELS_RESOURCE`); a model slot whose asset is `mesh.toy-figure`
  (`TOY_FIGURE_MESH_ASSET`) draws it as a `SkinnedMesh` with skinned hulls and a Face Decal on a
  curved head grid, its expression a uniform cell index.

## Per-pass draw report and Work Queues (M24)

Contract: [docs/architecture/m24-runtime-api.md](../../docs/architecture/m24-runtime-api.md) §3.4
and §4; guide [docs/performance.md](../../docs/performance.md#per-pass-draw-report).

- **Render Pass Report (PERF-17).** `RenderStats.passes` (`RenderPassReport`) holds the last
  worked Frame's draw calls, triangles and distinct materials per `RenderPassName` (`scene`,
  `outline`, `impostor`, `grass`, `decal`, `environment`, `post`, `debug`, `bake`, `other`) and
  one entry per shadow-map render (`shadowMaps`, with the draw calls of tagged objects in
  `tagged`). `installRenderPassCounter` (`src/backend/passes/`) wraps the renderer's
  `info.update`, `info.reset`, `render` and the backend's `draw` once per renderer: a draw inside a
  `Shadow Map` render counts to that map, else to its object's tag, else to the enclosing render
  call's kind (`userData.toyRenderKind`, set with the internal `markRenderKind` on the main,
  debug, environment sky and bake scenes; the post pipeline and the environment regeneration are
  scopes). The passes and shadow maps sum exactly to `drawCalls` and `triangles`; the report is
  written in place and allocates nothing once warm (`render_pass_counter_alloc_test.ts`). three
  has no per-draw pipeline, so pipelines stay a Frame total.
- **`tagRenderPass(object, "outline" | "impostor" | "grass" | "decal")`** marks an object's draws
  as that pass (`userData.toyRenderPass`). Hulls, Impostor cards, Grass Field meshes and decal
  meshes are tagged where they are created; Plugin meshes of those kinds should be too.
- **Work Queues (QA-24).** The renderer registers its asynchronous work in the Game's Work Queue
  Registry: `generated-content`, `scene-compiles` and `quality-switch`
  (`src/backend/work/render_work_queues.ts`), and `texture-bakes` (drains: deferred bakes render at
  once), `impostor-bakes` (drains) and `grass-heights` (drains), registered where those parts are
  created. `__toyart.settle()` waits on them.

## Performance hardening (M23)

Contract: [docs/architecture/m23-runtime-api.md](../../docs/architecture/m23-runtime-api.md) §4,
§5, §6, §8.2 and §9.3; guides [docs/performance.md](../../docs/performance.md#showcase-draw-calls)
and [docs/procedural-art.md](../../docs/procedural-art.md#impostors).

- **Owner Batches (PERF-15, ADR 0142).** `GeneratedDrawables` hands every placement of an
  Impostor owner to `OwnerBatches` (`src/backend/impostors/owner_batches.ts`): one
  `InstancedMesh` per species, part and 64 m cell (`IMPOSTOR_BATCH_CELL_M`). Every
  `generatedInstanced` geometry carries the instance attribute `ownerState` (x fade, y hidden, z
  the sway phase; `owner_state_term.ts`), so fading or hiding an owner writes an attribute and
  adds no draw and no pipeline; a batch with no shown instance is not drawn. The Owner Index
  (`owner_index.ts`) maps an owner's `EntityId` to its slots, so the renderer never walks the
  scene; `ownerAt(instanceId)` resolves editor picks. Card batches are keyed by species only.
  `RenderStats.owners` (`OwnerBatchStats`: `batches`, `owners`, `drawnOwners`).
- **Impostor Variants.** `impostorVariantSeed(recipe, seed, variants)` and
  `IMPOSTOR_VARIANTS_DEFAULT` (6): Critical placements of an Impostor Recipe share the Recipe's
  `impostorVariants` seeds, so an Open World's trees are a few species, not one per tree.
- **Far cascade culling (PERF-16, ADR 0143).** `FarCasterFilter`
  (`src/backend/shadows/far_caster_filter.ts`) wraps the last cascade's `renderShadow` and skips a
  caster whose `casterRadiusM(…)` is under `farCasterMinRadiusM(shadowFarCasterTexels, width,
  mapSize)` (Quality `shadowFarCasterTexels`: `medium` 6, `high` 8, `ultra` 6). Instanced batches
  record their largest instance scale in `userData.toyartMaxInstanceScale`. One fitted map or one
  cascade is not filtered. Outline hulls never cast (`shadow_pass_outline_test.ts`).
- **Decor Cells.** A decor placement (`fades: true`) of more than `DECOR_CELL_INSTANCES` (16)
  instances is split into `DECOR_CELL_M` (32 m) cells (`src/backend/generated/decor_cells.ts`),
  and `GeneratedContent.cullDecor(camera)` hides each cell beyond the decor cull distance on the
  CPU in `render.cull`. Open World render-ring Chunks beyond that distance generate without decor
  (`RecipeInput.decor: false`, `ring_decor.ts`, `RING_DECOR_HYSTERESIS_M` 32 m). The sea's grid is
  capped per Quality (`low` 64 segments).
- **Bake pacing.** One `FrameBakeBudget` (3 ms of submit per worked Frame) is shared by Texture
  Bakes and Impostor bakes. Impostor misses bake after the first playable Frame (the warm-up only
  looks atlases up), in slices of `IMPOSTOR_VIEWS_PER_FRAME` (8) of their 64 views; until an atlas
  is complete the species draws its meshes at every distance.
- **Warm-up split.** `Renderer.prewarm()` resolves to `LevelWarmUpTimings` (compile, hidden
  Frames, present), which the engine records as `compileMs`, `hiddenFramesMs` and `presentMs` in
  the load report. On WebGPU the hidden Frames first render once with their new pipelines created
  asynchronously (compiled in parallel by the GPU process) and wait for them, so neither step 5
  nor the present waits for the GPU process to compile them one after another (M23 §8.3).

## Later milestones

- Image Paper Cutouts (`*.cutout.json`, M08); cubic-spline
  sampling and a visual baseline for skinned models (later); planar water reflections, underwater
  rendering and impostors for far Chunks; LUT grading; a compute particle path for collisions and
  trails; instanced GPU skinning for crowds of far characters; Mesh Detail on instanced decor; a
  per-Level light probe grid (ADR 0124); compute-shader grass (ADR 0127).

## Dependencies

- `@toyart/core`
- `@toyart/style`
- `@toyart/procgen` (Paper Cutout outlines, felt tuft scatter)
- `@toyart/assets` (handles and loader registration; M04)

npm: `three` and its loader addons (loaded only through dynamic imports).

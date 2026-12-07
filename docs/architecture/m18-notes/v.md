# M18 implementation notes: stream V

Notes of stream V (Animation LOD, far outlines, asset variants, gameplay outlines) on places where
[the M18 contract](../m18-runtime-api.md) was filled in or could not be followed as written. Each
names the contract section; the contract itself is unchanged.

- Implementation note (V): §10. The backend reads `renderer.animationLod` and
  `renderer.accessibility` through two new optional `RenderBackendOptions` fields,
  `animationLod` and `accessibility`; the render Plugin passes the facade's objects (the same way
  `shake` passes the Renderer for `shakeScale`). Stream R may wire its own §13.1 knobs through
  the same `accessibility` option.
- Implementation note (V): §10. `render.skinning` runs before `render.camera`, so Animation LOD
  uses the camera and frustum of the last drawn Frame (`ProjectionSnapshot`, one Frame old). The
  distance is from the rig's pre-shake position, or the editor's View Override position while one
  is set. The frustum test uses the four side planes and the far plane only (the near plane
  differs between WebGPU and WebGL2 depth ranges; the side planes already reject what is behind
  the camera). Until a Frame was drawn every slot counts as on screen.
- Implementation note (V): §10. The off-screen bounding sphere is centred on the interpolated
  transform position with the radius of the bounds' farthest corner from the model root × the
  root's largest scale × 1.1, so it contains the model under any rotation and `model.offset`.
- Implementation note (V): §10. Deterministic captures (`capture({ deterministic })`, the
  thumbnail renderer) sample every bound slot and leave far outlines as they are.
- Implementation note (V): §10. `renderer.models.skinnedSampled` counts the bound skinned slots
  (those with an animator and a compiled graph) sampled in the last Frame, including always-full
  ones.
- Implementation note (V): §10. Far outlines apply to every skinned model slot, with or without an
  animator. "Drawn once" means the hull was left visible in a Frame while its model was visible
  after the previous cull; three's own frustum culling is not observed, so a hull that was never
  inside the view can count as drawn (its program then compiles at a later first draw, as before
  M18). A hull whose material changed while hidden is shown again until it was drawn with the
  new material.
- Implementation note (V): §11. "Base level ≥ 512 px" is read as the larger side of the KTX2 base
  level. The skip replaces `mipmaps` with the kept levels and sets the texture's image size to the
  new top level; the loader reads `textureMipSkip` from a new optional
  `RenderAssetContext.textureMipSkip` that the backend fills with the Quality in use.
- Implementation note (V): §11. `selectLodLevel(current, fraction, bias = 0)` and
  `updateModelLods(slots, camera, drawDistanceScale, meshLodBias = 0)` take the bias as an
  optional last parameter; the hysteresis works on the unbiased level, and a model without the
  biased level draws its next finer one. Generated meshes get `biasedMeshLod(lod, bias)` when a
  Recipe job is submitted (`RecipeContentContext.meshLodBias`); Chunk LOD's half decor still
  follows the Chunk's own lod only, and a Quality switch affects jobs submitted afterwards (no
  regeneration).
- Implementation note (V): §11. The importer writes `bitrateKbps` for the entry's `file` and for
  each alternate from that file's own size and header duration (a WAV's header bytes count), and
  leaves it out when the duration is not positive. `IMPORTER_VERSION` is 4, so
  `deno task assets:import` re-imported every manifest.
- Implementation note (V): §11. "Engine tells audio the current Quality": the `audio` Asset
  loader gains `setQuality(level)` (and the option `quality`, default `"high"`). The engine's
  existing audio `QualityGlue` forwards each renderer Quality change to it as well as to the
  `audio` Resource; `registerAudioLoaders` now returns the engine's audio loader (null when a
  Game registered its own). On `low` a playable file with a known bitrate beats one with an
  unknown bitrate; with no known bitrate the preference order stays. `load` reports the MIME type
  of the file `selectFile` chose for the entry, even across a Quality switch.
- Implementation note (V): §13.5. Every hull material gets a `widthScale` uniform (1 by default)
  that multiplies the shared `outline.widthPx`; gameplay roles (every role but `environment`,
  `player` included as a `characters` target) get `outlineScale` (clamped 1..3) and an opacity of
  at least `outlineOpacityFloor` (clamped 0..1). A change of either knob rewrites the hull
  uniforms without a style change. Paper Cutout hulls (`backend/cutouts/cutout_hulls.ts`) are not
  covered.
- Implementation note (V): files outside the stream's folders that changed for the seams above:
  `backend/render_sync.ts`, `backend/frame_work.ts` (a `full` flag on `skinning()`),
  `backend/browser_render_backend.ts`, `backend/render_backend.ts`, `render_plugin.ts`,
  `backend/generated/generated_content.ts`, `backend/generated/recipe_content.ts`,
  `backend/outline/hull_meshes.ts`, `backend/outline/hull_material.ts`,
  `packages/engine/src/audio/audio_wiring.ts`, `audio_quality_glue.ts`, and the `test:alloc` file
  list in `deno.json` (`animation_lod_alloc_test.ts`).

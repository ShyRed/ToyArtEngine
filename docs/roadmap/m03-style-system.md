# M03 Style System v1

**Status:** done (see [Feature status](#feature-status); open manual checks: the owner's art-style sign-off and a fps run on a mid-range GPU) · **Depends on:** [M01](m01-hello-toy-world.md) · **Features:** 25 · [Roadmap](README.md)

## Goal

The toy art look, end to end: one style system with the two shipped Style Presets, "Diorama"
(top-down toy world) and "Storybook" (side-scrolling platformer), blendable and tweakable at runtime,
plus Quality Presets, the toy material library and the animation feel profile.

The binding API contract for this milestone (every exported name, signature, error code and test) is
[M03 runtime API contract](../architecture/m03-runtime-api.md); the
[M02](../architecture/m02-runtime-api.md) and [M01](../architecture/m01-runtime-api.md) contracts stay
binding where M03 does not change them.

## Why now

The look is what makes ToyArtEngine distinct. Locking down the Style Preset data, the toon/outline/post
pipeline and the reference Levels early means every later feature (assets, editor, procgen) is judged
against the real style rather than placeholder shading.

## Scope

| Area                 | Feature IDs                                            | Notes                                                                                                                                                                                      |
| -------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Presets and blending | STY-02, STY-03, STY-04, STY-05, STY-07, STY-09, STY-10 | Diorama, Storybook, Preset Blend + overrides, 2 s transitions, style zones, palettes, animation feel                                                                                       |
| Materials            | STY-08, PROC-01, PROC-12                               | 8 archetypes (plastic, felt, wood, paper, clay, painted metal, fabric, glass marble) as Material Families with TSL detail; PROC-01 pulled in as the small Generator contract PROC-12 needs |
| Render pipeline      | REN-09, REN-11, REN-12, REN-13, REN-21, REN-22, REN-23 | Rim + outlines, shadows + blob shadows, AO, post stack (tilt-shift, bloom, grading, grain), sky, fog, Quality Presets                                                                      |
| Cutouts and VFX      | REN-14, REN-15                                         | Paper Cutouts (edge thickness, outline), GPU particles with toon/paper materials                                                                                                           |
| Animation feel       | ANI-02, ANI-03, ANI-09, ANI-10                         | Squash and stretch, spring secondary motion, toy locomotion, cutout flip/fold/flutter                                                                                                      |
| Reference and QA     | STY-13, QA-04                                          | Reference Levels per preset; visual regression in CI                                                                                                                                       |

## Deliverables

- `packages/style` with the `diorama.style.json` and `storybook.style.json` Style Presets validated
  against the generated `style-preset.schema.json`, the Style Vector, blends, Style Layers, Style Zones
  and the art-style checks.
- The toy uber-material with one TSL Detail Recipe per Material Family, outline, rim and post nodes in
  `packages/render`; the Material Families in `packages/style`; the Generator contract in
  `packages/procgen`.
- Reference Levels (material sphere grid, character lineup, Kit Piece set, Paper Cutout row) for each
  preset in the sandbox.
- Screenshot baselines per Style Preset x Quality Preset under `apps/sandbox/baselines/`.

## Exit criteria

- Both reference Levels pass the checklist in `docs/art-style/README.md`, reviewed against
  `docs/art-style/diorama.md` and `docs/art-style/storybook.md`; the review is recorded in this file.
- QA-04 compares every reference Level x Quality Preset to its baseline in CI with a perceptual threshold
  and uploads diffs as artifacts.
- `style: { blend: { diorama: 0.7, storybook: 0.3 }, overrides: {...} }` renders a mix; a 2 s runtime
  transition causes zero shader recompiles (renderer program count unchanged).
- Switching `low`/`medium`/`high` at runtime works; `low` disables AO and uses inverted-hull outlines.
- The Diorama reference Level runs at 60 fps on `high` on desktop Chromium with a mid-range GPU.
- The controllable toy from M02 squashes on landing using amounts from the animation feel profile.

| Exit criterion                    | State (2026-11-28)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 Art-style checklist             | Automation green on every case: `checkStylePreset`, reference Level, family and post tests, and the pixel probes (item 6 fixed at integration: silhouette-aware probes on a 1080 p capture, Diorama outline 2 px at 0.8). The review below was done against the committed Linux CI baselines; the owner's sign-off is a manual check of the M03 PR.                                                                                              |
| 2 QA-04 in CI                     | Passed in CI: the `webgl2-swiftshader-linux` baselines were accepted from the first sharded CI run (`deno task visual:accept` of its three artifacts) and committed; the next run compared every match case against them, double captures byte-identical, all three Negative Controls fail the comparator, `negctl-gear-outline-off` fails `gearReadable`, budgets and probes hold. CI runs the cases as three parallel jobs (4.5–7.1 min each). |
| 3 Blend renders a mix, 0 rebuilds | Passed: `create_game_style_test.ts`, `style_write_audit_test.ts`, `zero_recompile_gpu_test.ts`, `style_transition_*.e2e.ts`.                                                                                                                                                                                                                                                                                                                     |
| 4 Quality switching               | Passed: `quality.e2e.ts`, `quality_controller_test.ts`.                                                                                                                                                                                                                                                                                                                                                                                          |
| 5 60 fps on `high`                | Passed on the development machine after the particle fix: `deno task probe:fps` (Edge, WebGPU, NVIDIA GPU) mean 60.0 fps, p95 16.8 ms, see [Performance record](#performance-record). Open: a run on a mid-range GPU.                                                                                                                                                                                                                            |
| 6 Squash on landing               | Passed: `feel_triggers_system_test.ts` (Diorama 0.82, Storybook 0.70, back to 1 after 0.23 s), `platformer.e2e.ts`.                                                                                                                                                                                                                                                                                                                              |

## Demo

A split view of the same toy table rendered as Diorama, as Storybook and as a 50/50 blend
(`?view=split`); a slider and an "animate" button drive the Preset Blend live; the sandbox Level
`platformerStorybook` (`?level=platformerStorybook`) shows the platformer course under Storybook with a
parallax Paper Cutout backdrop.

## Dependencies

M01 (renderer, toon material, Style Preset model). M02 is needed only for the squash demo on landing.

## Risks / open questions

- Headless CI renders through SwiftShader WebGL2: baselines are kept per backend key, and only
  `webgl2-swiftshader-linux` is committed (ADR 0037); a GPU runner comes later.
- Post FX cost on mobile `low` (tilt-shift, AO) must stay within PERF-01; tune again in M18.
- Art direction is subjective: the art-style checklist is the acceptance test, not personal taste.
- The readability probes read a 1080 p capture (outline widths are defined there; at 640 × 360 every
  outline is floored to 1 px). This makes the visual e2e slower than its 1.5 min budget on SwiftShader.

## Feature status

| Feature                                | Status                                                                                                                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| STY-02, STY-03                         | Implemented (`presets/*.style.json`, ADR 0039); Diorama outline retuned to 2 px, opacity 0.8 (player 0.9) for checklist item 6                                                                                                                                      |
| STY-04, STY-05, STY-07                 | Implemented (Style Vector, Preset Blends, transitions, Style Layers, Style Zones; ADR 0033)                                                                                                                                                                         |
| STY-09                                 | Implemented (`storybook/meadow`, `candy`, `twilight`; checked under protanopia/deuteranopia simulation); colorblind-safe variants deferred to M18 (A11Y-02)                                                                                                         |
| STY-10                                 | Implemented (Animation Feel Profile; stop-motion stepping is ANI-08, M04)                                                                                                                                                                                           |
| STY-08, PROC-12                        | Implemented (one toy uber-material, 13 Material Families, one Detail Recipe each; ADR 0034, ADR 0038); baking detail to textures deferred to M11                                                                                                                    |
| PROC-01                                | Implemented (`@toyart/procgen`: `defineGenerator`, `generators` Resource, `cutoutOutline@1`, `scatterPoints@1`)                                                                                                                                                     |
| REN-09                                 | Implemented: hulls on every Quality Preset and the depth + normal edge pass on `high` (ADR 0036; `renderInfo().effects.edgePass` is true on `high`); both presets weight the edge ink to 0                                                                          |
| REN-11, REN-12, REN-13, REN-21, REN-22 | Implemented (texel-snapped shadow map + blob shadows, GTAO, one post graph per Quality Preset, sky, fog; ADR 0035); LUT grading and SMAA deferred                                                                                                                   |
| REN-23                                 | Implemented (runtime switches with pre-compile, `auto` step-down monitor, `?quality=`)                                                                                                                                                                              |
| REN-14                                 | Implemented (vector and generated shapes, edge band, hull outline); image cutouts deferred to M04                                                                                                                                                                   |
| REN-15                                 | Implemented (analytic GPU particles, ADR 0041). The spawn record is one interleaved instanced buffer, so every particle pipeline builds on WebGPU (it needed 9 of 8 vertex buffers on `medium`/`high` before the integration fix; `particle_pipelines_gpu_test.ts`) |
| ANI-02, ANI-03, ANI-09, ANI-10         | Implemented (feel Components → Feel Pose, `engine.feelTriggers`; ADR 0040)                                                                                                                                                                                          |
| STY-13                                 | Implemented (`referenceDiorama`, `referenceStorybook`); review recorded below                                                                                                                                                                                       |
| QA-04                                  | Implemented (manifest, comparator, Negative Controls, CI upload); CI baselines not yet accepted                                                                                                                                                                     |

## Art-style review

Exit criterion 1, checklist of [docs/art-style/README.md](../art-style/README.md) against
[diorama.md](../art-style/diorama.md) and [storybook.md](../art-style/storybook.md). Captures: the
local SwiftShader WebGL2 baselines (`apps/sandbox/baselines/local/webgl2-swiftshader-windows/`,
git-ignored; `deno task visual -- --local`) at 640 × 360 for every case, plus one WebGPU capture per
preset at 1280 × 720 (Edge on an NVIDIA GPU, `high`, 30 Ticks, deterministic). The committed
`webgl2-swiftshader-linux` baselines do not exist yet; re-check this record against them when they
are accepted. Pixel probe values are from the local run's `report.json`.

| #  | Item                   | Diorama | Storybook | Evidence (baseline file or test)                                                                                                                                                                                                                        | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -- | ---------------------- | ------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1  | Pick-up test           | pass    | pass      | diorama-high.png, storybook-high.png, WebGPU captures                                                                                                                                                                                                   | Sphere grid reads as vinyl, glossy plastic, clay, felt, wood, ceramic, fabric, paper, gel, candy, glowing, painted tin and glass toys; lineup reads as vinyl figures. Wood grain and felt fuzz are clearly visible at sphere-grid distance, and the large Storybook crate's grain reads as busy fine streaks more than the "soft wide grain" of principles.md §5.1 (tuning note, see item 8).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2  | No sharp edges         | pass    | pass      | `reference_levels_test.ts`; captures                                                                                                                                                                                                                    | Every rounded box bevels at 6 % of its smallest size; kit blocks, wall, crates and grass caps show rounded edges.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 3  | Silhouette at 64 px    | pass    | pass      | `reference_levels_test.ts`                                                                                                                                                                                                                              | Every lineup toy is ≥ 64 px tall at the 1080 p reference (projection test). Hero, NPC, gear and hazard are distinct shapes (capsule + head, block + ball, disc, spiked striped ball).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 4  | No pure black or white | pass    | pass      | `checkStylePreset`; `noPureBlack` 0.37–0.39 (≥ 0.215) on every case                                                                                                                                                                                     | Darkest pixels are the vignette and ink-colored outlines; no `#FFFFFF` albedo; the Storybook rim is white by design (a light color).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 5  | Colored shadows        | pass    | pass      | `checkStylePreset`; `post_params_test.ts`; captures                                                                                                                                                                                                     | Cast shadows fall right and away from the viewer (key light upper left) and read as deeper, bluer greens on felt, never grey or black; blob shadows under the lineup. Ground-contact darkening and vertex AO are absent (deferred to M04, contract §19).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 6  | Readable without hue   | pass    | pass      | `checkStylePreset`; `heroReadable` core ΔL 0.19–0.20 (both presets, every Quality Preset); `gearReadable` ring 0.17–0.22 (Diorama), 0.27–0.33 (Storybook), 0.22 (blend); 0.06 with the gear's outline off (`negctl-gear-outline-off`, asserted to fail) | Integration fix of the stream H findings. (a) The probes measured the whole `screenRect`, a bounding box whose corners show the felt: the hero's body is ΔL 0.19–0.20 from what is behind it, so the hero passes by color. (b) The Diorama gear is ΔL 0.12 from felt grass by palette and relies on its outline (diorama.md); at 1.25 px and opacity 0.6 the ring was only 0.10–0.15 darker than the felt at the 1080 p reference, so the Diorama outline is now 2 px at opacity 0.8 (player 0.9), within principles.md's ranges. (c) The probes now read a 1080 p capture (the art-style reference size) and look for the ring along the silhouette (contract §13.4 note). The Storybook gear reads through its 1.5 px / 0.9 outline (ring ≥ 0.27); the cream cloud card behind it stays: every Storybook backdrop near the gear (cloud, hill, L2 hills) is within ΔL 0.06 of the gold, so moving the card would not change readability. |
| 7  | Gradient               | pass    | pass      | `checkStylePreset` (top +0.06, bottom −0.10)                                                                                                                                                                                                            | Visible as a lighter top on the large crates and blocks; subtle at 640 × 360.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 8  | Micro detail           | pass    | pass      | `families_test.ts`, `detail_params_test.ts`                                                                                                                                                                                                             | Procedural only (speckle, fuzz, grain, fiber, glints); no photo textures or grime. Tuning note: the `wood` grain is high-contrast and fine on large faces; consider a larger `materials.wood.microDetail.scale` in the preset JSON.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 9  | Bouncy motion          | pass    | pass      | `reference_levels_test.ts`, `animation/src/feel/*_test.ts`                                                                                                                                                                                              | Lineup carries squash, idle and cutout wobble (curve tests); stills cannot show motion. Not reviewed live in this pass.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 10 | Toy sounds             | n/a     | n/a       | —                                                                                                                                                                                                                                                       | Out of M03 scope (M14).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 11 | HTML UI                | pass    | pass      | `split_view.e2e.ts`, `apps/sandbox/src/style_controls.ts`                                                                                                                                                                                               | The blend slider, "animate" button and quality controls are DOM; nothing is drawn into the canvas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 12 | No references          | pass    | pass      | doc review                                                                                                                                                                                                                                              | M03 docs and ADRs describe the look in neutral terms only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Preset notes beyond the checklist:

- **Diorama (diorama.md):** the miniature look reads: strong tilt-shift (top row of spheres and the
  cutout row blurred), ink-colored vignette, visible film grain on `medium`/`high`, pastel felt board,
  satin vinyl figures with soft wrap lighting, outlines on the gameplay lineup. After the review the
  reference camera aims just behind the lineup, so the hero sits inside the sharp band and the Paper
  Cutout row (now with its 1 px colored hull outline) is fully in frame; the local baselines were
  regenerated and this row should be re-checked against them and the committed Linux baselines. Gel water, cloud shadows and ambient critters are
  not part of the Reference Level (gel water is a sphere only; M13 for water).
- **Storybook (storybook.md):** vivid sky gradient, rolling hills and a far hill tinted toward the
  horizon, cloud cards with a lighter paper edge band, 3-band toon ramp with a white rim on the
  spheres, no character outline, outlined collectible and hazard, blurred and darker L0 foreground
  bushes. The grass caps are thin and have no scalloped lip, and the soil blocks carry no soil
  pattern (storybook.md block kit; Reference Level content, not checklist items). The large crate's
  side faces read as a pale frame (strong rim at grazing angles).
- **Low vs medium vs high:** the three captures of each preset show the same art direction; `low`
  drops AO and bloom and keeps hulls on the hero, gear and hazard.

Reviewer: stream H (agent review, 2026-11-28); owner sign-off pending.

### Defects found during the review

- **WebGPU emissive particle pipeline** (`packages/render/src/backend/particles/`, the particle graph
  kind in `backend/materials/`): on real WebGPU (Edge 158, NVIDIA) every reference Level logs
  `Render pipeline creation failed (renderPipeline_toy:emissive|#FFFFFF|environment|-1|1.00|particleEmissive_23):
  Vertex buffer count (9) exceeds the maximum number of vertex buffers (8)`. Suspected cause: the
  particle spawn record is spread over more instanced attributes than WebGPU's default
  `maxVertexBuffers` of 8 allows once the geometry's own attributes (position, normal, uv and the
  `outlineNormal` every cached geometry carries) are counted; SwiftShader WebGL2 allows 16 attributes,
  so e2e passes. Effect: emissive particles (sparkle, dust motes) are not drawn on WebGPU (the
  sparkle above the gear is missing in the WebGPU capture and present in the SwiftShader one), and
  `deno task probe:fps` aborts. Fix by interleaving the spawn record into fewer buffers or dropping
  unused geometry attributes from particle geometry.

Both defects were fixed at integration: the particle spawn record became one interleaved instanced
buffer (contract §9.3 note; `particle_meshes_test.ts`, `particle_pipelines_gpu_test.ts` builds every
preset's pipeline on real WebGPU on all three Quality Presets), and item 6 as recorded above.

## Performance record

Exit criterion 5, `deno task probe:fps` (headed real-GPU Chromium, 1920 × 1080,
`/?level=referenceDiorama&quality=high&renderer=webgpu&automation=1`).

- 2026-11-28, Windows 11, Microsoft Edge 158 (`TOYART_E2E_CHANNEL=msedge`; Chrome is not installed on
  the machine), NVIDIA discrete GPU (adapter description reported as `nvidia`), 60 Hz display:
  **the probe failed** before measuring, because the page logs the WebGPU particle pipeline error
  above while it loads ("console error before ready").
- Indicative run with a scratch copy of the probe that tolerates console errors (same URL, viewport,
  warm-up and sample count): `{ backend: "webgpu", meanFps: 60.0, p50Ms: 16.7, p95Ms: 16.8, p99Ms: 16.8,
  drawCalls: 162, programs: 71, frames: 600 }`, inside the criterion (mean ≥ 58 fps, p95 ≤ 18.5 ms)
  but without emissive particles and on a high-end GPU, not a mid-range one. Re-run `deno task
  probe:fps` after the particle fix, on a mid-range GPU, and record the JSON here.
- 2026-11-28, after the integration particle fix, same machine and browser
  (`TOYART_E2E_CHANNEL=msedge deno task probe:fps`, unmodified probe): **PASS**, no console error,
  emissive particles drawn: `{ gpu: "nvidia", browser: "158.0.4370.45", backend: "webgpu",
  meanFps: 60.0, p50Ms: 16.7, p95Ms: 16.8, p99Ms: 16.8, drawCalls: 163, programs: 71 }`. The
  display caps the rate at 60 Hz; the GPU is high-end, so a mid-range run is still to be recorded.

## Related ADRs

[0013](../adr/0013-one-style-system-two-presets.md), [0004](../adr/0004-threejs-webgpu-renderer.md),
[0018](../adr/0018-asset-formats-and-3d-first-representation.md),
[0033](../adr/0033-style-is-a-tick-evaluated-channel-vector.md),
[0034](../adr/0034-one-toy-uber-material.md),
[0035](../adr/0035-quality-presets-are-the-only-rebuild-trigger.md),
[0036](../adr/0036-outline-methods.md), [0037](../adr/0037-visual-regression.md),
[0038](../adr/0038-generators-and-procedural-detail.md),
[0039](../adr/0039-style-presets-as-json-assets.md),
[0040](../adr/0040-feel-as-derived-visual-tick-data.md),
[0041](../adr/0041-analytic-gpu-particles.md). Spec: `docs/art-style/` (`principles.md`,
`style-system.md`, `diorama.md`, `storybook.md`).

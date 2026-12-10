# M21 Visual Fidelity

**Status:** done (the Art Review and the CI-captured baselines are open, see [Open issues](#open-issues)) · **Depends on:** [M18](m18-performance-mobile-accessibility.md) · **Features:** 19 · [Roadmap](README.md)

## Delivered

Toy scenes get light with depth, detailed surfaces, dense ground cover and generated characters,
all built at load with no download:

- **Light and air.** Style Presets are v3: each holds named Lighting Moods (three per shipped
  preset), expanded per contributor before blending, so Moods blend across Style Zones.
  `renderer.environment` lights toys from a procedural sky cube PMREM'd into one persistent target
  and a CPU spherical-harmonics probe, regenerated when the resolved light changes. The sky hazes
  toward the fog colour; god rays draw at `high` and `ultra`, Shaft Cards with motes below.
- **Image quality.** The opt-in `ultra` Quality (never picked automatically; Adaptive Quality steps
  down from it). SMAA replaces FXAA above `low`; no temporal anti-aliasing. Follow, free and Open
  World rigs get two shadow cascades, `ultra` adds PCSS and screen-space contact shadows on lit
  receivers. Blob shadows are shaped and squash, with contact-AO decals.
- **Pipeline Warm-up.** A Level load compiles its pipelines behind the loading Screen, which shows
  the baking and warming-up phases; the scene draw holds until the warm-up is done, scene compiles
  never overlap, and `RenderStats.pipelinesSinceWarmUp` stays 0 in play.
- **Surfaces.** Every generated mesh carries Mesh Detail (vertex AO, curvature, edge wear). Eight
  Bake Recipes give tileable Texture Bakes, baked on the GPU after the first playable Frame and
  cached in the IndexedDB Generation Cache (`toyart-generation`: bakes, Impostor atlases, figures
  and Generation Pool jobs; `game.generation.cache`, `?nocache=1`).
- **Nature.** Grass Fields build their blades in the vertex stage from a density grid painted by
  the Kit and Terrain brushes, and bend around Grass Benders (every Character has one). Impostors
  bake hemi-octahedral atlases and cross-fade with a dither. Nature Recipes v2 add mushrooms,
  cacti, rock stacks, layered plants and scalloped ledges.
- **Toy Figures.** `toyFigure@1` generates skinned humanoids and critters on one 14-bone Toy Rig
  with one rotation-only clip set retargeted by hip height, and Face Decals switched by
  `face.*` animation events.
- **Look Targets and checks.** Four Look Target Levels (`lookMeadow`, `lookGlade`, `lookVillage`,
  `lookDesert`) and the Toy Figure crowd, frozen Render Time (`?frozen=`), visual manifest v2,
  `deno task art:sheet`, the generation load report (`__toyart.generation.loadReport()`) and new
  e2e shards (Look Targets, load, render nodes on WebGL2, grass bend, warm-up).

Guide: [procedural-art.md](../procedural-art.md). The binding contract with every deviation is
[m21-runtime-api.md](../architecture/m21-runtime-api.md); ADRs 0124–0129 record the decisions.

## Goal

Toy scenes look finished and professional, not like primitives with a nice post chain. They get
light with depth (environment light, haze, shafts), surfaces with baked procedural detail, dense
ground cover and soft, bevelled nature, and characters from a Toy Figure Generator. Downloads stay
small because all of it is generated at load. Four Look Targets
([look-targets.md](../art-style/look-targets.md)) define "finished" and become the new visual
baselines. The M18 budgets still hold at `high` and `low`, and a new opt-in `ultra` Quality uses the
headroom of strong GPUs.

## Why now

The post chain (GTAO, tilt-shift and stage depth of field, emissive bloom, grade, vignette, grain)
and the toy uber-material with 13 Material Families already exist. What makes scenes look
unfinished is elsewhere:

- **Light:** no environment light, so glossy surfaces have nothing to reflect; no haze in the sky,
  and no visible light.
- **Surface:** detail is per-pixel shader noise only. Nothing bakes textures, normals or
  curvature, which was the deferred half of PROC-12.
- **Content:** the starters and the demo are built from boxes. Their ground is bare, and there are
  no Impostors for distant foliage.

Fixing this before the release candidate means 1.0 ships with the look the engine promises. Art
changes invalidate every visual baseline, so they belong before M19 locks things down. The work
also needs the M18 measurement tools: budgets, `probe:fps`, `bench:check` and Adaptive Quality.

## Scope

| Area                | Feature IDs                               | Notes                                                                                                                                                                              |
| ------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Light and air       | REN-33, REN-34, STY-14                    | Procedural environment map PMREM'd once per Style or Mood change, a spherical-harmonics probe per Style Zone; god rays at `high`/`ultra`, Shaft Cards below; static Lighting Moods |
| Image quality       | REN-35, REN-36, REN-37, REN-40, REN-41    | SMAA (no TAA), 2 cascades for third-person/Open World and PCSS at `ultra`, shaped contact shadows, the opt-in `ultra` Quality, pipeline warm-up behind the loading Screen          |
| Surface and density | PROC-33, PROC-34, PROC-36, REN-38, REN-39 | GPU Texture Bakes cached in IndexedDB, vertex AO/curvature/edge wear, Nature Recipes v2, the Grass Field (300k/150k/60k/20k blades), Impostors                                     |
| Characters          | PROC-35, ANI-16                           | Toy Figure Generator with two archetypes (toy humanoid, round critter), parts and Face Decals; one shared, retargeted clip set                                                     |
| Look and checks     | STY-15, QA-21, QA-22, PERF-14             | Four Look Target Levels, frozen-time captures, `deno task art:sheet`, generation inside the load budget                                                                            |

## Deliverables

- **Light and air:**
  - `renderer.environment`: the procedural environment map and the per-Style Zone light probes,
    behind an engine interface (the three.js probe API is still changing).
  - Lighting Moods in the Style Preset schema (a version bump with a migration and a fixture).
    `diorama` and `storybook` each ship three Moods.
- **Image quality:**
  - The SMAA stage.
  - Two-cascade and PCSS shadow modes.
  - Shaped, squashing blob shadows and contact-AO decals.
  - The `ultra` row in `quality.ts`, `budgets.json` and the settings Screen (opt-in, never the
    start Quality).
- **Pipeline warm-up:** a compile-and-warm-up step in the Level load that covers material, shadow
  and post pipelines, plus a pipeline count in `__toyart.perf()` with a per-Level budget.
- **Texture Bakes:** a Texture Bake API for Cosmetic Generators, bake recipes per Material Family
  (stitching, grain, ripples, layer lines, glaze, painted strokes) and an IndexedDB cache keyed by
  Recipe hash and Generator Version.
- **Nature:** the Grass Field Component and renderer, painted as a density layer by the editor's
  Terrain and Kit brushes; the Impostor baker; Nature Recipes v2 (layered trees, giant mushrooms,
  cacti, rock stacks and cliff tiers, scalloped ledge Kit Pieces).
- **Characters:** the Toy Figure Generator (`@toyart/procgen` and a `toyFigure` Component), its
  parts library and Face Decals, and the shared clip set and Animation Graph. The windup player
  and mouse stay as generated GLBs until M22 decides per Game.
- **Look Targets:** four Look Target Levels in `apps/sandbox` (LT-1 to LT-4) as QA-04 cases with
  the frozen-time capture mode, and `deno task art:sheet`.
- **Decisions:** ADRs for the environment light and probes, Texture Bakes, the Grass Field and
  Impostors, Toy Figures, `ultra` and SMAA without TAA.
- **Contract and docs:** the binding contract `docs/architecture/m21-runtime-api.md`. Guides:
  update `docs/art-style/` (principles, style-system, the tuned numbers in look-targets) and
  `docs/performance.md`, and add a new `docs/procedural-art.md` on Texture Bakes, the Grass Field,
  Impostors and Toy Figures.

## Exit criteria

- **Look Targets:** all four Look Target Levels render on WebGPU and on forced WebGL2 at `low`,
  `medium`, `high` and `ultra` without errors. Their frozen-time captures are accepted as baselines,
  and two captures in a row of the same case differ by less than the QA-04 thresholds.
- **Frame budget:**
  - Each Look Target holds PERF-01 at `high` on the reference desktop GPU and 30 fps at `low` in
    the mobile proxy (390 × 844, 4× CPU), measured by `probe:fps` and recorded on this page.
  - `ultra` has no budget, but its frame time is recorded.
- **Load budget:**
  - The first playable Frame of each Look Target stays within PERF-03 on a cold cache.
  - A warm IndexedDB cache at least halves the generation time (PERF-14).
  - No compile hitch longer than 50 ms happens in the first 10 s of play after warm-up, checked by
    a frame-time e2e on WebGPU.
- **Size:** each Look Target Level adds at most 150 kB gzip of Level JSON and Recipes. No imported
  textures or GLBs, except the shared toy set.
- **Light and shadows:**
  - Environment light changes the look in a Negative Control: environment off must differ from the
    baseline.
  - Lighting Moods blend across a Style Zone in a unit test and a capture.
- **Grass and Impostors:**
  - The Grass Field holds its blade budgets per Quality in `bench:check`.
  - Grass bends around a walking Character in an e2e probe.
  - Impostors cross-fade without a visible pop in a capture series.
- **Toy Figures:**
  - Both archetypes generate deterministically from a seed (mesh hash test).
  - They stay under the triangle budget per Quality and play every clip of the shared set.
  - Face Decals switch on Animation Graph events.
- **Backend coverage:**
  - Every new post or lighting node has a forced-WebGL2 smoke Frame in the e2e shard.
  - No new feature is missing on WebGL2 without a documented `low` replacement.
- **Art Review:** `deno task art:sheet` output is attached to the pull request, and the project
  owner approves it. Only the owner ticks this criterion.
- **Definition of done:** the usual AGENTS.md checklist, plus `template:smoke --mode run` for
  every Starter Template. Starters are not rebuilt yet, but must not break.

## Measured results

The contract (`docs/architecture/m21-runtime-api.md` §18.3) records these **VERIFIED**
measurements on this page. They need the reference machine's real GPU, which CI does not have, so
they are taken by hand before the Art Review. Until then, each row reads _pending_, and the exit
criteria that depend on them are not met.

| Measurement                                       | How                                                                                     | Pass mark                   | Result                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------- |
| Frame time at `high`, each Look Target (PERF-01)  | `deno task probe:fps --case <look case>` (WebGPU, Edge)                                 | PERF-01                     | **pass**: 60.0 fps, p95 16.8 ms on all four                                                 |
| Frame rate at `low`, mobile proxy                 | the same cases with `--mobile` (390 × 844, 4× CPU)                                      | 30 fps                      | **pass**: 30.0 fps, p95 33.4 ms, p99 ≤ 33.5 ms on all four                                  |
| Frame time at `ultra`, each Look Target           | the same cases with `--ultra`                                                           | none (recorded)             | 60.0 fps, p95 16.8 ms on all four (glade: 398 draws, 2.0 M triangles, GPU 1.9 ms)           |
| Cold first playable Frame on a real GPU (PERF-03) | `look_load.e2e.ts` with `TOYART_E2E_WEBGPU=1` (Edge, `low`, M18 throttle, `?nocache=1`) | 5000 ms                     | **pass**: meadow 3434, glade 3552, village 3317, desert 3874 ms                             |
| Warm cache halves generation (PERF-14)            | the same run, second open with the cache on                                             | warm ≤ 0.5 × cold           | **pass**: 109/332, 113/360, 125/333, 122/321 ms (Pipeline Warm-up excluded, contract §18.3) |
| Compile hitches after warm-up                     | `warm_up.e2e.ts` (now `look_targets.e2e.ts`) with `TOYART_E2E_WEBGPU=1`                 | no Frame over 50 ms in 10 s | **pass**: 0 pipelines since warm-up, worst Frame 16.9–17.0 ms                               |
| Look Targets on WebGPU at every Quality           | `look_targets.e2e.ts` with `TOYART_E2E_WEBGPU=1`                                        | no errors                   | **pass**: 16 of 16 steps                                                                    |

Measured on 2026-12-09 on the development machine (Edge with WebGPU; Chrome is not installed
there).

CI checks the software-GPU side of the same criteria on every push: `frame_budget.e2e.ts` (draw
calls and triangles), `look_load.e2e.ts` (cold and warm on the SwiftShader allowance) and
the warm-up step of `look_targets.e2e.ts` (no pipeline compiled after warm-up).

**Decided: the mesh-detail bench.** The budget is 5 ms for 6 000 vertices (contract §10): the pass
runs once per generated mesh in the Generation Pool's workers, and the 4 ms variants raised the AO
error. M23 (PERF-22) returns it to 4 ms.

**Decided: the PERF-14 reading.** The warm/cold generation comparison leaves out the Pipeline
Warm-up, which compiles the same pipelines on both loads and no cache shortens (contract §18.3);
the owner confirmed this reading on 2026-12-09.

**Decided: the mobile heap budget.** The PERF-02 JS heap budget on mobile is 512 MB, like desktop
(it was 256 MB). The `memory-mobile` soak peaks at 240–274 MB with 204 MB live, against 199 MB /
178 MB before M21; the owner raised the budget on 2026-12-09 rather than cut the peak, and peak
increases are reviewed as they come (contract §18 note).

**Decided: vinyl's reflection.** The environment reflection made the `vinyl` hero too light for
QA-04's `heroReadable` probe (ΔL 0.180 → 0.071 on `blend50-medium`). Both shipped presets lower
`materials.vinyl.specularWeight` from 1 to 0.3, which brings `blend50-medium`,
`negctl-outline-off` and `negctl-soft-shading` back over the threshold; the global
`lighting.environment.reflection`, the other families and the threshold stay as they are. The
owner decided this on 2026-12-09 (contract §5.2 note).

**Decided: hero readability on the Look Targets.** `look-meadow-*` and `look-glade-low` still
failed `heroReadable` after that change: the meadow hero stood cream-on-cream against the
backlit ledge top, and the glade hero's blue body was as light as the fogged grass. The owner
decided on 2026-12-09 to fix the Levels, not the engine, the presets, the hero or the threshold.
`lookMeadow` puts a dark `tomato` lobed gourd (`hero-pumpkin`) just behind the hero's start;
`lookGlade` makes the companion light larger (0.34 m) and floats it beside the hero's head. The
meadow ring rises from below 0.02 to 0.26–0.32 and the glade's `low` ring from 0.137 to 0.159
(contract §17.1 note).

## Open issues

- **Art Review.** Only the owner ticks it, on the `art:sheet` output attached to the pull request.
- **Baselines.** The look-* visual cases and the re-accepted STY-13 references are accepted from the
  first green CI `visual-regression` artifact (`deno task visual:accept`), and the bundle and bench
  baselines with `perf:accept` / `bench:accept`, each in its own commit.
- **Draw calls.** `lookGlade` draws 336 calls at `high`, over the 300 desktop budget, because
  Impostor owners keep their own instanced draws; batching them per species and Chunk is PERF-15
  in [M23](m23-performance-hardening.md). Until then `frame_budget.e2e.ts` holds that one case to
  a ceiling of 350 (`DRAW_CALL_EXCEPTIONS`, the owner's call on 2026-12-09).
- **Eager bundle.** The growth since M05 is 87.8 kB under a cap raised from 80 to 90 kB (contract
  §2.3); M24 (PERF-21) brings it back under 80 kB.
- **SwiftShader CI times.** A cold Look Target open at `high` takes 93–350 s in SwiftShader; the
  look shards may need splitting or a cache prewarm (M24, PERF-20).
- **WebGL2 on a real GPU** is covered only by SwiftShader in CI; shared grass and Face Decal
  materials and the Impostor row order have no real-GPU WebGL2 run.

## Demo

Open the four Look Target Levels in the sandbox:

- Switch `low` → `high` → `ultra` and watch density, shafts and shadows grow while the identity of
  each scene stays.
- Switch Lighting Moods on LT-1 (`golden-backlight` → `bright-noon`).
- Walk through LT-2's grass and see it bend.
- Generate a crowd of Toy Figures from seeds in the sandbox.
- Show the download size next to the scene.

## Dependencies

M18 (Quality and Adaptive Quality, budgets, `probe:fps`, `bench:check`, the forced-WebGL2 and
mobile e2e shards). M11 and M12 (Generators, Recipes, the Generation Pool, Kit Pieces). M04 (skinned
meshes and Animation Graphs). M16 (Decals for Face Decals and contact AO).

## Risks / open questions

- **three.js churn.**
  - Pinned at 0.187. Post nodes changed names in r183, and GTAO compiles on WebGL2 only from r187.
  - Any three.js bump during M21 gets its own pull request, with the forced-WebGL2 smoke Frames as
    the gate.
- **Pipeline count.**
  - Every distinct node graph is a render pipeline. Texture Bakes, Grass Field, Impostors and
    Moods must vary by uniforms and attributes, not by graph changes.
  - `compileAsync` does not compile shadow pipelines, so warm-up must render real Frames.
- **Mobile bandwidth.**
  - At `low`, post stays at no more than 2 full-screen passes.
  - Bakes are 256 px, with no half-float targets when `EXT_color_buffer_half_float` is missing.
  - Bloom stays at quarter resolution.
- **GPU bakes differ by vendor.** Bakes are cosmetic, so that is allowed. Baselines capture only on
  the pinned CI backend, and cache keys include the backend kind.
- **IndexedDB quota and eviction.** The cache is best effort. A cold start must always fit the load
  budget, and the cache never stores anything critical.
- **Baseline churn.**
  - Every existing case changes.
  - Re-accepting baselines is its own commit, reviewed as a contact sheet and never mixed with
    logic.
  - The old reference Levels stay as rule checks (STY-13).
- **Toy Figure quality.** Procedural characters can look generic. The Art Review judges the
  figures on their own sheet, and a Game can still use authored GLBs.
- **Scope pressure.** Should features (shafts, SMAA, cascades, contact shadows, Impostors, mesh
  detail) slip to M22 or v1.x before a Must slips.

## Related ADRs

[0013](../adr/0013-one-style-system-two-presets.md), [0034](../adr/0034-one-toy-uber-material.md),
[0035](../adr/0035-quality-presets-are-the-only-rebuild-trigger.md),
[0038](../adr/0038-generators-and-procedural-detail.md),
[0117](../adr/0117-performance-budgets-in-one-file-checked-by-ci.md); new ADRs listed under
Deliverables.

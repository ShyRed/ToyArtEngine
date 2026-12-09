# M21 Visual Fidelity

**Status:** planned · **Depends on:** [M18](m18-performance-mobile-accessibility.md) · **Features:** 19 · [Roadmap](README.md)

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

| Measurement                                       | How                                                                                                              | Pass mark                   | Result  |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------- | ------- |
| Frame time at `high`, each Look Target (PERF-01)  | `deno task probe:fps --case <look case>` for `look-meadow`, `look-glade`, `look-village`, `look-desert` (WebGPU) | PERF-01                     | pending |
| Frame rate at `low`, mobile proxy                 | the same cases with `--mobile` (390 × 844, 4× CPU)                                                               | 30 fps                      | pending |
| Frame time at `ultra`, each Look Target           | the same cases with `--ultra`                                                                                    | none (recorded)             | pending |
| Cold first playable Frame on a real GPU (PERF-03) | the production build loaded with `?nocache=1` in headed Chrome on the reference machine                          | `firstPlayableMs`           | pending |
| Compile hitches after warm-up                     | `warm_up.e2e.ts` WebGPU frame-time variant (`TOYART_E2E_WEBGPU=1`)                                               | no Frame over 50 ms in 10 s | pending |

CI checks the software-GPU side of the same criteria on every push: `frame_budget.e2e.ts` (draw
calls and triangles), `look_load.e2e.ts` (cold and warm on the SwiftShader allowance) and
`warm_up.e2e.ts` (no pipeline compiled after warm-up).

**Open decision: the mesh-detail bench.** Contract §10 budgets the per-mesh AO and curvature pass
at 4 ms for 6 000 vertices on the reference machine; `mesh_detail_bench.ts` measures about 4.9 ms
on the development machine after the tuning recorded there. The faster options tried (a coarser
voxel grid, a larger minimum step) reach 4 ms but raise the mean AO error from 0.021 to 0.077 and
0.023. The project owner decides before the milestone closes: accept about 5 ms (the pass runs once
per generated mesh in the Generation Pool's workers, never per Frame), take the larger minimum step
(error 0.023), or keep the 4 ms budget and find another speed-up.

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

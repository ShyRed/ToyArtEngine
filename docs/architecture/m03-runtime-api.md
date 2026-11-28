# M03 runtime API contract

- Status: accepted for implementation; **binding for M03** (milestone [M03 Style System v1](../roadmap/m03-style-system.md)). Where it disagrees with the M01 or M02 contract, this document wins.
- Date: 2026-11-28
- Toolchain: Deno 2.9.5 (TypeScript 6.0.3), three.js 0.187.0, `@dimforge/rapier3d-compat` 0.21.0, Playwright 1.63.0, .NET SDK 11.0.100

Several engineers implement M03 against this document **in parallel**. It fixes every new exported
name, signature, semantic rule, error code and test location in M03. The M01 and M02 contracts
([m01-runtime-api.md](m01-runtime-api.md), [m02-runtime-api.md](m02-runtime-api.md)) stay binding
for everything this document does not change; where they disagree, this document wins for M03, and
§18 lists the doc fixes that ship in the same change. Terms follow [CONTEXT.md](../../CONTEXT.md)
exactly; the terms M03 adds are listed in §18.

Approach in one paragraph: **the resolved style is one flat vector of numbers** (the Style Vector),
generated from the Style Preset schema, in which every color is OKLab, every angle is degrees and
every boolean or enum that changes the picture is a 0..1 weight. Preset Blends, overrides, Style
Layers, Style Zones and 2 s transitions are all weighted lerps of that vector, evaluated in a Tick
phase. Render binds each channel it uses to exactly one TSL `uniform` in one shared uniform group
and only ever writes `.value`; every material is the same toy uber-material graph (one graph per
detail recipe and per Quality class), every post effect is always present in the graph of its
Quality Preset and faded by a uniform weight, outline hulls stay in the scene and fade by opacity,
and the light count is fixed per Quality Preset. A style change therefore **cannot** build a node,
a program or a pipeline, by construction; the one discrete field that would (`camera.projection`)
cannot change through blends, transitions, layers or zones (§4.1). The only things allowed to
rebuild are a Quality Preset switch and an instant projection change, which pre-compile through the
post pipeline's own scene pass and render once off screen before they show a Frame (§8.5).

How to read the signatures (same rules as M01 and M02):

- Code blocks are the **public contract**. Implementations may add private helpers but must not
  add, rename or change public exports without updating this document.
- "Inside a phase" / "outside a phase" mean what M01 §3 says. "Tick `T`" is `ctx.time.tick` of the
  Tick being simulated.
- MUST, MUST NOT and "throws/logs TAEnnnn" are binding, and each one has a test (§16).
- Numbers marked **VERIFIED** were measured by the three.js research probes
  (`three-probes/`) or the contract review probes (`critique-probes/`), both outside the repo, on
  the reference machine (Windows x64, RTX 5090, Deno 2.9.5 real WebGPU through wgpu, and Playwright
  1.63 headless Chromium 153 on SwiftShader WebGL2, the e2e setup). §0.1 summarizes them.
- Screen coordinates follow three.js TSL: `screenUV` and every screen-space rule in this document
  have **y = 0 at the top**, y growing downward (ScreenNode follows the WebGPU convention on both
  backends). `ScreenRect` uses the same origin.
- Numbers marked **TUNED** are chosen by this contract where `docs/art-style/` gives no value; the
  STY-02/STY-03 review (exit criterion 1) may change them in the preset JSON without a contract
  change.

## Contents

0. Decisions at a glance (0.1 probe results the design rests on)
1. Invariants
2. Packages and file layout (2.1 `@toyart/core` additions: visual Components, easing)
3. `@toyart/style`: schema additions, presets as JSON, palettes, art-style checks
4. `@toyart/style`: the Style Vector, blending, layers, transitions, zones
5. `@toyart/procgen`: the Generator contract (PROC-01)
6. `@toyart/render`: the toy uber-material, Material Families and detail recipes (STY-08, PROC-12)
7. `@toyart/render`: outlines, rim, shadows, blob shadows, sky, fog (REN-09, REN-11, REN-21, REN-22)
8. `@toyart/render`: post pipeline and Quality Presets (REN-12, REN-13, REN-23)
9. `@toyart/render`: Paper Cutouts, Parallax Layers, particles and felt tufts (REN-14, REN-15)
10. `@toyart/animation`: the Animation Feel Profile and feel Components (STY-10, ANI-02/03/09/10)
11. How style meets Ticks, interpolation, the render snapshot, camera rigs, debug draw and capture
12. `@toyart/engine`: wiring, options, Level style, glue, automation, overlay, exports
13. Sandbox reference Levels, split view, baselines and QA-04; the demo slice
14. Errors
15. Usage examples
16. Tests, benches, Playwright plan; feature and exit-criterion tables; perf and allocation rules
17. Implementation streams for parallel work
18. Doc, ADR and config changes shipped with M03
19. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic                                                 | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source of style truth                                 | Style Presets stay typed, serializable objects (`StylePreset`, `version: 1`, additive fields only). The shipped presets become JSON assets **`packages/style/presets/diorama.style.json`** and **`storybook.style.json`**, validated at import and against a generated JSON Schema `style-preset.schema.json` (ADR 0039). `dioramaPreset` / `storybookPreset` stay exported, deep-frozen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Style Vector                                          | `StyleState` gains a **Style Vector**: a `Float64Array` (everywhere: layout, layers, previous/current, render scratch) whose layout (`STYLE_LAYOUT`) is generated once from `stylePresetFields` by a schema walk. Channel kinds: `scalar`, `angle` (deg, shortest-path lerp), `color` (3 floats OKLab), `weight` (a boolean or one enum member, 0..1). Strings and string lists (fonts, music style, recipe ids, `vfx.palette`) are **discrete** and never reach render. Palette Slots live in a parallel **Palette Vector** (OKLab triples, union of every slot name known to the stack). ADR 0033.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Colors in style data                                  | Every color field outside `palette` that a palette swap should move (`rim.color`, `post.grade.lift`/`gain`, `post.vignette.color`, `sky.*` colors, `fog.color`) is a **`StyleColor`**: a hex, a Palette Slot id (`"rim"`) or a palette key (`"horizon"`, `"ink"`). It is resolved per contributor, and a layer or override that changes the palette re-resolves the references below it (§4.3), so `{ palette: "storybook/twilight" }` moves rim, lift, vignette, sky and fog with it. Storybook's lift names `horizon` (storybook.md). Lighting colors stay `Hex`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Shared slots                                          | **`SHARED_PALETTE_SLOTS`** (28 slot ids, §3.6) are required in both shipped presets and every shipped palette (test). Demo and Reference Level content uses only them (plus a Level preset's own slots where noted), so it renders without magenta under either preset and every blend.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Easing                                                | `EaseName`, `EASE_NAMES`, `ease` move unchanged from `@toyart/animation` to **`@toyart/core`** (animation re-exports the same bindings). Style transitions take any `EaseName`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Blend math                                            | One rule for everything: `v = lerp(v, layer, w · mask)` in vector space, OKLab for colors, shortest path for angles. Preset Blend = normalized weighted mean of presets. Discrete fields come from the heaviest contributor (ties: the later one). Variant branches (`post.dof.tiltShift.*`, `post.dof.stage.*`) blend **branch-locally** (only among contributors that have the branch; else branch defaults).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Enums become weights                                  | Every render-facing boolean/enum is a weight that fades, never a switch: `shading.mode` → `toonMix`, `outline.enabled`, each `outline.targets` member, `post.ao.enabled`, `post.bloom.enabled`, `post.dof.mode` (one-hot `off/tiltShift/stage`), `post.dof.focus` (`screen/depth`), `lighting.shadows.enabled`, `lighting.key.space`. This generalizes style-system.md's `toonMix` exception to all render-facing switches (ADR 0033). The one exception is `camera.projection`: three.js keys render objects by camera type, so it stays discrete and **cannot blend**; only `set` (and an instant Level style) may change it, and render treats that like a Quality switch (§4.1, TAE4012).                                                                                                                                                                                                                                                                                                                                                                                         |
| Where style is evaluated                              | System **`style.evaluate`** in **`postTick`** (after label `physicsWriteback`, before label `animation`). Transitions and layer fades count **Ticks**, so they are deterministic, replay identically and match headless. It keeps `previous` and `current` vectors; render lerps them by the Frame's interpolation alpha, like transforms.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Style API                                             | `createGame({ style })` accepts **`StyleSpec`** = `StylePresetId \| StylePreset \| { blend, overrides? }` (the exit-criterion shape). `game.style` keeps M01's shape (`preset`, `version`, `set`) and adds `transition`, `push` (Style Layers with priority and fade), `registry` (`register` named overrides, `registerPreset`, `registerPalette`), `vector`, `previousVector`, `paletteVector`, `layoutVersion`, `transitioning`, `layers()`. String palette ids (`"storybook/twilight"`) work; TAE4004 is retired.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Style Zones                                           | Component **`styleZone`** (box or sphere, `falloff` m, default 8, `style` = registered override id or Style Preset id, `weight`, `priority`) plus marker **`styleAnchor`** on the Entity whose position drives zones (the Player). Zones are Style Layers whose weight comes from the anchor's depth inside the shape. Plain data, so M04 Level JSON carries them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Per-Entity style                                      | Component **`styleOverride`** (style package) `{ family?, tint?, rimScale?, outline: auto\|always\|never }`; new render Component **`readability`** `{ role, blobShadow }` with `role` = `environment` (default when absent), `character`, `player`, `interactive`, `collectible`, `hazard` and `blobShadow` = `auto\|on\|off`. `mesh` keeps its M02 schema (so existing `mesh` data hashes as before).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Visual Components                                     | Core gains **`ComponentOptions.visual`** (default false). Visual Components hold presentation state, are excluded from the default `hashWorld` set and are never read by gameplay Tick Systems. M03's `readability`, `styleOverride`, `styleZone`, `styleAnchor`, `paperCutout`, `parallaxLayer`, `particleEmitter`, `feelPose` and every feel Component are visual, so the **M02 Input Recordings keep their State Hashes** (no regeneration).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Material model                                        | One **toy uber-material** class (`ToyMaterial extends MeshStandardNodeMaterial`, custom `ToyLightingModel`) for every Material Family. Sheen and clearcoat are **terms of the toy lighting model driven by uniforms**, not `MeshPhysicalNodeMaterial` features, so no family ever flips a physical-feature code path (ADR 0034; principles.md §5's "Physical on medium/high" is superseded). Roughness/metalness reach the shader as per-material uniforms; material numeric properties stay constant.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Materials and archetypes                              | STY-08's 8 archetypes are **Material Families** (glossary term kept). Two families are **appended** to `MATERIAL_FAMILIES`: `paintedMetal`, `glassMarble` (13 total; old `mesh.family` data stays valid). Each family has a fixed **detail recipe** (`speckle, bumps, fuzz, grain, weave, fiber, glints, brush, none`); style tunes only its `scale` and `strength` (uniforms). Materials are cached per **`family \| colorRef \| roleClass \| parallaxLayer \| rimScale`**, never per hex, so palette changes and blends are uniform writes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Graph count                                           | GPU programs are deduplicated by shader source (VERIFIED). three.js builds nodes per **render-object variant**, not per material (VERIFIED): graph (recipe × material class × kind) × `receiveShadow` × geometry attribute set × instanced × render context (scene pass, shadow pass, capture). The contract fixes the attribute sets (every cached geometry carries `outlineNormal`; every cutout geometry carries `edgeBand`, §6.1), so the program count is bounded by those variants, never by material count. Budget (live shader stages after warm-up, per reference Level, from the baseline manifest §13.3): **low ≤ 64, medium ≤ 96, high ≤ 128** (test-enforced).                                                                                                                                                                                                                                                                                                                                                                                                           |
| Outlines                                              | **Clip-space inverted hull on every Quality Preset** for gameplay roles (`character, player, interactive, collectible, hazard`), width in screen px at 1080 p (principles.md §7 wins over REN-09's "world units") with a 1 px floor, smoothed-normal attribute against cracks; per-role opacity from target weights through a uniform (hulls stay in the scene at opacity 0; style never toggles `visible`, because an object hidden at load has no build); color = base color with `L × darken`, `C × chroma` and the hue **pulled toward `outline.hueDeg` by `outline.huePull`** (0.5 in both presets), L ≥ 0.22. **Screen-space depth+normal edge pass** on `high` only, weighted by `outline.targets.environment` (ink lines; off in both presets). `low` keeps hulls for `player, collectible, hazard` only and has no edge pass (exit criterion). Hulls look the same on every Quality Preset (a Quality Preset never changes art direction). ADR 0036.                                                                                                                         |
| Post graph                                            | One `RenderPipeline` per Quality Preset, built once: scene pass (MRT `output`, `normal`, `emissive`, `floor` on `medium`/`high`) → AO (GTAO half-res), floored against the `floor` channel → edge ink (`high`) → DoF (tilt-shift and stage both built, three fixed blur levels, per-pixel radius → mix weights) → bloom (from the `emissive` channel only) → Neutral tone mapping (TSL, manual) → sRGB encode → FXAA (when the Quality Preset says so; it needs sRGB input) → grade (temperature, lift, gain in linear; saturation and contrast in OKLab around mid-grey) → vignette → grain (OKLab L, Tick-seeded, 24 fps) → L floor 0.22 → output. Effects a preset turns off are **weighted to 0**, effects a Quality Preset drops are **absent from its graph**. ADR 0035.                                                                                                                                                                                                                                                                                                        |
| Quality Presets                                       | `low`/`medium`/`high` are the **only** rebuild trigger (§8.4 table). `renderer.setQuality(level)` applies at the next Frame boundary, rebuilds shadow map, pass samples, post graph, material class, light pool and particle capacity, **pre-compiles them through the new scene pass (`scenePass.compileAsync(renderer)`) and renders the new pipeline once into an off-screen target** before the first Frame that uses them, applies the pixel ratio at the swap (the canvas keeps the last Frame meanwhile) and resolves. `quality: "auto"` = coarse pointer → `low`, else `high`, then a step-down monitor (mean Frame > 20 ms over 3 s → one level down, at most once per level, never up). URL `?quality=`.                                                                                                                                                                                                                                                                                                                                                                    |
| Lights                                                | Fixed **light pool** per Quality Preset (points 1/4/8, spots 0/1/2, plus key and back directional, plus hemisphere and ambient), always in the scene, unused slots at intensity 0. A `light` Entity spawning or despawning never changes the light count, so it never rebuilds lit materials (VERIFIED: adding a light rebuilds every lit material).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Sky and fog                                           | One `scene.backgroundNode` (world-direction gradient and screen-space gradient, mixed by `sky.screenSpace` weight; sun disc with its own camera-relative direction; noise clouds from Tick time) and one persistent `scene.fogNode` (`max(range, height)` factor, scaled by `fog.maxOpacity`), both set once per renderer. New preset sections `sky`, `fog`, `parallax`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Shadows                                               | Single directional map (cascades are M13), **texel-snapped** shadow camera, PCF, toon-banded through the lighting model; `shadow.intensity` follows the `lighting.shadows.enabled` weight. **Blob shadows** (instanced discs, one draw) always on, all Quality Presets, opacity and radius from the new `lighting.blobShadow` section. Cast shadow, blob and AO darkening together never go below `lighting.shadows.minBrightness` × the lit color (the `floor` MRT channel, §8.1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Paper Cutouts                                         | Component **`paperCutout`**: vector polygon (≤ 64 points) or a generated shape (`hill, cloud, bush, star, rect` from the `cutoutOutline` Generator), extruded with edge thickness (auto: 0.03 m up to 3 m tall, else 1 % of height, principles.md wins over REN-14's 2 mm), paper family front, lighter edge band, 1 px hull outline. Image cutouts (`*.cutout.json`) are M04. Component **`parallaxLayer`** `{ layer: 0..5 }` tints toward `horizon` from `style.parallax`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Particles                                             | **Analytic GPU particles** on both backends: the CPU writes one spawn record per particle, born at its emitting Tick (`particleBurst.tick`), into instanced attributes (ring buffer, drawn up to its high-water mark, dead slots collapsed); the vertex stage evaluates motion in closed form (gravity, drag, orbit) from Tick time. Frame-rate independent, deterministic for captures, no compute pass and no CPU fallback needed (compute was VERIFIED on both backends and stays available for a later VFX feature; features.md REN-15 text fixed, ADR 0041). Emitters are Components (`particleEmitter`); bursts are the event **`particleBurst`**. Presets from storybook.md's particle table; counts × `vfx.countScale` × Quality multiplier; colors from Palette Slots. Seeds and time come from Ticks.                                                                                                                                                                                                                                                                       |
| Animation feel                                        | `AnimationFeel` gains `motionScale`, `squash` (incl. airborne stretch and anticipation lean), `lean`, `locomotion` (incl. `fullSpeed`), `cutout` and `idle.bob*`, `idle.swayPeriodS`, `idle.spinDegPerS`, `idle.pulse*` (values §10.1). Feel Components (`squash`, `lean`, `jiggle`, `idleMotion`, `followThrough`, `toyLocomotion`, `cutoutMotion`) are evaluated by **`animation.feel` in `postTick`** into one derived Component **`feelPose`**, which render reads by name and **interpolates** like `transform` (ADR 0040). Deterministic Tick data, but **visual** Components: outside the default `hashWorld` set, so recordings keep their hashes; determinism tests hash them explicitly with `hashWorld(world, { components })`. M01 tweens on `mesh.offset` keep working (feelPose is a separate layer).                                                                                                                                                                                                                                                                   |
| Squash on landing                                     | Engine glue **`engine.feelTriggers`** (postTick) turns `characterLanded` / `characterJumped` into `squash(world, entity, "land" \| "jump", intensity)` for Entities with a `squash` Component. Landing intensity = `clamp((speed − 1) / (8 − 1), 0, 1)`; Diorama lands at 0.82, Storybook at 0.70 (exaggeration 0.6 vs 1.0), volume-preserving, pivot at the feet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Generator contract                                    | PROC-01 lives in **`@toyart/procgen`** (imports only core, worker-safe): `defineGenerator({ name, version, params, run(seed, params, input) })`, Resource **`generators`** (`GeneratorRegistry`). Ships `cutoutOutline@1` and `scatterPoints@1`. Render may import procgen (layering map change). PROC-12 detail is GPU TSL in render, with a version per recipe. ADR 0038; procgen errors get the new range **TAE79xx** (ADR 0038 supersedes ADR 0027's first-digit rule for this range).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Zero-recompile proof                                  | Three layers: (1) by construction (style code in render writes only `.value`, light/shadow reference properties and camera numbers; a Proxy stand-in test fails on anything else); (2) `renderer.stats` gains `programs`, `nodeBuilds`, `pipelinesCreated` (via `renderer.debug.onNodeBuilderCreated` and backend wrappers) and a **recompile guard** (TAE2013: an existing render object node-built a second time outside a Quality switch); (3) 2 s Diorama → Storybook, Storybook → Diorama and blend transitions, with a Frame rendered after every Tick, assert `nodeBuilds` and `pipelinesCreated` deltas of 0 and an unchanged `programs` in a Deno real-WebGPU test (skipped without an adapter) and in the SwiftShader e2e.                                                                                                                                                                                                                                                                                                                                                  |
| QA-04                                                 | The committed **`apps/sandbox/baselines/manifest.json`** fixes the cases, capture settings (640×360, 30 Ticks, device scale 1), thresholds, program and draw-call budgets and the Playwright version; **`apps/sandbox/e2e/browser_flags.ts`** pins the Chromium flags and the run fails with "regenerate baselines" when either differs from the manifest. `visual.e2e.ts` captures each reference Level × Quality Preset (6), a 50/50 blend (1) and **three negative controls** (all outlines off, the single gear outline off, soft shading) that MUST fail the comparator, with the **deterministic capture** mode (§11.6), and compares to `apps/sandbox/baselines/<backend>-<adapter>-<os>/*.png` with the in-repo OKLab comparator (`tools/visual/`): exact SHA-256 fast path, 3×3 binomial blur, pixel ΔE > 0.035, fail when > 0.3 % of pixels, > 6 % in the worst 32×32 tile, or mean ΔE > 0.006. Checklist pixel probes run on every matching case. Diffs go to `apps/sandbox/e2e/out/visual/`, uploaded by CI with `actions/upload-artifact@v7` (`if: always()`). ADR 0037. |
| Split view demo                                       | Three Games in three containers on one sandbox page (`?view=split`): Diorama, Storybook, and a Preset Blend driven by an HTML slider and an "animate" button (`game.style.transition`). Both presets carry **identical three-quarter `camera.*` numbers** (Diorama's) and the side-scroller numbers live only in `camera.sideScroller` (identical too), so a Diorama/Storybook blend never swings the camera and no pane pins it. Public API only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Acceptance probes                                     | Exit criterion 1: pure **`checkStylePreset`** (checklist items 4/5/6/7 for every shipped palette; item 6 against the preset's background slots and under a deuteranopia/protanopia simulation), pixel probes in `visual.e2e.ts`, then a human review recorded row by row in the milestone file. Exit criterion 5: **`deno task probe:fps`** (headed real-GPU Chromium, 1920×1080, WebGPU required, mean ≥ 58 fps and p95 ≤ 18.5 ms), result recorded in the milestone file.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Level style                                           | `LevelDefinition.style?: StyleSpec` and `styleTransition?: { durationS, ease }` (additive, like `perspective`): applied at Level load. The demo's Tabletop is Diorama, the shelves Storybook.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Not adopted (recorded so nobody re-opens them in M03) | Screen-space ID-edge outlines on medium/high (outlines would differ per Quality Preset); a public TSL extension API (`defineDetailNode`, `definePostPass`); Style Preset `version: 2`; `MeshPhysicalNodeMaterial` transmission for gel water (REN-17, M13); stepping style per Tick without interpolation; particle bursts through emitter Entities; reduceMotion deferred to M18; parallax look through fog only; micro-detail as Generators that output uniforms.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### 0.1 Probe results the design rests on

From the three.js research brief (probes `p1`–`p8`, `browser_probe.ts`):

| Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Consequence in this contract                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `uniform().value` change (float, color, in place) over 120 Frames: 0 node builds, 0 programs, 0 pipelines on WebGPU and WebGL2 (VERIFIED). A plain JS number passed to a TSL function is a constant; changing it rebuilds.                                                                                                                                                                                                                                                                                                                                                                       | Every style knob is a `uniform()`; no style value is ever passed as a JS number into a node factory (invariant U2, §6.6 lint-like test).                                                        |
| Material cache key: own numeric properties reduce to `value !== 0`; metalness 0 → 0.3 + `needsUpdate` = 1 build, 2 programs, 1 pipeline. `transparent` toggles a pipeline even without `needsUpdate`.                                                                                                                                                                                                                                                                                                                                                                                              | Material properties are fixed at creation (`metalness = 0.5`, `roughness = 0.5`, `transparent` fixed per material kind); values flow through `metalnessNode`/`roughnessNode` uniforms (§6.2).   |
| The engine's existing `ToonMaterials`: 33 materials over 11 families = 66 node builds but **4 GPU programs**; a 120-Frame lerp of every non-zero Diorama number through `applyStyle()`: 0 builds, 0 programs, 0 pipelines.                                                                                                                                                                                                                                                                                                                                                                         | Same-graph materials dedupe by source; the uber-material keeps that property per recipe (§6.1).                                                                                                 |
| `scene.fog` type change or a new `scene.fogNode`: 1 build per lit material. Fog uniforms: free. `scene.backgroundNode` first set: 1 build; uniform changes free.                                                                                                                                                                                                                                                                                                                                                                                                                                   | Fog and sky nodes are created once per renderer and never replaced (§7.5, §7.6).                                                                                                                |
| Adding any light: 1 build per lit material. Light color/intensity, `shadow.bias/radius/intensity`: free. `light.castShadow` on: 2 builds. `shadowMap.type` change: 1 per lit material.                                                                                                                                                                                                                                                                                                                                                                                                             | Fixed light pool per Quality Preset; key light always casts when the Quality Preset has a shadow map; style toggles shadows through `shadow.intensity` (§7.3).                                  |
| `RenderPipeline.outputNode` swap + `needsUpdate`: rebuild of the quad and every newly added effect; no LRU, so A → B → A compiles A again. A uniform weight of 0 rebuilds nothing but the passes still run.                                                                                                                                                                                                                                                                                                                                                                                        | Fixed union graph per Quality Preset; preset-disabled effects cost their passes (accepted, §16.6 budget); only Quality switches change the graph (§8).                                          |
| `gaussianBlur` sigma is build-time (kernel 3 + 2σ).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | DoF uses two fixed blur levels per Quality Preset and turns the per-pixel radius into mix weights (§8.2).                                                                                       |
| `toonOutlinePass` only outlines `isMeshToon*` materials and uses one color/width; box-like geometry with split normals cracks. Hull meshes cost +1 draw and +1× triangles per outlined object (90 → 133 draws for ~43 spheres).                                                                                                                                                                                                                                                                                                                                                                    | Own hull meshes with a smoothed-normal attribute, per-role opacity, only on gameplay roles (§7.1).                                                                                              |
| MRT normal + depth edges and GTAO run on WebGL2 SwiftShader; GTAO's WGSL is rejected by wgpu/naga in Deno.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | AO on `medium`/`high`, edge pass on `high`; the Deno GPU test runs on `low` and on `medium` with the harness replacing the AO stage by a pass-through (§16.2).                                  |
| `PassNode`/`BloomNode`/`GTAONode` are FRAME-updated: a second render in the same `frameId` reuses stale pass textures.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Capture advances the node frame before rendering the pipeline into its target (`frame_advance.ts`, §11.6).                                                                                      |
| `instancedArray` + `compute` + `Sprite.count`/`InstancedMesh` runs on WebGPU and on WebGL2 (transform feedback, 2048 particles, SwiftShader); WebGL2 forbids atomics and scatter writes.                                                                                                                                                                                                                                                                                                                                                                                                           | One particle code path, element-local updates only (§9.3).                                                                                                                                      |
| `billboarding()` returns a clip-space position (assign to `vertexNode`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Cutouts never billboard per Frame; `facing: "camera"` turns the Entity once at spawn (principles.md §5.2).                                                                                      |
| Same machine, fixed Frame count, SwiftShader WebGL2: capture hash identical 3/3 within a run and across browser launches, with MSAA, outlines, bloom, PCF and compute particles. Different Chromium flags → different hashes. TSL `time`, `FilmNode`, temporal AO/AA break determinism.                                                                                                                                                                                                                                                                                                            | Baselines per backend+OS key; all time inputs from the Tick uniform; no `time`, `film`, temporal filtering (invariant U6).                                                                      |
| `renderer.debug.onNodeBuilderCreated` fires before every node build on both backends; `renderer.info.memory.programs` is a **net** count that hides churn.                                                                                                                                                                                                                                                                                                                                                                                                                                         | Counters `nodeBuilds` and `pipelinesCreated` are cumulative; exit test checks deltas, not only the net count (§8.6).                                                                            |
| `renderer.compileAsync(scene, camera)` pre-builds pipelines for a **direct** render only; the next direct Frame had 0 builds. It compiles for the renderer's current target and MRT, while a `PassNode` has its own target, MRT and samples, which enter the render context `stateKey` and the render-object cache key: after it, the first `pipeline.render()` built the materials again, the shadow material and the pipeline quad (critique probe `c2_compile`). `scenePass.compileAsync(renderer)` (PassNode, three 0.187) covers the pass; only the quad was still built at the first render. | Quality switches, projection changes, Level prewarm and deterministic captures compile through the scene pass, then render once off screen inside the guard-exempt window (§8.5, §11.4, §11.6). |
| Node builds are per render-object cache key, not per material: material properties + geometry attribute set + `receiveShadow` + render context `stateKey` + lights/fog environment + instancing. One `MeshStandardNodeMaterial` got 8 builds (sphere; box with `receiveShadow` false; extra `edgeBand`; extra `outlineNormal`; all four again in a `pass()` + MRT) (critique probe `c1_guard`).                                                                                                                                                                                                    | Fixed geometry attribute sets (§6.1); the recompile guard watches render objects, not materials (§8.6); the program budget is stated per variant (§0 "Graph count").                            |
| An object with `visible = false` is skipped by `compileAsync` and the render list; made visible later, it built its material (1 build, 2 programs, 1 pipeline) (critique probe `c2_compile`).                                                                                                                                                                                                                                                                                                                                                                                                      | Style never toggles `visible`; hulls fade by opacity (§7.1). Only Quality switches and spawns change visibility.                                                                                |
| `PassNode`, `GTAONode` and `BloomNode` resize to `renderer.getDrawingBufferSize()` in every `updateBefore`; a manual size is overwritten (critique probe `c2_compile`).                                                                                                                                                                                                                                                                                                                                                                                                                            | Captures render through a capture `CanvasTarget` of the capture size (§11.6).                                                                                                                   |
| Camera type (`orthographic` / `perspective`) is part of the render context `stateKey` (RenderContexts.js).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `camera.projection` cannot blend (§4.1).                                                                                                                                                        |
| WebGPURenderer runs in Deno 2.9.5 with a fake canvas, a rAF polyfill and a `RenderTarget`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `packages/render/src/backend/gpu_test_harness.ts`; GPU tests `ignore` when `requestAdapter()` is null (§16.2).                                                                                  |

---

## 1. Invariants

M01's invariants 1–9 and M02's P1–P10 still hold. M03 adds these, each enforced by the test named in
brackets (§16).

- **U1. A style change never builds a node.** Nothing reachable from `style.set`, `transition`,
  `push`, a Style Zone, a Preset Blend weight or a palette change creates a material, assigns a node
  slot, sets `needsUpdate`, changes a cache-keyed material property, toggles `visible` on a rendered
  object, adds or removes a light, replaces `scene.fogNode`/`backgroundNode`, changes the camera type
  or changes the `RenderPipeline` graph. [`backend/style_write_audit_test.ts` (Proxy stand-in, full
  Diorama → Storybook → 50/50 and Storybook → Diorama sweeps); `backend/zero_recompile_gpu_test.ts`;
  `apps/sandbox/e2e/style_transition_*.e2e.ts`]
- **U2. Every style knob render uses is one uniform.** Render binds each Style Vector channel it
  reads to exactly one TSL `uniform` (or one light/shadow/camera reference property), created once
  per backend in `style_uniforms.ts`; no style value is passed as a JS number into a node factory.
  [`backend/style_uniforms_test.ts`: every bound channel maps to a uniform node; a grep test rejects
  `style.vector[` outside `style_uniforms.ts`, the lighting/camera appliers, pure `*_params.ts` and
  the Tick readers of §11.3 (`camera/active_camera.ts`, `engine/src/glue/camera_control_system.ts`)]
- **U3. Only Quality switches rebuild.** A render object (one object × material × render context,
  three.js `RenderObject`) is node-built at most once outside a Quality switch (§8.5, which also
  covers instant projection changes). Pipeline graph changes, shadow-map toggles, light-pool resizes
  and material-class swaps happen only inside a switch. A **new** render object builds only when its
  variant (graph × `receiveShadow` × attribute set × instanced × render context, §6.1) misses the
  node-builder cache, which happens at spawn, Level load and capture warm-up, never because of style.
  The recompile guard logs TAE2013 for a second build of an existing render object outside a switch.
  [`backend/render_counters_test.ts`; e2e guard log is empty after every scenario]
- **U4. Style is evaluated in Tick phases.** Time-based style changes (transitions, layer fades,
  zones) advance only in `style.evaluate` by the fixed Tick delta. Same build, Seed, input and style
  calls → identical Style Vectors per Tick, headless and in a browser. [`style/src/style_evaluate_test.ts`;
  `apps/sandbox/src/replay_test.ts` unchanged hashes across `step(n)` chunkings]
- **U5. Visual-only feel state is Tick data in visual Components.** `feelPose` is written only by
  `animation.feel` (postTick) and read only by render; no gameplay Tick System reads `feelPose`, a
  feel Component or any other visual Component (§2.1). Squash, lean, jiggle, locomotion and cutout
  motion are pure functions of Component data and Tick stamps. Visual Components are outside the
  default `hashWorld` set, so adding them to recorded Levels keeps every M02 State Hash.
  [`core/src/ecs/hash_world_test.ts` (visual excluded by default, included when listed);
  `animation/src/feel/feel_system_test.ts` (two Games, same inputs → equal
  `hashWorld(world, { components: FEEL_COMPONENT_NAMES })` per Tick); `apps/sandbox/src/replay_test.ts`
  (the M02 recordings pass unchanged); `engine/src/visual_reads_test.ts` (source scan: no file under
  `packages/physics/src`, `packages/input/src` or `packages/engine/src/glue` except
  `feel_triggers_system.ts` names a visual Component)]
- **U6. No wall clock in pixels.** Every time input to shaders (clouds, glints, emissive pulse,
  grain, particles) comes from the `toyart_tickTime` uniform = `(tick + alpha) · fixedDelta`. TSL
  `time`, `deltaTime`, `FilmNode`, temporal AO/AA and `frameId`-driven nodes are not used.
  [`backend/no_wall_clock_test.ts` greps `packages/render/src/backend/` for those names; visual e2e
  captures twice and compares bit-exact]
- **U7. Materials are keyed by references, not by values.** The toy material cache key is
  `family | colorRef | roleClass | parallaxLayer | rimScale` (colorRef = slot name or hex as authored).
  A palette or style change never re-keys a material. [`backend/materials/toy_materials_test.ts`]
- **U8. Light count is constant per Quality Preset.** The light pool is created on renderer start
  and on Quality switches only. [`backend/light_pool_test.ts`]
- **U9. What players see is what QA-04 captures.** `render.draw` and `capturePixels` both render the
  same `RenderPipeline`, a capture through a capture canvas target of its own size so every pass runs
  at the capture resolution (§11.6); debug draw is drawn after the pipeline and excluded from
  captures unless `{ debug: true }`. [`backend/capture_test.ts`; `visual.e2e.ts`; `apps/sandbox/e2e/capture.e2e.ts`
  (a Playwright canvas screenshot and a non-deterministic `capturePixels` at the same 640×360 size
  pass the comparator of §13.4)]
- **U10. Layering.** `style` imports only `core`; `procgen` imports only `core`; `animation` imports
  only `core` and `style`; `render` imports only `core`, `style` and `procgen`. Render reads
  animation's `feelPose` and physics' character data by Component name or through the existing
  late-bound seam, never by import. Engine's static graph stays free of `three` and Rapier.
  [`layering_test.ts`]
- **U11. Hot paths allocate nothing.** `style.evaluate` (with transitions, 8 layers and zones),
  `animation.feel`, the style-uniform upload and particle emission bookkeeping allocate nothing per
  Tick/Frame. [`deno task test:alloc` gates, §16.6]
- **U12. Baselines are reproducible or fail loudly.** A visual comparison runs only with the
  Playwright version and Chromium flags recorded in `apps/sandbox/baselines/manifest.json`; any
  mismatch fails the run with "browser setup changed: regenerate baselines". Each case is captured
  twice and the two captures MUST be byte-identical. The comparator MUST fail every negative-control
  case. [`visual.e2e.ts`; `tools/visual/visual_manifest_test.ts`]

---

## 2. Packages and file layout

```text
core  <-  style  <-  render  ->  procgen -> core
  ^   <-  input        ^
  ^   <-  animation ---+  (animation -> core, style)
  ^   <-  physics  (+ dynamic import of @dimforge/rapier3d-compat)
engine -> core, style, input, animation, physics, render, procgen   (editor: dynamic import only)
apps/sandbox, apps/demo -> @toyart/engine only (sandbox tests may also import packages' public mod.ts)
```

`ALLOWED_PACKAGE_IMPORTS` changes: `procgen: ["core"]` (new), `render: ["core", "style", "procgen"]`.
docs/architecture/overview.md's `procgen --> assets` edge stays a future edge (M11); in M03 procgen
imports only core. Every package keeps `mod.ts` as re-exports plus its `*Info` and `*Errors`.

Files over or near the ~300-line rule that M03 touches are split **first, by stream 0, without
behaviour change**: `render/src/backend/three_types.ts` (508), `render/src/backend/toon_material.ts`
(398), `render/src/backend/render_sync.ts` (399), `render/src/backend/render_backend.ts` (314),
`render/src/backend/camera_rig.ts` (325), `render/src/backend/lighting_rig.ts` (304),
`style/src/style_preset_schema.ts` (408), `style/src/style_preset.ts` (290; M03 adds eight
interfaces, so it becomes `style_preset.ts` + `style_preset_sections/*.ts` re-exported),
`engine/src/automation.ts` (489, DEV-06 exception kept; new methods go to new files).

### `packages/core/` (additions only, §2.1)

```text
src/ecs/component.ts               ComponentOptions.visual, ComponentDefinition.visual
src/ecs/hash_world.ts              default component set excludes visual Components
src/math/easing.ts                 moved unchanged from packages/animation/src/easing.ts (+ easing_test.ts)
```

### `packages/style/`

```text
presets/diorama.style.json         Diorama Style Preset (source of truth, §3.4)
presets/storybook.style.json       Storybook Style Preset (§3.5)
presets/style-preset.schema.json   GENERATED JSON Schema (deno task codegen; codegen:check)
src/style_preset.ts                types; re-exports src/style_preset_sections/*.ts (SkyStyle, FogStyle,
                                   ParallaxStyle, BlobShadowStyle, SquashFeel, CutoutFeel,
                                   SideScrollerCameraStyle, ... §3.1)
src/schema/*.ts                    stylePresetFields split per section (palette, lighting, shading,
                                   materials, outline_rim, post, camera, animation, living_vfx_audio_ui,
                                   sky_fog_parallax); style_preset_schema.ts re-exports + type assertion
src/families.ts                    MATERIAL_FAMILIES (+ paintedMetal, glassMarble), FAMILY_DETAIL_RECIPE,
                                   DETAIL_RECIPES, DetailRecipeId (§3.2)
src/presets/diorama.ts             imports the JSON, validates, deep-freezes -> dioramaPreset
src/presets/storybook.ts           same -> storybookPreset
src/presets/palettes.ts            shipped named palettes: "diorama", "storybook/meadow", "storybook/candy",
                                   "storybook/twilight" (§3.6)
src/presets/shared_slots.ts        SHARED_PALETTE_SLOTS, WHITE_SLOTS (§3.6)
src/style_color.ts                 StyleColor, PaletteKey, PALETTE_KEYS, resolveStyleColor (§3.1)
src/checks/check_style_preset.ts   checkStylePreset, oklchLightness, StyleCheckIssue (§3.7)
src/checks/readability_backgrounds.ts  READABILITY_BACKGROUNDS, READABILITY_EXCEPTIONS (§3.7)
src/checks/color_vision.ts         simulateColorVision (Machado 2009, severity 1) (§3.7)
src/vector/style_layout.ts         STYLE_LAYOUT, styleChannel(), StyleChannelKind (§4.1)
src/vector/oklab.ts                hexToOklab, oklabToHex, oklabToLinearSrgb, srgb8ToOklab (alloc-free
                                   variants; exported from mod.ts, used by tools/visual)
src/vector/encode_style.ts         encodeStyle (preset -> vector), encodeOverride (override -> vector + mask)
src/vector/decode_style.ts         decodeStyle (vector + discrete -> StylePreset)
src/vector/blend_vectors.ts        lerpMasked, weightedMean, lerpVectors (prev/current interpolation)
src/vector/palette_vector.ts       PaletteVector, palette slot index map
src/layers/style_stack.ts          the layer stack and its evaluation (§4.3)
src/layers/style_transition.ts     transitions (§4.4; curves from core's ease)
src/zones/style_zone.ts            Components styleZone, styleAnchor (§4.5)
src/zones/zone_weight.ts           pure zone weight math
src/style_override_component.ts    Component styleOverride (§4.6)
src/style_spec.ts                  StyleSpec, StyleBlendSpec, resolveStyleSpec (§4.2)
src/style_registry.ts              presets, named overrides, palettes (§4.7)
src/style_state.ts                 StyleState (M01 shape + additions, §4.8)
src/style_systems.ts               style.evaluate, style.debugDraw (§4.9)
src/style_events.ts                styleTransitionFinished
src/style_plugin.ts                createStylePlugin (+ options)
src/style_errors.ts                + TAE4005..4013, TAE4004 retired
tests next to each file; presets/diorama_test.ts and presets/storybook_test.ts read the doc tables
```

### `packages/procgen/` (stub becomes real)

```text
mod.ts
src/generator.ts               defineGenerator, Generator, GeneratorDefinition (§5)
src/generator_registry.ts      GeneratorRegistry, createGeneratorRegistry
src/procgen_plugin.ts          createProcgenPlugin -> Resource "generators"
src/generators/cutout_outline.ts   cutoutOutline@1
src/generators/scatter_points.ts   scatterPoints@1
src/procgen_errors.ts          TAE7901..7903
src/package_info.ts            dependsOn ["@toyart/core"]
```

### `packages/render/` (additions and splits)

```text
src/components/mesh.ts, camera.ts, light.ts   moved from components.ts unchanged (mesh schema unchanged)
src/components/readability.ts       readability { role, blobShadow } (visual)       (§7.1, §7.4)
src/components/paper_cutout.ts      paperCutout                                     (§9.1)
src/components/parallax_layer.ts    parallaxLayer                                   (§9.2)
src/components/particle_emitter.ts  particleEmitter                                 (§9.3)
src/components/felt_tufts.ts        feltTufts (cosmetic scatter)                    (§9.4)
src/components.ts                   re-exports (kept path)
src/particles/particle_presets.ts   PARTICLE_PRESETS, ParticlePresetName, ParticlePreset (pure)
src/particles/particle_burst.ts     event particleBurst, emitParticles()
src/particles/vfx_bindings.ts       STYLE_BINDINGS part: vfx.*                      (§6.6)
src/quality.ts                      QualitySettings (extended), qualitySettings, QUALITY_LEVELS (§8.4)
src/renderer.ts                     Renderer (+ quality, setQuality, autoQuality, stats fields, capture debug)
src/materials/toon_params.ts        reads the Style Vector (no StylePreset in hot path)
src/materials/family_params.ts      per-family uniform values (pure)
src/materials/detail_params.ts      DETAIL_RECIPE_VERSIONS, detail scale/strength mapping (pure)
src/materials/material_key.ts       materialKey(), RoleClass (pure)
src/materials/style_bindings.ts     STYLE_BINDINGS = concatenation of the per-area binding files (§6.6)
src/materials/material_bindings.ts  STYLE_BINDINGS part: palette, lighting, shading, materials, rim
src/outline/outline_params.ts       hull width/color/opacity math (pure)
src/outline/outline_bindings.ts     STYLE_BINDINGS part: outline.*
src/post/post_params.ts             post uniforms from vector + quality (pure)
src/post/dof_params.ts              per-pixel radius -> blur-level weights (pure)
src/post/grade_params.ts            grade math incl. OKLab saturation/contrast and the L floor (pure)
src/post/post_bindings.ts           STYLE_BINDINGS part: post.*
src/sky/sky_params.ts, fog_params.ts, sky_bindings.ts (STYLE_BINDINGS part: sky.*, fog.*)
src/cutouts/cutout_params.ts        edge thickness, edge color, outline px (pure)
src/cutouts/parallax_params.ts, parallax_bindings.ts (STYLE_BINDINGS part: parallax.*)
src/shadows/shadow_fit.ts           texel-snapped shadow camera (pure)
src/shadows/blob_params.ts          blob radius/opacity/ground height (pure)
src/camera/active_camera.ts         + selectUsedCamera, usedCameraYawDeg (old names kept as deprecated aliases)
src/camera/camera_bindings.ts       STYLE_BINDINGS part: camera.*
src/backend/three_types.ts          re-exports of the split files below
src/backend/three_types_core.ts, three_types_materials.ts, three_types_post.ts
src/backend/seams.ts                internal seams fixed by stream 0 (§17.2)
src/backend/style_uniforms.ts       StyleUniforms: channel -> uniform bindings, upload(alpha)  (§6.6)
src/backend/materials/toy_material.ts, toy_lighting_model.ts, toy_materials.ts, material_class.ts
src/backend/materials/detail/detail_node.ts + speckle.ts bumps.ts fuzz.ts grain.ts weave.ts fiber.ts glints.ts brush.ts
src/backend/outline/smooth_normals.ts, hull_material.ts, hull_meshes.ts, edge_pass.ts
src/backend/shadows/blob_shadows.ts
src/backend/light_pool.ts           (lighting_rig.ts uses it)
src/backend/sky_node.ts, fog_node.ts
src/backend/post/post_pipeline.ts, ao_stage.ts, dof_stage.ts, bloom_stage.ts, grade_stage.ts, fxaa_stage.ts
src/backend/quality/quality_controller.ts, auto_quality.ts, warm_up.ts (scene-pass compile + off-screen render)
src/backend/cutouts/cutout_geometry.ts, cutout_meshes.ts
src/backend/particles/particle_system.ts, particle_meshes.ts, particle_vertex.ts (vertex stage used by B's graphs)
src/backend/scatter/tuft_meshes.ts  feltTufts instanced render object                 (§9.4)
src/backend/render_counters.ts      nodeBuilds, pipelinesCreated, programs, recompile guard   (§8.6)
src/backend/frame_advance.ts        advance FRAME-updated nodes before a capture
src/backend/capture.ts              renders through the pipeline (changed)
src/backend/capture_target.ts       capture CanvasTarget per size                     (§11.6)
src/backend/adapter_info.ts, frame_times.ts, screen_rect.ts   renderer.adapter, frameTimes(), screenRect()
src/backend/rigs/*, camera_rig.ts   rigs read camera channels; snap/restore for captures (§11.3, §11.6)
src/backend/gpu_test_harness.ts     Deno real-WebGPU harness (test-only import)
```

### `packages/animation/` (additions)

```text
src/feel/feel_pose_component.ts      feelPose (derived output)                     (§10.2)
src/feel/squash_component.ts, lean_component.ts, jiggle_component.ts, idle_motion_component.ts,
         follow_through_component.ts, toy_locomotion_component.ts, cutout_motion_component.ts
src/feel/feel_amounts.ts             exaggeration and motionScale math (pure)
src/feel/squash_curve.ts             land/jump/impact/pickup/anticipate curves (pure)
src/feel/spring_motion.ts            lean, jiggle, follow-through spring steps (pure, core springStep)
src/feel/locomotion_curve.ts         hop, waddle, roll (pure)
src/feel/cutout_curves.ts            wobble, popIn, popOut, flip, fold, flutter (pure)
src/feel/idle_curve.ts               breath, sway, bob (pure)
src/feel/feel_triggers.ts            squash(), playCutout()
src/feel/feel_system.ts              animation.feel
src/feel/feel_components.ts          FEEL_COMPONENT_NAMES (the seven feel Components + feelPose)
src/easing.ts                        becomes `export { EASE_NAMES, ease, ... } from "@toyart/core"` (same bindings)
src/animation_plugin.ts              + Components and System
src/animation_errors.ts              + TAE5004, TAE5005
```

### `packages/engine/` (additions)

```text
src/game_options.ts           style: StyleSpec, generators, autoQuality       (§12.1)
src/url_options.ts            ?quality, ?style                                  (§12.2)
src/level.ts                  LevelDefinition.style, styleTransition            (§12.3)
src/glue/feel_triggers_system.ts   engine.feelTriggers                          (§12.4)
src/glue/reduce_motion.ts     built-in "reduceMotion" Style Layer               (§12.4)
src/glue/camera_physics_seam.ts    + groundBelow for blob shadows (§7.4)
src/glue/camera_control_system.ts  reads camera.pitchDeg / camera.sideScroller.pitchDeg channels (§11.3)
src/automation_style.ts       style(), setStyle(), quality(), setQuality(), renderInfo(), capturePixels(),
                              frameTimes(), screenRect() (§12.5; stream 0 stubs, stream E bodies)
src/visual_reads_test.ts      source scan for U5
src/dev/debug_overlay.ts      + rows quality, style, programs
src/resolve_options.ts        + procgen Plugin, style spec, quality
```

### `apps/sandbox/` and `apps/demo/` (additions)

```text
apps/sandbox/src/levels/reference/reference_diorama.ts, reference_storybook.ts,
    material_grid.ts, character_lineup.ts, kit_piece_set.ts, cutout_row.ts, reference_camera.ts (§13.1)
apps/sandbox/src/levels/reference/scheduled_bursts.ts   sandbox Component scheduledBurst + System (§13.1)
apps/sandbox/src/levels/parallax_backdrop.ts      parallax cutout layers (spawn data)
apps/sandbox/src/levels/platformer_storybook.ts   platformerCourse content + backdrop, style storybook (§13.2)
apps/sandbox/src/split_view.ts                    ?view=split: three Games              (§13.2)
apps/sandbox/src/style_controls.ts                blend slider + animate button (HTML)
apps/sandbox/baselines/manifest.json, README.md                                     (§13.3)
apps/sandbox/baselines/webgl2-swiftshader-linux/*.png   committed; baselines/local/ git-ignored
apps/sandbox/e2e/browser_flags.ts                 SWIFTSHADER_FLAGS (pinned; hello/platformer e2e import it)
apps/sandbox/e2e/visual.e2e.ts, checklist_probes.ts, style_transition_*.e2e.ts, quality.e2e.ts, capture.e2e.ts,
    split_view.e2e.ts
apps/sandbox/main.ts, index.html                  ?view=split dispatch
apps/sandbox/src/sandbox_plugins.ts               registers scheduledBurst
apps/sandbox/perf/fps_probe.ts                    deno task probe:fps (exit criterion 5, §16.1)
tools/visual/compare_images.ts, png_decode.ts, diff_image.ts, visual_manifest.ts,
    accept_baselines.ts (+ tests)                                                   (§13.4)
tools/docs/contract_snippets_test.ts              type-checks this document's Component/event blocks (§16.2)
apps/demo/src/levels/*.ts                         style per Level, families, roles  (§13.5)
apps/demo/src/systems/landing_rumble.ts           + landingPuff burst
apps/demo/src/systems/collect_gears.ts            + collectBurst burst, pickup squash, deferred despawn
apps/demo/src/systems/despawn_after.ts            demo Component despawnAfter + System (§13.5)
apps/demo/src/hud/quality_menu.ts                 HTML Quality Preset picker
```

### 2.1 `@toyart/core` additions

#### Visual Components

```ts
// packages/core/src/ecs/component.ts (additive)
export interface ComponentOptions<F extends Fields> {
  readonly doc: string;
  readonly fields: F;
  /**
   * Visual-only: the Component holds presentation state (feel, cutouts, particles, zones, readability).
   * It is excluded from the default hashWorld set and gameplay Tick Systems never read it. Default false.
   */
  readonly visual?: boolean;
}
export interface ComponentDefinition<N extends string = string, F extends Fields = Fields> {
  // ...M01 members
  /** True for visual-only Components (ComponentOptions.visual). */
  readonly visual: boolean;
}
```

`hashWorld` (M02 §3.5) changes only its default set:

| Call                               | Hashed Components                                  |
| ---------------------------------- | -------------------------------------------------- |
| `hashWorld(world)`                 | every registered Component whose `visual` is false |
| `hashWorld(world, { exclude })`    | that default set minus `exclude`                   |
| `hashWorld(world, { components })` | exactly the listed ones, visual or not             |

Only for the no-options call `hashWorld(world)`: an Entity that has at least one Component and only
visual ones is skipped entirely (its id is not encoded); an Entity with no Components at all is
encoded by id as in M02. With `{ exclude }` or `{ components }` every live id is encoded exactly as
in M02, so existing explicit-list hashes do not change. Everything else about the canonical
encoding is unchanged. Nothing else in core treats visual Components differently: they
serialize, query, validate and appear in `__toyart.entity()` like any other.

Rule for later milestones: a Component is visual only if no gameplay outcome can depend on it. A
visual Component that gameplay starts reading MUST lose the flag (and recordings are then regenerated).

#### Easing moves to core

`EaseName`, `EASE_NAMES`, `ease`, `easeCurveIO`, `curveIO` and `isEaseName` move unchanged from
`packages/animation/src/easing.ts` to `packages/core/src/math/easing.ts` and are exported from
`@toyart/core`; `@toyart/animation` re-exports the same bindings (no API change; existing imports keep
working). Reason: style transitions need the curves and `style` may import only core.

---

## 3. `@toyart/style`: schema additions, presets as JSON, palettes

### 3.1 `StylePreset` additions (additive; `version` stays 1)

Every field below is **required** in the `StylePreset` type and in the schema. The shape stays
`version: 1` because the project is pre-alpha and no presets exist outside the repo; ADR 0039 records
this. A Game that builds a custom preset from scratch uses `completeStylePreset(partial)` (§4.2),
which fills every missing field from Diorama.

```ts
// packages/style/src/style_color.ts
/** Palette fields a StyleColor may name besides Palette Slots. */
export type PaletteKey = "ink" | "shadowTint" | "aoTint" | "sky" | "horizon" | "bounce";
export const PALETTE_KEYS: readonly PaletteKey[];
/**
 * A color in style data outside `palette` that follows palette swaps: a hex ("#EAF4FF"), a
 * palette key ("horizon") or a Palette Slot id ("rim"). Same runtime type as core's ColorRef
 * (a string; schema field kind `field.color`), widened to accept palette keys.
 */
export type StyleColor = ColorRef;
/**
 * Pure. Resolution order: `#RRGGBB` as is; a PaletteKey -> `palette[key]`; else
 * `palette.slots[color]`; else throws TAE4002 (render catches, logs once per id, draws #FF00FF).
 */
export function resolveStyleColor(palette: Readonly<StylePalette>, color: StyleColor): Hex;
```

In both shipped presets and every shipped palette, the keys `ink`, `sky`, `horizon`, `bounce` equal
the slots of the same name and `shadowTint`/`aoTint` equal `shadow-tint`/`ao-tint` (test), so the
resolution order never changes a shipped color.

Fields widened from `Hex` to `StyleColor` in M03 (schema kind `field.hex` → `field.color`): `rim.color`,
`post.grade.lift`, `post.grade.gain`, `post.vignette.color`, every color in `sky` and `fog.color`.
Validation (TAE4001) requires every StyleColor of a preset to resolve against the preset's own palette.
Lighting colors (`lighting.key.color`, `hemisphere.*`, `ambient.color`, `back.color`) stay `Hex`.

```ts
// packages/style/src/style_preset.ts (additions only)

export interface StylePreset {
  // ...M01 sections unchanged...
  /** Sky gradient, sun disc and procedural clouds (REN-21). */
  sky: SkyStyle;
  /** Distance and height fog (REN-22). */
  fog: FogStyle;
  /** Atmospheric look of the side-scroller Parallax Layers L0..L5 (REN-21, storybook.md). */
  parallax: ParallaxStyle;
}

export interface LightingStyle {
  // ...M01 fields unchanged...
  /** Contact blob shadows under characters and props (REN-11); never switched off by quality. */
  blobShadow: BlobShadowStyle;
}

export interface BlobShadowStyle {
  /** Disc opacity at the center, 0..1. Diorama 0.35, Storybook 0.40. */
  opacity: number;
  /**
   * Disc radius as a multiple of the footprint width, the larger of the X and Z extents
   * (principles.md §4 "radius 0.6x footprint"; §7.4). 0.6.
   */
  radiusScale: number;
}

export interface ShadingStyle {
  // ...M01 fields unchanged...
  /** Painted edge highlight on convex edges, OKLab L (principles.md §6: +0.04). */
  edgeHighlight: number;
}

export interface MaterialFamilyStyle {
  // ...M01 fields unchanged; microDetail.recipe must equal FAMILY_DETAIL_RECIPE[family] or "none"
  // ("none" is encoded as detail strength 0 and never changes the graph, §6.1)...
  /**
   * Emissive term (absent = none): ADDED to the lit color as baseColor x intensity x pulse and
   * written to the bloom (emissive) MRT channel (§6.3, §8.1). pulsePeriodS 0 or pulseAmount 0 = steady.
   */
  emissive?: { intensity: number; pulsePeriodS: number; pulseAmount: number };
  /** Toon/soft specular weight 0..1 (principles.md §5 "+ spec" families 1, vinyl 1, others 0). */
  specularWeight: number;
  /** Glaze pooling in creases and toward the bottom, 0..1 (ceramic 1, others 0; principles.md §5). */
  glazePooling: number;
}

export interface OutlineStyle {
  // ...M01 fields unchanged...
  /** Opacity used for Entities with readability.role "player" (Diorama 0.8, diorama.md). */
  playerOpacity: number;
  /**
   * Fraction 0..1 of the shortest hue path from the base hue toward hueDeg (0.5 in both presets).
   * 1 = principles.md §7's literal "hue -> 280°", which draws vivid violet rings on gold and green.
   */
  huePull: number;
}

export interface RimStyle {
  // ...M01 fields unchanged except:
  /** Widened from Hex (Diorama "rim" slot #EAF4FF, Storybook "rim" slot). */
  color: StyleColor;
  /** smoothstep(mask[0], mask[1], keyN·L). Diorama [-0.2, 0.4], Storybook [-0.3, 0.3]. */
  mask: [number, number];
  /**
   * Rim multiplier for readability role "environment" (principles.md §7: optional on environment;
   * rim's job is separating characters). Diorama 0.3, Storybook 0.25.
   */
  environmentScale: number;
}

// PostStyle.grade: lift and gain widen to StyleColor; it gains:
//   /** White balance, -1..1; +0.04 = "+4 % warm" (diorama.md). rgb *= w / luminance(w), w = (1+t, 1, 1-t). */
//   temperature: number;
// PostStyle.vignette.color widens to StyleColor.
// PostStyle.dof "stage" branch gains:
//   /** Meters in front of z = 0 where foreground blur starts (storybook.md L0: +3 m). */
//   foregroundStart: number;

export interface SkyStyle {
  /** Gradient colors (blended in OKLab). */
  zenith: StyleColor;
  horizon: StyleColor;
  ground: StyleColor;
  /**
   * false: gradient by world view direction (Diorama); true: by screen height, top = zenith,
   * bottom = horizon (Storybook L6 backdrop). Blends as a weight.
   */
  screenSpace: boolean;
  /**
   * Sun disc in its own direction, camera-relative like the key light (azimuth from the camera's
   * backward direction, so 180 = straight ahead of the camera; elevation above the horizon).
   */
  sun: {
    enabled: boolean;
    color: StyleColor;
    sizeDeg: number;
    intensity: number;
    azimuthDeg: number;
    elevationDeg: number;
  };
  /** Procedural noise clouds in the sky gradient (cutout clouds are Paper Cutouts, not this). */
  clouds: { coverage: number; scale: number; speed: number; color: StyleColor };
}

export interface FogStyle {
  /** Fog color (both presets: "horizon"). */
  color: StyleColor;
  /** View distance where range fog starts / reaches maxOpacity, meters. */
  near: number;
  far: number;
  /** 0 = no fog at all (both factors scaled by it). */
  maxOpacity: number;
  /** Height fog: density per meter below baseHeight, falloff per meter above it. 0 = off. */
  heightDensity: number;
  heightFalloff: number;
  baseHeight: number;
}

/** One Parallax Layer's atmospheric look (storybook.md "Parallax layers"). */
export interface ParallaxLayerStyle {
  /** OKLab mix toward palette.horizon, 0..1. */
  tint: number;
  /** OKLab L offset added after tinting. */
  lightness: number;
  /** Contrast around the layer's mean lightness, 1 = unchanged. */
  contrast: number;
}

/** L0 (foreground) .. L5 (clouds); L6 (sky backdrop) is `sky`. */
export interface ParallaxStyle {
  l0: ParallaxLayerStyle;
  l1: ParallaxLayerStyle;
  l2: ParallaxLayerStyle;
  l3: ParallaxLayerStyle;
  l4: ParallaxLayerStyle;
  l5: ParallaxLayerStyle;
}

export interface CameraStyle {
  // ...M01 fields unchanged...
  /** Multiplies screen shake and roll on top of renderer.shakeScale; "reduceMotion" sets 0. */
  shakeScale: number;
  /**
   * The side-scroller rig's numbers, moved from CAMERA_RIG_DEFAULTS.sideScroller (M02 §18). The
   * three-quarter fields above are read only by the threeQuarter rig, these only by the sideScroller
   * rig. Both shipped presets carry identical values in both places (§3.4, §3.5).
   */
  sideScroller: SideScrollerCameraStyle;
}

/** Same keys and units as M02's CAMERA_RIG_DEFAULTS.sideScroller (§11.3 says how the rig reads them). */
export interface SideScrollerCameraStyle {
  fovDeg: number;
  distance: number;
  pitchDeg: number;
  near: number;
  far: number;
  verticalOffset: number;
  deadZoneHalfWidth: number;
  lookAhead: number;
  lookAheadBlendSeconds: number;
  lookAheadReverseDelaySeconds: number;
  groundFollowRate: number;
  airWindowHeight: number;
  airWindowBelow: number;
  fallLookDownAfterSeconds: number;
  fallLookDown: number;
  fallLookDownSeconds: number;
  boundsSoftStopSeconds: number;
  follow: SpringParams;
}

export interface AnimationFeel {
  // ...M01 fields unchanged (exaggeration, squashClamp, springs, idle)...
  /** Accessibility multiplier on every feel amount (squash, lean, bob, sway); "reduceMotion" sets 0.5. */
  motionScale: number;
  squash: SquashFeel;
  lean: { runDeg: number; skidDeg: number; spring: "bouncy" | "snappy" | "soft" };
  /** fullSpeed (m/s): the speed at which steps reach stepHz and lean reaches runDeg. */
  locomotion: {
    hopHeight: number;
    stepHz: number;
    fullSpeed: number;
    waddleDeg: number;
    rollDegPerMeter: number;
  };
  cutout: CutoutFeel;
  // idle gains: bobM: [number, number]; bobPeriodS: [number, number]; swayPeriodS: [number, number];
  //   spinDegPerS: number (collectibles, linear); pulseAmount: number; pulseHz: number (hazards)
}

/** Doc amounts at exaggeration 1 (storybook.md "Characters", principles.md §9). §10.1 applies them. */
export interface SquashFeel {
  land: {
    amount: number;
    overshoot: number;
    squashS: number;
    overshootS: number;
    settleS: number;
    minSpeed: number;
    fullSpeed: number;
  };
  jump: { stretch: number; relax: number; relaxS: number; settleS: number };
  /** Velocity-driven stretch while airborne: rise while moving up, fall while moving down. */
  airborne: { rise: number; fall: number };
  anticipate: { amount: number; durationS: number; leanDeg: number };
  impact: { amount: number; squashS: number; jitters: number; jitterS: number };
  pickup: { scale: number; upS: number; shrinkS: number };
}

export interface CutoutFeel {
  wobbleDeg: number;
  wobblePeriodS: number;
  popS: number;
  flipS: number;
  foldS: number;
  flutterHz: number;
  flutterDeg: number;
}

/** Shipped Style Preset ids. */
export type StylePresetId = "diorama" | "storybook";
```

Implementation note (stream 0): core's `field.color` accepts `#RRGGBB` or a kebab-case slot id, so
the camelCase palette keys `shadowTint` and `aoTint` do not validate as a `StyleColor` in preset
data; reference them by their slot ids `"shadow-tint"` / `"ao-tint"` (equal in every shipped
palette). `resolveStyleColor` itself accepts every `PaletteKey`. The lowercase keys (`ink`, `sky`,
`horizon`, `bounce`) work as written.

### 3.2 Material Families and detail recipes

```ts
// packages/style/src/families.ts
export type MaterialFamilyId =
  | "vinyl"
  | "glossyPlastic"
  | "clay"
  | "felt"
  | "wood"
  | "ceramic"
  | "fabric"
  | "paper"
  | "gelWater"
  | "collectible"
  | "emissive"
  | "paintedMetal"
  | "glassMarble"; // appended in M03

/** Documentation order; the two M03 families are appended so existing mesh.family data stays valid. */
export const MATERIAL_FAMILIES: readonly [MaterialFamilyId, ...MaterialFamilyId[]];

/** The fixed set of procedural detail graphs (PROC-12). One GPU program shape per recipe and Quality class. */
export type DetailRecipeId =
  | "none"
  | "speckle"
  | "bumps"
  | "fuzz"
  | "grain"
  | "weave"
  | "fiber"
  | "glints"
  | "brush";
export const DETAIL_RECIPES: readonly DetailRecipeId[];

/** Each family's detail recipe; style tunes scale and strength only (ADR 0034). */
export const FAMILY_DETAIL_RECIPE: Readonly<Record<MaterialFamilyId, DetailRecipeId>> = {
  vinyl: "speckle",
  glossyPlastic: "speckle",
  clay: "bumps",
  felt: "fuzz",
  wood: "grain",
  ceramic: "speckle",
  fabric: "weave",
  paper: "fiber",
  gelWater: "none",
  collectible: "glints",
  emissive: "none",
  paintedMetal: "brush",
  glassMarble: "glints",
};
```

The eight STY-08 archetypes map onto families as follows (§6.3 has the shading per family):

| STY-08 archetype | Material Family                             | Detail recipe                                     | Doc source                                            |
| ---------------- | ------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------- |
| plastic          | `glossyPlastic` (blocks), `vinyl` (figures) | `speckle`                                         | principles.md §5                                      |
| felt             | `felt`                                      | `fuzz` (fuzz normals + fiber flecks)              | principles.md §5, diorama.md felt recipe              |
| wood             | `wood`                                      | `grain` (stretched simplex 1:8, smoothstep bands) | principles.md §5                                      |
| paper/cardboard  | `paper`                                     | `fiber` (anisotropic noise + lighter edge band)   | principles.md §5, §5.2                                |
| clay             | `clay`                                      | `bumps` (2-octave fingerprint bumps)              | principles.md §5                                      |
| painted metal    | `paintedMetal` (new)                        | `brush` (stroke-aligned noise bands)              | principles.md §5 ("max 0.3"), PROC-12 "brush strokes" |
| fabric/yarn      | `fabric`                                    | `weave` (sine cross-hatch / V-knit)               | principles.md §5                                      |
| glass marble     | `glassMarble` (new)                         | `glints` (per-cell twinkle) + fresnel swirl       | this contract (TUNED)                                 |

Validation additions (TAE4001 problems): every family in `MATERIAL_FAMILIES` has a `materials` entry;
`microDetail.recipe` is `FAMILY_DETAIL_RECIPE[family]` or `"none"`; `metalness <= 0.3`;
`specularWeight`, `glazePooling`, `outline.huePull` in `[0, 1]`; `locomotion.fullSpeed > 0`;
`rim.mask[0] < rim.mask[1]`; `fog.near < fog.far`; `sky.sun.sizeDeg` in `[0, 20]`;
`squashClamp[0] <= 1 <= squashClamp[1]`; every `SquashFeel` duration ≥ 0; every `StyleColor` resolves
against the preset's own palette (§3.1). `SHARED_PALETTE_SLOTS` are not required of custom presets
(a test requires them of the shipped ones).

### 3.3 JSON assets and the generated schema

- `packages/style/presets/diorama.style.json` and `storybook.style.json` are the source of truth.
  `src/presets/diorama.ts` does `import json from "../../presets/diorama.style.json" with { type: "json" }`,
  runs `validateStylePreset` (throws TAE4001 at import if invalid, which the preset tests catch first)
  and exports `dioramaPreset = deepFreeze(json as StylePreset)`. Same for `storybookPreset`.
- `deno task codegen` additionally runs `tools/style_schema.ts`, which writes
  `presets/style-preset.schema.json` (JSON Schema 2020-12) from `stylePresetFields` (kinds, units as
  `description`, `minimum`/`maximum`, enums, required). `codegen:check` fails when it is stale. Each
  preset JSON starts with `"$schema": "./style-preset.schema.json"` (stripped by the validator).
- `presets/diorama_test.ts` keeps reading the palette and UI tables from `docs/art-style/diorama.md`;
  `presets/storybook_test.ts` reads the `storybook/meadow` palette column, the UI table and the toon
  numbers from `docs/art-style/storybook.md`.

Implementation note (review): `validateStylePreset` (and so `registerPreset`, `createStylePlugin({
presets })` and `set(presetObject)`) ignores a top-level `"$schema"` string and leaves it out of the
returned preset, so a parsed `*.style.json` registers as it is, not only through `loadPresetJson`.

### 3.4 Diorama (`diorama.style.json`): changes in M03 (STY-02)

Everything M01 shipped stays; these values change or appear:

| Path                               | Value                                                                                                                                                                                                                                 | Source                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `materials.vinyl.sheen.lighten`    | 0.15 (was 0, TODO)                                                                                                                                                                                                                    | TUNED ("base lightened")                                                                                        |
| `shading.specular.softness`        | 0.04 (unchanged; Diorama's soft lobe ignores it, the toon blob applies only toward `toonMix` 1, §6.3)                                                                                                                                 | diorama.md "no hard toon bands"                                                                                 |
| `shading.edgeHighlight`            | 0.04                                                                                                                                                                                                                                  | principles.md §6 painted edge highlight                                                                         |
| `lighting.shadows.aoStrength`      | 0.55 (was 0.65); the AO tint strength of the AO stage (§8.1)                                                                                                                                                                          | principles.md §3.4; GTAO's occlusion scale is `post.ao.intensity`                                               |
| `materials.*.specularWeight`       | 1: glossyPlastic, ceramic, gelWater, collectible, vinyl, paintedMetal, glassMarble; 0: clay, felt, wood, fabric, paper, emissive                                                                                                      | principles.md §5 "+ spec"; storybook.md characters                                                              |
| `materials.*.glazePooling`         | ceramic 1, every other family 0                                                                                                                                                                                                       | principles.md §5 ceramic recipe                                                                                 |
| `materials.*.microDetail`          | table below                                                                                                                                                                                                                           | principles.md §5 recipes                                                                                        |
| `materials.paintedMetal`           | `{ roughness 0.45, metalness 0.3, clearcoat { 0.3, 0.3 }, wrap 0.1, microDetail { brush, 0.01, 1 } }`                                                                                                                                 | TUNED within principles.md                                                                                      |
| `materials.glassMarble`            | `{ roughness 0.08, metalness 0, clearcoat { 1.0, 0.05 }, wrap 0.05, microDetail { glints, 0.015, 0.6 } }`                                                                                                                             | TUNED                                                                                                           |
| `materials.emissive.emissive`      | `{ intensity 2, pulsePeriodS 2, pulseAmount 0.15 }` (additive, so lamps outshine lit surfaces and bloom)                                                                                                                              | principles.md §5 (pulse 1.5–3 s); TUNED intensity                                                               |
| `lighting.blobShadow`              | `{ opacity 0.35, radiusScale 0.6 }`                                                                                                                                                                                                   | principles.md §4                                                                                                |
| `outline.widthPx`, `opacity`       | 2, 0.8 (integration retune, were 1.25, 0.6; see the note below the table)                                                                                                                                                             | diorama.md                                                                                                      |
| `outline.playerOpacity`            | 0.9 (integration retune, was 0.8; see the note below the table)                                                                                                                                                                       | diorama.md                                                                                                      |
| `outline.huePull`                  | 0.5                                                                                                                                                                                                                                   | TUNED (principles.md §3.3: no high-chroma complements side by side)                                             |
| `palette.slots.rim`                | `#EAF4FF` (new slot; M01's rim color)                                                                                                                                                                                                 | diorama.md rim row; `SHARED_PALETTE_SLOTS`                                                                      |
| `rim.color`                        | `"rim"` (was `#EAF4FF`; same color)                                                                                                                                                                                                   | §3.1                                                                                                            |
| `rim.mask`, `rim.environmentScale` | [-0.2, 0.4], 0.3                                                                                                                                                                                                                      | principles.md §7 (rim separates characters)                                                                     |
| `post.grade.temperature`           | 0.04                                                                                                                                                                                                                                  | diorama.md "+4 % warm"                                                                                          |
| `post.bloom.threshold`             | 0.15 (was 0.9; now a threshold on the emissive MRT channel, §8.1)                                                                                                                                                                     | principles.md §8 "only highlights and emissives"; TUNED                                                         |
| `post.grade.lift`, `gain`          | `#F4EEFF`, `#FFF6E8` (unchanged hex values)                                                                                                                                                                                           | diorama.md                                                                                                      |
| `post.vignette.color`              | `"ink"` (was `#3B3552` = the ink slot; same color)                                                                                                                                                                                    | principles.md §8                                                                                                |
| `post.dof` stage branch defaults   | (not present; branch-local defaults §4.3)                                                                                                                                                                                             | —                                                                                                               |
| `living.beatBop`                   | `{ enabled false, squash 0.92, fallbackBpm 110 }`                                                                                                                                                                                     | storybook.md (so a blend lerps from sane values)                                                                |
| `vfx`                              | scales 1, 1, 1 (TODO removed)                                                                                                                                                                                                         | TUNED                                                                                                           |
| `sky`                              | `{ zenith "sky", horizon "horizon", ground "bounce", screenSpace false, sun { enabled false, color "#FFF0D9", sizeDeg 3, intensity 0, azimuthDeg 180, elevationDeg 30 }, clouds { coverage 0, scale 25, speed 0.5, color "cream" } }` | diorama.md palette (sky, horizon, bounce)                                                                       |
| `fog`                              | `{ color "horizon", near 45, far 120, maxOpacity 0.35, heightDensity 0, heightFalloff 1, baseHeight 0 }`                                                                                                                              | TUNED (diorama.md horizon "distance haze on far Open World Streaming Rings"; invisible on a framed board, §7.6) |
| `parallax`                         | the Storybook values (unused top-down; keeps blends sane)                                                                                                                                                                             | storybook.md                                                                                                    |
| `camera` three-quarter fields      | unchanged M01 values: perspective, pitch 52°, yaw 0, roll 0, fov 22°, distance 28, lookAhead 1.2, follow `{120, 20, 1}`, near 1, far 120, deadZone `{1.0, 0.6}`, targetHeight 0.5                                                     | diorama.md; Storybook carries the same (§3.5)                                                                   |
| `camera.shakeScale`                | 1                                                                                                                                                                                                                                     | —                                                                                                               |
| `camera.sideScroller`              | exactly M02's `CAMERA_RIG_DEFAULTS.sideScroller` (values in §3.5)                                                                                                                                                                     | M02 §8.2 (no behaviour change)                                                                                  |
| `animation` additions              | §10.1 Diorama column                                                                                                                                                                                                                  | §10.1                                                                                                           |

Implementation note (integration): the art-style review found the gear unreadable without hue on
the Diorama felt (checklist item 6): `collectible` vs `felt-grass` is ΔL 0.12 by palette, so the
outline must carry it (diorama.md readability check), and at 1.25 px and opacity 0.6 its ring was
only 0.10–0.15 darker than the felt in the 1080 p reference capture (antialiasing spreads a thin
hull). Diorama's outline is now 2 px at opacity 0.8 (player 0.9), inside the principles.md ranges
(1–3 px, 0.6–1.0); the ring then measures 0.17–0.22 on every Quality Preset, and 0.06 with the
gear's outline off. diorama.md's outline row says the same.

Micro detail (both presets): vinyl `speckle 0.005/0.3`, glossyPlastic `speckle 0.005/0`,
clay `bumps 0.035/1`, felt `fuzz 0.002/1`, wood `grain 0.03/1`, ceramic `speckle 0.005/0.6`,
fabric `weave 0.007/1`, paper `fiber 0.001/1`, gelWater `none 1/0`, collectible `glints 0.015/1`,
emissive `none 1/0`, paintedMetal `brush 0.01/1`, glassMarble `glints 0.015/0.6` (`scale` in m =
feature size, `strength` 1 = the documented amplitude, e.g. ±0.05 L for wood grain).

### 3.5 Storybook (`storybook.style.json`, STY-03)

Values from storybook.md first, principles.md second, TUNED last.

```jsonc
{
  "$schema": "./style-preset.schema.json",
  "id": "storybook",
  "version": 1,
  "palette": { // = registered palette "storybook/meadow" (§3.6)
    "slots": {
      "sky-top": "#4FB3FF",
      "horizon": "#BFEAFF",
      "grass-cap": "#5BD14A",
      "grass-cap-shade": "#2E9E4F",
      "soil": "#E89B4F",
      "soil-pattern": "#C9733A",
      "block-accent": "#FFD23F",
      "hill-near": "#7DDB5A",
      "hill-far": "#A9E7A0",
      "cloud": "#F7FBFF",
      "cloud-shade": "#E3F3FF",
      "cream": "#FFF4DE",
      "flower-1": "#FF6FB5",
      "flower-2": "#FFE14D",
      "flower-3": "#8A7BFF",
      "hero-primary": "#E8333B",
      "hero-accent": "#3D7BFF",
      "collectible": "#FFC21A",
      "hazard": "#5E22A8",
      "hazard-stripe": "#FFF4DE",
      "shadow-tint": "#4B4FBF",
      "ao-tint": "#5A4FA8",
      "rim": "#FFFFFF",
      "ink": "#2B2457",
      "sky": "#4FB3FF",
      "bounce": "#FFE2B8",
      // Toy slots shared with Diorama (same names, Diorama L and hue, chroma x1.2 gamut-clamped:
      // "Storybook upper half of C", principles.md §3.1). Demo Levels and blends rely on them.
      // Exceptions, derived against this palette's hero-primary (OKLCH L 0.609, h 24.5) by
      // principles.md §3.5: felt-grass (ground) L 0.79, C 0.15 (env cap 0.16), ΔL 0.18;
      // coral L 0.79 (ΔL 0.18) and tomato L 0.44 (ΔL 0.17), so decor never reads as the hero.
      "warm-paper": "#F2E0C3",
      "warm-gray": "#BAA896",
      "light-wood": "#EAAD6A",
      "wood": "#CD7A35",
      "dark-wood": "#914E2A",
      "pebble-blue-gray": "#A7B4C1",
      "coral": "#FD9F81",
      "tomato": "#932415",
      "sunflower": "#FFC936",
      "sky-blue": "#59B9FC",
      "lavender": "#B698FD",
      "bubblegum": "#FF9DC4",
      "mint": "#7CEABE",
      "felt-grass": "#8BD06D"
    },
    "ink": "#2B2457",
    "shadowTint": "#4B4FBF",
    "aoTint": "#5A4FA8",
    "sky": "#4FB3FF",
    "horizon": "#BFEAFF",
    "bounce": "#FFE2B8"
  },
  "lighting": {
    "key": {
      "color": "#FFF6E5",
      "intensity": 2.6,
      "elevationDeg": 47,
      "azimuthDeg": 32,
      "space": "camera"
    },
    "hemisphere": { "sky": "#CDEBFF", "ground": "#FFE2B8", "intensity": 1.1 },
    "ambient": { "color": "#FFFFFF", "intensity": 0.2 },
    "back": { "color": "#FFFFFF", "intensity": 0.6, "elevationDeg": 30, "azimuthDeg": 180 },
    "shadows": {
      "enabled": true,
      "strength": 0.55,
      "minBrightness": 0.6,
      "softnessTexels": 3,
      "aoStrength": 0.55
    },
    "blobShadow": { "opacity": 0.4, "radiusScale": 0.6 }
  },
  "shading": {
    "mode": "toon",
    "wrap": 0.2,
    "bands": { "thresholds": [0.3, 0.68], "values": [0.62, 0.86, 1.0], "softness": 0.04 },
    "specular": { "threshold": 0.92, "softness": 0.03, "intensity": 0.45 },
    "gradient": { "top": 0.06, "bottom": -0.1, "hueShiftDeg": 8 },
    "edgeHighlight": 0.04
  },
  // diorama.style.json's materials section (13 families, §3.4) with one change:
  // collectible.emissive = { "intensity": 0.4, "pulsePeriodS": 0, "pulseAmount": 0 }
  // (storybook.md "bloom via emissive 0.4"). Toon bands use shading.wrap, not the family wrap (§6.3).
  "materials": "<as above>",
  "outline": {
    "enabled": true,
    "targets": ["collectibles", "hazards"],
    "widthPx": 1.5,
    "opacity": 0.9,
    "darken": 0.45,
    "chroma": 1.1,
    "hueDeg": 280,
    "huePull": 0.5,
    "playerOpacity": 0.9
  },
  "rim": {
    "power": 2.5,
    "intensity": 0.7,
    "color": "rim",
    "mask": [-0.3, 0.3],
    "environmentScale": 0.25
  },
  "post": {
    "ao": { "enabled": true, "radius": 0.4, "intensity": 0.45 },
    // threshold on the emissive MRT channel (§8.1), not on the lit color
    "bloom": { "enabled": true, "threshold": 0.1, "strength": 0.3, "radius": 0.5 },
    "dof": {
      "mode": "stage",
      "startDepth": 10,
      "fullDepth": 50,
      "maxBlurPx": 2,
      "foregroundBlurPx": 3,
      "foregroundStart": 3
    },
    "grade": {
      "saturation": 1.12,
      "contrast": 1.05,
      "lift": "horizon",
      "liftAmount": 0.02,
      "gain": "#FFFFFF",
      "gainAmount": 0,
      "temperature": 0
    },
    "vignette": { "intensity": 0.12, "smoothness": 0.6, "color": "ink" },
    "grain": 0
  },
  "camera": {
    // three-quarter rig numbers: identical to Diorama, so a blend never moves the camera
    "projection": "perspective",
    "pitchDeg": 52,
    "yawDeg": 0,
    "rollDeg": 0,
    "fovDeg": 22,
    "distance": 28,
    "lookAhead": 1.2,
    "follow": { "stiffness": 120, "damping": 20, "mass": 1 },
    "near": 1,
    "far": 120,
    "deadZone": { "width": 1.0, "depth": 0.6 },
    "targetHeight": 0.5,
    "shakeScale": 1,
    // storybook.md camera numbers (= M02 CAMERA_RIG_DEFAULTS.sideScroller); identical in Diorama
    "sideScroller": {
      "fovDeg": 20,
      "distance": 30,
      "pitchDeg": 4,
      "near": 1,
      "far": 400,
      "verticalOffset": 1.5,
      "deadZoneHalfWidth": 0.75,
      "lookAhead": 2.5,
      "lookAheadBlendSeconds": 0.6,
      "lookAheadReverseDelaySeconds": 0.25,
      "groundFollowRate": 3,
      "airWindowHeight": 2.5,
      "airWindowBelow": 1,
      "fallLookDownAfterSeconds": 1,
      "fallLookDown": 2,
      "fallLookDownSeconds": 0.4,
      "boundsSoftStopSeconds": 0.5,
      "follow": { "stiffness": 120, "damping": 20, "mass": 1 }
    }
  },
  "animation": "<§10.1 Storybook column>",
  "living": {
    "faces": true,
    "blinkIntervalS": [2, 6],
    "beatBop": { "enabled": true, "squash": 0.92, "fallbackBpm": 110 },
    "awakenTags": []
  },
  "vfx": {
    "gravityScale": 1,
    "sizeScale": 1,
    "countScale": 1,
    "palette": ["flower-1", "flower-2", "flower-3", "block-accent", "cream"]
  },
  "audio": {
    "reverb": { "decayS": 0.6, "wet": 0.1 },
    "buses": { "music": 1, "sfx": 0, "ui": 0, "ambience": -3 },
    "musicStyle": "bouncy-meadow"
  },
  "ui": {
    "radius": { "s": 10, "m": 16, "l": 24 },
    "borderWidth": 3,
    "depth": 4,
    "fontDisplay": "\"Fredoka\", \"Baloo 2\", system-ui, sans-serif",
    "fontBody": "\"Nunito\", system-ui, sans-serif",
    "colors": {
      "panel": "#FFFCF5",
      "border": "#2B2457",
      "primary": "#FF4D4D",
      "on-primary": "#2B2457",
      "secondary": "#3D7BFF",
      "on-secondary": "#FFFFFF",
      "success": "#2E9E4F",
      "warning": "#FFD23F",
      "danger": "#5E22A8",
      "text": "#2B2457",
      "focus": "#3D7BFF"
    }
  },
  "sky": {
    "zenith": "sky-top",
    "horizon": "horizon",
    "ground": "bounce",
    "screenSpace": true,
    // off: the 20° side-scroller frustum shows only elevations of about −14°..+6°, so a backdrop sun
    // would sit on the horizon; Games enable it with their own direction
    "sun": {
      "enabled": false,
      "color": "#FFF6E5",
      "sizeDeg": 3,
      "intensity": 1,
      "azimuthDeg": 172,
      "elevationDeg": 3
    },
    "clouds": { "coverage": 0, "scale": 40, "speed": 0.3, "color": "cloud" }
  },
  "fog": {
    "color": "horizon",
    "near": 60,
    "far": 400,
    "maxOpacity": 0,
    "heightDensity": 0,
    "heightFalloff": 1,
    "baseHeight": 0
  },
  "parallax": {
    "l0": { "tint": 0, "lightness": -0.08, "contrast": 1 },
    "l1": { "tint": 0, "lightness": 0, "contrast": 1 },
    "l2": { "tint": 0.08, "lightness": 0, "contrast": 0.85 },
    "l3": { "tint": 0.22, "lightness": 0, "contrast": 0.72 },
    "l4": { "tint": 0.4, "lightness": 0, "contrast": 0.61 },
    "l5": { "tint": 0.5, "lightness": 0, "contrast": 0.52 }
  }
}
```

TUNED in Storybook: `ao-tint` `#5A4FA8` (OKLCH hue 286, C 0.138, inside principles.md's 270–305 band),
`success` `#2E9E4F` and `warning` `#FFD23F` (palette slots; contrast checked by the UI table test),
the toy slots (Diorama L and hue, chroma × 1.2, except `felt-grass`, `coral` and `tomato`, which are
derived per palette against that palette's `hero-primary`, §3.6), `collectible.emissive`,
`rim.environmentScale`, `outline.huePull`, `post.bloom.threshold`, `fog`, `sky.clouds`, `sky.sun`. `ui.fontDisplay` stays the shared stack; storybook.md's
"Fredoka 700" is the weight the UI package (M05) applies to display text.

The three-quarter `camera.*` fields are Diorama's on purpose: storybook.md's camera numbers describe
the side-scroller rig, which reads only `camera.sideScroller`. A Storybook Level is a `sideScroller`
Perspective Level, so its picture is unchanged; a Storybook-styled top-down Level (split view pane 2,
the blend cases) uses the Diorama framing, which is what the comparison needs.

### 3.6 Named palettes (STY-09)

```ts
// packages/style/src/presets/palettes.ts
/** Full palettes registered by every style Plugin. A string `palette` override expands to one. */
export const SHIPPED_PALETTES: Readonly<
  Record<
    "diorama" | "storybook/meadow" | "storybook/candy" | "storybook/twilight",
    Readonly<StylePalette>
  >
>;
```

- `"diorama"` = `dioramaPreset.palette`; `"storybook/meadow"` = `storybookPreset.palette`.
- `"storybook/candy"` and `"storybook/twilight"`: storybook.md's candy/twilight columns for every
  slot the table lists (sky-top, horizon, grass-cap, grass-cap-shade, soil, soil-pattern, block-accent,
  hill-near, hill-far, cloud, cream, hero-primary, hero-accent, collectible, hazard, hazard-stripe,
  flower-1..3, shadow-tint, rim, ink; slot `sky` and `palette.sky` = sky-top, `palette.horizon` =
  horizon, `palette.shadowTint` = shadow-tint, `palette.ink` = ink), `cloud-shade` = cloud;
  `felt-grass`, `coral` and `tomato` are each palette's own (table below); every other meadow slot
  (`ao-tint`, `bounce`, the remaining toy slots) and `palette.aoTint`/`palette.bounce` are copied
  from meadow.
- Per-palette toy slots, derived against that palette's `hero-primary` (principles.md §3.5: the
  ground ΔL ≥ 0.15 from the hero and C ≤ 0.16; decor reds ≥ 30° of hue or ≥ 0.15 L from the hero),
  OKLCH (L, C, h) in parentheses (TUNED; `checkStylePreset` item 6 enforces the ground rule, §3.7;
  `palettes_test.ts` asserts the decor-red rule for every shipped palette):

  | Slot         | `storybook/meadow` (hero L 0.609, h 24.5) | `storybook/candy` (hero L 0.624, h 357.4) | `storybook/twilight` (hero L 0.712, h 22.8) |
  | ------------ | ----------------------------------------- | ----------------------------------------- | ------------------------------------------- |
  | `felt-grass` | `#8BD06D` (0.79, 0.15, 137)               | `#7CE2BD` (0.84, 0.11, 168)               | `#1C7B5A` (0.52, 0.10, 165)                 |
  | `coral`      | `#FD9F81` (0.79, 0.12, 38)                | `#F99C7C` (0.78, 0.12, 40)                | `#EA9D60` (0.76, 0.12, 58)                  |
  | `tomato`     | `#932415` (0.44, 0.15, 31)                | `#E9622E` (0.66, 0.18, 40)                | `#B2392B` (0.52, 0.16, 30)                  |
- Shipped palettes all define the same slot names (test), so palette blends and transitions never
  fall back to `MISSING_COLOR`.
- Colorblind-safe variants (A11Y-02) are M18; `checkStylePreset` (§3.7) checks the documented ΔL
  pairs, the hero against its backgrounds and the simulated color-vision ΔE for every shipped palette.

```ts
// packages/style/src/presets/shared_slots.ts
/**
 * Slot ids every shipped preset and every shipped palette defines (test-enforced; custom presets are
 * not forced). Content that uses only these slots renders without magenta under Diorama, Storybook,
 * every shipped palette and every blend. The demo and the Diorama Reference Level use only these.
 */
export const SHARED_PALETTE_SLOTS: readonly string[] = [
  "cream",
  "warm-paper",
  "warm-gray",
  "ink",
  "light-wood",
  "wood",
  "dark-wood",
  "felt-grass",
  "soil",
  "pebble-blue-gray",
  "coral",
  "tomato",
  "sunflower",
  "sky-blue",
  "lavender",
  "bubblegum",
  "mint",
  "hero-primary",
  "hero-accent",
  "collectible",
  "hazard",
  "hazard-stripe",
  "sky",
  "horizon",
  "bounce",
  "shadow-tint",
  "ao-tint",
  "rim",
];
/** "White" slots allowed up to L 0.99 by checklist item 4 (all others: L <= 0.97). */
export const WHITE_SLOTS: readonly string[] = [
  "cream",
  "cloud",
  "cloud-shade",
  "foam",
  "hazard-stripe",
];
```

Diorama gains only `rim` (§3.4); Storybook gains `felt-grass` and the toy slots (§3.5); candy and
twilight inherit them from meadow except their own `felt-grass`, `coral` and `tomato` (above).

### 3.7 Art-style checks as data (exit criterion 1)

```ts
// packages/style/src/checks/check_style_preset.ts
export interface StyleCheckIssue {
  /** Checklist item of docs/art-style/README.md, or "slots" (a required gameplay slot is missing). */
  readonly item: 4 | 5 | 6 | 7 | "slots";
  /** Palette id (or the preset id for its own palette) the issue was found in. */
  readonly palette: string;
  readonly path: string;
  readonly message: string;
}
/** Pure; never throws. Empty array = passes every data-checkable checklist rule. */
export function checkStylePreset(
  preset: StylePreset,
  options?: { readonly palettes?: Readonly<Record<string, StylePalette>> },
): StyleCheckIssue[];
/** OKLCH lightness of a hex color (pure). */
export function oklchLightness(hex: Hex): number;

// packages/style/src/checks/readability_backgrounds.ts
/**
 * What is actually behind the player, per preset id (docs/art-style readability tables). A slot
 * with "@l2" is compared after the parallax.l2 transform of §6.3 (tint, lightness, contrast).
 * A custom preset without an entry uses ["felt-grass"] when it defines that slot, else nothing.
 */
export const READABILITY_BACKGROUNDS: Readonly<Record<string, readonly string[]>> = {
  diorama: ["felt-grass", "sand-path"],
  storybook: ["horizon", "felt-grass", "hill-near@l2"],
};
/** Documented weak spots (storybook.md "Known weak spots and their fixes"); reported nowhere. */
export const READABILITY_EXCEPTIONS: readonly {
  readonly palette: string;
  readonly background: string;
  readonly reason: string;
}[] = [
  {
    palette: "storybook/twilight",
    background: "hill-near@l2",
    reason: "storybook.md: rim 0.7 and the back light outline the hero against the dusk hills",
  },
];

// packages/style/src/checks/color_vision.ts
/** Machado et al. 2009 simulation at severity 1 in linear sRGB, clamped; returns a hex (pure). */
export function simulateColorVision(hex: Hex, kind: "protanopia" | "deuteranopia"): Hex;
```

| Item                     | Rule (checked for the preset's palette and every palette in `options.palettes`)                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4 No pure black or white | every slot except `rim` (a light color, principles.md §7) and `WHITE_SLOTS` has L ≤ 0.97; `WHITE_SLOTS` have L ≤ 0.99; no slot is `#FFFFFF` or `#000000` except `rim`; the darkest slot has L ≥ 0.22                                                                                                                                                                                                                                                                                                                         |
| 5 Colored shadows        | `palette.shadowTint` hue 250–305°, C ≥ 0.08; `palette.aoTint` hue 270–305°; `lighting.shadows.minBrightness ≥ 0.55`; `lighting.shadows.strength` in 0.30–0.65                                                                                                                                                                                                                                                                                                                                                                |
| 6 Readable without hue   | ΔL(`hero-primary`, `hazard`) ≥ 0.15; ΔL(`hazard`, `collectible`) ≥ 0.25; ΔL(`hero-primary`, `collectible`) ≥ 0.12; ΔL(`hero-primary`, each `READABILITY_BACKGROUNDS` slot) ≥ 0.15 unless the `characters` outline target weight is 1 or a `READABILITY_EXCEPTIONS` entry names the pair (collectibles and hazards are outline targets in both presets, so they pass by outline); the three gameplay pairs keep OKLab ΔE ≥ 0.10 under `simulateColorVision` for protanopia and deuteranopia (principles.md §3.5 Verification) |
| 7 Gradient               | `shading.gradient.top` in [0.04, 0.08]; `shading.gradient.bottom` in [−0.12, −0.08]                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| slots                    | `REQUIRED_PALETTE_SLOTS` (M01) present                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Test (`checks/check_style_preset_test.ts`): `checkStylePreset(dioramaPreset)` and
`checkStylePreset(storybookPreset, { palettes: SHIPPED_PALETTES })` return `[]`; one synthetic
failure per rule, including a palette whose `felt-grass` sits 0.10 L from the hero and one whose
hero and hazard collapse under deuteranopia. (Measured for the shipped data: darkest slot twilight
`ink` L 0.246; shadow tints hue 276–300°, C ≥ 0.105; meadow `cream` L 0.970; hero vs backgrounds
Diorama 0.18 / 0.29, meadow 0.30 / 0.18 / 0.20, candy 0.32 / 0.22 / 0.26, twilight 0.16 / 0.19 and
0.13 for the excepted L2 hill; smallest simulated gameplay ΔE 0.16, candy hero/hazard under
protanopia.) Items 1–3 and 8–12 are covered by tests and the review in §16.1.

Implementation note (stream A): the readability backgrounds of a palette are looked up by the
palette id's family first (`"storybook/candy"` → `READABILITY_BACKGROUNDS.storybook`,
`"diorama"` → `.diorama`), then by the preset id, then the `["felt-grass"]` fallback, so
`checkStylePreset(storybookPreset, { palettes: SHIPPED_PALETTES })` checks the `"diorama"` palette
against Diorama's backgrounds. Preset-level rules (item 5's `lighting.shadows` part, item 7) are
reported once, under the preset id. `rim.mask[0] < rim.mask[1]` and the SquashFeel durations ≥ 0
of §3.2 are already schema rules (ascending range, `min: 0`), so the extra TAE4001 rules do not
report them twice.

---

## 4. `@toyart/style`: the Style Vector, blending, layers, transitions, zones

### 4.1 The Style Vector layout

```ts
// packages/style/src/vector/style_layout.ts
/** How a channel blends and what it holds. */
export type StyleChannelKind =
  | "scalar" // 1 float, linear lerp
  | "angle" // 1 float, degrees, shortest-path lerp
  | "color" // 3 floats, OKLab (L, a, b); converted to linear sRGB only when written to a uniform
  | "weight"; // 1 float, 0..1: a boolean, one enum member, or one member of an enum list

export interface StyleChannel {
  /** Schema path. Enum members: "post.dof.mode=stage"; list members: "outline.targets=hazards";
   *  tuples: "animation.squashClamp.0"; families: "materials.felt.roughness". */
  readonly path: string;
  readonly kind: StyleChannelKind;
  /** Index of the first float in the vector. */
  readonly offset: number;
  /** "post.dof.tiltShift" / "post.dof.stage" for branch-local channels, else undefined. */
  readonly branch?: string;
}

export interface StyleLayout {
  /** In schema-walk order; stable for a build (offsets are not persisted anywhere). */
  readonly channels: readonly StyleChannel[];
  /** Total floats. Test: <= 1024. */
  readonly size: number;
  /** Paths of discrete (string-valued) fields: fonts, musicStyle, microDetail recipes, vfx.palette,
   *  living.awakenTags, camera.projection, lighting.key.space is NOT discrete (weight). */
  readonly discrete: readonly string[];
  /** Paths of StyleColor fields (each has a color channel and a discrete reference). */
  readonly colorRefs: readonly string[];
}

/** Built once at module load from stylePresetFields. */
export const STYLE_LAYOUT: StyleLayout;

/** Offset of a channel. Unknown path: throws TAE4010 with did-you-mean. Call once and cache. */
export function styleChannel(path: string): number;
```

Generation rules (the schema walk in `style_layout.ts`):

| Field kind in `stylePresetFields`                                                                         | Channels                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `field.number`                                                                                            | `scalar`; `unit: "deg"` → `angle`                                                                                                                                                                 |
| `field.hex`                                                                                               | `color`                                                                                                                                                                                           |
| `field.color` (a `StyleColor`)                                                                            | `color` (OKLab of the reference resolved against the contributor's palette, §4.3) plus the reference string as a **discrete** field at the same path (`STYLE_LAYOUT.colorRefs` lists these paths) |
| `field.boolean`                                                                                           | `weight`                                                                                                                                                                                          |
| `field.enum`                                                                                              | one `weight` per member (one-hot); `camera.projection` is the exception: discrete and not blendable (below)                                                                                       |
| `field.list(field.enum)` (`outline.targets`)                                                              | one `weight` per member (membership)                                                                                                                                                              |
| `field.list(field.string)`, `field.string`                                                                | discrete                                                                                                                                                                                          |
| tuples / ranges `[n, n]`                                                                                  | two `scalar` (`.0`, `.1`)                                                                                                                                                                         |
| `field.variant` (`post.dof`)                                                                              | tag one-hot `weight`s plus every branch's fields (`branch` set)                                                                                                                                   |
| `field.optional(object)` (`lighting.back`, `shading.bands`, `specular`, `sheen`, `clearcoat`, `emissive`) | the object's fields, encoded from `ABSENT_VALUES` when absent                                                                                                                                     |
| `shading.bands`                                                                                           | `thresholds.0..3`, `values.0..4`, `softness` (padded exactly like M01's `toonParamsFromStyle`)                                                                                                    |
| `palette.slots`                                                                                           | not in the Style Vector; the Palette Vector (§4.1.1)                                                                                                                                              |
| `materials` record                                                                                        | `materials.<family>.<field>` for all 13 families                                                                                                                                                  |

`ABSENT_VALUES`: `back.intensity 0` (direction 30°/180°), bands values all 1 (thresholds 1),
`specular.intensity 0`, `sheen.amount 0`, `clearcoat.amount 0`, `emissive.intensity 0`,
`emissive.pulsePeriodS 1`, `emissive.pulseAmount 0`, `transmission 0`, `microDetail.strength 0`,
`wrap` absent = `shading.wrap`. A `microDetail.recipe` of `"none"` is encoded as
`microDetail.strength 0`; the graph always comes from `FAMILY_DETAIL_RECIPE`, so a blend between
presets that differ there is a uniform lerp, never a graph change (test in `encode_decode_test.ts`).

**`camera.projection` is not blendable.** three.js keys render objects by camera type (§0.1), so a
projection change rebuilds every render object. Rules: every contributor of a Preset Blend must
share one projection (`resolveStyleSpec`: TAE4012 thrown); `transition`, `push`, `setWeight` and a
static override whose resolved projection differs from the current base throw TAE4012; a Style
Zone whose layer sets a different projection logs TAE4012 (warn once per Entity) and contributes
nothing. Only `set` (and a Level `style` without `styleTransition`) may change it; render then runs
the Quality switch sequence for the current level (§8.5) with the new camera, so the change shows
after its pre-compile.

Implementation note (stream 0): branch fields are named `post.dof.<case>.<field>`, so the
tilt-shift focus weights are `post.dof.tiltShift.focus=screen` / `post.dof.tiltShift.focus=depth`
(the formulas' `w(post.dof.focus=depth)` means the latter); the tag weights are
`post.dof.mode=off|tiltShift|stage`. The palette fields other than `slots` (`palette.ink`,
`palette.shadowTint`, `palette.aoTint`, `palette.sky`, `palette.horizon`, `palette.bounce`) are
`color` channels; only `palette.slots` lives in the Palette Vector. `STYLE_LAYOUT.discrete` lists
the string fields (`id`, recipes, `camera.projection`, `living.awakenTags`, `vfx.palette`,
`audio.musicStyle`, fonts); the StyleColor reference paths are listed only in `colorRefs`. The
shipped layout has 544 floats.

#### 4.1.1 The Palette Vector

```ts
/** OKLab triples for every Palette Slot name known to the stack (union of all contributors). */
export interface PaletteVectorView {
  readonly values: Readonly<Float64Array>; // 3 floats per slot
  readonly previous: Readonly<Float64Array>;
  /** Slot index, or -1. Stable until layoutVersion changes. */
  indexOf(slot: string): number;
  readonly slotCount: number;
}
```

In the base `weightedMean`, each slot is averaged over the base presets that define it, with their
weights renormalized among them (like branch-local channels, §4.3); so a 50/50 Diorama/Storybook
blend shows Diorama's `canopy` and Storybook's `grass-cap` at full value. Above the base, a slot
missing from a layer or override keeps the value below it in the stack (style-system.md "palette
per slot (missing slots keep base)"); a slot defined by no contributor resolves to `MISSING_COLOR`
`#FF00FF` and logs TAE4002 once (M01 behaviour, now at the Palette Vector). Test:
`vector/blend_vectors_test.ts` (a slot defined by one of two base presets keeps its full value).

Implementation note (stream A): `TAE4012` for a Preset Blend compares only contributors with a
weight > 0 (a zero-weight entry contributes nothing). A slot that no contributor defines any more
(for example a Diorama-only slot after a transition to Storybook) is written as `MISSING_COLOR`
and TAE4002 is logged once per slot name at **debug** level: base switches drop such slots
routinely, and the content that references one is what render warns about. Slot names stay in the
Palette Vector (indices are stable until `layoutVersion` changes).

Implementation note (review): a number with unit `"deg"` is an `angle` channel only when its field
range covers a full turn (`max − min ≥ 360`: hues, yaws, azimuths, roll). Bounded magnitudes in
degrees (`camera.fovDeg`, pitches, elevations, `sky.sun.sizeDeg`, lean amplitudes) are `scalar`
channels, so a Preset Blend and a transition through the same weight agree on them. The vector keeps
angles unwrapped (continuous for render); `decodeStyle` (`style.preset`, `resolveStyleSpec`) moves
each angle by whole turns into its field's range, so a materialized style always validates.

### 4.2 Style specs and pure resolution (STY-04)

```ts
// packages/style/src/style_spec.ts
/** What a Game's style is: one Style Preset, or a Preset Blend with overrides. */
export type StyleSpec = StylePresetId | StylePreset | StyleBlendSpec;

export interface StyleBlendSpec {
  /** Style Preset id -> weight. Weights are normalized to sum 1; each must be finite and >= 0, the
   *  sum > 0 (TAE4005). Ids: shipped presets or presets registered with registerPreset. */
  readonly blend: Readonly<Record<string, number>>;
  /** Applied in order on top of the blend (palette may be a registered palette id). */
  readonly overrides?: StyleOverride | readonly StyleOverride[];
}

/** Pure: the materialized StylePreset of a spec (shipped registry unless one is given). */
export function resolveStyleSpec(spec: StyleSpec, registry?: StyleRegistry): StylePreset;

/** A full preset from a partial one: missing fields from Diorama, then validated (TAE4001). */
export function completeStylePreset(partial: StyleOverride & { id: string }): StylePreset;
```

`resolveStyle(base, overrides)` (M01) keeps its signature and behaviour; a string palette override now
expands to the registered palette instead of throwing (TAE4004 retired; unknown id: TAE4006).

### 4.3 Blending rules and the layer stack

The resolved Style Vector of a Frame is computed bottom-up:

```text
base     = weightedMean(presets of the base spec, normalized weights)      full mask
base     = lerpMasked(base, override_i, 1, mask_i)          for each static override, in order
base     = lerp(fromBase, toBase, ease(t))                  while a transition runs (§4.4)
v        = base
for layer in layers sorted by (priority, creation order):   zones, pushed layers, accessibility
  v      = lerpMasked(v, layer.values, layer.weight, layer.mask)
current  = v                                                 previous = last Tick's current
```

- `lerpMasked(v, x, w, mask)`: for every channel with `mask[c] = 1`: scalar/weight `v + (x − v)·w`;
  angle `v + d·w` with `d = ((x − v + 540) mod 360) − 180`; color: each OKLab component linearly.
- `weightedMean`: scalars, weights and colors are weighted sums; angles are summed as unit vectors
  and converted back with `atan2` (a weighted circular mean; equals the shortest-path lerp for two
  presets).
- **Branch-local channels** (`post.dof.tiltShift.*`, `post.dof.stage.*`): averaged only over
  contributors whose `post.dof.mode` is that branch, with their renormalized weights; if none has it,
  `BRANCH_DEFAULTS` (tiltShift = Diorama's values, stage = Storybook's). A masked override touching a
  branch lerps that branch only.
- **Discrete fields**: the value of the heaviest base preset (ties: the later key in `blend`), then
  each static override that sets it, then each layer that sets it **and** has weight ≥ 0.5, top-most
  wins. A transition switches discrete fields at `ease(t) >= 0.5`. `camera.projection` never
  differs among contributors (§4.1), so this rule never switches it.
- **StyleColor fields** (§3.1): each contributor resolves its own references against its own palette
  before the lerp (a base preset against its palette; an override or layer against the palette
  _after_ it is applied, i.e. the stack below plus its own `palette` changes). A static override,
  layer or zone whose `palette` changes a slot or a palette key also **re-resolves every StyleColor
  it does not set itself**: it takes the current discrete reference strings (`colorRefs`) of the value
  below it, resolves them against its resulting palette, and adds those channels to its mask with its
  own weight. So pushing `{ palette: "storybook/twilight" }` at weight 0.5 moves Storybook's rim
  (`"rim"`) halfway from `#FFFFFF` to twilight's `#FFD1E8`, and its lift (`"horizon"`) halfway to
  twilight's horizon. Reference strings themselves are discrete (heaviest contributor, ties later).
  A hex reference never moves with the palette.
- **Counts** (none in the M03 schema) would lerp then round.
- The materialized `preset` rounds nothing: the vector is `Float64Array`, so a single preset with no
  layers decodes to a preset `deepEqual` to its source (round-trip test; colors round-trip through
  OKLab to the same hex).

Implementation note (stream A): a palette-changing contribution re-resolves a reference it does not
set only when its own palette changes what the reference resolves to (it defines that slot, or sets
that palette key); otherwise the channel is left as it is below, which equals the literal rule for
every unblended base and avoids pulling a blended color toward one palette's value. The
materialized `preset` takes its discrete fields from the base template plus the overrides of the
layers with weight ≥ 0.5, except `camera.projection`, which always comes from the base.

Implementation note (review): with exactly two contributors, an angle of the Preset Blend base is
the shortest-path lerp from the first contributor by the second's share (what a transition through
that weight gives); the weighted circular mean applies from three contributors on.

### 4.4 Transitions (STY-05)

- `style.transition(spec, { durationS = 2, ease = "easeInOutSine" })` freezes the **current base**
  (including a running transition's in-between value) as `fromBase`, resolves `toBase` from `spec`,
  and lerps `fromBase → toBase` over `round(durationS / fixedDelta)` Ticks, starting at the next
  `style.evaluate`. Layers above the base keep applying during the transition.
- On completion the base spec becomes `spec`, the transition is dropped (no visual jump: `ease(1) =
  1`), and `styleTransitionFinished { id, kind: "transition", layer: "" }` is emitted in that Tick.
- `durationS: 0` behaves like `set` but at the next `style.evaluate` (Tick-aligned).
- `cancel()` makes the current in-between base the new base spec value (a frozen vector), no jump.
- `ease` is any core `EaseName` (§2.1; evaluated with core's `ease(name, t)`), default
  `"easeInOutSine"`. Every curve has `ease(0) = 0` and `ease(1) = 1`; overshooting curves (Back,
  Elastic, `springy`) extrapolate scalar, angle and color channels on purpose, while `weight`
  channels are clamped to 0..1 after the lerp. Unknown ease or `durationS < 0`/non-finite: TAE4009.
- Discrete fields (and StyleColor reference strings) switch at `ease(t) >= 0.5`, evaluated once per
  Tick, so an overshooting curve cannot switch them back and forth more than its curve crosses 0.5.

Implementation note (review): a transition with `durationS: 0` writes the new style into both
`vector` and `previousVector` (and both palette arrays) in the `style.evaluate` that applies it,
exactly like `set`, so render never lerps across the instant change.

### 4.5 Style Zones (STY-07)

```ts
// packages/style/src/zones/style_zone.ts
/** A volume that blends a style regionally (cave darker, meadow warmer). Axis-aligned in M03. */
export const StyleZone = defineComponent("styleZone", {
  doc:
    "Volume whose Style Layer weight rises from 0 at its border to `weight` at `falloff` meters inside.",
  visual: true,
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    /** Box: full size (m). Sphere: radius = size.x. Negative components count as 0 (zone_weight.ts). */
    size: field.vec3({ default: { x: 8, y: 8, z: 8 }, unit: "m" }),
    falloff: field.number({ default: 8, unit: "m", min: 0, doc: "0 = hard edge." }),
    /** A layer id registered with style.registry.registerLayer, or a Style Preset id (the full preset as a layer). */
    style: field.string({ default: "" }),
    weight: field.number({ default: 1, min: 0, max: 1 }),
    /** 0..99, added to the zone band (100). Higher draws later. */
    priority: field.integer({ default: 0, min: 0, max: 99 }),
  },
});

/** Marks the Entity whose transform.position drives Style Zones (the Player). Root Entities only. */
export const StyleAnchor = defineComponent("styleAnchor", {
  doc: "Marks the Entity whose position drives Style Zones (the Player).",
  visual: true,
  fields: {},
});
```

- Zone position = the zone Entity's `transform.position` (root Entities; rotation ignored in M03).
- Depth inside: box `min_axis(size/2 − |p − c|)`, sphere `size.x − |p − c|`; weight
  `= zone.weight · smoothstep(0, falloff, depth)` (`falloff = 0`: 1 inside, 0 outside).
- Anchor: the first `styleAnchor` + `transform` Entity in query order. None while zones exist, more
  than one, or a non-root anchor: TAE4008 (warn once per cause); without an anchor zone weights are 0.
- An unknown `style` id: TAE4007 warn once per Entity; the zone contributes nothing.
- Zones are Style Layers with `kind: "zone"`; they appear in `style.layers()`.

Implementation note (stream A): with several anchors the first in query order drives the zones
(TAE4008 warns once); a non-root anchor counts as none (weights 0). A zone layer is listed by
`layers()` with the id `"<style>@<entity id>"`. A zone whose layer fails validation against the
base (TAE4001) is warned once per Entity and contributes nothing, like an unknown id.

Implementation note (review): a zone's projection is compared with the base's every Tick (one
string compare), so after `style.set` switches `camera.projection` an existing zone whose style sets
the old projection stops contributing (TAE4012, warned once per Entity) exactly like a newly spawned
one, and contributes again when the projection switches back.

### 4.6 Per-Entity style (`styleOverride`)

```ts
// packages/style/src/style_override_component.ts
export const StyleOverrideComponent = defineComponent("styleOverride", {
  doc: "Per-Entity deviation from the Style Preset, read by render (style-system.md).",
  visual: true,
  fields: {
    family: field.optional(field.enum(MATERIAL_FAMILIES)), // replaces mesh.family / paperCutout family
    tint: field.optional(field.color()), // replaces mesh.color (ColorRef)
    rimScale: field.number({ default: 1, min: 0, max: 3 }), // quantized to 0.05 in the material key
    outline: field.enum(["auto", "always", "never"], { default: "auto" }),
  },
});
```

`outline: "always"` gives the Entity a hull at `outline.opacity` (or `playerOpacity` for players)
regardless of target weights (principles.md §3.5 "mandatory outline"); `"never"` removes it.

### 4.7 Registry

```ts
// packages/style/src/style_registry.ts
export interface StyleRegistry {
  preset(id: string): Readonly<StylePreset>; // TAE4003 with did-you-mean
  registerPreset(preset: StylePreset): void; // validated (TAE4001)
  palette(id: string): Readonly<StylePalette>; // TAE4006
  registerPalette(id: string, palette: StylePalette): void; // validated as a palette (TAE4001)
  layer(id: string): Readonly<StyleOverride>; // TAE4007
  register(id: string, layer: StyleOverride): void; // a named override (Style Zones, push by id)
}
export function createStyleRegistry(): StyleRegistry; // with shipped presets and palettes
```

Every `register*` call with an id that is already registered throws TAE4013 unless the new value is
`deepEqual` to the registered one (then it is a no-op, so Plugins may register idempotently).
Shipped ids (`"diorama"`, `"storybook"`, the shipped palettes, `"reduceMotion"`) can never be
replaced.

Implementation note (stream A): `registerPalette` validates the palette schema, kebab-case slot
ids and `REQUIRED_PALETTE_SLOTS` (TAE4001); it does not require the slots a preset's Style Colors
name, because a palette may be used with any preset.

Implementation note (review): the named-layer method is `registerLayer(id, layer)`, symmetric with
`registerPreset` and `registerPalette`; `register` stays as a deprecated alias with the same
behaviour until M04.

### 4.8 `StyleState` (Resource `style`, M01 shape kept)

```ts
// packages/style/src/style_state.ts
export interface StyleState {
  /** M01. The resolved style as a StylePreset. Frozen; materialized lazily at most once per version
   *  (allocates when the style changed). Engine hot paths read `vector` instead (U2, U11). */
  readonly preset: Readonly<StylePreset>;
  /** M01. Incremented in every style.evaluate that changed the vector or a discrete field, and by set. */
  readonly version: number;
  /** Incremented when the Palette Vector's slot index map changes (a new slot name appeared). */
  readonly layoutVersion: number;
  /** This Tick's resolved Style Vector (STYLE_LAYOUT). Never write. */
  readonly vector: Readonly<Float64Array>;
  /** Last Tick's vector; render lerps previous -> vector by the Frame alpha. */
  readonly previousVector: Readonly<Float64Array>;
  readonly paletteVector: PaletteVectorView;
  /** The current base: normalized blend weights by preset id, plus the number of static overrides. */
  readonly base: { readonly blend: Readonly<Record<string, number>>; readonly overrides: number };
  /** True while a transition or a layer fade is running. */
  readonly transitioning: boolean;
  /** Draw Style Zones with debug draw (style.debugDraw). Default false. */
  debugZones: boolean;

  /** M01, widened: replace the base at once (validated; a failure changes nothing). previous = current. */
  set(spec: StyleSpec, overrides?: readonly StyleOverride[]): void;
  /** Blend the base to `spec` over time (§4.4). */
  transition(spec: StyleSpec, options?: StyleTransitionOptions): StyleTransition;
  /** Add a Style Layer: an override object or a registered layer id (§4.3). */
  push(layer: StyleOverride | string, options?: StyleLayerOptions): StyleLayer;
  /** Every active layer, bottom to top. Allocates; not for per-Frame use. */
  layers(): readonly StyleLayerInfo[];
  /** The World's registry (shipped + Game presets, palettes, named layers). */
  readonly registry: StyleRegistry;
}

export interface StyleTransitionOptions {
  /** Seconds, >= 0, default 2; converted to round(durationS / fixedDelta) Ticks. */
  readonly durationS?: number;
  /** Any core EaseName (§2.1), default "easeInOutSine". */
  readonly ease?: EaseName;
}

export interface StyleTransition {
  readonly id: number;
  /** 0..1 eased progress; 1 when done. */
  readonly progress: number;
  readonly done: boolean;
  cancel(): void;
}

export interface StyleLayerOptions {
  /** Default: the registered id, else "layer-<n>". Must be unique among active layers (TAE4007). */
  readonly id?: string;
  /** Target weight 0..1, default 1. */
  readonly weight?: number;
  /** Default 200; zones use 100..199, accessibility layers 1000. */
  readonly priority?: number;
  /** Fade in from 0 (default: instant, at the next style.evaluate). */
  readonly blendIn?: StyleTransitionOptions;
}

export interface StyleLayer {
  readonly id: string;
  readonly weight: number;
  readonly released: boolean;
  setWeight(weight: number, options?: StyleTransitionOptions): void;
  /** Fade out (default instant) and remove; emits styleTransitionFinished kind "layerOut". */
  release(options?: { readonly blendOut?: StyleTransitionOptions }): void;
}

export interface StyleLayerInfo {
  readonly id: string;
  readonly kind: "layer" | "zone" | "accessibility";
  readonly weight: number;
  readonly priority: number;
}
```

- More than 32 active layers: TAE4011 (warn once), the lowest-priority ones are skipped.
- `set`, `transition` and `push` may be called inside or outside phases. Only `set` changes the
  vectors immediately; the others start at the next `style.evaluate`. Calls from DOM handlers (the
  sandbox slider) are therefore Tick-aligned too, but they are not recorded in Input Recordings.

Implementation note (stream A): a pushed layer reports `weight` 0 until the next
`style.evaluate` applies it (instant pushes included), matching "starts at the next
`style.evaluate`". `push("reduceMotion")` without a `priority` uses the accessibility priority
1000 (§11.7), so `game.style.push("reduceMotion")` lands in the accessibility band. Events:
`layerIn` is emitted when a `blendIn` fade finishes (pushes without `blendIn` emit none),
`layerOut` when a released layer is removed (always), and `setWeight` fades emit nothing; the
event `id` of a layer is its creation number. The internal `evaluate` takes the Tick's
`ctx.time` object, the zone and anchor Entities; weights and eased values live in one-element
`Float64Array` cells because V8 boxes a double passed across a non-inlined call or stored into an
object property (the reason core's `ease()` uses `curveIO`).

Implementation note (review): layer fades follow one rule: an omitted options object is instant
(`push` without `blendIn`, `setWeight(w)`, `release()`), and an options object without `durationS`
lasts 2 s like a transition. A released layer no longer holds its id: the same id can be pushed again
at once (also in the same Tick) while the old record fades out under its own uid; TAE4007 for a
duplicate id applies to layers that are not released. A failed call that rolled the Palette Slot
index back can no longer leave a stale slot index behind: references re-resolve when the index no
longer names their slot.

### 4.9 Plugin, Systems, events

```ts
// packages/style/src/style_plugin.ts
export interface StylePluginOptions {
  /** Default "diorama". */
  readonly style?: StyleSpec;
  /** M01: applied after the spec's own overrides. */
  readonly overrides?: readonly StyleOverride[];
  /** Extra Style Presets usable in blends by id. */
  readonly presets?: readonly StylePreset[];
  /** Extra named palettes. */
  readonly palettes?: Readonly<Record<string, StylePalette>>;
  /** Named layers (Style Zones and push by id). */
  readonly layers?: Readonly<Record<string, StyleOverride>>;
}
export function createStylePlugin(options?: StylePluginOptions): Plugin; // name "style"

export const StyleTransitionFinished = defineEvent("styleTransitionFinished", {
  doc: "A style transition or layer fade finished in this Tick.",
  fields: {
    id: field.integer({}),
    kind: field.enum(["transition", "layerIn", "layerOut"]),
    layer: field.string({ default: "" }),
  },
});
```

| System            | Phase       | Order                                                                   | Job                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ----------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `style.evaluate`  | `postTick`  | after label `physicsWriteback`, before label `animation`; label `style` | copy `vector` → `previousVector`, advance transitions and fades by one Tick, compute zone weights, evaluate the stack (§4.3), update discrete fields, bump `version`/`layoutVersion`, emit `styleTransitionFinished`. Allocation-free (U11). When nothing is timed and no zone weight changed, it only copies the vector (≤ 1024 floats). |
| `style.debugDraw` | `preRender` | —                                                                       | when `style.debugZones`: zone boxes/spheres (inner falloff shell dashed), Frame lifetime                                                                                                                                                                                                                                                  |

Registered in headless and browser Games alike (style is Tick data, U4).

Implementation note (stream 0): `style.evaluate` carries the label `styleEvaluate`, not `style`:
core forbids a label equal to a System's short name, and `render.style` exists (TAE1201). Nothing
references the label. `style.debugDraw` carries the trailing label `phaseEnd`, so it runs after
every render `preRender` System without naming render (render is absent in headless Games and in
render-free test Simulations).

---

## 5. `@toyart/procgen`: the Generator contract (PROC-01)

PROC-01 is pulled into M03 as the small contract PROC-12 and Paper Cutouts need. It lives in
`@toyart/procgen` because Generators must run in Web Workers later (README: no DOM, no three.js);
procgen imports only core.

```ts
// packages/procgen/src/generator.ts
import type { Fields, FieldsData } from "@toyart/core";

/** A Cosmetic Generator: named, versioned, pure. Output need not match across clients (ADR 0017),
 *  but MUST be identical for the same (seed, params, input) within one build. */
export interface GeneratorDefinition<F extends Fields, I, O> {
  /** camelCase, unique per registry. */
  readonly name: string;
  /** Generator Version, integer >= 1. Bump whenever the output for the same inputs changes. */
  readonly version: number;
  readonly doc: string;
  /** Parameter schema in core field.* terms (units, ranges, defaults). */
  readonly params: F;
  /** Pure: no Math.random, Date, performance.now, globals or I/O. Randomness only from
   *  `new SeededRandom(seed)` (core, ADR 0026). `params` arrive validated with defaults filled. */
  run(seed: number, params: Readonly<FieldsData<F>>, input: I): O;
}

export interface Generator<F extends Fields = Fields, I = void, O = unknown>
  extends GeneratorDefinition<F, I, O> {
  /** "<name>@<version>", e.g. "cutoutOutline@1". */
  readonly id: string;
}

/** Identity helper with validation of name (camelCase) and version (integer >= 1): throws TAE7902. */
export function defineGenerator<F extends Fields, I = void, O = unknown>(
  definition: GeneratorDefinition<F, I, O>,
): Generator<F, I, O>;

// packages/procgen/src/generator_registry.ts
export interface GeneratorRegistry {
  /** Duplicate name with a different object: TAE7903. */
  register(generator: Generator): void;
  has(name: string): boolean;
  /** Unknown: TAE7901 with did-you-mean. */
  get(name: string): Generator;
  /** Validates and default-fills params (core validateData; problems -> TAE7902), then run(). */
  run<O = unknown>(
    name: string,
    seed: number,
    params?: Readonly<Record<string, unknown>>,
    input?: unknown,
  ): O;
  /** name, version, doc of every registered Generator, sorted by name. */
  list(): readonly { readonly name: string; readonly version: number; readonly doc: string }[];
}
export function createGeneratorRegistry(generators?: readonly Generator[]): GeneratorRegistry;

// packages/procgen/src/procgen_plugin.ts
declare module "@toyart/core" {
  interface ResourceTypes {
    generators: GeneratorRegistry;
  }
}
/** Plugin "procgen": Resource "generators" holding the shipped Generators plus `generators`. */
export function createProcgenPlugin(
  options?: { readonly generators?: readonly Generator[] },
): Plugin;
```

Shipped Generators (version 1):

| Generator       | Params (field, default)                                                                                                                                      | Output                                                                                                                                                                                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cutoutOutline` | `kind` enum `hill\|cloud\|bush\|star\|rect` (`rect`); `width` m 0.05..200 (4); `height` m 0.05..200 (2); `points` integer 8..64 (24); `jitter` 0..0.3 (0.08) | Simple CCW polygon (`Vec2[]`, ≤ `points` vertices), pivot at bottom-center: lowest y = 0, x in `[−width/2, width/2]`. hill: half-ellipse with jittered radius; cloud: 3–5 overlapping arcs on a flat base; bush: 2–3 taller arcs; star: 5-point star resting on y = 0; rect: rounded rectangle, corner radius 8 % of the smaller side. |
| `scatterPoints` | `width`, `depth` m (8, 8); `density` per m² 0..100 (2); `minDistance` m (0.15); `jitter` 0..1 (0.8)                                                          | Jittered-grid points in `[−w/2, w/2] × [−d/2, d/2]` (cell = 1/√density), rejected below `minDistance`, row-major order. Used by render's `feltTufts` (§9.4; density × Quality `scatterDensity`).                                                                                                                                       |

PROC-12 detail is GPU work (§6.4): its recipes are TSL graphs in `@toyart/render` (they need three)
and carry their own Generator Versions in `DETAIL_RECIPE_VERSIONS` (render). Baking detail to
textures in workers (the other half of PROC-12's text) is deferred (§19).

Implementation note (stream D): `cutoutOutline` fits every generated shape exactly into
`[−width/2, width/2] × [0, height]` (the highest point reaches `height`); `rect` ignores the seed
and `jitter`; with `points` < 10 the star has four tips (a five-point star needs 10 vertices).
Hills and stars are radial polygons (strictly increasing angle), clouds and bushes the upper envelope
of overlapping circles (x-monotone), so every output is simple whatever the jitter.
`scatterPoints` rounds the column and row counts (`round(width·√density)`, not floor), so the count
tracks `density × area`, and gives a colliding point up to four seeded tries inside its cell before
dropping it.

---

## 6. `@toyart/render`: the toy uber-material, Material Families and detail recipes (STY-08, PROC-12)

### 6.1 One material class, a fixed set of graphs

```ts
// packages/render/src/backend/materials/ (internal; nothing here is exported from mod.ts)
/** Which graph a ToyMaterial uses; all materials with equal GraphKey have identical shader source. */
interface GraphKey {
  readonly recipe: DetailRecipeId; // from FAMILY_DETAIL_RECIPE
  readonly materialClass: "lite" | "full"; // low = lite, medium/high = full (§8.4)
  /** particle* kinds: the solid / cutoutFront graph with the particle vertex stage (§9.3), and a
   *  flat emissive graph; recipe is "none" for them. */
  readonly kind:
    | "solid"
    | "cutoutFront"
    | "cutoutEdge"
    | "particleSolid"
    | "particlePaper"
    | "particleEmissive";
}
class ToyMaterial extends MeshStandardNodeMaterial {
  /* colorNode, normalNode, roughnessNode, metalnessNode,
  emissiveNode set from the graph; setupLightingModel() returns ToyLightingModel; fog = true */
}
```

- The class keeps M01's approach (`MeshStandardNodeMaterial` + custom `LightingModel`), renamed
  `ToyMaterial` / `ToyLightingModel`; `toon_material.ts` is split into `toy_material.ts`,
  `toy_lighting_model.ts` and `toy_materials.ts` (the cache).
- Cache-keyed properties are **fixed at creation**: `roughness = 0.5`, `metalness = 0.5` (non-zero,
  so the key never flips), `transparent = false`, `side = FrontSide` (cutout kinds `DoubleSide`),
  `alphaTest = 0`, `vertexColors = false`. Actual roughness/metalness are `roughnessNode` /
  `metalnessNode` per-material uniforms (§0.1 recompile matrix).
- `materialClass` "lite" drops the sheen and clearcoat terms and the detail normal perturbation
  (albedo detail stays); it is the only graph difference between Quality Presets.
- Graph count per Quality class: 9 recipes × `solid` + `fiber` × 2 cutout kinds + 3 particle kinds,
  plus hull, blob, tuft (`fuzz` solid with the tuft vertex stage, §9.4), sky and post graphs. All
  toy graphs are built by stream B in `toy_material.ts`; the particle vertex stage is stream D's
  `backend/particles/particle_vertex.ts` (final signature stubbed by stream 0).
- **Render-object variants** (what three.js actually builds, §0.1): graph × `receiveShadow` ×
  geometry attribute set × instanced × render context. To keep the attribute sets fixed, every
  geometry from `geometry_cache.ts` carries `position`, `normal` and `outlineNormal` (computed at
  creation, outlined or not), and every cutout geometry additionally carries `edgeBand`. Render
  contexts: the scene pass (MRT on `medium`/`high`), the shadow pass, and the capture target.
  Programs are deduplicated by source (VERIFIED), so material count does not raise the program
  count; the budget (§0, manifest) counts live shader stages over these variants.

### 6.2 Uniforms of a toy material

Shared (`sharedUniformGroup("toyartStyle")`, one per backend, all bound to Style Vector channels by
`style_uniforms.ts`, §6.6): `toonMix`, `shadingWrap` (`shading.wrap`), `bandThresholds[4]`, `bandValues[5]`, `bandSoftness`,
`specularThreshold`, `specularSoftness`, `specularIntensity`, `shadowTint` (normalized to its
brightest channel), `shadowStrength`, `minBrightness`, `rimPower`, `rimIntensity`, `rimColor`,
`rimMaskLow`, `rimMaskHigh`, `gradientTop`, `gradientBottom`, `gradientHueShiftDeg`,
`edgeHighlight`, `horizon` (linear), `tickTime`.

Per material (plain `uniform()`s owned by the material, written by `ToyMaterials.applyStyle`):

| Uniform                                                           | Value                                                                                        |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `baseColor`                                                       | Palette Vector slot (OKLab → linear sRGB) for a slot colorRef; constant for a hex colorRef   |
| `roughness`, `metalness`, `wrap`                                  | `materials.<family>.*` (`wrap` absent → shading.wrap)                                        |
| `sheenAmount`, `sheenRoughness`, `sheenLighten`                   | `materials.<family>.sheen.*` (absent → 0)                                                    |
| `clearcoatAmount`, `clearcoatRoughness`                           | `materials.<family>.clearcoat.*` (absent → 0)                                                |
| `specularWeight`, `glazePooling`                                  | `materials.<family>.specularWeight`, `.glazePooling`                                         |
| `detailScale`, `detailStrength`, `detailSeed`                     | `materials.<family>.microDetail.*`; seed = `deriveSeed(0x70ad, family)` (ADR 0026), constant |
| `emissiveIntensity`, `emissivePulsePeriod`, `emissivePulseAmount` | `materials.<family>.emissive.*` (absent → `ABSENT_VALUES`: 0, 1, 0)                          |
| `rimScale`                                                        | `styleOverride.rimScale` × (`rim.environmentScale` for role class `environment`, else 1)     |
| `parallaxTint`, `parallaxLightness`, `parallaxContrast`           | `parallax.l<n>.*` for `parallaxLayer.layer = n`; 0 / 0 / 1 otherwise                         |

### 6.3 The toy lighting model (per light, then `finish`)

```text
wrapped   = saturate((N·L + wrap) / (1 + wrap))                     wrap = the family's wrap (§6.2)
bandIn    = saturate((N·L + shadingWrap) / (1 + shadingWrap))       the preset wrap the bands were tuned on
banded    = bandRamp(bandIn · keyShadow)                            key light; other lights: bandRamp(bandIn)
diffuse   = mix(wrapped, banded, toonMix) · (1 − 0.5 · metalness)
r         = mix(roughness, clearcoatRoughness, saturate(clearcoatAmount))
soft      = pow(saturate(N·H), 2 / max(r², 0.004) − 2) · (1 − r)    broad Blinn lobe (gel water, satin plastic)
toon      = smoothstep(t − s', t + s', N·H)                         t = specularThreshold,
                                                                    s' = specularSoftness + 0.1 · clearcoatRoughness
specular  = mix(soft, toon, toonMix) · specularIntensity · specularWeight · mix(1, baseColor, metalness)
                                                                                             (full class only)
sheen     = pow(1 − N·V, 2 + 6 · sheenRoughness) · sheenAmount · oklabLighten(baseColor, sheenLighten) · wrapped
                                                                                             (full class only)
finish (principles.md §3.4, unchanged from M01):
  s       = 1 − keyShadow · keyWrapped
  color   = diffuse · mix(1, shadowTint, shadowStrength · s)
  color   = max(color, litReference · minBrightness)
  color  += specular + sheen
  color  += rimColor · pow(1 − N·V, rimPower) · rimIntensity · rimScale · smoothstep(rimMaskLow, rimMaskHigh, keyN·L)
emissive  = baseColor · emissiveIntensity · (1 + emissivePulseAmount · sin(2π · tickTime / max(period, 0.001)))
            + glints (§6.4)       -> emissiveNode (three ADDS it to the lit color) and MRT channel `emissive`
floor     = litReference · minBrightness                            -> MRT channel `floor` (alpha 1), §8.1
parallax  = OKLab: mix(c, horizon, parallaxTint); L += parallaxLightness; L = 0.75 + (L − 0.75) · parallaxContrast
```

- Base color: M01's OKLab vertical gradient (`gradientTop/Bottom` by object-local height) plus the
  STY-02 hue shift: the bottom shifts `gradientHueShiftDeg` toward hue 270° (principles.md §6),
  plus the **painted edge highlight**: `L += edgeHighlight · smoothstep(10, 40, curvature) · convex`
  with `curvature = length(fwidth(normalWorld)) / max(length(fwidth(positionWorld)), 1e-4)` (1/m;
  a 1–4 cm bevel is 25–100) and `convex` = 1 when `dot(dFdx(N), dFdx(P)) + dot(dFdy(N), dFdy(P)) > 0`
  (TUNED; both material classes).
- Specular follows `specularWeight`, not clearcoat: wood (clearcoat 0.35, weight 0) has none, felt,
  clay, fabric and paper have none (felt "no specular", diorama.md), vinyl has the Storybook vinyl
  highlight. At `toonMix` 0 (Diorama) the highlight is the broad lobe; the thresholded blob
  (principles.md §5 "+ spec", threshold 0.92, softness 0.03) appears only as `toonMix` goes to 1.
- Toon bands read `bandIn`, so with `toonMix` 1 every family's terminator sits where storybook.md
  tuned it (wrap 0.2), while the soft path keeps the family wraps.
- Emissive is additive: a Diorama lamp (`emissive` family, intensity 2) outshines the lit surfaces
  around it and crosses the bloom threshold; Storybook's coin (`collectible`, intensity 0.4) gains a
  glow without darkening (§3.5).
- `transmission` (gelWater) is in the Style Vector but unused in M03; gel water renders as an opaque
  glossy family until REN-17 (M13).
- `glassMarble`: high clearcoat specular, rim, `glints`, and a fresnel "swirl" (two-tone OKLab hue
  rotation by `pow(1 − N·V, 1.5)`), no transmission (TUNED, §19 defers real refraction).

Implementation note (review): the emissive pulse reads a per-material phase uniform
(`emissivePulsePhase`, cycles) instead of `tickTime / pulsePeriodS`: `backend/tick_phases.ts`
integrates `1 / pulsePeriodS` per Tick (render.snapshot) and per Material Family, so a style
transition that moves the period never scrambles the pulse. While the period is constant the phase
equals `tickTime / pulsePeriodS` (whole cycles dropped). The `floor` property the lighting model
writes now reaches the post pipeline: the scene pass's `floor` MRT output is
`createToyFloorOutput` (§8.1).

### 6.4 Detail recipes (PROC-12)

Each recipe is a TSL function `(ctx: { position: positionLocal, normal, scale, strength, seed,
tickTime, viewDir }) => { albedoL: node, normal?: node }` in `backend/materials/detail/<recipe>.ts`.
Noise comes from `mx_noise_float`, `mx_fractal_noise_float` (octaves fixed per recipe as constants),
`mx_cell_noise_float`, `mx_worley_noise_float` on object-local position (no UVs, no textures, no
triplanar mapping needed). Amplitudes at `strength = 1` follow principles.md §5:

| Recipe    | Look                                                                                                                                                                         | Albedo                                              | Normal (full class) |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------- |
| `speckle` | cellular threshold 0.92, 3–8 mm dots; plus glaze pooling `−0.05 L · glazePooling · smoothstep(0.35, 0, h01)` toward the bottom third (h01 = object-local height 0..1)        | ±0.03 L                                             | —                   |
| `bumps`   | 2-octave simplex, 2–5 cm                                                                                                                                                     | —                                                   | 0.08                |
| `fuzz`    | HF value noise + sparse lighter fiber flecks (3 % coverage), 1–3 mm; plus low-frequency world-space simplex (scale 3 m): ±0.04 L and ±6° hue (diorama.md felt recipe step 1) | ±0.04 L                                             | 0.15                |
| `grain`   | simplex stretched 1:8 along local X, smoothstep bands, 1.5–4 cm                                                                                                              | ±0.05 L                                             | 0.04                |
| `weave`   | sine cross-hatch, 4–10 mm cell                                                                                                                                               | ±0.03 L                                             | 0.12                |
| `fiber`   | fine anisotropic noise, 0.5–2 mm; plus the cutout edge band (`edgeBand` attribute, +0.04 L)                                                                                  | ±0.02 L                                             | —                   |
| `glints`  | per-cell hash, 2 % of 1–2 cm cells twinkle with view and `tickTime`                                                                                                          | emissive 0.5–1.5 (into `emissive`, so glints bloom) | —                   |
| `brush`   | stroke-aligned stretched noise bands, 1 cm                                                                                                                                   | ±0.04 L                                             | 0.05                |
| `none`    | —                                                                                                                                                                            | 0                                                   | —                   |

```ts
// packages/render/src/materials/detail_params.ts (pure, exported)
/** Generator Version per detail recipe (PROC-01 rules: bump when pixels change; QA-04 report lists them). */
export const DETAIL_RECIPE_VERSIONS: Readonly<Record<DetailRecipeId, number>>; // all 1 in M03
```

### 6.5 The material cache

```ts
// packages/render/src/materials/material_key.ts (pure, exported for tests and tools)
export type RoleClass = "gameplay" | "environment";
export interface MaterialKeyParts {
  readonly family: MaterialFamilyId;
  readonly colorRef: ColorRef; // as authored: slot name or hex
  readonly roleClass: RoleClass; // gameplay = character, player, interactive, collectible, hazard
  readonly parallaxLayer: number; // -1 = none, 0..5
  readonly rimScale: number; // quantized to 0.05
  readonly kind:
    | "solid"
    | "cutoutFront"
    | "cutoutEdge"
    | "particleSolid"
    | "particlePaper"
    | "particleEmissive";
}
export function materialKey(parts: MaterialKeyParts): string;
```

`ToyMaterials` (internal): `acquire(parts) / release(material)`, reference-counted, idle cap 64 (M01).
`applyStyle(style, alpha)` writes every live material's per-material uniforms from the Style and
Palette Vectors (interpolated, §11.2); `setMaterialClass(cls)` swaps every material's graph (Quality
switch only, U3); `layoutVersion` changes re-resolve slot indices (CPU only).

### 6.6 Style uniform bindings

```ts
// packages/render/src/materials/style_bindings.ts (pure, exported for tests)
// STYLE_BINDINGS = [...MATERIAL_BINDINGS (materials/material_bindings.ts, stream B),
//   ...OUTLINE_BINDINGS (outline/outline_bindings.ts, B), ...POST_BINDINGS (post/post_bindings.ts, C),
//   ...SKY_BINDINGS (sky/sky_bindings.ts, C), ...CAMERA_BINDINGS (camera/camera_bindings.ts, C),
//   ...PARALLAX_BINDINGS (cutouts/parallax_bindings.ts, D), ...VFX_BINDINGS (particles/vfx_bindings.ts, D)].
// Stream 0 writes every part file with its final channel list, so the coverage test passes from day 1
// and each stream later edits only its own part.
/** Every Style Vector channel render consumes, and what it drives. */
export interface StyleBinding {
  readonly channel: string; // STYLE_LAYOUT path
  readonly target: string; // e.g. "uniform:toonMix", "material:roughness",
  // "light:key.color", "shadow:key.intensity", "post:bloomStrength",
  // "camera:threeQuarter.fovDeg"
}
export const STYLE_BINDINGS: readonly StyleBinding[];
/** Render-facing channels deliberately unused in M03 (e.g. materials.*.transmission). */
export const STYLE_CHANNELS_UNUSED_IN_M03: readonly string[];
```

`backend/style_uniforms.ts` (internal) creates every bound uniform once per backend and implements
`upload(style, alpha)`: if `style.version` and the Frame alpha leave the interpolated values
unchanged, it returns at once; otherwise it lerps `previousVector → vector` by alpha into a reused
`Float64Array` scratch (shortest path for angles, OKLab for colors), converts colors to linear sRGB
into reused `Color` objects and assigns `.value`s, then sets `group.needsUpdate = true` once.
Allocation-free (U11). Coverage test: every channel of the sections `palette`-derived, `lighting`,
`shading`, `materials`, `outline`, `rim`, `post`, `sky`, `fog`, `parallax`, `camera`, `vfx` is in
`STYLE_BINDINGS` or `STYLE_CHANNELS_UNUSED_IN_M03`, exactly once.

Implementation note (stream B), §6.1–§6.6:

- The `lite` class keeps the specular lobe without the clearcoat terms (§6.1 lists only sheen and
  clearcoat as dropped; the Storybook highlight is art direction, which a Quality Preset never
  changes), so §6.3's "(full class only)" applies to sheen and to the clearcoat part of specular.
  Specular and sheen are scaled by 1/π like M01's blob. The lighting model reads the graph's own
  base color (`diffuseColor`), so `metalness` acts only through `(1 − 0.5 · metalness)` and the
  specular tint; the Parallax Layer edit applies to that base color, before lighting.
- Graph kinds add `tuft` (§9.4) through `ToyMaterials.acquireTuft(parts)` /
  `tuftMaterials()` (stream D's `TuftMaterialSource`); the vertex stages come in through
  `new ToyMaterials(three, shared, { materialClass, particleStage, tuftStage, colors })`. Particle
  graphs use the material's (white) base color, because three multiplies the mesh's
  `instanceColor` into the diffuse color, and take their emission from the stage's `color` (else
  the `particleColor` attribute) times its `twinkle`. Cutout graphs read the `edgeBand` and
  `cutoutPattern` attributes (§9.1 note).
- The `floor` MRT channel: `createToyFloorOutput(three)` (`backend/materials/material_class.ts`)
  is the node for the scene pass's `mrt({ ..., floor })`: toy materials write
  `vec4(litReference · minBrightness, 1)` (the `toyartFloor` property set in `finish`), every other
  material `vec4(0)`; the pass must blend that attachment with the material blending so a blob
  shadow's alpha 0 keeps the value underneath (§7.4).
- `StyleUniforms` (`backend/style_uniforms.ts`) also has `setTickTime(seconds)` (writes
  `toyart_tickTime`), `revision` (increments on every real upload) and `writeLinearColor`; the
  shared group adds `ink` (blob shadows, edge ink) and `tickTime`. Every `uniform:` target of
  `STYLE_BINDINGS` is one shared uniform (test); the other targets read `frameVector`. The per-Frame
  style writes pass colors through arrays and color objects, never as double arguments, so the
  PERF-05 gate holds (`backend/color_math.ts`).
- The rim limit test (§16.0 STY-08 row) runs at each preset's own camera (`camera.pitchDeg`); the
  side-scroller rig's 4° grazing view is where the rim is meant to outline the ground. It and the
  other lighting-math checks live in `materials/toon_params_test.ts` against the scalar reference
  `materials/toy_lighting_math.ts`.

---

## 7. `@toyart/render`: outlines, rim, shadows, blob shadows, sky, fog (REN-09, REN-11, REN-21, REN-22)

### 7.1 `readability` and inverted-hull outlines (REN-09)

```ts
// packages/render/src/components/readability.ts
export type ReadabilityRole =
  | "environment"
  | "character"
  | "player"
  | "interactive"
  | "collectible"
  | "hazard";
export const Readability = defineComponent("readability", {
  doc:
    "Readability role of a mesh Entity: outline target, blob shadow, rim on environment, low-quality outline limits.",
  visual: true,
  fields: {
    role: field.enum(
      ["environment", "character", "player", "interactive", "collectible", "hazard"],
      { default: "environment" },
    ),
    blobShadow: field.enum(["auto", "on", "off"], {
      default: "auto",
      doc: "auto = on for every role except environment.",
    }),
  },
});
```

An Entity without `readability` has role `environment` and no blob shadow. `readability` is a
separate visual Component (not new `mesh` fields) so that `mesh` keeps its M02 schema and hash
(§2.1). Below, "role" means `readability.role`.

Role → `outline.targets` member: `character`/`player` → `characters`, `interactive` → `interactive`,
`collectible` → `collectibles`, `hazard` → `hazards`, `environment` → `environment`.

Hulls:

- Every Entity with a gameplay role (or `styleOverride.outline: "always"`) gets a hull child mesh at
  spawn (query hook): same geometry, `HullMaterial` (`MeshBasicNodeMaterial`, `BackSide`,
  `transparent: true`, `depthWrite: false`, fixed), `castShadow = receiveShadow = false`. It inherits
  the object's transform, `mesh.offset` and `feelPose`, so squash deforms the outline too.
- Clip-space extrusion along the smoothed `outlineNormal` attribute (computed once per cached
  geometry by averaging normals of coincident vertices, `smooth_normals.ts`):
  `px = max(widthPx · viewportHeight / 1080, 1)`,
  `clip.xy += normalize(nClip.xy) · px · (2 / viewportHeight) · vec2(viewportHeight / viewportWidth, 1) · clip.w`
  (constant screen width, scaled linearly from the 1080 p reference, principles.md §7, with a 1 px
  floor, TUNED, so an outline never shrinks to an invisible sub-pixel line on small viewports and in
  640×360 captures). Environment edges are the edge pass's job (§7.2), so REN-09's "world units,
  distance-scaled" text is fixed.
- Color: base color in OKLab → OKLCH with `L × darken`, `C × chroma` and the hue moved
  `huePull` (0.5) of the shortest path toward `hueDeg` (style-system.md "hue the outline is pulled
  toward"; a full move would put violet rings around gold coins and green props, principles.md
  §3.3); a base color with C < 0.01 gets the outline chroma `0.02 × chroma`. Never black: L floor
  0.22 (checklist item 4).
- Opacity: `(role === "player" ? playerOpacity : opacity) × w(outline.enabled) ×
  w(outline.targets=<target>)`; `styleOverride.outline: "always"` uses 1 for the two weights.
  **Style never toggles `visible`**: a hull hidden at load has no build and would build when a blend
  first shows it (§0.1). A hull whose opacity is below 0.001 collapses its extrusion to 0 and
  discards in the fragment stage; it still costs its draw (accepted; counted in the draw budget).
- Hulls exist for every gameplay role on `medium`/`high` and only for `player`, `collectible`,
  `hazard` on `low` (`qualitySettings().outlineRoles`); `styleOverride.outline: "never"` creates
  none. Hulls are created and removed only at spawn, despawn, a `readability`/`styleOverride` change
  (a new render object, first build) and inside a Quality switch (the switch warm-up builds them).
- One hull material per `(toy material key, role)`; its uniforms (`width`, `darken`, `chroma`,
  `hueDeg`, `huePull`, `opacity`) are bound like §6.6.

### 7.2 Screen-space edge pass (REN-09, `high` only)

In the post graph (§8.1), from the MRT view-space normal and the depth at ±1 texel (1080 p-scaled):
`edge = max(smoothstep(0.35, 0.45, 1 − dot(n, n_i)), smoothstep(0.015, 0.025, |Δz_i| · slope))` with
`slope = 1 / max(dot(n, viewDir), 0.25)` (no false edges on grazing ground planes, §0.1);
`color = mix(color, ink, edge · 0.3 · w(outline.enabled) · w(outline.targets=environment))`. Both
presets have the environment target off, so on `high` the pass is built but weighted to 0 (its cost
is a few taps in the composite; the MRT normal is shared with AO). `medium` omits it to save the
taps; environment ink lines are an optional extra of `high`, never a gameplay readability cue, so
this does not change art direction between Quality Presets.

Implementation note (review): the edge pass is built into every `high` graph
(`outline/edge_pass.ts` `createEdgeInkStage`, passed to `PostPipeline` by the browser backend;
`renderInfo().effects.edgePass` is true on `high`). It samples the MRT normal and the scene pass's
view Z at the four neighbours by re-evaluating those nodes with an offset UV (the TSL `getUV`
context). One reference texel is `max(1, H / 1080)` pixels. Its weight is the post uniform
`edgeWeight = 0.3 · w(outline.enabled) · w(outline.targets=environment)` (`post_params.ts` uses
`edgeInkWeight`), its ink the post uniform `ink`. Both shipped presets weight it to 0, so baselines
do not change; a style that turns environment ink on now shows it on `high`.

### 7.3 Directional shadows (REN-11)

- Key light `castShadow = (quality.shadowMapSize > 0)`, set at renderer start and on Quality switches
  only (U3); `PCFShadowMap`; `shadow.mapSize` from quality; `shadow.radius = lighting.shadows.softnessTexels`;
  `bias −0.0005`, `normalBias 0.02` (principles.md §4); `shadow.intensity =
  w(lighting.shadows.enabled)` (style turns shadows off without a rebuild).
- Shadow camera: fits the visible ground area + 4 m (M01) and is now **snapped to the shadow texel
  size** in light space (`shadows/shadow_fit.ts`, pure: `fitShadowCamera(frame, mapSize) →
  { center, halfExtent }` with `center` rounded to `2 · halfExtent / mapSize`), so shadows do not
  shimmer while the camera follows.
- Toon banding of cast shadows: `keyShadow` multiplies `wrapped` before `bandRamp` (§6.3), so with
  `toonMix = 1` shadows snap to the shadow band (storybook.md).
- Single map only; cascades are M13 (REN-11's Open World part, §19).

### 7.4 Blob shadows (REN-11)

- One `InstancedMesh` (unit disc, `MeshBasicNodeMaterial`, `transparent`, `depthWrite: false`,
  `polygonOffset −1/−1`), one draw for all blobs, on every Quality Preset.
- Instances: Entities with `mesh` and a `readability` whose `blobShadow` resolves to on (`auto` = on
  for every role except `environment`). Paper Cutouts get none.
- Color: `palette.ink`; alpha `lighting.blobShadow.opacity × smoothstep(0.5, 0.1, length(uv − 0.5))
  × (1 − smoothstep(0, 3, h))`, radius `radiusScale × max(size.x·scale.x, size.z·scale.z) × (1 + 0.1·h)`
  (footprint width, so 0.6 puts the contact ring just outside the feet; §3.1), `h` = height of the
  object's base above the ground (TUNED fade).
- Floor: blob discs are drawn in the scene pass before AO and write alpha 0 to the `floor` MRT
  channel (it keeps the surface's value), so on `medium`/`high` the AO stage's
  `max(c, floor)` also bounds blob plus cast shadow plus AO (checklist item 5). On `low` (no MRT, no
  shadow map, no AO) the blob alone darkens, and its alpha is clamped to `1 − minBrightness`, which
  keeps the result ≥ `minBrightness` × the lit color for any ink.
- Ground height: a grounded character uses `CameraPhysics.groundY` (M02 seam, no allocation); any
  other Entity uses a cached `CameraPhysics.groundBelow(origin, 50, entity)` result (new seam method,
  below), refreshed round-robin with **at most 8 casts per Frame** (airborne characters first).
  Without the seam (no physics): the object's own base height.

```ts
// packages/render/src/render_plugin.ts: CameraPhysics gains (engine implements it in camera_physics_seam.ts)
/** World Y of the first world-layer hit straight below `origin` within maxDistance, or null. */
groundBelow(origin: Readonly<Vec3>, maxDistance: number, ignore: EntityId | null): number | null;
```

### 7.5 Sky (REN-21)

`scene.backgroundNode` is set once per renderer (and rebuilt only on Quality switches, which change
the cloud octave count):

```text
dirY     = positionWorldDirection.y
world    = mix(mix(horizon, ground, smoothstep(0, −0.3, dirY)), zenith, smoothstep(0, 0.6, dirY))
screen   = mix(horizon, zenith, smoothstep(0.15, 0.95, screenUV.y.oneMinus()))   (screenUV.y = 0 at the TOP)
sky      = mix(world, screen, w(sky.screenSpace))
sky     += sunColor · sunIntensity · w(sky.sun.enabled) · smoothstep(cos(sizeDeg), cos(0.8·sizeDeg), dot(dir, sunDir))
           sunDir from sky.sun.azimuthDeg/elevationDeg relative to the Used Camera (like lighting.key.space "camera")
clouds   = smoothstep(1 − coverage, 1 − coverage + 0.15, fbm(dir.xz / max(dirY, 0.05) / scale + tickTime · speed))
sky      = mix(sky, cloudColor, clouds · step(0.0001, coverage))
```

`scene.background` color is also kept at `horizon` for clears. Paper Cutout clouds and hills (L4, L5)
are Entities, not sky.

Implementation note (review): clouds scroll by a `cloudOffset` uniform integrated per Tick from
`sky.clouds.speed` (`backend/tick_phases.ts`), not by `tickTime · speed`, so a speed transition moves
the clouds continuously; the offset equals `tickTime · speed` while the speed is constant.

### 7.6 Fog (REN-22)

One `scene.fogNode`, set once per renderer and never replaced (VERIFIED: replacing it rebuilds every
lit material):

```text
range   = smoothstep(near, far, viewZ)
height  = saturate(heightDensity · exp(−heightFalloff · (positionWorld.y − baseHeight)))
fogNode = fog(fogColor, saturate(max(range, height)) · maxOpacity)
```

Toy, hull, cutout and particle materials use fog; sky and blob shadows do not. Diorama's 45–120 m
range is distance haze for far Open World Streaming Rings (diorama.md `horizon`); at the framed
board camera (distance 28, pitch 52°, FOV 22°) every visible ground point is 25–34 m away, so the
reference Levels show no fog, which is intended. Storybook's `maxOpacity 0` leaves atmosphere to the
Parallax Layer tints. A `fog_params_test.ts` case asserts the Diorama factor is 0 for the reference
framing.

### 7.7 The light pool

`light_pool.ts` keeps `quality.maxLocalLights` `PointLight`s and `quality.maxSpotLights` `SpotLight`s
in the scene from renderer start (and rebuilds them only on Quality switches, U8). Each Frame
`selectNearestLights` (M01) assigns the nearest `light` Entities to pool slots; unused slots get
intensity 0. The key light, the back light (intensity 0 when `lighting.back` is absent), the
hemisphere and the ambient light are always present. A `light` Entity of a kind with no pool slot on
the current Quality Preset (spots on `low`) is not drawn.

Implementation note (stream B), §7.1–§7.4 and §7.7:

- Hulls: the outline color is computed on the CPU per hull material each Frame with the §7.1
  formula (`outline/outline_params.ts`) from the toy material's interpolated base color, and
  written to the hull's color uniform; `outline.widthPx` is one shared width uniform; the extrusion
  and the 1 px floor run in the vertex stage. Hull materials are keyed by toy material key, role
  and `always`; the discard below opacity 0.001 is a fixed `alphaTest` of 0.001. Render sync owns
  the hulls (`sync.hulls`, `HullsApi`) and the blob shadows (`sync.blobs`); a Quality switch calls
  `sync.applyQuality(settings)` (hull roles, blob alpha clamp).
- Edge pass: `createEdgeInkStage(tsl)` (`backend/outline/edge_pass.ts`) returns the pipeline's
  `EdgeInkStage` (`{ color, normal, viewZ, weight, ink } → node`; weight and ink are the post
  uniforms, see the §7.2 implementation note); `viewDir` is the view axis (exact enough at the
  presets' narrow fields of view) and depth differences are relative (`|Δz| / z`), so the
  thresholds hold at every distance.
- Shadow fit: the center is snapped on all three light-space axes (the depth axis too), so a camera
  that moves less than half a texel keeps exactly the same center. `LightingRig.applyQuality`
  (key `castShadow`, map size, pool size) is the only place those change. The back light uses the
  key's camera-space weight.
- Blob shadows: capacity 1024 instances; `hasFloorChannel` is `quality.ao !== "off"` (the `floor`
  MRT exists on medium/high).
- Light pool: pool lights never cast shadows, because toggling `castShadow` builds every caster's
  shadow material (§0.1); the `light.castShadow` field is ignored in M03.
- `render.sync` and `render.lights` share one Frame input, `SyncFrame` (`LightsFrame` is an alias):
  `{ style, uniforms, alpha, tick, origin, aim, cameraYawDeg, visibleHalfExtent }`; render sync no
  longer reads `style.preset`.

---

## 8. `@toyart/render`: post pipeline and Quality Presets (REN-12, REN-13, REN-23)

### 8.1 The post graph per Quality Preset

`backend/post/post_pipeline.ts` builds one `RenderPipeline` (`outputColorTransform = false`) per
Quality Preset when the renderer starts and on Quality switches; nothing else replaces its
`outputNode` (U3). The renderer is created with `antialias: false`; MSAA is the scene pass's
`samples`. Stages in order (principles.md §8 order: FXAA runs on the tone-mapped, sRGB-encoded image
before grading; "skipped" = absent from that Quality's graph):

| #  | Stage        | `low`                                                                                                                              | `medium` / `high`                                                                                                                                                                              | Style weight (0 = invisible, still runs)               |
| -- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 0  | Scene pass   | `pass(scene, camera, { samples: 0 })`, color + depth                                                                               | `samples` from quality; `setMRT(mrt({ output, normal: normalView, emissive, floor }))`                                                                                                         | —                                                      |
| 1  | AO           | skipped                                                                                                                            | `ao(depth, normal, camera)` (GTAO), `resolutionScale 0.5`, samples 8 / 16; `ao' = 1 − aoIntensity · (1 − ao)`; `c *= mix(1, aoTintNorm, aoStrength · w · (1 − ao'))`; then `c = max(c, floor)` | `w(post.ao.enabled)`                                   |
| 2  | Edge ink     | skipped                                                                                                                            | medium: skipped; high: §7.2                                                                                                                                                                    | `w(outline.enabled) · w(outline.targets=environment)`  |
| 3  | DoF          | lite: one 5-tap blur at 1/4 res                                                                                                    | three fixed blur levels (§8.2)                                                                                                                                                                 | `w(post.dof.mode=tiltShift)`, `w(post.dof.mode=stage)` |
| 4  | Bloom        | skipped                                                                                                                            | `c += bloom(emissive, strength · w, radius, threshold)`: the `emissive` MRT channel only, `resolutionScale` 0.25 / 0.5                                                                         | `w(post.bloom.enabled)`                                |
| 5  | Tone mapping | `neutralToneMapping(c, 1)` (TSL, manual, exposure 1)                                                                               | same                                                                                                                                                                                           | —                                                      |
| 6  | Encode       | `renderOutput(c, NoToneMapping, SRGBColorSpace)`                                                                                   | same                                                                                                                                                                                           | —                                                      |
| 7  | FXAA         | `fxaa(c)` (needs sRGB input)                                                                                                       | when `antialias === "fxaa"`                                                                                                                                                                    | —                                                      |
| 8  | Grade        | block below: temperature, lift, gain (linear); saturation, contrast (OKLab)                                                        | same                                                                                                                                                                                           | values only                                            |
| 9  | Vignette     | OKLab `mix(lab, inkLab, intensity · smoothstep(1 − smoothness, 1, 1.414 · length((uv − 0.5) · vec2(aspect, 1))))`                  | same                                                                                                                                                                                           | `intensity`                                            |
| 10 | Grain        | `L += (hash(screenCoordinate + floor(tickTime · 24) · 7.13) − 0.5) · grain` (OKLab L, so equal strength in shadows and highlights) | same                                                                                                                                                                                           | `grain` (0 = invisible)                                |
| 11 | Floor, write | `L = L < 0.30 ? 0.22 + L · (0.08 / 0.30) : L`, back to sRGB-encoded, clamped 0..1                                                  | same                                                                                                                                                                                           | —                                                      |

MRT channels (`medium`/`high`): `output` (the lit color), `normal` (view normal for AO and the edge
pass), `emissive` (the toy emissive term and glints, emissive particles; §6.3) and `floor`
(`litReference · minBrightness`, §6.3). Opaque toy materials write all four with alpha 1; blob
discs, hulls and transparent particles write alpha 0 to `normal` and `floor` (per-attachment
blending keeps the surface below) and their own `emissive` (0 unless emissive). The `floor` channel
makes stage 1 bound cast shadow, blob shadow and AO together at `minBrightness` × the lit color
(checklist item 5). On `low` there is no MRT: the lighting model's own floor and the clamped blob
alpha (§7.4) hold the rule, and nothing blooms.

Grade, vignette, grain and floor (stages 8–11; `c` arrives sRGB-encoded):

```text
lin = srgbToLinear(c)
w   = vec3(1 + temperature, 1, 1 − temperature);   lin *= w / luminance(w)        temperature
lin = mix(lin, liftColor, liftAmount · (1 − luminance(lin)))                       lift
lin = lin · mix(vec3(1), gainColor / max3(gainColor), gainAmount)                  gain
lab = linearSrgbToOklab(lin)
lab.yz *= saturation                                                              saturation (OKLab chroma)
lab.x  = 0.6 + (lab.x − 0.6) · contrast                                           contrast around mid-grey L 0.6
lab    = vignette(lab); lab.x += grain(...)                                       stages 9, 10
lab.x  = lab.x < 0.30 ? 0.22 + lab.x · (0.08 / 0.30) : lab.x                      floor toe: darkest L 0.22 (checklist item 4)
c   = linearToSrgb(saturate(oklabToLinearSrgb(lab)))
```

The floor toe is continuous at L 0.30 and maps L 0 to 0.22, so contrast, vignette and grain can
never push ink or saturated darks below the checklist minimum, and no channel clips to 0
(`grade_params_test.ts`: every slot of both presets and every shipped palette, lit, in the shadow
band and graded with each preset's values, stays at L ≥ 0.22; Storybook ink and hazard included).

All stage parameters are uniforms bound in `STYLE_BINDINGS` (`post_params.ts` and `grade_params.ts`
derive the per-pixel constants such as `aoTintNorm`, `vh/1080` and blur level radii, pure). The UI
is never in the graph.

Implementation note (stream C): grain hashes one scalar seed per pixel and grain frame,
`floor(x) + floor(y) · 4099 + floor(tickTime · 24) · 7919` (TSL `hash` takes an unsigned seed),
instead of the `vec2` expression above; it stays Tick-seeded and deterministic. The floor toe
clamps L below 0 to 0 first (`0.22 + max(L, 0) · (0.08 / 0.30)`): contrast above 1 and negative
grain can push black below L 0, which the formula above would map below 0.22. Debug draw is drawn
after the pipeline straight onto the canvas with the renderer's output color space set to the
working color space for that draw (no intermediate frame buffer that would replace the pipeline's
image). The scene pass MRT sets material blending on `normal`, `emissive` and `floor` (three's
default blends only `output`), so transparent hulls, blobs and particles writing alpha 0 keep the
surface below.

Implementation note (review): the `floor` MRT output is `createToyFloorOutput`: toy materials write
`vec4(toyartFloor, 1)`; blob discs (flagged `userData.toyartKeepsFloorBelow`) write alpha 0 and keep
the floor of the surface below; every other material, outline hulls included, writes floor 0 at its
own output alpha and so clears the floor where it covers (a hull that kept the board's floor would
be lifted to `minBrightness` × the board color by stage 1, and outlines would vanish on
`medium`/`high`). Stage 1's `max(c, floor)` thus bounds blob, cast shadow and AO as specified (before
the review the channel was a constant 0). Every render-to-texture node a graph creates
(`convertToTexture` before DoF, and before FXAA, which then gets a texture and creates none itself)
is disposed with the graph, so Quality switches no longer leak a drawing-buffer-sized target each.
The grain seed is computed in unsigned integer math (`x + y · 4099 + frame · 7919`, wrapping mod
2^32; `grade_params.ts` `grainSeed` mirrors it): in float32 neighbouring pixels shared a seed after
about 90 s of Tick time.

### 8.2 Depth of field: tilt-shift and stage in one graph

`gaussianBlur`'s sigma is build-time, so each Quality Preset fixes its blur levels and the style only
moves mix weights:

```text
radius@1080 r = w(tiltShift) · mTilt · maxBlurTilt + w(stage) · rStage
  mScreen  = smoothstep(0, falloff, max(|uv.y − center| − band, 0))
  mDepth   = saturate(|viewZ − focusDepth| / 6) · step(1.5, |viewZ − focusDepth|)
  mTilt    = mix(mScreen, max(mScreen, mDepth), w(post.dof.focus=depth))
  rStage   = maxBlurStage · saturate((viewZ − planeDepth − startDepth) / (fullDepth − startDepth))
           + foregroundBlurPx · smoothstep(0, 0.5, (planeDepth − foregroundStart) − viewZ)
r_px = r · viewportHeight / 1080
high:   S = gaussianBlur(sharp, vec2(0.5, 1), σ 0.85, { resolutionScale 1 })   rS = 1.5 px@1080
        A = gaussianBlur(sharp, vec2(0.5, 1), σ 2, { resolutionScale 0.5 })    rA = 4 px@1080
        B = gaussianBlur(A,     vec2(0.5, 1), σ 3, { resolutionScale 0.25 })   rB = 12 px@1080
medium: σ 0.85 (half res) / σ 1.5 / σ 2 (9-sample kernels)                      rS = 1.5, rA = 3, rB = 10
c = mix(mix(mix(sharp, S, saturate(r / rS)), A, saturate((r − rS) / (rA − rS))), B, saturate((r − rA) / (rB − rA)))
    (the small level S keeps Storybook's 0.3–2 px radii a slight defocus instead of a sharp image
    with a 4 px halo)
low (lite): L = 5-tap blur of a 1/4-res copy; c = mix(sharp, L, saturate(r / 8))
highlight boost (tilt-shift only): c *= mix(1, highlightBoost, mTilt · w(tiltShift) · step(0.9, luminance(blurred)))
```

`vec2(0.5, 1)` halves the horizontal radius (diorama.md "horizontal 0.5x"). `uv` is `screenUV`
(y = 0 at the top). Render-derived uniforms: `center` = the Used Camera target's screen Y in the same
convention, smoothed at 4/s and clamped to `[0.35, 0.65]` (style `center`, also measured from the
top, when there is no target), `focusDepth` = view depth of that target, `planeDepth` = view
depth of the z = 0 plane at screen center (side-scroller). The lite path is never switched off on
`low` (style-system.md "tilt-shift look (lite on low)").

Implementation note (stream C): every blur level blurs the sharp image; the large level runs at
1/4 resolution with its own sigma (high: σ 3 → about 12 px) instead of blurring level A, which
would need an extra full-size copy of A (`gaussianBlur` converts a non-texture input to an RTT)
and depends on the update order of the two FRAME-updated nodes. The radii and mix weights are
unchanged (`post/dof_params.ts`).

### 8.3 Render stats and capture additions

```ts
// packages/render/src/renderer.ts (additive)
export interface RenderStats {
  // ...M01 fields...
  /** Live GPU shader stages (renderer.info.memory.programs; net). */
  readonly programs: number;
  /** Node builds since start (renderer.debug.onNodeBuilderCreated); cumulative. */
  readonly nodeBuilds: number;
  /** Render + compute pipelines created since start (backend wrappers); cumulative. */
  readonly pipelinesCreated: number;
  /** Live toy materials (cache entries with references). */
  readonly materials: number;
}

export interface CaptureOptions {
  /** Capture size in pixels (default: the canvas drawing-buffer size). Every pass renders at this
   *  size through a capture canvas target (§11.6), independent of canvas size and device pixel ratio. */
  readonly width?: number;
  readonly height?: number;
  /** Include debug draw (default false: captures show what players see, U9). */
  readonly debug?: boolean;
  /** Deterministic capture mode (§11.6); default false. QA-04 always sets it. */
  readonly deterministic?: boolean;
}

/** Screen rectangle in pixels of a capture of the given size, top-left origin. */
export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Renderer {
  // ...M01 members...
  /**
   * Adapter class, the source of the baseline key (§13.3): "swiftshader" when the WebGL2
   * UNMASKED_RENDERER_WEBGL string (WEBGL_debug_renderer_info) or the WebGPU adapter info
   * (vendor, architecture, description) contains "SwiftShader" (case-insensitive), "gpu" when it is
   * reported and does not, "unknown" when nothing is reported. Fixed after start().
   */
  readonly adapter: "swiftshader" | "gpu" | "unknown";
  /** The last <= 600 Frame durations in ms, oldest first (a copy; allocates; not for per-Frame use). */
  frameTimes(): number[];
  /**
   * Projected screen rectangle of an Entity's render object (mesh or Paper Cutout world bounds, 8
   * corners through the Used Camera at width/height aspect, clamped to the image), or null when it
   * has none or is behind the camera. Uses the same camera state as a deterministic capture.
   */
  screenRect(entity: Entity, width: number, height: number): ScreenRect | null;
  /** The Quality Preset in use; "low" until start() resolved the configured one. */
  readonly quality: QualityLevel;
  /** True while a Quality switch is compiling. */
  readonly qualitySwitching: boolean;
  /** Switch at the next Frame boundary; resolves when the new graphs are compiled and shown.
   *  Unknown level: TAE2009 (thrown). Compile failure: TAE2008 (logged), previous preset restored,
   *  promise rejects. Same level: resolves at once. A newer call supersedes a pending one. */
  setQuality(level: QualityLevel): Promise<void>;
  /** The step-down monitor (§8.7). Default true when createGame({ quality: "auto" }). */
  autoQuality: boolean;
  /** Pre-compile the current scene through the pipeline's scene pass (scenePass.compileAsync) and
   *  render once off screen (§8.5 steps 4–5); engine calls it after Level loads. Builds inside are
   *  exempt from the recompile guard. */
  prewarm(): Promise<void>;
}
```

### 8.4 Quality Presets: exactly what each changes

```ts
// packages/render/src/quality.ts
export type QualityLevel = "low" | "medium" | "high";
export const QUALITY_LEVELS: readonly QualityLevel[]; // ["low", "medium", "high"]
export interface QualitySettings {
  readonly pixelRatioCap: number;
  /** The requested method; qualitySettings is pure and backend-free. medium returns "msaa4"; the
   *  WebGL2 backend downgrades medium to "fxaa", and renderInfo().effects.antialias reports the result. */
  readonly antialias: "fxaa" | "msaa4";
  readonly shadowMapSize: number; // 0 = no shadow map (blob shadows remain)
  readonly maxLocalLights: number; // point lights in the pool
  readonly maxSpotLights: number;
  readonly ao: "off" | "gtao8" | "gtao16";
  readonly bloomResolution: number; // 0 = bloom absent
  readonly dof: "lite" | "medium" | "high";
  readonly edgePass: boolean; // high only
  readonly outlineRoles: "limited" | "all"; // limited = player, collectible, hazard
  readonly materialClass: "lite" | "full";
  readonly skyCloudOctaves: number;
  readonly particleMultiplier: number;
  readonly particleCapacity: number;
  readonly scatterDensity: number; // multiplies cosmetic scatter density (feltTufts in M03, §9.4; M11 decor)
  readonly drawDistanceScale: number; // multiplies LAYER_CULL_DISTANCE.decor
}
export function qualitySettings(level: QualityLevel): QualitySettings;
```

| Setting                                   | `low` (touch default)                               | `medium`                         | `high` (desktop default)    | Rebuilds on switch                            |
| ----------------------------------------- | --------------------------------------------------- | -------------------------------- | --------------------------- | --------------------------------------------- |
| `pixelRatioCap`                           | 1.0                                                 | 1.5                              | 2.0                         | no (resize, applied at the swap, §8.5)        |
| `antialias`                               | FXAA                                                | MSAA 4× (WebGPU) / FXAA (WebGL2) | MSAA 4×                     | post graph                                    |
| `shadowMapSize`                           | 0 (blob only)                                       | 1024                             | 2048                        | lit materials (shadow on/off), shadow map     |
| `maxLocalLights` / `maxSpotLights`        | 1 / 0                                               | 4 / 1                            | 8 / 2                       | lit materials (light count)                   |
| `ao`                                      | off                                                 | GTAO half-res, 8 samples         | GTAO half-res, 16 samples   | post graph                                    |
| `bloomResolution`                         | 0 (off)                                             | 0.25                             | 0.5                         | post graph                                    |
| `dof`                                     | lite (1/4-res 5-tap)                                | 3 levels, 9-sample kernels       | 3 levels, 13-sample kernels | post graph                                    |
| `edgePass` (environment ink)              | off                                                 | off                              | on                          | post graph                                    |
| `outlineRoles`                            | player, collectible, hazard                         | all gameplay roles               | all gameplay roles          | hull meshes (added/removed inside the switch) |
| `materialClass`                           | lite (no sheen/clearcoat terms, albedo-only detail) | full                             | full                        | every toy material                            |
| `skyCloudOctaves`                         | 1                                                   | 2                                | 3                           | sky node                                      |
| `particleMultiplier` / `particleCapacity` | 0.5 / 1024                                          | 0.75 / 2048                      | 1.0 / 4096                  | particle buffers                              |
| `scatterDensity`                          | 1/6 (tufts 2 /m²)                                   | 0.5 (6 /m²)                      | 1.0 (12 /m², diorama.md)    | no (instance count, set inside the switch)    |
| `drawDistanceScale` (decor)               | 0.6                                                 | 0.8                              | 1.0                         | no                                            |

Never changed by a Quality Preset (style-system.md): rim, colored shadows and the shadow-tint floor,
blob shadows, hull outlines on `player`/`collectible`/`hazard`, the tilt-shift look (lite on `low`),
grade, vignette, grain, sky gradient, fog. Not in M03 (§19): Storybook scroll-factor parallax cards
on `low`, water transmission/caustics (M13), spatial audio voices (M14).

### 8.5 Switching at runtime

`setQuality(level)` (and the monitor) runs this sequence in `render.quality` (the first `preRender`
System) at the next Frame boundary:

1. Mark `qualitySwitching` and open the guard exemption (`RenderCountersApi.beginQualitySwitch`);
   `render.draw` keeps presenting the last Frame (no draw) until step 6.
2. Apply shadow map size and key `castShadow`, light pool size, particle buffer capacity, tuft
   instance count, toy material class, sky octaves and the hull role set (hulls added or removed).
   The canvas size is **not** touched yet: resizing the canvas clears its bitmap.
3. Build the new `RenderPipeline` for the level (the old one is disposed after step 6).
4. `await scenePass.compileAsync(renderer)` on the new pipeline's scene pass (`PassNode`, three
   0.187): it compiles every visible render object in the pass's own render context (target, MRT,
   samples), which `renderer.compileAsync(scene, camera)` would not (§0.1). The shadow pass compiles
   with it.
5. **Warm-up render** (`backend/quality/warm_up.ts`): render the new pipeline once into a throwaway
   RGBA8 `RenderTarget` of the current drawing-buffer size with the node frame advanced
   (`frame_advance.ts`). This builds what compiling cannot reach: the pipeline quad, GTAO, bloom, the
   blur levels and the edge pass. Hulls, emitters and tufts are all present (style never hides them,
   §7.1), so no scene object is left to build lazily. Only the final quad drawn to the canvas is a
   new render object (canvas attachment state) and builds once at the first shown Frame; that is a
   first build, so the guard does not flag it.
6. Apply `pixelRatioCap` (resize), swap in the pipeline, close the guard exemption
   (`endQualitySwitch`), clear `qualitySwitching`, resolve the promise. The step-down monitor
   restarts its warm-up (§8.7).

The simulation keeps ticking during the compile. Builds during steps 2–5 are counted in `nodeBuilds`
but are exempt from the recompile guard (U3). The same sequence (same level) runs for an instant
`camera.projection` change (§4.1); `renderer.prewarm()` runs steps 4–5 with the current pipeline
after a Level load.

Implementation note (stream C): the warm-up (step 5, and the warm-ups of `prewarm` and the
deterministic capture) renders three times, advancing the node frame before each: on three 0.187
the scene background's node graph materializes lazily built function inputs during its first two
builds and is re-keyed after each, and an RTT node re-sets its quad material when its parent graph
first builds (measured in the Deno GPU harness). After the swap (step 6) the guard exemption stays
open for three more drawn Frames: the first canvas Frame builds the new pipeline's final quad in
the canvas context, and that build sets up the effect nodes again, which rebuild their own quads
once (measured in SwiftShader Chromium). An instant `camera.projection` change does not run the
sequence in M03: both values (`perspective`, `nearOrtho`) render with a `PerspectiveCamera`, so
the camera type never changes and nothing is rebuilt; `QualityController.rebuild()` implements the
same-level sequence for when an orthographic camera arrives.

Implementation note (review): the drawing buffer's pixel ratio cap is that of the Quality Preset
shown on the canvas; it changes only at the swap (step 6), so a container resize while a switch
compiles keeps the old cap.

### 8.6 Counters and the recompile guard

`backend/render_counters.ts` installs `renderer.debug.onNodeBuilderCreated` and wraps
`backend.createProgram`, `createRenderPipeline` and `createComputePipeline` (private but stable in
three 0.187's `Backend.js`; isolated in this one file and covered by the GPU test). It feeds
`stats.nodeBuilds`, `stats.pipelinesCreated` and `stats.programs`.

**Recompile guard.** three.js builds per render object, not per material (§0.1): one cached toy
material is legitimately built once per variant (`receiveShadow`, attribute set, instancing, render
context). The guard therefore watches **render objects**: `render_counters.ts` also wraps the node
manager's `getForRender(renderObject)` (private `renderer._nodes`, typed in `three_types_core.ts`,
pinned to three 0.187, GPU-tested) and, when a node build happens inside that call, increments a
`WeakMap<RenderObject, number>`. A render object built a **second** time outside the exemption
window (Quality switch, projection change, `prewarm`, capture warm-up) means a cache-keyed input of
an existing draw changed (material property, geometry attributes, lights, fog, camera type,
`receiveShadow`): it logs TAE2013 (warn, once per material key and variant) naming the material key,
the object's Entity, the render context and, when a style transition is running, its id. First
builds of new render objects (spawns, Level loads, the first capture of a size) are never flagged.
The cost is a `WeakMap` lookup per build, which only happens on loads.

Implementation note (stream C): a rebuild of an existing draw makes three.js dispose the old
`RenderObject` and create a new one for the same (object, material, render context) chain, so a
`WeakMap<RenderObject, number>` never sees a second build. The guard counts node acquisitions per
chain in the `getForRender` wrapper (each render object once) and flags a node build whose chain
already had nodes (the build is reported by `onNodeBuilderCreated`, whose second argument is the
render object). Render contexts are shared by attachment format, so three more legitimate
rebuild causes are exempt: the start-up Frames (graphs settle, see §8.5 note), a drawing-buffer
resize (every post pass sampling a resized pass texture builds its size variant once: the three
drawn Frames after the size changed) and a whole capture (the capture size is such a variant). The
TAE2013 `transition` field carries the style version while a transition runs (`StyleState` does
not expose transition ids).

### 8.7 `auto` quality

- Initial level: `low` on `(pointer: coarse)`, else `high` (M01 rule, engine).
- Step-down monitor (`backend/quality/auto_quality.ts`, pure state machine fed by Frame times): after
  a warm-up of 120 Frames following start or a switch, if the mean Frame time over the last 3 s
  exceeds 20 ms, step down one level (`high → medium → low`), log TAE2014 (warn), never step up, at
  most once per level per Game. Active while `renderer.autoQuality` is true and the page is visible.
- The startup GPU benchmark beyond this probe, stepping up, and adaptive resolution are M18 (PERF-08,
  REN-24, §19).

---

## 9. `@toyart/render`: Paper Cutouts, Parallax Layers, particles and felt tufts (REN-14, REN-15)

### 9.1 `paperCutout` (REN-14)

```ts
// packages/render/src/components/paper_cutout.ts
export const PaperCutout = defineComponent("paperCutout", {
  doc:
    "Flat card with edge thickness, lighter edge band and outline (props, side-scroller layers, effects).",
  visual: true,
  fields: {
    shape: field.enum(["rect", "polygon", "hill", "cloud", "bush", "star"], { default: "rect" }),
    /** polygon only: outline in meters, pivot bottom-center (lowest y = 0), 3..64 points, simple. */
    points: field.list(field.vec2({ unit: "m" }), { maxLength: 64 }),
    /** Width and height for every shape except polygon; components below 0.01 are clamped to 0.01 by render. */
    size: field.vec2({ default: { x: 1, y: 1 }, unit: "m" }),
    /** Seed for the generated shapes (cutoutOutline Generator). */
    seed: field.integer({ default: 1 }),
    color: field.color({ default: "cream" }),
    family: field.enum(MATERIAL_FAMILIES, { default: "paper" }),
    /** 0 = auto: 0.03 m for cards up to 3 m tall, else 1 % of the height (principles.md §5.2). */
    edgeThickness: field.number({ default: 0, unit: "m", min: 0, max: 2 }),
    /** Hull outline width at 1080 p; 0 = none. Color: front L x0.55, hue toward ink (never black). */
    outlinePx: field.number({ default: 1, min: 0, max: 2 }),
    pattern: field.enum(["none", "dots", "stripes", "swirls"], { default: "none" }),
    /** "camera": turned once at spawn to face the Used Camera's look direction (never per Frame). */
    facing: field.enum(["fixed", "camera"], { default: "fixed" }),
    castShadow: field.boolean({ default: true }),
    receiveShadow: field.boolean({ default: true }),
    layer: field.enum(["props", "decor"], { default: "props" }),
  },
});
```

- Geometry (`backend/cutouts/cutout_geometry.ts`, cached by points/thickness, refcounted): the outline
  (generated shapes from the `generators` Resource: `cutoutOutline` with `deriveSeed(seed,
  "cutout")`), an **inset ring** 3 mm inside it (miter offset, clamped) whose vertices carry
  `edgeBand = 1` on the outer ring and 0 on the inner ring, the inner area triangulated with
  `ShapeUtils.triangulateShape`, back cap, and side walls of `edgeThickness`. `outlineNormal` is
  smoothed like §7.1. Every cutout geometry carries `edgeBand` and `outlineNormal` (fixed attribute
  set, §6.1).
- Materials: front/back = toy `cutoutFront` graph (`fiber` recipe + edge band + pattern weights
  `±0.06 L`), sides = `cutoutEdge` graph (edge color derived in TSL from the base color: `L + 0.10`,
  `C × 0.5`). Cutouts ignore `readability`: role class `environment`, no blob shadow.
- `pattern` is a weight triple in the graph (no graph per pattern).
- Invalid polygon (< 3 points, > 64, self-intersecting, zero area): TAE2010 (warn once per Entity),
  the cutout renders as `rect` of `size`.
- An Entity with both `mesh` and `paperCutout` renders the cutout only (TAE2010 warn once).
- Image cutouts (`*.cutout.json` with an alpha-traced texture) are M04 (assets, §19).

Implementation note (stream D): the material key has no pattern, so the `pattern` weight triple
travels as a constant per-vertex attribute `cutoutPattern` (dots, stripes, swirls); the fixed cutout
attribute set is `position`, `normal`, `outlineNormal`, `edgeBand`, `cutoutPattern`, with two
groups (caps: material 0 `cutoutFront`; side walls: material 1 `cutoutEdge`). Cutouts are placed by
`backend/cutouts/cutout_meshes.ts` from their own previous/current Tick snapshots of `transform` and
`feelPose` (read by Component name), so they interpolate and wobble like meshes; they take no part
in the per-layer distance culling (a parallax backdrop at −150 m would fall to the decor distance).
The cutout hull outline is attached through the `CutoutOutlines` hook of `CutoutMeshes` (outline
hulls, §7.1). TAE2010 for `mesh` + `paperCutout` is logged by the cutouts; drawing the cutout only
(skipping that Entity's `mesh`) is render sync's part.

Implementation note (review): the `CutoutOutlines` hook is implemented by
`backend/cutouts/cutout_hulls.ts` (`CutoutHulls`, wired in `backend_parts.ts`): one hull child per card
with `outlinePx > 0` on the card's geometry, the §7.1 hull material with its own width uniform per
distinct `outlinePx`, color = the front color with L × 0.55 and its hue pulled halfway to
`palette.ink` (never below L 0.22, `cutoutOutlineColor`), opacity `outline.opacity × w(outline.enabled)`
(cutouts are environment pieces, so the per-role `outline.targets` weights do not apply; the outline
is the card's own data).

### 9.2 `parallaxLayer` (REN-21)

```ts
// packages/render/src/components/parallax_layer.ts
export const ParallaxLayer = defineComponent("parallaxLayer", {
  doc:
    "Side-scroller depth layer L0..L5 (storybook.md): atmospheric tint, lightness and contrast from style.parallax.",
  visual: true,
  fields: { layer: field.integer({ default: 2, min: 0, max: 5 }) },
});
```

The layer index enters the material key; the per-material `parallax*` uniforms come from
`parallax.l<n>` (§6.2). Depth blur is the stage DoF (L3+ blur by depth, L0 foreground blur by
`foregroundStart`). Layer z ranges are content rules (storybook.md: L0 +3..+6, L2 −3..−10, L3
−15..−35, L4 −50..−120, L5 −150 m); `apps/sandbox/src/levels/parallax_backdrop.ts` is the
reference. The sky is L6.

### 9.3 Particles (REN-15)

Particles are **analytic GPU particles**: the CPU writes each particle's spawn record once into a
ring buffer of instanced attributes (position, velocity, birth Tick time, life, size, color, seed,
shape params); the vertex stage evaluates position, scale and spin in closed form from
`toyart_tickTime`, so motion is frame-rate independent, identical on WebGPU and WebGL2, and
deterministic for captures (U6). No compute pass is used in M03 (§19: compute simulation with
collisions and fields is a later VFX feature; features.md REN-15 text is updated).

```text
τ = tickTime − birth;  k = drag
p(τ) = p0 + v0 · (1 − e^(−kτ)) / k + a · (τ / k − (1 − e^(−kτ)) / k²)        (k → 0: p0 + v0 τ + ½ a τ²)
a = (0, accelY · vfx.gravityScale, 0);  orbit presets: angle = ω τ around the spawn point
scale(τ) = size · vfx.sizeScale · easeOutBack(saturate(τ / 0.08)) · (1 − smoothstep(0.75 life, life, τ))
```

```ts
// packages/render/src/particles/particle_presets.ts (pure, exported)
export type ParticlePresetName =
  | "collectBurst"
  | "landingPuff"
  | "runDust"
  | "jumpRing"
  | "confetti"
  | "smoke"
  | "sparkle"
  | "hitStars"
  | "dustMotes";
/** The names in table order (used by field.enum). */
export const PARTICLE_PRESET_NAMES: readonly [ParticlePresetName, ...ParticlePresetName[]];
export interface ParticlePreset {
  readonly shape: "star" | "puff" | "ring" | "quad" | "sphere";
  readonly count: readonly [number, number];
  readonly size: readonly [number, number]; // m
  readonly speed: readonly [number, number]; // m/s
  readonly direction: "radial" | "sideways" | "back" | "up" | "upCone" | "none" | "orbit";
  readonly lifeS: number;
  readonly accelY: number; // m/s², before vfx.gravityScale
  readonly drag: number;
  readonly colors: readonly string[]; // Palette Slots; missing -> vfx.palette (cycled)
  readonly material: "toon" | "paper" | "emissive";
}
export const PARTICLE_PRESETS: Readonly<Record<ParticlePresetName, ParticlePreset>>;
```

| Preset         | shape          | count | size m                      | speed m/s, direction | life s | accelY | drag | colors                                     | material                                                              |
| -------------- | -------------- | ----- | --------------------------- | -------------------- | ------ | ------ | ---- | ------------------------------------------ | --------------------------------------------------------------------- |
| `collectBurst` | star           | 6–10  | 0.12–0.20                   | 3–5 radial           | 0.5    | −6     | 0    | collectible, cream                         | toon                                                                  |
| `landingPuff`  | puff           | 3–5   | 0.25–0.40                   | 1–2 sideways         | 0.35   | 0      | 1.5  | cream                                      | toon                                                                  |
| `runDust`      | puff           | 1     | 0.15–0.25                   | 0.5 back             | 0.3    | 0      | 2    | cream                                      | toon                                                                  |
| `jumpRing`     | ring           | 1     | 0.3 → 1.0 (scale over life) | 0 none               | 0.25   | 0      | 0    | cream                                      | paper (70 % alpha edge)                                               |
| `confetti`     | quad 0.08×0.04 | 20–40 | 0.08                        | 4–7 upCone           | 1.5    | −4     | 2    | flower-1, flower-2, flower-3, block-accent | paper                                                                 |
| `smoke`        | puff           | 4–8   | 0.4–0.8                     | 0.5–1.5 up           | 0.8    | +0.5   | 1.5  | cream                                      | toon                                                                  |
| `sparkle`      | star           | 1–3   | 0.10–0.18                   | 0.2 radial           | 0.4    | 0      | 0    | collectible                                | emissive                                                              |
| `hitStars`     | star           | 3–5   | 0.12                        | 1 rev/s orbit        | 1.0    | 0      | 0    | sunflower                                  | toon                                                                  |
| `dustMotes`    | star           | 1     | 0.04–0.07                   | 0.05–0.15 up         | 4.0    | 0      | 0.5  | cream                                      | emissive (twinkle: emissive × `0.6 + 0.4 · sin(2π · 1.5 · τ + seed)`) |

`dustMotes` is diorama.md's "floating dust motes" (10–20 per board, slow drift, twinkle): a
`particleEmitter` at rate 4/s keeps about 16 alive.

```ts
// packages/render/src/particles/particle_burst.ts
export const ParticleBurst = defineEvent("particleBurst", {
  doc: "Spawn one burst of a particle preset at a World Position (visual only).",
  fields: {
    preset: field.enum(PARTICLE_PRESET_NAMES),
    position: field.vec3({}),
    /** 0 = the preset's count range (seeded). Multiplied by vfx.countScale and the Quality multiplier. */
    count: field.integer({ default: 0, min: 0, max: 256 }),
    /** 0 = derived from the Tick and the event index. */
    seed: field.integer({ default: 0 }),
    /** The emitting Tick; particles are born at tick · fixedDelta, not at the Frame that reads the event. */
    tick: field.tick(),
  },
});
/**
 * Emit a particleBurst stamped with the World's current Tick (the `time` Resource), in any phase;
 * render.particles reads it in the next preRender. Unknown preset: TAE2012.
 */
export function emitParticles(
  world: World,
  preset: ParticlePresetName,
  position: Readonly<Vec3>,
  options?: { readonly count?: number; readonly seed?: number },
): void;

// packages/render/src/components/particle_emitter.ts
export const ParticleEmitter = defineComponent("particleEmitter", {
  doc: "Continuous particle source at the Entity (plus offset).",
  visual: true,
  fields: {
    preset: field.enum(PARTICLE_PRESET_NAMES, { default: "smoke" }),
    rate: field.number({ default: 2, unit: "1/s", min: 0, max: 200 }),
    active: field.boolean({ default: true }),
    offset: field.vec3({ default: { x: 0, y: 0, z: 0 }, unit: "m" }),
    seed: field.integer({ default: 0 }),
  },
});
```

- Render shapes: one `InstancedMesh` per shape (low-poly star, 3-sphere puff, thin torus ring, quad,
  icosphere) with `count` = the ring buffer's **high-water mark** (up to capacity): instanced draws
  cover `[0, count)`, and once the ring wraps the live records are not contiguous, so the vertex
  stage collapses every dead slot (scale 0 when `τ ∉ [0, life]`). Toon particles use the
  `particleSolid` graph, paper particles `particlePaper`, emissive particles `particleEmissive`
  (§6.1; they write the `emissive` MRT channel, so sparkles bloom).
- Birth time: every record's birth is `tick · fixedDelta` of its emitting Tick (`particleBurst.tick`),
  so with several Ticks per Frame (or `step(30)` with no Frame in between, as in QA-04) each burst
  keeps its own age. A burst read after `life` has passed spawns nothing.
- Spawn randomness: `new SeededRandom(deriveSeed(seed || tickSeed, preset))` on the CPU at spawn
  (deterministic per Tick); colors resolved through the Palette Vector at spawn.
- Capacity per Quality Preset (ring buffer; oldest overwritten): exceeding it logs TAE2011 (warn,
  at most once per 5 s).
- Emitters: `render.particles` walks the Ticks elapsed since the last Frame and, for each, adds
  `rate · fixedDelta` to the emitter's accumulator and spawns its whole particles with that Tick's
  timestamp, so a capture after N Ticks is deterministic and births never snap to Frames.

Implementation note (stream D):

- `vfx.gravityScale` and `vfx.sizeScale` are read from `style.vector` at spawn and baked into the
  spawn record (acceleration, size), like `vfx.countScale`; the vertex stage reads no style uniform,
  so a style change applies to particles born after it and never bends one in flight.
- Spawn records live in six instanced attributes per mesh (`backend/particles/particle_ring.ts`):
  `particleStart` (position, birth), `particleVelocity` (velocity, life), `particleMotion`
  (accelY, drag, orbitRadius, orbitOmega), `particleShape` (sizeStart, sizeEnd, spin, seed),
  `particleColor` (linear RGB; also the mesh's `instanceColor`, so three multiplies it into the
  diffuse color) and `particleGlow` (the dustMotes twinkle amplitude 0.4). `createParticleVertexStage`
  returns `age`, `seed`, `color` and `twinkle` besides the seam's `positionNode` and `alive`, for
  the emissive graph. The meshes sit at the negated Floating Origin with identity instance matrices.
- Integration fix: the six attributes are views (`InterleavedBufferAttribute`) into **one**
  `InstancedInterleavedBuffer` of 20 floats per record (`ParticleRing.data`,
  `PARTICLE_RECORD_STRIDE`). With six separate buffers, position, normal and the instance matrices
  (a vertex buffer on `medium`/`high`, where 2048/4096 matrices exceed a 64 KiB uniform buffer)
  made 9 vertex buffers, over WebGPU's limit of 8, so every particle pipeline failed on real WebGPU
  (SwiftShader WebGL2 allows 16). `particle_meshes_test.ts` counts the buffers headless and
  `particle_pipelines_gpu_test.ts` builds every preset's pipeline on all three Quality Presets.
- One ring per particle mesh (shape × material kind; five for the shipped presets, created with the
  backend so they build with the Level); each holds the Quality capacity, and TAE2011 counts per
  ring, at most once per 5 s of Tick time.
- The default seeds are `tickSeed = deriveSeed(tick, "particleBurst", n)` for the n-th burst of a
  Tick and `deriveSeed(deriveSeed(emitter.seed || entityId, tick), preset)` for an emitter's Tick.
  They are computed by `particles/particle_seeds.ts` and drawn with `particles/particle_random.ts`:
  bit-identical to `deriveSeed` and `SeededRandom` (tested), but allocation-free (`SeededRandom`'s
  object-field state and `deriveSeed`'s rest parameter allocate per call, which the
  `particle_spawn_alloc_test.ts` gate catches). Every particle consumes the same eight uniform
  draws (`SPAWN_DRAWS`: speed, azimuth, direction detail, size, spread x, spread z, spin sign, seed),
  filled into a `Float64Array` per particle.
- Direction distributions, the hitStars orbit radius (0.35 m) and spin speeds are TUNED in
  `particles/particle_spawn.ts`; `back` uses the emitter's yaw (facing −Z), bursts use 0.

Implementation note (review): the particle vertex stage also returns the spun normal (the same
Rodrigues rotation applied to the geometry normal, in view space, interpolated, negated on back
faces), which the particle graphs use as `normalNode`, so lit and shadowed faces swap as a particle
tumbles.

### 9.4 Felt tufts (cosmetic scatter, diorama.md felt recipe step 5)

```ts
// packages/render/src/components/felt_tufts.ts
export const FeltTufts = defineComponent("feltTufts", {
  doc:
    "Cosmetic felt tufts scattered over a rectangle at the Entity, drawn as one instanced object.",
  visual: true,
  fields: {
    width: field.number({ default: 8, unit: "m", min: 0, max: 64 }),
    depth: field.number({ default: 6, unit: "m", min: 0, max: 64 }),
    /** Clusters per m² on `high`; × quality.scatterDensity (diorama.md: 2 / 6 / 12). */
    density: field.number({ default: 12, min: 0, max: 24, doc: "Clusters per square meter." }),
    seed: field.integer({ default: 1 }),
    color: field.color({ default: "felt-grass" }),
  },
});
```

- Render only (stream D, `backend/scatter/tuft_meshes.ts`): one `InstancedMesh` per `feltTufts`
  Entity whose instances come from `scatterPoints` (`deriveSeed(seed, "tufts")`, width, depth,
  `density · quality.scatterDensity`). The cluster geometry is 5 rounded cones 8–15 cm tall merged
  once; the material is the toy `fuzz` graph with a tuft vertex stage that sways ±3° with period
  4 s from `toyart_tickTime` and a per-instance phase (U6). One draw per patch on every Quality
  Preset; the instance buffer is sized for `high` and Quality switches only change `count`.
- Headless Games have the Entity and no tufts, so Level data stays identical headless and in the
  browser; nothing gameplay-related reads tufts.

Implementation note (stream D): the sway is a shear of the instanced position along one world
direction, `sin(3°) · sin(2π · tickTime / 4 + phase) · height` (the ±3° tilt for small angles, the
base fixed), from the instanced attribute `tuftPhase` (`backend/scatter/tuft_vertex.ts`,
`createTuftVertexStage`). The toy tuft graph comes in through `TuftMeshesOptions.tuftMaterial`
(passed through the `ParticleSystem` constructor); without it the patch uses the felt `solid`
material and does not sway. `setScatterDensity` regenerates the points for the new density into the
same buffers (sized for `high` at spawn) and sets `count`.

---

## 10. `@toyart/animation`: the Animation Feel Profile and feel Components (STY-10, ANI-02, ANI-03, ANI-09, ANI-10)

### 10.1 Feel profile values

Doc amounts are stored at exaggeration 1; §10.3 scales them. `springs` are unchanged from M01.

| Path                                 | Diorama                                                                                           | Storybook                                                             | Source                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `exaggeration`                       | 0.6                                                                                               | 1.0                                                                   | diorama.md / storybook.md                                                                                   |
| `squashClamp`                        | [0.8, 1.2]                                                                                        | [0.6, 1.4]                                                            | principles.md §9.3                                                                                          |
| `motionScale`                        | 1                                                                                                 | 1                                                                     | — ("reduceMotion" layer sets 0.5)                                                                           |
| `squash.land`                        | amount 0.70, overshoot 1.08, squashS 0.05, overshootS 0.09, settleS 0.09, minSpeed 1, fullSpeed 8 | same                                                                  | storybook.md landing; principles.md "land 50 ms, settle 180 ms" (= 0.09 + 0.09)                             |
| `squash.jump`                        | stretch 1.25, relax 1.08, relaxS 0.15, settleS 0.2                                                | same                                                                  | storybook.md takeoff                                                                                        |
| `squash.airborne`                    | rise 1.08, fall 1.10                                                                              | same                                                                  | storybook.md rising / falling                                                                               |
| `squash.anticipate`                  | amount 0.80, durationS 0.06, leanDeg 5                                                            | same                                                                  | storybook.md jump anticipation ("lean back 5°")                                                             |
| `squash.impact`                      | amount 0.80, squashS 0.04, jitters 3, jitterS 0.2                                                 | amount 0.70, squashS 0.04, jitters 3, jitterS 0.24                    | principles.md hit / storybook.md hurt                                                                       |
| `squash.pickup`                      | scale 1.3, upS 0.15, shrinkS 0.12                                                                 | same                                                                  | principles.md pickup                                                                                        |
| `lean`                               | runDeg 10, skidDeg 15, spring snappy                                                              | same                                                                  | storybook.md run/skid                                                                                       |
| `locomotion`                         | hopHeight 0.05, stepHz 5, fullSpeed 6, waddleDeg 6, rollDegPerMeter 0 (from radius)               | hopHeight 0.05, stepHz 7, fullSpeed 7, waddleDeg 6, rollDegPerMeter 0 | storybook.md (5 cm, 7 Hz at full speed, run 7 m/s); Diorama 3 cm = 0.05 × 0.6; Diorama fullSpeed TUNED      |
| `idle.breathScale` / `breathPeriodS` | 0.025 / [2.5, 4.0]                                                                                | 0.03 / [3, 3]                                                         | principles.md / storybook.md                                                                                |
| `idle.swayDeg` / `swayPeriodS`       | [2, 5] / [3, 5]                                                                                   | [3, 6] / [4.36, 4.36]                                                 | principles.md §9.4 (3–6 s) / storybook.md "2 bars" at `living.beatBop.fallbackBpm` 110 (beat-driven in M14) |
| `idle.bobM` / `bobPeriodS`           | [0.03, 0.08] / [1.2, 2.5]                                                                         | same                                                                  | principles.md §9.4                                                                                          |
| `idle.spinDegPerS`                   | 225                                                                                               | 225                                                                   | storybook.md "1 revolution / 1.6 s (linear)"; principles.md §3.5 collectibles spin                          |
| `idle.pulseAmount` / `pulseHz`       | 0.04 / 1.5                                                                                        | same                                                                  | storybook.md hazards "pulse scale ±4 % at 1.5 Hz"; principles.md §3.5                                       |
| `cutout`                             | wobbleDeg 1, wobblePeriodS 4, popS 0.3, flipS 0.35, foldS 0.3, flutterHz 6, flutterDeg 20         | same                                                                  | principles.md §5.2, diorama.md critters 6 Hz                                                                |

### 10.2 Feel Components

All are plain data; state fields are written only by `animation.feel` (or the trigger helpers).
**Every Component in this section is declared with `visual: true`** (§2.1; shown on `feelPose`,
implied on the others): outside the default `hashWorld` set, never read by gameplay Tick Systems
(U5). Adding them to the M02 sandbox player therefore keeps the M02 recordings' State Hashes.

```ts
// packages/animation/src/feel/feel_components.ts
/** The feel Components plus feelPose, for determinism tests: hashWorld(world, { components: FEEL_COMPONENT_NAMES }). */
export const FEEL_COMPONENT_NAMES: readonly ComponentName[] = [
  "feelPose",
  "squash",
  "lean",
  "jiggle",
  "idleMotion",
  "followThrough",
  "toyLocomotion",
  "cutoutMotion",
];

// packages/animation/src/feel/*.ts
export const FeelPose = defineComponent("feelPose", {
  doc:
    "Derived visual-only pose from the feel Components, written by animation.feel in postTick, read by render (interpolated). Never read by gameplay or physics.",
  visual: true,
  fields: {
    position: field.vec3({ unit: "m" }),
    rotationDeg: field.vec3({ unit: "deg" }),
    scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    pivot: field.enum(["base", "center"], { default: "base" }),
  },
});

export const Squash = defineComponent("squash", {
  doc: "Volume-preserving squash and stretch triggered by squash() (ANI-02).",
  fields: {
    kind: field.enum(["none", "land", "jump", "anticipate", "impact", "pickup"], {
      default: "none",
    }),
    startTick: field.tick(), // -1 = never (core's tick default)
    intensity: field.number({ default: 1, min: 0, max: 1 }),
    /** Per-Entity multiplier on the profile amounts (bigger toys squash less: 0.5). */
    amount: field.number({ default: 1, min: 0, max: 2 }),
    /** Velocity-driven airborne stretch (squash.airborne); false for props that never jump. */
    airborne: field.boolean({ default: true }),
    lastY: field.number({ unit: "m" }), // state
    airStretch: field.number({ default: 1 }), // state: current airborne stretch (spring)
    airVelocity: field.number({}), // state
  },
});

export const Lean = defineComponent("lean", {
  doc: "Leans into horizontal movement and back on skids (ANI-03).",
  fields: {
    maxDeg: field.number({ default: 0, unit: "deg", doc: "0 = profile lean.runDeg." }),
    angleDeg: field.vec2({ unit: "deg" }), // state: ground tilt, deg about world X (x) and Z (y)
    velocityDeg: field.vec2({ unit: "deg/s" }), // state
    lastPosition: field.vec3({ unit: "m" }), // state
    lastVelocity: field.vec3({ unit: "m/s" }), // state
  },
});

export const Jiggle = defineComponent("jiggle", {
  doc: "Spring wobble of the vertical scale driven by vertical acceleration (ANI-03).",
  fields: {
    amount: field.number({ default: 0.06, min: 0, max: 0.3 }),
    spring: field.enum(["bouncy", "snappy", "soft"], { default: "bouncy" }),
    value: field.number({}),
    velocity: field.number({}),
    lastVelocityY: field.number({}), // state
    lastY: field.number({ unit: "m" }), // state (stream F, see the note below)
  },
});

export const IdleMotion = defineComponent("idleMotion", {
  doc:
    "Breathing, sway, bob, collectible spin and hazard pulse for idle props and characters (STY-10 idle).",
  fields: {
    breath: field.boolean({ default: true }),
    sway: field.boolean({ default: false }),
    bob: field.boolean({ default: false }),
    /** Linear spin at idle.spinDegPerS about spinAxis (collectibles, principles.md §3.5). */
    spin: field.boolean({ default: false }),
    spinAxis: field.enum(["y", "x", "z"], { default: "y" }),
    /** Uniform scale pulse idle.pulseAmount at idle.pulseHz (hazards). */
    pulse: field.boolean({ default: false }),
    /** -1 = from a hash of the Entity id (principles.md §9.4). */
    phase: field.number({ default: -1 }),
    spinDeg: field.number({ unit: "deg" }), // state (stream F, see the note below)
  },
});

export const FollowThrough = defineComponent("followThrough", {
  doc: "Child part (ear, antenna, sign) that lags its parent's acceleration on a spring (ANI-03).",
  fields: {
    spring: field.enum(["bouncy", "snappy", "soft"], { default: "bouncy" }),
    maxDeg: field.number({ default: 25, unit: "deg" }),
    angleDeg: field.vec2({ unit: "deg" }),
    velocityDeg: field.vec2({ unit: "deg/s" }), // state
    lastParentPosition: field.vec3({ unit: "m" }),
    lastParentVelocity: field.vec3({ unit: "m/s" }), // state
  },
});

export const ToyLocomotion = defineComponent("toyLocomotion", {
  doc: "Procedural hop-walk, waddle or roll for rigid toys without skeletons (ANI-09).",
  fields: {
    style: field.enum(["hop", "waddle", "roll"], { default: "hop" }),
    stepHz: field.number({ default: 0, unit: "1/s", doc: "0 = profile locomotion.stepHz." }),
    amount: field.number({ default: 1, min: 0, max: 2 }),
    radius: field.number({ default: 0.5, unit: "m", doc: "roll only." }),
    phase: field.number({}),
    lastPosition: field.vec3({ unit: "m" }), // state
  },
});

export const CutoutMotion = defineComponent("cutoutMotion", {
  doc: "Idle wobble plus pop-in/out, flip, fold and flutter for Paper Cutouts (ANI-10).",
  fields: {
    wobble: field.boolean({ default: true }),
    action: field.enum(["none", "popIn", "popOut", "flip", "fold", "flutter"], { default: "none" }),
    actionStartTick: field.tick(),
    phase: field.number({ default: -1 }),
  },
});
```

The animation Plugin adds `feelPose` to every Entity that gains any feel Component (from the feel
query's `onEntityAdded` hook: at once outside phases, so at Level spawn; at the next flush inside a
phase) and removes it when the last one goes; `feelPose` is never authored. Adding or removing
visual Components changes no other query's membership or order (M01 queries keep per-spec
membership), which `replay_test.ts` confirms.

```ts
// packages/animation/src/feel/feel_triggers.ts
export type SquashKind = "land" | "jump" | "anticipate" | "impact" | "pickup";
/** Start a squash on `entity` (adds `squash` with defaults when missing). Tick phases only (TAE5004);
 *  unknown kind TAE5005. A new trigger replaces a running one. */
export function squash(world: World, entity: Entity, kind: SquashKind, intensity?: number): void;
export type CutoutAction = "popIn" | "popOut" | "flip" | "fold" | "flutter" | "none";
/** Start a cutout action (adds `cutoutMotion` when missing). Tick phases only (TAE5004). */
export function playCutout(world: World, entity: Entity, action: CutoutAction): void;
```

Implementation note (stream F): two state fields were added, because a pure function of Component
data needs them: `jiggle.lastY` (the vertical velocity behind the jiggle kick comes from
`transform.position.y` deltas, and `jiggle` had no previous height) and `idleMotion.spinDeg` (the
spin angle accumulates per Tick at `spinDegPerS · motionScale`; computing it as `rate · t` would
jump when "reduceMotion" fades `motionScale`). `lean.angleDeg` and `followThrough.angleDeg` are
**ground tilts** (rotation about world X and world Z, deg), sprung in world space and converted to the
Entity's local frame every Tick, so a turn does not snap the tilt. The animation Plugin's `setup`
installs the `feelPose` hooks; the added hook also starts each layer's motion state (`lastY`,
`lastPosition`, `lastParentPosition`) at the Entity's current position. `FEEL_COMPONENT_NAMES` is
typed `readonly ComponentName[]` (was `readonly string[]`): core's `hashWorld` option
`components` takes `ComponentName`s, so §15.13 did not type-check with `string[]`.

### 10.3 Curves (pure, `src/feel/*_curve.ts`)

- Effective amounts: `E = exaggeration · motionScale`; a scale factor `s` becomes
  `1 + (s − 1) · E · squash.amount`; angles and offsets are multiplied by `E`. Final Y scale is
  clamped to `squashClamp` (except `pickup`).
- **land** (`intensity k = clamp((speed − minSpeed) / (fullSpeed − minSpeed), 0, 1)`):
  `a = 1 + (amount_eff − 1)·k`, `o = 1 + (overshoot_eff − 1)·k`; `[0, squashS]` 1 → a easeOutQuad,
  `[squashS, +overshootS]` a → o easeInOutSine, `[.., +settleS]` o → 1 easeOutQuad. Pivot `base`.
  Diorama full-speed landing: 0.82 → 1.048 → 1; Storybook: 0.70 → 1.08 → 1.
- **jump**: stretch_eff at τ = 0, → relax_eff over `relaxS` easeOutQuad, → 1 over `settleS`
  easeInOutSine. Pivot `center`.
- **anticipate**: 1 → amount over `durationS/2`, back over `durationS/2`, with a backward lean of
  `leanDeg_eff` against the facing direction following the same curve. Pivot `base`.
- **airborne** (while `squash.airborne`): vertical velocity `vy` from `transform.position.y` deltas
  per Tick; target stretch `rise_eff` when `vy > 1 m/s`, `fall_eff` when `vy < −2 m/s`, else 1,
  followed by the `snappy` spring; multiplied with a running trigger curve (a landing squash
  replaces it at once, because the landing resets the spring to 1). Pivot `center`.
- **impact**: 1 → amount over `squashS`, then `1 + (amount − 1) · cos(2π · jitters · u) · (1 − u)`
  over `jitterS`. Pivot `center`.
- **pickup**: uniform scale 1 → `scale` over `upS` easeOutQuad with +0.3 m Y, then → 0 over
  `shrinkS` easeInBack; stays 0 (gameplay despawns).
- Volume preservation (all but pickup): scale `(1/√s, s, 1/√s)`.
- **lean**: target pitch `maxDeg_eff · clamp(speed / locomotion.fullSpeed, 0, 1)` toward the movement direction; a skid
  (acceleration against velocity, `dot < −0.5` and `|a| > 15 m/s²`) targets `−skidDeg_eff`; spring
  from `springs[lean.spring]` via core `springStep`; converted to the Entity's local frame.
- **jiggle**: spring on `value`, kicked by `Δvy / dt · 0.01`, scale Y `1 + clamp(value, ±amount)`
  (volume-preserving).
- **idle**: breath `Y · (1 + b·sin)`, `XZ · (1 − b/2·sin)`; sway roll `swayDeg·sin` with a period
  from `swayPeriodS`; bob `bobM·sin`; amplitudes and periods picked inside the profile ranges by the
  phase hash; spin `spinDegPerS · t` about `spinAxis` (linear, not scaled by exaggeration); pulse
  uniform scale `1 + pulseAmount · sin(2π · pulseHz · t + phase)`, pivot center; all amounts ×
  `motionScale` (spin speed too, so "reduceMotion" halves it).
- **followThrough**: angle springs toward `−clamp(parentAccel · 1.5 deg/(m/s²), ±maxDeg)`; pivot base.
- **toyLocomotion**: horizontal speed from `transform.position` deltas per Tick; phase advances by
  `stepHz · dt · clamp(speed / locomotion.fullSpeed, 0, 1)` (Storybook: 7 Hz at its 7 m/s run, as
  storybook.md asks); amplitude `smoothstep(0.1, 0.4, speed)`. hop: Y
  `hopHeight_eff · |sin(π·phase)|` plus a 0.95 contact squash; waddle: roll `waddleDeg_eff ·
  sin(2π·phase)`; roll: rotation about `up × velocity` by `distance / radius` (`rollDegPerMeter`
  overrides when > 0).
- **cutout**: wobble pitch `wobbleDeg · sin(2π t / wobblePeriodS + phase)` about the bottom edge;
  popIn −90° → 0 over `popS` easeOutBack; popOut 0 → −90° easeInBack; flip yaw 0 → 180° over
  `flipS` easeInOutSine; fold 0 → 90° over `foldS` easeInBack (stays folded); flutter
  `flutterDeg · sin(2π · flutterHz · t)` while the action is `flutter`.

`feelPose` = sum of positions and rotations, product of scales, in the fixed order idle, locomotion,
lean, jiggle, followThrough, airborne, squash, cutout; `pivot` = the running squash's pivot, else
`center` while an airborne stretch or pulse is active, else `base`.

Implementation note (stream F), where the rules above leave a choice:

- `feelPose.position` is an offset and `feelPose.rotationDeg` Euler angles (XYZ order, deg), both in
  the Entity's local frame (the toy faces −Z, +X is its right, +Y up), applied about `pivot`.
  Anticipation leans back with a positive pitch; sway and waddle roll about Z; wobble, pop, fold and
  flutter pitch about the bottom edge (X); flip turns about Y and holds 180°.
- The trigger `intensity` scales every squash kind the way it scales land (`1 + (s − 1) · E · amount
  · intensity`). Anticipation uses easeInOutSine both ways, the impact squash phase easeOutQuad; the
  pickup lift is `0.3 m · E`. Jiggle offsets and follow-through targets are multiplied by `E`; the
  hop contact squash is `1 + (0.95 − 1) · E · amount · amplitude · (1 − |sin(π·phase)|)`.
- Idle amounts and the cutout wobble and flutter amplitudes scale by `motionScale` only (per-preset
  amounts, like idle); pop, flip and fold angles are fixed geometry.
- roll turns about the toy's local side axis by the distance travelled along its facing (−Z), which
  is `up × velocity` for a toy facing its motion; the angle accumulates in `toyLocomotion.phase`
  (deg). Sideways motion does not roll.
- A landing resets the airborne spring when `squash.kind` is `land` and it was triggered this Tick
  or the previous one (so a trigger from a System after `animation.feel` still replaces the stretch).
- A move of more than 2 m in one Tick reads as a teleport: the layers reset their velocity instead
  of reacting to it.
- Under a Preset Blend the lean spring is the `lean.spring=*`-weighted mix of the named springs.
  Games without the style Plugin use the Diorama profile.

### 10.4 System

| System           | Phase      | Order                                                                | Job                                                                                                                                                                        |
| ---------------- | ---------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `animation.feel` | `postTick` | after `animation.tweens`, before `core.hierarchy`; label `animation` | reads the feel Components, `transform`, `parent` (followThrough) and the Style Vector's `animation.*` channels; writes state fields and `feelPose`. Allocation-free (U11). |

Animation still imports only core and style; the landing trigger is engine glue (§12.4). The curves
above use core's `ease` (§2.1) for every named easing.

---

## 11. How style meets Ticks, interpolation, the render snapshot, camera rigs, debug draw and capture

### 11.1 Schedule (M03 additions marked +)

The schedule of the sandbox "hello" Game after M03, in the M02 §4.9 format. Headless runs the
`input` to `postTick` rows without `render.snapshot`; the browser runs every row.
`hello_level_test.ts` asserts exactly this table (stream 0 writes it on day 1, M02 rule 1):

```text
phase       #   system                    plugin     after / before
input       1   input.poll                input
preTick     1   input.latch               input
tick        1   engine.cameraControl      engine
tick        2   engine.playerIntent       engine     after engine.cameraControl
tick        3   hello.move                hello
tick        4   hello.bump                hello      after hello.move
tick        5   hello.hop                 hello
tick        6 + sandboxReference.scheduledBursts   sandboxReference
tick        7   physics.sync              physics    (label phaseEnd)
tick        8   physics.controllers       physics    after physics.sync
tick        9   physics.step              physics    after physics.controllers
postTick    1   physics.writeback         physics    (label physicsWriteback)
postTick    2   physics.debugDraw         physics    after physics.writeback
postTick    3   engine.cameraZones        engine     after physicsWriteback
postTick    4 + engine.feelTriggers       engine     after physicsWriteback, before style.evaluate
postTick    5 + style.evaluate            style      after physicsWriteback, before label animation (label style)
postTick    6   hello.squashOnBump        hello      before animation.tweens
postTick    7   animation.tweens          animation  after physicsWriteback, before core.hierarchy (label animation)
postTick    8 + animation.feel            animation  after animation.tweens, before core.hierarchy (label animation)
postTick    9   core.hierarchy            core
postTick    10  render.snapshot           render     (browser; label phaseEnd)
preRender   1 + render.quality            render     (browser)
preRender   2   render.style              render     upload style uniforms, interpolated (§6.6)
preRender   3   render.sync               render     + feelPose, hulls, blobs, cutouts, tufts
preRender   4 + render.particles          render     after render.sync
preRender   5   render.camera             render
preRender   6   render.lights             render     light pool (§7.7)
preRender   7   render.cull               render
preRender   8 + style.debugDraw           style      (browser)
render      1   render.draw               render     pipeline, then debug draw pass, then stats
postRender  1   input.haptics             input
postRender  2   engine.overlay            engine     (browser)
```

Where two Systems carry no constraint between them (postTick 2–6), the order is the scheduler's
registration-order tiebreak (M01 §3.8); if the first run of `hello_level_test.ts` shows a different
tiebreak, stream 0 adds the missing explicit `after`/`before` so this table holds.

Implementation note (stream 0): `printSystems()` lists every registered System whatever the phase,
so the headless table also prints `preRender 1 style.debugDraw style` (registered headless; headless
never runs `preRender`). The `sandboxReference.scheduledBursts` row appears when the sandbox Plugin that
registers it (stream Q) is part of the Game; `hello_level_test.ts` checks the hello Game without it.

### 11.2 Interpolation

- Render already interpolates `transform` and `mesh.offset` between the last two Tick snapshots by
  the Frame alpha. `render.snapshot` adds `feelPose` (10 floats) to each `MeshSlot` snapshot, so
  squash, lean and bob are as smooth as movement at any display rate.
- Style: `style.evaluate` keeps `previousVector`/`vector` per Tick (and the Palette Vector's
  `previous`/`values`). `render.style` lerps them by the same alpha into the uniform scratch (§6.6),
  with shortest-path angles and OKLab colors. A Frame with several Ticks uses the last two. `set()`
  writes both vectors (no smear across an instant change).
- The camera rigs read interpolated camera channels through the same scratch (`threeQuarter`:
  `camera.*`; `sideScroller`: `camera.sideScroller.*`).

### 11.3 Camera rigs and Tick readers

- `usedCameraYawDeg(world)` (renamed from `activeCameraYawDeg`, M02 §8.3; the old name stays as a
  deprecated alias until M04) reads `camera.yawDeg` from `style.vector` (the Tick-evaluated value),
  so camera-relative movement stays deterministic while a style transition moves the yaw.
  `selectUsedCamera` replaces `selectActiveCamera` the same way.
- The side-scroller rig reads its numbers from `camera.sideScroller.*` channels instead of
  `CAMERA_RIG_DEFAULTS.sideScroller`; Diorama and Storybook carry the M02 values, so behaviour does
  not change (M02 §18). `CAMERA_RIG_DEFAULTS.sideScroller` stays exported, documented as "the values
  of the shipped presets' `camera.sideScroller`", and a test asserts equality. The rig code lives in
  `backend/camera_rig.ts` and `backend/rigs/*` (stream C); `selectUsedCamera`/`usedCameraYawDeg`
  are added to `camera/active_camera.ts` next to the deprecated names (the existing
  `backend/rigs/used_camera.ts` keeps its `UsedCameraSelector`).
- The tick-phase engine glue `engine/src/glue/camera_control_system.ts` stops reading
  `style.preset` (which allocates whenever the version changes, i.e. every Tick of a transition):
  the three-quarter pitch comes from `style.vector[styleChannel("camera.pitchDeg")]` and the
  side-scroller pitch from `camera.sideScroller.pitchDeg` (offsets cached at Plugin build), not from
  `CAMERA_RIG_DEFAULTS.sideScroller`.
- `camera.projection` never changes during a blend (§4.1); an instant change through `set` reaches
  the rigs at the next Frame together with the Quality-switch recompile (§8.5).
- Blending two presets blends their camera numbers like any other channel, but the shipped presets
  carry identical three-quarter `camera.*` numbers and identical `camera.sideScroller` numbers
  (§3.4, §3.5), so a Diorama ↔ Storybook blend or transition never moves a camera, and neither the
  split view nor the blend baseline needs a camera pin. A Game preset with different camera numbers
  blends them (its choice). `camera_values_test.ts` asserts both shipped presets' `camera` sections
  are equal except `shakeScale` (also equal).

Implementation note (stream C): `stepSideScrollerFraming(state, input, dt, settings?)` gains an
optional fourth parameter (default `CAMERA_RIG_DEFAULTS.sideScroller`), through which the rig
passes the Frame's `camera.sideScroller.*` values; the rigs read their numbers from
`camera/camera_params.ts` (`CameraStyleValues`, filled from the interpolated vector each Frame).
Render multiplies shake by `renderer.shakeScale × camera.shakeScale` (§11.7).

### 11.4 Render snapshot and Level loads

- Level load (engine): despawn → `physics.reset` → Perspective → **style** (`LevelDefinition.style`,
  §12.3) → spawn → setup → `physics.settle` → browser: `renderer.prewarm()` (§8.3: scene-pass
  compile and one off-screen render inside the guard exemption; not awaited by `loadLevel`, which
  stays synchronous at the Tick boundary).
- New materials appear only for new `(family, colorRef, roleClass, layer, rimScale, kind)` keys,
  and new node builds only for new render-object variants (§6.1); a Level that reuses both builds
  nothing.

Implementation note (stream E): the prewarm starts at the first rendered Frame after the load
(the browser's `engine.overlay` System, postRender), because the load itself only spawns
Entities and `render.sync` creates their render objects in the next Frame; a prewarm started at
the load would compile an empty scene. Browser `start()` awaits the first Level's prewarm
(`engine/src/level_prewarm.ts`; at most 2 s waiting for that Frame on a hidden page), so
`__toyart.state().ready` is true only after it and e2e recompile counters never see its warm-up
builds. Later Level loads are not awaited.

### 11.5 Debug draw

Debug draw is drawn after the post pipeline in its own pass (no tone mapping, grade, fog, outlines or
DoF on debug lines) and is excluded from captures unless `capture({ debug: true })`.
`style.debugZones` draws Style Zones (§4.9). The physics debug view (F4) is unchanged.

### 11.6 Capture through the pipeline (QA-04 path)

`capturePixels({ width, height, debug, deterministic })` (and M01's `capture()`, which calls it)
renders the **same** `RenderPipeline` as `render.draw` (U9). Steps, in order (D = only with
`deterministic: true`):

| # | Step                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| - | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | If a Quality switch is in flight, await it (§8.5).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 2 | D: use **interpolation alpha 1** (the exact state after the last Tick) for transforms, `feelPose`, the Style and Palette Vectors and `toyart_tickTime = tick · fixedDelta` of the last simulated Tick. Otherwise the current Frame alpha.                                                                                                                                                                                                                                                                                                                           |
| 3 | Upload style uniforms through the `render.style` code path with that alpha.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 4 | Run the Frame render work for that state: sync, camera, lights, cull, blob shadows, particles. D: every camera-rig spring, look-ahead and dead-zone offset and the DoF focus smoothing (`center`, `focusDepth`, §8.2) are **snapped** to their targets for this render (rig state is saved and restored after step 9, so the next regular Frame is undisturbed).                                                                                                                                                                                                    |
| 5 | Switch the renderer to the **capture canvas target** (`backend/capture_target.ts`): a `CanvasTarget` of exactly `width × height` at pixel ratio 1 (backed by an `OffscreenCanvas` where available, else a detached canvas; cached per size), via `renderer.setCanvasTarget` (three 0.187). three's `PassNode`, `GTAONode` and `BloomNode` resize to `renderer.getDrawingBufferSize()` every Frame (§0.1), so this is what makes every pass run at the capture size; device pixel ratio and the canvas size play no part. Set the camera aspect to `width / height`. |
| 6 | D: open the guard exemption, `await scenePass.compileAsync(renderer)` and run one warm-up render of the pipeline into the capture target (as §8.5 steps 4–5), then close the exemption, so nothing builds lazily inside the measured render. The first capture of a new size builds new render objects (new render context), never rebuilds existing ones.                                                                                                                                                                                                          |
| 7 | Advance the node frame once (`frame_advance.ts`: one `renderer._nodes.nodeFrame.update()`, private member typed in `three_types_post.ts`, pinned to three 0.187, GPU-tested) so FRAME-updated passes (scene pass, GTAO, bloom, blur) re-render. Outline width (with its 1 px floor) and tilt-shift/DoF pixel radii scale by `height / 1080` (the art-style rule), so the capture equals what a viewport of that height shows.                                                                                                                                       |
| 8 | Render the pipeline into an RGBA8 `RenderTarget` of `width × height` (sRGB-encoded output, §8.1) with `renderer.setRenderTarget(target)` before `pipeline.render()`; debug draw only with `debug: true`.                                                                                                                                                                                                                                                                                                                                                            |
| 9 | `readRenderTargetPixelsAsync`, flip rows on WebGL2 (M01), restore the canvas target, camera aspect, render target and rig state, mark the next Frame to re-render the pipeline.                                                                                                                                                                                                                                                                                                                                                                                     |

Uniforms use the Tick-derived time (U6), so a deterministic capture after `step(N)` while paused is
byte-reproducible on one machine, backend and browser build (§0.1). Without `deterministic`, steps
2 and 4 use the live alpha and smoothing, so a capture mid-game shows exactly the current Frame
(`capture.e2e.ts` compares it with a canvas screenshot, U9). `capturePixels` does not count as a
Frame (`frameTimes()` and `stats.fps` unchanged).

Implementation note (stream C): the steps run as 1, 5, 6, then 2–4, then 7–9: the deterministic
warm-up awaits the scene-pass compile, so the Frame state is prepared and snapped after it, and
the backend skips its regular Frame work while a capture is in flight, so no Frame can interleave.
The canvas target, camera aspect and rig state are restored before the asynchronous readback.
`toyart_tickTime` is `(tick − 1 + alpha) · fixedDelta` with `tick` = Ticks completed, which is
`tick · fixedDelta` at alpha 1 as step 2 requires (U6's `(tick + alpha)` names the simulated Tick
index). The default capture size is the canvas drawing-buffer size.

### 11.7 Accessibility

- Style Layer `"reduceMotion"` (registered in every registry; priority 1000):
  `{ animation: { motionScale: 0.5 }, camera: { shakeScale: 0, rollDeg: 0 } }`. Engine pushes it at
  start when `prefers-reduced-motion: reduce` matches (browser). Games toggle it with
  `game.style.push("reduceMotion")` / `release()`. Render multiplies shake by
  `renderer.shakeScale × camera.shakeScale` (M02's commitment "reduceMotion feeds shakeScale").
- `colorAssist`, `reduceFlash`, `readableFont` layers are A11Y work in M18 (§19); the stack already
  supports them as high-priority layers.

---

## 12. `@toyart/engine`: wiring, options, Level style, glue, automation, overlay, exports

### 12.1 Options and wiring

```ts
// packages/engine/src/game_options.ts (changes)
export interface GameOptionsBase {
  // ...
  /** Default "diorama". A preset id, a full preset, or { blend, overrides } (STY-04). */
  readonly style?: StyleSpec;
  /** M01; applied after the spec's own overrides. */
  readonly styleOverrides?: readonly StyleOverride[];
  /** Extra Style Presets usable in blends by id. */
  readonly stylePresets?: readonly StylePreset[];
  /** Extra named palettes ("myGame/night"). */
  readonly palettes?: Readonly<Record<string, StylePalette>>;
  /** Named Style Layers for Style Zones and style.push(id). */
  readonly styleLayers?: Readonly<Record<string, StyleOverride>>;
  /** Extra Cosmetic Generators for the "generators" Resource. */
  readonly generators?: readonly Generator[];
}
export interface BrowserGameOptions extends GameOptionsBase {
  // ...
  /** M01; "auto" = coarse pointer -> low, else high, then the step-down monitor. */
  readonly quality?: "auto" | "low" | "medium" | "high";
}
```

`collectPlugins` order: style (`createStylePlugin({ style, overrides, presets, palettes, layers })`),
**procgen** (`createProcgenPlugin({ generators })`), input, animation, physics, render, engine, the
Game's Plugins. `game.style` stays `StyleState`; `game.generators: GeneratorRegistry` is added to
`GameBase`.

### 12.2 URL options (additive)

| Param       | Values                                                                              | Effect                                                     |
| ----------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `?quality=` | `auto`, `low`, `medium`, `high`                                                     | overrides `createGame({ quality })`                        |
| `?style=`   | `diorama`, `storybook`, or `id:weight,id:weight` (e.g. `diorama:0.7,storybook:0.3`) | overrides `createGame({ style })` (keeps `styleOverrides`) |

Invalid values log TAE9004 (M01) and are ignored.

### 12.3 Level style

```ts
// packages/engine/src/level.ts (additive)
export interface LevelDefinition {
  // ...
  /** Applied at Level load after the Perspective, before entities spawn. Omitted: style unchanged. */
  readonly style?: StyleSpec;
  /** Omitted or durationS 0: style.set (instant). Otherwise style.transition with these options. */
  readonly styleTransition?: StyleTransitionOptions;
}
```

Step 1 of the Level load validates `style` with `resolveStyleSpec` (TAE4003/TAE4005/TAE4006 thrown
before anything changes; TAE4012 when `styleTransition` is set and the projection differs from the
current one, §4.1).

### 12.4 Glue

| System                | Phase      | Order                                                   | Job                                                                                                                                                                                                                                                                            |
| --------------------- | ---------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `engine.feelTriggers` | `postTick` | after label `physicsWriteback`, before `style.evaluate` | reads `characterLanded`, `characterJumped`; for Entities with `squash`: land → `squash(world, e, "land", k)` with `k = clamp((speed − minSpeed) / (fullSpeed − minSpeed), 0, 1)` from the Style Vector (skipped when `k = 0`); jump (any kind) → `squash(world, e, "jump", 1)` |

`camera_physics_seam.ts` implements the new `groundBelow` (Rapier `castRay` downward on
`cameraBlockingLayers`). `glue/reduce_motion.ts` pushes `"reduceMotion"` (§11.7).

Implementation note (stream E): `groundBelow` returns the hit point's world Y of a
`physics.raycast` straight down on the camera-blocking layers (sensors excluded), reusing the
seam's query options, so it allocates nothing. `engine.feelTriggers` handles landings and jumps
in one loop with a single `squash` call site (a jump is a landing at `fullSpeed`, intensity 1):
with two call sites V8 stopped inlining `squash` and boxed every fractional intensity, which
failed the `feel_triggers_alloc_test.ts` gate. Browser Games push "reduceMotion" when they are
created (`glue/reduce_motion.ts`), so headless Games never do.

### 12.5 Automation additions (`ToyArtAutomation` stays `version: 1`; additive)

```ts
// packages/engine/src/automation_style.ts
interface ToyArtAutomation {
  // ...
  style(): {
    readonly version: number;
    readonly layoutVersion: number;
    readonly base: { readonly blend: Readonly<Record<string, number>>; readonly overrides: number };
    readonly layers: readonly StyleLayerInfo[];
    readonly transitioning: boolean;
  };
  /** durationS > 0: style.transition, else style.set. JSON-safe specs only (preset ids and blends). */
  setStyle(spec: StyleSpec, options?: StyleTransitionOptions): void;
  quality(): {
    readonly level: QualityLevel | "none";
    readonly auto: boolean;
    readonly switching: boolean;
  };
  setQuality(level: QualityLevel): Promise<void>;
  renderInfo(): {
    readonly backend: "webgpu" | "webgl2" | "none";
    readonly quality: QualityLevel | "none";
    /** renderer.adapter; with backend and the OS it forms the baseline key (§13.3). */
    readonly adapter: "swiftshader" | "gpu" | "unknown";
    readonly programs: number;
    readonly nodeBuilds: number;
    readonly pipelinesCreated: number;
    readonly drawCalls: number;
    readonly triangles: number;
    readonly materials: number;
    readonly effects: {
      readonly ao: boolean;
      readonly edgePass: boolean;
      readonly bloom: boolean;
      readonly dof: "lite" | "medium" | "high";
      readonly antialias: "fxaa" | "msaa4";
      readonly outline: "hull";
      readonly hullRoles: readonly string[];
      readonly shadowMapSize: number;
    };
  };
  /** Raw capture for QA-04: base64 RGBA8, top row first. QA-04 passes deterministic: true. */
  capturePixels(
    options?: CaptureOptions,
  ): Promise<{ readonly width: number; readonly height: number; readonly rgba: string }>;
  /** renderer.frameTimes(): the last <= 600 Frame durations in ms, oldest first (probe:fps). */
  frameTimes(): number[];
  /** renderer.screenRect for the checklist pixel probes; null when the Entity has no render object. */
  screenRect(
    entity: number,
    size: { readonly width: number; readonly height: number },
  ): ScreenRect | null;
}
```

Headless Games return `quality().level: "none"` and reject `setQuality`/`capturePixels` with TAE2002
(M01 "renderer unavailable"); `frameTimes()` returns `[]` and `screenRect()` throws TAE2002.

Implementation note (stream E): `renderInfo().effects` needs the graph the backend actually
built (FXAA instead of MSAA for `medium` on WebGL2), which only render knows, so the render handle gains one read-only member,
`Renderer.effects: RenderEffects | null` (null until `start()`; `RenderEffects` has the
`renderInfo().effects` shape and is exported from `@toyart/render` and `@toyart/engine`). Before
the backend exists `renderInfo()` falls back to the Quality Preset's settings. `?style` ids are
checked against the shipped presets and `createGame({ stylePresets })`; an unknown id logs TAE9004
(the URL value is ignored) instead of failing `createGame` with TAE4003. A single non-shipped id
becomes `{ blend: { id: 1 } }`.

### 12.6 Debug overlay (F3) rows (additive)

`[data-toyart-overlay-quality]` "high (auto)" / "medium · switching"; `[data-toyart-overlay-style]`
"diorama 0.70 · storybook 0.30 · 2 layers · 45 %"; `[data-toyart-overlay-programs]` "38 programs ·
0 rebuilds" (rebuilds = TAE2013 count). `overlayRows(snapshot)` stays pure and tested.

Implementation note (stream E): `StyleState` exposes no transition progress (§4.8), so the style
row ends with "transitioning" while a transition or layer fade runs instead of a percentage. The
rebuild count comes from the Game's log book (every TAE2013 warning since `createGame`).

### 12.7 `packages/engine/mod.ts` additions

`EaseName`, `EASE_NAMES`, `ease`: their re-export source moves from `@toyart/animation` to
`@toyart/core` (moved, §2.1); still one export each (the existing `ease`/`EASE_NAMES` line in
`engine/mod.ts` changes its `from`).
From style: `StyleSpec`, `StyleBlendSpec`, `StyleTransition`, `StyleTransitionOptions`, `StyleLayer`,
`StyleLayerOptions`, `StyleLayerInfo`, `StyleRegistry`, `StylePalette`, `StyleColor`, `PaletteKey`,
`SkyStyle`, `FogStyle`, `ParallaxStyle`, `AnimationFeel`, `DetailRecipeId`, `StyleCheckIssue`,
`storybookPreset`, `SHIPPED_PALETTES`, `SHARED_PALETTE_SLOTS`, `FAMILY_DETAIL_RECIPE`,
`resolveStyleSpec`, `completeStylePreset`, `resolveStyleColor`, `checkStylePreset`, `styleChannel`,
`STYLE_LAYOUT`, `StyleZone`, `StyleAnchor`, `StyleOverrideComponent`, `StyleTransitionFinished`.
From render: `QualityLevel`, `QualitySettings`, `QUALITY_LEVELS`, `qualitySettings`, `Readability`,
`ReadabilityRole`, `ScreenRect`, `CaptureOptions`, `PaperCutout`, `ParallaxLayer`, `FeltTufts`,
`ParticleEmitter`, `ParticleBurst`, `ParticlePreset`, `ParticlePresetName`, `PARTICLE_PRESETS`,
`PARTICLE_PRESET_NAMES`, `emitParticles`, `usedCameraYawDeg`, `selectUsedCamera` (old names kept
as deprecated re-exports).
From animation: `FeelPose`, `Squash`, `Lean`, `Jiggle`, `IdleMotion`, `FollowThrough`,
`ToyLocomotion`, `CutoutMotion`, `FEEL_COMPONENT_NAMES`, `squash`, `playCutout`, `SquashKind`,
`CutoutAction` (the M01 tween API, `tween`, `tweenSequence`, `cancelTweens`, is already exported and
unchanged).
From procgen: `defineGenerator`, `Generator`, `GeneratorRegistry`, `cutoutOutline`, `scatterPoints`.

---

## 13. Sandbox reference Levels, split view, baselines and QA-04; the demo slice

### 13.1 Reference Levels (STY-13)

Two Levels in `sandboxLevels` (`?level=referenceDiorama|referenceStorybook`; new sandbox Actions
`levelReferenceDiorama` on Digit5 and `levelReferenceStorybook` on Digit6), built only from M01
shapes, Paper Cutouts, felt tufts and the block kit (no glTF until M04). `referenceDiorama` uses only
`SHARED_PALETTE_SLOTS` (it is also rendered under Storybook and blends: split view, blend case,
negative control); `referenceStorybook` may also use Storybook's own slots (`grass-cap`, `hill-near`,
`hill-far`, `cloud`, `block-accent`). No Player, no `playerInput`, no physics bodies: the Levels are
identical headless and in the browser. Gameplay-role Entities carry `readability` with the listed
role; the hero and the gear carry `name: "hero"` / `name: "gear"` for the pixel probes (§13.4).
New sandbox Actions do not affect the M02 recordings (an Action a recording lacks stays released
headless, M02 §9.4).

| Group                | `referenceDiorama` (`perspective: "topDown"`, `style: "diorama"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `referenceStorybook` (`perspective: "sideScroller"`, `style: "storybook"`)                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ground               | 24 × 16 m felt board (`felt`, `felt-grass`), wooden-block border (`wood`), one `feltTufts` patch 8 × 6 m at (−6, 0, −3) (seed 1, density 12; 96 / 288 / 576 clusters on low / medium / high, one draw, §9.4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | ground blocks with grass caps (`felt` `grass-cap` over `clay` `soil`), a floating 3 × 1 platform, a bonus block (`glossyPlastic` `block-accent`)                                                              |
| Material sphere grid | 13 spheres Ø 0.8 m, one per family, 5 × 3 grid, spacing 1.4 m: vinyl `hero-primary`, glossyPlastic `sky-blue`, clay `coral`, felt `mint`, wood `wood`, ceramic `cream`, fabric `lavender`, paper `warm-paper`, gelWater `sky-blue`, collectible `collectible`, emissive `sunflower`, paintedMetal `tomato`, glassMarble `bubblegum`                                                                                                                                                                                                                                                                                                                                                                        | the same 13 spheres in one row on a shelf plank at z = 0                                                                                                                                                      |
| Character lineup     | one row at z = +2.5 m, x = −4.5, −2.25, 0, 2.25, 4.5 (fixed in `character_lineup.ts`): player (capsule 0.6 × 1 × 0.6 + sphere head Ø 0.45, `vinyl` `hero-primary`, role `player`), NPC (rounded box `vinyl` `dark-wood` + head `vinyl` `cream`, role `character`; ΔL 0.24–0.29 from both presets' `felt-grass`, never `coral`, diorama.md readability check), gear (cylinder Ø 1.0 × 0.2 m standing upright facing the camera, `collectible`, role `collectible`, `idleMotion: { spin: true, bob: true }`), hazard (sphere Ø 0.9 + 8 cones, `glossyPlastic` `hazard` with `hazard-stripe` torus rings, role `hazard`, `idleMotion: { pulse: true }`), a 2 m interactive crate (`wood`, role `interactive`) | same lineup on the ground blocks                                                                                                                                                                              |
| Kit Piece set        | 1 × 1 × 1 rounded blocks (`wood`, `clay`), a 2-step stair (`clay`), fence posts and rails (`wood`), a wall module with seam grooves (`ceramic` `cream`), a felt ramp (cutouts: Paper Cutout row)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 1 × 1 and 2 × 1 blocks, a 22.5° slope, a one-way cap, and the parallax backdrop: L0 bush cutout (+4 m), L2 near hills (−6 m), L3 hills (−25 m), L4 far hills (−80 m, 40 m wide, 1 % edge), L5 clouds (−150 m) |
| Paper Cutout row     | one of each shape, each with `cutoutMotion: {}` (wobble ±1°, 4 s, phase from the Entity id): `hill` 6 m wide × 2.4 m (edge auto: 0.03 m, ≤ 3 m tall), `cloud` 2 m, `bush` 1.2 m, `star` 0.8 m, `rect` sign 0.8 × 0.5 m, `polygon` fir tree 2.5 m tall (9 points, fixed in `cutout_row.ts`); colors `felt-grass`, `cream`, `mint`, `sunflower`, `warm-paper`, `felt-grass`; seeds 1..6                                                                                                                                                                                                                                                                                                                      | row at z +5.5 on the board, `facing: "camera"`                                                                                                                                                                |
| Particles (seeded)   | three sources at fixed Ticks: `sparkle` burst at Tick 18 (seed 7) 0.4 m above the gear; `landingPuff` burst at Tick 20 (seed 11) at the hero's feet; a `particleEmitter` `dustMotes` (rate 4/s, seed 3) 1.5 m above the board center from Tick 0                                                                                                                                                                                                                                                                                                                                                                                                                                                           | as listed                                                                                                                                                                                                     |
| Camera               | fixed `camera` Entity, three-quarter rig, no follow target, aimed at the board center                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | fixed side-scroller camera at x = 0                                                                                                                                                                           |

Bursts at fixed Ticks use a sandbox-local Component and System (not engine API; the gameplay API stays
`emitParticles`, §9.3):

```ts
// apps/sandbox/src/levels/reference/scheduled_bursts.ts
export const ScheduledBurst = defineComponent("scheduledBurst", {
  doc: "Sandbox only: emit one particle burst this many Ticks after the Entity spawned.",
  visual: true,
  fields: {
    preset: field.enum(PARTICLE_PRESET_NAMES, { default: "sparkle" }),
    afterTicks: field.integer({ default: 0, min: 0 }),
    seed: field.integer({ default: 1 }),
    spawnTick: field.tick(), // state: set on the first run (-1 before)
    done: field.boolean({ default: false }), // state
  },
});
/** System "sandboxReference.scheduledBursts", phase tick: emitParticles(world, preset, position, { seed }) once. */
export const scheduledBurstsSystem: SystemDefinition;
```

Capture timing (manifest: 30 Ticks after the Level loads, paused, all 30 stepped with no Frame in
between): the sparkle is 12 Ticks (0.2 s of 0.4 s) and the puff 10 Ticks (0.17 s of 0.35 s) into
their lives, because each burst carries its emitting Tick (`particleBurst.tick`, §9.3); about two
motes are alive; every idle motion, spin, pulse and cutout wobble has a defined phase. Spawn records
are seeded and Tick-timed and the vertex stage evaluates them from `toyart_tickTime` (§9.3, U6), so
the particles are byte-reproducible in captures. Both Levels get a headless smoke test (spawn, 30 Ticks, no TAE warnings, every Entity's
family/slot resolves in both palettes for `referenceDiorama`, `hashWorld` stable across two runs).

Implementation note (stream Q): the table's Storybook "Paper Cutout row" cell reads like the Diorama
placement; `referenceDiorama` puts the row at z = +5.5 on the board facing the camera, and
`referenceStorybook` puts the same row at z = −1 behind its lineup (`facing: "fixed"`, the side
view already faces it). `scheduledBurst` timing: the first run records `spawnTick` (the index of
the first Tick after the spawn) and the burst fires in Tick `spawnTick + afterTicks`, so
`afterTicks: 18` / `20` fire in Ticks 18 / 20 of a Level loaded at start (12 and 10 Ticks old after
30). Reference builders bevel every rounded box at 6 % of the smallest size (≥ 1 cm), above the 4 %
rule, and use no sharp `box` shape. The reference Levels also register the sandbox Plugin
`sandboxReference` (`scheduledBurst`, in `levels/reference/reference_plugin.ts`; named `sandbox`
before the review), now part of `sandboxPlugins` (`hello`, `sandboxReference`,
`sandboxPhysics`); the level Actions for Digit5–7 are handled by `sandboxPhysics`'
`switchLevel` like Digit1–4.

### 13.2 Split view and blend slider (milestone demo)

`apps/sandbox/index.html?view=split` (`src/split_view.ts`) creates **three Games** in three
side-by-side containers, all with `level: referenceDiorama`: pane 1 `style: "diorama"`, pane 2
`style: "storybook"`, pane 3 `style: { blend: { diorama: 0.5, storybook: 0.5 } }`. No camera pin is
needed: the shipped presets share their camera numbers (§11.3), so the three panes frame the toy
table identically. Pane 3 owns the page-level services: it alone is created with the page's
`automation`/`debug` defaults (so `window.__toyart`, the F3/F4 dev keys and the debug overlay
belong to it); panes 1 and 2 are created with `automation: false`, `debug: false` and
`urlOptions: false`. Each Game pushes its own `"reduceMotion"` layer when the media query matches
(per-Game state, consistent across panes). `src/style_controls.ts` (HTML in pane 3's Overlay slot)
adds a range slider (0..1,
step 0.01) that calls `pane3.style.set({ blend: { diorama: 1 − x, storybook: x } })` and an
"Animate 2 s" button that calls `pane3.style.transition(..., { durationS: 2 })` toward the other end,
plus a live readout of `renderer.stats.programs` and `nodeBuilds` per pane (the zero-recompile
evidence on screen). `apps/sandbox/e2e/split_view.e2e.ts` checks it (§16.3).

Parallax cutout background behind the platformer course: the sandbox Level **`platformerStorybook`**
(`src/levels/platformer_storybook.ts`, Action `levelPlatformerStorybook` on Digit7,
`?level=platformerStorybook`) spawns exactly `platformerCourse`'s content plus the parallax backdrop
(`src/levels/parallax_backdrop.ts`: L0 bush +4 m, L2 hills −6 m, L3 hills −25 m, L4 far hills −80 m,
L5 clouds −150 m, each a `paperCutout` + `parallaxLayer` + `cutoutMotion`) with `style: "storybook"`.
`platformerCourse` itself is unchanged, so the M02 recordings, which load it, keep their Entity ids
and State Hashes.

The M02 sandbox player (the controllable toy of exit criterion 6, spawned by the platformer, yard and
park Levels) gains only visual Components: `squash: {}`, `lean: {}` and
`readability: { role: "player" }`. Its `mesh`, physics and input data are untouched, so
`replay_test.ts` passes against the committed recordings without `deno task recordings`.

Implementation note (stream Q): `referenceDiorama` carries `style: "diorama"`, and a Level's style
applies at its load, after `createGame({ style })`; so each split-view pane calls
`game.style.set(<its spec>)` once its `start()` resolved (otherwise all three panes would show
Diorama). The controls sit in pane 3's `[data-toyart-overlay]` element (`pointer-events: auto` on
the panel); the readout's "Δ since the last style change" is measured from the slider/button event.
`main.ts` exposes `globalThis.splitView = { games }` (and `game` = pane 3) only where
`window.__toyart` is pane 3's, for `split_view.e2e.ts`.

Implementation note (stream E): once `quality: "auto"` turned the step-down monitor on (§8.7),
three SwiftShader Games on one page stepped down mid-test and rebuilt (the e2e saw 91 node builds
per pane after "Animate"). Every pane therefore uses `quality: "high"` (`PANE_QUALITY` in
`split_view.ts`) unless the page sets `?quality=`, which also keeps the three panes on one Quality
Preset for the comparison.

### 13.3 Baselines and the manifest

```text
apps/sandbox/baselines/
  manifest.json                    cases, capture settings, thresholds, budgets, browser (below)
  README.md                        how to review, accept and regenerate; the thresholds and why
  webgl2-swiftshader-linux/        committed; produced by CI, accepted from its artifact
    diorama-low.png  diorama-medium.png  diorama-high.png
    storybook-low.png  storybook-medium.png  storybook-high.png
    blend50-medium.png
  local/                           git-ignored; any other backend key (webgpu-gpu-windows/, ...)
```

640 × 360 PNG (RGBA8, opaque). **Backend key** = `` `${renderInfo().backend}-${renderInfo().adapter}-${os}` ``
with `adapter` from `renderer.adapter` (§8.3: `"swiftshader"`, `"gpu"` or `"unknown"`) and `os` =
`Deno.build.os` of the test runner (`linux`, `windows`, `darwin`). CI (ubuntu, Playwright headless
shell, SwiftShader) is the only producer of committed baselines in M03; a WebGPU key arrives with a
GPU runner (§19). Negative-control cases have no PNG of their own; they compare against their
`against` case.

```ts
// tools/visual/visual_manifest.ts
/** apps/sandbox/baselines/manifest.json. Parsed and validated by parseVisualManifest (throws on any problem). */
export interface VisualManifest {
  readonly format: "toyart-visual-manifest";
  readonly version: 1;
  readonly capture: {
    readonly width: number;
    readonly height: number;
    readonly ticks: number;
    readonly deviceScaleFactor: number;
  };
  /** Must equal apps/sandbox/e2e/browser_flags.ts and the installed Playwright version. */
  readonly browser: { readonly playwright: string; readonly flags: readonly string[] };
  readonly thresholds: DiffThresholds;
  /** Live shader stages after warm-up per Quality Preset. Lowering is free; raising needs a PR note. */
  readonly programBudget: { readonly low: number; readonly medium: number; readonly high: number };
  /** Draw calls on referenceDiorama (PERF-01: desktop 300; low is the mobile budget shape). */
  readonly drawCallBudget: { readonly low: number; readonly high: number };
  readonly backends: { readonly required: readonly string[] };
  readonly cases: readonly VisualCase[];
}
export interface DiffThresholds {
  /** OKLab ΔE of the blurred images above which a pixel differs. */
  readonly pixelDeltaE: number;
  /** Max fraction of differing pixels in the whole image. */
  readonly maxDiffFraction: number;
  /** Max fraction of differing pixels in any 32×32 tile (catches one lost outline). */
  readonly maxTileFraction: number;
  /** Max mean ΔE over all pixels (catches global grading drift). */
  readonly maxMeanDeltaE: number;
}
export interface VisualCase {
  /** kebab-case; also the PNG file name. */
  readonly id: string;
  readonly level: "referenceDiorama" | "referenceStorybook";
  readonly quality: QualityLevel;
  /** JSON StyleSpec (a preset id or { blend, overrides }) applied with __toyart.setStyle after the load. */
  readonly style?: unknown;
  /** "match" (default): compare to its own PNG. "differs": MUST fail the thresholds against `against`. */
  readonly expect?: "match" | "differs";
  readonly against?: string;
  readonly thresholds?: Partial<DiffThresholds>;
}
export function parseVisualManifest(json: unknown): VisualManifest;
```

The committed `manifest.json`:

```json
{
  "format": "toyart-visual-manifest",
  "version": 1,
  "capture": { "width": 640, "height": 360, "ticks": 30, "deviceScaleFactor": 1 },
  "browser": {
    "playwright": "1.63.0",
    "flags": [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--force-color-profile=srgb",
      "--force-device-scale-factor=1"
    ]
  },
  "thresholds": {
    "pixelDeltaE": 0.035,
    "maxDiffFraction": 0.003,
    "maxTileFraction": 0.06,
    "maxMeanDeltaE": 0.006
  },
  "programBudget": { "low": 64, "medium": 96, "high": 128 },
  "drawCallBudget": { "low": 120, "high": 300 },
  "backends": { "required": ["webgl2-swiftshader-linux"] },
  "cases": [
    { "id": "diorama-low", "level": "referenceDiorama", "quality": "low" },
    { "id": "diorama-medium", "level": "referenceDiorama", "quality": "medium" },
    { "id": "diorama-high", "level": "referenceDiorama", "quality": "high" },
    { "id": "storybook-low", "level": "referenceStorybook", "quality": "low" },
    { "id": "storybook-medium", "level": "referenceStorybook", "quality": "medium" },
    { "id": "storybook-high", "level": "referenceStorybook", "quality": "high" },
    {
      "id": "blend50-medium",
      "level": "referenceDiorama",
      "quality": "medium",
      "style": { "blend": { "diorama": 0.5, "storybook": 0.5 } }
    },
    {
      "id": "negctl-outline-off",
      "level": "referenceDiorama",
      "quality": "high",
      "style": { "blend": { "diorama": 1 }, "overrides": { "outline": { "enabled": false } } },
      "expect": "differs",
      "against": "diorama-high"
    },
    {
      "id": "negctl-gear-outline-off",
      "level": "referenceDiorama",
      "quality": "high",
      "style": {
        "blend": { "diorama": 1 },
        "overrides": { "outline": { "targets": ["characters", "interactive", "hazards"] } }
      },
      "expect": "differs",
      "against": "diorama-high"
    },
    {
      "id": "negctl-soft-shading",
      "level": "referenceStorybook",
      "quality": "high",
      "style": { "blend": { "storybook": 1 }, "overrides": { "shading": { "mode": "soft" } } },
      "expect": "differs",
      "against": "storybook-high"
    }
  ]
}
```

```ts
// apps/sandbox/e2e/browser_flags.ts (pinned; hello.e2e.ts, platformer.e2e.ts, visual.e2e.ts,
// style_transition_*.e2e.ts, quality.e2e.ts and capture.e2e.ts all launch with it)
export const SWIFTSHADER_FLAGS: readonly string[] = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--force-color-profile=srgb",
  "--force-device-scale-factor=1",
];
```

Changing a flag, the Playwright version or the comparator algorithm is a baseline-format change: the
same PR regenerates the baselines (§13.4 "Accepting") and updates the manifest.

Implementation note (review): a negative control may bound how much it differs
(`differsAtMost: { diffFraction?, meanDeltaE? }`) and name checklist probes that must still pass
(`probesPass`); both are allowed only on `expect: "differs"` cases. Every shipped control sets both,
so a blank or broken frame cannot pass as "differs as expected".

### 13.4 QA-04 runner, comparator, probes and CI job

**Runner** `apps/sandbox/e2e/visual.e2e.ts` (listed in `serve_and_test.ts`, part of `deno task e2e`):

1. Parse `apps/sandbox/baselines/manifest.json` (`parseVisualManifest`). Compare `browser.flags` with
   `SWIFTSHADER_FLAGS` and `browser.playwright` with the installed Playwright version; any mismatch
   fails with `browser setup changed: regenerate baselines (apps/sandbox/baselines/README.md)` (U12).
2. Launch Chromium once with the flags; one page per case, viewport `capture.width × capture.height`,
   `deviceScaleFactor: 1`.
3. Open `/?level=<level>&quality=<quality>&renderer=webgl2&automation=1&paused=1&seed=1` (the e2e
   build sets `VITE_TOYART_AUTOMATION=true`, `serve_and_test.ts`; `renderer=webgl2` pins the
   backend of the required key); wait for `__toyart.state().ready`.
4. If the case has `style`: `__toyart.setStyle(style)` (instant).
5. `__toyart.step(capture.ticks)`; `capturePixels({ width, height, deterministic: true })` (§11.6).
6. Capture again without stepping; both RGBA buffers MUST be byte-identical (U6, U12).
7. Backend key from `renderInfo()` (§13.3). Baseline from `apps/sandbox/baselines/<key>/<id>.png`
   (committed) or `apps/sandbox/baselines/local/<key>/<id>.png`.
8. Missing baseline: fail when the key is in `backends.required` **and** `TOYART_VISUAL_REQUIRE`
   lists it (CI sets it), otherwise skip the comparison with a notice. The actual PNG is always
   written. `--local` (via `deno task visual -- --local`) writes missing local baselines instead.
9. Compare (`compareImages`, below). `expect: "match"` passes when the result passes;
   `expect: "differs"` passes only when the result **fails** (negative controls prove the comparator
   is sensitive; if one passes, the run fails with `comparator not sensitive: <id> matched <against>`).
10. Probes on every `match` case: `renderInfo().programs ≤ programBudget[quality]`;
    `renderInfo().drawCalls ≤ drawCallBudget.high` on `diorama-high` and `≤ drawCallBudget.low` on
    `diorama-low`; the checklist pixel probes (below).
11. Write `apps/sandbox/e2e/out/visual/<backendKey>/<caseId>/{expected,actual,diff,compare}.png` and
    `apps/sandbox/e2e/out/visual/report.json`: `{ backendKey, three: "0.187.0", detailRecipeVersions,
    cases: [{ id, status, exact, diffFraction, maxTileFraction, worstTile, meanDeltaE, maxDeltaE,
    failure, programs, drawCalls, probes }] }`.

**Comparator** (`tools/visual/compare_images.ts`, pure TypeScript, Deno only; ADR 0037; the algorithm
is fixed, and changing it is a baseline-format change):

```ts
export interface RgbaImage {
  readonly width: number;
  readonly height: number; /** RGBA8, top row first. */
  readonly rgba: Uint8Array;
}
export interface DiffResult {
  readonly pass: boolean;
  /** True when both buffers are byte-identical (SHA-256); all numbers are then 0. */
  readonly exact: boolean;
  readonly diffFraction: number;
  readonly maxTileFraction: number;
  /** Top-left pixel of the worst 32×32 tile. */
  readonly worstTile: { readonly x: number; readonly y: number };
  readonly meanDeltaE: number;
  readonly maxDeltaE: number;
  /** Per-pixel blurred ΔE (width × height), for the diff image. */
  readonly deltaE: Float32Array;
  /** First failing rule; "size" when dimensions differ (numbers are then NaN). */
  readonly failure: null | "size" | "pixels" | "tiles" | "mean";
}
/** Deterministic and pure. */
export function compareImages(
  expected: RgbaImage,
  actual: RgbaImage,
  thresholds: DiffThresholds,
): Promise<DiffResult>;
```

| # | Step                                                                                                                                                                                               |
| - | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 | Size check → `failure: "size"`.                                                                                                                                                                    |
| 2 | **Exact fast path:** `crypto.subtle.digest("SHA-256")` of both buffers; equal → `exact: true, pass: true`.                                                                                         |
| 3 | Each pixel (alpha ignored; captures are opaque) sRGB8 → linear → OKLab with `@toyart/style`'s `hexToOklab` math (`srgb8ToOklab`).                                                                  |
| 4 | Blur the L, a and b planes of both images with the separable 3×3 binomial kernel `[1, 2, 1] / 4` (edges clamp). This forgives one-pixel anti-aliasing jitter without hiding a lost 1–2 px outline. |
| 5 | `ΔE = sqrt(ΔL² + Δa² + Δb²)` per pixel; a pixel differs when `ΔE > pixelDeltaE` (0.035).                                                                                                           |
| 6 | `diffFraction` = differing / all pixels; `maxTileFraction` = worst fraction over the non-overlapping **32×32 tiles** (edge tiles use their real size); `meanDeltaE` = mean ΔE.                     |
| 7 | `pass = diffFraction ≤ 0.003 && maxTileFraction ≤ 0.06 && meanDeltaE ≤ 0.006` (manifest values); `failure` names the first failing rule in that order.                                             |

Why these numbers: an OKLab ΔE of about 0.02 is a just-noticeable difference, so 0.035 lets
quantization noise pass and a visible change fail; 0.3 % of 640×360 (691 px) is below one outlined
character (about 1 500 px); 6 % of a tile (61 px) catches one lost gear outline or blob shadow when
the global fraction is small; the mean rule catches a global grading drift below the pixel threshold.
The tile rule only holds because outlines keep a 1 px floor (§7.1): Diorama's 1.25 px scaled to
360 p would be 0.42 px at opacity 0.6, which the review probe measured at a 5.96 % worst tile (a
margin of zero). Two checks keep the thresholds honest: the synthetic sensitivity case at the real
capture width (1 px ring, opacity 0.6, below) and the single-object control `negctl-gear-outline-off`
(only the gear loses its outline). If either one passes the comparator, `maxTileFraction` is
lowered in the same PR (manifest change, baselines unaffected) until both fail.

Diff artifacts (`tools/visual/diff_image.ts`): `diff.png` = expected in grayscale at 50 % with
`rgb(255, 0, 0)` at `min(1, ΔE / 0.1)` opacity on differing pixels; `compare.png` = expected |
actual | diff side by side (1920 × 360). PNG decoding is `tools/visual/png_decode.ts` (pure TS with
`DecompressionStream`; 8-bit RGB/RGBA, non-interlaced; anything else throws a clear error).

**Checklist pixel probes** (`apps/sandbox/e2e/checklist_probes.ts`, pure functions over the actual
RGBA plus `screenRect` results; failures fail the case and are listed in `report.json`):

| Probe          | Rule                                                                                                                                                                                                                              | Checklist item |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `noPureBlack`  | the 0.1th percentile of OKLab L over all pixels ≥ 0.215 (the checklist's 0.22 minus 8-bit quantization; the grade floor toe guarantees it, §8.1)                                                                                  | 4              |
| `heroReadable` | for `name: "hero"`: grayscale (OKLab L) mean inside its `screenRect` vs the mean of the 8 px surround ring has ΔL ≥ 0.15, **or** a dark ring is present (the 1–3 px band just outside the rect has mean L ≤ surround mean − 0.15) | 6              |
| `gearReadable` | the same for `name: "gear"`                                                                                                                                                                                                       | 6              |

**Accepting and regenerating.** Commands (root `deno.json`, additive):

| Task                            | Does                                                                                                                                                                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deno task visual`              | `TOYART_E2E=1 TOYART_E2E_ONLY=visual` run of `serve_and_test.ts` (build, preview, `visual.e2e.ts` only). `-- --local` writes missing local baselines.                                                                                                                                     |
| `deno task visual:accept <dir>` | `tools/visual/accept_baselines.ts`: copies `actual.png` of every `match` case for the required backend key from a downloaded `visual-regression` artifact into `apps/sandbox/baselines/webgl2-swiftshader-linux/` and prints the diff summary from its `report.json`. Refuses other keys. |
| `deno task probe:fps`           | §16.1 exit criterion 5. Not part of `ci`.                                                                                                                                                                                                                                                 |

Workflow for an intended look change (and the first M03 PR, where every case is "missing baseline"):
push → CI fails or reports missing baselines → download the `visual-regression` artifact →
`deno task visual:accept <dir>` → review `compare.png` of every changed case and list them in the
PR description → commit the PNGs.

**CI** (`.github/workflows/ci.yml`, job `deno`): `timeout-minutes` 25 → 35; env adds
`TOYART_VISUAL_REQUIRE: webgl2-swiftshader-linux`; after `deno task ci`:

```yaml
- name: Upload visual regression results
  if: always()
  uses: actions/upload-artifact@v7
  with:
    name: visual-regression
    path: apps/sandbox/e2e/out/visual/
    if-no-files-found: ignore
    retention-days: 14
```

`always()`, not `failure()`: a green run's actuals are what `visual:accept` takes. Budget: 10 cases ×
(load and compile ≈ 4–8 s on SwiftShader + 30 Ticks + 2 captures) ≈ 1–1.5 min.

Implementation note (stream Q):

- **Activation rule.** The double-capture identity (U12) and an empty guard log (no TAE2013, no
  console error) are checked on every case. Comparator, checklist probes and budgets fail a case only
  once it is compared, i.e. once a baseline exists for its key; until then the case reports
  `missing-baseline` (a failure only when `TOYART_VISUAL_REQUIRE` lists the key) and `report.json`
  still records its probes, programs and draw calls. This is how "assertions activate as streams
  land" is implemented without per-stream switches.
- **Negative controls** compare their capture against the `against` case's **baseline** (committed
  or local), so they also report `missing-baseline` before the first acceptance.
- **Probe geometry.** The surround ring of `heroReadable`/`gearReadable` is every pixel at a
  Chebyshev distance of 1–8 px outside the `screenRect`, the dark-ring band 1–3 px; both are clipped
  to the capture.

Implementation note (integration), superseding the probe geometry above and the table's rule:

- `screenRect` is the projected bounding box, not the silhouette. Its corners show background
  (the hero's mean inside the rect was 0.11–0.12 from the felt although its body is 0.19 away), and
  a rect a few pixels larger than the toy puts the 1–3 px band beyond the outline. The probes now
  compare the rect's **core** (its central half in each axis) with the 1–8 px surround, and look for
  the ring on **crossings**: every row and column through the core, from 3 px outside the rect to
  the core's edge, on both sides. Ring = surround − the median of the crossings' darkest pixels, so
  an outline or contact shadow must run along most of the silhouette; one shaded side is not a ring.
- `heroReadable` and `gearReadable` read a third capture at the art-style reference size
  (1920×1080, rects in its pixels, lengths × 3), because outline widths are defined there; at
  640×360 every outline is floored to 1 px and antialiasing halves its darkness. `noPureBlack`
  keeps reading the 640×360 baseline capture. `renderInfo()` (programs, draw calls) is read before
  that capture.
- `visual.e2e.ts` also asserts that `negctl-gear-outline-off` fails `gearReadable`, so the
  probe demonstrably sees the gear's outline (Diorama ring 0.17–0.22 with it, 0.06 without).
- **Extra tools/visual files**: `png_encode.ts` (pure-TS encoder for the artifacts and local
  baselines; render's `encodePng` needs a 2D `OffscreenCanvas`, which Deno lacks, so
  `png_decode_test.ts` round-trips through it only where one exists and otherwise through
  `png_encode.ts`), `png_format.ts` (CRC, zlib streams), `rgba_image.ts` (`RgbaImage`, re-exported by
  `compare_images.ts`), `visual_report.ts` (the `report.json` shape, shared by the runner and
  `accept_baselines.ts`) and the test helper `synthetic_images.ts`. The runner's browser-free steps
  live in `apps/sandbox/e2e/visual_runner.ts`, the shared page helpers in `sandbox_page.ts`.
- **serve_and_test.ts** gains `TOYART_E2E_ONLY=<file prefix>` (only matching `*.e2e.ts` files; only
  the apps they belong to are built and served) and `--local` (sets `TOYART_VISUAL_LOCAL=1` for the
  tests); `fps_probe.ts` reuses its exported build/preview helpers. Root tasks (stream E):
  `"visual": "TOYART_E2E=1 TOYART_E2E_ONLY=visual deno run -A apps/sandbox/e2e/serve_and_test.ts"`,
  `"visual:accept": "deno run --allow-read --allow-write tools/visual/accept_baselines.ts"`,
  `"probe:fps": "deno run -A apps/sandbox/perf/fps_probe.ts"`.
  Implementation note (CI): `TOYART_E2E_ONLY` takes a comma-separated list of prefixes and
  `TOYART_E2E_SKIP` leaves matching files out; CI runs the e2e files in parallel shards with them,
  checked by `e2e_shards_test.ts`. `TOYART_VISUAL_SHARD=<index>/<count>` splits the QA-04 cases
  round robin over parallel jobs (one `visual-regression-*` artifact each; `visual:accept` takes
  several folders and merges their reports). The visual page's canvas is 160 × 90: captures render
  into their own target, so this only makes the page's own Frames cheap (pixels unchanged).

Implementation note (review): with `TOYART_VISUAL_REQUIRE` set, every case whose measured backend key
is not listed fails ("backend key … is not one of TOYART_VISUAL_REQUIRE"), and all cases must measure
the same key, so an adapter string that classifies differently cannot turn the CI job green without
a comparison. `visual:accept` requires a report entry for every match case and refuses captures the
report marks unusable (not repeatable, logged errors or TAE2013, an unrequired key) unless
`--force` is given; comparator, probe and budget failures are accepted as the intended look change.

### 13.5 Demo slice (`apps/demo/`, public API only)

docs/demo-game.md M03 row: "Diorama look for the Tabletop, Storybook look for the shelves; toy
materials (lacquered wood, felt, vinyl); outlines; Quality Presets".

| Area             | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Files                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Style per Level  | `tabletop.ts`: `style: "diorama"`; `shelf_one.ts`: `style: "storybook"`. The portal switch changes the style at the Level load (instant; the load already hides the cut).                                                                                                                                                                                                                                                                                                                                                                                                  | `src/levels/tabletop.ts`, `shelf_one.ts`                                |
| Materials        | `graybox.ts`'s `BlockLook` family union widens to all 13 families. Tabletop: table top and block border `wood` (lacquered: the preset's clearcoat 0.35/0.25), rug `felt` in `felt-grass`, train track `paintedMetal` in `tomato`, book stack `paper`/`fabric`. Shelves: boards `wood` `light-wood`, book spines `paper` and `fabric`, drawers `wood` `dark-wood`. The player `vinyl` `hero-primary`, gears `collectible`. Every color is in `SHARED_PALETTE_SLOTS`, so both Levels render without TAE4002 under either preset (test-enforced).                             | `src/levels/graybox.ts`, `tabletop.ts`, `shelf_one.ts`                  |
| Roles            | `readability`: player `player` (Diorama hull at 0.8 opacity; Storybook has no `characters` target, per storybook.md; there the meadow `hero-primary` sits ΔL ≥ 0.15 from the ground slots the demo uses, `felt-grass` 0.18 and `light-wood` 0.18, plus rim 0.70, back light and blob shadow), gears `collectible` (outlined in both presets), portals `interactive`. Blob shadows under the player and gears (`auto`).                                                                                                                                                     | `src/player.ts`, `src/levels/*.ts`                                      |
| Feel             | `windupPlayer` adds `squash: {}`, `lean: {}`, `toyLocomotion: { style: "hop" }`, `styleAnchor: {}`; the player squashes on landing through `engine.feelTriggers` with the active preset's amounts (exit criterion 6 on the demo too). Gears add `idleMotion: { spin: true, bob: true }` (checklist item 6: "collectibles gold and spinning").                                                                                                                                                                                                                              | `src/player.ts`, `src/levels/*.ts`                                      |
| VFX              | `collect_gears.ts` (postTick) keeps its collect rule (mark `gear.collected`, which already makes later `triggerEntered` hits no-ops; record progress; haptics), emits `collectBurst` at the gear, calls `squash(world, gear, "pickup")` and, instead of despawning at once, adds the demo Component `despawnAfter: { ticks: round((upS + shrinkS) / fixedDelta) }` (16 Ticks at 60 Hz) so the pickup squash is seen; `despawn_after.ts` (demo Component + postTick System) counts it down and despawns. `landing_rumble.ts` emits `landingPuff` above 3 m/s landing speed. | `src/systems/collect_gears.ts`, `despawn_after.ts`, `landing_rumble.ts` |
| Shelves backdrop | Paper Cutout decorations with `parallaxLayer`: L2 star and cloud cutouts on the wall (`sunflower`, `cream`), L3 a paper window with hills (`felt-grass`, `sky-blue`).                                                                                                                                                                                                                                                                                                                                                                                                      | `src/levels/shelf_one.ts`                                               |
| HUD              | `src/hud/quality_menu.ts`: an HTML `<select>` (Low/Medium/High) in the HUD slot calling `game.renderer.setQuality`; disabled while `renderer.qualitySwitching`.                                                                                                                                                                                                                                                                                                                                                                                                            | `src/hud/quality_menu.ts`, `demo_plugin.ts`                             |
| Tests            | `demo_smoke_test.ts` (each Level loads with its style: `game.style.base.blend`; every `mesh.color` in `SHARED_PALETTE_SLOTS`), `demo_route_test.ts` (route unchanged), `e2e/demo.e2e.ts` (quality round trip low → high; no TAE2013/TAE4002 in `__toyart.logs()`), `demo_imports_test.ts` (still public API only).                                                                                                                                                                                                                                                         | `src/*_test.ts`, `e2e/demo.e2e.ts`                                      |

The demo has no Input Recordings. The sandbox recordings are untouched (§13.2): every Component M03
adds to recorded Entities is visual (§2.1), so `deno task recordings` is **not** re-run in M03.

Implementation note (stream G): (1) the feel rotation composes after `mesh.offset` (render's
`slot_pose.ts`), and a torus spinning about its own axis looks still, so gears set
`idleMotion.spinAxis` by facing: upright gears `"z"` (the world vertical after the 90° offset), flat
Tabletop gears `"x"` (a tumble). (2) A collected gear now stays for its pickup squash, so the route
(`e2e/demo_route.ts`) counts gears whose `gear.collected` is false instead of gear Entities; its
path and results are unchanged. (3) `demo.e2e.ts` opens the demo at `?quality=low` and switches
low → high → low through the HUD menu: every route `step` renders a Frame, and on `high` in
SwiftShader the route alone took about 2 minutes. (4) The kit is split for the ~300-line rule:
`levels/gameplay_pieces.ts` (gears, portals) and `levels/shelf_backdrop.ts` (back wall with a window
onto L3 hills, L2 wall cutouts); `graybox.ts` keeps the static pieces with a `BlockLook`
(`color`, `family: MaterialFamilyId`). The menu is `createQualityMenu(select)` → `{ plugin,
connect(renderer) }`; picking an entry also sets `renderer.autoQuality = false`.

---

## 14. Errors

All thrown errors are `ToyArtError`s with what/why/fix; logged ones go through the Plugin logger and
reach `__toyart.errors()`. Each code gets a `docs/errors.md` heading with its anchor (test-enforced).
Free ranges were checked against docs/errors.md: TAE2008+, TAE4005+, TAE5004+ are free; procgen gets
the new range **TAE79xx** (the range table in docs/errors.md gains the row "TAE79xx procgen:
Cosmetic Generators"), and `errors_catalog_test.ts` adds `{ pkg: "procgen", prefix: /^TAE79\d{2}$/ }`.
ADR 0027 says the first digit names the owning package and docs/errors.md gives 7xxx to world,
Levels, Prefabs, assets and serialization (M04); accepted ADRs are not edited, so **ADR 0038
supersedes ADR 0027 in this one point**: 79xx belongs to procgen, and the M04 world catalog uses
7000–7899 (its `errors_catalog_test.ts` prefix must exclude 79xx).

| Code    | Name                         | Level                                          | Raised by / when                                                                                                           | Why                                                                                                                                                                   | Fix                                                                                                                                                                      |
| ------- | ---------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TAE2008 | `qualitySwitchFailed`        | error (logged; promise rejects)                | `setQuality` / monitor when `compileAsync` rejects                                                                         | The new Quality Preset's graphs failed to compile; the previous preset is restored                                                                                    | Check the console for the shader error; report it with `renderInfo()`; stay on the previous preset                                                                       |
| TAE2009 | `unknownQualityPreset`       | error (thrown)                                 | `setQuality`, `qualitySettings` with a name not in `QUALITY_LEVELS`                                                        | Quality Presets are a fixed set                                                                                                                                       | Use `"low"`, `"medium"` or `"high"` (did-you-mean)                                                                                                                       |
| TAE2010 | `invalidPaperCutout`         | warn (once per Entity)                         | render sync: polygon < 3 or > 64 points, self-intersecting or zero area; `mesh` and `paperCutout` on one Entity            | A cutout must be a simple polygon; one renderable per Entity                                                                                                          | Fix the points (or use a generated `shape`); remove `mesh` from cutout Entities. Renders as a `rect` of `size` meanwhile                                                 |
| TAE2011 | `particleCapacityExceeded`   | warn (≤ 1 per 5 s)                             | `render.particles` when live particles exceed the Quality capacity                                                         | The ring buffer overwrote the oldest particles                                                                                                                        | Lower `rate`/`count`, or accept it (VFX are cosmetic); `low` has 1024                                                                                                    |
| TAE2012 | `unknownParticlePreset`      | error (thrown)                                 | `emitParticles` with an unknown preset                                                                                     | Presets are a fixed table in M03                                                                                                                                      | Use a `ParticlePresetName` (did-you-mean)                                                                                                                                |
| TAE2013 | `unexpectedRecompile`        | warn (once per material key and variant)       | recompile guard: an existing render object node-built a second time outside a Quality switch (§8.6)                        | Breaks invariant U1/U3: something changed a cache-keyed property, node slot, geometry attributes, visibility setup, camera type or the light/fog/sky setup at runtime | The message names the material key, Entity, render context (and the running transition). Drive the value through a uniform, or change it only inside a Quality switch    |
| TAE2014 | `qualityStepDown`            | warn                                           | auto-quality monitor                                                                                                       | Mean Frame time > 20 ms for 3 s on the current Quality Preset                                                                                                         | None needed; set `renderer.autoQuality = false` or `quality: "high"` to keep the preset                                                                                  |
| TAE4004 | `unsupportedStyleOverride`   | **retired** in M03                             | —                                                                                                                          | String palette ids are supported since STY-09                                                                                                                         | — (code stays listed as retired)                                                                                                                                         |
| TAE4005 | `invalidStyleBlend`          | error (thrown)                                 | `createGame`, `style.set/transition`, `resolveStyleSpec`, Level load                                                       | `blend` empty, a weight negative or non-finite, or the weights sum to 0                                                                                               | Give at least one positive weight, e.g. `{ blend: { diorama: 0.7, storybook: 0.3 } }`                                                                                    |
| TAE4006 | `unknownPalette`             | error (thrown)                                 | a string `palette` override, `registry.palette`                                                                            | The palette id is not registered                                                                                                                                      | Use a shipped id (`"storybook/twilight"`, did-you-mean) or `registerPalette` / `createGame({ palettes })` first                                                          |
| TAE4007 | `unknownStyleLayer`          | error (thrown); warn once per Entity for zones | `push(id)`, a duplicate active layer id, `registry.layer`; `styleZone.style` (warn)                                        | The id is neither a registered layer nor a Style Preset, or the layer id is already active                                                                            | Register it (`style.registry.registerLayer`, `createGame({ styleLayers })`) or fix the id; give pushed layers unique ids                                                 |
| TAE4008 | `styleZoneAnchor`            | warn (once per cause)                          | `style.evaluate`: zones exist but no `styleAnchor`, several anchors, or a non-root anchor                                  | Zone weights need exactly one root anchor position                                                                                                                    | Add `styleAnchor: {}` to the Player (a root Entity); remove extra anchors                                                                                                |
| TAE4009 | `invalidStyleTransition`     | error (thrown)                                 | `transition`, `push` (`blendIn`), `setWeight`, `release`                                                                   | `durationS` negative or non-finite, unknown `ease`, weight outside 0..1                                                                                               | Use `durationS >= 0`, a core `EaseName` (did-you-mean), weights in 0..1                                                                                                  |
| TAE4010 | `unknownStyleChannel`        | error (thrown)                                 | `styleChannel(path)`                                                                                                       | The path is not in `STYLE_LAYOUT`                                                                                                                                     | Use a schema path (did-you-mean), e.g. `"post.bloom.strength"`, `"post.dof.mode=stage"`                                                                                  |
| TAE4011 | `styleLayerLimit`            | warn (once)                                    | `style.evaluate` with more than 32 active layers                                                                           | Bounded work per Tick                                                                                                                                                 | Release layers you no longer need; merge zones                                                                                                                           |
| TAE4012 | `projectionNotBlendable`     | error (thrown); warn once per Entity for zones | `resolveStyleSpec` (blend contributors disagree), `transition`, `push`, `setWeight`, a static override; `styleZone` (warn) | `camera.projection` changes the camera type, which three.js keys render objects by; it cannot fade (§4.1)                                                             | Keep one projection across blended presets and layers; change it with `style.set` (or a Level `style` without `styleTransition`), which recompiles like a Quality switch |
| TAE4013 | `duplicateStyleRegistration` | error (thrown)                                 | `registerPreset`, `registerPalette`, `register` with a taken id and a different value; any shipped id                      | Registered ids are stable references (Style Zones, blends, palette overrides)                                                                                         | Use a new id (e.g. `"myGame/night"`), or register the identical value (a no-op)                                                                                          |
| TAE5004 | `feelOutsideTick`            | error (thrown)                                 | `squash`, `playCutout` outside a Tick phase                                                                                | Triggers are Tick stamps; outside a Tick there is no deterministic start                                                                                              | Call them from a Tick System, an event reader in `postTick`, or a Level `setup` via a one-Tick deferred System                                                           |
| TAE5005 | `unknownFeelKind`            | error (thrown)                                 | `squash` with an unknown kind, `playCutout` with an unknown action                                                         | Fixed sets                                                                                                                                                            | Use a `SquashKind` / `CutoutAction` (did-you-mean)                                                                                                                       |
| TAE7901 | `unknownGenerator`           | error (thrown)                                 | `generators.get/run`                                                                                                       | Not registered                                                                                                                                                        | Register it (`createGame({ generators })`) or fix the name (did-you-mean)                                                                                                |
| TAE7902 | `invalidGenerator`           | error (thrown)                                 | `defineGenerator` (bad name/version), `run` (param problems, listed)                                                       | Generators are named camelCase, versioned integers, schema-checked                                                                                                    | Fix the definition or the params; the message lists every problem                                                                                                        |
| TAE7903 | `duplicateGenerator`         | error (thrown)                                 | `register` with a taken name and a different object                                                                        | Names are unique per registry                                                                                                                                         | Rename, or bump `version` of the one you mean and register only that                                                                                                     |

Text updates: TAE4003's message lists the shipped ids ("diorama", "storybook") and registered ids;
TAE4002 now fires from the Palette Vector (unchanged code and level).

---

## 15. Usage examples

### 15.1 A Preset Blend with overrides (exit criterion 3)

```ts
import { createGame } from "@toyart/engine";

const game = createGame({
  container: "#game",
  perspective: "topDown",
  style: {
    blend: { diorama: 0.7, storybook: 0.3 },
    overrides: { post: { grain: 0 }, palette: { slots: { "hero-primary": "#3E6FD0" } } },
  },
  quality: "auto",
});
await game.start();
```

### 15.2 A 2 s transition, a pushed layer and a twilight palette

```ts
const toStorybook = game.style.transition("storybook", { durationS: 2, ease: "easeInOutSine" });

game.style.registry.registerLayer("cave", {
  lighting: { key: { intensity: 1.2 }, shadows: { minBrightness: 0.5 } },
  fog: { maxOpacity: 0.5, near: 8, far: 30, color: "#3B3552" },
  post: { vignette: { intensity: 0.4 } },
});
const cave = game.style.push("cave", { blendIn: { durationS: 0.8 } });
// later
cave.release({ blendOut: { durationS: 0.8 } });

game.style.set({ blend: { storybook: 1 }, overrides: { palette: "storybook/twilight" } });
```

### 15.3 A Style Zone around a meadow

```ts
game.world.spawn({
  transform: { position: { x: 20, y: 0, z: 0 } },
  styleZone: { shape: "box", size: { x: 16, y: 10, z: 16 }, falloff: 8, style: "meadowWarm" },
});
// the Player carries the anchor
game.world.spawn({ ...playerData, styleAnchor: {} });
```

### 15.4 A squashing, leaning, hopping Player with an outline and a blob shadow

```ts
export function windupPlayer(position: Vec3): SpawnData {
  return {
    transform: { position },
    mesh: {
      shape: "capsule",
      size: { x: 0.6, y: 1, z: 0.6 },
      color: "hero-primary",
      family: "vinyl",
    },
    readability: { role: "player" }, // hull outline per the preset, blob shadow (auto)
    characterController: { movement: { mode: "platformer" } },
    playerInput: {},
    squash: {}, // engine.feelTriggers squashes it on landing and jumping
    lean: {},
    toyLocomotion: { style: "hop" },
    styleAnchor: {},
  };
}
```

### 15.5 A parallax cutout backdrop

```ts
for (
  const [layer, z, shape, width, color] of [
    [3, -25, "hill", 30, "hill-near"],
    [4, -80, "hill", 60, "hill-far"],
    [5, -150, "cloud", 18, "cloud"],
  ] as const
) {
  game.world.spawn({
    transform: { position: { x: 0, y: 0, z } },
    paperCutout: {
      shape,
      size: { x: width, y: width * 0.4 },
      seed: layer,
      color,
      castShadow: false,
    },
    parallaxLayer: { layer },
    cutoutMotion: {}, // idle wobble ±1°, 4 s
  });
}
```

### 15.6 Particles from gameplay

```ts
const collectGears = defineSystem({
  doc: "A Player touching a gear collects it with a burst and a pickup squash.",
  phase: "postTick",
  after: ["physicsWriteback"],
  reads: ["triggerEntered"],
  run(world, { events }) {
    for (const hit of events.read("triggerEntered")) {
      if (hit.trigger === null || hit.other === null) continue;
      const gear = world.get(hit.trigger);
      if (gear?.gear === undefined || gear.gear.collected) continue;
      if (world.get(hit.other)?.playerInput === undefined) continue;
      gear.gear.collected = true;
      emitParticles(world, "collectBurst", gear.transform.position);
      squash(world, gear, "pickup"); // despawn later (the demo's despawnAfter, §13.5)
    }
  },
});
```

### 15.7 Switching Quality at runtime

```ts
select.addEventListener("change", async () => {
  await game.renderer.setQuality(select.value as QualityLevel); // compiled before it is shown
});
```

### 15.8 Headless: a blend renders a mix

```ts
const game = createGame({ headless: true, style: { blend: { diorama: 0.5, storybook: 0.5 } } });
assertAlmostEquals(game.style.preset.lighting.key.intensity, (2.2 + 2.6) / 2);
assertAlmostEquals(game.style.vector[styleChannel("shading.mode=toon")], 0.5); // toonMix 0.5
assertEquals(game.style.preset.shading.mode, "toon"); // discrete: tie -> later key
```

### 15.9 Zero recompiles (the e2e check)

```ts
const before = await page.evaluate(() => __toyart.renderInfo());
await page.evaluate(() => __toyart.setStyle("storybook", { durationS: 2 }));
for (let i = 0; i < 120; i++) {
  // step() runs Ticks synchronously, so one Tick then one rendered Frame: every in-between blend is drawn
  await page.evaluate(() => {
    __toyart.step(1);
    return new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  });
}
const after = await page.evaluate(() => __toyart.renderInfo());
assertEquals(after.nodeBuilds - before.nodeBuilds, 0);
assertEquals(after.pipelinesCreated - before.pipelinesCreated, 0);
assertEquals(after.programs, before.programs);
```

### 15.10 A Cosmetic Generator

```ts
const pebbleRing = defineGenerator({
  name: "pebbleRing",
  version: 1,
  doc: "Pebble positions on a ring.",
  params: {
    count: field.integer({ default: 12, min: 3, max: 64 }),
    radius: field.number({ default: 2, unit: "m" }),
  },
  run(seed, { count, radius }) {
    const random = new SeededRandom(seed);
    return Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + random.range(-0.1, 0.1);
      return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    });
  },
});
const game = createGame({ headless: true, generators: [pebbleRing] });
const points = game.generators.run("pebbleRing", deriveSeed(42, "pebbles"), { count: 8 });
```

### 15.11 Checking a custom preset against the art-style rules

```ts
const night = completeStylePreset({
  id: "myGame/night",
  palette: { slots: { "hero-primary": "#4F7BE0" }, shadowTint: "#2C2A6E" },
  lighting: { key: { intensity: 1.4 } },
});
for (const issue of checkStylePreset(night)) {
  console.warn(`checklist ${issue.item} (${issue.palette}) ${issue.path}: ${issue.message}`);
}
```

### 15.12 A palette swap that moves rim, lift and fog

```ts
// Storybook's rim.color is "rim", post.grade.lift is "horizon", fog.color is "horizon":
const dusk = game.style.push({ palette: "storybook/twilight" }, {
  blendIn: { durationS: 1.5, ease: "easeInOutQuad" },
});
// rim fades #FFFFFF -> #FFD1E8, lift and fog toward #FFC2CC, together with every slot (§4.3).
```

### 15.13 Hashing feel state in a determinism test

```ts
const a = createGame({ headless: true, level: platformerCourse });
const b = createGame({ headless: true, level: platformerCourse });
a.step(240);
b.step(240);
assertEquals(hashWorld(a.world), hashWorld(b.world)); // gameplay (visual excluded)
assertEquals(
  hashWorld(a.world, { components: FEEL_COMPONENT_NAMES }),
  hashWorld(b.world, { components: FEEL_COMPONENT_NAMES }), // feel is deterministic too
);
```

---

## 16. Tests, benches and Playwright plan

### 16.0 Feature IDs → API → tests

Paths relative to `packages/` unless they start with `apps/` or `tools/`.

| ID       | API (section)                                                                                  | Test(s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| STY-02   | `diorama.style.json` (§3.4)                                                                    | `style/src/presets/diorama_test.ts` (palette + UI tables from diorama.md; every §3.4 row; no TODO left; validates), `apps/sandbox/e2e/visual.e2e.ts` (Diorama cases)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| STY-03   | `storybook.style.json` (§3.5)                                                                  | `style/src/presets/storybook_test.ts` (meadow column, UI table, toon ramp numbers, lighting, post incl. lift `"horizon"`, `camera.sideScroller` = storybook.md / M02 side-scroller values; toy slots present), `style/src/presets/camera_values_test.ts` (both presets' `camera` sections deepEqual; `camera.sideScroller` = `CAMERA_RIG_DEFAULTS.sideScroller`), visual Storybook cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| (core)   | `ComponentOptions.visual`, `hashWorld` default set, easing in core (§2.1)                      | `core/src/ecs/hash_world_test.ts` (visual excluded by default; listed → included; `exclude` subtracts; an Entity with only visual Components is skipped; an Entity with no Components still encoded; M02 encoding fixtures unchanged), `core/src/ecs/component_test.ts` (`visual` defaults false), `core/src/math/easing_test.ts` (moved), `animation/src/easing_reexport_test.ts` (same bindings as core)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| (colors) | `StyleColor`, `resolveStyleColor`, re-resolution (§3.1, §4.3)                                  | `style/src/style_color_test.ts` (hex / key / slot order; TAE4002; keys equal same-name slots in shipped data), `vector/style_color_blend_test.ts` (pushing `{ palette: "storybook/twilight" }` at 0.5 moves Storybook rim halfway to `#FFD1E8`; a hex rim does not move; blend of Diorama/Storybook rims = OKLab mean), `validate_style_preset_test.ts` (unresolvable StyleColor → TAE4001)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| STY-04   | `StyleSpec`, `resolveStyleSpec`, blend math (§4.2, §4.3)                                       | `style/src/style_spec_test.ts` (normalization, TAE4005 cases, TAE4003 did-you-mean), `vector/blend_vectors_test.ts` (OKLab color lerp, shortest-path angles incl. 350° ↔ 10°, circular mean, masks, branch-local DoF, discrete heaviest/tie-later), `vector/encode_decode_test.ts` (round trip deepEqual for both presets; hex ↔ OKLab exact; recipe `"none"` encodes as strength 0), `style_spec_test.ts` + `layers/style_stack_test.ts` (TAE4012 for a blend, transition, push or override with a different projection; `set` allowed), `style_registry_test.ts` (TAE4013; identical re-registration is a no-op), `engine/src/create_game_style_test.ts` (exit-criterion shape)                                                                                                                                                                                                                                                                                                                                                     |
| STY-05   | `transition`, `push`, fades (§4.4, §4.8)                                                       | `style/src/layers/style_transition_test.ts` (120 Ticks at 60 Hz for 2 s; progress by ease; completion emits `styleTransitionFinished`; cancel without jump; transition during transition starts from the in-between), `layers/style_stack_test.ts` (priority order, layer limit TAE4011), `render/src/backend/style_write_audit_test.ts`, `render/src/backend/zero_recompile_gpu_test.ts`, `apps/sandbox/e2e/style_transition_*.e2e.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| STY-07   | `styleZone`, `styleAnchor` (§4.5)                                                              | `style/src/zones/zone_weight_test.ts` (box/sphere depth, falloff 0 and 8, outside = 0), `style/src/style_evaluate_test.ts` (anchor walking through a zone ramps the weight; TAE4008 causes; TAE4007 unknown id), `style/src/style_debug_draw_test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| STY-08   | families, `FAMILY_DETAIL_RECIPE`, `ToyMaterial` (§3.2, §6)                                     | `style/src/families_test.ts` (13 families, appended order, recipe table), `render/src/materials/family_params_test.ts`, `render/src/backend/materials/toy_materials_test.ts` (key parts, refcount, idle cap, applyStyle writes per-material uniforms, no re-key on palette change U7, setMaterialClass), `render/src/backend/materials/toy_material_graph_test.ts` (stand-in: one graph per (recipe, class, kind); fixed properties; emissive goes to `emissiveNode` and the `emissive` MRT, additive), `render/src/materials/toon_params_test.ts` (lighting math: specular follows `specularWeight` (wood 0), soft lobe at toonMix 0 and the toon blob at 1; toon band input uses `shading.wrap`; non-emissive families give finite output (period 1, amount 0); rim on an up-facing environment surface adds ≤ +0.08 L to the lit albedo of every shipped ground slot at both preset cameras; edge highlight only on convex curvature), `render/src/backend/geometry_cache_test.ts` (every cached geometry carries `outlineNormal`) |
| STY-09   | `SHIPPED_PALETTES`, `SHARED_PALETTE_SLOTS`, `registerPalette`, string palette overrides (§3.6) | `style/src/presets/palettes_test.ts` (candy/twilight columns from storybook.md; per-palette `felt-grass`/`coral`/`tomato` of §3.6, decor reds ≥ 30° hue or ≥ 0.15 L from that palette's hero; same slot names in all shipped palettes; every `SHARED_PALETTE_SLOTS` id in both presets and every shipped palette; TAE4006), `style/src/checks/check_style_preset_test.ts` (§3.7: both presets and every shipped palette return `[]`, incl. the ΔL pairs hero/hazard ≥ 0.15, hazard/collectible ≥ 0.25, hero/collectible ≥ 0.12, hero vs every `READABILITY_BACKGROUNDS` slot ≥ 0.15 with the twilight L2 exception, simulated protanopia/deuteranopia ΔE ≥ 0.10; per-palette `felt-grass`/`coral`/`tomato` values of §3.6; one synthetic failure per rule), `checks/color_vision_test.ts` (Machado matrices; white and gray unchanged)                                                                                                                                                                                                |
| STY-10   | `AnimationFeel` additions (§10.1)                                                              | `style/src/presets/feel_values_test.ts` (§10.1 table both presets), `animation/src/feel/feel_amounts_test.ts` (exaggeration, motionScale, clamp)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| STY-13   | reference Levels (§13.1)                                                                       | `apps/sandbox/src/reference_levels_test.ts` (headless: spawn, 30 Ticks, no warnings, every family present once in the grid, `referenceDiorama` uses only `SHARED_PALETTE_SLOTS`, every cutout shape present, bursts emitted at Ticks 18 and 20 exactly once, bevels ≥ 4 % / 1 cm (checklist 2), every lineup toy ≥ 64 px tall at the 1080 p reference (its 640×360 Diorama projection × 3, pure projection of the fixed lineup positions; checklist 3), the gear spins and the hazard pulses (`idleMotion`), the NPC's main color passes ΔL ≥ 0.15 against `felt-grass` in both presets, `hashWorld` equal across two runs), `scheduled_bursts_test.ts`, visual e2e                                                                                                                                                                                                                                                                                                                                                                   |
| PROC-01  | `defineGenerator`, `GeneratorRegistry`, Resource `generators` (§5)                             | `procgen/src/generator_test.ts` (TAE7902 name/version), `generator_registry_test.ts` (defaults filled, param problems listed, TAE7901 did-you-mean, TAE7903), `generators/cutout_outline_test.ts` (each kind: simple polygon, ≤ points, pivot, determinism per seed), `generators/scatter_points_test.ts` (bounds, min distance, density ± 15 %, determinism)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| PROC-12  | detail recipes, `DETAIL_RECIPE_VERSIONS` (§6.4)                                                | `render/src/backend/materials/detail/detail_node_test.ts` (stand-in: every recipe builds with uniforms only, `lite` drops normal output), `render/src/materials/detail_params_test.ts`, visual sphere-grid cases                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| REN-09   | rim params, hulls, edge pass (§6.3, §7.1, §7.2)                                                | `render/src/outline/outline_params_test.ts` (width at 360/720/1080/2160 p with the 1 px floor, color L×darken, C×chroma, hue moved `huePull` of the shortest path toward `hueDeg` incl. across 0°/360°, near-gray base gets chroma 0.02×chroma, L ≥ 0.22, per-role opacity incl. playerOpacity), `render/src/backend/outline/smooth_normals_test.ts`, `hull_meshes_test.ts` (gameplay roles only, limited set on low; `always`/`never`; style at opacity 0 never sets `visible` false, the extrusion collapses; inherits feelPose), `render/src/post/post_params_test.ts` (edge weights), `apps/sandbox/e2e/quality.e2e.ts`                                                                                                                                                                                                                                                                                                                                                                                                           |
| REN-11   | shadow fit, blob shadows (§7.3, §7.4)                                                          | `render/src/shadows/shadow_fit_test.ts` (texel snapping: camera moving 1 mm keeps the snapped center; covers visible area + 4 m), `render/src/shadows/blob_params_test.ts` (radius = radiusScale × footprint width, opacity fade with height, low alpha clamp `1 − minBrightness`), `render/src/backend/shadows/blob_shadows_test.ts` (one InstancedMesh; ≤ 8 groundBelow casts per Frame; grounded characters use groundY; no seam → base height), `engine/src/glue/camera_physics_seam_test.ts` (`groundBelow`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| REN-12   | AO stage, `floor` MRT (§8.1)                                                                   | `render/src/post/post_params_test.ts` (aoTintNorm, `aoStrength` × occlusion, the `floor` bound: a shadowed inner corner under a blob with full occlusion stays ≥ `minBrightness` × lit), `render/src/backend/post/post_pipeline_test.ts` (stand-in: AO absent on low, present on medium/high; MRT has `output`, `normal`, `emissive`, `floor`), quality e2e (`effects.ao`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| REN-13   | post graph, DoF math, grade (§8.1, §8.2)                                                       | `render/src/post/dof_params_test.ts` (radius → weights over the three blur levels incl. 0.3–2 px landing on the small level; screen/depth focus with y = 0 at the top; stage foreground/background; lite), `grade_params_test.ts` (grade against hand-computed values; temperature +4 %; OKLab saturation/contrast around L 0.6; every palette slot lit, shadowed and graded stays ≥ 0.22; grain never crosses the floor), `post_pipeline_test.ts` (stage order per quality: tone map → encode → FXAA → grade → vignette → grain → floor; bloom input is the `emissive` channel; `outputColorTransform` false; no `film`/`time`), visual e2e                                                                                                                                                                                                                                                                                                                                                                                          |
| REN-14   | `paperCutout` (§9.1)                                                                           | `render/src/cutouts/cutout_params_test.ts` (auto thickness 0.03 m ≤ 3 m, 1 % above; edge color L+0.10 C×0.5; outline L×0.55), `render/src/backend/cutouts/cutout_geometry_test.ts` (inset ring and `edgeBand`, side walls, caching, TAE2010 fallbacks), visual Storybook backdrop                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| REN-15   | particles (§9.3)                                                                               | `render/src/particles/particle_presets_test.ts` (table values, colors fallback to vfx.palette), `particle_motion_test.ts` (closed form matches a 1 ms Euler integration within 1 mm; drag → 0 limit), `render/src/backend/particles/particle_system_test.ts` (ring buffer drawn to its high-water mark with dead slots collapsed after a wrap, capacity per quality, TAE2011 rate limit, births at `particleBurst.tick` when 30 Ticks run before one Frame, emitter spawns per elapsed Tick, determinism of spawn records per Tick, TAE2012), `render/src/backend/scatter/tuft_meshes_test.ts` (one InstancedMesh per patch; instance count = density × scatterDensity × area within 15 %; count changes only inside a Quality switch)                                                                                                                                                                                                                                                                                                |
| REN-21   | sky node, `parallaxLayer` (§7.5, §9.2)                                                         | `render/src/sky/sky_params_test.ts` (screen gradient: zenith at the top, i.e. screenUV.y = 0; sun direction from its own azimuth/elevation), `render/src/cutouts/parallax_params_test.ts` (OKLab tint, lightness, contrast per layer), `render/src/backend/sky_node_test.ts` (set once; rebuilt only on quality switch)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| REN-22   | fog node (§7.6)                                                                                | `render/src/sky/fog_params_test.ts` (Diorama factor 0 over the reference framing), `render/src/backend/fog_node_test.ts` (set once; `maxOpacity 0` = no fog; height factor)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| REN-23   | `QualitySettings`, `setQuality`, monitor (§8.4–§8.7)                                           | `render/src/quality_test.ts` (§8.4 table exactly; `antialias` medium = "msaa4"), `render/src/backend/quality/quality_controller_test.ts` (sequence steps 1–6 with a fake scene pass: `scenePass.compileAsync`, never `renderer.compileAsync`; one warm-up render; pixel ratio applied only at the swap; guard exemption open until after the warm-up; supersede; TAE2008 restore; TAE2009; a projection `set` runs the same sequence), `auto_quality_test.ts` (warm-up, 3 s > 20 ms, once per level, never up), `engine/src/url_options_test.ts` (`?quality`), `apps/sandbox/e2e/quality.e2e.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ANI-02   | `squash`, `squash()` (§10.2, §10.3)                                                            | `animation/src/feel/squash_curve_test.ts` (each kind's keyframes, volume preservation, pivots, clamp; anticipation lean 5° × E; airborne stretch rise/fall by vertical velocity, reset by a landing), `feel_triggers_test.ts` (TAE5004, TAE5005, replace running), `engine/src/glue/feel_triggers_system_test.ts` (exit criterion 6, real Rapier)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ANI-03   | `lean`, `jiggle`, `idleMotion`, `followThrough` (§10.2)                                        | `animation/src/feel/spring_motion_test.ts` (lean target and skid, jiggle kick, follow-through lag 1–3 Frames of 60 Hz), `idle_curve_test.ts` (periods inside ranges incl. `swayPeriodS`, phase hash stable, spin 225°/s linear, pulse ±4 % at 1.5 Hz, motionScale halves both)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ANI-09   | `toyLocomotion` (§10.2)                                                                        | `animation/src/feel/locomotion_curve_test.ts` (hop height × exaggeration, step rate = stepHz at `fullSpeed` and never above (Storybook 7 Hz at 7 m/s), waddle, roll distance/radius, fade below 0.1 m/s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ANI-10   | `cutoutMotion`, `playCutout` (§10.2)                                                           | `animation/src/feel/cutout_curves_test.ts` (popIn 300 ms easeOutBack about the bottom edge, flip, fold, flutter 6 Hz, wobble ±1°/4 s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| QA-04    | manifest, flags, runner, comparator, probes, CI (§13.3, §13.4)                                 | `tools/visual/compare_images_test.ts` (table below), `visual_manifest_test.ts` (the committed manifest parses; its flags equal `SWIFTSHADER_FLAGS`; its Playwright version equals the root import map's; every `differs` case names an existing `against`; ids unique kebab-case), `png_decode_test.ts` (round trip with render's `encodePng` for RGB and RGBA; interlaced or 16-bit throws), `accept_baselines_test.ts` (copies only `match` cases of the required key), `apps/sandbox/e2e/checklist_probes_test.ts` (pure probes on synthetic images), `apps/sandbox/e2e/visual.e2e.ts`, workflow lint by review                                                                                                                                                                                                                                                                                                                                                                                                                    |

Comparator sensitivity tests (`tools/visual/compare_images_test.ts`, synthetic 640×360 images,
manifest thresholds):

| Input                                                                                                                                                                                 | Expected                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| identical buffers                                                                                                                                                                     | `exact: true`, pass                                                              |
| ±1 LSB noise on every channel (seeded)                                                                                                                                                | pass, `exact: false`                                                             |
| lost outline: a flat background with a 40 px disc (radius 20) centered on a tile corner (32, 32) with a 1.5 px dark ring (ΔL ≈ 0.4); actual without the ring                          | fail with `failure: "tiles"` while `diffFraction < 0.003` (proves the tile rule) |
| lost outline at the real capture width: the same disc with a 1 px ring at opacity 0.6 (ΔL ≈ 0.34 × 0.6), the Diorama outline after the 1 px floor at 640×360; actual without the ring | fail (any rule)                                                                  |
| saturation × 0.94 in OKLab on an image of saturated patches (OKLCH C ≥ 0.12)                                                                                                          | fail with `failure: "mean"` (no pixel above 0.035)                               |
| one 2×2 px speck changed                                                                                                                                                              | pass                                                                             |
| size mismatch                                                                                                                                                                         | `failure: "size"`                                                                |

### 16.1 Exit criteria → tests

| M03 exit criterion                                                                                                               | Test(s)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Both reference Levels pass the art-style checklist, reviewed against diorama.md and storybook.md, recorded in the milestone file | Automation first (table below), then a human review of what needs eyes on the committed `webgl2-swiftshader-linux` baselines plus one local WebGPU capture per preset (`deno task visual -- --local`), recorded in `docs/roadmap/m03-style-system.md` under **"Art-style review"** in the row format below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| QA-04 compares every reference Level × Quality Preset to its baseline in CI with a perceptual threshold and uploads diffs        | `apps/sandbox/e2e/visual.e2e.ts` (manifest: 6 matching cases + `blend50-medium`, all three negative controls fail as required, double capture byte-identical, program and draw-call budgets, pixel probes), CI upload step `if: always()` (§13.4); `compare_images_test.ts` sensitivity table; `visual_manifest_test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `style: { blend: { diorama: 0.7, storybook: 0.3 }, overrides }` renders a mix; a 2 s transition causes zero shader recompiles    | `engine/src/create_game_style_test.ts` (vector = 0.7·D + 0.3·S channel by channel; overrides applied); `render/src/backend/style_write_audit_test.ts` (Proxy stand-in over a 120-Tick Diorama → Storybook → 50/50 sweep: zero node-slot assignments, `needsUpdate`, cache-keyed property writes, light/fog/background replacements); `render/src/backend/zero_recompile_gpu_test.ts` (real WebGPU in Deno, `low` and `medium` graphs (AO stage replaced by a pass-through in the harness, since naga rejects GTAO's WGSL), reference sphere grid plus the lineup with hulls, a pipeline render after **every** Tick of Diorama → Storybook and Storybook → Diorama transitions: Δ`nodeBuilds` = 0, Δ`pipelinesCreated` = 0, `programs` unchanged; `ignore` without an adapter); `apps/sandbox/e2e/style_transition_*.e2e.ts` (SwiftShader WebGL2, `high`, one `step(1)` plus one rendered Frame per Tick (§15.9): same three assertions across 2 s Diorama → Storybook, Storybook → Diorama (Storybook hides the `characters`/`interactive` hulls, Diorama shows them) and 50/50 → Storybook; guard log empty) |
| Switching `low`/`medium`/`high` at runtime works; `low` disables AO and uses inverted-hull outlines                              | `apps/sandbox/e2e/quality.e2e.ts` (cycle high → low → medium → high on `referenceDiorama`; each `setQuality` resolves; `renderInfo().effects` on low: `ao: false`, `edgePass: false`, `outline: "hull"`, `hullRoles` = player/collectible/hazard; on medium/high `ao: true`; no TAE2013; captures non-blank); `quality_controller_test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Diorama reference Level at 60 fps on `high` on desktop Chromium with a mid-range GPU                                             | **`deno task probe:fps`** (`apps/sandbox/perf/fps_probe.ts`, below), run on a desktop with a mid-range discrete GPU and a ≥ 60 Hz display; the JSON result is recorded in `docs/roadmap/m03-style-system.md` under "Performance record". Automated proxy in CI: `apps/sandbox/src/reference_levels_bench.ts` (CPU cost of a Frame's style upload + sync); no fps assertion on SwiftShader.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| The controllable toy from M02 squashes on landing using amounts from the animation feel profile                                  | `engine/src/glue/feel_triggers_system_test.ts` (headless, real Rapier, platformer course: a 2 m fall lands with `characterLanded`; within the next Tick the Player's `feelPose.scale.y` follows the land curve: Diorama min 0.82 ± 0.01 at full speed, Storybook 0.70 ± 0.01, back to 1 after 0.23 s; XZ = 1/√y; pivot base; intensity scales with landing speed); `apps/sandbox/e2e/platformer.e2e.ts` (browser: `feelPose` after the recorded landing matches headless)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Checklist automation (exit criterion 1).** Every item a machine can check is checked first, so the
review judges only what needs eyes:

| Checklist item (docs/art-style/README.md) | Automated part                                                                                                                                                                                                                                           | Where                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1 Pick-up test                            | — (review: sphere grid and lineup captures)                                                                                                                                                                                                              | review record                                                         |
| 2 No sharp edges                          | reference builders use bevel ≥ 4 % / ≥ 1 cm (asserted on spawn data)                                                                                                                                                                                     | `reference_levels_test.ts`                                            |
| 3 Silhouette at 64 px                     | every lineup toy ≥ 64 px tall at the 1080 p reference (art-style README screen-size rule: the 640×360 Diorama projection × 3; pure projection)                                                                                                           | `reference_levels_test.ts`                                            |
| 4 No pure black or white                  | data: §3.7 item 4 for every shipped palette; pixels: `noPureBlack` (0.1th-percentile L ≥ 0.215) on every matching capture; grade floor `grade_params_test.ts`                                                                                            | `checkStylePreset`; `checklist_probes.ts` in `visual.e2e.ts`          |
| 5 Colored shadows                         | data: §3.7 item 5; shading: shadow + blob + AO ≥ `minBrightness` × lit (`floor` MRT)                                                                                                                                                                     | `checkStylePreset`; `post_params_test.ts`                             |
| 6 Readable without hue                    | data: §3.7 item 6 for every shipped palette (pairs, hero vs backgrounds, color-vision simulation); motion: collectibles spin, hazards pulse; pixels: `heroReadable`, `gearReadable` (ΔL ≥ 0.15 to the 8 px surround, or a dark ring L ≤ surround − 0.15) | `checkStylePreset`; `reference_levels_test.ts`; `checklist_probes.ts` |
| 7 Gradient                                | data: §3.7 item 7                                                                                                                                                                                                                                        | `checkStylePreset`                                                    |
| 8 Micro detail                            | every family except `emissive` and `gelWater` has a non-`none` recipe with strength > 0; recipe albedo amplitude ≤ 0.06 L at strength 1                                                                                                                  | `families_test.ts`, `detail_params_test.ts`                           |
| 9 Bouncy motion                           | lineup Entities carry squash, idle and cutout wobble; curve tests                                                                                                                                                                                        | `reference_levels_test.ts`, `animation/src/feel/*_test.ts`            |
| 10 Toy sounds                             | out of M03 scope (M14)                                                                                                                                                                                                                                   | —                                                                     |
| 11 HTML UI                                | no canvas UI; the blend slider and quality menus are DOM (review)                                                                                                                                                                                        | review record                                                         |
| 12 No references                          | existing doc lint; review                                                                                                                                                                                                                                | review record                                                         |

Review record format (added to `docs/roadmap/m03-style-system.md` under "Art-style review"): one row
per checklist item, then reviewer and date:

```markdown
| # | Item         | Diorama | Storybook | Evidence (baseline file or test)     | Notes |
| - | ------------ | ------- | --------- | ------------------------------------ | ----- |
| 1 | Pick-up test | pass    | pass      | diorama-high.png, storybook-high.png |       |
```

**fps probe (exit criterion 5)** `apps/sandbox/perf/fps_probe.ts` (`deno task probe:fps`; not part of
`ci`):

1. Build the sandbox with `VITE_TOYART_AUTOMATION=true` and serve it with `vite preview`, both
   through the `serve_and_test.ts` helpers (a plain `deno task build` has no `__toyart`).
2. Launch Playwright Chromium on a real-GPU channel (`TOYART_E2E_CHANNEL=chrome`, or `msedge`),
   **headed** (real GPU, vsync), viewport 1920×1080, `deviceScaleFactor: 1`.
3. Open `/?level=referenceDiorama&quality=high&renderer=webgpu&automation=1` (not paused: idle
   motion, cutout wobble and dust motes run).
4. Assert `renderInfo().backend === "webgpu"`; otherwise fail ("the criterion is about the WebGPU
   path").
5. Warm up 3 s, then wait 10 s and read `__toyart.frameTimes()` (the last 600 Frame durations).
6. Pass: mean fps ≥ 58 **and** p95 Frame time ≤ 18.5 ms. Print and write
   `apps/sandbox/perf/out/fps-<yyyy-mm-dd>.json` with `{ gpu (adapter description), browser, backend,
   meanFps, p50Ms, p95Ms, p99Ms, drawCalls, programs }` (git-ignored; the numbers go into the
   milestone file).

Implementation note (stream H): `deno task visual -- --local` captures through the manifest's
SwiftShader WebGL2 setup (`renderer=webgl2`), so on Windows it writes
`baselines/local/webgl2-swiftshader-windows/`, not a WebGPU capture. The review's WebGPU captures
(one per preset, `?renderer=webgpu`, `capture({ deterministic: true })` after 30 Ticks) were made
with a scratch Playwright script on a headed real-GPU browser, like `probe:fps`. `probe:fps`
defaults to `TOYART_E2E_CHANNEL=chrome`; on a machine without Chrome, `msedge` works. The review
record and the probe result are in `docs/roadmap/m03-style-system.md`.

Implementation note (integration): `apps/sandbox/src/reference_levels_bench.ts` benches the
reference Levels' per-Tick cost in a headless Game through the public API (`step(1)` steady and
during 2 s Diorama ↔ Storybook transitions). Render sync is not reachable from an app, so the
Frame-side proxy is `packages/render/src/backend/style_uniforms_bench.ts` (upload plus 104 material
writes during a transition).

### 16.2 Other tests per package

- **style:** `style_layout_test.ts` (size ≤ 1024; every schema leaf covered once; enum one-hot; list
  membership; branch tags; discrete list exact; `styleChannel` TAE4010), `vector/oklab_test.ts`,
  `vector/palette_vector_test.ts` (union of slots, missing keeps the lower value,
  slot missing everywhere → `MISSING_COLOR` + TAE4002 once, `layoutVersion` bumps only on new slot names), `style_state_test.ts` (M01 shape
  kept; `set` failure keeps state; `preset` materialized once per version; `previousVector` = vector
  after `set`), `style_evaluate_test.ts` (determinism: two Games, same calls → identical vectors per
  Tick; `step(n)` chunking invariant), `style_plugin_test.ts` (options, registered layers), the JSON
  Schema is current (`codegen:check`).
- **render:** `style_uniforms_test.ts` (coverage of `STYLE_BINDINGS`; upload no-op when unchanged;
  interpolation by alpha incl. angles; grep rule U2), `render_counters_test.ts` (stand-in renderer
  with fake `debug` hook, node manager and backend: counts; the same material built for two render
  objects (receiveShadow false, another attribute set, the MRT pass) is **not** flagged; one render
  object built twice outside a switch logs TAE2013 once per key and variant; exempt during a quality
  switch, prewarm and capture warm-up), `light_pool_test.ts` (fixed count per quality; spawn/despawn of 20 `light` Entities
  changes no light count; nearest assignment), `capture_test.ts` (through pipeline; `debug` flag;
  frame advance called; capture canvas target of the requested size set and restored, so a
  1280×720 capture of a 640×360 canvas renders every pass at 1280×720), `no_wall_clock_test.ts` (U6 grep), `camera/active_camera_test.ts` (renames +
  deprecated aliases equal), `camera/rig_defaults_test.ts` (CAMERA_RIG_DEFAULTS.sideScroller equals
  both presets' `camera.sideScroller`), `components_test.ts` (new fields JSON round trip),
  `render_systems_test.ts` (schedule §11.1).
- **animation:** `feel/feel_system_test.ts` (feelPose added/removed by hooks; order of composition;
  reads only Tick data; allocation gate), `animation_plugin_test.ts` (schedule).
- **engine:** `level_style_test.ts` (Level `style` set/transition, validation before changes),
  `automation_style_test.ts` (each new method, headless TAE2002), `dev/debug_overlay_test.ts` (rows),
  `layering_test.ts` (§16.4), `errors_catalog_test.ts` (procgen range).
- **core:** `hash_world_test.ts`, `component_test.ts`, `math/easing_test.ts` (§16.0 core row).
- **sandbox:** `replay_test.ts` **unchanged and green against the committed M02 recordings** (the
  sandbox player gains only visual Components; `platformerCourse` is unchanged), `split_view_test.ts`
  (pure layout/spec builder: no camera override in any pane), `platformer_storybook_test.ts`
  (`platformerStorybook` = `platformerCourse` entities plus the backdrop, style storybook).
- **engine:** `visual_reads_test.ts` (U5 source scan).
- **docs:** `tools/docs/contract_snippets_test.ts` extracts every fenced `ts` block of this document
  that contains `defineComponent(` or `defineEvent(` and type-checks it against `@toyart/core` with
  `deno check` (imports stubbed), so the contract's Component and event definitions cannot drift
  from core's field builders.
- **GPU test harness:** `render/src/backend/gpu_test_harness.ts` (fake canvas, rAF polyfill,
  `RenderTarget` output, node-frame advance); GPU tests `ignore: !adapter` and are listed in
  `deno task test` (no extra permission is needed for WebGPU in Deno 2.9.5).

### 16.3 Playwright plan (SwiftShader WebGL2, `TOYART_E2E=1`)

All files launch Chromium with `SWIFTSHADER_FLAGS` (`apps/sandbox/e2e/browser_flags.ts`).

| File                                         | Scenario                                                                                                                                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/sandbox/e2e/visual.e2e.ts`             | §13.4 (manifest: 10 cases incl. 3 negative controls; double capture byte-identical; budgets; pixel probes)                                                                                                                                                                                              |
| `apps/sandbox/e2e/capture.e2e.ts`            | U9: `?level=referenceDiorama&renderer=webgl2&automation=1&paused=1`, viewport 640×360, `step(30)`, two rendered Frames, then a Playwright `canvas` screenshot and `capturePixels({ width: 640, height: 360 })` (non-deterministic: the current Frame) pass `compareImages` with the manifest thresholds |
| `apps/sandbox/e2e/style_transition_*.e2e.ts` | exit criterion 3 on `referenceDiorama` at `high` (`&renderer=webgl2&automation=1&paused=1`), one Frame per Tick, incl. Storybook → Diorama                                                                                                                                                              |
| `apps/sandbox/e2e/split_view.e2e.ts`         | `?view=split&renderer=webgl2&automation=1`: three canvases render non-blank; `__toyart` belongs to pane 3; moving the slider changes pane 3's `style().base.blend` only; "Animate 2 s" then 120 rendered Frames: each pane's readout shows Δ`nodeBuilds` 0                                              |
| `apps/sandbox/e2e/quality.e2e.ts`            | exit criterion 4 (`&renderer=webgl2&automation=1`); plus `referenceDiorama` draw calls ≤ `drawCallBudget.high` (300) on `high` and ≤ `drawCallBudget.low` (120) on `low` (mobile budget shape)                                                                                                          |
| `apps/sandbox/e2e/platformer.e2e.ts`         | + landing `feelPose` matches headless; + `?level=platformerStorybook` backdrop renders, no TAE2010                                                                                                                                                                                                      |
| `apps/sandbox/e2e/hello.e2e.ts`              | unchanged plus no TAE2013                                                                                                                                                                                                                                                                               |
| `apps/demo/e2e/demo.e2e.ts`                  | route unchanged; style per Level; quality round trip; no TAE2013/TAE4002                                                                                                                                                                                                                                |
| `apps/sandbox/e2e/hello.webgpu.e2e.ts`       | adds the zero-recompile assertion on real WebGPU when `TOYART_E2E_WEBGPU=1`                                                                                                                                                                                                                             |

Implementation note (stream E): `platformer.e2e.ts`'s M02 physics-debug-view check captures
with `{ debug: true }`, because U9 leaves debug draw out of captures by default.

### 16.4 Layering test additions

`ALLOWED_PACKAGE_IMPORTS`: `procgen: ["core"]`, `render: ["core", "style", "procgen"]`; a rule that
no file in `packages/render/` imports `@toyart/animation` or `@toyart/physics` (they are read by
Component name, U10); engine's static graph still has no `three` and no Rapier; `tools/visual/` imports
nothing from `packages/` except `@toyart/style`'s OKLab helpers (`srgb8ToOklab`, exported from
`vector/oklab.ts`) and, in its tests, `@toyart/render`'s `encodePng`. Core imports nothing (the easing
move adds no edge).

### 16.5 Perf budgets (checked by benches, reported in the PR)

| Item                                                                       | Budget                                                       | Bench                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- |
| `style.evaluate`, 8 layers + 4 zones + a transition                        | ≤ 0.05 ms/Tick                                               | `style/src/style_evaluate_bench.ts`                              |
| `render.style` upload during a transition (≈ 400 uniforms + 100 materials) | ≤ 0.15 ms/Frame                                              | `render/src/backend/style_uniforms_bench.ts` (stand-in uniforms) |
| `animation.feel`, 200 Entities with all feel Components                    | ≤ 0.1 ms/Tick                                                | `animation/src/feel/feel_system_bench.ts`                        |
| Live GPU programs (shader stages) per reference Level                      | low ≤ 64, medium ≤ 96, high ≤ 128 (manifest `programBudget`) | `visual.e2e.ts` and `style_transition_*.e2e.ts` assert           |
| Draw calls, `referenceDiorama`                                             | high ≤ 300 (PERF-01), low ≤ 120 (manifest `drawCallBudget`)  | `visual.e2e.ts`, `quality.e2e.ts` assert                         |
| Diorama reference Level frame rate, desktop WebGPU `high`                  | mean ≥ 58 fps, p95 ≤ 18.5 ms                                 | `deno task probe:fps`, recorded in the milestone file            |
| Quality switch freeze (canvas holds the last Frame)                        | ≤ 500 ms on desktop WebGPU                                   | manual, recorded in the PR                                       |
| Visual e2e wall time                                                       | ≤ 1.5 min                                                    | CI log                                                           |

### 16.6 PERF-05 allocation gates (appended to `deno task test:alloc`)

Implementation note (CI): the shared gate (`@toyart/core/testing`, M01 §14.3) no longer lets one
window decide. A window over the limit is measured again after a 500 ms pause and another warm-up,
up to `attempts` windows; the gate fails only when every conclusive window is over the limit. On a
busy 2-core runner V8's background compiler can still be working when the first window starts, so
the code runs in a tier that boxes doubles (`input_alloc_test.ts` failed CI with 248 KB); steady
allocation still fails every window (`allocation_gate_test.ts`).

- `packages/style/src/style_evaluate_alloc_test.ts`: 8 layers, 4 zones, a running transition and an
  anchor moving through zones: zero allocation per Tick after warm-up.
- `packages/style/src/vector/blend_vectors_alloc_test.ts`: `lerpMasked`, `weightedMean`, prev/current
  lerp.
- `packages/animation/src/feel/feel_system_alloc_test.ts`: 200 Entities, every feel Component, squash
  triggers each Tick.
- `packages/render/src/backend/style_uniforms_alloc_test.ts`: upload with stand-in uniforms and
  `Color`s during a transition.
- `packages/render/src/backend/particles/particle_spawn_alloc_test.ts`: 1000 spawns into the ring
  buffer (stand-in attributes).
- `packages/engine/src/glue/feel_triggers_alloc_test.ts`: 64 landing events per Tick (fake backend).

`style.preset` materialization, `layers()`, `resolveStyleSpec`, `set` and Level loads may allocate
(not hot paths); engine code never reads `style.preset` per Tick or Frame (review rule + grep test
in `style_uniforms_test.ts` for `packages/render/src/backend`, `packages/render/src/camera`,
`packages/animation/src/feel` and `packages/engine/src/glue`).

---

## 17. Implementation streams for parallel work

### 17.1 Streams and file ownership

Merge order: **0 → (A, B, C, D, F, Q in parallel) → E → (G, H in parallel)**. Files are disjoint; a
stream that needs a change in a file it does not own asks its owner. Every merge keeps `deno task ci`
green, which stream 0 makes possible with the M02 day-1 rules: final schedule from day 1 (stub
Systems with final names, phases and order), every public export present with a working default
(stub bodies return identity/defaults, never throw "not implemented"), the engine surfaces stream Q
calls stubbed with their final signatures (`LevelDefinition.style`/`styleTransition` applied by a
minimal `style.set`, and every §12.5 automation method returning defaults: `capturePixels` through
the M01 capture path, `renderInfo()` with real counters where M01 has them, `screenRect` null,
`frameTimes` `[]`), and the internal seams of §17.2 fixed. Visual e2e assertions that need a later
stream (budgets, probes, negative controls) activate when that stream lands; until the first
baselines are accepted every case reports "missing baseline" (not required locally, required in CI
only once stream H commits them).

| Stream                                         | Owns (creates or edits)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Delivers                                                                                           | Depends on    |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------- |
| **0 Skeleton**                                 | **core:** `ecs/component.ts` (`visual`), `ecs/hash_world.ts` (default set, Entity skip rule for the no-options call) + tests, `math/easing.ts` (moved) and `packages/animation/src/easing.ts` (re-export), core `mod.ts`; **splits** of `three_types.ts` (→ `three_types_core/materials/post.ts`), `toon_material.ts` (→ `toy_*`), `render_sync.ts`, `render_backend.ts`, `backend/camera_rig.ts`, `lighting_rig.ts`, `style_preset_schema.ts` (→ `schema/*`), `style_preset.ts` (→ `style_preset_sections/*`), `components.ts` (→ `components/*`); all §3.1 types and schema fields incl. `StyleColor` widening; `style_color.ts`; **both preset JSON files with every value of §3.4/§3.5/§10.1** and `src/presets/*.ts` loaders, `presets/shared_slots.ts`, `checks/readability_backgrounds.ts`; `tools/style_schema.ts` + codegen task; `families.ts`; `style/src/vector/style_layout.ts` (real: everyone needs channel offsets) and `vector/oklab.ts` (real); every new Component (with its `visual` flag), event and Resource definition incl. `readability`, `feltTufts`, `particleBurst.tick`; `PARTICLE_PRESET_NAMES`; every error catalog entry and docs/errors.md heading; `render/src/backend/seams.ts` (§17.2); **every `STYLE_BINDINGS` part file with its final channel list** and `materials/style_bindings.ts` (§6.6); the stub of `backend/particles/particle_vertex.ts` (final signature); stub Systems in `style_plugin.ts`, `animation_plugin.ts`, `render_plugin.ts` (incl. `render.quality`, `render.particles`, the `CameraPhysics.groundBelow` member), engine Plugin; **engine stubs:** `level.ts` (`LevelDefinition.style`, `styleTransition`), `automation_style.ts` (final signatures, default bodies); `hello_level_test.ts` schedule (§11.1); `layering_test.ts` map; `tools/docs/contract_snippets_test.ts`; `mod.ts` of style, render, animation, procgen, engine | compiling skeleton, schedule §11.1, data, visual flag (replay tests stay green from day 1)         | —             |
| **A Style**                                    | `packages/style/src/**` except stream 0's files (`vector/*` other than layout and oklab, `layers/*`, `zones/*`, `style_spec.ts`, `style_registry.ts`, `style_state.ts`, `style_systems.ts`, `style_plugin.ts` bodies, `presets/palettes.ts`, `checks/*` other than `readability_backgrounds.ts`, tests and benches)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | §4 incl. StyleColor re-resolution, projection rule, §3.6, §3.7, STY-04/05/07/09 tests, alloc gates | 0             |
| **B Materials, outlines, shadows**             | `render/src/backend/materials/**` (all toy graphs incl. particle and tuft kinds), `render/src/backend/style_uniforms.ts`, `render/src/materials/**` (incl. `material_bindings.ts`), `render/src/outline/**`, `render/src/backend/outline/**`, `render/src/shadows/**`, `render/src/backend/shadows/**`, `render/src/backend/light_pool.ts`, `lighting_rig.ts` (and its split files), `render_sync.ts` (and its split files: feelPose composition, hull and blob hooks via `readability`), `geometry_cache.ts` (outline normals on every geometry), `color_resolver.ts`, `three_stand_in.ts`, `three_types_materials.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | §6, §7.1–§7.4, §7.7; style write audit test; `LightPoolApi`, `HullsApi`                            | 0             |
| **C Post, quality, sky, fog, capture, camera** | `render/src/post/**`, `render/src/backend/post/**`, `render/src/quality.ts`, `render/src/backend/quality/**` (incl. `warm_up.ts`), `render/src/sky/**`, `render/src/backend/sky_node.ts`, `fog_node.ts`, `render_counters.ts`, `frame_advance.ts`, `capture.ts`, `capture_target.ts`, `adapter_info.ts`, `frame_times.ts`, `screen_rect.ts`, `create_renderer.ts`, `render_backend.ts` (and its split files), `renderer.ts`, `render_plugin.ts` bodies (`render.quality`, `render.style`, the `groundBelow` seam member), `gpu_test_harness.ts`, `zero_recompile_gpu_test.ts`, `three_types_core.ts`, `three_types_post.ts`, `render/src/camera/*` (renames in `active_camera.ts`, `camera_bindings.ts`), `render/src/backend/camera_rig.ts` (and its split files), `render/src/backend/rigs/**` (rigs read style channels, snap/restore for captures)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | §7.5, §7.6, §8, §11.3 render side, §11.6, renames                                                  | 0             |
| **D Cutouts, particles, tufts, procgen**       | `render/src/cutouts/**` (incl. `parallax_bindings.ts`), `render/src/backend/cutouts/**`, `render/src/particles/**` (incl. `dustMotes`, `vfx_bindings.ts`), `render/src/backend/particles/**` (incl. `particle_vertex.ts` and `particles_system.ts`, the `render.particles` body that stream 0's `render_plugin.ts` stub already imports), `render/src/backend/scatter/**`, `packages/procgen/**`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | §5, §9; `ParticleSystemApi`                                                                        | 0             |
| **F Feel**                                     | `packages/animation/src/feel/**`, `animation_plugin.ts` bodies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | §10                                                                                                | 0             |
| **Q QA tooling and sandbox**                   | `tools/visual/**` (comparator, PNG decode, diff image, manifest parser, accept), `apps/sandbox/baselines/manifest.json`, `baselines/README.md`, `.gitignore` entry `apps/sandbox/baselines/local/`, `apps/sandbox/e2e/browser_flags.ts` (and the flag import in `hello.e2e.ts`, `platformer.e2e.ts`, `hello.webgpu.e2e.ts`), `visual.e2e.ts`, `checklist_probes.ts`, `capture.e2e.ts`, `style_transition_*.e2e.ts`, `quality.e2e.ts`, `split_view.e2e.ts`, `hello.webgpu.e2e.ts` (zero-recompile assertion), `serve_and_test.ts`, `apps/sandbox/perf/fps_probe.ts`, `apps/sandbox/src/levels/reference/**` (incl. `scheduled_bursts.ts`, `cutout_row.ts`, `character_lineup.ts`), `parallax_backdrop.ts`, `platformer_storybook.ts`, `levels_by_name.ts`, `sandbox_input.ts` (Digit5–7), `sandbox_plugins.ts` (registers `scheduledBurst`), the sandbox player spawn data (visual Components only), `split_view.ts`, `style_controls.ts`, `apps/sandbox/main.ts` and `index.html` (`?view=split` dispatch), `.github/workflows/ci.yml`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | §13.1–§13.4, §16.1 automation and probe:fps (e2e assertions activate as streams B/C/D/E land)      | 0             |
| **E Engine integration**                       | `packages/engine/src/**` (options, URL, Level style bodies, glue incl. `camera_control_system.ts` (§11.3), seam `groundBelow`, `automation_style.ts` bodies incl. `frameTimes`/`screenRect`, overlay rows, exports, `visual_reads_test.ts`), root `deno.json` tasks (`test:alloc` list, `visual`, `visual:accept`, `probe:fps`, `codegen`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | §12; exit criteria 3, 4, 6 end to end                                                              | A, B, C, D, F |
| **G Demo**                                     | `apps/demo/**` (incl. `despawn_after.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | §13.5                                                                                              | E             |
| **H Docs, review, baselines**                  | every doc in §18, the first accepted baselines (`deno task visual:accept`), the art-style review record and the fps record in the milestone file                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | §18, exit criteria 1, 2 and 5 recorded                                                             | E, Q          |

Cross-stream calls go only through the §17.2 seams: stream C's quality controller drives B's light
pool and hulls and D's particles and tufts through `LightPoolApi`, `HullsApi` and
`ParticleSystemApi`; B's toy graphs call D's `particleVertexStage` only through its stubbed
signature.

### 17.2 Internal seams fixed by stream 0

```ts
// packages/render/src/backend/seams.ts (internal, not exported from mod.ts)
export interface StyleUniformsApi {
  readonly shared: ToySharedUniforms; // the "toyartStyle" group's uniform nodes
  /** §6.6: lerp previous -> current by alpha, write values, no-op when unchanged. */
  upload(style: StyleState, alpha: number): void;
  /** The interpolated vector of this Frame (rigs, post params and hulls read it; never write). */
  readonly frameVector: Readonly<Float64Array>;
  readonly framePalette: Readonly<Float64Array>;
}
export interface ToyMaterialsApi {
  acquire(parts: MaterialKeyParts): Material;
  release(material: Material): void;
  applyStyle(uniforms: StyleUniformsApi, style: StyleState): void;
  setMaterialClass(materialClass: "lite" | "full"): void;
  readonly size: number;
}
export interface PostPipelineApi {
  render(): void; // to the canvas
  renderTo(target: RenderTarget, width: number, height: number): void; // capture
  setSize(width: number, height: number, pixelRatio: number): void;
  readonly effects: RenderEffectsInfo; // renderInfo().effects
  dispose(): void;
}
export interface QualityControllerApi {
  readonly level: QualityLevel;
  readonly switching: boolean;
  request(level: QualityLevel): Promise<void>;
  /** Called by render.quality each Frame with the last Frame time (monitor, pending switch). */
  frame(frameMs: number): void;
}
export interface RenderCountersApi {
  readonly programs: number;
  readonly nodeBuilds: number;
  readonly pipelinesCreated: number;
  /** Opens the recompile-guard exemption (§8.6) for a Quality switch, a projection change, a
   *  prewarm or a capture warm-up; nested calls are counted. */
  beginQualitySwitch(): void;
  endQualitySwitch(): void;
}
/** Render sync extension for non-mesh renderables (cutouts) and per-Entity extras (hulls, blobs). */
export interface SyncExtension {
  readonly name: string;
  attach(world: World, scene: Scene): void;
  /** Called by render.sync for each Entity slot after the base object is placed. Allocation-free. */
  update(slot: MeshSlotView, frame: SyncFrame): void;
  detach(): void;
}
/** Stream B. The fixed light pool (§7.7). */
export interface LightPoolApi {
  /** Quality switch only (U8): recreate the pool with these slot counts. */
  resize(maxLocalLights: number, maxSpotLights: number): void;
  /** Each Frame: assign the nearest light Entities to slots; unused slots get intensity 0. */
  assign(frame: SyncFrame): void;
}
/** Stream B. Outline hulls (§7.1). */
export interface HullsApi {
  /** Quality switch only: add or remove hull meshes so exactly these roles have hulls. */
  setRoles(roles: readonly ReadabilityRole[]): void;
  /** Each Frame: write hull opacity and width uniforms from the Frame's Style Vector. */
  applyStyle(uniforms: StyleUniformsApi): void;
}
/** Stream D. Particles and felt tufts (§9.3, §9.4). */
export interface ParticleSystemApi {
  /** Quality switch only: resize the ring buffers (live records are dropped). */
  setCapacity(capacity: number, multiplier: number): void;
  /** Quality switch only: set every feltTufts instance count for this density multiplier. */
  setScatterDensity(scatterDensity: number): void;
  /** render.particles: read particleBurst events, step emitters per elapsed Tick, write records. */
  update(world: World, frame: SyncFrame): void;
}
/** Stream D, called by stream B's graph builder for the particle* kinds (§6.1). */
export type ParticleVertexStage = (params: { readonly tickTime: Node }) => {
  readonly positionNode: Node;
  readonly alive: Node;
};
```

Implementation note (stream 0): `seams.ts` also defines the helper types the signatures above use:
`Node` (= the backend's `TslNode`), `MeshSlotView` (`Readonly<MeshSlot>` of render sync) and
`RenderEffectsInfo` (the `renderInfo().effects` shape of §12.5). The particle vertex stage stub is
`createParticleVertexStage(three): ParticleVertexStage` in `backend/particles/particle_vertex.ts`.
The shared toy uniforms type `ToySharedUniforms` lives in `backend/materials/toy_uniforms.ts`.

### 17.3 Integration checklist (stream E, then G and H)

1. `createGame({ style: { blend, overrides } })` headless and browser; URL `?style`, `?quality`.
2. `engine.feelTriggers` with real Rapier; exit criterion 6 test green.
3. Automation methods (incl. `frameTimes`, `screenRect`, deterministic `capturePixels`); the e2e
   exit tests, `capture.e2e.ts` and `split_view.e2e.ts` green on SwiftShader; guard log empty
   everywhere.
4. Recordings **not** regenerated: `replay_test.ts` green against the committed M02 recordings.
5. First CI run's `visual-regression` artifact accepted with `deno task visual:accept`, baselines
   committed, `visual.e2e.ts` green in CI with `TOYART_VISUAL_REQUIRE`, all three negative controls
   failing as required.
6. Checklist automation green; art-style review recorded row by row; `deno task probe:fps` result
   recorded in the milestone file.
7. `deno task verify`, `dotnet pack -c Release -o artifacts/packages`, `deno task codegen:check`.

---

## 18. Doc, ADR and config changes shipped with M03

New ADRs (format of ADR 0001; numbers from 0033):

| ADR  | Title                                        | Decision in one line                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0033 | Style is a Tick-evaluated channel vector     | Preset Blends, overrides, Style Layers, Style Zones and transitions are masked lerps of a schema-generated Style Vector (OKLab colors, shortest-path angles, render-facing enums as weights), evaluated in `postTick`, interpolated by render. `camera.projection` is the one non-blendable field (camera type is part of three's render-object key): only `set` changes it, with a Quality-switch recompile.                                                                                                                                                                                                                                                 |
| 0034 | One toy uber-material                        | Every Material Family renders through `ToyMaterial` (Standard node material + toy lighting model); sheen and clearcoat are lighting-model terms driven by uniforms; each family has a fixed detail recipe; `paintedMetal` and `glassMarble` are appended; STY-08 archetypes are Material Families. Supersedes principles.md §5's Physical-material line.                                                                                                                                                                                                                                                                                                      |
| 0035 | Quality Presets are the only rebuild trigger | One post graph per Quality Preset with every preset-tunable effect present and weighted; fixed light pool; fixed geometry attribute sets; style never toggles visibility; Quality switches compile through the scene pass and render once off screen before showing, and the recompile guard watches render objects; bloom reads an emissive MRT channel and a `floor` MRT channel bounds shadow, blob and AO darkening; FXAA runs before grading and grading works in OKLab with an L floor of 0.22. Replaces principles.md §8's "disabled effects are skipped" with "skipped per Quality, weighted per style".                                              |
| 0036 | Outline methods                              | Clip-space inverted hull (smoothed normals, screen px at 1080 p with a 1 px floor, hue pulled toward `outline.hueDeg` by `outline.huePull`, L ≥ 0.22, faded by opacity and never hidden by style) on every Quality Preset for gameplay roles, so outlines look the same on every Quality Preset; depth+normal edge pass on `high` only for optional environment ink lines; `low` limits hulls to player, collectibles, hazards. Screen-space ID-edge outlines were rejected (a Quality Preset must not change art direction).                                                                                                                                 |
| 0037 | Visual regression                            | Committed `manifest.json` (cases, capture, thresholds, budgets, Playwright version) plus pinned `browser_flags.ts` (mismatch = "regenerate baselines"); deterministic capture mode; in-repo OKLab comparator (SHA-256 exact path, 3×3 binomial blur, pixel ΔE 0.035, ≤ 0.3 % pixels, ≤ 6 % in the worst 32×32 tile, mean ≤ 0.006) with synthetic sensitivity tests (incl. a 1 px outline at the capture size) and three negative-control cases that must fail (one of them a single object); baselines per `<backend>-<adapter>-<os>` key, committed only for `webgl2-swiftshader-linux` from the CI artifact (`visual:accept`); diffs uploaded on every run. |
| 0038 | Generators and procedural detail             | PROC-01 Generator contract and the `generators` Resource in `@toyart/procgen` (core-only); render may import procgen; PROC-12 detail is GPU TSL in render with per-recipe versions; procgen error range TAE79xx, which supersedes ADR 0027's first-digit rule for that range (the M04 world catalog keeps 7000–7899).                                                                                                                                                                                                                                                                                                                                         |
| 0039 | Style Presets as JSON assets                 | Shipped presets are `*.style.json` with a generated JSON Schema checked by `codegen:check`; M03's required additions keep `version: 1` while pre-alpha; `completeStylePreset` fills custom presets; palette-following colors are `StyleColor` references; both shipped presets share camera numbers and `SHARED_PALETTE_SLOTS`.                                                                                                                                                                                                                                                                                                                               |
| 0040 | Feel as derived visual Tick data             | Squash, springs, locomotion and cutout motion are evaluated in `postTick` into a deterministic `feelPose` Component that render interpolates; triggers are Tick stamps; engine glue connects physics events. Core gains the `visual` Component flag: visual Components (feel, readability, cutouts, particles, zones) are excluded from the default `hashWorld` set and never read by gameplay, so presentation data never changes State Hashes or recordings.                                                                                                                                                                                                |
| 0041 | Analytic GPU particles                       | M03 particles are spawn records stamped with their emitting Tick and evaluated in closed form in the vertex stage from Tick time (deterministic, both backends; ring buffer drawn to its high-water mark); compute-based simulation waits for a feature that needs collisions or fields.                                                                                                                                                                                                                                                                                                                                                                      |

Doc updates:

- `docs/roadmap/m03-style-system.md`: status, feature status table, an **"Art-style review"**
  section (exit criterion 1, row format §16.1), a **"Performance record"** section (the
  `probe:fps` JSON numbers, exit criterion 5); deliverable names `diorama.style.json` /
  `storybook.style.json`; demo line "parallax cutout background behind the platformer course" →
  `platformerStorybook`; `docs/roadmap/README.md` status.
- `docs/features.md`: the 25 features' status; text fixes: REN-09 (hull width in screen px at 1080 p;
  edge pass for environment ink on `high`), REN-13 (lift/gain + temperature grading, FXAA; LUT and
  SMAA deferred), REN-14 (edge thickness 3 cm up to 3 m, 1 % above), REN-15 (analytic GPU particles
  on both backends), REN-21 (L0–L5 Paper Cutout layers + L6 sky), STY-08 (archetype → family table),
  STY-10 (stop-motion stepping is ANI-08, M04), QA-04 (manifest, comparator, negative controls),
  REN-23 (Quality Presets never change the outline method: hulls on every preset, the edge pass is
  an optional `high` extra, ADR 0036), STY-03 (Storybook shares the Material Families; its look comes
  from toon shading, the palette, outlines on collectibles and hazards only, the coin's emissive and
  neutral grading, not from different paper/fabric materials or warmer grading), STY-09 ("colorblind-
  safe variants: part deferred to M18 (A11Y-02); M03 checks the shipped palettes under simulation"),
  REN-14 ("image cutouts (alpha-cut texture silhouettes): part deferred to M04"), PROC-12 ("baking
  detail to textures in workers: part deferred to M11").
- `docs/art-style/storybook.md` readability table: twilight hero vs L2 hill is 0.13 after the full
  L2 transform (tint, then contrast around 0.75), not 0.16; the weak-spot note covers L2 and L3.
- `docs/art-style/principles.md` §5 (toy lighting model terms instead of `MeshPhysicalNodeMaterial`;
  rows for `paintedMetal`, `glassMarble`; "+ spec" is the `specularWeight` field), §7 (outline hue
  pulled toward 280° by `huePull`, 1 px floor, L ≥ 0.22), §8 (ADR 0035 wording; bloom from emissive
  only; grade in OKLab after FXAA with the L floor); `style-system.md` (StyleSpec,
  `transition`/`push`/`register` names, enum-as-weight blend rule, StyleColor, shared slots, Quality
  table = §8.4, JSON presets, 13 families); `diorama.md`/`storybook.md` point to the preset JSON (no
  value changes; storybook.md notes that its camera numbers are the side-scroller rig's).
- `docs/art-style/README.md`: the checklist links the automation table (§16.1).
- `CONTEXT.md` new terms: **Style Vector**, **Style Layer**, **Style Zone** (and the Trigger entry's
  "avoid zone" exceptions become Camera Zone and Style Zone), **Style Transition**, **Style Color**,
  **Shared Palette Slots**, **Animation Feel Profile**, **Feel Pose**, **Visual Component**,
  **Readability Role**, **Reference Level**, **Detail Recipe**, **Blob Shadow**, **Parallax Layer**,
  **Visual Baseline**, **Negative Control**; Material Family updated (13 families; "material
  archetype" listed under _Avoid_).
- `docs/errors.md`: §14 headings, TAE4004 marked retired, range row TAE79xx.
- `docs/architecture/overview.md`: package graph (procgen core-only; render → procgen), render
  pipeline paragraph (uber-material, post graph per Quality), core's visual Components.
- `docs/architecture/m02-runtime-api.md` is not edited; M02 §3.5's default set is superseded by §2.1
  here (noted in the M03 PR).
- Package READMEs: core (visual Components, easing), style (JSON presets, Style Vector, StyleColor,
  layers, zones, checks; "storybook arrives" removed), render (materials, outlines, post, Quality
  Presets, cutouts, particles, counters, capture modes), animation (feel; easing re-export), procgen
  (Generators, purity rules), engine (options, URL, automation additions).
- `AGENTS.md`: binding contracts list adds `m03-runtime-api.md` ("where they disagree, M03 wins");
  status line; Map rows for `packages/procgen/`, `apps/sandbox/baselines/` and `tools/visual/`;
  Commands rows "Visual regression: `deno task visual` (`-- --local` for local baselines)",
  "Accept CI baselines: `deno task visual:accept <artifact dir>`" and "Frame-rate probe (real GPU,
  headed): `deno task probe:fps`".
- `docs/demo-game.md`: M03 row marked done.
- `deno.json`: `codegen` also runs `tools/style_schema.ts`; `test:alloc` appends the six §16.6 files;
  new tasks `visual`, `visual:accept`, `probe:fps`; no new dependencies (the comparator and PNG decoder
  are in-repo; Playwright stays 1.63.0, which the manifest records).
- `.gitignore`: `apps/sandbox/baselines/local/`, `apps/sandbox/perf/out/`.
- `.github/workflows/ci.yml`: job timeout 35 min, `TOYART_VISUAL_REQUIRE`, the upload step (§13.4).

---

## 19. Deferred to later milestones

| Milestone / item                                                                                                                                                      | Seam left in M03                                                                                                        | What plugs in                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M04 assets: image Paper Cutouts (`*.cutout.json`, alpha-traced textures), glTF family mapping (`extras.toyart.family`)                                                | `paperCutout.shape`, `materialKey`, families                                                                            | `shape: "image"` with a texture asset; importer assigns families                                                                                                              |
| M04 ANI-08 stop-motion stepping (STY-10's "stepping rate")                                                                                                            | `AnimationFeel` is additive                                                                                             | `animation.steppingFps` + a stepped `feelPose`/transform sampling                                                                                                             |
| M04 skeletal secondary motion (ANI-03 "bones")                                                                                                                        | `followThrough` on child Entities                                                                                       | bone targets                                                                                                                                                                  |
| M04 Level JSON                                                                                                                                                        | `styleZone`, `paperCutout`, `parallaxLayer`, `particleEmitter`, feel Components are plain data; `LevelDefinition.style` | Level JSON carries them unchanged                                                                                                                                             |
| M05 settings UI                                                                                                                                                       | `"reduceMotion"` layer, `renderer.setQuality`, `autoQuality`                                                            | persisted accessibility and quality settings                                                                                                                                  |
| M11 PROC-11 decor scatter, PROC-05/06 Kit Pieces, PROC-12 texture baking in workers                                                                                   | `generators` Resource, `scatterPoints`, `quality.scatterDensity`, `DETAIL_RECIPE_VERSIONS`                              | scatter Recipes, Kit Piece Generators, baked detail textures                                                                                                                  |
| M13 cascaded shadows, water (REN-17 transmission, caustics, foam), Open World fog edges                                                                               | single texel-snapped map; `materials.*.transmission` channel; `fog` section                                             | cascades; gelWater transmission on `high`; streaming-edge fog tuning                                                                                                          |
| M13/biomes: 32³ LUT grading per preset or biome; SMAA                                                                                                                 | grade stage                                                                                                             | `lut3D` stage weighted by a style channel                                                                                                                                     |
| M14 audio feel, beat bop, living faces consumers                                                                                                                      | `audio`, `living` sections in the Style Vector                                                                          | audio buses, beat events, face decals                                                                                                                                         |
| M15/M16 World Transformation Events (STY-06)                                                                                                                          | `transition`, Style Layers, `styleTransitionFinished`                                                                   | staged multi-layer transitions with cues                                                                                                                                      |
| M18 A11Y-02 colorblind palettes, A11Y-08 high contrast, A11Y-09 flash limiter, `colorAssist`/`reduceFlash`/`readableFont` layers                                      | palette registry, accessibility layer band (priority 1000)                                                              | registered layers and palettes                                                                                                                                                |
| M18 PERF-08 adaptive quality, REN-24 dynamic resolution, startup GPU benchmark, stepping up, Storybook scroll-factor parallax cards on `low`, mobile retune           | step-down monitor, `QualitySettings`                                                                                    | full adaptive controller                                                                                                                                                      |
| GPU CI runner                                                                                                                                                         | backend key in baseline paths                                                                                           | `webgpu-<adapter>-<os>` baselines, zero-recompile GPU test in CI                                                                                                              |
| Later VFX feature                                                                                                                                                     | analytic particle records                                                                                               | compute simulation (collisions, fields, trails), fire and water recipes                                                                                                       |
| PERF-12 simplified outlines for far characters                                                                                                                        | hull meshes per gameplay Entity (drawn at opacity 0 when a preset hides them)                                           | distance-based hull culling inside Quality switches or with pre-built variants                                                                                                |
| M04 (glTF, Kit Pieces): ground-contact darkening (principles.md §6: −0.08 L within 0.15 m of the ground) and vertex-color AO (strength 0.5, the low-quality stand-in) | per-object ground height from the blob ground cache (§7.4); `geometry_cache.ts` attribute sets                          | a `groundY` per-object uniform and an `aoVertex` attribute baked by importers and Kit Piece Generators (both absent in M03; the art review notes it)                          |
| Paper's 2 toon bands (principles.md §5; M03 draws 3 for every family)                                                                                                 | `materials.*` per-family uniforms                                                                                       | a per-family mid-band weight                                                                                                                                                  |
| Specular highlights in bloom (M03 blooms emissive, glints and emissive particles only)                                                                                | the `emissive` MRT channel                                                                                              | the lighting model's specular routed to that channel                                                                                                                          |
| STY-12 time of day (Could)                                                                                                                                            | Style Layers                                                                                                            | time-of-day layers (diorama.md variants)                                                                                                                                      |
| Not in M03                                                                                                                                                            | —                                                                                                                       | rotated Style Zones; per-Entity style blends beyond `styleOverride`; glass refraction (transmission) for `glassMarble`; cloud shadows on the ground (diorama.md ambient life) |

# 0035. Quality Presets are the only rebuild trigger

- Status: Accepted
- Date: 2026-11-28
- Supersedes: principles.md §8's "disabled effects are skipped, not run at zero strength", which
  becomes "skipped per Quality Preset, weighted per style".

## Context

M03's exit criterion says a 2 s runtime Style Transition causes zero shader recompiles. The three.js
research measured what rebuilds in three 0.187: a new node or a changed node slot, a material
property in the cache key, `transparent`, adding a light, `castShadow`, a shadow-map type change, a
new `scene.fogNode` or `backgroundNode`, a `RenderPipeline` output swap, an object made visible for
the first time, and the camera type. Uniform writes rebuild nothing. three.js builds per render
object (object × material × render context), and `renderer.info.memory.programs` is a net count
that hides churn.

## Decision

- **One post graph per Quality Preset**, built once, with every effect a preset can tune present and
  faded by a uniform weight: scene pass (MRT `output`, `normal`, `emissive`, `floor` on `medium` and
  `high`) → GTAO (floored against `floor`) → edge ink (`high`) → DoF (tilt-shift and stage both
  built, fixed blur levels mixed per pixel) → bloom from the `emissive` channel only → Neutral tone
  mapping → sRGB encode → FXAA (when the Quality Preset says so) → grade (temperature, lift, gain in
  linear; saturation and contrast in OKLab) → vignette → grain → L floor 0.22. Effects a Quality
  Preset drops are absent from its graph.
- **Fixed scene inputs:** a light pool per Quality Preset (points 1/4/8, spots 0/1/2, unused slots
  at intensity 0), one sky node and one fog node per renderer, fixed geometry attribute sets (every
  cached geometry carries `outlineNormal`), and style never toggles `visible` (outline hulls fade by
  opacity).
- **The `floor` channel** bounds cast shadow, blob shadow and AO darkening together to
  `lighting.shadows.minBrightness` × the lit color.
- **Quality switches** (`renderer.setQuality`, `quality: "auto"`, `?quality=`) are the only rebuild:
  at a Frame boundary they rebuild the shadow map, post graph, material class, light pool and
  particle capacity, pre-compile through the new scene pass, render once off screen and only then
  show the new pipeline. Level prewarm and deterministic captures use the same warm-up.
- **Counters and guard:** `renderer.stats` reports `programs`, cumulative `nodeBuilds` and
  `pipelinesCreated`; the recompile guard logs TAE2013 when an existing render object is node-built
  again outside a switch, a resize or a capture.

## Consequences

Positive:

- Zero recompiles during transitions, blends, zones and palette swaps, proven three ways: a write
  audit of render's style code, a real-WebGPU Deno test and a SwiftShader e2e test.
- A Quality switch never shows a half-compiled Frame.

Negative:

- Effects a style weights to 0 still cost their passes (accepted; perf budgets in the contract).
- Each Quality switch compiles a whole pipeline (a visible pause of a few hundred milliseconds).
- The light count is capped per Quality Preset; extra local lights beyond the pool are not drawn.

## Alternatives considered

- **Skip disabled effects (principles.md §8 as written).** Every preset change would rebuild the
  post graph.
- **Cache several graphs and swap.** three.js keeps no LRU of pipeline outputs, so A → B → A
  compiles A again.
- **Add and remove lights as Entities spawn.** Rebuilds every lit material per light.

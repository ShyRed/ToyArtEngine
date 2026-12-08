# 0124. Environment light: a procedural map PMREM'd on light changes and a CPU spherical-harmonics probe

- Status: Accepted
- Date: 2026-12-08

## Context

REN-33 (Must) gives every Material Family ambient light and glossy reflection from the sky. Toy
scenes are lit only by a key, a back light, a hemisphere and an ambient colour today, so glossy
vinyl and glazed ceramic have nothing to reflect. The sky is procedural (a gradient, a sun disc and
clouds from the Style Vector), Lighting Moods (ADR 0125) change it, and Style Zones blend it while
the camera moves. three.js 0.187 can PMREM a cube render target and has a `LightProbe`, but its
probe API is still changing, and replacing `scene.environment` or a texture node rebuilds every lit
material (ADR 0035).

## Decision

- **Environment map.** A sky-only scene is rendered into a small cube target (64/128/256/256 px
  per face by Quality) and PMREM'd into **one** persistent render target. It is regenerated at
  start, on a Quality switch, and when the resolved light inputs moved by more than ΔE 0.02 in
  OKLab (or 2° of sun angle), at most once every 0.5 s of render time, never inside a Frame's main
  render. The material graph references the target through one texture node whose identity never
  changes, so a regeneration rebuilds nothing.
- **Probe.** One L2 spherical-harmonics probe (27 floats) is integrated on the CPU every Frame from
  the analytic sky of the **resolved** style. Because the resolved style already blends Style
  Zones, each zone's probe contributes with its blend weight: this is how "one probe per Style
  Zone" is realized, without per-object probes.
- **Material terms.** The probe replaces hemisphere plus ambient by
  `mix(hemisphere + ambient, probe, environment.intensity × weight)`; reflections sample the PMREM
  at each family's roughness (one fixed level on `low`'s lite class) times
  `environment.reflection × specularWeight × weight`.
- **Engine interface.** Games and tools see only `renderer.environment` (`weight`, `mapSize`,
  `probe`, `stats`, `invalidate()`); no three type leaks. `weight = 0` is the Negative Control.

## Consequences

Positive:

- Glossy and satin surfaces reflect a soft sky that follows the Mood and the zone blend.
- No rebuilds: regenerations are render-target writes, the probe is uniform writes.
- Migrated custom presets keep their look (environment intensity and reflection 0).

Negative:

- A zone crossing updates the reflection map in steps of at most two per second (the probe, which
  carries most of the light, is continuous).
- No local occlusion of environment light: a probe is global, so caves and interiors rely on the
  vertex AO of PROC-34 and Style Zones with darker Moods.

## Alternatives considered

- **Regenerate every Frame.** A PMREM costs several passes; wasteful for a light that changes
  rarely.
- **A baked probe grid per Level.** Needs a bake step and stored data; deferred for indoor scenes.
- **three's `LightProbe` in the public API.** Its API is changing; it may be used internally.

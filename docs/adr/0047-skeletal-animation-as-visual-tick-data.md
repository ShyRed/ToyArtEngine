# 0047. Skeletal animation as visual Tick data

- Status: Accepted
- Date: 2026-11-28

## Context

M04 adds skeletal playback (ANI-04), blending and state machines (ANI-05), clip events (ANI-06),
stop-motion stepping (ANI-08) and morph tracks (ANI-13). The sandbox toy must blend idle, walk and
run by controller speed. ADR 0040 made feel derived visual Tick data so captures, split views and
replays agree and the M02 recordings keep their State Hashes; skeletal animation has the same needs.
three.js's `AnimationMixer` keeps its own time and state, and the probes measured it allocating
about 215 B (one action) to 680 B (three blended) per update; its `syncWith` copies absolute time,
not phase. Headless tests must run the animator without three.js or glTF parsing.

## Decision

- **Two visual Components.** The authored **Animator** (`animator { graph, speed, steppingFps,
  holdTransform, params }`) names an Animation Graph and holds authored data only. The derived
  **Animator Pose** (`animatorPose`, `authored: false`, `persist: false`, added and removed with
  `animator` by a query hook) holds the live state: params, layers, phases, weights, Pose Rows,
  procedural morph weights, blink and step Ticks.
- **Animation Graph documents** (`animationGraph` v1, `anim.*`): params sourced from Component values
  on the same Entity (for example `characterState.velocity` measured `lengthXZ`) or set by code;
  override and additive layers with bone masks; states with a clip, `blend1d` or `blend2d`
  (freeform-cartesian gradient bands); **Native Speed** per blend point, so a clip plays at
  `speed / nativeSpeed` clamped to 0.5–1.6; ordered transitions with conditions, `atEnd` and fades
  (`easeInOutSine`); clip events; a procedural blink on a morph target.
- **Evaluated in `postTick`.** The System `animation.animator` (after `animation.tweens`, before
  `animation.feel`) advances state machines, weights and normalized phase per Tick from manifest clip
  durations only (headless, deterministic, allocation-free; blended clips stay phase-synced), and
  writes flat **Pose Rows** `{ clip, time, weight, layer }`.
- **Render samples, nothing else.** `render.skinning` (preRender, after `render.sync`) samples the
  GLB's tracks with an engine-owned, allocation-free sampler (LINEAR and STEP; cubic splines are
  rejected at import) and interpolates row times by the Frame alpha. No `AnimationMixer`.
- **Animation Events** (`animationEvent`) come from the dominant clip of a state and are for visual
  consumers only (particles, later sound); no gameplay Tick System reads `animator`, `animatorPose` or
  `animationEvent`.
- **Stop-motion Stepping.** `AnimationFeel.steppingFps` (0 in both shipped presets) and
  `animator.steppingFps` step an Entity's Pose Rows and its `feelPose` only when
  `⌊tickTime · fps⌋` changes; render does not interpolate them, while `transform` keeps
  interpolating unless `holdTransform` is set. Simulation and the State Hash are unchanged.
- **Feel interplay.** `animation.feel` skips the `toyLocomotion` layer on Entities with an
  `animator` (TAE5011 once per Entity), so a hop never doubles the walk cycle; the other feel layers
  compose on the model root.

## Consequences

Positive:

- Animation replays exactly, captures agree with the screen, and the M02 recordings keep their
  hashes, as with feel.
- Headless tests check blend weights, phase sync and events from the manifest alone.
- The hot paths allocate nothing (PERF-05 gates for the animator and the sampler).

Negative:

- The engine owns a track sampler, blend code and a gradient-band 2D blend with no reference
  implementation in the repo (pinned by test vectors).
- Gameplay cannot time hits from clip events; it uses Tick timers.
- Cubic-spline clips must be baked to linear at export.

## Alternatives considered

- **`AnimationMixer` per Entity.** Allocates every update, keeps state outside Components, and needs
  three.js headless.
- **Gameplay Systems reading `animationEvent`.** Events come from visual, unhashed data that depends
  on stepping and later animation LOD; replays could diverge without the State Hash noticing.
- **Parsing glTF animations headless.** The manifest's clip metadata is enough and avoids the loader.
- **A `stopMotion` Style Layer and Component for rigid toys.** Deferred; the stepped snapshot rule is
  the seam.

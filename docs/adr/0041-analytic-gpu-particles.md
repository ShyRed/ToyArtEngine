# 0041. Analytic GPU particles

- Status: Accepted
- Date: 2026-11-28

## Context

REN-15 asks for GPU particles with toon and paper materials, and M03 needs the storybook.md particle
presets (collect burst, landing puff, confetti, sparkle twinkle and so on) plus Diorama's dust
motes. The research verified that compute shaders run on WebGPU and on WebGL2 (transform feedback)
in three 0.187, but WebGL2 forbids atomics and scatter writes, and a simulated particle state that
advances per Frame would break deterministic captures (ADR 0037). The toy VFX language wants few,
large, solid particles with simple motion: gravity, drag, spin, an orbit.

## Decision

- **Particles are spawn records evaluated in closed form.** The CPU writes one record per particle
  (position, velocity, size, color, seed, birth Tick) into instanced attributes; the vertex stage
  computes motion analytically (gravity, drag, orbit, grow and shrink) from the Tick-time uniform.
- **Born at the emitting Tick.** Emitters are `particleEmitter` Components; one-shot bursts are the
  event `particleBurst`, stamped with its Tick. Seeds and time come from Ticks, so particles are
  Frame-rate independent and deterministic for captures.
- **Ring buffer per material,** drawn up to its high-water mark, dead slots collapsed; capacity and
  count multiplier per Quality Preset. Colors come from Palette Slots.
- **One path on both backends,** no compute pass and no CPU fallback. Compute-based simulation waits
  for a feature that needs collisions, fields or trails.

## Consequences

Positive:

- Deterministic, cheap, identical on WebGPU and WebGL2; captures include particles bit-exactly.
- No per-Frame CPU simulation and no readback.

Negative:

- No collisions, force fields or particle-to-particle effects; motion is limited to closed-form
  curves.
- REN-15's "compute where available" is not used in M03 (features.md text adjusted).

## Alternatives considered

- **Compute simulation (`instancedArray` + `compute`).** Works on both backends, but its state
  advances per Frame and WebGL2 limits it to element-local updates; kept for a later VFX feature.
- **CPU simulation with instanced upload.** Per-Frame CPU cost and upload, Frame-rate dependent.
- **Bursts through emitter Entities.** Spawning Entities for one-shot effects churns the World.

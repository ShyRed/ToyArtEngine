# 0029. Character Controllers on Rapier's KCC, driven by pure intent data

- Status: Accepted
- Date: 2026-11-28

## Context

ADR 0007 chose Rapier's kinematic character controller (KCC) and listed game-feel knobs, and the
roadmap recorded the risk that "Rapier's controller may not support every knob". M02 needs slopes,
steps, snap-to-ground and wall sliding (PHY-09), the feel knobs of PHY-10 (coyote time, jump buffer,
variable jump, apex hang, air and wall jumps, dash, stun), moving and one-way platforms, Z-locked
side-scroller characters, and a single input path for Players, AI, recordings and the future
Prediction (M09).

Probes during the design (Rapier 0.21) found: a KCC on a Rapier kinematic body cancels walking
(0.05 m instead of 1.5 m) and lets a rider on a rotating kinematic platform drift 0.88 m in 10 s; a
one-pass carry drifts 0.32 m, a two-pass carry 0.21 mm; a slope exactly at the climb limit stalls
(45° needs a 45.5° limit); autostep needs a 0.05 m margin; a downward "stick" move together with
snap-to-ground stalls the KCC on flat ground and ramps; zeroing only the desired Z does not keep a
lane against a wall yawed 30°; the discrete Tick loses about v·dt/2 of jump height.

## Decision

- **Rapier does the geometry.** One KCC per character on a true Rapier `kinematicPositionBased` body
  with a capsule: slopes (`slopeLimitDeg` + 0.5°), steps (autostep + 0.05 m), snap-to-ground with no
  downward stick, wall sliding. Ground comes from the KCC collisions, else a downward cast.
- **Our code does the feel.** A plain, pure state machine over three Components: `characterController`
  (authored knobs, per-mode defaults), `characterIntent` (pure input data with press **Tick stamps**,
  never written by physics) and `characterState` (runtime, written only by physics). Designers set
  `jump.height` and `jump.timeToApex`; the launch speed is compensated for the discrete Tick
  (`+ g·dt/2`) so a held jump peaks at the authored height.
- **Who drives a character is whoever writes `characterIntent`.** Engine's glue System fills it from
  Actions for Entities with the `playerInput` marker; AI, network and tests write it directly.
  Physics never imports input. Re-stepping a Tick from copied data is idempotent.
- **Kinematic body kinds are driven dynamic bodies** (gravity 0, dominance 127, velocity set every
  Tick from the target) whose solver groups exclude static colliders, so the KCC can walk on them and
  a lift touching its shaft walls is never stopped.
- **Moving platforms carry riders with a second KCC pass** (carrier excluded, same start pose);
  leaving a carrier adds its velocity (`inheritPlatformVelocity`).
- **Z-locked characters use the lane-locked move:** a KCC result that leaves the lane is replaced by
  the translation up to the first out-of-lane collision, so geometry not aligned with the lane stops
  them instead of sliding them off the lane.

This resolves the roadmap risk without a shape-cast fallback controller.

## Consequences

Positive:

- Every feel rule is unit-tested without Rapier (fake backend); the KCC's measured margins are
  documented constants.
- Players, NPCs, recordings and Prediction share one code path; intent is replayable data.
- Platforms carry riders within millimetres over 10 s.

Negative:

- Known KCC limits stay: a character standing on another character cannot walk, characters do not push
  each other, Z-locked characters stop at (not slide along) geometry not aligned with the lane, and a
  platform spinning about Y does not carry a Z-locked rider (turntable).
- Two KCC passes per carried character per Tick.

## Alternatives considered

- **Own collide-and-slide mover.** Full control (would let Z-locked characters slide along any
  geometry) but re-implements slopes, steps and snapping; deferred.
- **Rapier kinematic bodies for platforms.** Simpler mapping, but measured to break walking and
  carrying.
- **Input read directly by physics.** Couples physics to input and gives AI and Prediction a second
  path.

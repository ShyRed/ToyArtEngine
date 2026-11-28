# 0031. Input recording format v1 and same-build determinism checks

- Status: Accepted
- Date: 2026-11-28

## Context

QA-14 asks that recorded input replays headless to the same end position in the same build, and
INP-12 asks for input recording and replay. M01 can inject input per Tick, but injection cannot express
a one-Tick tap, and device-dependent scaling (camera look speed differs between gamepad and mouse)
would replay differently headless, where no device exists. An end position alone also misses
divergence elsewhere in the World, and Level switches at Frame boundaries would differ between a
browser loop and `step(n)`.

## Decision

- **Input Recording format v1:** sparse JSON of the **latched per-Tick values** of every Action
  (held/pressed/released flags and value) and Axis, plus the Tick-latched device (`Input.tickDevice`,
  captured by `input.latch`) so device-dependent scaling replays exactly. Entries are written only on
  change. `format: "toyart-input-recording"`, `version: 1`, `tickRate`, `ticks`, `meta`, optional
  `expect` (entity, position, tolerance, State Hash, checkpoints).
- **Replay at the latch:** the replayer overrides devices and injections with the recorded latched
  views for the recorded Ticks, then input reverts to devices.
- **State Hash:** core `hashWorld(world)` is MurmurHash3 over a fully specified canonical encoding of
  every Component of every live Entity (Resources, events, time and Rapier state are not hashed).
  `game.stateHash()` and `__toyart.stateHash()` expose it.
- **Determinism rules that make the hash meaningful:** physics events are sorted per type each Tick;
  Level switches requested from gameplay run at Tick boundaries (`simulation.afterTick`), never at
  Frame boundaries.
- **`replayRecording()`** replays from a fresh headless Game with the same Seed, Plugins, start Level
  and input options (a different Action set is TAE3006) and compares hash, end position (1e-4 m) and
  checkpoints. `deno task recordings` regenerates the sandbox recordings and their expectations.
- Scope: **same build** only. Full Simulation State capture and restore is deferred to the Prediction
  milestone (M09).

## Consequences

Positive:

- Regression tests catch divergence anywhere in Component data, headless and in Chromium.
- Recordings are small, readable JSON and work with `step(n)` and the browser loop alike.

Negative:

- A deliberate change (Rapier upgrade, knob default) requires regenerating recordings and reviewing
  the `expect` diffs.
- No cross-build or cross-platform determinism guarantee.

## Alternatives considered

- **Record raw device events.** Larger, and replays would depend on Frame timing.
- **Record injections.** Cannot express one-Tick taps or the Tick device.
- **Compare end positions only.** Misses divergence that has not yet moved the checked Entity.
- **Rapier snapshots for full state.** Exact, but couples the format to Rapier; deferred to M09
  behind its own ADR.

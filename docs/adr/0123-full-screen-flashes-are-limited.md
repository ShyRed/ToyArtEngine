# 0123. Full-screen flashes are limited by one flash API and a luminance guard

- Status: Accepted
- Date: 2026-12-07

## Context

A11Y-09 (Must) allows no more than three full-screen flashes per second, for VFX and post FX.
Flashes come from the engine (hit feedback, World Transformation Events), from Games and from
effects nobody calls a flash: a burst of bright particles that fills the screen, a bloom spike, a
fast fade. A limit that only counts calls of a flash function misses the last kind; a limit that
only watches pixels reacts a few Frames late.

## Decision

- **One flash API.** `renderer.flash({ color, intensity, durationS })` draws a full-screen overlay.
  A limiter counts onsets in a sliding one-second window and refuses the fourth (`false`); a
  flash during another extends it. Every full-screen flash in the engine and the Gameplay Kit
  goes through it, enforced by a test.
- **A luminance guard in every post graph.** The last post stage measures the mean output
  luminance through a tiny reduction read back asynchronously and counts onsets (OKLab L rising
  by 0.15 or more within 0.25 s). When an onset would be the fourth within one second, a guard
  weight compresses the frame's luminance toward the previous mean until the window clears. It
  is always on, driven by uniforms (no rebuild, ADR 0035), and reports the onset rate it lets
  through.
- **Reduced flashing** (a setting) also halves flash intensity and bloom strength.

## Consequences

Positive:

- The limit holds for flashes nobody planned, including Game VFX.
- Engine and Game code have one obvious call for an intended flash.

Negative:

- The guard reacts up to three Frames late; an unplanned flash can show its first Frames.
- A reduction and a readback per Frame cost GPU time on every Quality Preset (budget 0.3 ms on
  `low`).

## Alternatives considered

- **Only the flash API.** Misses particle bursts and post effects.
- **Only the guard.** Planned flashes would be clipped instead of refused cleanly.
- **Synchronous readback.** Stalls the pipeline every Frame.

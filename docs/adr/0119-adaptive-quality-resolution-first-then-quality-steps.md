# 0119. Adaptive quality: dynamic resolution first, Quality steps second, one step up per Game

- Status: Accepted
- Date: 2026-12-07
- Amends: the `auto` quality rules of the M03 contract (§8.7: "never step up"; the 20 ms rule)

## Context

M03 shipped `auto` quality as a start pick by pointer type and a step-down monitor (mean frame
time above 20 ms for 3 s, at most once per level, never up), and deferred dynamic resolution and
stepping up to M18 (PERF-08, REN-24). A Quality switch rebuilds every pipeline (ADR 0035) and
shows a pause; a resolution change only resizes the drawing buffer. Frame-time measurement under
vsync cannot show headroom: a device that could run at 200 fps still reports 16.7 ms.

## Decision

- **Start level from the Capability Report:** `low` for a coarse pointer or 4 GB of device memory
  or less, `medium` for a WebGL2-only desktop, else `high`. URL and stored settings still win.
- **Dynamic resolution is the first lever.** A pure controller scales the render resolution on a
  0.1 grid between 0.5 and the Player's resolution scale: down after 1 s over 1.15 × the target
  frame time, up after 4 s at or near the target (and, with GPU timing, with GPU time ≤ 0.7 ×
  target); at most one change per 2 s. The grid keeps the size variants three.js builds to six.
- **A Quality step down happens only when dynamic resolution is already at its floor** (or off)
  and frames stay over 1.25 × target for 3 s; at most once per level.
- **One step up per Game, and only with GPU timing.** When resolution has sat at its ceiling for
  10 s and timestamp queries show GPU time and Frame work both at or below 0.4 × target, auto
  quality steps up one level once. Without GPU timing (WebGL2) it never steps up.
- The target frame time follows the Frame Rate Cap (30 fps on `low` phones by default).

## Consequences

Positive:

- Most load spikes cost sharpness for a few seconds instead of a rebuild pause.
- Phones start on `low` and stay cool; capable desktops are not stuck on a pessimistic pick.

Negative:

- Resolution changes are visible as softness; the Player can turn dynamic resolution off.
- Stepping up needs WebGPU with timestamp queries; WebGL2 devices keep the start pick or lower.

## Alternatives considered

- **A startup GPU micro-benchmark.** Costs start time and measures a scene that is not the Game's.
- **Free stepping up and down.** Oscillates and shows a rebuild pause each time.
- **Continuous resolution values.** Each new size builds its post-pass variants again.

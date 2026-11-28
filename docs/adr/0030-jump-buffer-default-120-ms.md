# 0030. Jump buffer default 120 ms

- Status: Accepted
- Date: 2026-11-28
- Supersedes: only the jump-buffer default of [ADR 0007](0007-rapier-physics-for-all-perspectives.md)
  ("jump buffering (default 0.1 s)"); everything else in ADR 0007 stands.

## Context

ADR 0007 set the jump-buffer default to 0.1 s. `docs/features.md` (PHY-10) and the M02 exit criterion
say a jump pressed up to 120 ms before landing fires on landing. With a 60 Hz Tick, the two numbers
differ by one Tick, and "within 100 ms" or "within 120 ms" is ambiguous unless the window rule is
written down: is a press 7 Ticks (117 ms) before landing inside a 0.12 s window, and does the jump
fire in the landing Tick or one Tick later?

## Decision

- The default `characterController.movement.jump.bufferTime` is **0.12 s**; `coyoteTime` stays 0.1 s.
- Coyote time and jump buffer are **inclusive Tick windows**: core `timer.windowTicks(time, seconds)
  = floor(seconds / fixedDelta + 1e-9)`; two events k Ticks apart are within the window when
  k <= windowTicks. At 60 Hz: coyote 6 Ticks, buffer 7 Ticks.
- Coyote is measured from the last Tick that ended grounded; the buffer is measured to the landing
  Tick (the first Tick whose move ends grounded), and a buffered jump **fires in the landing Tick
  itself**. A press at L − 7 fires, at L − 8 does not.

## Consequences

Positive:

- The exit criterion, features.md and the defaults agree; the tests pin exact Tick counts.
- `Input.pressedWithin` uses the same window rule, so gameplay buffers behave alike.

Negative:

- ADR 0007's text keeps the old number; readers must follow this ADR for the buffer default.

## Alternatives considered

- **Keep 0.1 s and change the exit criterion.** Slightly stricter feel, but contradicts features.md.
- **Exclusive windows (k < windowTicks).** Makes 100 ms coyote time effectively 83 ms at 60 Hz.
- **Fire buffered jumps one Tick after landing.** Adds a visible grounded Tick with no upward
  velocity.

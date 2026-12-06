# 0101. The Group Camera frames Players from Tick state and keeps them in frame at its limit

- Status: Accepted
- Date: 2026-12-06

## Context

Local Players share one screen and one camera (REN-32; split-screen is not planned). The camera
must follow the group, pull back as the Players spread, stop at a zoom-out limit that keeps toys
readable, and then do something about Players who would leave the frame. The M01 rigs follow one
Entity (`camera.follow`) and smooth per Frame in render; render never imports physics (ADR 0032).
Whatever keeps Players in frame changes gameplay (it blocks movement or teleports), so it must
replay exactly from Input Recordings, while camera smoothing is presentation.

## Decision

- **A `groupCamera` Component on the camera Entity**, composing with the `threeQuarter` and
  `sideScroller` rigs (follow, orbit and free ignore it with a warning). Targets are every Local
  Player Character plus `groupCameraTarget` companions with a weight.
- **Pure framing.** `frameGroup()` in render (three-free) computes the weighted centre and the
  smallest distance that fits every target with a screen margin, clamped between the rig's
  one-Player distance and `maxDistance`. One target gives the M01 framing exactly.
- **Computed from Tick state, smoothed in render.** Engine glue computes the framing every Tick
  from simulated positions and publishes it as the `groupFraming` Resource; the render rig smooths
  toward it (pull out faster than push in). Tick code never reads the smoothed camera.
- **Keep-in-frame rule at the limit.** When the targets need more than `maxDistance`, the camera
  frames the **anchor subset** (the largest subset that fits; ties go farthest along an optional
  `progress` axis, then to the lowest slot). `push` removes the outward part of a Player's
  movement intent at the frame edge; `catchUp` respawns a Player who stays outside the frame for
  `catchUpSeconds` beside the anchor subset. Both are Tick rules over simulated state.

## Consequences

Positive:

- Existing rigs, shake, zoom punch, bounds and collision keep working; a single Player with
  companions can use the same Component.
- Keep-in-frame behaviour replays exactly, and its framing is table-testable without a renderer.

Negative:

- Headless Tick framing assumes a 16:9 aspect; browser Games use the last rendered size, so a
  window resize can move the push edge between a live run and a headless replay of it (recordings
  are made headless or at a fixed size).
- The anchor tie rule picks the lowest slot in Levels without a progress direction, which favours
  Player 1.

## Alternatives considered

- **A new `group` value in `camera.rig`.** Bumps the `camera` Component and duplicates the two
  rigs' framing.
- **Keep-in-frame computed from the rendered camera.** Frame-rate dependent and not replayable.
- **Invisible physics walls at the frame edge.** Needs a collider moving with the camera every
  Tick and pushes props and enemies too; clamping the Players' intent touches only Players.

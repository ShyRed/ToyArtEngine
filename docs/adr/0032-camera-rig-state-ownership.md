# 0032. Camera rig state ownership

- Status: Accepted
- Date: 2026-11-28

## Context

M02 adds the side-scroller, follow, orbit and free Camera Rigs, screen shake (Trauma), Zoom Punch,
blends and Camera Zones (REN-03, REN-05, REN-06). Players move relative to the camera, so camera yaw
feeds gameplay: if it were Frame state, a replay with different Frame timing would move characters
differently (M01 invariant 6: no frame-phase System writes data Tick Systems read). Cameras also need
physics (avoidance casts, the grounded flag and ground height for side-scroller framing), but render
must not import physics. REN-05 asks that vertical framing only moves on landing, which would let a
character leave the screen during a long fall.

## Decision

- **Tick-owned Component data:** `camera.yawDeg`, `pitchDeg`, `zoom`, `trauma` and `zoomPunch` are
  written only in Tick phases (`engine.cameraControl` and gameplay), computed only from Tick-latched
  input (`Input.tickDevice` for device scaling, never the Frame-current device).
- **Derived render state:** rig springs, side-scroller framing state, blends and shake noise live in
  render and are never Component data; the rig math is pure and headless-tested.
- **Physics reaches render only through `CameraPhysics`**, injected by engine as a late-bound seam
  (created before the World exists, bound in the engine Plugin's setup): `castSphere`, `grounded`,
  `groundY`. Read-only, allocation-free.
- **Per-camera `rigSettings`** override distance, pitch limits and spring of the 3D rigs; every other
  rig number is a constant in M02 (`CAMERA_RIG_DEFAULTS`).
- **`rig: "auto"` keeps the M01 three-quarter rig** for `full3d` and `topDown`, so existing Games and
  the template look unchanged; `sideScroller` maps to the side-scroller rig.
- **Recorded exception to REN-05:** side-scroller vertical framing targets the ground height and
  changes only after landing while the character stays inside the airborne window (2.5 m above, 1 m
  below the framed ground, at most 1 s of falling); outside it, the framing follows.

## Consequences

Positive:

- Camera-relative movement replays exactly, headless and in browsers.
- Render stays independent of physics; render used alone simply has no avoidance.
- Every normal jump and every drop of up to 1 m keeps the framing still until landing.

Negative:

- Look input is applied at Tick rate, not per Frame (smoothed by the rigs' springs).
- Long falls and launches higher than any jump move the framing before landing (recorded exception).

## Alternatives considered

- **Camera yaw as Frame state.** Smoother input, but breaks replay of camera-relative movement.
- **Render importing physics.** Simpler wiring, but couples the packages and breaks the layering.
- **Strict "only on landing" framing.** Loses the character off screen in long falls.

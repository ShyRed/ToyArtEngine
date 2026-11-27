# 0007. Rapier 3D for all perspectives, with axis locks for 2.5D

- Status: Accepted
- Date: 2026-11-27

## Context

The engine supports full 3D, top-down and side-scroller Perspectives. Platformers need precise,
tunable character movement ("game feel"). Maintaining separate 2D and 3D physics paths doubles the code.

## Decision

- Use **Rapier 3D** (WASM, `@dimforge/rapier3d-compat`) for every Perspective.
- **Side-scroller** locks Z translation and X/Y rotation on dynamic bodies; **top-down** operates mostly
  on XZ with gravity on Y.
- Characters use Rapier's **kinematic character controller** wrapped by `@toyart/physics` with game-feel
  knobs: coyote time (default 0.1 s), jump buffering (default 0.1 s), variable jump height (release
  cuts upward velocity), acceleration/deceleration curves, slope limit, step height.
- Physics runs at a fixed step (default 60 Hz) relative to the Floating Origin (ADR 0015).

## Consequences

Positive:

- One physics code path; a side-scroller can still have 3D props and lighting.
- Rapier is deterministic per build, fast, well documented and has a good character controller.

Negative:

- WASM download (~1–2 MB) on first load.
- 2.5D via axis locks occasionally needs care (contacts pushing bodies off-plane).
- Server-side physics validation would need a separate C# solution; v1 only sanity-checks.

## Alternatives considered

- **Jolt (WASM port).** Excellent engine, but larger binary and a less ergonomic JS API.
- **cannon-es.** Pure JS and easy, but slower, less maintained, weaker character controller.
- **Rapier 2D for side-scrollers.** Simpler for 2D, but a second physics path and no 3D props.

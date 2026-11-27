# @toyart/physics

Rapier 3D (WASM) integration for every game mode, including 2.5D through axis locks.

Status: stub. No engine features yet; the placeholder export is `physicsInfo`.

## Responsibilities

- Physics world lifecycle, rigid bodies and colliders created from ECS components.
- Kinematic character controller with game-feel knobs: coyote time, jump buffering, variable jump height, acceleration curves.
- Axis locks for 2.5D: side-scrollers lock Z, top-down games operate mostly on XZ.
- Floating-origin support: shift all bodies by the recenter offset in one step.
- Raycasts and shape queries for gameplay code.

## Must NOT

- Be the source of truth: positions are synced to and from ECS components every fixed step.
- Render anything or depend on `@toyart/render`.

## Dependencies

- `@toyart/core`

npm: `@dimforge/rapier3d-compat`.

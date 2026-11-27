# 0005. Small in-house ECS with plain-data components

- Status: Accepted
- Date: 2026-11-27

## Context

The editor, saves, networking, AI agents and procedural generators all need to read and write the same
game state. If state lives inside three.js objects or class instances with behavior, every one of those
features needs its own adapter.

## Decision

- Write a small, readable ECS in `@toyart/core`, in the style of object-based ECS libraries
  (entities are objects with optional component keys), not a struct-of-arrays design.
- **Components** are plain, JSON-serializable data objects: `world.spawn({ transform, mesh, rigidBody })`.
  No methods, no references to three.js or Rapier objects.
- **Systems** are plain functions `(world, time) => void` registered with the scheduler in named phases.
- three.js `Object3D`s and Rapier bodies are derived state, created and synced by systems in
  `@toyart/render` and `@toyart/physics`.
- Components and systems are registered by name so the editor can list and attach them (see ADR 0006).

## Consequences

Positive:

- Editor, Save, network replication and AI tooling operate on one data model.
- Easy to read and debug: `console.log(entity)` shows the whole truth.
- Serialization for Levels and Prefabs is trivial.

Negative:

- Slower than archetype/SoA ECS for very large entity counts (tens of thousands of simulated entities);
  hot paths (particles, grass) bypass the ECS with instanced buffers.
- We own and maintain the ECS code.

## Alternatives considered

- **GameObject scene graph (behavior on nodes, three.js objects as truth).** Familiar, but mixes render
  state and game state; hard to serialize, replicate and edit generically.
- **bitECS-style SoA ECS.** Fast, but numeric typed-array components are hard to read and to serialize
  for humans and agents.
- **Use miniplex directly.** Close to what we want; an in-house version (a few hundred lines) gives us
  control over serialization, naming and editor integration without an external API to track.

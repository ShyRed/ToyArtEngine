# 0022. In-place, lazily loaded editor that saves to the server

- Status: Accepted
- Date: 2026-11-27

## Context

Separate editor applications drift from the runtime ("looks different in the game"). Some games also want
Players to build levels. The editor must not bloat the shipped game.

## Decision

- The editor is a separate package, **`@toyart/editor`**, loaded with a dynamic `import()` only when first
  opened.
- **F1** toggles **Edit Mode** in place inside the running game: simulation pauses, the `editor` Binding
  Context is pushed, editor UI mounts into the Overlay. F1 again returns to **Play Mode**.
- All edits go through a command stack with **undo/redo**, and edit the same Component data the game uses.
- The editor **saves to the server** (Project/Asset API); Open World edits become Chunk **Edit Layers**.
- Enabled by default only in **dev builds**. Games can opt in to shipping it (for user-generated levels
  or building), with server-side permission checks.
- Editing a **Critical Generator's** parameters sends them to the server, which regenerates affected
  Chunks and pushes them back (live preview with a short delay, target < 1 s for one Chunk).
  **Cosmetic Generator** previews run instantly on the client.

## Consequences

Positive:

- What you edit is exactly what runs; no export step.
- Zero editor cost in shipped games that do not opt in.
- Player building and developer editing share one tool.

Negative:

- The editor must cope with live game state (paused systems, networked Entities owned by others).
- Editor UI shares the page with game UI; CSS must be scoped.

## Alternatives considered

- **Standalone desktop editor.** Familiar, but a second runtime and a packaging burden.
- **Separate web editor app.** No in-game toggle; duplicates runtime setup.
- **Editor always bundled.** Simpler build, but larger downloads for every Player.

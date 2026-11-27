# @toyart/engine

The umbrella package a game imports. It exposes `createGame()` and re-exports the public API of
every other engine package, so game code needs a single import: `import { createGame } from "@toyart/engine"`.

Status: stub. `createGame()` returns an object of the intended shape but does nothing yet.

## Responsibilities

- `createGame(options)`: wire core, render, style, physics, input, audio, animation, assets,
  procgen, world, net and ui into a running game attached to a DOM container.
- Re-export the public API of the other packages (one flat surface for humans and AI agents).
- Load `@toyart/editor` lazily with a dynamic `import()` when the editor is enabled (F1).

## Must NOT

- Contain feature logic of its own; features live in the specific packages.
- Import `@toyart/editor` statically (it must stay out of the main bundle).

## Dependencies

- `@toyart/core`, `@toyart/render`, `@toyart/style`, `@toyart/physics`, `@toyart/input`,
  `@toyart/audio`, `@toyart/animation`, `@toyart/assets`, `@toyart/procgen`, `@toyart/world`,
  `@toyart/net`, `@toyart/ui`
- `@toyart/editor` via dynamic `import()` only.

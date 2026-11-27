# @toyart/editor

The in-game editor, built with Preact + @preact/signals and loaded lazily.

Status: stub. No engine features yet; the placeholder export is `editorInfo`.

## Responsibilities

- Toggle in place with F1 inside the running game: pause simulation, switch to edit mode.
- Select, move and edit entities and their component data; undo/redo.
- Save levels, prefabs and recipes to the server.
- Edit generator parameters: CRITICAL ones are sent to the server, which regenerates affected chunks and pushes them back; COSMETIC previews run instantly on the client.
- On by default only in dev builds; games can opt in to shipping it.

## Must NOT

- Be imported statically by `@toyart/engine` or game code; it is loaded with a dynamic `import()`.
- Keep its own copy of the world: it edits the same ECS component data the game uses.

## Dependencies

- `@toyart/core`
- `@toyart/render`
- `@toyart/input`
- `@toyart/assets`
- `@toyart/procgen`
- `@toyart/world`
- `@toyart/net`
- `@toyart/ui`

npm: `preact`, `@preact/signals`.

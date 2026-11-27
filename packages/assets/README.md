# @toyart/assets

Loading, registering and hot-reloading imported and authored assets.

Status: stub. No engine features yet; the placeholder export is `assetsInfo`.

## Responsibilities

- Asset registry with stable asset ids and reference counting.
- Loaders: glTF/GLB (skinned + animations, Meshopt and Draco), PNG/JPG/WebP/KTX2 (Basis), OGG/MP3/WAV, MIDI.
- JSON assets written by the editor: levels, prefabs, procedural recipes.
- Import pipeline (validation, metadata) and hot reload in dev builds.

## Must NOT

- Support FBX or OBJ (convert to glTF instead).
- Decide how assets are rendered or played; it only loads and hands out data.

## Dependencies

- `@toyart/core`

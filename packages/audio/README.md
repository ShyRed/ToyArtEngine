# @toyart/audio

Web Audio playback: mixer, spatial sound, music and MIDI.

Status: stub. No engine features yet; the placeholder export is `audioInfo`.

## Responsibilities

- Mixer with buses (master, music, sfx, ambient, ui) and per-bus volume.
- Spatial audio for entities, relative to the listener and the floating origin.
- Music playback with adaptive layers and crossfades.
- MIDI playback through the procedural synth from `@toyart/procgen`.
- Apply the "audio feel" settings from `@toyart/style`.

## Must NOT

- Generate sound effects or music itself (that is `@toyart/procgen`).
- Fetch or decode files itself (that is `@toyart/assets`).

## Dependencies

- `@toyart/core`
- `@toyart/style`
- `@toyart/procgen`

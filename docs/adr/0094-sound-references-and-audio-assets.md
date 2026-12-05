# 0094. Sound References name Assets, SFX Presets or feel roles; audio Assets keep encoded bytes

- Status: Accepted
- Date: 2026-12-05

## Context

Components, Game code and Style Presets all need to name "a sound": an imported file (AST-05), a
procedural toy SFX (PROC-13) or a style-dependent role such as "the jump sound" (STY-11). AST-05
adds OGG, MP3 and WAV with alternate encodings; browsers differ in what they decode. Decoding needs
an `AudioContext`, which `@toyart/assets` (DOM-free, worker-safe) must not touch, and the registry
fetches one file per Asset.

## Decision

- **Sound Reference grammar.** One string: an Asset ID of the new asset type `audio`
  (`audio.<kebab-name>`), `sfx.<presetName>` (an SFX Preset, shipped or defined by the Game) or
  `feel.<role>` (resolved through the active Style Preset's `audio.sfx.roles`). Anything else fails
  with TAE9802. `sfx` and `feel` are not asset prefixes.
- **Asset type `audio`.** Sources `.ogg`, `.mp3`, `.wav`; the importer copies them (no
  transcoding) and validates and reads their headers (duration, sample rate, channels). Sources
  with the same stem and one sidecar are one Asset: the first by preference (OGG, MP3, WAV) is
  `file`, the others are `alternates`. Playback settings (bus, loop points, tempo, jitter, voice
  limit, priority, caption) are written by hand in the sidecar's `import.audio` and copied to the
  manifest. The Asset Manifest format goes to version 2.
- **Encoding choice before the fetch.** `AssetLoader` gains an optional `selectFile(entry)`; the
  registry fetches and verifies the file it returns. The `audio` loader picks the first encoding
  the browser can play (`canPlayType`), or `file` headless.
- **Encoded bytes in the registry.** The loader's value is an `AudioClip` (bytes, metadata, a
  decoded-buffer slot). The audio runtime decodes on first use, once, with the live context or an
  `OfflineAudioContext` before the unlock.

## Consequences

Positive:

- One field type for every "sound" slot; changing a Style Preset changes every `feel.jump`.
- `@toyart/assets` stays DOM-free; the loader is tiny and eager, decoding stays in the lazy runtime.
- Asset loading, hot reload, hashing and bundles work for audio like for any other Asset.

Negative:

- Encoded bytes and decoded buffers both live in memory for clips that played.
- No transcoding: a Game Developer who wants OGG and MP3 provides both files.

## Alternatives considered

- **Separate fields for files and presets.** Two fields in every Component and option bag, and a
  third for roles.
- **Decode in the loader.** Needs an `AudioContext` in `@toyart/assets` or at load time before the
  unlock, and decodes clips that never play.
- **WASM encoders in the importer.** Large, slow, and lossy re-encoding of already encoded files.

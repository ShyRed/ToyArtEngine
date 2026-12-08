# @toyart/audio

Web Audio playback for Games: `game.audio`, the mixer with buses, ducking and Mix Snapshots,
pooled voices, spatial sound relative to the Listener, music with bar-synced crossfades, and the
audio Components. Binding contract: `docs/architecture/m14-runtime-api.md` (ADRs 0092–0095).
Guide for Game Developers: [docs/audio.md](../../docs/audio.md); the sandbox sound garden
(`?level=soundGarden`) exercises every feature.

## Entry points

| Import                  | Loaded            | What                                                                                                                                                                             |
| ----------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/audio`         | eager             | Types, Sound References, the six Components, the clip and `midi` loaders, the lifecycle, the facade and `createAudioPlugin`                                                      |
| `@toyart/audio/runtime` | lazy (first play) | `createAudioRuntime`: mixer, voice pool, spatial update, music, decode cache; the `AudioRuntimeCore` seam for sources; `audioRuntimeErrors` (TAE9803, TAE9805, TAE9807, TAE9808) |
| `@toyart/audio/testing` | tests only        | `createFakeAudioContext` (records nodes, connections and param automation) and `createFakeLifecycleEnvironment`                                                                  |

`mod.ts` never imports runtime code statically. The facade (`world.resource("audio")`) works
before the runtime exists: settings, mixer values, music requests and looping plays are kept and
handed over when the engine glue calls `audio.attach(await import("@toyart/audio/runtime"))` and
the first user gesture has created the `AudioContext`. One-shots before that return `0`.

Since M18 (AST-18) the `audio` Asset loader takes the current Quality (`setQuality(level)`, option
`quality`, default `"high"`; the engine forwards every Quality change). On `low` it picks, among
the playable files, the one with the lowest known `bitrateKbps` from the Asset Manifest; other
levels keep the preference order. The choice is made at load time.

## Lifecycle

`unavailable` (headless, no Web Audio, `audio: false`) → `locked` → `starting` → `running`, with
`suspended` while the page is hidden. The context is created inside the first `pointerdown`,
`keydown` or `touchend` listener (ADR 0092). Headless Games register the Components and the
Resource, and every play returns `0`.

## Systems

`audio.sources` and `audio.frame` run in `preRender` with the label `audio` and only delegate to
the runtime: `audioSource` voices start, follow changes and stop when the Entity goes; voices are
reaped and spatial panners get listener-space positions (float64 differences, so 1,000 km World
Positions keep precision). The per-Frame path does not allocate (`src/audio_alloc_test.ts`).

## MIDI and Music Zones

M15 contract `docs/architecture/m15-runtime-api.md` §8.2, §8.3 and §10.

- **`midi` Assets.** `createMidiLoader()` (eager, headless-safe) keeps a `.mid` file's bytes as a
  `MidiClip` (`{ id, bytes }`) and parses nothing. The engine registers it next to the `audio`
  loader.
- **Parser.** `parseMidi(bytes, { source?, log? })` (lazy, pure, `src/midi/`) reads Standard MIDI
  Files of format 0 or 1 with a PPQ division into a MIDI Song: notes in ticks with the program
  active on their channel, the tempo map (120 BPM at tick 0 when the file has none) and beats per
  bar from the first time signature (in quarter notes: 3/4 and 6/8 are 3). It follows running
  status, treats a note on with velocity 0 as a note off, and ends overlapping notes of one key
  first on, first off. A note still on when its track ends stops there. Sysex, other meta events,
  controllers, pitch bend and aftertouch are skipped. Format 2, SMPTE division, a truncated chunk
  or event, more than 20 000 notes or a file over 1 MiB fail with TAE9811, which gives the reason
  and the byte offset.
- **Score.** `midiToScore(song, options)` builds a Music Score with one looping section `main` of
  whole bars and the file's tempo map in beats. Each channel plays `instruments[channel]`, else
  `feltDrums` on MIDI channel 10 (the key is the note), else `gmProgramInstrument(program)`. Every
  channel goes to layer `base` (threshold 0) unless `layers` places it elsewhere. `loop: false`
  ends the score after the section. A file longer than one section allows (256 bars or 8192
  notes) continues in `main2`, `main3`, and so on, chained by `next`.
- **Music Zones.** A `musicZone` (box or sphere) plays a style area, a `midi.*` Asset, an
  `audio.*` track or a defined score, or turns the music off (`silence`). On entering it can also
  set the intensity (−1 keeps the current one). Each Frame `SoundSources.updateZones` picks the
  zone that holds the Listener with the highest `priority`, then the lowest Entity id. The current
  zone holds until the Listener is 0.5 m outside it (`MUSIC_ZONE_HYSTERESIS_M`). A zone acts only
  when the current zone changes, so API calls made inside a zone hold ("last change wins").
  Leaving every zone resumes the music the Game requested last. The zones drive the runtime
  through the `MusicZoneTarget` seam (`SoundSourcesOptions.music`). With no `musicZone` in the
  World they evaluate nothing and allocate nothing (`src/zones/music_zones_alloc_test.ts`).
- **Tests.** `src/midi/testing/midi_fixture.ts` writes Standard MIDI Files event by event for the
  parser tests.

## Must NOT

- Render SFX Presets or synth notes itself (`@toyart/procgen/sfx` and the sound sources do).
- Fetch files itself: clips come through the Asset registry and the `audio` and `midi` loaders.
- Parse MIDI in an eager module (the `midi` loader keeps bytes only).
- Be imported by `@toyart/ui`; the engine glue connects captions and cue widgets.
- Put the mixer, presets or DSP into eager modules (bundle cap, contract §2.3).

## Dependencies

`@toyart/core`, `@toyart/style`, `@toyart/procgen`, `@toyart/assets` (layering in
`packages/engine/src/layering_test.ts`).

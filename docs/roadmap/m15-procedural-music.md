# M15 Procedural Music

**Status:** done · **Depends on:** [M14](m14-audio-and-sfx.md) · **Features:** 5 · [Roadmap](README.md)

## Delivered

One Music Score model for recorded stems, procedural songs and MIDI files, with six Music Layers
chosen by an intensity value on bar boundaries and Music Sections that switch at the next bar; the
procedural sequencer `generateSong` in the lazy `@toyart/procgen/music` with the Music Styles
`cozy-village` (Diorama) and `bouncy-meadow` (Storybook), motifs seeded per Game World area, and
eleven Toy Instruments (a new Karplus-Strong `pluck` wave among them) rendered once per Pitch Zone
through the M14 render path and scheduled 0.3 s ahead on the audio clock; the Music Clock with the
`musicTime` Resource, `musicBeat` and `musicSection` events and `clock.onBeat` listeners aimed at
the heard time; the `midi` Asset type (Asset Manifest v3) with a Standard MIDI File parser and the
General MIDI mapping; Music Zones; `game.audio.music` playScore, playStyle, playMidi, intensity,
sections and layer overrides; the sandbox music box (`?level=musicBox`) with its panel. The guide
is [docs/music.md](../music.md); the binding contract with every deviation is
[m15-runtime-api.md](../architecture/m15-runtime-api.md), its exit criteria map to tests in §14.1,
and ADRs 0097-0099 record the decisions.

## Goal

Music that fits and follows the game: a pattern-based generative sequencer with style rules and motif
variation, adaptive layers driven by an intensity value, a sample-accurate music clock with beat events,
and MIDI files played through the toy synth instrument bank.

## Why now

Procedural music is priority 3 of the procedural systems ([ADR 0017](../adr/0017-critical-server-cosmetic-client-generation.md)) and builds directly on the synth from
M14. World Transformation Events (STY-06, M16) need adaptive music layers to exist first.

## Scope

| Area           | Feature IDs    | Notes                                                                                                                         |
| -------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Sequencer      | PROC-14        | Style rules (scale, tempo range, instrument set), motifs, seeded per Game World area                                          |
| Adaptive music | AUD-06, AUD-07 | Vertical layers by intensity 0 to 1, horizontal re-sequencing at bar boundaries; BPM/bar/beat clock, `musicTime` Resource     |
| MIDI           | AST-06, AUD-09 | Standard MIDI File loader; toy instrument bank (music box, xylophone, kazoo, toy piano, felt drums) with General MIDI mapping |

## Deliverables

- Sequencer and style rules in `packages/procgen`, music clock and layer mixer in `packages/audio`.
- Two style rule sets matching `docs/art-style/audio-style.md`: one for Diorama, one for Storybook.
- Sandbox "music box" Level with an intensity slider and a MIDI file picker.

## Exit criteria

- The same seed and style rules produce the same note-event list (headless unit test, no audio needed).
- Raising intensity from 0 to 1 adds layers only on bar boundaries; switching sections waits for the next bar.
- Beat events fire within 5 ms of the scheduled audio time in a Playwright measurement over 60 s.
- A Standard MIDI File fixture plays through the synth; GM programs map to the nearest toy instrument (table test).
- Adaptive layers work the same for recorded stems (audio files) and for the procedural sequencer.
- The sequencer schedules ahead with a lookahead window so a 100 ms main-thread stall causes no audible gap.

## Demo

Walk from a calm meadow into a busy village in the sandbox Open World: the music gains layers on the bar,
a toy-piano motif varies per area, and a MIDI tune plays in a shop interior.

## Feature status

From the [M15 runtime API contract](../architecture/m15-runtime-api.md), confirmed against the
code and tests on the milestone branch (deviations are Implementation notes in the contract).
Deferred parts follow contract §17.

| Feature | Status                                                                                                                                                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PROC-14 | Implemented (`generateSong`, `hashSongNotes`, `musicAreaSeed`, two shipped Music Styles, motif variation, TAE7960-7962; `generate_song_test.ts`, `music_rules_test.ts`, `toy_instruments_test.ts`, `pluck_test.ts`)                                                             |
| AUD-06  | Implemented (Music Layers by intensity on bar boundaries with 2-bar fades in, 1-bar fades out and a 2-bar hold, overrides, Music Sections at the next bar, the same for stems and notes; `conductor_test.ts`, `layer_plan_test.ts`, `music.e2e.ts`)                             |
| AUD-07  | Implemented (Music Clock with a tempo map, heard time, `musicTime` Resource, `musicBeat`/`musicSection` events, `clock.onBeat`/`onSection`; `music_clock_test.ts`, `music_time_system_test.ts`, `beat_dispatcher_test.ts`, `music.e2e.ts` beat timing over 60 s)                |
| AST-06  | Implemented (`midi` Asset type, `.mid`/`.midi` import with header checks and TAE7115, Asset Manifest v3 with migration and fixture, the bytes-only loader; `midi_manifest_test.ts`, `midi_loader_test.ts`)                                                                      |
| AUD-09  | Implemented (`parseMidi` for SMF format 0 and 1, `midiToScore`, the 128-program and drum-key General MIDI map, 11 Toy Instruments, `playMidi`, TAE9811; `midi_parse_test.ts`, `midi_score_test.ts`, `gm_map_test.ts`, `music.e2e.ts`); MIDI controllers and pitch bend deferred |

## Dependencies

M14 (synth, mixer, music playback).

## Risks / open questions

- Musical quality is subjective: the style rules in `docs/art-style/audio-style.md` are the acceptance test.
- Synth CPU cost on mobile; cap polyphony per Quality Preset.
- The music pattern editor (EDT-20) is a Could and stays unscheduled.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0018](../adr/0018-asset-formats-and-3d-first-representation.md),
[0013](../adr/0013-one-style-system-two-presets.md)

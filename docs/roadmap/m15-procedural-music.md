# M15 Procedural Music

**Status:** planned · **Depends on:** [M14](m14-audio-and-sfx.md) · **Features:** 5 · [Roadmap](README.md)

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

## Dependencies

M14 (synth, mixer, music playback).

## Risks / open questions

- Musical quality is subjective: the style rules in `docs/art-style/audio-style.md` are the acceptance test.
- Synth CPU cost on mobile; cap polyphony per Quality Preset.
- The music pattern editor (EDT-20) is a Could and stays unscheduled.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0018](../adr/0018-asset-formats-and-3d-first-representation.md),
[0013](../adr/0013-one-style-system-two-presets.md)

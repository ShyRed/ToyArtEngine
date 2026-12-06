# 0098. One Music Score model for stems, procedural songs and MIDI; changes on bar boundaries

- Status: Accepted
- Date: 2026-12-06

## Context

AUD-06 asks for vertical layers faded by an intensity value and horizontal re-sequencing between
sections at bar boundaries, "for both audio files and procedural music"; PROC-14 generates music
from style rules; AUD-09 plays MIDI files. World Transformation Events (STY-06, M16) will change
music layers. Without one model each source would get its own layer logic, and the exit criterion
"adaptive layers work the same for recorded stems and for the procedural sequencer" would be a
promise rather than a property of the code.

## Decision

- **One model.** A Music Score has a tempo (with optional tempo changes for MIDI), beats per bar,
  Music Layers (name, intensity threshold, gain) and Music Sections (bars, the section that
  follows, and per layer either a looping stem `audio` Asset or a list of note events). The
  procedural sequencer returns a `MusicSong`, which is a Music Score plus what it chose (key,
  scale, chords, motif); `midiToScore` turns a MIDI file into a one-section score. The types live
  in `@toyart/procgen` as types only, so the sequencer can produce them and `@toyart/audio` can
  play them without a reverse import.
- **One conductor.** The audio runtime plays any score: one gain node per layer, whatever its
  content. A layer is on when its override says so, else when intensity ≥ its threshold; the plan
  is evaluated only on bar boundaries, with equal-power fades of 2 bars in and 1 bar out, and a
  layer stays on at least 2 bars. Section switches requested by the Game, and the automatic
  continuation into the next section, happen on the next bar boundary.
- **Stems loop per section.** All stems of a section start on the section's first beat with a loop
  length of the section, and stems of inactive layers keep running muted, so a layer always enters
  in phase.

## Consequences

Positive:

- Stems, songs and MIDI share the layer plan, fades and boundaries, and a test compares their gain
  timelines directly.
- Games can write their own scores (any layer names) and mix stems and notes in one score.
- M16's transformation events only need `setLayer`, `setSection` and `intensity`.

Negative:

- A score with tempo changes cannot use stems (stems need one tempo).
- Muted stems still decode and play, which costs some CPU for layers that are off.
- Changes wait up to a bar, which is slow for very fast reactions (stingers are deferred).

## Alternatives considered

- **Separate stem and sequencer players.** Less up-front design, but two layer implementations that
  drift apart.
- **Scores as Data Documents now.** Editor support and migrations before the model has been used;
  deferred with the pattern editor (EDT-20).
- **Layer changes on beats.** Faster, but musically abrupt for toy-art music whose phrases are bars.

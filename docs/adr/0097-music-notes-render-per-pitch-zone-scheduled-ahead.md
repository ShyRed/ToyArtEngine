# 0097. Music notes render once per pitch zone and are scheduled ahead on the audio clock

- Status: Accepted
- Date: 2026-12-06

## Context

M15 plays procedural songs (PROC-14) and Standard MIDI Files (AUD-09) through a toy instrument
bank. M14 built one deterministic SFX DSP (`renderSfx`, ADR 0093) and learned that rendering one
preset takes longer than a 128-frame render quantum, so the live `toy-synth` worklet only mixes
samples rendered elsewhere (M14 §9.6). Music must not open audible gaps when the main thread stalls
for 100 ms (an exit criterion), must cap polyphony on Quality `low`, and must keep memory modest:
a 1.5 s note at 48 kHz is about 290 KB as float samples, and a MIDI file can touch many pitches.

## Decision

- **Instruments are SFX Presets.** A pitched Toy Instrument is an SFX Preset with a base note and a
  range; a drum kit is one preset per piece. M15 adds one wave, `pluck` (Karplus-Strong), to the
  shared DSP for plucked strings and bass.
- **Render per pitch zone, not per note.** A pitched instrument renders one buffer per 3-semitone
  pitch zone at 24 kHz through the M14 render path (offline worklet, or the main-thread fallback at
  one render per Frame), with the zone's `pitchScale` variation and a fixed seed. A note plays its
  nearest zone with a `playbackRate` within ±1.5 semitones. Buffers are prepared before a score
  starts and cached with an LRU cap.
- **Schedule ahead on the audio clock.** A main-thread scheduler runs every Frame and every 25 ms
  while music plays, and starts every note whose time falls within a 0.3 s lookahead with
  `AudioBufferSourceNode.start(when)`. Notes take one of 32 pooled note slots (16 on Quality `low`),
  stealing the oldest. Music stays outside the M14 voice pool, like M14's music channels.

## Consequences

Positive:

- Notes are sample-accurate, and a stall shorter than the lookahead never delays one: the render
  thread plays what is already scheduled.
- The instrument bank reuses the tested DSP, the worklet and its fallback, so procedural notes,
  MIDI notes and SFX share one sound.
- Memory stays at a few MB: about a third of the pitches are rendered, at half the sample rate.

Negative:

- Pitch-shifted zones change a note's length by up to ±9 % and shift inharmonic partials slightly.
- Held notes are at most the 2 s preset limit; longer sustains need a future loop region.
- A new score can only start once its zones are rendered (`prepare`), which takes a moment on the
  fallback path.

## Alternatives considered

- **A live worklet synth rendering notes in real time.** No preparation, but one preset render does
  not fit in a render quantum (M14 §9.6), and a per-voice DSP in the worklet would duplicate the
  voice stealing and gains.
- **One buffer per exact note at 48 kHz.** Exact pitch, about six times the memory and render time.
- **`OscillatorNode` graphs per note.** No modal, formant or plucked voices; many nodes per note.
- **Scheduling from `requestAnimationFrame` only.** Simpler, but a 100 ms stall would open a gap.

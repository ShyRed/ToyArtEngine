# M15 runtime API contract

- Status: accepted for implementation; **binding for M15** (milestone [M15 Procedural Music](../roadmap/m15-procedural-music.md)). Where it disagrees with the M01–M14 contracts, this document wins.
- Date: 2026-12-06
- Toolchain: unchanged from M14 (Deno 2.9.5, .NET SDK 11.0.100). No new npm or NuGet package.

Several engineers implement M15 against this document **in parallel**. It fixes the Music Score
model shared by recorded stems, procedural songs and MIDI files, the Music Clock and Beat Events,
adaptive Music Layers and Music Sections, the lookahead note scheduler, the Toy Instrument bank,
the procedural sequencer and its Music Styles, the MIDI loader and the General MIDI mapping, the
`midi` Asset type, Music Zones, the engine wiring, the sandbox music box, error codes and test
locations. The M01–M14 contracts stay binding for everything this document does not change. Terms
follow [CONTEXT.md](../../CONTEXT.md); the terms M15 adds are listed in §16.4.

Approach in one paragraph: **one score model, rendered notes, the audio clock decides.** Every
piece of adaptive music is a Music Score: sections of bars, each with Music Layers whose content
is either a recorded stem (an `audio` Asset) or a list of note events. The procedural sequencer
(`@toyart/procgen/music`) turns a Music Style and a seed into such a score; the MIDI loader turns a
Standard MIDI File into one. Notes play through the Toy Instrument bank: each instrument is an SFX
Preset rendered once per pitch zone through the M14 synth path and cached (ADR 0097), then
scheduled as buffer sources on the audio clock with a lookahead window, so a main-thread stall
never opens a gap. Intensity turns layers on and off and section switches happen only on bar
boundaries, the same code path for stems and notes (ADR 0098). The Music Clock maps beats to the
audio clock; gameplay reads it as the `musicTime` Resource and `musicBeat` events each Frame, and
`game.audio.music.clock.onBeat` listeners are called by a timer aimed at the moment the beat is
heard (ADR 0099).

How to read the signatures: same rules as M01–M14 (code blocks are the public contract; MUST and
"fails with TAEnnnn" are binding and tested; **TUNED** numbers live in one named constant).

## Contents

0. Decisions at a glance
1. Invariants
2. Packages, exports, layering and file layout
3. Music Scores (AUD-06)
4. Music Clock, `musicTime` and Beat Events (AUD-07)
5. Adaptive layers and sections (AUD-06)
6. Notes: Toy Instruments, the note bank and the scheduler (AUD-09, PROC-14)
7. The procedural sequencer and Music Styles (PROC-14)
8. MIDI: the `midi` Asset type, the parser and General MIDI (AST-06, AUD-09)
9. The music API (`game.audio.music`)
10. Music Zones
11. Engine wiring: options, Systems, Quality, automation, console
12. Sandbox music box, demo, template
13. Errors
14. Tests, exit criteria and CI
15. Streams and seeds
16. ADRs, doc updates, terms
17. Deferred

---

## 0. Decisions at a glance

| Question         | Decision                                                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Score model      | `MusicScore`: tempo, beats per bar, Music Layers (name, intensity threshold, gain) and Music Sections (bars, `next`, per-layer stem Asset or note list); one model for stems, songs and MIDI                         |
| Where types live | Score, note, style and instrument **types** in `@toyart/procgen` (`export type`); audio re-exports them (audio imports procgen, never the reverse)                                                                   |
| Sequencer        | `@toyart/procgen/music` (lazy, pure, worker-safe): `generateSong(style, seed, overrides)` returns a `MusicSong`, which is a `MusicScore` plus key, scale, chords and motif                                           |
| Styles           | `MusicStyle` data; shipped `cozy-village` (Diorama) and `bouncy-meadow` (Storybook), the Audio Feel `musicStyle` values of the two Style Presets                                                                     |
| Seeds            | `musicAreaSeed(worldSeed, area)`; same style + seed + overrides = same note list (hash pinned); a new area keeps tempo and key and varies the motif                                                                  |
| Instruments      | `ToyInstrument`: a pitched SFX Preset with base note and range, or a drum kit of SFX Presets; 11 shipped (music box, xylophone, marimba, glockenspiel, toy piano, kazoo, flute, pluck, bass, pad, felt drums)        |
| Note rendering   | Each pitched instrument renders one buffer per 3-semitone pitch zone at 24 kHz through the M14 SFX render path (offline worklet or main-thread fallback); notes play the nearest zone with `playbackRate` (ADR 0097) |
| New SFX wave     | `pluck` (Karplus-Strong) in the SFX DSP for plucked strings and bass; shipped SFX Preset hashes do not change                                                                                                        |
| Scheduling       | Main-thread lookahead scheduler: every Frame and every 25 ms, notes and stem starts within 0.3 s are scheduled with `start(when)`; 32 note slots (16 on Quality `low`), oldest stolen                                |
| Layers           | Active when the override says so, else when intensity ≥ threshold; evaluated on bar boundaries only; equal-power fade 2 bars in, 1 bar out; a layer stays on ≥ 2 bars                                                |
| Sections         | `setSection` switches at the next bar boundary; a section ends into `next` (default itself; null ends the score)                                                                                                     |
| Music Clock      | Tempo map from the score (or a track's `import.audio` bpm) anchored on the audio clock; beats counted from the score start; position read at the heard time (output latency compensated)                             |
| Gameplay clock   | `musicTime` Resource written once per Frame in phase `input`; `musicBeat` and `musicSection` events for beats heard since the last Frame                                                                             |
| Beat listeners   | `music.clock.onBeat`/`onSection` called from a timer aimed at the heard time (`getOutputTimestamp`), each beat once and in order, with `lateMs` (ADR 0099)                                                           |
| MIDI             | Asset type `midi` (`.mid`, `.midi`, sidecar, no import settings); eager loader keeps bytes; lazy `parseMidi` (SMF format 0/1, PPQ) and `midiToScore` (GM programs → Toy Instruments)                                 |
| GM mapping       | `gmProgramInstrument(program)` (table of 128) and `gmDrumPiece(key)`; channel 10 is the felt drum kit                                                                                                                |
| Music API        | `game.audio.music` gains `playScore`, `playStyle`, `playMidi`, `prepare`, `defineScore`, `defineStyle`, `defineInstrument`, `intensity`, `setSection`, `setLayer`, `layers()`, `clock`                               |
| Music Zones      | `musicZone` Component (box or sphere around the Listener) that plays a style area, a MIDI Asset, a track or a score and sets intensity; highest priority wins                                                        |
| Manifest         | Asset Manifest format v3 (adds the `midi` type) with an identity migration and fixture                                                                                                                               |
| Errors           | TAE9810–9813 audio, TAE7960–7962 procgen music, TAE7115 MIDI import                                                                                                                                                  |
| Sandbox          | Level `level.music-box` (`?level=musicBox`): meadow, village and shop Music Zones, a panel with an intensity slider, style, section and stems/procedural switches and a MIDI file picker                             |

### 0.1 Checks the design rests on

- `AudioBufferSourceNode.start(when)` with a future `when` is sample-accurate on every engine,
  and a source stopped (`stop(t)`) before its start time never sounds. A main-thread stall does
  not delay a source that is already scheduled: the render thread plays it.
- `AudioContext.getOutputTimestamp()` returns `{ contextTime, performanceTime }`: the context time
  of the sample now leaving the output and the `performance.now()` time it does. Chromium,
  Firefox and Safari support it; headless Chromium returns values that advance once the context
  runs (with a fake output). `outputLatency` is not needed when it is available.
- `setTimeout` in a foreground page fires about 1 ms after its delay when the main thread is
  idle; a busy main thread delays it. The music box Level keeps the main thread mostly idle.
- An `AudioBuffer` at 24 kHz plays in a 48 kHz context with the browser's resampler; toy timbres
  have little energy above 10 kHz.
- `AudioParam.setValueCurveAtTime` may not overlap another automation event; fades quantized to
  bars with a hold of at least the fade-in length never overlap.
- The M14 render path (`SfxRenderer`, the offline `toy-synth` worklet with the main-thread
  fallback) renders any validated SFX Preset with a `pitchScale` variation of 0.25–4.

### 0.2 Considered and not adopted

A live worklet synthesizer that renders notes on the render thread (one preset render takes longer
than a 128-frame quantum, M14 §9.6; ADR 0097); `OscillatorNode` graphs per note (no modal or
formant voices, many nodes per note); scheduling from `requestAnimationFrame` alone (a 100 ms
stall would open a gap); beat events dispatched from the AudioWorklet's port (same main-thread
delivery delay as a timer, plus a processor; ADR 0099); Music Scores and Styles as Data Document
formats with editor support (code and the Project Definition for now, like SFX Presets; the
pattern editor EDT-20 is a Could); parsing MIDI in the eager loader (bundle budget).

---

## 1. Invariants

1. M01–M14 invariants hold. Every M01–M14 test, Input Recording, Visual Baseline and allocation
   gate passes unchanged; the 16 shipped SFX Preset hashes do not change.
2. Nothing in an eager module statically imports `@toyart/procgen/music`, `@toyart/audio/runtime`
   or the MIDI parser (§2.3). Headless Games load none of them.
3. `@toyart/procgen/music` is pure, DOM-free and worker-safe: the same `(style, seed, overrides)`
   gives a deep-equal `MusicSong` and the same `hashSongNotes` in one build. No `Math.random` in
   music code that affects notes, timing or variation.
4. Music is cosmetic and client-side (ADR 0017): no music state is replicated, saved or read by
   gameplay rules; `musicTime` and beat events are for feel (animation, VFX), never for
   authoritative logic.
5. Layer gain changes and section switches start only on bar boundaries of the Music Clock
   (§5); stingers are out of scope (§17).
6. The scheduler keeps every note and stem start that falls within `MUSIC_LOOKAHEAD_S` of the
   audio clock scheduled; a note scheduled with a start time already past is counted as `late`.
7. Per-Frame music work (clock read, `musicTime` write, scheduler pass with nothing due, Music
   Zone evaluation, beat event emission) allocates nothing on the main thread in steady state
   (PERF-05). Starting a note creates one `AudioBufferSourceNode`; note gain nodes are pooled per
   slot.
8. No main-thread task caused by music exceeds 50 ms: note zones render in the worklet, or on the
   fallback path one zone per Frame (M14 §9.4); MIDI files are parsed once per Asset.

---

## 2. Packages, exports, layering and file layout

### 2.1 Exports

| Specifier               | File                        | Loaded | M15 additions                                                                                                                                       |
| ----------------------- | --------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/procgen`       | `packages/procgen/mod.ts`   | eager  | `export type` of the music types (§3, §6.1, §7.1) only                                                                                              |
| `@toyart/procgen/music` | `packages/procgen/music.ts` | lazy   | `generateSong`, `hashSongNotes`, `musicAreaSeed`, validation, `SHIPPED_MUSIC_STYLES`, `TOY_INSTRUMENTS`, GM tables, scales and chord helpers        |
| `@toyart/procgen/sfx`   | `packages/procgen/sfx.ts`   | lazy   | the `pluck` wave (`SFX_WAVES`, `PluckVoice`)                                                                                                        |
| `@toyart/audio`         | `packages/audio/mod.ts`     | eager  | `MusicZone` Component, `midi` loader, the music types re-exported, `MusicTime` type and `MUSIC_TIME_RESOURCE`, music constants, new error templates |
| `@toyart/audio/runtime` | `packages/audio/runtime.ts` | lazy   | `parseMidi`, `midiToScore`, `MusicClock`, the pure layer and boundary helpers                                                                       |

`@toyart/procgen/music` is registered everywhere `@toyart/procgen/sfx` is (M14 §2.1): the package
`deno.json`, Client Sync's package list and import map, `templates/check.deno.json` and the
template's Managed Imports.

### 2.2 Layering

Unchanged edges: `audio` imports `core`, `style`, `procgen` and `assets` only; `procgen/music`
imports core's pure seed, PRNG and error helpers by file (like `procgen/sfx`) and
`procgen/src/sfx/` types. The engine loads `@toyart/procgen/music` only through its lazy audio
entry (`packages/engine/src/audio/audio_lazy.ts`).

### 2.3 Bundle

`ENTRY_GROWTH_CAP_BYTES` (61 kB) leaves about 5 kB. M15's eager additions are the `musicZone`
Component, the `midi` loader (bytes only), the facade's music members and pending state, the
`musicTime` Resource and the two event definitions. The sequencer, styles, instruments, note
bank, scheduler, clock, MIDI parser and zone evaluation are lazy. If the measured growth still
exceeds the cap, the integration raises it once with a doc comment listing what M15 added and the
measured numbers, as M10–M14 did.

### 2.4 File layout

```text
packages/procgen/
  music.ts                         lazy entry (§2.1)
  src/music/  music_types.ts       seeded: every type of §3, §6.1, §7.1 (exported as types from mod.ts)
              music_errors.ts      TAE7960–7962 catalog (seeded)
              theory.ts            NOTE_NAMES, SCALES, scale degrees, roman-numeral chords, chord tones
              style_check.ts       validateMusicStyle (TAE7960)
              instrument_check.ts  validateToyInstrument (TAE7961)
              score_check.ts       validateMusicScore (TAE7962)
              shipped_styles.ts    SHIPPED_MUSIC_STYLES (cozy-village, bouncy-meadow)
              toy_instruments.ts   TOY_INSTRUMENTS (11) and DRUM_PIECES
              gm_map.ts            gmProgramInstrument, gmDrumPiece, GM_DRUM_KEYS
              generate_song.ts     generateSong (composition: harmony, then layers)
              harmony.ts           key, scale, progression and chords per bar
              motif.ts             motif generation and variation
              melody.ts            lead line under the melody rules
              accompaniment.ts     base (pad + bass), rhythm (drums + chops), sparkle, tension, world
              humanize.ts          swing, timing nudge, velocity
              song_hash.ts         hashSongNotes
              music_seeds.ts       musicAreaSeed, songPartSeed
  src/sfx/    pluck.ts             Karplus-Strong voice; sfx_types/sfx_layer_check/note_voice gain `pluck`
packages/audio/
  src/music/  music_player.ts      (M14) gains the track ↔ score handover (§9.3)
              music_timing.ts      (M14, unchanged)
              music_clock.ts       MusicClock: tempo map ↔ audio time (pure)
              bar_math.ts          next bar boundary, layer plan per boundary (pure)
              layer_plan.ts        intensity, overrides and hold → layer states per bar (pure)
              conductor.ts         plays a Music Score: sections, layers, stems, notes (composition)
              note_scheduler.ts    lookahead pass over the layers' notes (cursors per layer)
              note_slots.ts        pooled note gain nodes, stealing
              note_bank.ts         renders and caches instrument pitch zones and drum pieces
              stem_player.ts       section stems on layer gains
              beat_dispatcher.ts   timer-driven onBeat/onSection at the heard time
              music_time.ts        MusicTime snapshot writer (shared by runtime and facade)
              music_stats.ts       counters
  src/midi/   midi_types.ts        seeded: MidiSong, MidiNote, MidiTempo
              midi_parse.ts        parseMidi (TAE9811) (seeded stub, replaced by stream B2)
              midi_score.ts        midiToScore (seeded stub, replaced by stream B2)
              midi_reader.ts       byte reader, variable-length quantities
  src/assets/ midi_clip.ts, midi_loader.ts   eager `midi` loader (bytes only)
  src/components/ music_zone.ts    `musicZone` Component
  src/zones/  music_zones.ts       Music Zone evaluation against the Listener
packages/assets/   asset type `midi`, manifest v3 + migration + fixture (src files named in §8.1)
tools/assets/      import_midi.ts (+ header check, TAE7115); toys/midi_encode.ts (SMF writer),
                   toys/music_box_content.ts (generated MIDI tunes and stems, §12.1)
packages/engine/src/audio/  music_wiring.ts, music_time_glue.ts, automation_music.ts, music_console.ts
apps/sandbox/content/levels/music-box.level.json
apps/sandbox/content/source/midi/   music-box-waltz.mid, shop-tune.mid (+ sidecars; generated)
apps/sandbox/content/source/audio/  stem-base.wav, stem-rhythm.wav, stem-melody.wav, stem-sparkle.wav
apps/sandbox/src/levels/music_box.ts, music_box_panel.ts
apps/sandbox/e2e/music.e2e.ts
docs/music.md                      the guide
```

Files over ~300 lines are split (DEV-06). Every public symbol has a doc comment.

### 2.5 Implementation notes

- Implementation note (B1): the music runtime is split into more files than §2.4 lists, to stay near
  300 lines: `music_time_writer.ts` (the `MusicTime` writer; `music_time.ts` keeps the seeded type),
  `music_timeline.ts`, `heard_time.ts`, `gain_fader.ts`, `stem_bank.ts`, `score_run.ts`,
  `score_starts.ts`, `music_library.ts`, `midi_scores.ts`, `music_requests.ts`, `music_timers.ts`,
  `music_views.ts` and `runtime_music.ts`; `conductor.ts`, `runtime_music.ts` and `music_player.ts`
  are still about 360–410 lines.
- Implementation note (B1): `FacadeMusic` lives in a new file `src/lifecycle/facade_music.ts`;
  `facade_parts.ts` keeps only the sfx and synth members.
- Implementation note (A): the sequencer is split into more files than §2.4 lists (`base_layer.ts`,
  `melody_walk.ts`, `motif_placement.ts`, `rhythm.ts`, `rhythm_layer.ts`, `upper_layers.ts`,
  `variation.ts`, `song_parts.ts`, `interval_shares.ts`, `music_checks.ts`, `music_constants.ts`),
  and `DRUM_PIECES` is defined in `instrument_check.ts` and re-exported from `music.ts`.
- Implementation note (Integration): `@toyart/audio/runtime` imports `@toyart/procgen/music`
  statically (`midi_score.ts` needs `gmProgramInstrument`), so the sequencer arrives in the
  runtime's lazy chunk rather than in a chunk of its own; the engine still reaches neither module
  statically, and `layering_test.ts` now lists `packages/procgen/music.ts` and
  `packages/audio/src/midi/midi_parse.ts` among the lazy audio modules.
- Implementation note (Integration, §2.3): the measured eager growth after the four streams was 61.6
  kB (sandbox) and 59.9 kB (demo) over M05, about 2.5 kB more than M14, so `ENTRY_GROWTH_CAP_BYTES`
  was raised once, to 64 kB, leaving room for stream D's `musicTime` Resource and events; nothing
  lazy (sequencer, MIDI parser, TAE9811 text) is in an eager chunk.
- Implementation note (Review, §2.3): TAE9810 and TAE9812 moved to `audioRuntimeErrors` in
  `@toyart/audio/runtime`; only TAE9813 stays eager. The music automation's beat log and
  `__toyart.audio.music.started()` load the lazy audio entry first. Eager growth is now 63.3 kB
  (sandbox) and 61.2 kB (demo); the cap stays 64 kB.

---

## 3. Music Scores (AUD-06)

### 3.1 Types (`packages/procgen/src/music/music_types.ts`, seeded)

```ts
/** One note event; times in beats from the start of its section. */
export interface MusicNote {
  /** Start, beats from the section start (swing applied), ≥ 0 and < the section's length. */
  readonly beat: number;
  /** Length in beats (> 0); percussive instruments ring out regardless. */
  readonly length: number;
  /** MIDI note number 0..127; for a drum kit the General MIDI percussion key. */
  readonly note: number;
  /** 0..1 (MIDI velocity / 127). */
  readonly velocity: number;
  /** Toy Instrument name (`TOY_INSTRUMENTS` or a Game instrument). */
  readonly instrument: string;
  /** Humanize offset, ms (−50..50), added after the beat → time mapping. */
  readonly nudgeMs?: number;
}

/** A Music Layer of a score. */
export interface MusicLayerSpec {
  /** camelCase, unique in the score (`base`, `rhythm`, `melody`, `sparkle`, `tension`, `world`). */
  readonly name: string;
  /** Intensity at which the layer enters (0..1); null = only through `setLayer` overrides. */
  readonly threshold: number | null;
  /** Layer gain, dB (−60..12, default 0). */
  readonly gainDb?: number;
}

/** A Music Section: bars of stems and/or notes per layer. */
export interface MusicSectionSpec {
  /** Unique in the score (letters, digits, `-`, `_`). */
  readonly name: string;
  /** Length in bars, 1..256. */
  readonly bars: number;
  /** Section that follows; default this section (loops); null = the score ends after it. */
  readonly next?: string | null;
  /** Layer name → `audio.*` Asset ID of a stem that loops with the section. */
  readonly stems?: Readonly<Record<string, string>>;
  /** Layer name → notes, sorted by `beat`. */
  readonly notes?: Readonly<Record<string, readonly MusicNote[]>>;
}

/** A tempo change at a beat (MIDI). */
export interface MusicTempoChange {
  readonly beat: number;
  readonly bpm: number;
}

/** Adaptive music: Music Layers × Music Sections on one tempo map. */
export interface MusicScore {
  /** Score name (`style:<style>#<seed>` for songs, `midi:<asset id>` for MIDI, Game names otherwise). */
  readonly name: string;
  /** 20..300. */
  readonly bpm: number;
  /** 1..12. */
  readonly beatsPerBar: number;
  /** Sorted by beat, beats counted over the whole score in section order from `start`; MIDI only. */
  readonly tempoChanges?: readonly MusicTempoChange[];
  /** 1..8 layers. */
  readonly layers: readonly MusicLayerSpec[];
  /** 1..32 sections. */
  readonly sections: readonly MusicSectionSpec[];
  /** First section; default `sections[0].name`. */
  readonly start?: string;
}
```

### 3.2 Rules (`validateMusicScore`, TAE7962 with the path of the bad value)

- Layer and section names unique; every `stems`/`notes` key names a layer; every `next` and
  `start` names a section.
- A layer has stems in a section or notes, never both in the same section; a layer may have stems
  in one section and notes in another.
- Notes: `beat` in `[0, bars × beatsPerBar)`, sorted; `length` > 0; `note` 0..127; `velocity`
  0..1; `nudgeMs` −50..50; at most `MUSIC_MAX_NOTES_PER_SECTION` (8192, TUNED) notes per section.
- A score with `tempoChanges` has no stems (stems need one tempo).
- Stem references are `audio.*` Asset IDs (`parseSoundRef`); the instrument names are checked at
  play time (TAE9810, logged once per name; those notes are skipped).

### 3.3 Standard layers

The sequencer emits the six layers of [audio-style.md](../art-style/audio-style.md#adaptive-music-layering)
with these default thresholds (a style may change them, §7.1): `base` 0, `rhythm` 0.2, `melody`
0.4, `sparkle` 0.6, `tension` 0.8, `world` null (`DEFAULT_LAYER_THRESHOLDS`). Games may name any
layers in their own scores.

### 3.4 Implementation notes

- Implementation note (A): `MUSIC_MAX_NOTES_PER_SECTION` (8192) is defined twice, in
  `@toyart/audio`'s constants and in procgen's `music_constants.ts`, because procgen cannot import
  `@toyart/audio`.
- Implementation note (Review, §3.1): a score with tempo changes whose section chain returns to
  its start repeats its tempo map on every pass (`LoopingMusicClock`).
- Implementation note (Review, §3.2): layer, section and stem names that are members of
  `Object.prototype` (such as `constructor`) are rejected; lookups use `Object.hasOwn`.

---

## 4. Music Clock, `musicTime` and Beat Events (AUD-07)

### 4.1 The clock (`music_clock.ts`, pure)

```ts
/** Beats ↔ audio-clock seconds for one piece of music. */
export class MusicClock {
  /** `startS`: audio time of beat 0. `tempoChanges` sorted; beat 0 uses `bpm`. */
  constructor(
    startS: number,
    bpm: number,
    beatsPerBar: number,
    tempoChanges?: readonly MusicTempoChange[],
  );
  readonly startS: number;
  readonly beatsPerBar: number;
  /** Tempo at a beat. */
  bpmAt(beat: number): number;
  /** Audio time of a beat (beats ≥ 0; negative beats extrapolate the first tempo). */
  timeOf(beat: number): number;
  /** Beat (fractional) at an audio time. */
  beatAt(timeS: number): number;
  /** The first bar boundary (beat index, a multiple of beatsPerBar) whose time ≥ `timeS`. */
  nextBarBeat(timeS: number): number;
  nextBeat(timeS: number): number;
}
```

- A score's clock starts at the score's start time; beats count over the whole run of the score
  (section changes do not reset it). A plain track with `import.audio.bpm` (M14 §8) also drives
  a clock (beat 0 at the file's start, loops continue the count, using `nextBoundary`'s timeline);
  a track without `bpm` stops the clock.
- `timeOf(beatAt(t))` round-trips within 1 µs over 10 000 beats (test).

### 4.2 The `musicTime` Resource

```ts
/** The music position for gameplay feel, written once per Frame (phase `input`). */
export interface MusicTime {
  playing: boolean;
  bpm: number;
  beatsPerBar: number;
  /** Fractional beats since the music started, at the heard time; 0 when not playing. */
  beat: number;
  /** Bar index (0-based) and beat in bar (0-based integers). */
  bar: number;
  beatInBar: number;
  /** Position inside the current beat, 0..1. */
  beatPhase: number;
  /** Heard Music Section name; null for tracks and when silent. */
  section: string | null;
  /** The current intensity target (0..1). */
  intensity: number;
  /** Audio-clock time this snapshot describes (the heard time), s. */
  timeS: number;
}
/** Resource name. */
export const MUSIC_TIME_RESOURCE = "musicTime";
```

- One object per Game, mutated in place (no allocation). It exists on every Game; headless and
  before the runtime it stays `playing: false`.
- The **heard time** is `contextTime + (performance.now() − performanceTime) / 1000` from
  `getOutputTimestamp()` when it reports a running output, else `currentTime − outputLatency`
  (`baseLatency` when `outputLatency` is missing).

### 4.3 ECS events (registered by the audio Plugin)

```ts
export const MusicBeat = defineEvent("musicBeat", {
  doc: "A beat of the music was heard since the last Frame.",
  fields: {
    beat: field.int(), // beat index since the music started
    bar: field.int(),
    beatInBar: field.int(),
    downbeat: field.bool(), // beatInBar == 0
    atS: field.number(), // audio time of the beat
  },
});
export const MusicSectionChanged = defineEvent("musicSection", {
  doc: "The heard Music Section changed.",
  fields: { section: field.string(), previous: field.string(), bar: field.int() },
});
```

- System `audio.musicTime` (phase `input`, label `audio.musicTime`) updates `musicTime` and emits
  one `musicBeat` per beat whose heard time passed since the last Frame (at most
  `MUSIC_MAX_BEATS_PER_FRAME` 8, TUNED; older ones are dropped and counted), and `musicSection`
  when the heard section changes. Event payloads reuse preallocated objects where core allows; the
  System allocates nothing when no beat passed.

### 4.4 Beat listeners (`beat_dispatcher.ts`)

```ts
export interface MusicBeatEvent {
  readonly beat: number;
  readonly bar: number;
  readonly beatInBar: number;
  readonly downbeat: boolean;
  readonly section: string | null;
  /** Audio time of the beat, s. */
  readonly atS: number;
  /** How late the call is against the heard time of the beat, ms (≥ 0 when late). */
  readonly lateMs: number;
}
export interface MusicSectionEvent {
  readonly section: string;
  readonly previous: string | null;
  readonly bar: number;
  readonly atS: number;
}
export interface MusicClockApi {
  readonly running: boolean;
  readonly bpm: number;
  readonly beatsPerBar: number;
  /** Fractional beat at the heard time (NaN when not running). */
  readonly beat: number;
  /** Audio time of a beat of the current music (NaN when not running). */
  timeOfBeat(beat: number): number;
  onBeat(listener: (event: MusicBeatEvent) => void): () => void;
  onSection(listener: (event: MusicSectionEvent) => void): () => void;
}
```

- While listeners exist and the clock runs, one `setTimeout` is armed for the next beat at
  `performanceTime(beat) − performance.now() − BEAT_TIMER_LEAD_MS` (1 ms, TUNED), where
  `performanceTime(beat)` maps the beat's audio time through a fresh `getOutputTimestamp()`. When
  it fires early by more than 0.5 ms it re-arms for the remainder; it never busy-waits. Every beat
  is delivered once, in order; beats missed during a stall are delivered at once with their
  `lateMs`. One listener throwing is logged and does not stop the others.
- The event object is reused between calls; listeners copy what they keep.
- Timers are cleared while the clock is not running (stopped, suspended, hidden).

### 4.5 Implementation notes

- Implementation note (B1): the runtime handle gains `readMusicTime(target)` (writes the snapshot in
  place), `nextMusicBeatAfter(afterS, out)` (writes the next beat into a reused `TimelineBeat`) and
  `musicHeardTime()` for the engine's `audio.musicTime` System; the contract names no handle API for
  it.
- Implementation note (B1): `writeMusicTime(target, clock, section, input)` takes the heard time and
  the intensity in a reused `MusicTimeInput` record instead of number arguments, because fractional
  arguments to a call V8 does not inline allocate in the PERF-05 gate.
- Implementation note (B1): the PERF-05 gate covers `clock.running`, `readMusicTime`, the next-beat
  lookup, a scheduler pass with nothing due and `LayerPlan.apply`, each separately; it does not gate
  the `clock.beat` getter, whose fresh fractional return value boxes in a caller that does not
  inline it (the engine reads the beat through `readMusicTime`).
- Implementation note (B1): in `MusicClock` a tempo change at beat 0 or earlier replaces the base
  bpm instead of adding a segment.
- Implementation note (Review, §4.2): the heard time samples `getOutputTimestamp` at most every
  250 ms, ignores a timestamp from a context that is not running or one older than 100 ms, and is
  never later than `currentTime`, so a suspended tab does not run the beats ahead. The
  `audio.musicTime` System starts over when the heard time jumps back by more than a beat.
- Implementation note (Review, §4.4): the runtime handle also gains `nextMusicBeat(out)`, which
  reads "after" from `out.atS` and leaves `out` unchanged when there is no beat; per-Frame paths
  pass the heard time in fields because fractional arguments and return values box at calls V8
  does not inline. A second PERF-05 gate (`music_advancing_alloc_test.ts`, its own isolate) covers
  the clock advancing.

---

## 5. Adaptive layers and sections (AUD-06)

### 5.1 Bar boundaries (`bar_math.ts`, pure)

`nextSwitchBar(clock, nowS)` is the first bar boundary whose time ≥ `nowS + MUSIC_SWITCH_MARGIN_S`
(0.05 s, TUNED). Every layer change and section switch happens on such a boundary.

### 5.2 Layer plan (`layer_plan.ts`, pure)

```ts
export interface LayerState {
  readonly name: string;
  /** On at the heard time. */
  readonly active: boolean;
  /** Override from setLayer: true/false, or null (follows intensity). */
  readonly override: boolean | null;
  /** Bar from which the current on/off state holds. */
  readonly sinceBar: number;
}
/** Decides each layer's state for the boundary at `bar` from the intensity, overrides and hold. */
export function planLayers(
  layers: readonly MusicLayerSpec[],
  previous: readonly LayerState[],
  intensity: number,
  overrides: ReadonlyMap<string, boolean>,
  bar: number,
): LayerState[];
```

- A layer is wanted on when its override says so, else when `threshold !== null && intensity ≥
  threshold`. A layer that turned on stays on at least `LAYER_HOLD_BARS` (2, TUNED) bars;
  overrides ignore the hold.
- The conductor evaluates the plan once per bar boundary, `MUSIC_SWITCH_MARGIN_S` before it; an
  intensity or override change between boundaries takes effect at the next one. Nothing changes
  a layer's gain between boundaries.
- Fades: equal-power curves (`setValueCurveAtTime`, two preallocated 64-point curves as M14 §8)
  starting on the boundary: in over `LAYER_FADE_IN_BARS` (2), out over `LAYER_FADE_OUT_BARS` (1),
  both TUNED, in seconds through the clock. The score's first boundary starts its active layers at
  full gain.

### 5.3 Sections

- `setSection(name)` schedules the switch at `nextSwitchBar`; a later request before that boundary
  replaces it; requesting the section already heard (and none pending) is a no-op. Unknown name →
  TAE9810 (error).
- At a section's end the score continues with `next` (default the same section); `next: null`
  ends the score after the section (the clock stops; `musicTime.playing` turns false).
- On a switch, notes of the old section scheduled at or after the boundary are cancelled
  (`stop(0)` on sources not yet started); stems of the old section stop at the boundary with a
  `STEM_CUT_FADE_S` (0.02 s, TUNED) fade; the new section's stems and notes start on it. Layers keep
  their state across the switch.

### 5.4 Stems (`stem_player.ts`)

- Each section's stems loop from the section start with loop length = the section's bars in
  seconds (`loopStart` 0, `loopEnd` = section length), all through their layer's gain node, so
  they stay locked to each other and to the clock. A stem shorter than its section by more than
  10 ms logs TAE9812 (warn) and is padded with silence.
- Stems are decoded before the score starts (`prepare`, §9.2). Stems of inactive layers still run
  (muted), so a layer that turns on is in phase.

### 5.5 Same behaviour for stems and notes

The layer plan, the boundaries and the fades are computed once per score and drive one gain node
per layer, whatever the layer's content. A test runs the same intensity script on a stems score and
a notes score with equal tempo and layers and compares the recorded gain timelines (§14.1).

### 5.6 Implementation notes

- Implementation note (B1): a layer fade that interrupts a running fade (an override mid-fade)
  cancels and holds the running one and starts 1 ms later, so the two Web Audio value curves never
  overlap.

---

## 6. Notes: Toy Instruments, the note bank and the scheduler (AUD-09, PROC-14)

### 6.1 Toy Instruments (types in `music_types.ts`, data in `toy_instruments.ts`)

```ts
export type DrumPiece =
  | "kick"
  | "snare"
  | "shaker"
  | "tomLow"
  | "tomHigh"
  | "woodblock"
  | "clap"
  | "triangle";

/** A pitched Toy Instrument: an SFX Preset rendered at pitch zones around a base note. */
export interface PitchedToyInstrument {
  readonly kind: "pitched";
  /** camelCase, unique among instruments. */
  readonly name: string;
  readonly doc: string;
  /** The preset's pitch is `baseNote`; zones render with `pitchScale` 0.25..4 (±24 semitones). */
  readonly preset: SfxPreset;
  readonly baseNote: number;
  /** Playable notes; notes outside fold by octaves into the range. Within baseNote ± 24. */
  readonly range: readonly [number, number];
  /** True for held instruments (kazoo, flute, pad): the note ends at its length with a release. */
  readonly sustain: boolean;
  /** Release fade at the note end, ms (sustain instruments; default 80). */
  readonly releaseMs?: number;
  readonly gainDb?: number;
}
/** A drum kit: one SFX Preset per piece, played by General MIDI percussion key. */
export interface DrumToyInstrument {
  readonly kind: "drums";
  readonly name: string;
  readonly doc: string;
  readonly pieces: Readonly<Record<DrumPiece, SfxPreset>>;
  readonly gainDb?: number;
}
export type ToyInstrument = PitchedToyInstrument | DrumToyInstrument;
```

Shipped `TOY_INSTRUMENTS` (audio-style.md instrumentation; numbers are A's to tune by ear, the
voice types are binding):

| Name           | Voice                                                           | Base, range    | Sustain |
| -------------- | --------------------------------------------------------------- | -------------- | ------- |
| `musicBox`     | `fm` (ratio 3.5–7, fast decay)                                  | C6 (84), 72–96 | no      |
| `xylophone`    | `modal` (1, 3.93, 9.0), short decay                             | C5 (72), 60–96 | no      |
| `marimba`      | `modal` (1, 4, 9.9), longer decay                               | C4 (60), 45–84 | no      |
| `glockenspiel` | `fm` or `modal` (1, 2.76, 5.4), bright                          | C6 (84), 72–96 | no      |
| `toyPiano`     | `modal` (1, 6.27, 17.55), metallic tine                         | C5 (72), 55–91 | no      |
| `kazoo`        | `kazoo` (formant ~1.1 kHz)                                      | C4 (60), 48–79 | yes     |
| `flute`        | sine + band-passed `pinkNoise` breath                           | C5 (72), 60–96 | yes     |
| `pluck`        | `pluck` (Karplus-Strong), ukulele and pizzicato                 | C4 (60), 40–76 | no      |
| `bass`         | `pluck` + sine sub one octave down                              | C3 (48), 28–60 | no      |
| `pad`          | two detuned `saw` layers, low-pass 1.5–3 kHz, attack 200–600 ms | C4 (60), 36–84 | yes     |
| `feltDrums`    | drums: kick, snare, shaker, two toms, woodblock, clap, triangle | —              | —       |

Pitched presets render at most `SFX_MAX_DURATION_MS` (2000 ms): sustain instruments use that
length, so a held note is at most 2 s; the scheduler shortens longer notes to it.

`validateToyInstrument` (TAE7961): name, kind, a valid preset (TAE7950 rules), `baseNote` and
`range` within 0..127 and `range` within `baseNote ± 24`, `releaseMs` 0..1000, `gainDb` −60..12;
drum kits name all eight pieces.

### 6.2 The `pluck` wave (`@toyart/procgen/sfx`)

`SfxWave` gains `"pluck"`: a Karplus-Strong string excited by a seeded white-noise burst (from the
layer's noise seed), a one-pole averaging loop filter and an all-pass fractional delay, so the
pitch is within 5 cents of `startHz` from 55 Hz to 2 kHz at 48 kHz (test). The layer's envelope
shapes it as for any wave; `slideTo`, `slideVia` and vibrato are rejected on `pluck` (TAE7950).
The 16 shipped SFX Preset hashes stay unchanged, and the worklet bundle is regenerated.

### 6.3 The note bank (`note_bank.ts`)

- A **pitch zone** is every `NOTE_ZONE_SEMITONES` (3, TUNED) semitones from the instrument's
  range low; a note plays the nearest zone's buffer with `playbackRate = 2^((note − zone)/12)`
  (|offset| ≤ 1.5 semitones). Drum pieces have one buffer each.
- A zone renders the instrument preset with the variation `{ pitchScale: 2^((zone − baseNote)/12) }`
  and seed `deriveSeed(0, "note", instrument, zone)`, at `NOTE_SAMPLE_RATE` (24 000, TUNED), through
  the M14 `SfxRenderer` (offline worklet, else the main-thread fallback at one render per Frame).
- `prepare(score)` collects the zones its notes need (after octave folding) and renders the
  missing ones; it resolves when all are ready. Unknown instruments log TAE9810 once and their
  notes are skipped.
- Cache: buffers stay while a score that uses them is current or the previous one;
  `MUSIC_BANK_MAX_BUFFERS` (384, TUNED) evicts least-recently-used zones of other scores.

### 6.4 Note slots (`note_slots.ts`) and the scheduler (`note_scheduler.ts`)

- `MUSIC_NOTE_SLOTS` (32) slots, `MUSIC_NOTE_SLOTS_LOW` (16) on Quality `low` (TUNED): each slot
  owns one `GainNode` (velocity and release) connected to its layer's gain at use. A note takes a
  free slot or steals the slot whose note started earliest (a 10 ms fade, M14's steal fade);
  stolen notes are counted.
- Velocity → gain: `dbToGain(−24 × (1 − velocity))` (TUNED curve in one function). Instrument
  `gainDb` and layer `gainDb` add.
- The scheduler pass runs from the audio Plugin's frame System and from a `setInterval` of
  `MUSIC_SCHEDULER_INTERVAL_MS` (25, TUNED) while a score plays and the context runs. Each pass
  schedules, per layer that is on or fading out, every note and stem start whose time is
  `< currentTime + MUSIC_LOOKAHEAD_S` (0.3, TUNED). A note's time is
  `clock.timeOf(sectionStartBeat + note.beat) + nudgeMs / 1000`.
- A note whose time is already past when scheduled is started at once and counted as `late`;
  with a 0.3 s lookahead and 25 ms passes, a 100 ms stall produces no late note.
- Notes of a layer that is off (and not fading out) are skipped, not scheduled. A layer turning on
  at a boundary schedules its notes from that boundary.
- Sustain instruments stop at `min(length, 2 s)` with `releaseMs`; other instruments ring out.

### 6.5 Implementation notes

- Implementation note (B1): a note slot stolen across layers is reconnected to its new layer, so the
  old note is cut at once rather than faded over the 10 ms steal fade.
- Implementation note (B1): the runtime's note renderer is its own `SfxRenderer`, created lazily on
  the first Pitch Zone render, separate from the sound sources' renderer (sharing one would have
  changed `src/sources`).
- Implementation note (Integration): the note bank reads instruments through
  `MusicLibrary.instrument`, Game instruments first, then `TOY_INSTRUMENTS` of the lazily loaded
  `@toyart/procgen/music`; `music_integration_test.ts` checks that a shipped style's Pitch Zones
  render only shipped presets, at 24 kHz.
- Implementation note (Review, §6.3): each note has its own pooled gain, so a steal fades only the
  stolen note, across layers too (this supersedes the first B1 note above), and `cancelFrom` and
  `stop` also stop notes that have not started yet. A note more than `MUSIC_LOOKAHEAD_S` late
  counts as missed and is not started, so a stall does not play a burst of overdue notes.
- Implementation note (Review, §5.4): a stem added after its start time starts now at the
  matching loop offset, stems stop where their section ends when another section or the score
  end follows, and `StemBank` drops the stems of disposed clips and of scores no longer playing.

---

## 7. The procedural sequencer and Music Styles (PROC-14)

### 7.1 Types (`music_types.ts`)

```ts
export type NoteName =
  | "C"
  | "C#"
  | "Db"
  | "D"
  | "D#"
  | "Eb"
  | "E"
  | "F"
  | "F#"
  | "Gb"
  | "G"
  | "G#"
  | "Ab"
  | "A"
  | "A#"
  | "Bb"
  | "B";
export type ScaleName =
  | "major"
  | "majorPentatonic"
  | "lydian"
  | "mixolydian"
  | "dorian"
  | "naturalMinor"
  | "harmonicMinor"
  | "phrygianDominant";
/** The six standard Music Layers (§3.3). */
export type MusicLayerName = "base" | "rhythm" | "melody" | "sparkle" | "tension" | "world";

/** One layer's instruments and threshold in a style. */
export interface StyleLayer {
  /**
   * Instruments by role: base [pad, bass], rhythm [drums, chops], melody [lead],
   * sparkle [countermelody], tension [ostinato], world [alternate lead].
   */
  readonly instruments: readonly string[];
  /** Default from DEFAULT_LAYER_THRESHOLDS. */
  readonly threshold?: number | null;
  readonly gainDb?: number;
  /** 0..1 note density of the layer's patterns (default 0.6). */
  readonly density?: number;
}

/** Style rules of the sequencer (audio-style.md "Tempo, key and scale by mood"). */
export interface MusicStyle {
  /** kebab-case style id, the Audio Feel `musicStyle` value. */
  readonly name: string;
  readonly doc: string;
  /** Tempo range, 40..220. */
  readonly bpm: readonly [number, number];
  readonly beatsPerBar: 3 | 4;
  /** Share of the first 8th of each beat, 0.5 (straight) .. 0.66 (triplet). */
  readonly swing: number;
  readonly humanize: { readonly timingMs: number; readonly velocity: number };
  readonly keys: readonly NoteName[];
  readonly scales: readonly ScaleName[];
  /** Roman-numeral progressions, one chord per bar, 4 chords each (I, ii, iii, IV, V, vi, vii°, bVII, V7, IVmaj7, …). */
  readonly progressions: readonly (readonly string[])[];
  /** Section names in order (A, A2, B, A); repeated names reuse the same section. */
  readonly form: readonly string[];
  readonly sectionBars: 8 | 16;
  readonly layers: Readonly<Partial<Record<MusicLayerName, StyleLayer>>>;
  readonly melody: {
    /** Interval shares; sum 1 (stepwise 0.7, thirds 0.25, leaps 0.05). */
    readonly stepwise: number;
    readonly thirds: number;
    readonly leaps: number;
    /** Lead range, semitones (≤ 17: an octave plus a fourth). */
    readonly rangeSemitones: number;
    /** Lowest and highest lead note (MIDI). */
    readonly low: number;
    readonly high: number;
    /** Chance of a syncopation on the "and" of 2 or 4 per bar, 0..1. */
    readonly syncopation: number;
  };
}

/** A generated song: a playable score plus what the sequencer chose. */
export interface MusicSong extends MusicScore {
  readonly style: string;
  readonly seed: number;
  readonly key: NoteName;
  readonly scale: ScaleName;
  /** Chord symbols per bar, per section name. */
  readonly chords: Readonly<Record<string, readonly string[]>>;
  /** The motif as scale degrees and beat offsets. */
  readonly motif: readonly {
    readonly degree: number;
    readonly beat: number;
    readonly length: number;
  }[];
}

/** Overrides for generateSong (a new area keeps the groove of the old one). */
export interface SongOverrides {
  readonly bpm?: number;
  readonly key?: NoteName;
  readonly scale?: ScaleName;
}
```

### 7.2 API (`@toyart/procgen/music`)

```ts
/** Generates a song; pure and deterministic (Invariant 3). Validates the style (TAE7960). */
export function generateSong(style: MusicStyle, seed: number, overrides?: SongOverrides): MusicSong;
/** FNV-1a over the canonical note list (section, layer, beat, length, note, velocity, instrument, nudge). */
export function hashSongNotes(score: MusicScore): string;
/** The seed of a Game World area: deriveSeed(worldSeed, "musicArea", area). */
export function musicAreaSeed(worldSeed: number, area: string): number;
export function validateMusicStyle(value: unknown): MusicStyle; // TAE7960
export function validateToyInstrument(value: unknown): ToyInstrument; // TAE7961
export function validateMusicScore(value: unknown): MusicScore; // TAE7962
export const SHIPPED_MUSIC_STYLES: Readonly<Record<string, MusicStyle>>;
export const TOY_INSTRUMENTS: Readonly<Record<string, ToyInstrument>>;
export const DEFAULT_LAYER_THRESHOLDS: Readonly<Record<MusicLayerName, number | null>>;
export function gmProgramInstrument(program: number): string;
export function gmDrumPiece(key: number): DrumPiece;
// theory: NOTE_NAMES, SCALES, noteNumber(name, octave), scaleNotes(key, scale, low, high), chordOf(roman, key, scale)
```

### 7.3 Generation rules (each one tested over 200 seeds per shipped style)

| Rule      | Contract                                                                                                                                                                                            |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choices   | From the song seed, in this order: bpm (integer in range), key, scale, one progression per section name, the motif. Overrides replace the draw but keep the draw order (so later parts stay stable) |
| Structure | One section per distinct name in `form`, `sectionBars` bars each, built from 4-bar patterns; `next` follows `form` and wraps to its first entry                                                     |
| Harmony   | One chord per bar from the section's progression, repeated every 4 bars; `B` sections draw their own progression                                                                                    |
| Motif     | 4–8 notes over 1–2 bars, as scale degrees; the lead states it in bar 1 of A, varies it (transposed to the chord, rhythm displaced or inverted) in later phrases                                     |
| Melody    | Interval shares within ±0.1 of the style's (stepwise, thirds, leaps); ≤ 5 % leaps beyond a fifth; beats 1 and 3 land on chord tones; lead within `rangeSemitones` and [low, high]                   |
| Rhythm    | Lead on 8ths and quarters; syncopation on the "and" of 2 or 4 by the style's chance; at most one rest bar per 4                                                                                     |
| Ranges    | `base` bass in C2–C3 (36–48); `sparkle` above the lead's highest note of the bar                                                                                                                    |
| Variation | Every 8 bars one of lead rhythm, sparkle pattern, chord voicing or percussion fill mutates (seeded choice)                                                                                          |
| Humanize  | Swing moves off-beat 8ths to the style's share; `nudgeMs` within ±`timingMs`; velocity within ±`velocity` (relative)                                                                                |
| Layers    | All six layers when the style lists them; `world` repeats the melody on the style's world instrument                                                                                                |

### 7.4 Shipped styles (`shipped_styles.ts`)

| Style           | Preset    | BPM     | Scales                 | Swing | Progressions                      | Instruments (base, rhythm, melody, sparkle, tension, world)                       |
| --------------- | --------- | ------- | ---------------------- | ----- | --------------------------------- | --------------------------------------------------------------------------------- |
| `cozy-village`  | Diorama   | 84–100  | major, majorPentatonic | 0.55  | I–V–vi–IV, I–IV–V–IV, I–vi–ii–V   | [pad, bass], [feltDrums, pluck], [marimba], [musicBox], [xylophone], [toyPiano]   |
| `bouncy-meadow` | Storybook | 112–132 | major, mixolydian      | 0.58  | I–IV–V–IV, I–bVII–IV–I, I–V–vi–IV | [pad, bass], [feltDrums, pluck], [xylophone], [glockenspiel], [kazoo], [toyPiano] |

Both: keys C, F, G, D, Bb; form A, A2, B, A; 8-bar sections; humanize 8 ms and 0.1; melody
0.7 / 0.25 / 0.05, range 17, `cozy-village` lead 60–84, `bouncy-meadow` 64–88.

### 7.5 Implementation notes

- Implementation note (A, §7.3 Harmony): a varied section such as `A2` plays the progression of the
  section it varies; every distinct base section name still draws its own progression.
- Implementation note (A, §7.3 Motif): the inverted variation is used only on 7-note scales, and
  displacement by half a bar only when `beatsPerBar` is even.
- Implementation note (A, §7.1): `validateMusicStyle` limits `melody.rangeSemitones` to 12..17 and
  requires `melody.high − melody.low ≥ 12`.
- Implementation note (A, §7.2): `songPartSeed` and the theory helpers `parseChord`, `chordOf`,
  `chordNotes`, `scaleNotes`, `noteHz` and `foldIntoRange` are exported in addition to the listed
  API.
- Implementation note (A, §7.3 Melody): the syncopation share is measured on walk bars only, because
  bars that state a displaced Motif lower it.

---

## 8. MIDI: the `midi` Asset type, the parser and General MIDI (AST-06, AUD-09)

### 8.1 Asset type `midi` (`@toyart/assets`, core `AssetTypeName`)

- Prefix `midi` (Asset IDs `midi.<name>`), extensions `.mid` and `.midi`, copied by the importer
  like `audio` files; a sidecar `*.asset.json` holds the Asset ID (no `import` settings in M15).
- Asset Manifest format v3: the `type` enum gains `midi`; migration v2 → v3 is the identity on
  entries (ADR 0042 rule: a format change bumps the version), with a fixture.
- The importer checks the header (`MThd`, length 6, format 0 or 1, PPQ division, at least one
  `MTrk`) and fails with TAE7115 otherwise (`tools/assets/import_midi.ts`); the full parse happens
  at runtime.

### 8.2 Loader (eager, `src/assets/midi_loader.ts`)

```ts
/** The value of a `midi` Asset: the file's bytes; parsed by the runtime on first play. */
export interface MidiClip {
  readonly id: string;
  readonly bytes: Uint8Array;
}
export function createMidiLoader(): AssetLoader<MidiClip>; // type "midi"
```

### 8.3 Parser (`src/midi/`, lazy, pure)

```ts
export interface MidiNote {
  readonly tick: number;
  readonly durationTicks: number;
  readonly channel: number; // 0..15
  readonly note: number;
  readonly velocity: number; // 1..127
  /** Program (0..127) active on the channel at the note's start. */
  readonly program: number;
}
export interface MidiTempo {
  readonly tick: number;
  readonly bpm: number;
}
export interface MidiSong {
  readonly format: 0 | 1;
  readonly ppq: number;
  readonly tempos: readonly MidiTempo[]; // sorted; a 120 BPM entry at tick 0 when the file has none
  readonly beatsPerBar: number; // first time signature (default 4)
  readonly notes: readonly MidiNote[]; // sorted by tick, then channel, then note
  readonly lengthTicks: number;
}
/** Parses a Standard MIDI File (TAE9811 with the reason and byte offset). */
export function parseMidi(bytes: Uint8Array): MidiSong;
export interface MidiScoreOptions {
  /** Score name; default "midi:<id>" or "midi". */
  readonly name?: string;
  /** Channel (0..15) → Toy Instrument, overriding the GM mapping. */
  readonly instruments?: Readonly<Partial<Record<number, string>>>;
  /** Channel → layer name; default every channel in "base". */
  readonly layers?: Readonly<Partial<Record<number, string>>>;
  /** Default true: the one section loops. */
  readonly loop?: boolean;
}
/** One section "main" of whole bars, tempo map from the file, notes through the GM mapping. */
export function midiToScore(song: MidiSong, options?: MidiScoreOptions): MusicScore;
```

- Supported: formats 0 and 1, PPQ division, running status, note on/off (note on with velocity 0
  is a note off), overlapping notes of one key (first on, first off), program change, tempo
  (`FF 51`), time signature (`FF 58`, first one), end of track; sysex, other meta events,
  controllers, pitch bend and aftertouch are skipped. Format 2, SMPTE division, a truncated chunk
  or event, more than `MIDI_MAX_NOTES` (20 000) notes or a file over 1 MiB fail with TAE9811.
  Notes still on at the end of their track end there.
- Later time signature changes are ignored (logged once at debug); bars use the first one.
- `midiToScore` converts ticks to beats (`tick / ppq`), velocity to 0..1, picks the instrument
  from `instruments[channel]`, else channel 9 (MIDI channel 10) → `feltDrums` with the key as note,
  else `gmProgramInstrument(program)`; layer `base` (threshold 0) unless `layers` says otherwise.

### 8.4 General MIDI mapping (`gm_map.ts`)

`gmProgramInstrument(program)` follows the families below (exceptions listed); a table test pins
all 128 entries.

| Programs (0-based) | Family               | Toy Instrument                                                                                                                                                            |
| ------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–7                | Piano                | `toyPiano`                                                                                                                                                                |
| 8–15               | Chromatic percussion | 8 celesta, 9 glockenspiel, 11 vibraphone, 14 bells → `glockenspiel`; 10 music box → `musicBox`; 12 marimba → `marimba`; 13 xylophone → `xylophone`; 15 dulcimer → `pluck` |
| 16–23              | Organ                | `pad`; 21–23 (accordion, harmonica, bandoneon) → `kazoo`                                                                                                                  |
| 24–31              | Guitar               | `pluck`                                                                                                                                                                   |
| 32–39              | Bass                 | `bass`                                                                                                                                                                    |
| 40–47              | Strings              | `pad`; 45 pizzicato, 46 harp → `pluck`; 47 timpani → `marimba`                                                                                                            |
| 48–55              | Ensemble             | `pad`; 55 orchestra hit → `xylophone`                                                                                                                                     |
| 56–63              | Brass                | `kazoo`                                                                                                                                                                   |
| 64–71              | Reed                 | `kazoo`; 68 oboe, 71 clarinet → `flute`                                                                                                                                   |
| 72–79              | Pipe                 | `flute`                                                                                                                                                                   |
| 80–87              | Synth lead           | `kazoo`; 80 square, 82 calliope, 83 chiff → `flute`                                                                                                                       |
| 88–95              | Synth pad            | `pad`                                                                                                                                                                     |
| 96–103             | Synth effects        | `pad`; 98 crystal → `glockenspiel`                                                                                                                                        |
| 104–111            | Ethnic               | `pluck`; 108 kalimba → `musicBox`; 109 bagpipe, 111 shanai → `kazoo`; 110 fiddle → `pad`                                                                                  |
| 112–119            | Percussive           | 112 tinkle bell → `musicBox`; 113 agogo, 115 woodblock → `xylophone`; 114 steel drums → `marimba`; 116–119 → `marimba`                                                    |
| 120–127            | Sound effects        | `glockenspiel`                                                                                                                                                            |

`gmDrumPiece(key)`: 35, 36 → `kick`; 38, 40 → `snare`; 37, 39 → `clap`; 42, 44, 46, 54, 69, 70 →
`shaker`; 41, 43, 45, 47 → `tomLow`; 48, 50 → `tomHigh`; 76, 77, 75 → `woodblock`; 49, 51, 52, 53,
55, 57, 59, 80, 81 → `triangle`; any other key → `shaker`. Table test over 27–87.

### 8.5 Implementation notes

- Implementation note (B2): `parseMidi` takes an optional second argument `{ source?, log? }`:
  `source` names the file in TAE9811 (default "MIDI file"; the runtime passes the Asset ID) and
  `log` receives the debug note about ignored later time signatures.
- Implementation note (B2): `MidiSong.beatsPerBar` counts quarter notes per bar (numerator × 4 /
  2^denominator, rounded, kept within 1..12), because `midiToScore` counts beats as `tick / ppq`;
  3/4 and 6/8 both give 3.
- Implementation note (B2): a file longer than one Music Section allows (256 bars or 8192 notes)
  continues in sections `main2`, `main3`, ... chained by `next`, since `MIDI_MAX_NOTES` (20 000)
  exceeds the per-section cap of §3.2; normal files still give one `main`.
- Implementation note (B2): `midiToScore` clamps tempos into the score range 20..300 BPM and gives
  zero-length notes a length of one tick, so the score passes §3.2.
- Implementation note (C): `packages/core` (`string_formats.ts`, `json_schema.ts`) and the TAE7002
  text lacked the `midi` prefix after the seeds; all now include it, which changed the generated
  JSON Schemas.
- Implementation note (C): besides the listed header checks, the importer rejects a header declaring
  zero tracks, a division of 0, a truncated chunk and files over 1 MiB, all with TAE7115.
- Implementation note (C): `IMPORTER_VERSION` stays 3 because no import output changes; only the
  manifest `formatVersion` moves to 3. The v2 fixture is
  `packages/assets/testdata/asset-manifest-v2.assets.manifest.json`.
- Implementation note (C): moving the manifest to format v3 needed one-line `formatVersion: 2` → `3`
  edits in manifest literals outside `packages/assets` and `tools/assets` (engine, render, world and
  ui test support), as M14 did for v1 → v2; the integration did the same in `tools/schemas_test.ts`.
- Implementation note (Integration): the engine registers `createMidiLoader()` next to the `audio`
  loader (`registerAudioLoaders` in `packages/engine/src/audio/audio_wiring.ts`, renamed from
  `registerAudioLoader`); a Game's own `midi` loader wins (TAE7006 is swallowed as for `audio`).
- Implementation note (Integration): the C# server's Asset ID pattern (`DocumentIds.AssetIdPattern`)
  gains the `midi` prefix, which `DocumentIdsTests` requires to mirror the TypeScript pattern.

---

## 9. The music API (`game.audio.music`)

### 9.1 Additions to `MusicApi` (`packages/audio/src/audio_api.ts`, seeded)

```ts
export interface MusicScoreOptions {
  /** Crossfade from the current music, s (default 1.5). */
  readonly fadeS?: number;
  /** Start on the current music's next beat or bar (default "bar"), or now. */
  readonly sync?: "now" | "beat" | "bar";
  readonly volumeDb?: number;
  /** First section (default the score's `start`). */
  readonly section?: string;
  /** Sets `intensity` when the score starts. */
  readonly intensity?: number;
}
export interface MusicStyleOptions extends MusicScoreOptions {
  /** Song seed; default musicAreaSeed(worldSeed, area). */
  readonly seed?: number;
  /** Area name for the seed (default "default"). */
  readonly area?: string;
  /** Default 0. */
  readonly worldSeed?: number;
}
export interface MidiPlayOptions extends MusicScoreOptions, MidiScoreOptions {}
export interface MusicLayerInfo {
  readonly name: string;
  readonly active: boolean;
  readonly override: boolean | null;
  readonly threshold: number | null;
}
export interface MusicApi {
  // M14: play(track), stop(), track, playing, positionS (unchanged)
  /** Plays a Music Score (a score object or a defined score's name). */
  playScore(score: MusicScore | string, options?: MusicScoreOptions): void;
  /** Generates and plays a song of a Music Style; default the active Audio Feel's `musicStyle`. */
  playStyle(style?: string, options?: MusicStyleOptions): void;
  /** Plays a `midi.*` Asset or MIDI file bytes through the Toy Instruments. */
  playMidi(midi: string | Uint8Array, options?: MidiPlayOptions): void;
  /** Renders notes and decodes stems ahead of a play; resolves when ready (or at once when unavailable). */
  prepare(
    music: MusicScore | string | { readonly style: string; readonly options?: MusicStyleOptions },
  ): Promise<void>;
  defineScore(score: MusicScore): void; // TAE7962
  defineStyle(style: MusicStyle): void; // TAE7960; replaces a Game style of the same name
  defineInstrument(instrument: ToyInstrument): void; // TAE7961
  /** Intensity target 0..1 (clamped); layer changes on the next bar boundary. */
  intensity: number;
  /** Switches section on the next bar boundary (TAE9810 when unknown). */
  setSection(name: string): void;
  /** Heard section of the current score; null for tracks and when silent. */
  readonly section: string | null;
  /** Forces a layer on or off from the next boundary; null returns it to intensity. */
  setLayer(name: string, on: boolean | null): void;
  /** Layers of the current score (empty for tracks). */
  layers(): readonly MusicLayerInfo[];
  /** Name of the current score; null for tracks and when silent. */
  readonly score: string | null;
  readonly clock: MusicClockApi;
}
```

### 9.2 Behaviour

- **One music source at a time.** A track (M14) or a score. Starting either crossfades from the
  other with `fadeS` from `sync`'s boundary of the current music (equal-power, M14 curves);
  `stop()` fades whatever plays. `playing` is true for either; `track` stays null for scores;
  `positionS` is seconds since the score started.
- **Preparation.** `playScore`, `playStyle` and `playMidi` prepare first (notes rendered, stems
  decoded, MIDI parsed) and start at the next `sync` boundary after they are ready (`now` +
  `MUSIC_START_DELAY_S` 0.1 s, TUNED, when nothing plays). A newer request replaces one still
  preparing. Playing the score already current (same name) is a no-op.
- **Styles.** `playStyle(style)` looks the style up in Game styles, then `SHIPPED_MUSIC_STYLES`
  (unknown → TAE9810 warn, nothing changes). When the requested style equals the current song's
  style, the new song gets the current `bpm`, `key` and `scale` as overrides and switches at the
  next bar with no crossfade (`sync: "bar"`, `fadeS: 0`): the motif varies, the groove continues,
  and the clock keeps counting.
- **MIDI.** A `midi.*` Asset ID (anything else that is a string → TAE9813) is loaded through the
  Asset registry, parsed once per Asset (cached) and converted with `midiToScore`; bytes are
  parsed on each call (name `"midi"` unless given).
- **Before the runtime / before the unlock.** The facade keeps the latest music request,
  `intensity`, overrides, defined scores, styles and instruments, and clock listeners, and hands
  them to the runtime; a score requested before the unlock prepares (offline rendering needs no
  gesture) and starts at the unlock. Unavailable (headless): every call is a no-op, `prepare`
  resolves, `clock.running` is false.
- **Quality.** `setQuality("low")` sets 16 note slots; others 32.
- **Stats.** `AudioStats.music`:

```ts
export interface MusicStats {
  readonly source: "none" | "track" | "score";
  readonly score: string | null;
  readonly section: string | null;
  readonly intensity: number;
  readonly notes: number; // sounding notes
  readonly scheduled: number; // notes scheduled in total
  readonly late: number;
  readonly missed: number; // notes skipped: unknown instrument or zone not ready
  readonly stolen: number;
  readonly bankBuffers: number;
}
```

### 9.3 `MusicPlayer` handover

The M14 `MusicPlayer` keeps tracks; a new `Conductor` plays scores; the runtime's `music` object
(`RuntimeMusic`) routes the API to them and owns the handover. Both feed the `music` Bus through a
source gain each so a crossfade between a track and a score is two curves. The Music Clock follows
whichever is current.

### 9.4 Implementation notes

- Implementation note (B1): Game styles, instruments and scores defined before
  `@toyart/procgen/music` loads are kept and validated when it arrives; invalid ones are logged and
  dropped, so TAE7960–7962 are then reported asynchronously instead of thrown.
- Implementation note (Integration): music request failures (a style that does not validate, a MIDI
  file that does not parse, a failing Music Zone call) log the `ToyArtError` itself
  (`src/log_caught.ts`) instead of its message, so the TAE code reaches `captureLogs` and the dev
  overlay.
- Implementation note (Integration): B1 tested `playMidi` only with injected parsers and B2 tested
  Music Zones with a fake target; `src/music/music_integration_test.ts` now plays a shipped style
  through the real sequencer and conductor, a `midi` Asset end to end through the `midi` loader,
  `parseMidi`, `midiToScore` and the GM mapping, and a Music Zone through the real sound sources.
- Implementation note (Review, §9.2): `stop()` fades every run, including runs already fading
  out. Byte MIDI scores are named `midi:<hash>` so two files never share a cached score; MIDI
  scores are validated, and TAE9811 is thrown for more than 256 bars, 32 sections or 8192 notes
  in one bar. Redefining a Toy Instrument re-prepares the current score when it uses it.

---

## 10. Music Zones

```ts
export const MusicZone = defineComponent("musicZone", {
  doc:
    "An area with its own music: a style area, a MIDI tune, a track or a score, and an intensity.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({ default: { x: 20, y: 8, z: 20 }, unit: "m" }),
    kind: field.enum(["style", "midi", "track", "score", "silence"], { default: "style" }),
    /** Style id (empty = the Audio Feel's), `midi.*` or `audio.*` Asset ID, or score name. */
    music: field.string({ maxLength: 128 }),
    /** Area name for the style seed (motif varies per area). */
    area: field.string({ maxLength: 64 }),
    /** Intensity to set on entering, 0..1; −1 keeps the current one. */
    intensity: field.number({ default: -1, min: -1, max: 1 }),
    priority: field.int({ default: 0, min: -100, max: 100 }),
  },
});
```

- Authored, persisted, not visual, version 1. Evaluated each Frame after the Listener pose
  (`zones/music_zones.ts`, through `SoundSources.updateZones`): the zone containing the Listener
  (box or sphere test of M14's `zone_eval`, with `MUSIC_ZONE_HYSTERESIS_M` 0.5 m TUNED on exit)
  with the highest priority (then the lowest Entity id) is the current zone.
- When the current zone changes to a zone, its music plays (`style`: `playStyle(music || feel,
  { area, worldSeed: 0 })`; `midi`: `playMidi`; `track`: `play`; `score`: `playScore`;
  `silence`: `stop()`) and its `intensity` applies if ≥ 0. When the Listener leaves every zone,
  the music the Game requested last through the API resumes (or stops when there was none).
- Calls through the API while inside a zone take effect at once; the zone acts again only when
  the current zone changes ("last change wins").
- Zones evaluate nothing and allocate nothing while no `musicZone` exists.

### 10.1 Implementation notes

- Implementation note (B2): `priority` uses `field.integer` (core has no `field.int`); the `music`
  field's doc avoids the word "Asset", because the field also holds style ids and score names and
  the asset-field scan would otherwise demand a `field.assetId`.

---

## 11. Engine wiring: options, Systems, Quality, automation, console

### 11.1 Options

```ts
// AudioOptions (M14 §16.1) gains:
readonly musicStyles?: readonly MusicStyle[];
readonly musicInstruments?: readonly ToyInstrument[];
readonly musicScores?: readonly MusicScore[];
// defineProject gains musicStyles, musicInstruments, musicScores (appended after GameOptions'),
```

A Game style or instrument with a shipped name replaces it for that Game (unlike SFX Presets,
music data has no shared cache to protect); the replacement is logged at debug.

### 11.2 Systems and Resources

- Plugin `audio` registers the `musicTime` Resource, the `musicBeat` and `musicSection` events
  and the System `audio.musicTime` (phase `input`, browser and headless; headless it only keeps
  `playing: false`). `hello_level_test.ts`'s headless System table gains `audio.musicTime`;
  `builtin_flags_test.ts` gains `musicZone` (authored, persisted, not visual).
- The scheduler pass runs inside the existing `audio.frame` System and from its timer (§6.4).
- `audio_quality_glue.ts` passes Quality to the runtime as before; the runtime sets note slots.
- `game.audio.music.playStyle()` with no style uses the resolved Audio Feel's `musicStyle`.

### 11.3 Automation (`window.__toyart.audio.music`, dev and e2e builds)

```ts
interface MusicAutomation {
  state(): {
    source: "none" | "track" | "score";
    score: string | null;
    section: string | null;
    intensity: number;
    bpm: number;
    beatsPerBar: number;
    beat: number;
    layers: readonly MusicLayerInfo[];
  };
  stats(): MusicStats;
  /** Last 128 scheduled notes: instrument, note, velocity, layer, timeS. */
  recentNotes(): readonly {
    instrument: string;
    note: number;
    velocity: number;
    layer: string;
    timeS: number;
  }[];
  /** Last 64 layer changes and section switches: kind, name, on, atS, bar, and the clock's bar time. */
  changes(): readonly {
    kind: "layer" | "section";
    name: string;
    on: boolean;
    atS: number;
    bar: number;
    barTimeS: number;
  }[];
  /** Starts recording onBeat calls: for each, the beat, firedPerfMs and expectedPerfMs (fresh output timestamp). */
  startBeatLog(): void;
  stopBeatLog(): readonly {
    beat: number;
    atS: number;
    firedPerfMs: number;
    expectedPerfMs: number;
  }[];
  /** Blocks the main thread for `ms` (stall test). */
  stall(ms: number): void;
  playStyle(style: string, options?: MusicStyleOptions): void;
  playMidi(id: string, options?: MidiPlayOptions): void;
  playScore(name: string, options?: MusicScoreOptions): void;
  setIntensity(value: number): void;
  setSection(name: string): void;
  /** Resolves when the current request has started (or rejects after 20 s). */
  started(): Promise<void>;
}
```

The facade-side ring buffers are created by the lazy entry on first use (M14 §2.5 pattern).

### 11.4 Console (`music_console.ts`)

`music.style <id> [area]`, `music.intensity <0..1>`, `music.section <name>`,
`music.layer <name> <on|off|auto>`, `music.midi <midi.id>`, `music.stop`, `music.stats`.

### 11.5 Implementation notes

- Implementation note (Integration): `ResolvedAudioFeel` gains an optional `musicStyle`, which the
  runtime reads for `playStyle()` with no style (B1 had read it structurally); the engine's Audio
  Feel glue now also forwards a feel whose only change is `musicStyle`.
- Implementation note (Integration): `builtin_flags_test.ts` gains `musicZone` (authored, persisted,
  not visual), and `packages/audio/src/zones/music_zones_alloc_test.ts` joins `test:alloc` as its
  own file next to `music_alloc_test.ts`.
- Implementation note (Integration): the rest of §11 (the `musicTime` Resource, the
  `musicBeat`/`musicSection` events and the `audio.musicTime` System over the handle methods of
  §4.5, the options, automation and console) is left to stream D.
- Implementation note (D1, §11.2): the `musicTime` Resource, the two events and the System live in
  `packages/audio/src/music/music_time_system.ts` and are registered by the audio Plugin (so the
  System is named `audio.musicTime`), not in an engine `music_time_glue.ts`; §2.4's
  `music_wiring.ts` and `music_time_glue.ts` were not needed, as the options join lives in
  `resolveGameAudioOptions` and the `midi` loader in `registerAudioLoaders`.
- Implementation note (D1, §4.3): core's event bus keeps payloads by reference, so `musicBeat` and
  `musicSection` payloads are fresh objects per emitted event (no allocation when nothing was
  heard); beats are the ones whose time lies in (last Frame's heard time, this Frame's], the newest
  `MUSIC_MAX_BEATS_PER_FRAME` are kept and the dropped count is `MusicTimeEmitter.dropped`;
  `musicSection.previous` is `""` when the music has just started, and a stop emits nothing.
- Implementation note (D1, §11.3): the facade gains `onMusicRecord({ note, change })`, forwarding
  the runtime's `onMusicNote` and `onMusicChange`, for `recentNotes()` and `changes()`; the rings
  and the beat log (`music_records.ts`) come with the lazy audio entry, which also re-exports
  `musicAreaSeed` so `started()` can name the score a `playStyle` request plays
  (`style:<style>#<seed>`, `midi:<id>` or the score name) and resolve when that score is current
  and the clock runs.
- Implementation note (D1, §11.3): `startBeatLog()` throws until the runtime exists; each entry's
  `expectedPerfMs` is `performanceTime + (atS − contextTime) × 1000` from a fresh
  `getOutputTimestamp()` of the runtime's context (the `currentTime − outputLatency` fallback when
  it reports no running output).
- Implementation note (D1, §11.1): the Project Definition's `musicStyles`, `musicInstruments` and
  `musicScores` are placed before `createGame({ audio })`'s, as `sfxPresets` are, so a Game option
  of the same name wins.
- Implementation note (D1, §2.3): after stream D1 the measured eager growth is 63.2 kB (sandbox) and
  61.7 kB (demo) over M05, within the 64 kB cap, which therefore was not raised again; about 0.8 kB
  is left for the sandbox.

### 11.6 Engine exports

- Implementation note (D1): `@toyart/engine` re-exports the music types of `@toyart/audio` and
  `@toyart/procgen` (`MusicScore`, `MusicStyle`, `ToyInstrument`, `MusicTime`, the option and event
  types, ...), the `MusicZone` Component, `MUSIC_TIME_RESOURCE`, the `MusicBeat` and
  `MusicSectionChanged` events and the automation types `MusicAutomation`, `BeatLogEntry`,
  `MusicNoteEntry` and `MusicChangeEntry`.

---

## 12. Sandbox music box, demo, template

### 12.1 Music box (`apps/sandbox/content/levels/music-box.level.json`)

- Asset ID `level.music-box`; `sandboxDocumentLevels.musicBox` (`?level=musicBox`).
- A third-person Player with an `audioListener` on a felt lawn: a **meadow** Music Zone (style
  `cozy-village`, area `meadow`, intensity 0.2), a **village** zone of a few Kit Piece houses
  (style `cozy-village`, area `village`, intensity 0.85) and a **shop** interior (kind `midi`,
  `midi.shop-tune`, priority 1). Walking from meadow to village keeps the tempo, gains layers on
  the bar and varies the motif.
- Panel (`music_box_panel.ts`, an HTML panel in an Overlay Slot, sandbox code only): intensity
  slider 0..1, style select (`cozy-village`, `bouncy-meadow`), mode switch procedural / stems
  (`score.toy-band-stems`, defined in the sandbox Plugin from the four stem Assets: 4 layers,
  one 2-bar section `A` at 120 BPM), section buttons, a MIDI select (`midi.music-box-waltz`,
  `midi.shop-tune`) and a file input that plays a local `.mid` through `playMidi(bytes)`, plus a
  live readout of bar, beat, section and active layers.
- `deno task assets:generate` writes the MIDI tunes (original melodies written in code with
  `toys/midi_encode.ts`; `shop-tune` uses three channels with GM programs 10, 32 and channel 10
  drums, `music-box-waltz` is in 3/4 with a tempo change) and the four stems (2 bars at 120 BPM,
  mono 16 kHz 16-bit, rendered from `TOY_INSTRUMENTS` with `renderSfx`, each under 160 KB) with
  sidecars; `--check` covers them.
- Keys: `KeyM` toggles the panel.

### 12.2 Demo and template

- The demo plays `game.audio.music.playStyle()` (its Style Preset's `musicStyle`) from its Game
  setup, with intensity 0.3 at rest and 0.7 while the Player moves (public API only).
- The template Game gets the music API with no code; its README shows
  `game.audio.music.playStyle()` and `game.audio.music.intensity = 0.8`. `template:smoke` passes.

### 12.3 Implementation notes

- Implementation note (D1, §12.2): the demo starts its song in Plugin `demo`'s setup and System
  `demo.musicIntensity` (preRender) sets 0.7 while a Player Character's horizontal speed exceeds
  0.5 m/s, else 0.3 (`apps/demo/src/systems/demo_music.ts`).

---

## 13. Errors

| Code    | Package     | Level | Meaning                                                          |
| ------- | ----------- | ----- | ---------------------------------------------------------------- |
| TAE9810 | audio       | warn  | Unknown Music Style, score, section or Toy Instrument (names it) |
| TAE9811 | audio       | error | Invalid MIDI file (reason, byte offset)                          |
| TAE9812 | audio       | warn  | A stem is shorter than its Music Section                         |
| TAE9813 | audio       | error | Not a MIDI Asset (`playMidi` with a string that is not `midi.*`) |
| TAE7960 | procgen     | error | Invalid Music Style (path and reason)                            |
| TAE7961 | procgen     | error | Invalid Toy Instrument (path and reason)                         |
| TAE7962 | procgen     | error | Invalid Music Score (path and reason)                            |
| TAE7115 | assets tool | error | Unreadable or unsupported MIDI file                              |

`setSection` with an unknown name logs TAE9810 at error level and changes nothing. TAE9810,
TAE9812 and TAE9813 are in the eager audio catalog (`audio_errors.ts`); TAE9811 is in the runtime
catalog (`audio_runtime_errors.ts`); TAE7960–7962 in `procgen/src/music/music_errors.ts`
(re-exported by `procgen_errors.ts` like TAE7950); TAE7115 in
`packages/assets/src/audio_import_errors.ts`. `docs/errors.md` gains each heading.

### 13.1 Implementation notes

- Implementation note (C, B2, Integration): stream C added the TAE7115 heading and the `TAE711[1-5]`
  prefix in `errors_catalog_test.ts`; B2 added the TAE7960–7962 and TAE9810–9813 headings; the
  integration kept C's factory (`audioImportErrors.unreadableMidiFile`) and B2's Fix line in the
  TAE7115 entry.

---

## 14. Tests, exit criteria and CI

### 14.1 Exit criteria → tests

| Exit criterion                                                                        | Test                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same seed and style rules give the same note-event list (headless)                    | `packages/procgen/src/music/generate_song_test.ts`: each shipped style, seeds 1 and 2, generated twice → deep-equal songs and equal `hashSongNotes`; seed 1's hash pinned per style; different seeds differ; overrides keep later draws. `music_rules_test.ts`: the §7.3 rules over 200 seeds per style                                                                                                                                             |
| Raising intensity 0 → 1 adds layers only on bar boundaries; sections wait a bar       | `packages/audio/src/music/conductor_test.ts` on the fake context: intensity raised in steps mid-bar → every layer gain event starts on a bar boundary time of the clock and the layer set changes at the next boundary; `setSection` mid-bar → the new section's first note and stem start exactly on the next boundary; `layer_plan_test.ts` (hold, overrides). `music.e2e.ts`: `changes()` entries all have `atS` equal to `barTimeS` within 1 ms |
| Beat events fire within 5 ms of the scheduled audio time over 60 s (Playwright)       | `apps/sandbox/e2e/music.e2e.ts`: music box Level, `playStyle("cozy-village")`, `startBeatLog()` for 60 s; no missing or duplicate beat; median of `firedPerfMs − expectedPerfMs` within ±2 ms and its 95th percentile ≤ 5 ms (the run logs the max). Unit: `beat_dispatcher_test.ts` with fake timers and timestamps                                                                                                                                |
| A MIDI fixture plays through the synth; GM programs map to the nearest toy instrument | `src/midi/midi_parse_test.ts` (fixtures written by `midi_encode.ts`: format 0 and 1, running status, tempo change, note-on-0, overlapping keys, TAE9811 cases), `midi_score_test.ts`, `packages/procgen/src/music/gm_map_test.ts` (all 128 programs and the drum keys pinned). `music.e2e.ts`: `playMidi("midi.shop-tune")` → `recentNotes()` shows `musicBox`, `bass` and `feltDrums` notes and `stats().missed == 0`                              |
| Adaptive layers work the same for stems and the procedural sequencer                  | `conductor_test.ts`: one intensity and override script on a stems score and a notes score with equal tempo and layers → identical per-layer gain timelines (fake context). `music.e2e.ts`: the sandbox stems score and a procedural song, same intensity steps → the same layer change bars                                                                                                                                                         |
| A 100 ms main-thread stall causes no audible gap                                      | `note_scheduler_test.ts`: fake clock advanced 100 ms with no pass → every note within the window was already scheduled at its exact time; `late == 0`. `music.e2e.ts`: during playback `stall(100)` three times → `stats().late == 0` and the notes around each stall have their scheduled times                                                                                                                                                    |

### 14.2 Other tests

- procgen: theory (scales, chords, roman numerals), style, instrument and score validation
  (TAE7960–7962 paths), the `pluck` wave (tuning within 5 cents, determinism, rejects slides), the
  shipped SFX Preset hashes unchanged, every shipped instrument renders non-silent at its range
  ends, `musicAreaSeed`.
- audio: `MusicClock` (tempo map round trip, bar boundaries), `bar_math`, note bank zones and
  octave folding, note slots stealing, velocity curve, the facade before the runtime (pending
  request, intensity, listeners), track ↔ score handover, the heard-time formula, Music Zones
  (priority, hysteresis, last change wins), `midi` loader.
- assets: `midi` type and ID pattern, manifest v2 → v3 migration and fixture; tools: TAE7115
  cases, `.mid` import with a sidecar.
- engine: `musicTime` writes and `musicBeat`/`musicSection` emission from a fake runtime clock,
  automation and console commands, the headless System table, the flags table.
- PERF-05: `packages/audio/src/music/music_alloc_test.ts` (in `test:alloc`): clock read,
  `musicTime` write, a scheduler pass with nothing due, layer plan on a boundary without changes
  and Music Zone evaluation allocate nothing.

### 14.3 CI

`music.e2e.ts` matches a new e2e shard prefix `music` in `.github/workflows/ci.yml` (≤ 10
minutes; `e2e_shards_test.ts` updated), with the Chromium flags of `audio_page.ts`.

### 14.4 Implementation notes

- Implementation note (D3, §14.1): measured in `music.e2e.ts` (SwiftShader Chromium on Windows,
  `bouncy-meadow` at 116 BPM, 116 beats in 60 s, no missing or repeated beat): median of
  `firedPerfMs − expectedPerfMs` −0.42 ms, 95th percentile 0.56 ms, max 0.90 ms, min −0.50 ms
  (an earlier run of the same build: −0.41 / 0.43 / 2.59 ms). `stats().late` stayed 0 through the
  three 100 ms stalls and `stats().missed` 0 after `playMidi("midi.shop-tune")`; every layer and
  section change landed on its bar time (`|atS − barTimeS|` ≤ 1 ms) one bar after its request.
- Implementation note (D3, §14.1): the music box page opens at 320×180 (`MUSIC_BOX_VIEWPORT` in
  `e2e/music_page.ts`): at 640×360 SwiftShader Frames took about 35 ms of main thread, so plain
  timers fired up to 15 ms late and the 95th percentile came out at 5.9 ms; the test reads no
  pixels, and at 320×180 Frames are vsync-bound and the main thread is mostly idle (§0.1).
- Implementation note (fix, §14.1, §0.1): since M18 the music box page no longer keeps its main
  thread idle on a SwiftShader runner. The Luminance Guard (M18 §13.7) reads its probe back every
  1–3 Frames, and on WebGL2 three.js finishes that read with `getBufferSubData`, which waits until
  the GPU process has drawn everything queued before it: 100–140 ms rAF callbacks in the CI log,
  up to 18 ms on a loaded desktop, nothing measurable on a real GPU. A beat due during such a wait
  fires when it ends. CI's music shard went from a max of ≤ 9 ms over 17 runs before M18 to
  35–66 ms after it, with a p95 above 5 ms in 4 of 8 runs. These beats measure the page, not the
  dispatcher, so `music.e2e.ts` records stall windows over the same 60 s (a 1 ms `setInterval`
  heartbeat; an interval over `STALL_GAP_MS` = 6 ms is a window in which no task ran) and leaves out
  a late beat whose expected time lies in a window and that fired within
  `STALL_RELEASE_SLACK_MS` (3 ms) of its end. Every other beat is judged against the unchanged ±2 ms
  median and ≤ 5 ms p95. At most `MAX_STALLED_SHARE` (a quarter) of the beats may be left out,
  else the test fails because the page is not idle; it logs both statistics and every beat it
  left out. A dispatcher that fires late on a free main thread still fails, because those beats
  fall in no window or fire after it ends.
- Implementation note (D3, §4.4): a beat more than `BEAT_TIMER_COARSE_LEAD_MS` (20 ms, TUNED) away
  is first aimed 20 ms ahead and then re-armed for the rest, because Chromium on Windows runs
  timeouts of 32 ms or more on the 15.6 ms system tick (beats were 6 ms late at the median), and
  the beat timeouts are armed from a message task (`unnestedTimeout` in `music_timers.ts`) so the
  HTML timer nesting clamp of 4 ms never applies to the dispatcher's re-arm chain.
- Implementation note (D3, §6.4): `NoteSlots.start` called `stop(endS)` for a held note before
  `start()`, which browsers reject (InvalidStateError) and which disabled `audio.frame` on the
  first held note; it now starts first, and the fake `AudioBufferSourceNode` of
  `@toyart/audio/testing` throws for `stop()` before `start()` like the browser.
- Implementation note (D3, §11.3): `started()` also waits until the start of the requested score
  (its first section record) is heard, because `music.score` names a score from the moment its
  start is scheduled, up to a bar before the clock and `section` follow it.
- Implementation note (D3, §12.1): the panel does not open by itself; KeyM (Action
  `musicBoxPanel`) or `world.resource("musicBox").requestToggle()` opens it, and the panel module
  (with its readout refresh every 100 ms) loads on the first open, so the sandbox's eager growth
  stays at 63.9 kB of the 64 kB cap.
- Implementation note (D3, §12.1): the stems score lives in `apps/sandbox/src/levels/toy_band_stems.ts`
  (layer thresholds 0, 0.2, 0.4, 0.6 like a procedural song), which `tools/assets/toys/` imports for
  the stem tempo and Asset IDs; the tunes are `toys/music_box_tunes.ts`, the stems
  `toys/music_box_stems.ts` (each 128 044 bytes) and the files and sidecars
  `toys/music_box_content.ts`.

---

## 15. Streams and seeds

### 15.1 Seeds (main session, committed before the streams start)

- `packages/procgen/src/music/music_types.ts` (all types of §3.1, §6.1, §7.1) and
  `music_errors.ts`; the type exports in procgen `mod.ts`.
- `packages/audio/src/audio_api.ts` (§4.4, §9.1 types), `audio_types.ts` (`AudioStats.music`),
  `src/music/music_time.ts` (`MusicTime`, `MUSIC_TIME_RESOURCE`), the music constants in
  `audio_constants.ts`, TAE9810–9813 in the catalogs, `src/midi/midi_types.ts` and stubs of
  `midi_parse.ts`/`midi_score.ts`, and stub members on `FacadeMusic` and `MusicPlayer` so the tree
  type-checks.

### 15.2 Streams

| Stream | Scope                                                                                                                                                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | `@toyart/procgen/music` (§3.2, §6.1, §7, §8.4): theory, validation, styles, instruments, GM map, sequencer, hash, seeds, `music.ts` entry and `deno.json` export; the `pluck` wave in `src/sfx/` (§6.2); tests          |
| B1     | `@toyart/audio` music runtime (§4, §5, §6.3–6.4, §9): clock, bar math, layer plan, conductor, scheduler, note slots, note bank, stems, beat dispatcher, `RuntimeMusic` and handover, facade music members, stats; tests |
| B2     | `@toyart/audio` MIDI and zones (§8.2–8.3, §10): MIDI reader, parser, `midiToScore`, `midi` loader, `musicZone` Component and `music_zones.ts` (wired through `SoundSources.updateZones`); tests                         |
| C      | `midi` Asset type (§8.1): core `AssetTypeName` and schema formats, `@toyart/assets` type, manifest v3 + migration + fixture, sidecar rules; `tools/assets` import and TAE7115; `toys/midi_encode.ts`                    |
| D      | After integration: engine wiring (§11), sandbox Level, panel, generated MIDI and stems, e2e and shard, demo, template, `docs/music.md` and doc updates, bundle check                                                    |

Order: A ∥ B1 ∥ B2 ∥ C on disjoint files, then integration (worklet bundle regenerated with A's
`pluck`, codegen, assets import), then D. B1 calls B2's `parseMidi`/`midiToScore` and
`MusicZones` through the seeded signatures; B2 drives music through the `MusicZoneTarget` seam
below. Deviations are recorded as "Implementation notes" in the relevant section.

### 15.3 Seam between B1 and B2 (`src/runtime/runtime_types.ts`)

```ts
/** What Music Zones drive (the runtime's music object implements it). */
export interface MusicZoneTarget {
  playStyle(style?: string, options?: MusicStyleOptions): void;
  playMidi(midi: string, options?: MidiPlayOptions): void;
  play(track: SoundRef, options?: MusicPlayOptions): void;
  playScore(score: string, options?: MusicScoreOptions): void;
  stop(options?: { readonly fadeS?: number }): void;
  intensity: number;
  /** Re-plays the request the Game made last through the API (or stops). */
  resumeGameMusic(): void;
}
// SoundSourcesOptions gains: readonly music?: MusicZoneTarget;
```

---

## 16. ADRs, doc updates, terms

### 16.1 ADRs

| ADR  | Title                                                                                     |
| ---- | ----------------------------------------------------------------------------------------- |
| 0097 | Music notes render once per pitch zone and are scheduled ahead on the audio clock         |
| 0098 | One Music Score model for stems, procedural songs and MIDI; changes on bar boundaries     |
| 0099 | Gameplay reads the Music Clock per Frame; beat listeners run on a timer at the heard time |

### 16.2 Doc updates

New guide `docs/music.md` (Music Scores, layers and intensity, sections, the clock, `musicTime`
and beat events, procedural styles and areas, Toy Instruments, MIDI and the GM mapping, Music
Zones, stems, the console). Updates: `docs/audio.md` (music section points to the guide),
`docs/art-style/audio-style.md` (status, implementation links, the shipped styles and instruments),
`docs/art-style/asset-authoring.md` (MIDI files), READMEs of audio, procgen, assets and engine,
`docs/features.md` status for the 5 IDs, `docs/errors.md`, `CONTEXT.md`, template README,
`docs/architecture/overview.md` if an edge changes (none planned). The milestone page, `AGENTS.md`
and the root `README.md` Status are written by the main session.

### 16.3 CONTEXT.md

Terms (section "Audio"): **Music Score**, **Music Layer**, **Music Section**, **Intensity**,
**Stem**, **Music Clock**, **Beat Event**, **Music Style**, **Motif**, **Toy Instrument**, **Pitch
Zone**, **Music Zone**, **MIDI Song**.

---

## 17. Deferred

- Stingers on the next beat with music ducking, World Transformation Event music changes (STY-06,
  M16), beat-bop animation of props (ANI-07, Could; the `living.beatBop` style fields stay unused).
- Music Scores and Styles as Data Documents, a pattern editor (EDT-20, Could).
- MIDI controllers (volume, pan, sustain pedal), pitch bend, later time signature changes, SMPTE
  division, format 2.
- Streaming of long stems (M14 §21); per-note panning and spatial music sources beyond
  `audioSource`.

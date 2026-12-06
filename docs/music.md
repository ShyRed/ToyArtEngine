# Music

Toy worlds have toy music: a marimba tune over a soft pad, a music box sparkle when something
good is near, felt drums that join when the Player starts running. This guide shows how adaptive
music works in ToyArtEngine: Music Scores with layers and sections, Intensity, the Music Clock and
beat events for gameplay feel, procedural songs from Music Styles, Toy Instruments, MIDI files,
Music Zones, recorded stems and the console. Playing plain music tracks, Buses and the rest of the
audio system are in [audio.md](audio.md). The binding contract is the
[M15 runtime API](architecture/m15-runtime-api.md); the decisions are ADRs
[0097](adr/0097-music-notes-render-per-pitch-zone-scheduled-ahead.md),
[0098](adr/0098-one-music-score-model-changes-on-bar-boundaries.md) and
[0099](adr/0099-music-clock-per-frame-and-beat-listeners-on-a-timer.md). The musical rules
(tempo, keys, instrumentation, layering) are in [art-style/audio-style.md](art-style/audio-style.md).

Try it: `deno task dev`, then open http://localhost:5080/?level=musicBox and click once. The
sandbox's music box Level has a meadow and a village that play two areas of the `cozy-village`
style and a shop that plays a MIDI tune. KeyM opens a panel with an intensity slider, a style
select, a procedural / stems switch, section buttons, a MIDI select and a file input for your own
`.mid` files.

```ts
game.audio.music.playStyle(); // a song of the active Style Preset's Music Style
game.audio.music.intensity = 0.7; // more layers join on the next bar
game.audio.music.setSection("B"); // switches on the next bar
game.audio.music.clock.onBeat((beat) => {
  if (beat.downbeat) flashLamp(); // called when the beat is heard
});
```

Music is cosmetic and client-side (ADR 0017): nothing about it is replicated or saved, and
gameplay rules never read it. Use the clock for feel (animation, VFX, lights), never for logic
that must match across clients.

## Music Scores

Every piece of adaptive music is a **Music Score**: a tempo, a meter, up to 8 **Music Layers** and
up to 32 **Music Sections**. Each section is a number of bars; inside it each layer has either a
recorded **Stem** (an `audio` Asset that loops with the section) or a list of note events. A
procedural song, a MIDI file and a stems score are all Music Scores, and all play the same way.

```ts
import type { MusicScore } from "@toyart/audio";

const lullaby: MusicScore = {
  name: "lullaby",
  bpm: 90,
  beatsPerBar: 3,
  layers: [
    { name: "base", threshold: 0 },
    { name: "melody", threshold: 0.4, gainDb: -2 },
  ],
  sections: [{
    name: "A",
    bars: 2,
    notes: {
      base: [
        { beat: 0, length: 3, note: 48, velocity: 0.6, instrument: "bass" },
        { beat: 3, length: 3, note: 43, velocity: 0.6, instrument: "bass" },
      ],
      melody: [
        { beat: 0, length: 1, note: 76, velocity: 0.8, instrument: "musicBox" },
        { beat: 1, length: 1, note: 79, velocity: 0.7, instrument: "musicBox" },
        { beat: 2, length: 1, note: 84, velocity: 0.7, instrument: "musicBox" },
        { beat: 3, length: 3, note: 83, velocity: 0.8, instrument: "musicBox" },
      ],
    },
  }],
};

game.audio.music.defineScore(lullaby); // or defineProject({ musicScores: [lullaby] })
game.audio.music.playScore("lullaby", { intensity: 0.5 });
```

A note's `beat` counts from its section's start (0 is the first beat of bar 1), `length` is in
beats, `note` is a MIDI note number (60 is middle C), `velocity` is 0..1 and `instrument` names a
Toy Instrument. `nudgeMs` (−50..50) shifts a note off the grid for a human feel. A section's
`next` names the section that follows (default: itself, so it loops; `null` ends the score). The
score starts with `start` (default the first section).

Invalid scores fail with TAE7962 and the path of the bad value: duplicate names, a `stems` or
`notes` key that names no layer, a layer with both stems and notes in one section, unsorted notes,
notes outside the section, more than 8192 notes in a section, or stems in a score with tempo
changes. An instrument nobody defined is logged once (TAE9810) and its notes are skipped.

`playScore`, `playStyle` and `playMidi` take `MusicScoreOptions`: `fadeS` (crossfade from the
current music, default 1.5 s), `sync` (`"bar"` by default, `"beat"` or `"now"`), `volumeDb`,
`section` (the first section) and `intensity`. Only one music source plays at a time: a score
replaces a track and a track replaces a score, with an equal-power crossfade.
`game.audio.music.prepare(score)` renders the notes and decodes the stems ahead of time, so the
later play starts on the next boundary without a wait; every play prepares first anyway.

## Layers and Intensity

**Intensity** (`game.audio.music.intensity`, 0..1) decides which layers play. A layer is on when
`intensity ≥ threshold`; a layer with `threshold: null` plays only when forced on. The sequencer's
six standard layers enter at these defaults (`DEFAULT_LAYER_THRESHOLDS`):

| Layer     | Content                          | Threshold          |
| --------- | -------------------------------- | ------------------ |
| `base`    | pad and bass                     | 0 (always)         |
| `rhythm`  | felt drums and plucked chops     | 0.2                |
| `melody`  | the lead                         | 0.4                |
| `sparkle` | a countermelody above the lead   | 0.6                |
| `tension` | an ostinato                      | 0.8                |
| `world`   | the melody on another instrument | null (only forced) |

```ts
game.audio.music.intensity = 0.85; // everything but `world` from the next bar
game.audio.music.setLayer("world", true); // force a layer on, whatever the intensity
game.audio.music.setLayer("tension", false); // force it off
game.audio.music.setLayer("tension", null); // back to following the intensity
game.audio.music.layers(); // [{ name, active, override, threshold }, ...]
```

Changes never happen mid-bar. The plan is evaluated once per bar boundary, 50 ms before it; a
change made in between takes effect on the next boundary. A layer fades in over 2 bars and out
over 1 bar on equal-power curves, and a layer that turned on stays on for at least 2 bars, so a
jittery intensity does not make the music flicker (forced layers ignore that hold). Games often
set intensity from gameplay each Frame, for example 0.3 at rest and 0.7 while the Player moves;
that is cheap, because nothing happens until the next boundary.

## Sections

```ts
game.audio.music.setSection("B"); // on the next bar boundary
game.audio.music.section; // the section being heard, null for tracks and silence
```

A switch waits for the next bar boundary; a later `setSection` before that boundary replaces the
pending one, and asking for the section already playing does nothing. An unknown name logs TAE9810
and changes nothing. On the switch the old section's notes after the boundary are cancelled, its
stems stop with a 20 ms fade, the new section's notes and stems start exactly on the boundary, and
every layer keeps its on/off state.

## The Music Clock

The **Music Clock** maps beats to the audio clock for whatever music plays: a score, or a plain
track whose sidecar sets `import.audio.bpm` ([audio.md](audio.md#importing-audio)). Beats count
from the start of the music; section changes and loops do not reset the count. A track without
`bpm` stops the clock. Positions are read at the **heard time**: the moment the sample leaves the
speakers, with the output latency taken out (`AudioContext.getOutputTimestamp()`), so a beat
event lines up with what the Player hears, not with what the audio thread is computing.

```ts
const clock = game.audio.music.clock;
clock.running; // true while music with a tempo plays
clock.bpm;
clock.beatsPerBar;
clock.beat; // fractional beat at the heard time (NaN when not running)
clock.timeOfBeat(64); // audio time of beat 64 (NaN when not running)
```

### `musicTime` and beat events in Systems

Systems read the clock as the `musicTime` Resource (`MUSIC_TIME_RESOURCE`), written once per Frame
in phase `input` by the System `audio.musicTime`. It is one object, updated in place: copy what you
keep. It exists in every Game; headless or before the first click it stays `playing: false`.

| Field                | Meaning                                                       |
| -------------------- | ------------------------------------------------------------- |
| `playing`            | True while the clock runs                                     |
| `bpm`, `beatsPerBar` | The current tempo and meter                                   |
| `beat`               | Fractional beats since the music started (0 when not playing) |
| `bar`, `beatInBar`   | 0-based bar index and beat in the bar                         |
| `beatPhase`          | Position inside the current beat, 0..1                        |
| `section`            | The heard Music Section (null for tracks and silence)         |
| `intensity`          | The current intensity target                                  |
| `timeS`              | The heard time this snapshot describes, audio-clock seconds   |

Two **Beat Events** come with it: `musicBeat` (`beat`, `bar`, `beatInBar`, `downbeat`, `atS`) once
for every beat heard since the last Frame (at most 8 per Frame; older ones are dropped and
counted), and `musicSection` (`section`, `previous`, `bar`) when the heard section changes.

```ts
export const lampPulse = defineSystem({
  doc: "Lamps pulse on every downbeat of the music.",
  phase: "update",
  reads: ["musicBeat"],
  run(world, { events }) {
    for (const beat of events.read("musicBeat")) {
      if (beat.downbeat) pulseLamps(world, 1);
    }
    const time = world.resource("musicTime");
    if (time.playing) swayLamps(world, time.beatPhase);
  },
});
```

### Beat listeners

`clock.onBeat(listener)` and `clock.onSection(listener)` are for code outside the ECS (UI, a
rhythm minigame). They return their unsubscribe function. While a listener exists and the clock
runs, one timer is aimed at the heard time of the next beat (ADR 0099); it never busy-waits. Every
beat is delivered once and in order; beats missed during a main-thread stall arrive together, each
with its `lateMs`. The event object is reused between calls. Timers stop while the music is
stopped or the tab is hidden.

```ts
const off = game.audio.music.clock.onBeat((event) => {
  if (event.lateMs > 30) return; // too late to look in time
  bounceLogo(event.downbeat ? 1 : 0.4);
});
// later: off();
```

## Procedural songs: Music Styles and areas

A **Music Style** is the rule set of the procedural sequencer (`@toyart/procgen/music`): a tempo
range, meter, swing, keys, scales, chord progressions, a section form, instruments per layer and
melody rules. `playStyle` generates a song from a style and a seed and plays it:

```ts
game.audio.music.playStyle(); // the Audio Feel's musicStyle (Diorama: cozy-village)
game.audio.music.playStyle("bouncy-meadow");
game.audio.music.playStyle("cozy-village", { area: "village" }); // seed from the area name
game.audio.music.playStyle("cozy-village", { seed: 42 }); // an explicit song seed
```

Two styles ship, the Audio Feel `musicStyle` values of the two Style Presets:

| Style           | Preset    | BPM     | Scales                  | Swing | Lead, sparkle, tension, world             |
| --------------- | --------- | ------- | ----------------------- | ----- | ----------------------------------------- |
| `cozy-village`  | Diorama   | 84–100  | major, major pentatonic | 55 %  | marimba, music box, xylophone, toy piano  |
| `bouncy-meadow` | Storybook | 112–132 | major, Mixolydian       | 58 %  | xylophone, glockenspiel, kazoo, toy piano |

Both use pad and bass for `base`, felt drums and plucked chops for `rhythm`, the keys C, F, G, D
and B♭, and the form A, A2, B, A with 8-bar sections.

**Same seed, same song.** The song seed is `musicAreaSeed(worldSeed, area)` (default area
`"default"`, world seed 0). The same style, seed and overrides give the same note list in every
run, pinned by `hashSongNotes`; the sequencer is pure, uses no `Math.random` and also runs in a
worker or in tests. Each song draws, in order, its tempo, key, scale, a progression per section
and a **Motif**: a short figure of 4–8 notes over one or two bars that the lead states in the
first bar and varies (transposed to the chord, rhythm displaced, inverted) in later phrases.
Every 8 bars one of the lead rhythm, the sparkle pattern, the chord voicing or a drum fill
changes, so a loop does not wear out.

**Areas keep the groove.** When `playStyle` asks for the style that is already playing, the new
song keeps the current tempo, key and scale and only draws a new Motif and parts; it starts on the
next bar with no crossfade and the clock keeps counting. Walking from a meadow area into a village
area therefore sounds like the same band moving on to a new tune.

For tools and tests the sequencer can be called directly:

```ts
import { generateSong, hashSongNotes, SHIPPED_MUSIC_STYLES } from "@toyart/procgen/music";

const song = generateSong(SHIPPED_MUSIC_STYLES["cozy-village"], 7);
song.key; // the drawn key, one of the style's keys
song.chords.A; // the chord symbol of every bar of section A
hashSongNotes(song); // a stable hash of every note
```

### Your own style

A Game defines styles in the Project Definition (`defineProject({ musicStyles: [...] })`), in
`createGame({ audio: { musicStyles } })` or at runtime with `game.audio.music.defineStyle(style)`.
A style with a shipped name replaces it for that Game. Point a Style Preset's Audio Feel
`musicStyle` at it to make it the default of `playStyle()`.

```ts
import type { MusicStyle } from "@toyart/audio";

const nightGarden: MusicStyle = {
  name: "night-garden",
  doc: "Calm night: slow music box over a pad, loose timing.",
  bpm: [72, 84],
  beatsPerBar: 4,
  swing: 0.5,
  humanize: { timingMs: 18, velocity: 0.15 },
  keys: ["F", "Bb"],
  scales: ["majorPentatonic", "mixolydian"],
  progressions: [["I", "IV", "I", "V"], ["I", "vi", "IV", "V"]],
  form: ["A", "B"],
  sectionBars: 8,
  layers: {
    base: { instruments: ["pad", "bass"], density: 0.4 },
    melody: { instruments: ["musicBox"], density: 0.45 },
    sparkle: { instruments: ["glockenspiel"], density: 0.3, gainDb: -4 },
  },
  melody: {
    stepwise: 0.75,
    thirds: 0.2,
    leaps: 0.05,
    rangeSemitones: 14,
    low: 67,
    high: 88,
    syncopation: 0.1,
  },
};
```

Invalid styles fail with TAE7960 and the path (interval shares must sum to 1, the lead range is
12–17 semitones, progressions have 4 chords, and so on). Layers a style leaves out are not in its
songs.

## Toy Instruments

Notes play through **Toy Instruments**. A pitched instrument is an SFX Preset tuned to a base note
with a playable range; a drum kit is one SFX Preset per piece, played by General MIDI percussion
key. Eleven ship in `TOY_INSTRUMENTS`:

| Instrument     | Sound                                                    | Range (MIDI) | Held |
| -------------- | -------------------------------------------------------- | ------------ | ---- |
| `musicBox`     | bright FM bell, fast decay                               | 72–96        | no   |
| `xylophone`    | wooden bar modes, short decay                            | 60–96        | no   |
| `marimba`      | warm wooden bar modes, longer decay                      | 45–84        | no   |
| `glockenspiel` | bright metal bar modes                                   | 72–96        | no   |
| `toyPiano`     | struck metal tine                                        | 55–91        | no   |
| `kazoo`        | buzzing formant voice                                    | 48–79        | yes  |
| `flute`        | sine with vibrato over breath noise                      | 60–96        | yes  |
| `pluck`        | plucked string (ukulele, pizzicato)                      | 40–76        | no   |
| `bass`         | plucked string with a sine sub                           | 28–60        | no   |
| `pad`          | two detuned saws, low-passed, slow attack                | 36–84        | yes  |
| `feltDrums`    | kick, snare, shaker, two toms, woodblock, clap, triangle | drums        | —    |

Notes outside an instrument's range fold by octaves into it. Held instruments end at the note's
length (at most 2 s) with a short release; the others ring out. `pluck` and `bass` use the
Karplus-Strong `pluck` wave that M15 added to the SFX DSP.

**How notes sound** (ADR 0097): an instrument is rendered once per **Pitch Zone**, every 3
semitones across its range, at 24 kHz, through the same SFX render path as SFX Presets (the
`toy-synth` worklet in an offline context, or the main-thread fallback one zone per Frame). A note
plays the nearest zone's buffer slightly sped up or slowed down (at most 1.5 semitones). The
notes are scheduled 0.3 s ahead on the audio clock, from every Frame and from a 25 ms timer, so a
100 ms main-thread stall opens no gap. At most 32 notes sound at once (16 on Quality `low`); a new
note beyond that ends the oldest one with a 10 ms fade.

A Game adds or replaces instruments with `defineProject({ musicInstruments })`,
`createGame({ audio: { musicInstruments } })` or `game.audio.music.defineInstrument(instrument)`:

```ts
import type { ToyInstrument } from "@toyart/audio";

const ocarina: ToyInstrument = {
  kind: "pitched",
  name: "ocarina",
  doc: "Ocarina: a round sine with a little breath.",
  baseNote: 72,
  range: [60, 88],
  sustain: true,
  releaseMs: 120,
  preset: {
    name: "ocarina",
    doc: "Ocarina note at C5.",
    layers: [{
      wave: "sine",
      envelope: { attackMs: 30, sustainMs: 1800, decayMs: 150 },
      pitch: { startHz: 523.25 },
    }],
  },
};
```

Tune the preset to the base note's frequency (Pitch Zones scale it from there); the range must
stay within two octaves of the base note. Invalid instruments fail with TAE7961.

## MIDI

Standard MIDI Files play through the Toy Instruments. Put `.mid` or `.midi` files under
`content/source/` and run `deno task assets:import`: each becomes an Asset `midi.<kebab-stem>`
with a sidecar that holds only its Asset ID (no import settings). The importer checks the header
and fails with TAE7115 for files it cannot read; see
[art-style/asset-authoring.md](art-style/asset-authoring.md#midi).

```ts
game.audio.music.playMidi("midi.shop-tune");
game.audio.music.playMidi("midi.shop-tune", {
  instruments: { 0: "xylophone" }, // channel 1 on the xylophone instead of its GM program
  layers: { 0: "melody", 9: "rhythm" }, // channel → layer; default every channel in `base`
  loop: false, // default true
});
game.audio.music.playMidi(bytes); // a Uint8Array, for example from a file input
```

The runtime parses a MIDI Asset once and caches the result (bytes are parsed on every call). A
string that is not a `midi.*` Asset ID fails with TAE9813; a file that does not parse logs TAE9811
with the reason and the byte offset. Supported: formats 0 and 1 with ticks-per-quarter-note
timing, running status, note on/off, program changes, tempo changes and the first time signature
(3/4 and 6/8 both give 3 beats per bar). Controllers, pitch bend, sysex, later time signatures,
format 2 and SMPTE timing are ignored or refused; files are at most 1 MiB and 20 000 notes.

The result is a **MIDI Song** (`parseMidi`, in `@toyart/audio/runtime`), which `midiToScore` turns
into a Music Score with one looping section `main` (longer files continue in `main2`, `main3`,
...), the file's tempo map and one layer per name used (threshold 0).

### The General MIDI mapping

Each channel's program picks the nearest Toy Instrument (`gmProgramInstrument`); channel 10 is
the felt drum kit, and its keys pick a drum piece (`gmDrumPiece`).

| GM family (programs)        | Toy Instrument                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| Piano (0–7)                 | `toyPiano`                                                                                               |
| Chromatic percussion (8–15) | `glockenspiel`; music box → `musicBox`, marimba → `marimba`, xylophone → `xylophone`, dulcimer → `pluck` |
| Organ (16–23)               | `pad`; accordion, harmonica, bandoneon → `kazoo`                                                         |
| Guitar (24–31)              | `pluck`                                                                                                  |
| Bass (32–39)                | `bass`                                                                                                   |
| Strings, ensemble (40–55)   | `pad`; pizzicato and harp → `pluck`, timpani → `marimba`, orchestra hit → `xylophone`                    |
| Brass, reed (56–71)         | `kazoo`; oboe and clarinet → `flute`                                                                     |
| Pipe (72–79)                | `flute`                                                                                                  |
| Synth lead (80–87)          | `kazoo`; square, calliope, chiff → `flute`                                                               |
| Synth pad, effects (88–103) | `pad`; crystal → `glockenspiel`                                                                          |
| Ethnic (104–111)            | `pluck`; kalimba → `musicBox`, bagpipe and shanai → `kazoo`, fiddle → `pad`                              |
| Percussive (112–119)        | `marimba`; tinkle bell → `musicBox`, agogo and woodblock → `xylophone`                                   |
| Sound effects (120–127)     | `glockenspiel`                                                                                           |

Drum keys: 35–36 kick, 38 and 40 snare, 37 and 39 clap, hi-hats and shakers → shaker, low toms →
`tomLow`, high toms → `tomHigh`, woodblocks → woodblock, cymbals and bells → triangle; any other
key plays the shaker. The full tables are in the contract (§8.4) and pinned by
`packages/procgen/src/music/gm_map_test.ts`.

## Music Zones

A `musicZone` Component gives an area its own music while the Listener is inside it:

```json
"musicZone": {
  "shape": "box",
  "size": { "x": 30, "y": 8, "z": 30 },
  "kind": "style",
  "music": "cozy-village",
  "area": "village",
  "intensity": 0.85
}
```

| Field       | Meaning                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------ |
| `shape`     | `box` (default) or `sphere`, sized by `size` (m) around the Entity                         |
| `kind`      | `style`, `midi`, `track`, `score` or `silence`                                             |
| `music`     | The style id (empty = the Audio Feel's), a `midi.*` or `audio.*` Asset ID, or a score name |
| `area`      | Area name for the style seed, so each area gets its own Motif                              |
| `intensity` | Intensity to set on entering, 0..1; −1 keeps the current one                               |
| `priority`  | −100..100; the highest wins where zones overlap (then the lowest Entity id)                |

When the current zone changes, its music plays (a `style` zone calls `playStyle(music, { area })`,
`silence` stops the music) and its intensity applies. Leaving every zone resumes the music the
Game last asked for through the API, or stops when there was none. Exits use a 0.5 m hysteresis,
so standing on an edge does not toggle. A call through the API while inside a zone takes effect
at once; the zone acts again only when the current zone changes. Two zones of one style with
different `area` names keep the tempo and key and change the tune on the next bar. Zones cost
nothing while a Level has none.

## Stems

Recorded music works the same way: give a section's layers `stems` instead of notes.

```ts
game.audio.music.defineScore({
  name: "score.toy-band-stems",
  bpm: 120,
  beatsPerBar: 4,
  layers: [
    { name: "base", threshold: 0 },
    { name: "rhythm", threshold: 0.2 },
    { name: "melody", threshold: 0.4 },
    { name: "sparkle", threshold: 0.6 },
  ],
  sections: [{
    name: "A",
    bars: 2,
    stems: {
      base: "audio.toy-band-base",
      rhythm: "audio.toy-band-rhythm",
      melody: "audio.toy-band-melody",
      sparkle: "audio.toy-band-sparkle",
    },
  }],
});
game.audio.music.playScore("score.toy-band-stems");
```

This is the sandbox music box's stems score (`apps/sandbox/src/levels/toy_band_stems.ts`); its four
stems are generated by `deno task assets:generate` from the Toy Instruments.

Every stem of a section loops from the section's start with the section's length, so all stems
stay locked to each other and to the clock. Stems of layers that are off keep running muted, so a
layer that turns on enters in phase. Stems are decoded before the score starts. A stem shorter
than its section by more than 10 ms logs TAE9812 and is padded with silence. Author stems at the
score's tempo, exactly as long as their section (see
[asset-authoring.md](art-style/asset-authoring.md#audio)). A layer may use stems in one section
and notes in another; the layer plan, boundaries and fades are the same for both (ADR 0098). A
score with tempo changes cannot use stems.

## Console and testing

In a dev build open the console (Backquote):

| Command                              | Effect                                        |
| ------------------------------------ | --------------------------------------------- |
| `music.style <id> [area]`            | Plays a song of a style (and area)            |
| `music.intensity <0..1>`             | Sets the intensity                            |
| `music.section <name>`               | Switches section on the next bar              |
| `music.layer <name> <on\|off\|auto>` | Forces a layer or returns it to the intensity |
| `music.midi <midi.id>`               | Plays a MIDI Asset                            |
| `music.stop`                         | Fades the music out                           |
| `music.stats`                        | Prints the music stats                        |

`game.audio.stats().music` reports the source (`none`, `track` or `score`), score, section,
intensity, sounding notes, scheduled, `late` (started after their time), `missed` (unknown
instrument or a zone not ready), `stolen` notes and cached Pitch Zone buffers.

- Headless tests run with audio `unavailable`: every music call is a no-op, `prepare` resolves and
  `musicTime.playing` stays false. Test song content with `generateSong` and `hashSongNotes`
  directly; they are pure.
- Dev and e2e builds expose `window.__toyart.audio.music`: `state()`, `stats()`,
  `recentNotes()` (the last 128 scheduled notes), `changes()` (the last 64 layer changes and
  section switches with their bar times), `startBeatLog()`/`stopBeatLog()`, `stall(ms)`,
  `playStyle`, `playMidi`, `playScore`, `setIntensity`, `setSection` and `started()`. The
  sandbox's `apps/sandbox/e2e/music.e2e.ts` uses them to check that changes land on bar
  boundaries, that beats fire within 5 ms of their heard time and that a stall makes no note late.

## Errors

| Code    | Meaning                                                  |
| ------- | -------------------------------------------------------- |
| TAE9810 | Unknown Music Style, score, section or Toy Instrument    |
| TAE9811 | Invalid MIDI file (reason, byte offset)                  |
| TAE9812 | A stem is shorter than its Music Section                 |
| TAE9813 | `playMidi` with a string that is not a `midi.*` Asset ID |
| TAE7960 | Invalid Music Style                                      |
| TAE7961 | Invalid Toy Instrument                                   |
| TAE7962 | Invalid Music Score                                      |
| TAE7115 | Unreadable or unsupported MIDI file at import            |

Fixes are in [errors.md](errors.md). Styles, instruments and scores defined before the music code
has loaded are validated when it arrives; their errors are then logged rather than thrown.

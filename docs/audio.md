# Audio

Toy worlds sound like toys: plinks, boings, felt thumps and wooden clacks, a music box tune and a
soft wind. This guide shows how to play sounds, name them, import audio files, mix them, place them
in the world, give a Level ambience and reverb, make bodies sound when they hit things, and caption
sounds for players who cannot hear them. The binding contract is
[M14 runtime API](architecture/m14-runtime-api.md); the decisions are ADRs
[0092](adr/0092-audio-starts-on-the-first-gesture-and-loads-on-demand.md) to
[0095](adr/0095-one-voice-pool-and-scheduled-ducking.md). The look-and-feel rules (families,
levels, reverb) are in [art-style/audio-style.md](art-style/audio-style.md). Adaptive and
procedural music, MIDI and the Music Clock have their own guide: [music.md](music.md).

Try it: `deno task dev`, then open http://localhost:5080/?level=soundGarden and click once. The
sandbox's sound garden (`apps/sandbox/content/levels/sound-garden.level.json`) has a block tower
that clacks when it falls, three drop pedestals (KeyB drops their felt, wood and plastic toys
again), a garden ambience with birds and creaks, a cave with cave reverb, a music box and a
captioned squeaky toy.

## Playing a sound

```ts
game.audio.play("sfx.plink"); // a shipped SFX Preset, non-spatial
game.audio.play("feel.jump", { entity: player }); // the Style Preset's jump sound, following the Player
game.audio.play("audio.door-creak", { position: { x: 3, y: 0, z: -2 }, volumeDb: -6 });
const hum = game.audio.play("audio.machine-hum", { loop: true, fadeInS: 0.5 });
game.audio.stop(hum, 0.3);
```

`play` returns a numeric `SoundId` (0 means "not played"). There are no handle objects: pass the id
to `stop`, `isPlaying`, `setVolume` and `setPitch`; stale ids are ignored. Systems reach the same
object as `world.resource("audio")`.

Options (`PlayOptions`): `bus`, `volumeDb` (added to the sound's own), `pitch` (playback-rate
multiplier), `loop`, `entity` or `position` (spatial), `spatial`, `priority` (0..255), `maxVoices`,
`caption`, `speaker`, `indicate`, `delayS`, `reverbSendDb`, `duckMusicDb`, `seed`, `variation` and
`fadeInS`. `preload([...])` decodes Assets and renders SFX Presets ahead of the first play.

### When sound starts

Browsers allow no sound before the player interacts with the page. The engine creates its one
`AudioContext` inside the first click, key press or touch (the **Audio Unlock**) and suspends it
while the tab is hidden. `game.audio.state` tells where it is:

| State         | Meaning                                                                             |
| ------------- | ----------------------------------------------------------------------------------- |
| `locked`      | Waiting for the first gesture                                                       |
| `starting`    | The context exists; the audio runtime module is still loading or resuming           |
| `running`     | Sounds play                                                                         |
| `suspended`   | The tab is hidden                                                                   |
| `unavailable` | Headless Game, `createGame({ audio: false })` or no Web Audio: every play returns 0 |

Before `running`, one-shots return 0 and are dropped (a jump sound from before the click would be
late anyway); loops, music and `audioSource` loops wait and start at the unlock. A headless Game
logs TAE9801 once when it is asked to play, and that is all. `game.audio.onStateChange(listener)`
reports changes; `game.audio.ready` resolves when the runtime has loaded.

The mixer, voices and synth live in `@toyart/audio/runtime`, loaded with `import()` when the Game
starts, so they never weigh on the first paint.

## Sound References

Every sound is named by one string, a **Sound Reference** (ADR 0094):

| Form           | Names                                                                                                                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audio.<name>` | An imported `audio` Asset (`audio.garden-music`)                                                                                                                                                   |
| `sfx.<preset>` | An SFX Preset, shipped or the Game's own (`sfx.boing`)                                                                                                                                             |
| `feel.<role>`  | A role of the active Style Preset's Audio Feel: `jump`, `land`, `footstep`, `pickup`, `bump`, `hurt`, `uiConfirm`, `uiHover`, and the UI sound roles `uiMove`, `uiBack`, `uiOpen`, `uiClose` (M22) |

Anything else fails with TAE9802. Prefer `feel.*` for gameplay sounds: the Style Preset then decides
the character (Diorama lands with a felt thump, Storybook with a pop), and a style change needs no
code. The demo game plays `feel.jump`, `feel.land` and `feel.pickup` this way
(`apps/demo/src/systems/toy_sounds.ts`).

## Importing audio

Put `.ogg`, `.mp3` or `.wav` files under `content/source/` and run `deno task assets:import`. Each
becomes an Asset `audio.<kebab-stem>`; files with the same folder and stem form one Asset with
alternates (the loader picks the first one the browser can play, OGG before MP3 before WAV). Files
are copied unchanged and their headers read (duration, sample rate, channels; more than two
channels is TAE7112).

Playback defaults go in the sidecar's `import.audio`, the only part of a sidecar besides `aliases`
that is written by hand:

```json
{
  "type": "assetSidecar",
  "formatVersion": 1,
  "asset": "audio.garden-music",
  "import": { "audio": { "bus": "music", "loop": true, "bpm": 96, "beatsPerBar": 4 } }
}
```

The fields (`bus`, `loop`, loop points in seconds or bars, `volumeDb`, jitter, `maxVoices`,
`priority`, `caption`, `speaker`, `captionKind`) are listed in
[art-style/asset-authoring.md](art-style/asset-authoring.md#audio). Bad values are TAE7114. The
browser decodes a sound on its first use, once.

## Buses, Ducking and Mix Snapshots

Every voice plays on one **Bus**: `music`, `sfx` (the default), `ui`, `ambience` or `voice`; all
feed `master`, which has a mono stage and a gentle limiter.

```ts
const music = game.audio.mixer.bus("music");
music.volumeDb = -3; // the Game's own trim
music.muted = false;
music.effectiveDb; // after settings, Audio Feel trim, Game trim and Mix Snapshot
```

The player's volume settings (`settings.audio.volumes`, linear 0..1 per Bus), the Style Preset's
Audio Feel trims, the Game's `volumeDb` and the active Mix Snapshot add up in dB; changes ramp over
50 ms.

**Ducking** lowers one Bus while sounds play on another. By default `voice` lowers `music` by 6 dB
(attack 0.05 s, release 0.4 s). Replace the rules with `createGame({ audio: { ducking } })` or
`game.audio.mixer.setDucking(rules)`; a single stinger can duck the music with
`play(ref, { duckMusicDb: 4 })`.

A **Mix Snapshot** is a named partial mix applied with a fade. `pause` (music −6 dB, sfx and
ambience −12 dB and muffled) and `underwater` ship:

```ts
game.audio.mixer.setSnapshot("pause"); // fades over 0.3 s
game.audio.mixer.defineSnapshot("radio", { buses: { music: { lowpassHz: 3000 } } });
game.audio.mixer.setSnapshot(null);
```

### Voices

All sounds share one pool of 32 voices (16 on Quality low; `audio.maxVoices`). A sound past its own
limit (8 for imported sounds, 4 for SFX Presets) ends its oldest voice; a full pool ends the
lowest-priority voice (oldest among equals) if it is not more important than the new one, else the
new sound is refused. Default priorities: `voice` 200, `ui` 160, `sfx` 128, `ambience` 64. Music
and Ambience Beds play outside the pool. `game.audio.stats()` shows voices, steals, refusals and
decoded sounds.

## Spatial sound and the Listener

A play with `entity` or `position` is spatial: panned and attenuated by distance (`inverse`, 2 m
reference, 30 m maximum, rolloff 1; HRTF panning on Quality high). The **Listener** is:

1. the first Entity with an active `audioListener` Component (put it on the Player Character);
2. else the Audio Feel's `listener`: `target` (the camera's target, Diorama) or `cameraPlane`
   (camera x, target height, z 0, Storybook);

and it faces the camera's direction. `stereoWidth` (Storybook 0.5) narrows the panning. Positions
are computed relative to the Listener in double precision, so sound stays exact far from the origin
and Floating Origin Recenters change nothing.

An `audioSource` Component plays a sound at its Entity, looping by default:

```json
"audioSource": { "sound": "audio.garden-music", "bus": "music", "loop": true, "volumeDb": -6 }
```

It starts when the Entity appears (and `autoplay` is true) once audio runs, restarts when `sound`
changes, ramps volume and pitch changes and fades out when the Entity or Component goes. Fields:
`sound`, `autoplay`, `loop`, `bus`, `volumeDb`, `pitch`, `spatial`, `refDistance`, `maxDistance`,
`rolloff`, `caption`, `indicate`.

## Music

```ts
game.audio.music.play("audio.garden-music"); // crossfade 1.5 s, starts on the next bar
game.audio.music.play("audio.boss-theme", { sync: "beat", fadeS: 0.5 });
game.audio.music.stop({ fadeS: 2 });
game.audio.music.positionS; // seconds into the track
```

Tracks are `audio` Assets on the `music` Bus, decoded in full and played through two reserved
channels with equal-power crossfades. Loop points come from `import.audio` (seconds, or bars with
`bpm`); with `bpm` the next track starts on the current track's next beat or bar. Music is never
captioned. Streaming long tracks is deferred.

Adaptive music is the subject of its own guide, [music.md](music.md): Music Scores with Music
Layers that follow `game.audio.music.intensity` and Music Sections that switch on bar boundaries,
procedural songs of a Music Style (`game.audio.music.playStyle()`), MIDI files played through the
Toy Instruments (`playMidi("midi.shop-tune")`), recorded stems, Music Zones, and the Music Clock
that gameplay reads as the `musicTime` Resource, the `musicBeat` events and
`game.audio.music.clock.onBeat`. A track with `import.audio.bpm` drives that clock too.

```ts
game.audio.music.playStyle(); // a song of the Style Preset's Music Style
game.audio.music.intensity = 0.8; // more Music Layers from the next bar
```

## SFX Presets

An **SFX Preset** is data: up to four layers of oscillators, noise, modal or FM voices, kazoo
formants, envelopes, pitch slides, filters, arpeggios and grains. One deterministic DSP
(`renderSfx` in `@toyart/procgen/sfx`) renders it into four cached **SFX Variants**; each play picks
one and adds the preset's pitch and volume jitter, so repeats never sound identical (ADR 0093). The
renders run in the `toy-synth` AudioWorklet inside an `OfflineAudioContext` (main thread fallback,
TAE9808), never in the audio callback of a playing sound.

Sixteen ship: `plink`, `pop`, `boing`, `feltThump`, `woodClack`, `paperRustle`, `whoosh`,
`sparkle`, `bonk`, `squeak`, `uiClick`, `uiTick`, `splash`, `powerUp`, `hurt` and `plasticClick`
(see the families in [audio-style.md](art-style/audio-style.md#procedural-sfx-families)). A Game
defines its own in the Project Definition or at runtime:

```ts
const chirp: SfxPreset = {
  name: "chirp",
  doc: "A small bird chirp.",
  layers: [{
    wave: "sine",
    envelope: { attackMs: 2, sustainMs: 20, decayMs: 80 },
    pitch: { startHz: [2400, 3200], slideTo: 1.4 },
  }],
  jitter: { pitch: 0.06, volumeDb: 2 },
};
defineProject({ /* ... */ sfxPresets: [chirp] }); // or game.audio.sfx.define(chirp)
game.audio.play("sfx.chirp");
```

Invalid presets fail with TAE7950 (the path of the bad value); a Game preset may not reuse a
shipped name (TAE9807). `game.audio.sfx.render(name, { seed })` returns the samples for tools and
tests.

### Tweaking a preset live

In a dev build open the console (Backquote) and try:

```text
audio.sfx boing {"layers":[{"wave":"sine","envelope":{"attackMs":2,"sustainMs":40,"decayMs":500},"pitch":{"startHz":120,"slideTo":4}}]}
```

`audio.sfx <name> [json patch]` merges the patch into the preset, defines it (as `boingTweak` for a
shipped preset) and plays it. Objects merge key by key and arrays of objects such as `layers` merge
element by element, so the example above changes boing's first layer and keeps the others; any other
array (a `[min, max]` range, for example) is replaced whole. To drop layers, define a full preset. `audio.play <soundRef>`, `audio.snapshot <name|none>` and
`audio.stats` are the other audio commands.

## Reverb Zones and Ambience Zones

A **Reverb Zone** changes the reverb while the Listener is inside:

```json
"reverbZone": { "shape": "box", "size": { "x": 4, "y": 3, "z": 4 }, "falloff": 1.5, "preset": "cave" }
```

Presets `toyBox`, `room` and `cave` use synthesized impulse responses; `wet` (−1 = the preset's)
and `lowpassHz` (muffles `sfx`, `ambience` and `voice`) are optional; `priority` decides between
overlapping zones. Outside every zone the Audio Feel's reverb applies. Changes crossfade over
0.5 s.

An **Ambience Zone** gives an area its background: an **Ambience Bed** (a looping sound on the
`ambience` Bus, louder the deeper the Listener is inside) and up to eight **Ambience Emitters**
(one-shots fired at random intervals at random points around the Listener):

```json
"ambienceZone": {
  "size": { "x": 30, "y": 8, "z": 30 },
  "bed": "audio.garden-bed",
  "bedVolumeDb": -6,
  "emitters": [{ "sound": "sfx.plink", "minIntervalS": 3, "maxIntervalS": 8, "volumeDb": -14 }]
}
```

Emitters are seeded by the zone's Stable ID, so a Level sounds the same each time. Both zones are
evaluated against the Listener each Frame; they need no physics.

## Impacts

`impactSound` makes a body sound when it hits things:

```json
"collider": { "shape": { "kind": "box", "size": { "x": 0.5, "y": 0.5, "z": 0.5 } }, "impactThreshold": 1 },
"impactSound": { "surface": "auto" }
```

The **Surface** picks the sound: `felt` → `sfx.feltThump`, `wood` → `sfx.woodClack`, `plastic` →
`sfx.plasticClick`, `ceramic` → a higher, longer clack, `paper` → `sfx.paperRustle`, `gelWater` →
a soft `sfx.splash`, `metal` → `sfx.bonk`. `auto` derives it from `mesh.family` (felt and fabric
are felt, vinyl and glossy plastic are plastic, and so on); `sound` overrides it with any Sound
Reference. Harder hits play louder (up to `volumeDb`, 24 dB range between `minForce` and
`maxForce`) and slightly higher; a body sounds once per new contact, at most every `cooldownMs`.

Impacts come from physics `contactImpact` events, which a collider only sends with an
`impactThreshold` above 0; the engine warns with TAE9028 when an `impactSound` body has none.

## Captions and accessibility

A **Caption** is a String Table key on a sound: `play(ref, { caption, speaker })`, `audioSource.caption`,
`import.audio.caption` or an SFX Preset's `caption`. Each captioned voice sends a Caption cue
(`game.audio.onCaption`) that the engine shows in the **Subtitles** (`ui.subtitles`): speech as
"Speaker: text", sounds as "[text]", at most three lines, each also announced to screen readers.
Spatial captioned sounds (or any with `indicate`) also show a **Sound Cue Indicator**
(`ui.soundCues`): an arrow near the screen edge pointing where the sound comes from.

The player's settings control all of it:

| Setting                            | Default       | Effect                                   |
| ---------------------------------- | ------------- | ---------------------------------------- |
| `audio.volumes.<bus>`              | 1 (music 0.8) | Linear volume per Bus, `master` included |
| `audio.mono`                       | false         | Sums both channels (one-sided hearing)   |
| `accessibility.subtitles`          | true          | Speech Captions                          |
| `accessibility.captions`           | false         | Sound Captions                           |
| `accessibility.subtitleSize`       | `medium`      | `small`, `medium`, `large`               |
| `accessibility.subtitleBackground` | 0.6           | Opacity of the line plate                |
| `accessibility.soundCues`          | false         | Sound Cue Indicators                     |

Caption every gameplay-critical sound (a hazard nearby, a pickup, damage) so it never depends on
hearing alone.

## Testing and measuring

- Headless tests run with audio `unavailable`: record calls on `world.resource("audio")` to check
  what a System plays (`apps/demo/src/systems/toy_sounds_test.ts`). `@toyart/audio/testing` has a
  fake `AudioContext` for engine-level tests.
- Dev and e2e builds expose `window.__toyart.audio`: `state()`, `stats()`, `recentPlays()` (the
  last 64 voice starts with key, Bus, volume, pitch and Entity), `play`, `renderPreset` (hash,
  length, peak and the render `path`, `"worklet"` or `"main"`), `measureDucking`, `measureMono` and
  `defineSfx`. `stats().sfxWorklet` says whether SFX render through the AudioWorklet. The sandbox's `apps/sandbox/e2e/audio.e2e.ts`
  uses them in the sound garden; `audio_heap.e2e.ts` checks that 60 s of play do not grow the heap.
- `renderSfx` is deterministic: the same preset, seed, sample rate and variation give the same
  samples in Deno and in the worklet (`apps/sandbox/e2e/sfx_preset_hashes.json` pins them).

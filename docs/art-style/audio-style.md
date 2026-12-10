# Audio Style

Toy-art audio is **whimsical, acoustic and toy-like**: small wooden and metal mallet instruments, music boxes, plucked
strings, little flutes, kazoo, soft pads and hand percussion. Sound effects are plinks, pops, boings, felt thumps,
wooden clacks and paper rustles. Nothing harsh, distorted, gritty or realistic-violent. Implementation lives in
`@toyart/audio` (mixer, spatial audio, music playback, MIDI via synth) and `@toyart/procgen` (SFX synth, music sequencer).

> Status (M14): the mixer, voices, spatial audio, music playback, zones, impacts, captions and the SFX synth with the
> families below are implemented; the guide is [docs/audio.md](../audio.md). The SFX families ship as SFX Presets
> (`sfx.plink`, `sfx.boing`, ... in `@toyart/procgen/sfx`, `shipped_sfx_presets.ts`, plus `sfx.plasticClick` for
> plastic impacts); the Audio Feel fields are part of the Style Presets (`presets/*.style.json`). Playback settings of
> imported sounds (Bus, loop, tempo, jitter, Caption) are written in the sidecar's `import.audio`
> ([asset-authoring.md](asset-authoring.md#audio)).
>
> Status (M15): procedural music, adaptive layers, the Music Clock with beat events and MIDI playback are implemented;
> the guide is [docs/music.md](../music.md). The sequencer, the Music Styles, the Toy Instruments and the General MIDI
> mapping live in `@toyart/procgen/music` (`generate_song.ts`, `shipped_styles.ts`, `toy_instruments.ts`, `gm_map.ts`
> under `packages/procgen/src/music/`); the conductor, note scheduler, Pitch Zone bank, stems and beat listeners in
> `@toyart/audio` (`packages/audio/src/music/`), the MIDI parser in `packages/audio/src/midi/`. Two of the style ids
> below ship, `cozy-village` and `bouncy-meadow` (see [Shipped Music Styles and Toy Instruments](#shipped-music-styles-and-toy-instruments)); the others are targets for Games and later milestones.
> Stingers and World Transformation music changes come later (STY-06).

## Instrumentation

| Role              | Primary timbres                                                                   | Synth voice type (procedural)                                      | Notes                              |
| ----------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------- |
| Lead melody       | marimba, xylophone, ocarina-like flute, recorder-like flute, whistle              | `modal` (wood bars), `flute` (sine + breath noise)                 | Mid–high register (C4–C6)          |
| Sparkle / counter | glockenspiel, music box, celesta-like bells, toy piano                            | `fm` (ratio 3.5–7, fast decay)                                     | High register (C5–C7), sparse      |
| Harmony / pads    | soft synth pad, accordion-like reed, warm organ                                   | `pad` (detuned saw/triangle, LP 1.5–3 kHz, slow attack 200–600 ms) | Low in the mix                     |
| Bass              | pizzicato upright bass, tuba-like, soft synth bass                                | `pluck` (Karplus-Strong) or `sine+sub`                             | Short notes, bouncy                |
| Rhythm (pitched)  | pizzicato strings, ukulele/banjo-like plucks, toy piano chords                    | `pluck`                                                            | Off-beat chops give bounce         |
| Percussion        | shakers, woodblock, claves, tambourine, bongos, soft kick, finger snaps, triangle | `perc` (filtered noise + pitched body)                             | No harsh trap hats, no huge snares |
| Comic color       | kazoo, slide whistle, boing spring, cuica-like squeak                             | `kazoo` (saw + formant buzz), `slide`                              | Accents only, not a constant layer |

Avoid: distorted guitars, heavy sub-bass drops, aggressive supersaws, realistic gunshots/explosions, horror drones.

## Tempo, key and scale by mood

The **style id** is the sequencer style name used by `AudioFeel.musicStyle`, level files and transformation events.

| Mood             | Style id        | BPM     | Mode / scale                                           | Feel / swing                  | Typical instruments                                            | Preset bias |
| ---------------- | --------------- | ------- | ------------------------------------------------------ | ----------------------------- | -------------------------------------------------------------- | ----------- |
| Cozy village     | `cozy-village`  | 84–100  | Major, major pentatonic                                | light swing 55 %              | marimba, ukulele, soft pad, shaker                             | Diorama     |
| Exploration      | `exploration`   | 96–112  | Lydian, major                                          | straight                      | flute, pizzicato, glockenspiel, bass pluck                     | Diorama     |
| Bouncy platform  | `bouncy-meadow` | 112–132 | Major, Mixolydian                                      | bouncy, swing 58 %            | xylophone, glockenspiel, tuba bass, felt drums, kazoo ostinato | Storybook   |
| Sky / floaty     | `sky-floaty`    | 90–104  | Lydian, major 7th chords                               | straight, airy                | music box, pad, harp-like pluck                                | both        |
| Underground/cave | `cave`          | 80–96   | Dorian, natural minor (gentle)                         | sparse                        | marimba low, bongos, soft pad                                  | both        |
| Danger (toy)     | `toy-danger`    | 128–150 | Harmonic minor, Phrygian dominant (playful, not scary) | driving 8ths                  | pizzicato ostinato, low brass-like, toms                       | both        |
| Night / calm     | `night-calm`    | 70–88   | Major pentatonic, Mixolydian                           | loose: humanize timing ±20 ms | music box, celesta, soft flute                                 | Diorama     |
| Victory jingle   | `victory`       | 120–140 | Major, ends on I with added 6th or 9th                 | —                             | full ensemble, glock run, cymbal swell                         | both        |

Swing % = the first 8th note's share of each beat (50 % = straight, 66 % = full triplet swing).

Default keys favor bright, easy keys: C, F, G, D, B♭ major. Chord progressions: I–V–vi–IV, I–IV–V–IV, I–vi–ii–V,
ii–V–I, I–♭VII–IV (Mixolydian lift). Phrases are 4 or 8 bars.

## Per-preset audio defaults (`AudioFeel`)

| Field / topic      | Diorama                                                           | Storybook                                                                             |
| ------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `musicStyle`       | `cozy-village`                                                    | `bouncy-meadow`                                                                       |
| `reverb`           | decay 0.9 s, wet 0.14 (a toy room seen from above)                | decay 0.6 s, wet 0.10 (drier, punchier)                                               |
| `buses` (dB trims) | music 0, sfx 0, ui 0, ambience 0                                  | music +1, sfx 0, ui 0, ambience −3                                                    |
| SFX character      | softer: `feltThump`/`woodClack` footsteps, pitch jitter as listed | bouncier: `boing` jumps, `pop` landings, pitch +2 semitones on combo chains           |
| Beat events        | emitted, rarely used (ambient props may sway to them)             | drive `beatBop` props on every beat ([storybook.md](storybook.md#living-environment)) |
| Transformation     | —                                                                 | `world` layer swaps timbres on the next bar; stinger on the next beat                 |
| `listener`         | `target` (the camera target)                                      | `cameraPlane` (camera x, target y, z 0)                                               |
| `stereoWidth`      | 1                                                                 | 0.5                                                                                   |
| `sfx.roles`        | land and footstep `feltThump`, jump `boing`, pickup `plink`       | land `pop`, footstep `woodClack`, jump `boing`, pickup `plink`                        |

In code the SFX character is the Audio Feel's `sfx.roles` table: gameplay plays `feel.jump`, `feel.land`,
`feel.footstep`, `feel.pickup`, `feel.bump`, `feel.hurt`, `feel.uiConfirm` and `feel.uiHover`, the engine plays the UI sound
roles `feel.uiMove`, `feel.uiConfirm`, `feel.uiBack`, `feel.uiOpen` and `feel.uiClose` for menu events, and the active Style
Preset decides which SFX Preset answers (`sfx.pitchSemitones` shifts every SFX Preset).

## Procedural music rules (`@toyart/procgen` sequencer)

| Rule      | Default                                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Structure | Pattern-based: 4-bar patterns per layer, sections of 8–16 bars (A, A', B, A)                                                                                                   |
| Melody    | 70 % stepwise motion, 25 % thirds, ≤ 5 % leaps > 5th; land on chord tones on beats 1 and 3                                                                                     |
| Rhythm    | Lead on 8ths/quarter notes with syncopation on the "and" of 2 or 4; ≤ 1 rest bar per 4                                                                                         |
| Range     | Lead within an octave plus a 4th; bass C2–C3; sparkle above the lead                                                                                                           |
| Humanize  | timing ±8 ms, velocity ±10 %, slight swing per mood table                                                                                                                      |
| Seeding   | Same seed + same style rules = same song on one client (cosmetic: need not be bit-identical across clients)                                                                    |
| Variation | Every 8 bars mutate 1 of: lead rhythm, sparkle pattern, chord voicing, percussion fill                                                                                         |
| MIDI      | Imported MIDI plays through the procedural synth; General MIDI programs map to voice types (mallets → `modal`/`fm`, strings plucked → `pluck`, pads → `pad`, flutes → `flute`) |

## Adaptive music layering

Music is built from **vertical layers** (stems) that fade in/out, plus **horizontal sections** that switch on bar
boundaries.

| Layer     | Content                         | Typical activation                                       |
| --------- | ------------------------------- | -------------------------------------------------------- |
| `base`    | pad + bass                      | always on                                                |
| `rhythm`  | percussion + plucked chops      | player moving / any gameplay                             |
| `melody`  | lead                            | exploration, after 4 bars in an area                     |
| `sparkle` | glock / music box countermelody | near collectibles, secrets, after a pickup streak        |
| `tension` | ostinato + low brass-like       | enemies within 10 m, timer < 30 s                        |
| `world`   | alternate instrument set        | world transformation events (swap timbres, same harmony) |

| Transition parameter | Default                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| Layer fade           | 2 bars in, 1 bar out (equal-power)                                                                           |
| Section switch       | quantized to next bar (stingers to next beat)                                                                |
| Stinger ducking      | music −4 dB for stinger length + 200 ms release                                                              |
| State hysteresis     | stay in a state ≥ 4 bars before switching back                                                               |
| Beat events          | `beat`, `bar`, `section` events emitted on the audio clock, latency-compensated (used by beat-bop animation) |

## Shipped Music Styles and Toy Instruments

The two shipped Music Styles (`SHIPPED_MUSIC_STYLES`) follow the mood table above:

| Style           | Preset    | BPM     | Scales                  | Swing | base      | rhythm           | melody      | sparkle        | tension     | world      |
| --------------- | --------- | ------- | ----------------------- | ----- | --------- | ---------------- | ----------- | -------------- | ----------- | ---------- |
| `cozy-village`  | Diorama   | 84–100  | major, major pentatonic | 55 %  | pad, bass | feltDrums, pluck | `marimba`   | `musicBox`     | `xylophone` | `toyPiano` |
| `bouncy-meadow` | Storybook | 112–132 | major, Mixolydian       | 58 %  | pad, bass | feltDrums, pluck | `xylophone` | `glockenspiel` | `kazoo`     | `toyPiano` |

Both draw keys from C, F, G, D and B♭, use the form A, A2, B, A in 8-bar sections, humanize by ±8 ms and ±10 %
velocity, and keep the melody at 70 % steps, 25 % thirds and 5 % leaps within 17 semitones (`cozy-village` lead
C4–C6, `bouncy-meadow` E4–E6). Progressions: `cozy-village` I–V–vi–IV, I–IV–V–IV, I–vi–ii–V; `bouncy-meadow`
I–IV–V–IV, I–♭VII–IV–I, I–V–vi–IV.

The eleven shipped Toy Instruments (`TOY_INSTRUMENTS`) cover the instrumentation table; each pitched one is an SFX
Preset rendered per 3-semitone Pitch Zone at 24 kHz:

| Instrument     | Voice                                                    | Base, range    | Held |
| -------------- | -------------------------------------------------------- | -------------- | ---- |
| `musicBox`     | `fm`, fast decay                                         | C6 (84), 72–96 | no   |
| `xylophone`    | `modal` (1, 3.93, 9.0), short decay                      | C5 (72), 60–96 | no   |
| `marimba`      | `modal` (1, 4, 9.9), longer decay                        | C4 (60), 45–84 | no   |
| `glockenspiel` | `modal` (1, 2.76, 5.4), bright, ringing                  | C6 (84), 72–96 | no   |
| `toyPiano`     | `modal` (1, 6.27, 17.55), metallic tine                  | C5 (72), 55–91 | no   |
| `kazoo`        | `kazoo`, formant near 1.1 kHz                            | C4 (60), 48–79 | yes  |
| `flute`        | sine with vibrato + band-passed pink-noise breath        | C5 (72), 60–96 | yes  |
| `pluck`        | `pluck` (Karplus-Strong), ukulele and pizzicato          | C4 (60), 40–76 | no   |
| `bass`         | `pluck` + sine sub one octave down                       | C3 (48), 28–60 | no   |
| `pad`          | two detuned `saw` layers, low-pass ~2 kHz, slow attack   | C4 (60), 36–84 | yes  |
| `feltDrums`    | kick, snare, shaker, two toms, woodblock, clap, triangle | —              | —    |

General MIDI programs map to the nearest of them (mallets → `marimba`/`xylophone`/`glockenspiel`, plucked strings and
guitars → `pluck`, basses → `bass`, organs, strings and pads → `pad`, pipes → `flute`, brass and reeds → `kazoo`,
channel 10 → `feltDrums`); the full table is in [music.md](../music.md#the-general-midi-mapping).

## Procedural SFX families

The SFX synth is sfxr-style (envelope + oscillator + pitch slide + filters) extended with three toy voices: `modal`
(tuned resonators for wood/marimba), `fm` (bells/glass) and filtered `noise` (felt/paper). Parameters are given in
physical units. Every play randomizes pitch and volume within the listed jitter so repeats never sound identical.

| Family        | Use                                    | Voice / wave                   | Attack / sustain / decay (ms) | Pitch                                                 | Shaping                                   | Jitter                 |
| ------------- | -------------------------------------- | ------------------------------ | ----------------------------- | ----------------------------------------------------- | ----------------------------------------- | ---------------------- |
| `plink`       | coin, small pickup, UI confirm         | `fm` ratio 3.5 / sine          | 1 / 10 / 180                  | 1200–2000 Hz, second note +5th after 60 ms (arpeggio) | LP 8 kHz                                  | pitch ±4 %             |
| `pop`         | bubble, spawn, balloon, item appear    | sine                           | 1 / 0 / 70                    | 400 → 900 Hz upward slide                             | HP 150 Hz, tiny noise click 5 ms at start | pitch ±8 %             |
| `boing`       | jump, spring, bounce pad               | sine or triangle               | 2 / 40 / 260                  | 180 → 520 Hz slide, vibrato 12 Hz depth 6 %, slowing  | LP 4 kHz                                  | pitch ±5 %             |
| `feltThump`   | footsteps on grass, soft landing, bump | `noise` (pink) + sine body     | 2 / 0 / 90                    | body 90–140 Hz, fast drop −40 %                       | LP 900 Hz (felt), 1.6 kHz (foam)          | pitch ±10 %, vol ±2 dB |
| `woodClack`   | footsteps on wood, block hit, door     | `modal` 3 modes (1, 2.76, 5.4) | 0.5 / 0 / 120                 | 500–900 Hz fundamental                                | HP 200 Hz                                 | pitch ±6 %             |
| `paperRustle` | menus opening, leaves, paper-craft     | `noise` (white), 3–6 grains    | grains 15–40 ms over 250 ms   | —                                                     | BP 3–6 kHz, Q 1.5, random grain gaps      | grains random          |
| `whoosh`      | dash, swing, fast move                 | `noise`                        | 60 / 40 / 160                 | —                                                     | BP sweep 600 → 2500 Hz, Q 2               | sweep ±15 %            |
| `sparkle`     | magic, secret, collectible shine       | `fm` ratio 7, 4–6 notes        | 1 / 0 / 300 each              | ascending pentatonic run C6–E7, 40 ms apart           | reverb send +6 dB                         | note order shuffle     |
| `bonk`        | hit enemy, bump head, error            | square duty 0.3 + `modal`      | 1 / 20 / 140                  | 320 → 200 Hz                                          | LP 2.5 kHz                                | pitch ±5 %             |
| `squeak`      | toy squeeze, small creature            | `kazoo` / saw + formant        | 5 / 60 / 120                  | 900 → 1400 → 1000 Hz                                  | formant 1.2 kHz                           | pitch ±8 %             |
| `uiClick`     | button press                           | `modal` 1 mode                 | 0.5 / 0 / 40                  | 1800 Hz                                               | HP 600 Hz                                 | pitch ±3 %             |
| `uiTick`      | hover, slider step                     | sine                           | 0.5 / 0 / 25                  | 2600 Hz                                               | —                                         | pitch ±2 %             |
| `splash`      | gel water entry                        | `noise` + `pop` bubbles        | 5 / 30 / 300                  | bubbles 500–1200 Hz, 3–6 pops                         | LP 3 kHz, gloopy wobble 8 Hz              | bubble count random    |
| `powerUp`     | upgrade, level up                      | triangle arpeggio              | 2 / 30 / 80 per note          | major arpeggio 1-3-5-8 over 2 octaves, 50 ms steps    | slight chorus                             | root ±2 semitones      |
| `hurt`        | damage (never violent)                 | square + slide                 | 1 / 30 / 200                  | 600 → 250 Hz with 20 Hz vibrato                       | LP 2 kHz                                  | pitch ±5 %             |

Material-aware footsteps: the surface material family selects the family (`felt` → `feltThump`, `wood` →
`woodClack`, `ceramic` → `woodClack` with fundamental ×1.8 and decay ×1.5, `paper` → `paperRustle`, `gelWater` →
`splash` scaled ×0.4). Physics impacts use the same mapping as Surfaces (`impactSound`, M14 §12), with `plastic` →
`plasticClick` and `metal` → `bonk` ×1.3; louder and slightly higher the harder the hit.

## Mixing guidance

| Bus      | Target level                             | Notes                                                  |
| -------- | ---------------------------------------- | ------------------------------------------------------ |
| Master   | integrated −16 LUFS, true peak ≤ −1 dBTP | Gentle limiter on master                               |
| Music    | ~ −22 LUFS while gameplay is active      | Sits under SFX; rises 3 dB in menus/cutscenes          |
| SFX      | peaks −10 to −6 dBFS                     | Player actions loudest; ambient creatures −12 dB lower |
| UI       | peaks −14 dBFS                           | Short, dry (reverb send ≤ 5 %)                         |
| Ambience | ~ −28 LUFS                               | Birds, wind, water loops; stereo                       |

| Topic              | Default                                                                                                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reverb             | Small "toy box" room: decay 0.8 s (0.6–1.2 s), pre-delay 10 ms, wet 12 % on SFX, 18 % on music sparkle layer                                                                                                         |
| Spatial audio      | `PannerNode` HRTF on high quality, equal-power on low; distance model `inverse`, refDistance 2 m, maxDistance 30 m, rolloff 1                                                                                        |
| Diorama listener   | Listener at the camera target (player), not the camera, so off-screen sounds stay audible                                                                                                                            |
| Storybook listener | Listener at camera X, z = 0; panning reduced to 50 % width so stereo is gentle                                                                                                                                       |
| Ducking            | Stingers and important pickups duck music by 4 dB (attack 20 ms, release 300 ms)                                                                                                                                     |
| Voice limits       | one voice pool of 32 voices (16 on Quality low) shared by every Bus but music and Ambience Beds; each SFX Preset limited to 4 with oldest-steal, imported sounds to 8                                                |
| Formats            | Imported: OGG (preferred), MP3, WAV; SFX mono 48 kHz, music stereo 48 kHz (see [asset-authoring.md](asset-authoring.md#audio))                                                                                       |
| Accessibility      | Every gameplay-critical event (hazard nearby, pickup, damage) has a distinct SFX family so it never depends on color alone; an optional "visual sound cues" HTML overlay shows direction icons for off-screen sounds |

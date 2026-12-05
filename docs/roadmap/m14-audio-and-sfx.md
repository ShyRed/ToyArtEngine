# M14 Audio and Procedural SFX

**Status:** done · **Depends on:** [M02](m02-physics-and-controllers.md), [M05](m05-ui-layer.md) · **Features:** 15 · [Roadmap](README.md)

## Goal

Toy-like sound everywhere: a Web Audio mixer with buses and ducking, spatial sound attached to Entities,
streamed music, an `AudioWorklet` synth with sfxr-style toy presets (plinks, boings, felt thumps), and
physics contacts that make material-appropriate sounds. Captions and audio accessibility options ship
with it.

## Why now

Procedural SFX are priority 2 of the procedural systems ([ADR 0017](../adr/0017-critical-server-cosmetic-client-generation.md)). Audio depends only on the ECS, physics
events and the UI layer, so this milestone can run in parallel with M06-M13 if capacity allows; the
numbering is the default serial order, not a hard dependency.

## Scope

| Area             | Feature IDs                     | Notes                                                                                               |
| ---------------- | ------------------------------- | --------------------------------------------------------------------------------------------------- |
| Mixer and voices | AUD-01, AUD-02, AUD-03, AST-05  | Context unlock/suspend, buses + ducking + snapshots, 32 voices with stealing, OGG/MP3/WAV loaders   |
| Space and music  | AUD-04, AUD-05, AUD-10, AUD-11  | Panner sources (Floating Origin aware), streamed music with loop points, reverb zones, ambient beds |
| Synth and SFX    | AUD-08, PROC-13, AUD-12, STY-11 | Worklet synth, toy SFX presets with per-play variation, physics-driven impacts, audio feel profile  |
| Accessibility    | AUD-13, A11Y-05, A11Y-10        | Caption IDs, subtitles (3 sizes, background opacity), mono toggle, visual direction indicators      |

## Deliverables

- `packages/audio` (mixer, voices, spatial, music, synth worklet) and SFX presets in `packages/procgen`.
- Audio feel profiles in the Diorama and Storybook Style Presets.
- Sandbox "sound garden" Level: bouncing toys on felt, wood and plastic, an ambience zone, a cave reverb zone.

## Delivered

`@toyart/audio` with `game.audio` (lifecycle, Buses, Ducking, Mix Snapshots, the voice pool, spatial
sound, music), 16 shipped SFX Presets in `@toyart/procgen/sfx` rendered through the `toy-synth`
AudioWorklet, Reverb Zones, Ambience Zones, impact sounds by Surface, Audio Feel v2, Captions,
Subtitles, mono and Sound Cue Indicators in settings v2, the `audio` Asset type with alternates, and
the sandbox sound garden. The guide is [docs/audio.md](../audio.md); the binding contract with every
deviation is [m14-runtime-api.md](../architecture/m14-runtime-api.md), its exit criteria map to tests
in §19.1, and ADRs 0092-0095 record the decisions.

## Exit criteria

- Audio starts only after the first user gesture and suspends when the page is hidden (Playwright test).
- Voice allocator unit tests (headless): the 33rd voice steals the lowest-priority voice; per-sound limits hold.
- Rendering each toy preset in an `OfflineAudioContext` with the same params and seed gives identical buffers.
- Music on the `music` bus ducks by 6 dB while a `voice` sound plays (measured RMS in an offline render).
- Dropping a felt, a wood and a plastic toy plays three distinct impacts whose volume scales with impact force.
- Captioned SFX show subtitles; mono mode sums channels; directional indicators appear for spatial sounds.
- Sound playback adds no main-thread allocations per frame in the sound garden Level (heap stable over 60 s).

## Demo

The sound garden: knock over a tower of toy blocks, walk into the cave to hear reverb change, tweak a
"boing" preset live from the dev console.

## Feature status

From the [M14 runtime API contract](../architecture/m14-runtime-api.md), confirmed against the
code and tests on the milestone branch (deviations are Implementation notes in the contract).
Deferred parts follow contract §21.

| Feature | Status                                                                                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-01  | Implemented (state machine, unlock on the first gesture, suspend while hidden, lazy runtime; `audio_lifecycle_test.ts`, `audio_facade_test.ts`, `audio.e2e.ts`)                                                      |
| AUD-02  | Implemented (six Buses, scheduled Ducking, Mix Snapshots `pause` and `underwater`, limiter, reverb send; `mixer_test.ts`, `ducking_test.ts`, `duck_schedule_test.ts`, `snapshots_test.ts`, `audio.e2e.ts`)           |
| AUD-03  | Implemented (one pool of 32 voices, 16 on low, steal by key, then priority, then age, 10 ms fades; `voice_pool_test.ts`, `playback_test.ts`, `audio_alloc_test.ts`)                                                  |
| AST-05  | Implemented (`audio` Asset type, OGG/MP3/WAV headers, alternates by stem, manifest v2 with migration and fixture, `selectFile`; `audio_manifest_test.ts`, `select_file_test.ts`, `audio_loader_test.ts`)             |
| AUD-04  | Implemented (`audioSource` and `audioListener`, listener-local panning that survives a Recenter, stereo width; `spatial_system_test.ts`, `listener_space_test.ts`, `audio_listener_glue_test.ts`)                    |
| AUD-05  | Implemented (`game.audio.music` with bar and beat sync, crossfades and loop points on decoded Assets; `music_player_test.ts`, `music_timing_test.ts`); streaming of long tracks deferred                             |
| AUD-10  | Implemented (`reverbZone` with generated impulse responses `toyBox`, `room`, `cave`; `reverb_zones_test.ts`, `impulse_response_test.ts`, `zone_eval_test.ts`)                                                        |
| AUD-11  | Implemented (`ambienceZone` beds and seeded emitters; `ambience_test.ts`, `zone_eval_test.ts`, `sound_garden_test.ts`)                                                                                               |
| AUD-08  | Implemented (`toy-synth` AudioWorklet, offline variant renders, main-thread fallback, live `game.audio.synth`; `toy_synth_core_test.ts`, `synth_node_test.ts`, `worklet_bundle_test.ts`, `audio.e2e.ts`)             |
| PROC-13 | Implemented (`renderSfx`, 16 shipped SFX Presets, 4 cached SFX Variants with per-play jitter, TAE7950; `render_sfx_test.ts`, `shipped_sfx_presets_test.ts`, `sfx_cache_test.ts`, `audio.e2e.ts`)                     |
| AUD-12  | Implemented (`impactSound` with Surfaces from the Material Family, force mapping, rising edge and cooldown, TAE9028; `impact_mapping_test.ts`, `impact_system_test.ts`, `audio_impact_glue_test.ts`, `audio.e2e.ts`) |
| STY-11  | Implemented (Audio Feel v2 in the Diorama and Storybook Style Presets with listener, stereo width, SFX pitch and roles; `audio_feel_values_test.ts`, `audio_quality_glue_test.ts`)                                   |
| AUD-13  | Implemented (caption cues with String Table keys, speakers and durations; `caption_cues_test.ts`, `audio_ui_glue_test.ts`)                                                                                           |
| A11Y-05 | Implemented (`ui.subtitles` with 3 sizes and background opacity, settings v2; `lazy_caption_widgets_test.ts`, `settings_format_test.ts`, `audio.e2e.ts`)                                                             |
| A11Y-10 | Implemented (mono, per-Bus volumes in settings, `ui.soundCues` direction indicators; `apply_audio_settings_test.ts`, `sound_cues_test.ts`, `audio.e2e.ts`); settings screen sliders come with UI-15                  |

## Dependencies

M02 (contact events and triggers), M05 (captions UI, localization). M04 provides the asset registry.

## Verification record

Local runs at the final state after review fixes (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright Chromium with SwiftShader).

| Command                                        | Result                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOYART_E2E=1 deno task verify`                | Pass: format check, lint, check, 4,585 TS tests, `test:alloc` (46 gates), `codegen:check`, assets checks, `procgen:preview --all`, build, `check:bundle`, 30 e2e files (one M08 test patched the Plugin list by its last entry and was fixed, then passed alone); C# format check, build, 1,311 tests           |
| `deno task check:bundle`                       | Pass: eager chunks +59.1 kB (sandbox) and +57.7 kB (demo) gzip since M05, under the 61 kB cap raised in M14                                                                                                                                                                                                     |
| `audio.e2e.ts`, `audio_heap.e2e.ts`            | Ducking −15.70 dB quiet against −21.70 dB ducked; each 3 m drop about 4 dB louder than its 1 m drop on felt, wood and plastic; the heap grew 704 KB over 60 s (limit 2 MB)                                                                                                                                      |
| `dotnet pack -c Release -o artifacts/packages` | Passed (`ToyArtEngine.Server`, `.Protocol`, `.Client`, template)                                                                                                                                                                                                                                                |
| `deno task template:smoke --mode run`          | Passed in 81 s                                                                                                                                                                                                                                                                                                  |
| Browser check                                  | Through `deno task dev`: in `?level=soundGarden` the first click unlocks audio (`running`, SFX through the worklet), the toppling blocks play Surface impacts, a captioned squeak shows its subtitle and a Sound Cue Indicator; the demo plays its pickup sound through `deno task dev:demo`; no console errors |
| `deno task template:smoke --mode aot`          | Not run locally (no Visual Studio C++ tools); left to the CI `template-aot` job                                                                                                                                                                                                                                 |

The exit criteria map to their tests in §19.1 of the
[M14 runtime API contract](../architecture/m14-runtime-api.md).

## Open issues

- Nobody has listened to the 16 shipped SFX Presets, the Audio Feel profiles or the sound garden on
  real speakers; tests check numbers only (peak, length, pinned hashes, RMS). Tuning by ear is a
  manual check, and changing a preset means updating its pinned hash and the generated worklet.
- The eager chunks grew to +59.1 kB gzip since M05; the cap went from 45 kB to 61 kB with the
  reason in `apps/sandbox/check_production_bundle.ts`, after the runtime, the SFX Generators, the
  Listener, impact and caption glue and the runtime-only errors moved behind `import()`. What stays
  eager is the `audio` Resource facade, the Components, the Audio Feel format and the caption widget
  facades. The next milestone that adds startup code needs another lazy split or a budget decision.
- Long music is decoded whole (exact loop points, bar-synced changes); streaming through a media
  element is deferred (contract §21).
- AudioWorklet timing on Safari and mobile is untested; the main-thread fallback renders the same
  samples but only pumps on Frames.
- `playback.ts`, `audio_facade.ts` and `music_player.ts` are over the ~300-line guideline (DEV-06).
- Settings documents keep unknown top-level keys (also on `main`, not new in M14).

## Risks / open questions

- `AudioWorklet` support and timing on Safari and mobile; keep a fallback to pre-rendered buffers.
- Autoplay policies in headless CI need launch flags; keep audio tests offline-render based.
- Settings screens with per-bus volumes (UI-15) land in M16 with the other default screens.

## Related ADRs

[0018](../adr/0018-asset-formats-and-3d-first-representation.md), [0013](../adr/0013-one-style-system-two-presets.md),
[0017](../adr/0017-critical-server-cosmetic-client-generation.md). Spec: `docs/art-style/audio-style.md`.

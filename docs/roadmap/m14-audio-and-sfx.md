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

## Dependencies

M02 (contact events and triggers), M05 (captions UI, localization). M04 provides the asset registry.

## Risks / open questions

- `AudioWorklet` support and timing on Safari and mobile; keep a fallback to pre-rendered buffers.
- Autoplay policies in headless CI need launch flags; keep audio tests offline-render based.
- Settings screens with per-bus volumes (UI-15) land in M16 with the other default screens.

## Related ADRs

[0018](../adr/0018-asset-formats-and-3d-first-representation.md), [0013](../adr/0013-one-style-system-two-presets.md),
[0017](../adr/0017-critical-server-cosmetic-client-generation.md). Spec: `docs/art-style/audio-style.md`.

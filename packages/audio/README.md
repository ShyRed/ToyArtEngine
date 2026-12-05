# @toyart/audio

Web Audio playback for Games: `game.audio`, the mixer with buses, ducking and Mix Snapshots,
pooled voices, spatial sound relative to the Listener, music with bar-synced crossfades, and the
audio Components. Binding contract: `docs/architecture/m14-runtime-api.md` (ADRs 0092–0095).
Guide for Game Developers: [docs/audio.md](../../docs/audio.md); the sandbox sound garden
(`?level=soundGarden`) exercises every feature.

## Entry points

| Import                  | Loaded            | What                                                                                                                                                                             |
| ----------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/audio`         | eager             | Types, Sound References, the five Components, the clip loader, the lifecycle, the facade and `createAudioPlugin`                                                                 |
| `@toyart/audio/runtime` | lazy (first play) | `createAudioRuntime`: mixer, voice pool, spatial update, music, decode cache; the `AudioRuntimeCore` seam for sources; `audioRuntimeErrors` (TAE9803, TAE9805, TAE9807, TAE9808) |
| `@toyart/audio/testing` | tests only        | `createFakeAudioContext` (records nodes, connections and param automation) and `createFakeLifecycleEnvironment`                                                                  |

`mod.ts` never imports runtime code statically. The facade (`world.resource("audio")`) works
before the runtime exists: settings, mixer values, music requests and looping plays are kept and
handed over when the engine glue calls `audio.attach(await import("@toyart/audio/runtime"))` and
the first user gesture has created the `AudioContext`. One-shots before that return `0`.

## Lifecycle

`unavailable` (headless, no Web Audio, `audio: false`) → `locked` → `starting` → `running`, with
`suspended` while the page is hidden. The context is created inside the first `pointerdown`,
`keydown` or `touchend` listener (ADR 0092). Headless Games register the Components and the
Resource, and every play returns `0`.

## Systems

`audio.sources` and `audio.frame` run in `preRender` with the label `audio` and only delegate to
the runtime: `audioSource` voices start, follow changes and stop when the Entity goes; voices are
reaped and spatial panners get listener-space positions (float64 differences, so 1,000 km World
Positions keep precision). The per-Frame path does not allocate (`src/audio_alloc_test.ts`).

## Must NOT

- Render SFX Presets or synth notes itself (`@toyart/procgen/sfx` and the sound sources do).
- Fetch files itself: clips come through the Asset registry and the `audio` loader.
- Be imported by `@toyart/ui`; the engine glue connects captions and cue widgets.
- Put the mixer, presets or DSP into eager modules (bundle cap, contract §2.3).

## Dependencies

`@toyart/core`, `@toyart/style`, `@toyart/procgen`, `@toyart/assets` (layering in
`packages/engine/src/layering_test.ts`).

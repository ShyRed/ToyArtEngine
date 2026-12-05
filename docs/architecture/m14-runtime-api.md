# M14 runtime API contract

- Status: accepted for implementation; **binding for M14** (milestone [M14 Audio and Procedural SFX](../roadmap/m14-audio-and-sfx.md)). Where it disagrees with the M01–M13 contracts, this document wins.
- Date: 2026-12-05
- Toolchain: unchanged from M13 (Deno 2.9.5, .NET SDK 11.0.100). No new npm or NuGet package.

Several engineers implement M14 against this document **in parallel**. It fixes the audio
lifecycle, Sound References and audio Assets, the mixer, the voice pool, spatial audio, music,
the procedural SFX synth and its worklet, reverb and ambience zones, physics-driven sound, the
Audio Feel of Style Presets, captions, subtitles and sound cue indicators, the settings that
control them, the engine wiring, the sandbox sound garden, error codes and test locations. The
M01–M13 contracts stay binding for everything this document does not change. Terms follow
[CONTEXT.md](../../CONTEXT.md); the terms M14 adds are listed in §20.4.

Approach in one paragraph: **one context, one pool, rendered toy sounds.** The `AudioContext` is
created inside the first click or key press and suspended while the page is hidden; everything
that makes sound loads lazily (ADR 0092). A sound is named by one string, a Sound Reference: an
`audio.*` Asset, an `sfx.*` SFX Preset or a `feel.*` role of the active Style Preset (ADR 0094).
SFX Presets are data rendered by one deterministic DSP into a few cached variants, through the
`toy-synth` AudioWorklet in an `OfflineAudioContext` or on the main thread (ADR 0093). Every voice
takes a slot in one pool with priority stealing, goes through an optional panner fed in
listener-local coordinates (so the Floating Origin never matters), then a bus; ducking and
snapshots are scheduled gain automation (ADR 0095). Zones, ambience and physics impacts are
Components evaluated each Frame without allocations. Captions are events the engine forwards to
two new `@toyart/ui` widgets.

How to read the signatures: same rules as M01–M13 (code blocks are the public contract; MUST and
"fails with TAEnnnn" are binding and tested; **TUNED** numbers live in one named constant).

## Contents

0. Decisions at a glance
1. Invariants
2. Packages, exports, layering and file layout
3. Lifecycle (AUD-01)
4. Sound References, audio Assets and loading (AST-05)
5. Mixer: buses, ducking, snapshots, mono, reverb send (AUD-02, A11Y-10)
6. Voices and playback (AUD-03)
7. Spatial audio and the listener (AUD-04)
8. Music (AUD-05)
9. SFX Presets, the synth DSP and the worklet (AUD-08, PROC-13)
10. Reverb zones (AUD-10)
11. Ambience beds and emitters (AUD-11)
12. Physics-driven sound (AUD-12)
13. Audio Feel (STY-11)
14. Captions, subtitles and sound cues (AUD-13, A11Y-05, A11Y-10)
15. Settings v2
16. Engine wiring: options, `game.audio`, glue, Quality, automation, console
17. Sandbox sound garden, demo, template
18. Errors
19. Tests, exit criteria and CI
20. Streams, ADRs, doc updates, terms
21. Deferred

---

## 0. Decisions at a glance

| Question     | Decision                                                                                                                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lifecycle    | `AudioContext` created and resumed inside the first `pointerdown`/`keydown`/`touchend`; suspended while hidden; states `unavailable`, `locked`, `starting`, `running`, `suspended` (ADR 0092)               |
| Lazy code    | `@toyart/audio` (eager: Components, facade, lifecycle, loader) and `@toyart/audio/runtime` + `@toyart/procgen/sfx` (lazy, `import()` at Game start, not awaited)                                            |
| Sound naming | Sound Reference string: `audio.<name>` Asset ID, `sfx.<preset>`, `feel.<role>`; anything else TAE9802 (ADR 0094)                                                                                            |
| Audio Assets | Asset type `audio` (prefix `audio`, `.ogg` `.mp3` `.wav`), copied by the importer, same-stem files are `alternates`; `import.audio` playback settings in the sidecar; manifest format v2; `selectFile` hook |
| Decoding     | Loader keeps encoded bytes (`AudioClip`); the runtime decodes on first use, once                                                                                                                            |
| Buses        | `master`, `music`, `sfx`, `ui`, `ambience`, `voice`; volume (dB), mute, low-pass; master mono stage and limiter; reverb send bus                                                                            |
| Ducking      | Rules `{ trigger, target, amountDb, attackS, releaseS }` scheduled from voice lifetimes; default `voice` → `music` −6 dB (ADR 0095)                                                                         |
| Snapshots    | Named partial mixes (`volumeDb`, `lowpassHz` per bus); shipped `pause` and `underwater`; one active, faded                                                                                                  |
| Voices       | One pool: 32 (16 on Quality `low`); per-sound limit steals oldest; full pool steals lowest priority (oldest among equals) or refuses; 10 ms steal fade; music and beds outside the pool                     |
| Handles      | `play()` returns a numeric `SoundId` (0 = not played): no handle objects                                                                                                                                    |
| Spatial      | `PannerNode` per voice, positions written in listener-local coordinates (float64 differences, then float32); HRTF on Quality `high`, equal-power otherwise; `inverse`, ref 2 m, max 30 m, rolloff 1         |
| Listener     | `audioListener` Component wins; else Audio Feel `listener`: `target` (camera target) or `cameraPlane` (camera x, target y, z 0); `stereoWidth` scales lateral offsets                                       |
| Music        | Decoded tracks with loop points from `import.audio`; equal-power crossfade; start synced to `now`, next `beat` or next `bar`; two reserved channels                                                         |
| SFX synth    | `@toyart/procgen/sfx`: `SfxPreset` data, `renderSfx` deterministic DSP, 16 shipped presets (the 15 families of audio-style.md plus `plasticClick`)                                                          |
| Worklet      | `toy-synth` processor runs `renderSfx`; variants render in an `OfflineAudioContext` (preset and seed in `processorOptions`); main-thread fallback; generated bundle `worklet/toy-synth-processor.js`        |
| Variation    | 4 cached variants per preset and `SfxVariation`; per play: variant pick, pitch jitter (`playbackRate`), volume jitter (gain)                                                                                |
| Zones        | `reverbZone` (preset `toyBox`/`room`/`cave`, wet, low-pass) and `ambienceZone` (bed + emitters); shape test against the listener with style's `zoneWeight`                                                  |
| Impacts      | `impactSound` Component + physics `contactImpact`; Surface from the Component or `mesh.family`; force → volume and pitch; per-Entity cooldown                                                               |
| Audio Feel   | Style Preset v2: `audio` gains `listener`, `stereoWidth`, `sfx.pitchSemitones`, `sfx.roles`; `stylePreset` document format v2 with a migration                                                              |
| Captions     | `caption`/`speaker` String Table keys on sounds; `captionCue` events; `ui.subtitles` widget (3 sizes, background opacity); `ui.soundCues` direction indicators                                              |
| Settings     | `settings` document v2: `audio.volumes`, `audio.mono`, `accessibility.subtitles`, `captions`, `subtitleSize`, `subtitleBackground`, `soundCues`                                                             |
| Errors       | TAE98xx audio (ADR 0095); TAE7950–7959 procgen SFX; TAE7111–7114 audio import                                                                                                                               |
| Sandbox      | Level `level.sound-garden` (`?level=soundGarden`): felt, wood and plastic toys, a block tower, garden ambience zone, cave reverb zone                                                                       |

### 0.1 Checks the design rests on

- `new AudioContext()` inside a `pointerdown`/`keydown`/`touchend` handler starts `running` in
  Chromium, Firefox and Safari; `OfflineAudioContext` needs no gesture, and `decodeAudioData` works
  on it. An `AudioBuffer` is not tied to the context that made it.
- `AudioWorkletNode` accepts `processorOptions` (structured clone) at construction, delivered to the
  processor's constructor before the first `process` call, so an offline render that starts right
  after construction is deterministic. Worklet modules may be plain ES modules served from `'self'`.
- Vite emits any `new URL("<literal>", import.meta.url)` target as an asset with a hashed name and
  rewrites the URL (the vendored Basis transcoder relies on it, ADR 0067). A self-contained JS file
  needs no further processing.
- A `GainNode` with `channelCount = 1` and `channelCountMode = "explicit"` down-mixes its input to
  mono (speakers interpretation: (L + R) / 2); the destination up-mixes mono to both speakers.
- `AudioParam.setTargetAtTime`, `cancelAndHoldAtTime`/`cancelScheduledValues` and
  `setValueCurveAtTime` are sample-accurate in offline renders.
- Physics already emits `contactImpact { a, b, force, direction }` for colliders with
  `impactThreshold > 0` (M02 §4.8), and `transform.position` is the float64 World Position after
  `core.hierarchy`.

### 0.2 Considered and not adopted

Media-element streaming of long music (no sample-accurate loops or bar sync; CSP has no `blob:` in
`media-src`; deferred, §21); one AudioWorklet voice per sound (ADR 0093); per-bus voice caps and
analyser sidechains (ADR 0095); SFX Presets as a Data Document format (the 16 shipped presets are
code and Games define their own at runtime or in the Project Definition; a document format, catalog
section and editor drop come with the M16 gameplay kit if needed); physics sensors for zones (the
listener is not a physics body; a shape test against the listener is cheaper and works headless);
auto-enabling `collider.impactThreshold` from audio (audio never writes physics Components; the
engine warns instead, TAE9028).

---

## 1. Invariants

1. M01–M13 invariants hold. Every M01–M13 test, Input Recording, Visual Baseline and allocation
   gate passes unchanged; no Reference Level gains audio Components.
2. Nothing creates an `AudioContext` before the first user gesture. No sound plays while
   `document.visibilityState` is `hidden`.
3. Nothing in an eager module statically imports `@toyart/audio/runtime` or `@toyart/procgen/sfx`
   (§2.3). Headless Games load neither.
4. `@toyart/audio` imports only `core`, `style`, `procgen` and `assets`; it never imports `ui`,
   `render`, `physics`, `input`, `world`, `net` or `engine`. `@toyart/procgen/sfx` stays DOM-free
   and worker-safe (it runs in the AudioWorklet).
5. `renderSfx` is pure: the same `(preset, seed, sampleRate, variation)` gives byte-identical
   output in one build, on the main thread and in the worklet. No `Math.random` in audio or SFX
   code paths that affect samples, variant choice or jitter (cosmetic randomness comes from core's
   PRNG seeded per voice).
6. Audio is cosmetic and client-side (ADR 0017): no audio state is replicated, saved or read by
   gameplay. Components are authored data; voices, buffers and zone weights are derived state.
7. Per-Frame audio Systems allocate nothing on the main thread in steady state (PERF-05 gate,
   §19); only starting a voice creates Web Audio nodes (one `AudioBufferSourceNode`; gain, panner
   and send nodes are pooled per voice slot).
8. No main-thread task caused by audio exceeds 50 ms: SFX variants render in the worklet; the
   main-thread fallback renders at most one variant per Frame.

---

## 2. Packages, exports, layering and file layout

### 2.1 Exports

| Specifier               | File                                            | Loaded            | Contents                                                                                                        |
| ----------------------- | ----------------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------- |
| `@toyart/audio`         | `packages/audio/mod.ts`                         | eager             | Components, types, constants, `createAudioPlugin`, the facade, lifecycle, `audio` asset loader, Sound Ref parse |
| `@toyart/audio/runtime` | `packages/audio/runtime.ts`                     | lazy (`import()`) | `createAudioRuntime` and everything that touches Web Audio nodes                                                |
| `@toyart/audio/testing` | `packages/audio/testing.ts`                     | tests only        | `createFakeAudioContext` (records nodes, connections and param automation; evaluates gain timelines)            |
| `@toyart/procgen/sfx`   | `packages/procgen/sfx.ts`                       | lazy              | `SfxPreset` validation, `renderSfx`, `SHIPPED_SFX_PRESETS`, `sfxVariantSeed`, DSP building blocks               |
| (asset)                 | `packages/audio/worklet/toy-synth-processor.js` | by URL            | Generated bundle of `src/synth/toy_synth_processor.ts` (§9.5)                                                   |

`SfxPreset` and related **types** are exported from `@toyart/procgen` `mod.ts` as `export type`
(no runtime code), so eager code can type option bags.

New subpath exports are registered everywhere `@toyart/procgen/generators` is (M11 §16.1): the
package `deno.json`, Client Sync's package list, `templates/check.deno.json` and the template's
Managed Imports. The generated worklet file is part of the packed Client package.

### 2.2 Layering

`packages/engine/src/layering_test.ts` gains `audio: ["core", "style", "procgen", "assets"]`.
`overview.md` adds the edges `audio --> procgen` and `audio --> assets` and `engine --> audio`
(engine already imports `audioInfo`). `ui` does not import `audio`; the engine glue connects them
(§14.4).

### 2.3 Bundle

The eager growth cap of `apps/sandbox/check_production_bundle.ts` is 45 kB with about 1.3 kB left.
M14's eager additions are the five Components, the facade and lifecycle, the loader, the settings v2
fields and migration, the Audio Feel schema fields and migration and the two ui widgets. Each MUST
stay lean (no presets, mixer or DSP in eager modules); if the measured growth still exceeds the cap,
the integration raises `ENTRY_GROWTH_CAP_BYTES` once with a doc comment that lists what M14 added
and the measured numbers, as M10–M13 did. The two ui widgets are created lazily by `ui` (dynamic
import inside `ui.subtitles`/`ui.soundCues` first use) when that keeps them out of eager chunks.

### 2.4 File layout

```text
packages/audio/
  mod.ts, runtime.ts, testing.ts, deno.json, README.md
  worklet/toy-synth-processor.js          generated (§9.5), never hand-edited
  src/
    components/  audio_source.ts, audio_listener.ts, reverb_zone.ts, ambience_zone.ts,
                 impact_sound.ts, audio_components.ts (list + ComponentTypes augmentation)
    sound_ref.ts                 parseSoundRef, SoundRef types
    audio_types.ts               BusName, PlayOptions, AudioState, MixSnapshot, DuckRule, ...
    audio_constants.ts           TUNED constants
    audio_errors.ts              TAE98xx catalog (defineErrors)
    lifecycle/   audio_lifecycle.ts (unlock, visibility), audio_facade.ts (game.audio before and
                 after the runtime), audio_plugin.ts (createAudioPlugin, delegating Systems)
    assets/      audio_clip.ts, audio_loader.ts (selectFile, canPlayType seam)
    runtime/     audio_runtime.ts (composition), runtime_types.ts (AudioRuntimeCore seam),
                 decode_cache.ts, sound_resolver.ts
    mixer/       mixer.ts, bus.ts, ducking.ts, duck_schedule.ts (pure), snapshots.ts, master_chain.ts,
                 reverb_send.ts, impulse_response.ts (pure IR synthesis)
    voices/      voice_pool.ts (pure allocator), voice_slots.ts (pooled node chains), playback.ts,
                 jitter.ts
    spatial/     listener_space.ts (pure), spatial_system.ts, listener_pose.ts
    music/       music_player.ts, music_timing.ts (pure)
    synth/       sfx_cache.ts, offline_render.ts, synth_node.ts, toy_synth_processor.ts,
                 worklet_url.ts
    zones/       zone_eval.ts (pure), reverb_zones.ts, ambience.ts
    impact/      impact_mapping.ts (pure), impact_system.ts, surfaces.ts
    captions/    caption_cues.ts
    testing/     fake_audio_context.ts, fake_nodes.ts, gain_timeline.ts
packages/procgen/
  sfx.ts
  src/sfx/       sfx_preset.ts (types, validation), render_sfx.ts, oscillators.ts, noise.ts,
                 envelope.ts, filters.ts, modal.ts, fm.ts, kazoo.ts, grains.ts, arpeggio.ts,
                 shipped_sfx_presets.ts, sfx_seeds.ts, sfx_hash.ts (FNV-1a over Float32 bits)
packages/assets/  asset type `audio`, manifest v2, alternates, selectFile (src/ files named in §4)
tools/assets/    import_audio.ts, audio_headers.ts (+ tests and fixtures)
packages/style/  Audio Feel fields, Style Preset v2, migration, fixture (§13)
packages/ui/src/widgets/  subtitles.ts, sound_cues.ts (+ CSS in the ui stylesheet)
packages/engine/src/audio/  audio_wiring.ts, audio_listener_glue.ts, audio_settings_glue.ts,
                 audio_ui_glue.ts, audio_quality_glue.ts, impact_warnings.ts,
                 automation_audio.ts, audio_console.ts
packages/engine/src/settings/  settings v2 format, migration, fixture
tools/codegen/   (existing codegen entry) gains the worklet bundling step
apps/sandbox/content/levels/sound-garden.level.json
apps/sandbox/content/source/audio/  garden-bed.wav, garden-music.wav (+ sidecars; generated by
                 `deno task assets:generate`, §17.1)
apps/sandbox/e2e/audio.e2e.ts, audio_heap.e2e.ts
```

Files over ~300 lines are split (DEV-06). Every public symbol has a doc comment.

### 2.5 Implementation notes

- Implementation note (Integration): the streams merged in the order A, C1, C2, B1, B2. Stream B2's temporary `packages/procgen/sfx.ts` and `src/sfx/render_sfx.ts` were replaced by stream A's, and the worklet bundle was regenerated with A's DSP.
- Implementation note (Integration): `@toyart/audio/runtime` and `@toyart/audio/testing` are registered like `@toyart/procgen/sfx` (A): Client Sync's import map, `templates/check.deno.json` and the template's Managed Imports.
- Implementation note (A): `arpeggio.ts` and `grains.ts` are one file, `src/sfx/sfx_notes.ts`. Timing is in `sfx_timing.ts`, voice selection in `note_voice.ts`, layer rendering in `render_layer.ts` and validation helpers in `sfx_checks.ts` and `sfx_layer_check.ts`. The types stay in the seeded `sfx_types.ts`, so `sfx_preset.ts` holds validation only. TAE7950 has its own catalog, `sfx_errors.ts`, which `procgen_errors.ts` re-exports as `invalidSfxPreset`.
- Implementation note (A): in `sfx_checks.ts` the word "from" in a message is a template literal, because the import scan of `layering_scan_test.ts` reads that keyword followed by a quote as an import specifier.
- Implementation note (C1): the MP3 reader is `tools/assets/mp3_header.ts` and the shared types are in `audio_header_types.ts`. `audio_headers.ts` re-exports them and keeps `readAudioHeader`.
- Implementation note (B1, B2): extra files: `lifecycle/facade_mixer.ts` and `facade_parts.ts`; `runtime/` gains `bed_channel.ts`, `build_request.ts`, `default_feel.ts`, `play_overrides.ts`, `runtime_handle.ts` and `source_voices.ts`; also `voices/sound_ids.ts`, `mixer/gain_math.ts`, `sources/` (`sound_sources.ts`, `component_reads.ts`, `decibels.ts`), `synth/main_thread_render.ts`, `toy_synth_core.ts` and `sfx_presets.ts`; and `testing/fake_environment.ts` and `fake_worklet.ts`.
- Implementation note (B1): exports beyond §2.1: the audio constants, `audioErrorTemplates`, `AUDIO_SYSTEM_LABEL` and `resolveAudioOptions`. On `@toyart/audio/runtime`: `Mixer`, `MixerBus`, `VoicePool`, `DecodeCache`, `DEFAULT_AUDIO_FEEL` and the pure helpers (duck schedule, listener space, music timing, `dbToGain`/`gainToDb`).
- Implementation note (B2): there is no `tools/codegen/`, so the worklet bundling step is `tools/audio/bundle_worklet.ts`, appended to the `codegen` and `codegen:check` tasks. `packages/audio/worklet/` is excluded from fmt and lint, and the Client csproj packs `*/worklet/**`. The bundle is about 130 kB, mostly `@toyart/core` code that comes in through its `mod.ts`; it has not been narrowed.
- Implementation note (Integration): the eager bundle was measured after the streams were merged and before stream D's engine wiring. The sandbox's eager chunks are 52.4 kB above M05 and the demo's 51.0 kB, both over the 45 kB cap. `ENTRY_GROWTH_CAP_BYTES` stays unchanged here: stream D raises it once after its wiring, with the final numbers (§2.3).
- Implementation note (D1): the engine loads the runtime through one dynamic import of `packages/engine/src/audio/audio_lazy.ts`, which re-exports `createAudioRuntime` from `@toyart/audio/runtime` and the `@toyart/procgen/sfx` helpers; `audio_lazy_types.ts` describes the module's shape, so the engine has no static or type edge to it (`layering_test.ts`). The runtime, the Toy Synth host, the SFX Generators, the shipped presets, the offline measures and the sample summaries are all lazy.
- Implementation note (D1, Integration): `ENTRY_GROWTH_CAP_BYTES` went from 45 kB to 65 kB, raised once; its doc comment lists what M14 added. Measured after the final merge: the sandbox's eager chunks are 384.5 kB gzip, +60.5 kB since M05, and the demo's 373.3 kB, +59.2 kB, so about 5 kB remain for later milestones. The next candidates to make lazy are `automation_audio.ts` and the Listener and caption glue.
- Implementation note (Review fix): eager audio code that is only needed once the runtime exists moved behind the lazy entry, and `ENTRY_GROWTH_CAP_BYTES` went down from 65 kB to 61 kB. `audio_lazy.ts` now also carries `ListenerGlue`, `ImpactGlue`, the caption cue router (`CaptionRouter`) and the recent plays ring (`recent_plays.ts`). The eager half of the caption glue is `caption_settings.ts` (the settings applier's `captions` target), and `__toyart.audio` is a facade whose ring is created from the lazy entry when the first voice starts. `loadAudioLazy()` records the loaded module for `loadedAudioLazy()` before any caller's `then` runs, and `startRuntime` creates the runtime glue before it attaches the runtime, so the first Frame and caption cue behave as before; a runtime attached another way starts the load and the glue waits for it. The runtime-only audio errors (TAE9803, TAE9805, TAE9807, TAE9808) are a second audio catalog, `audio_runtime_errors.ts`, exported from `@toyart/audio/runtime`; the audio import errors (TAE7111 to TAE7114) are a second assets catalog, `packages/assets/src/audio_import_errors.ts`, that `tools/assets` imports by path. Like procgen's, the catalog tool adds both to the engine catalog (`tools/catalog.ts`), because `error_catalogs.ts` is reachable from a Game's eager graph. Measured: the sandbox's eager chunks are 383.1 kB gzip, +59.1 kB since M05, and the demo's 371.8 kB, +57.7 kB (61.8 kB and 60.5 kB before; the numbers above had grown with later review fixes).
- Implementation note (review fix): when the chunk of `ui.subtitles` or `ui.soundCues` fails to load, the calls waiting for it are dropped and the failure is logged once. Until the next `show()` retries the load, `end()` and `soundCues.update()` are dropped instead of queued, so per-Frame yaw updates never pile up.
- Implementation note (D1, removed in review): the Toy Synth AudioWorklet asset (`toy-synth-processor-*`) was at first exempt from the unreplaced `import.meta.env` check of `check_production_bundle.ts`, because Vite copies it without processing and its bundle carried core's `build_env.ts`. The review fix below narrowed the worklet's imports so it no longer contains `import.meta.env`, and the exemption (`WORKLET_ASSET_PREFIX`, `isWorkletAsset`) was removed: the worklet asset gets every check again.
- Implementation note (Review fix): the worklet bundle is now minified and about 36 kB. `toy_synth_core.ts` imports `render_sfx.ts` by file instead of the `@toyart/procgen/sfx` barrel, and the SFX DSP imports core's seed, PRNG and error helpers by file instead of the `@toyart/core` barrel, so the bundle no longer carries core's ECS, `import.meta.env` or the shipped presets. `worklet_bundle_test.ts` checks this against a 40 kB budget. The exemption above was removed.

---

## 3. Lifecycle (AUD-01)

```ts
/** Where audio is in its lifecycle (ADR 0092). */
export type AudioState = "unavailable" | "locked" | "starting" | "running" | "suspended";

/** Seams of the lifecycle, injectable for tests. */
export interface AudioLifecycleEnvironment {
  readonly window: Pick<Window, "addEventListener" | "removeEventListener"> | null;
  readonly document:
    | Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">
    | null;
  /** Default `globalThis.AudioContext`; null = unavailable. */
  readonly createContext: (() => AudioContext) | null;
}
```

- `createAudioPlugin` decides availability once: headless, `audio: false`, or no `AudioContext`
  constructor → `unavailable` forever (Systems no-op, `play` returns 0, `ready` resolves).
- Otherwise `locked`. Listeners `pointerdown`, `keydown`, `touchend` on `window`
  (`{ capture: true, passive: true }`). The first one creates the context synchronously
  (`new AudioContext({ latencyHint: "interactive" })`), calls `resume()` in the same handler,
  removes all three listeners and moves to `starting`. Keys that are not user activation
  (modifier-only presses) still count: browsers may reject the resume; the next gesture retries
  while the context is not `running` (listeners stay until `running`).
- `starting` → `running` when the runtime module has loaded **and** `context.state === "running"`
  (`statechange` listener). The runtime then starts pending loops, music, beds and autoplay sources.
- `visibilitychange`: hidden → `context.suspend()`, state `suspended`; visible → `resume()`, state
  `running` after `statechange`. Ignored before the unlock. Safari's `"interrupted"` context state
  maps to `suspended`.
- `game.audio.state` and `game.audio.onStateChange(listener)` expose it; automation reports it.

### 3.1 Implementation notes

- Implementation note (B1): before the runtime exists, only plays with `loop: true` get a pending id (SoundId slot 63 is reserved for these); other plays return 0. A `preload()` called before the runtime resolves once the runtime module has loaded; the loading and rendering happen at the unlock.
- Implementation note (B1): the engine-glue methods (`attach`, `setListenerPose`, `setQuality`, `setFeel`, `applySettings`, `handleImpacts`) live on the `audio` Resource (`AudioResource`) and are buffered until the runtime exists.
- Implementation note (Review fix): `AudioResource.dispose()` disposes the runtime, then the lifecycle, which closes the context it created (a closed context halts every node, the live worklet processors included). After dispose, `attach` is a no-op and queued loops and preloads are dropped, so nothing is built on the closed context. A `LiveSynth.start` that resolves after dispose creates no node, and a music buffer that arrives after dispose is ignored.
- Implementation note (review fix): when the lazy runtime `import()` rejects (a stale hashed chunk after a deploy, offline), the engine calls `AudioResource.fail(reason)`. Audio becomes unavailable: `state` is `"unavailable"` (also when the first gesture already moved it to `"starting"`), `available` is false, `ready` and pending `preload()` calls resolve, pending loops are dropped, a context already created is closed, gestures no longer unlock, and the next `play()` warns TAE9801 once with the reason. There is no retry; a reload loads the runtime again.

---

## 4. Sound References, audio Assets and loading (AST-05)

### 4.1 Sound References (`src/sound_ref.ts`)

```ts
/** A Sound Reference (ADR 0094): "audio.<name>" | "sfx.<presetName>" | "feel.<role>". */
export type SoundRef = string;

export type ParsedSoundRef =
  | { readonly kind: "asset"; readonly id: string } // an `audio` Asset ID
  | { readonly kind: "sfx"; readonly preset: string } // camelCase preset name
  | { readonly kind: "feel"; readonly role: SfxRole };

/** Parses a Sound Reference; fails with TAE9802 (message names the three forms). */
export function parseSoundRef(ref: string): ParsedSoundRef;
/** True when `ref` parses. */
export function isSoundRef(ref: string): boolean;
```

`sfx.` names match `/^[a-z][a-zA-Z0-9]{0,47}$/`; `feel.` roles are the `SfxRole` union (§13).
Component fields that hold a Sound Reference are `field.string` with an empty default meaning "no
sound"; validation of non-empty values runs in the Component's `validate` hook if core offers one,
else in the audio Plugin when the Entity is first seen (TAE9802 logged once per Entity, not thrown).

### 4.2 Asset type `audio` (`@toyart/assets`)

- `AssetTypeName` (core) and `ASSET_TYPES` gain `audio`; `ASSET_ID_PREFIX.audio = "audio"`;
  `ASSET_EXTENSIONS.audio = [".ogg", ".mp3", ".wav"]`; `ASSET_ID_PATTERN` and the manifest `type`
  enum include it.
- Manifest entry additions (all optional, `audio` entries only):

```ts
export interface AudioAlternate {
  readonly file: string; // imported file, like `file`
  readonly hash: string;
  readonly size: number;
  readonly mime: AudioMime;
}
export type AudioMime = "audio/ogg" | "audio/mpeg" | "audio/wav";

/** Read from the file headers by the importer. */
export interface AudioMeta {
  readonly mime: AudioMime;
  readonly durationS: number;
  readonly sampleRate: number;
  readonly channels: 1 | 2;
}

/** Hand-written in the sidecar's `import.audio`; copied to the manifest. All optional. */
export interface AudioImportSettings {
  readonly bus?: "music" | "sfx" | "ui" | "ambience" | "voice"; // default "sfx"
  readonly loop?: boolean; // default false (music: true)
  readonly loopStartS?: number;
  readonly loopEndS?: number;
  readonly bpm?: number; // 20..300
  readonly beatsPerBar?: number; // default 4
  readonly loopStartBar?: number; // used when loopStartS is absent and bpm is set
  readonly loopEndBar?: number;
  readonly volumeDb?: number; // -60..12, default 0
  readonly pitchJitter?: number; // fraction 0..0.5, default 0
  readonly volumeJitterDb?: number; // 0..12, default 0
  readonly maxVoices?: number; // 1..32, default DEFAULT_SOUND_MAX_VOICES (8)
  readonly priority?: number; // 0..255, default by bus (§6.2)
  readonly caption?: string; // String Table key
  readonly speaker?: string; // String Table key (speech)
  readonly captionKind?: "speech" | "sound"; // default: "speech" on bus voice, else "sound"
}
```

The entry gets `alternates?: AudioAlternate[]`, `meta?: AudioMeta`, and `import?` accepts
`{ audio: AudioImportSettings }`.

- The Asset Manifest document goes to **format version 2** (identity migration from 1, a v1
  fixture under `packages/assets/testdata/`, `importer` number bumped). The sidecar format accepts
  `import.audio`.

### 4.3 Import (`tools/assets/import_audio.ts`, `audio_headers.ts`)

- Sources: `content/source/**.{ogg,mp3,wav}`. Files with the same directory and stem form one
  Asset with one sidecar (`<stem>.asset.json`, the first source's name is fine; the importer
  accepts either `<stem>.ogg.asset.json` or `<stem>.asset.json` for audio).
- Preference order for `file`: OGG, MP3, WAV; the rest are `alternates`, in that order.
- Each file is copied byte for byte to `imported/<asset-id>.<ext>`; `hash`/`size` as for other
  Assets.
- Headers: WAV (`RIFF`/`WAVE`, PCM 16/24-bit or float 32, `fmt` and `data` chunks), OGG (`OggS`
  capture, Vorbis or Opus identification header: sample rate, channels; duration from the last
  page's granule position), MP3 (optional ID3v2, first MPEG frame header: sample rate, channels,
  Xing/Info frame count or CBR estimate for duration). Unreadable or unsupported → TAE7111 (names
  the file and the reason); channels > 2 → TAE7112; alternates whose durations differ by more than
  50 ms → TAE7113 (warning); `import.audio` invalid → TAE7114.
- `assets:check` covers audio like every other type.

### 4.4 Loader (`@toyart/audio`, eager)

```ts
/** An `audio` Asset's value: the chosen encoding's bytes plus metadata (ADR 0094). */
export interface AudioClip {
  readonly id: string;
  readonly bytes: ArrayBuffer;
  readonly mime: AudioMime;
  readonly meta: AudioMeta | null;
  readonly settings: AudioImportSettings;
}

/** `AssetLoader` gains (in @toyart/assets): */
interface AssetLoader<T> {
  /** Which file of `entry` to fetch (default `entry.file`); must be `file` or an alternate's file. */
  selectFile?(entry: AssetManifestEntry): string;
}

export interface AudioLoaderOptions {
  /** Default: `HTMLAudioElement.prototype.canPlayType` via a detached element; headless: () => "". */
  readonly canPlayType?: (mime: string) => "" | "maybe" | "probably";
}
export function createAudioLoader(options?: AudioLoaderOptions): AssetLoader<AudioClip>;
```

- `selectFile` returns the first of `[file, ...alternates]` whose `canPlayType` is non-empty, else
  `file`. The registry fetches that file and verifies its hash (the alternate's `hash` when an
  alternate was chosen). `gpuBytes` is 0. `dispose` drops the decoded buffer from the runtime's
  decode cache.
- The engine registers the loader in every Game (headless included), so Levels and bundles that
  reference audio Assets load headless.

### 4.5 Implementation notes

- Implementation note (Integration): `AudioMime`, `AudioMeta`, `AudioImportSettings` and `AudioAlternate` are defined in `@toyart/assets` only; `@toyart/audio` re-exports them. `AudioClip` stays in audio. `AudioAssetLoader` is `AssetLoader<AudioClip>` with a required `selectFile`, and B1's structural `AudioManifestEntryLike` was removed.
- Implementation note (B1): `AudioClipSource` gains an optional `entry(id): AssetManifestEntry | undefined`, so an Asset's defaults (bus, loop, volume) are known before its bytes arrive. `onClipDisposed` is a module-level listener set that the loader's `dispose` notifies.
- Implementation note (C1): an audio Asset accepts three sidecar names: `<first file>.asset.json`, `<stem>.asset.json`, or one named after an alternate. A first import creates the first form, and a second sidecar for the same Asset is TAE7201. Invalid `import.audio` values are reported as TAE7114 when the sidecar is parsed, before document validation.
- Implementation note (review fix): when an audio Asset's first file is deleted and an alternate becomes its first file, the sidecar named after the deleted file is not an orphan (TAE7107). It is re-paired with the source whose hash equals one of the previous entry's `alternates` hashes, or whose accepted sidecar names include the previous stem's `<stem>.asset.json`, and renamed to that source's first sidecar name. The Asset keeps its ID.
- Implementation note (C1): the manifest's `import` is the sidecar's `import.audio` as written, not merged with defaults, and is absent when the sidecar has none. `source` keeps the first source file. Audio is re-imported on every run.
- Implementation note (C1): the header readers report Opus at 48000 Hz. The MP3 reader accepts Layer III only (MPEG-1, 2 and 2.5) and also reads a VBRI frame count. Audio Assets count toward the `data` budget by encoded size.
- Implementation note (C1): the `assetSidecar` format stays at version 1; it only gains the optional `import.audio`. `.mid`/`.midi` files are their own kind and are skipped with TAE7106. The server still writes uploads manifests at format version 1, which the registry migrates; two TS call sites cast it.

---

## 5. Mixer: buses, ducking, snapshots, mono, reverb send (AUD-02, A11Y-10)

### 5.1 Types (`src/audio_types.ts`)

```ts
export const BUS_NAMES = ["master", "music", "sfx", "ui", "ambience", "voice"] as const;
export type BusName = typeof BUS_NAMES[number];
/** Buses a voice can play on (everything but master). */
export type PlayBusName = Exclude<BusName, "master">;

export interface DuckRule {
  readonly trigger: PlayBusName;
  readonly target: PlayBusName;
  /** Positive dB of attenuation while held (6 = −6 dB). */
  readonly amountDb: number;
  readonly attackS: number;
  readonly releaseS: number;
}

export interface MixSnapshot {
  readonly buses: Partial<
    Record<BusName, { readonly volumeDb?: number; readonly lowpassHz?: number }>
  >;
}

export interface BusControl {
  readonly name: BusName;
  /** The Game's own trim, dB (default 0); combined with settings, Audio Feel and snapshot. */
  volumeDb: number;
  muted: boolean;
  /** Effective gain in dB after all stages (read-only view, for the F2-style audio panel and tests). */
  readonly effectiveDb: number;
}
```

### 5.2 Graph (`mixer.ts`, `bus.ts`, `master_chain.ts`)

```text
voice: source → voiceGain → [panner] → bus.input
                         ↘ sendGain → reverb.input
bus (non-master): input → duckGain → lowpass (Biquad, 22 kHz = open) → volumeGain → master.input
master: input → volumeGain → monoStage → limiter (DynamicsCompressor: threshold −3 dB,
        knee 2, ratio 12, attack 3 ms, release 120 ms; TUNED) → destination
reverb: input → convolver A/B → wet A/B → master.input
```

Effective bus gain (dB) = settings volume (linear 0..1 → dB, 0 → mute) + Audio Feel trim (§13) +
Game `volumeDb` + active snapshot `volumeDb` (smoothed); `muted` or settings 0 → gain 0. Changes ramp
over `MIX_RAMP_S` (0.05 s, TUNED) with `setTargetAtTime`.

Built on any `BaseAudioContext`, so the same `createMixer(context, options)` serves the live
context, offline exit tests and the fake context.

### 5.3 Ducking (`ducking.ts`, `duck_schedule.ts`)

- Default rules: `[{ trigger: "voice", target: "music", amountDb: 6, attackS: 0.05, releaseS: 0.4 }]`
  (`DEFAULT_DUCK_RULES`); `AudioOptions.ducking` replaces them; `game.audio.mixer.setDucking(rules)`
  at runtime.
- Per-play ducking: `PlayOptions.duckMusicDb` (e.g. 4 for stingers and important pickups, attack
  0.02 s, release 0.3 s) adds a one-voice rule targeting `music`.
- Scheduling is pure in `duck_schedule.ts`: given the rule and the set of trigger voice intervals,
  it produces the gain events. The mixer applies them: on the first trigger voice
  `cancelAndHoldAtTime(now)` then `setTargetAtTime(dbToGain(−amountDb), start, attackS / 3)`; the
  hold lasts until the latest known end of a trigger voice (loops hold until stopped); then
  `setTargetAtTime(1, end, releaseS / 3)`. A later end re-schedules the release. Several rules on
  one target multiply.
- Offline exit test (§19): music on `music`, a `voice` sound from 1.0 s to 2.0 s; RMS of the music
  bus output (voice bus muted, which still ducks) over 1.3–1.9 s is 6 dB ± 0.5 dB below 0.2–0.8 s.

### 5.4 Snapshots (`snapshots.ts`)

- Shipped: `pause` (music −6 dB, sfx −12 dB, ambience −12 dB, sfx and ambience low-pass 1200 Hz)
  and `underwater` (sfx, ambience, voice low-pass 700 Hz, music −3 dB, music low-pass 1500 Hz).
- `AudioOptions.snapshots` adds or replaces by name; `game.audio.mixer.defineSnapshot(name, snap)`.
- `game.audio.mixer.setSnapshot(name | null, { fadeS = 0.3 })`: one active; unknown name TAE9806.

### 5.5 Mono (A11Y-10)

`game.audio.mixer.mono` (and settings `audio.mono`) switches the master mono stage between
`channelCountMode: "max"` and `channelCount: 1, channelCountMode: "explicit"`. Offline test: a
source hard-panned left renders identical left and right channels with mono on.

### 5.6 Reverb send (`reverb_send.ts`, `impulse_response.ts`)

- Impulse responses are synthesized, not shipped: stereo exponentially decaying noise with
  pre-delay and a one-pole damping per preset, seeded (`impulseResponse(sampleRate, params, seed)`
  is pure; fills two `Float32Array`s).

| Preset   | decayS                     | preDelayMs | damping (Hz) | default wet             |
| -------- | -------------------------- | ---------- | ------------ | ----------------------- |
| `toyBox` | 0.8                        | 10         | 7000         | 0.12                    |
| `room`   | 1.2                        | 15         | 5000         | 0.16                    |
| `cave`   | 2.6                        | 30         | 2500         | 0.30                    |
| `feel`   | Audio Feel `reverb.decayS` | 10         | 6000         | Audio Feel `reverb.wet` |

- Two convolvers crossfade (`REVERB_CROSSFADE_S` 0.5 s, TUNED) when the active reverb changes.
  IRs are cached per preset and context sample rate.
- Per-voice send = bus send level × active reverb wet × `PlayOptions.reverbSendDb`/preset
  `reverbSendDb`. Bus send levels: `sfx` 1, `voice` 0.6, `ambience` 0.5, `ui` 0.3 (≤ 5 % wet with
  the default wet), `music` 0 (TUNED, `BUS_REVERB_SEND`).

### 5.7 Implementation notes

- Implementation note (B1, B2): each Bus's reverb send amount is `BUS_REVERB_SEND` in `audio_constants.ts`. A voice's send gain is that amount × `reverbSendDb`. The active reverb's wet is applied on the two convolver return gains, which crossfade over 0.5 s; this equals a per-voice wet because the reverb path is linear. Impulse responses are cached per shape.
- Implementation note (Review fix): the IR cache keeps the `REVERB_IR_CACHE_SIZE` (8) most recently used shapes. While the idle convolver is still fading out from an earlier switch, `ReverbSend.apply` leaves its IR alone and returns false (replacing it would cut the tail); `ReverbZones` tries again on the next Frame. The Audio Feel's `reverb.decayS` is quantized to 0.05 s before it picks an IR, so a lerping feel builds one IR per step instead of one per Frame.
- Implementation note (Review fix): when a re-schedule finds no hold at `now` but a later one (a delayed trigger during a release whose voice ended naturally), ducking continues the release toward 1 from `now`, with the slowest release time of the target's rules, instead of holding the value until the attack.
- Implementation note (Review fix): duck rules and Mix Snapshots are checked at the API edge (`AudioOptions.ducking` and `snapshots`, `mixer.setDucking`, `mixer.defineSnapshot`). A rule needs play Buses, a finite `amountDb` and finite `attackS` and `releaseS` of at least 0. A snapshot stage needs a finite `volumeDb` and a finite `lowpassHz` of at least 0. A bad entry is dropped with TAE9809.

---

## 6. Voices and playback (AUD-03)

### 6.1 Play API

```ts
/** A playing voice; 0 means "not played" (locked, refused, unavailable). */
export type SoundId = number;

export interface PlayOptions {
  /** Default: the Asset's `import.audio.bus`, the preset's bus, else "sfx". */
  readonly bus?: PlayBusName;
  readonly volumeDb?: number; // added to the sound's own volume
  /** Playback rate multiplier (1 = original); multiplied with jitter. */
  readonly pitch?: number;
  readonly loop?: boolean;
  /** Follow this Entity's World Position (spatial). */
  readonly entity?: Entity;
  /** A fixed World Position (spatial); ignored when `entity` is set. */
  readonly position?: Readonly<Vec3>;
  /** Default true when `entity` or `position` is set. */
  readonly spatial?: boolean;
  readonly priority?: number; // 0..255
  readonly maxVoices?: number; // per-sound limit override
  readonly caption?: string;
  readonly speaker?: string;
  /** Show a sound cue indicator (§14.3) for this voice; default: spatial and captioned. */
  readonly indicate?: boolean;
  readonly delayS?: number;
  readonly reverbSendDb?: number;
  readonly duckMusicDb?: number;
  /** Variation seed; default from the voice counter through core's PRNG. */
  readonly seed?: number;
  /** SFX only: render variation (Surfaces use it, §12). */
  readonly variation?: SfxVariation;
  /** Fade-in, s (loops). */
  readonly fadeInS?: number;
}

export interface AudioApi {
  readonly state: AudioState;
  /** Resolves when the runtime has loaded (or immediately when unavailable). */
  readonly ready: Promise<void>;
  onStateChange(listener: (state: AudioState) => void): () => void;
  play(sound: SoundRef, options?: PlayOptions): SoundId;
  stop(id: SoundId, fadeS?: number): void;
  stopAll(options?: { readonly bus?: PlayBusName; readonly fadeS?: number }): void;
  isPlaying(id: SoundId): boolean;
  setVolume(id: SoundId, volumeDb: number, fadeS?: number): void;
  setPitch(id: SoundId, pitch: number, fadeS?: number): void;
  /** Loads and decodes (Assets) or renders (presets) ahead of the first play. */
  preload(sounds: readonly SoundRef[]): Promise<void>;
  readonly mixer: MixerApi;
  readonly music: MusicApi;
  readonly sfx: SfxApi;
  readonly synth: SynthApi;
  onCaption(listener: (cue: CaptionCue) => void): () => void;
  /** Voices, pool and decode stats for tests and the dev panel. */
  stats(): AudioStats;
}

export interface MixerApi {
  bus(name: BusName): BusControl;
  setDucking(rules: readonly DuckRule[]): void;
  defineSnapshot(name: string, snapshot: MixSnapshot): void;
  setSnapshot(name: string | null, options?: { readonly fadeS?: number }): void;
  readonly snapshot: string | null;
  mono: boolean;
}

export interface AudioStats {
  readonly state: AudioState;
  readonly voices: number;
  readonly maxVoices: number;
  readonly stolen: number;
  readonly refused: number;
  readonly decoded: number;
  readonly sfxVariants: number;
  readonly reverb: string; // active reverb preset name
  readonly snapshot: string | null;
}
```

- `SoundId` is `slot | (generation << 6)` (a 26-bit generation counter); stale ids are ignored.
- Before `running`: one-shots return 0; loops return an id and start at the unlock (their `delayS`
  counts from the unlock). Unavailable: every call is a no-op returning 0.
- A sound whose Asset is not loaded yet is loaded on demand: a one-shot plays when ready if that is
  within `LATE_PLAY_WINDOW_S` (0.25 s, TUNED) of the request, else it is dropped (and counted);
  loops always start when ready.
- `feel.<role>` resolves at play time through the active resolved Audio Feel; `sfx.<name>` unknown
  → TAE9803 (logged once per name, returns 0); `audio.<id>` unknown → the registry's error.

### 6.2 Voice pool (`voice_pool.ts`, pure)

```ts
export interface VoiceRequest {
  readonly key: string; // resolved sound key: Asset ID or "sfx.<name>"
  readonly priority: number;
  readonly maxPerKey: number;
  readonly now: number; // seconds
}
export type VoiceGrant =
  | { readonly kind: "free"; readonly slot: number }
  | { readonly kind: "steal"; readonly slot: number; readonly reason: "perKey" | "priority" }
  | { readonly kind: "refused" };

export class VoicePool {
  constructor(capacity: number);
  readonly capacity: number;
  readonly active: number;
  request(request: VoiceRequest): VoiceGrant;
  /** Marks the slot playing `key` from `startedAt` with `priority`. */
  occupy(slot: number, key: string, priority: number, startedAt: number): void;
  release(slot: number): void;
  setCapacity(capacity: number): readonly number[]; // returns slots to stop (lowest priority first)
}
```

Rules, in order: (1) if the key already has `maxPerKey` voices, steal the oldest of them;
(2) else a free slot; (3) else the lowest-priority voice, oldest among equals, if its priority ≤
the request's; (4) else refused. Allocation-free after construction.

Defaults: `MAX_VOICES` 32, `MAX_VOICES_LOW` 16 (Quality `low`), `DEFAULT_SOUND_MAX_VOICES` 8,
SFX Preset default 4, `STEAL_FADE_S` 0.01. Default priorities by bus: `voice` 200, `ui` 160, `sfx`
128, `ambience` 64 (`BUS_DEFAULT_PRIORITY`).

### 6.3 Slots and playback (`voice_slots.ts`, `playback.ts`, `jitter.ts`)

- Each slot owns a reusable chain (voiceGain, PannerNode, sendGain), created on first use and
  reconnected to the requested bus; only the `AudioBufferSourceNode` is new per play.
- Jitter per play from core's PRNG seeded by `seed`: `playbackRate = pitch × 2^(±pitchJitter
  fraction in semitone-equivalent)`… precisely `rate = pitch × (1 + uniform(−j, j))`, volume `+
  uniform(−vj, vj)` dB; SFX Presets add the Audio Feel `sfx.pitchSemitones`.
- Voice end: `onended` releases the slot (and ducking holds); a stolen voice fades over
  `STEAL_FADE_S` and stops.

### 6.4 Implementation notes

- Implementation note (B1): `MAX_VOICES_LIMIT` is 63. `setVolume` and `setPitch` replace the play's option value instead of adding to it. `VoicePool.setCapacity` releases the slots it removes. `AudioStats` gains `dropped`, the one-shots that became ready after the late-play window.
- Implementation note (B1, B2): in a `playRef` request, `playbackRate` is the pitch option; jitter and the Audio Feel's `pitchSemitones` apply on top.
- Implementation note (B1): V8 boxes a fractional value (or −0) passed to an `AudioParam.value` setter, so the allocation gate uses whole-number positions and keeps every source off the listener's exact position.
- Implementation note (Integration): the voice player builds its caption cues with `captionStartCue` and `captionEndCue` (§14.1).
- Implementation note (Review fix): `setVolume` and `setPitch` use `MIX_RAMP_S` for a non-finite `fadeS`, and `setPitch` ignores a non-finite pitch. `setPitch` on a one-shot moves its end and its duck hold to the latest end the rate ramp allows, so reaping never cuts it; `onended` usually frees it first. The caption cue keeps its first duration.
- Implementation note (Review fix): a one-shot whose buffer becomes ready while audio is not running is dropped and counted in `dropped` (a hidden page suspends the context and freezes its clock, so the late-play window never expires). Only loops wait for audio to run.
- Implementation note (Review fix): a stolen voice's source leaves the slot's chain. Its 10 ms fade gain starts at the level the voice had and feeds the voice's Bus input directly (dry and unpanned for those 10 ms), so the next voice's gain, panner or Bus never touches the tail. A stolen voice that had not started yet stops at once.
- Implementation note (review fix): `AudioStats` gains `sfxWorklet`, true while SFX Variants render through the offline AudioWorklet. It is false before the runtime loads, when `synthWorklet` is false, and after a fallback to the main thread (TAE9808). The sound sources expose it as `SoundSources.sfxWorklet`.

---

## 7. Spatial audio and the listener (AUD-04)

### 7.1 Components (authored, persisted, version 1)

```ts
export const AudioSource = defineComponent("audioSource", {
  doc: "Plays a sound at this Entity: an ambient loop, a machine hum, a music box.",
  fields: {
    sound: field.string({ maxLength: 128, doc: "Sound Reference (audio.*, sfx.*, feel.*)." }),
    autoplay: field.boolean({ default: true }),
    loop: field.boolean({ default: true }),
    bus: field.enum(PLAY_BUS_NAMES, { default: "sfx" }),
    volumeDb: field.number({ default: 0, min: -60, max: 12, unit: "dB" }),
    pitch: field.number({ default: 1, min: 0.25, max: 4 }),
    spatial: field.boolean({ default: true }),
    refDistance: field.number({ default: 2, min: 0.1, max: 100, unit: "m" }),
    maxDistance: field.number({ default: 30, min: 1, max: 1000, unit: "m" }),
    rolloff: field.number({ default: 1, min: 0, max: 10 }),
    caption: field.string({ maxLength: 96, doc: "String Table key; empty = none." }),
    indicate: field.boolean({ default: false, doc: "Show a sound cue indicator while playing." }),
  },
});

export const AudioListener = defineComponent("audioListener", {
  doc: "Hears for the Player: the listener sits at this Entity (oriented by the camera).",
  fields: { active: field.boolean({ default: true }) },
});
```

(The exact field-builder option names follow `@toyart/core`'s builders; the doc strings may be
reworded.) `audioSource` voices start when the Entity appears (and autoplay is true) and the state
is `running`; they stop (0.2 s fade) when it is removed or the Component is. Changing `sound`
restarts; changing volume or pitch ramps.

### 7.2 Listener pose (`listener_pose.ts`, engine glue)

```ts
export interface ListenerPose {
  /** World Position (float64). */
  readonly position: Readonly<Vec3>;
  /** Unit forward on the horizontal plane (y = 0) in world axes. */
  readonly forward: Readonly<Vec3>;
}
/** Set once per Frame by the engine glue (preRender, after the camera). */
setListenerPose(pose: ListenerPose): void; // on AudioRuntimeCore
```

Rules (engine glue, §16.3): the first Entity with an active `audioListener` → its World Position;
else Audio Feel `listener = "target"` → the camera target (the follow target's World Position, else
the camera's look-at point); `"cameraPlane"` → `(camera.x, target.y, 0)`. Forward = the camera's
forward projected to y = 0 (if degenerate, −z).

### 7.3 Panner coordinates (`listener_space.ts`, pure)

The `AudioListener` node stays at the origin facing −z, up +y. Each spatial voice's panner position
is the source's World Position minus the listener's, computed in float64, rotated into listener
space (yaw only), the lateral (x) component multiplied by Audio Feel `stereoWidth` and the vector
rescaled to the original length (so distance attenuation is unchanged), then written to
`positionX/Y/Z.value` (float32). Large World Positions therefore never lose precision, and Recenters
need no handling (Floating Origin aware by construction). Only voices whose source moved more than
1 cm or whose listener moved update (`SPATIAL_EPSILON_M`).

Panner defaults: `distanceModel "inverse"`, `refDistance 2`, `maxDistance 30`, `rolloffFactor 1`,
`panningModel` `"HRTF"` on Quality `high`, `"equalpower"` otherwise (applied on Quality change to
every pooled panner).

### 7.4 Implementation notes

- Implementation note (B1): the audio Components' dB and ms fields have no `unit`, because core has no such units; `doc` names the unit instead.
- Implementation note (D1): the Listener forward comes from the camera's used yaw as (−sin, 0, −cos) on the horizontal plane, not from a projected camera forward vector; the result is the same for the yaw-only camera rigs.
- Implementation note (D1): in `cameraPlane` mode the camera x is read through `renderer.currentView()`, which allocates; it runs only in that mode and only when no `audioListener` is active. Until the first Frame is drawn the target's x is used.
- Implementation note (Review fix): an `audioSource` loop that the pool stole, or that a Quality drop cut, is requested again on a later Frame while the Entity exists with autoplay on; the pool decides whether it gets a slot.

---

## 8. Music (AUD-05)

```ts
export interface MusicPlayOptions {
  readonly fadeS?: number; // crossfade, default 1.5
  readonly sync?: "now" | "beat" | "bar"; // default "bar"
  readonly volumeDb?: number;
  readonly loop?: boolean; // default true
  readonly startS?: number;
}
export interface MusicApi {
  play(track: SoundRef, options?: MusicPlayOptions): void;
  stop(options?: { readonly fadeS?: number }): void;
  readonly track: SoundRef | null;
  readonly playing: boolean;
  /** Seconds into the current track, NaN when none. */
  readonly positionS: number;
}
```

- A track is an `audio` Asset (an `sfx.`/`feel.` ref fails with TAE9804), played on the `music`
  bus through one of two reserved channels (A/B) outside the voice pool, decoded in full.
- Loop points: `loopStartS`/`loopEndS`, or bars (`loopStartBar`/`loopEndBar` × `beatsPerBar` ×
  60 / `bpm`), else the whole file; set on the `AudioBufferSourceNode` (`loopStart`/`loopEnd`).
- Sync: with `bpm`, the new track starts at the next beat or bar boundary of the current track's
  timeline (`music_timing.ts`, pure: `nextBoundary(startedAt, nowS, bpm, beatsPerBar, unit)`),
  accounting for loops; without a current track or without `bpm`, `now`.
- Crossfade: equal-power curves (`setValueCurveAtTime` with two preallocated 64-point curves) over
  `fadeS`, starting at the sync time; the old channel stops after the fade. Playing the current
  track again is a no-op.
- Before `running`, the request is kept and starts at the unlock. Music is never captioned.
- AUD-07's music clock and beat events are M15; `positionS` is the M14 seam.

### 8.1 Implementation notes

- Implementation note (B1): `nextBoundary(startedAt, nowS, bpm, beatsPerBar, unit, loop = null, offsetS = 0)` takes two extra optional parameters, `loop` and `offsetS`.
- Implementation note (Review fix): a track scheduled for a later beat or bar that has not started yet was never heard. A second `play` before that start drops it at once and syncs to the track still heard, which plays on until the new start. `stop()` before that start drops the scheduled track and fades the audible one from now. A channel reused while its fade-out is still under way first gets a 50 ms linear fade from its current level, and the new track starts after it. Fade-outs start from the channel's current level, so a track still fading in never jumps up.
- Implementation note (Review fix): a track with `loop: false` that reaches its end leaves the player without a current track: `playing` turns false, `track` is null, and playing it again starts it.

---

## 9. SFX Presets, the synth DSP and the worklet (AUD-08, PROC-13)

### 9.1 Preset data (`@toyart/procgen` types; validation in `@toyart/procgen/sfx`)

```ts
export type SfxWave =
  | "sine"
  | "triangle"
  | "square"
  | "saw"
  | "noise"
  | "pinkNoise"
  | "modal"
  | "fm"
  | "kazoo";
/** A number, or a [min, max] range sampled once per variant. */
export type SfxValue = number | readonly [number, number];

export interface SfxEnvelope {
  readonly attackMs: number;
  readonly sustainMs: number;
  readonly decayMs: number;
  /** Level held during sustain, 0..1 (default 1). */
  readonly sustainLevel?: number;
}
export interface SfxPitch {
  readonly startHz: SfxValue;
  /** Slide target as a ratio of the start (boing 180 → 520 Hz: 2.89; felt body drop: 0.6). */
  readonly slideTo?: number;
  /** Optional middle point ratio for three-point slides (squeak). */
  readonly slideVia?: number;
  readonly slide?: "linear" | "exponential"; // default exponential
  readonly vibratoHz?: number;
  readonly vibratoDepth?: number; // fraction of frequency
  /** Vibrato rate at the end relative to the start (boing "slowing": 0.5). Default 1. */
  readonly vibratoEndRatio?: number;
}
export interface SfxFilter {
  readonly type: "lowpass" | "highpass" | "bandpass";
  readonly hz: SfxValue;
  /** Sweep target, Hz (whoosh 600 → 2500). */
  readonly toHz?: number;
  readonly q?: number; // default 0.707
}
export interface SfxLayer {
  readonly wave: SfxWave;
  readonly gainDb?: number;
  readonly delayMs?: number;
  readonly envelope: SfxEnvelope;
  readonly pitch?: SfxPitch; // required for every wave but noise and pinkNoise
  readonly duty?: number; // square, 0.05..0.95, default 0.5
  readonly fm?: { readonly ratio: number; readonly index: number };
  readonly modes?: readonly number[]; // modal frequency ratios, 1..6 entries, first 1
  readonly formantHz?: number; // kazoo
  readonly filters?: readonly SfxFilter[]; // 0..2, in order
  readonly wobble?: { readonly hz: number; readonly depth: number }; // amplitude wobble
  /** Notes in semitones from the start pitch, one envelope each. */
  readonly arpeggio?: {
    readonly semitones: readonly number[];
    readonly stepMs: number;
    readonly shuffle?: boolean;
  };
  /** Repeats the layer as grains inside `spanMs` with random gaps and per-grain pitch. */
  readonly grains?: {
    readonly count: readonly [number, number];
    readonly lengthMs: readonly [number, number];
    readonly spanMs: number;
  };
  /** A white-noise click at the start, ms. */
  readonly clickMs?: number;
}
export interface SfxPreset {
  readonly name: string; // camelCase, the part after "sfx."
  readonly doc: string;
  readonly layers: readonly SfxLayer[]; // 1..4
  readonly jitter: { readonly pitch: number; readonly volumeDb: number };
  readonly bus?: "sfx" | "ui"; // default "sfx"
  readonly maxVoices?: number; // default 4
  readonly priority?: number;
  readonly reverbSendDb?: number;
  /** Optional caption key (accessibility, §14). */
  readonly caption?: string;
}
/** Render-time changes a Surface or caller applies (part of the cache key). */
export interface SfxVariation {
  readonly pitchScale?: number; // multiplies every frequency, default 1
  readonly decayScale?: number; // multiplies decay times, default 1
  readonly gainDb?: number; // default 0
}
```

Limits (validation, TAE7950 with the path of the bad value): ≤ 4 layers, total duration ≤
`SFX_MAX_DURATION_MS` (2000), frequencies 20–20000 Hz, Q 0.1–30, ≤ 8 arpeggio notes, ≤ 8 grains.

### 9.2 Rendering (`render_sfx.ts`)

```ts
export interface RenderSfxOptions {
  readonly seed: number; // uint32
  readonly sampleRate: number; // 8000..192000
  readonly variation?: SfxVariation;
}
/** Renders a validated preset to mono samples, peak-normalized to SFX_PEAK (0.5, −6 dBFS). */
export function renderSfx(preset: SfxPreset, options: RenderSfxOptions): Float32Array;
/** Duration in samples renderSfx will return (layers, delays, arpeggios, grains, 10 ms tail). */
export function sfxLength(preset: SfxPreset, sampleRate: number, variation?: SfxVariation): number;
/** The seed of variant `index` of `preset` (deriveSeed over the name and index). */
export function sfxVariantSeed(presetName: string, index: number): number;
/** FNV-1a over the Float32 bit patterns (tests, automation). */
export function hashSamples(samples: Float32Array): string;
export function validateSfxPreset(value: unknown): SfxPreset; // TAE7950
export const SHIPPED_SFX_PRESETS: Readonly<Record<string, SfxPreset>>;
```

DSP rules: oscillators are phase accumulators (band-limiting by PolyBLEP for square and saw);
`noise` is core's PRNG; `pinkNoise` is the Paul Kellet filter over it; `modal` sums decaying sines
at `modes × f` with decay `decayMs / ratio`; `fm` is a sine carrier with a sine modulator at
`ratio × f` and index decaying with the envelope; `kazoo` is a saw through two band-pass formants
(`formantHz`, `2.4 × formantHz`); filters are TPT state-variable filters; envelopes are linear
attack, sustain at `sustainLevel`, exponential decay to −60 dB. All math in float64, written to
Float32 at the end; no lookup tables that depend on platform `Math` precision beyond IEEE-754
`Math.sin`/`Math.exp`/`Math.pow` (deterministic per engine build, which is what the invariant
requires).

### 9.3 Shipped presets (`shipped_sfx_presets.ts`)

The 15 families of [audio-style.md](../art-style/audio-style.md#procedural-sfx-families) with
their exact voices, envelopes, pitches, shaping and jitter (`plink`, `pop`, `boing`, `feltThump`,
`woodClack`, `paperRustle`, `whoosh`, `sparkle`, `bonk`, `squeak`, `uiClick`, `uiTick`, `splash`,
`powerUp`, `hurt`), plus `plasticClick` (`modal` modes 1, 3.2, 6.1; 1400–2200 Hz; 0.5 / 0 / 60 ms;
HP 400 Hz; pitch ±6 %) for plastic impacts. `uiClick` and `uiTick` use bus `ui`; `sparkle` has
`reverbSendDb: 6`. A test renders each preset at 48 kHz with two seeds, checks peak = 0.5,
non-silence, duration within the family's envelope ±10 ms, and pins the `hashSamples` of seed 1 in
`shipped_sfx_presets_test.ts` (hashes change only with a deliberate DSP change).

### 9.4 Cache and offline render (`sfx_cache.ts`, `offline_render.ts`)

```ts
export interface SfxApi {
  /** Defines or replaces a Game SFX Preset (validated, TAE7950); invalidates its cached variants. */
  define(preset: SfxPreset): void;
  get(name: string): SfxPreset | null;
  names(): readonly string[];
  /** Renders one variant through the offline worklet path (or the fallback); for tools and tests. */
  render(
    name: string,
    options?: {
      readonly seed?: number;
      readonly variation?: SfxVariation;
      readonly sampleRate?: number;
    },
  ): Promise<Float32Array>;
}
```

- Cache key: `name | variationKey | sampleRate`; `SFX_VARIANTS` (4) variants with
  `sfxVariantSeed(name, i)`; rendered on first play (that play waits within the late window,
  §6.1), or by `preload`. A play picks variant `seed % 4`.
- Offline path: one `OfflineAudioContext(1, sfxLength, sampleRate)` per variant; `addModule` once
  per context class realm (the module URL is cached; a context needs its own `addModule`);
  `new AudioWorkletNode(ctx, "toy-synth", { processorOptions: { mode: "render", preset, seed,
  variation }, outputChannelCount: [1] })` → destination → `startRendering()`.
- Fallback (no `audioWorklet`, `addModule` rejects, or `AudioOptions.synthWorklet: false`):
  `renderSfx` on the main thread, at most one variant per Frame (queued), copied into
  `context.createBuffer`.
- Projects define presets in `defineProject({ sfxPresets })` (§16.1) or at runtime; shipped
  presets cannot be replaced, only shadowed by a Game preset of another name (TAE9807 on a clash).

### 9.5 Worklet (`toy_synth_processor.ts`, `synth_node.ts`, `worklet_url.ts`)

- Processor name `"toy-synth"`. Modes: `render` (renders one preset into an internal buffer in
  its constructor via `renderSfx` and streams it out, then outputs silence) and `live` (port
  messages `{ type: "play", preset, seed, variation, gain, atFrame }` mix rendered voices into the
  output; up to `SYNTH_LIVE_VOICES` 16, oldest dropped). The processor declares its own minimal
  ambient types for `AudioWorkletProcessor`, `registerProcessor`, `sampleRate` and `currentFrame`.
- `deno task codegen` bundles it (`deno bundle`) into `packages/audio/worklet/toy-synth-processor.js`
  with a generated-file header; `codegen:check` fails when the committed file differs. The bundle
  is normalized (LF line endings, no absolute paths) so it is identical on Windows and Linux.
- `worklet_url.ts`: `export const TOY_SYNTH_PROCESSOR_URL = new URL("../../worklet/toy-synth-processor.js", import.meta.url).href;`
- `SynthApi` (live node, created at the unlock on bus `sfx` unless told otherwise):

```ts
export interface SynthApi {
  /** Plays a preset on the live worklet node (no pool slot, no panner); 0 before running. */
  play(
    preset: string,
    options?: {
      readonly seed?: number;
      readonly gainDb?: number;
      readonly bus?: PlayBusName;
      readonly variation?: SfxVariation;
    },
  ): number;
  readonly available: boolean; // false on the fallback path
}
```

### 9.6 Implementation notes

- Implementation note (A): `sfxVariantSeed(name, index)` is `deriveSeed(0, "sfx", name, index)`. A layer may have an arpeggio or grains, not both. Unknown fields are rejected, and wave-specific fields are required (`pitch` for every wave except the noises, `fm` for fm, `modes` for modal, `formantHz` for kazoo).
- Implementation note (A): limits beyond §9.1: at most 2 filters and 6 modes; `gainDb` −60..24; `delayMs` and envelope times 0..2000; `clickMs` up to 50; `duty` 0.05..0.95; `vibratoDepth` 0..1; `vibratoHz` 0..100; slide and vibrato-end ratios up to 100; arpeggio steps ±48 semitones; fm `ratio` up to 32 and `index` up to 50; modes up to 32 with the first equal to 1; `jitter.pitch` 0..1 and `jitter.volumeDb` 0..24; `maxVoices` 1..32. `renderSfx` also validates its options (TAE7950 at `options.*`): `seed` a uint32, `sampleRate` 8000..192000, `pitchScale` 0.25..4, `decayScale` 0.1..4, `gainDb` −60..24.
- Implementation note (A): rendering choices:
  - Layer i draws its random values from `deriveSeed(seed, "layer", i)`, in the order start pitch, filter cutoffs, notes, and its noise from `deriveSeed(seed, "noise", i)`.
  - `pitchScale` scales pitches, cutoffs, sweeps and formants, but not vibrato or wobble rates; `gainDb` applies after peak normalization.
  - Slides span the whole note. A `sustainLevel` below 1 settles over 5 ms, and the decay is offset so it ends exactly at 0.
  - Mode k of a modal voice weighs 1/(k+1). Kazoo formants have Q 5, a second formant at 0.6 gain and the dry saw at 0.15.
  - Filters run on the layer's sum. Grains start in [0, spanMs − lengthMs.max] and move by ±3 semitones.
  - The click is white noise at 0.5 that fades out linearly. A preset's `jitter` is applied by the runtime at playback, never in the render.
- Implementation note (A): where the shipped presets differ from the audio-style table:
  - `sparkle` plays 6 fixed notes (shuffled), because the data model has no random note count.
  - `powerUp`'s chorus is a second triangle 10 cents up at −6 dB, and its root ±2 semitones is pitch jitter 0.12. `whoosh`'s sweep ±15 % is pitch jitter 0.15.
  - `feltThump` uses the 900 Hz felt low-pass. `splash` bubbles are 3–6 sine grains. `bonk`'s modal body uses modes [1, 2.76].
  - FM index: `plink` 2, `sparkle` 1.2. Seed-1 hashes are pinned in `shipped_sfx_presets_test.ts`, and nobody has listened to the presets yet.
- Implementation note (B2): the TUNED constants stay next to their code instead of in `audio_constants.ts` (`SFX_VARIANTS`, `SYNTH_LIVE_VOICES`, `REVERB_CROSSFADE_S`, the ambience and impact constants). Some are module-private on purpose, because V8 boxes doubles computed from imported bindings on per-Frame paths.
- Implementation note (B2): `game.audio.sfx.render` on the fallback path renders at once with `renderSfx` instead of going through the one-per-Frame queue. TAE9808 is not logged when `synthWorklet` is false.
- Implementation note (Integration): B2's local TAE9803/9807/9808 catalog (`synth_errors.ts`) was removed, and the sound sources raise `audioErrors` (TAE9803 as `unknownSfx` with `ref` `sfx.<name>`).
- Implementation note (Review fix, deviation from §9.5): the live node never runs the DSP. `game.audio.synth.play` renders the preset on the main thread with `renderSfx`, which validates the variation, so TAE7950 is thrown before anything is posted. It posts `{ type: "play", samples, gain, atFrame }` with the samples' buffer transferred, and the processor only mixes ready samples. A render takes longer than one 128-frame quantum (5.3 ms for `sparkle` at 48 kHz), which would glitch every Bus on the render thread.
- Implementation note (Review fix): `@toyart/procgen/sfx` exports `validateRenderOptions`. `SfxCache` and `SfxRenderer.render` check the variation and sample rate on the main thread, so the worklet path and the fallback both raise TAE7950, nothing is cached, and an invalid value never switches the renderer to the fallback. An offline render whose processor fires `processorerror` rejects instead of resolving silence, and does not switch to the fallback either.
- Implementation note (Review fix): limits beyond §9.1: modal mode ratios are 1..32, because a ratio below 1 would decay past the note end and be cut there. The 20..20000 Hz check also covers the vibrato range (× (1 ± `vibratoDepth`)), the highest modal mode, the FM modulator (`ratio` × the carrier) and the kazoo's second formant, so `formantHz` is at most 20000 / 2.4.

---

## 10. Reverb zones (AUD-10)

```ts
export const ReverbZone = defineComponent("reverbZone", {
  doc: "Changes the reverb (and optionally muffles) while the listener is inside.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({
      default: { x: 8, y: 4, z: 8 },
      unit: "m",
      doc: "Box size; sphere uses x as diameter.",
    }),
    falloff: field.number({ default: 1, min: 0, max: 20, unit: "m" }),
    preset: field.enum(["toyBox", "room", "cave"], { default: "room" }),
    wet: field.number({ default: -1, min: -1, max: 1, doc: "-1 = the preset's default wet." }),
    lowpassHz: field.number({
      default: 0,
      min: 0,
      max: 22000,
      doc: "0 = off; applied to sfx, ambience, voice.",
    }),
    priority: field.integer({ default: 0, min: 0, max: 99 }),
  },
});
```

- Evaluation (`zone_eval.ts`, pure, allocation-free): for each zone, the weight of the listener's
  World Position with style's `zoneWeight(zone, center, point)` semantics (box/sphere, `falloff`
  ramp, rotation from `transform`). The active zone is the highest `priority`, then highest weight,
  among zones with weight > 0; its preset becomes the reverb (crossfade §5.6) and its wet is scaled
  by the weight; no zone → `feel`. `lowpassHz` applies a mixer-level low-pass on `sfx`, `ambience`
  and `voice` lerped by weight (combined with a snapshot's by taking the lower cutoff).
- Runs once per Frame in `preRender` after the listener pose; zones are re-collected when the
  query's membership changes (no per-Frame array allocation).

### 10.1 Implementation notes

- Implementation note (B2): `style` does not export `zoneWeight`, so `zone_eval.ts` implements the same smoothstep falloff. Sphere zones treat `size.x` as the diameter, as the Component docs say; style's `zoneWeight` uses the radius. A zone's `lowpassHz` is lerped linearly in Hz from 22000 by the zone's weight.
- Implementation note (Integration): the zones and impacts read B1's Components (`component_reads.ts` derives their data types with `ComponentData`). B2's structural reads and test stand-ins were removed.

---

## 11. Ambience beds and emitters (AUD-11)

```ts
export const AmbienceZone = defineComponent("ambienceZone", {
  doc: "An area's background: a looping bed plus random one-shots around the listener.",
  fields: {
    shape: field.enum(["box", "sphere"], { default: "box" }),
    size: field.vec3({ default: { x: 20, y: 8, z: 20 }, unit: "m" }),
    falloff: field.number({ default: 3, min: 0, max: 50, unit: "m" }),
    bed: field.string({
      maxLength: 128,
      doc: "Looping Sound Reference on the ambience bus; empty = none.",
    }),
    bedVolumeDb: field.number({ default: 0, min: -60, max: 12, unit: "dB" }),
    emitters: field.list(
      field.object({
        sound: field.string({ maxLength: 128 }),
        minIntervalS: field.number({ default: 4, min: 0.1, max: 600 }),
        maxIntervalS: field.number({ default: 12, min: 0.1, max: 600 }),
        volumeDb: field.number({ default: -6, min: -60, max: 12 }),
        volumeJitterDb: field.number({ default: 3, min: 0, max: 24 }),
        minDistance: field.number({ default: 4, min: 0, max: 200 }),
        maxDistance: field.number({ default: 12, min: 0, max: 200 }),
      }),
      { maxLength: 8 },
    ),
  },
});
```

- Bed: one reserved bed channel per zone with a non-empty `bed` (outside the voice pool, ≤
  `MAX_AMBIENCE_BEDS` 4 audible, highest weights win), volume = `bedVolumeDb` + 20·log10(weight),
  ramped over `AMBIENCE_FADE_S` (1.5 s, TUNED); started when weight > 0, stopped after fading to
  0 for 2 s. A bed is non-spatial (stereo).
- Emitters: while weight > 0, each emitter fires after a uniform interval in `[min, max]` from a
  core PRNG seeded by the zone Entity's Stable ID hash and the emitter index; each fire plays its
  sound as a pool voice on `ambience` (priority 64), spatial at a random point at a random angle
  and distance in `[minDistance, maxDistance]` around the listener (y = listener y + uniform(0,
  3) m), volume `volumeDb ± volumeJitterDb` + 20·log10(weight). Allocation-free except the play.

### 11.1 Implementation notes

- Implementation note (Integration): `AudioRuntimeCore` gains `loadBuffer(sound): Promise<AudioBuffer>`, which the runtime implements through its sound resolver and decode cache, so Ambience Beds that name `audio.*` play. A bed that fails to load logs once and is not retried until the zone names another bed.
- Implementation note (B2): Ambience Emitter one-shots play with refDistance 2, maxDistance 30 and rolloff 1, whatever the emitter's distance range.

---

## 12. Physics-driven sound (AUD-12)

```ts
export const SURFACES = [
  "felt",
  "wood",
  "plastic",
  "ceramic",
  "paper",
  "gelWater",
  "metal",
] as const;
export type Surface = typeof SURFACES[number];

export const ImpactSound = defineComponent("impactSound", {
  doc: "Makes this body sound when it hits things, by Surface and impact force.",
  fields: {
    surface: field.enum(["auto", ...SURFACES], {
      default: "auto",
      doc: "auto = from mesh.family.",
    }),
    sound: field.string({
      maxLength: 128,
      doc: "Overrides the Surface's sound; empty = by Surface.",
    }),
    minForce: field.number({ default: 2, min: 0, unit: "N" }),
    maxForce: field.number({ default: 80, min: 0.1, unit: "N" }),
    volumeDb: field.number({ default: 0, min: -60, max: 12, unit: "dB" }),
    cooldownMs: field.number({ default: 90, min: 0, max: 2000, unit: "ms" }),
  },
});
```

- Surfaces (`surfaces.ts`): `felt` → `sfx.feltThump`; `wood` → `sfx.woodClack`; `plastic` →
  `sfx.plasticClick`; `ceramic` → `sfx.woodClack` with `{ pitchScale: 1.8, decayScale: 1.5 }`;
  `paper` → `sfx.paperRustle`; `gelWater` → `sfx.splash` with `{ gainDb: −8 }` (×0.4); `metal` →
  `sfx.bonk` with `{ pitchScale: 1.3 }`.
- `auto` maps the Entity's `mesh.family` (read by Component name, no render import): `felt`,
  `fabric` → felt; `wood` → wood; `vinyl`, `glossyPlastic`, `clay`, `collectible`, `emissive` →
  plastic; `ceramic`, `glassMarble` → ceramic; `paper` → paper; `gelWater` → gelWater;
  `paintedMetal` → metal; no `mesh` → plastic.
- The System reads `contactImpact` (`reads: ["contactImpact"]`, phase `postTick`, after physics).
  Per event: the sounding Entity is the one with `impactSound`; if both have one, the dynamic body
  (`rigidBody.type`), and if both are dynamic, the softer Surface (order felt < paper < gelWater <
  plastic < wood < ceramic < metal); static bodies never sound when the other has `impactSound`.
- Rising edge and cooldown: a sound plays when the pair's force crosses `minForce` upward (first
  event of a contact, or after the force fell below `minForce`) and the Entity's cooldown has
  passed. Pair state lives in a fixed table of `IMPACT_PAIR_SLOTS` (128, TUNED; oldest evicted).
- Mapping (`impact_mapping.ts`, pure): `t = clamp((force − minForce) / (maxForce − minForce), 0,
  1)`; `volumeDb = componentVolume − 24 + 24·√t`; `pitch = 0.94 + 0.12·t`; spatial at the Entity;
  priority 128; at most `IMPACT_SOUNDS_PER_TICK` 8 per Tick (strongest first).
- The engine logs TAE9028 (warn, once per Entity) when an Entity has `impactSound` but its
  `collider.impactThreshold` is 0 (no events would arrive). Physics is unchanged.

### 12.1 Implementation notes

- Implementation note (B2): a pair counts as a new contact when it had no event in the previous Tick, so `handleImpacts` must run every postTick, even with no events. Impact plays use `playRef` with `playbackRate` 0.94 + 0.12·t and the Surface's `variation`; an override `sound` plays without one.
- Implementation note (Integration): `SURFACES` and `Surface` are defined once, in `components/impact_sound.ts`; `impact/surfaces.ts` re-exports them.
- Implementation note (D1): the body facts for impacts read `rigidBody.kind === "dynamic"`; physics has no `rigidBody.type`. `engine.audioImpacts` runs in postTick after `physicsWriteback` and forwards `contactImpact` events through `handleImpacts` with pooled event records.
- Implementation note (D1): TAE9028 is checked only when the audio runtime is available, so headless Games and `audio: false` skip it; it warns once per Entity.

---

## 13. Audio Feel (STY-11)

Style Preset `version` 2 and the `stylePreset` document format 2. `AudioFeel` becomes:

```ts
export const SFX_ROLES = [
  "jump",
  "land",
  "footstep",
  "pickup",
  "bump",
  "hurt",
  "uiConfirm",
  "uiHover",
] as const;
export type SfxRole = typeof SFX_ROLES[number];

export interface AudioFeel {
  reverb: { decayS: number; wet: number }; // unchanged
  buses: { music: number; sfx: number; ui: number; ambience: number }; // dB trims, unchanged
  musicStyle: string; // unchanged
  /** NEW: where the listener sits (§7.2). */
  listener: "target" | "cameraPlane";
  /** NEW: lateral panning width 0..1 (§7.3). */
  stereoWidth: number;
  /** NEW: SFX character. */
  sfx: {
    /** Added to every SFX Preset's pitch, semitones (−12..12). */
    pitchSemitones: number;
    /** Sound Reference per role (`feel.<role>`); must be `sfx.*` or `audio.*`. */
    roles: Record<SfxRole, string>;
  };
}
```

| Field                | Diorama                                                                                                                                                               | Storybook                                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listener`           | `target`                                                                                                                                                              | `cameraPlane`                                                                                                                                                   |
| `stereoWidth`        | 1                                                                                                                                                                     | 0.5                                                                                                                                                             |
| `sfx.pitchSemitones` | 0                                                                                                                                                                     | 0                                                                                                                                                               |
| `sfx.roles`          | jump `sfx.boing`, land `sfx.feltThump`, footstep `sfx.feltThump`, pickup `sfx.plink`, bump `sfx.bonk`, hurt `sfx.hurt`, uiConfirm `sfx.uiClick`, uiHover `sfx.uiTick` | jump `sfx.boing`, land `sfx.pop`, footstep `sfx.woodClack`, pickup `sfx.plink`, bump `sfx.bonk`, hurt `sfx.hurt`, uiConfirm `sfx.uiClick`, uiHover `sfx.uiTick` |

- Migration v1 → v2 fills the four new fields with the Diorama values (fixture
  `packages/style/testdata/stylepreset_v1.stylepreset.json`, test next to the format). Shipped
  `presets/*.style.json` are rewritten at version 2; `schemas/style-preset.schema.json` regenerates.
- Blending (Style Vector, layers, zones): numbers lerp; `listener`, `musicStyle` and `sfx.roles`
  take the dominant (highest-weight) preset's value, like other non-numeric fields.
- The audio runtime reads the resolved Audio Feel through the style Resource each Frame it changes
  (style's version counter), never per play.

### 13.1 Implementation notes

- Implementation note (C2): blending needed no code. The schema walk already decodes enums to the heaviest preset's value and treats strings as discrete fields. `@toyart/style` also exports `SFX_ROLE_SOUND`.
- Implementation note (C2): only `stylePreset` documents migrate. A version-1 preset object passed straight to `registerPreset` is TAE4001. `upgradeStylePresetV1` is internal.
- Implementation note (B1): `FEEL_ROLES` in `sound_ref.ts` mirrors style's `SFX_ROLES`, so the eager audio code imports nothing from style.
- Implementation note (review fix): the engine's `FeelGlue` no longer reads `style.preset` on every version change, because that materializes the whole StylePreset each Tick of a blend. It reads the Audio Feel's numbers (and the `listener` weights) from the Style Vector. A change after 6 quiet Frames (a `style.set`, a layer push) is forwarded at once. While style keeps changing (a transition, a layer fade, a Style Zone blend), the feel is forwarded at most every 6 Frames (`FEEL_THROTTLE_FRAMES`, about 100 ms) and only when one of those numbers moved. Once the blend has been quiet for 6 Frames its final feel is forwarded. A feel equal to the last one forwarded is not sent again. A blend that leaves the Audio Feel alone allocates nothing (`audio_glue_alloc_test.ts`).

---

## 14. Captions, subtitles and sound cues (AUD-13, A11Y-05, A11Y-10)

### 14.1 Caption cues (`captions/caption_cues.ts`)

```ts
export interface CaptionCue {
  readonly id: SoundId;
  readonly kind: "speech" | "sound";
  readonly text: string; // String Table key
  readonly speaker: string | null; // String Table key
  readonly durationS: number; // voice duration (loops: until stopped, reported as Infinity)
  /** Listener-relative direction for spatial voices: yaw radians (0 = ahead, +π/2 = right), else null. */
  readonly yaw: number | null;
}
```

A voice emits one cue when it starts if it has a caption (play option, `import.audio.caption`,
preset `caption`, `audioSource.caption`). `kind` comes from `captionKind` or the bus. Listeners
registered with `game.audio.onCaption` receive cues synchronously; when a looping captioned voice
stops, a cue with `durationS: 0` and the same `id` ends it.

### 14.2 Subtitles widget (`@toyart/ui`, `widgets/subtitles.ts`)

```ts
export interface SubtitleOptions {
  readonly size: "small" | "medium" | "large"; // 1.0, 1.35, 1.75 × body font size
  readonly background: number; // 0..1 opacity of the line plate
  readonly speech: boolean; // show speech lines (subtitles)
  readonly sounds: boolean; // show sound captions
}
export interface SubtitlesWidget {
  show(
    line: {
      readonly id: number;
      readonly kind: "speech" | "sound";
      readonly text: string;
      readonly speaker?: string;
      readonly durationS: number;
    },
  ): void;
  end(id: number): void;
  configure(options: Partial<SubtitleOptions>): void;
  readonly visibleLines: number;
}
/** `ui.subtitles`: mounted in the `bottom` slot on first use. */
```

- Shows at most 3 lines (oldest leaves first); a line stays `max(durationS, 1.5) + 0.5` s (cap
  8 s for loops until `end`). Speech lines read `Speaker: text` (speaker in bold); sound captions
  read `[text]` in italics. Texts are looked up through `ui.localization.t`; changes of locale
  re-render. Each new line goes to `ui.overlay.announce` (polite). Sizes are CSS classes
  (`toy-subtitles--small|medium|large`); the plate uses `--toy-subtitle-bg-opacity`. Respects
  text scaling and reduced motion (no slide-in).

### 14.3 Sound cue indicators (`@toyart/ui`, `widgets/sound_cues.ts`)

```ts
export interface SoundCuesWidget {
  /** Shows or refreshes an indicator; yaw radians relative to the view (0 = ahead/up on screen). */
  show(
    cue: {
      readonly id: number;
      readonly yaw: number;
      readonly label?: string;
      readonly durationS: number;
    },
  ): void;
  update(id: number, yaw: number): void;
  end(id: number): void;
  setEnabled(enabled: boolean): void;
}
/** `ui.soundCues`: an overlay ring of arrows (dev-free `hud` layer). */
```

- An arrow on an ellipse inset 8 % from the screen edges, rotated toward `yaw`, with the caption
  text (if any) under it; at most 8 at once; fades after `durationS` (min 1 s). Pooled DOM nodes
  (no per-Frame allocation while updating).
- Engine glue (§16.3) shows a cue for every spatial voice with `indicate` (default: spatial and
  captioned) while `accessibility.soundCues` is on, and updates its yaw each Frame from the
  listener-space direction (camera yaw relative).

### 14.4 Implementation notes

- Implementation note (Integration): the engine glue that §2.2 points to here is `audio_ui_glue.ts` (§16.3, stream D). It forwards caption cues to `ui.subtitles` and `ui.soundCues`.
- Implementation note (Integration): `captionStartCue` takes the voice's listener-relative yaw, which the spatial update computes with `listenerYaw` in `listener_space.ts`, instead of computing it again from the Listener pose.
- Implementation note (C2): the widgets load through lazy facades. `ui.subtitles.configure` and `ui.soundCues.setEnabled` only store their values; the first `show` starts the `import()`, and calls made while it loads are replayed in order. The facades throw TAE9405 for bad arguments. Extras: `UiRuntimeInternal.captionWidgetsLoaded()`, and the exports `SubtitleLine`, `SoundCue` and `DEFAULT_SUBTITLE_OPTIONS`.
- Implementation note (C2): subtitles:
  - A `show` with an id already on screen replaces that line and moves it to the newest place.
  - Lines of a kind that is switched off are ignored, and switching a kind off removes its visible lines.
  - Line elements are `aria-hidden`, because each line is announced politely.
  - The formats are the String Table keys `engine.subtitles.speaker`, `.speech` and `.sound`.
- Implementation note (C2): sound cues:
  - The widget starts enabled; the settings applier switches it.
  - `label` is a String Table key. Yaws are rounded to whole degrees.
  - A ninth cue replaces the one with the least time left, and fading out takes 0.3 s.
- Implementation note (D1): Sound Cue Indicators come from caption cues, so only captioned voices that are spatial and marked `indicate` get one. `engine.audioCues` (preRender, after "audio") updates their yaws each Frame through `AudioRuntimeHandle.voiceYaw(id)`. `CaptionRouter` ends looping lines when their `durationS: 0` cue arrives.

---

## 15. Settings v2

The `settings` Data Document goes to format version 2 (migration fills defaults; fixture
`packages/engine/testdata/settings_v1.settings.json`; account copies migrate through the same
`adopt`).

```ts
interface SettingsDocument {
  // ...v1 fields unchanged
  audio: {
    /** Linear 0..1 per bus (master included); default 1 each, except music 0.8. */
    volumes: Record<BusName, number>;
    mono: boolean; // default false
  };
  accessibility: {
    // ...v1 fields unchanged
    subtitles: boolean; // default true (speech)
    captions: boolean; // default false (sound captions)
    subtitleSize: "small" | "medium" | "large"; // default "medium"
    subtitleBackground: number; // 0..1, default 0.6
    soundCues: boolean; // default false
  };
}
```

`SettingsStore.reset` gains section `"audio"`. `SettingsTarget` (apply_settings.ts) gains an
optional `audio` target (volumes → `mixer` settings stage, mono) and the ui subtitle/cue options;
`applyChanges` touches only what changed.

### 15.1 Implementation notes

- Implementation note (C2): the targets are `SettingsTarget.audio` (`applySettings({ volumes, mono })`) and `SettingsTarget.captions` (`configureSubtitles`, `setSoundCues`). Both are optional and apply only on change; stream D's glue provides them. `audio` is its own validation unit.
- Implementation note (Integration): `SETTINGS_BUS_NAMES` and `SettingsBusName` are `@toyart/audio`'s `BUS_NAMES` and `BusName`.

---

## 16. Engine wiring: options, `game.audio`, glue, Quality, automation, console

### 16.1 Options

```ts
export interface AudioOptions {
  /** Default MAX_VOICES (32); Quality low uses min(maxVoices, MAX_VOICES_LOW). */
  readonly maxVoices?: number;
  readonly ducking?: readonly DuckRule[];
  readonly snapshots?: Readonly<Record<string, MixSnapshot>>;
  readonly sfxPresets?: readonly SfxPreset[];
  /** Default true; false forces the main-thread SFX render. */
  readonly synthWorklet?: boolean;
  /** Test seam (§3). */
  readonly environment?: AudioLifecycleEnvironment;
}
// GameOptionsBase:
audio?: AudioOptions | false; // default {} in browsers; ignored (unavailable) headless
// defineProject:
sfxPresets?: readonly SfxPreset[];
```

`collectPlugins` adds the audio Plugin after `physics` and before `render` (it reads physics
events; render does not depend on it). The engine Plugin's `load` starts
`import("@toyart/audio/runtime")` without awaiting it when audio is available.

### 16.2 `game.audio`

`Game.audio: AudioApi` (§6.1) on browser and headless Games. The facade exists before the runtime;
calls before it loads follow §6.1; `mixer` settings (volumes, mono, ducking, snapshots) set before
the runtime are kept and applied when it arrives.

### 16.3 Glue (`packages/engine/src/audio/`)

- `audio_listener_glue.ts`: a System in `preRender` after the camera System computes the
  `ListenerPose` (§7.2) and calls the runtime; it also provides camera yaw for §14.3.
- `audio_quality_glue.ts`: maps the renderer's Quality (and its changes) to the voice cap and the
  panning model.
- `audio_settings_glue.ts`: settings v2 `audio` → mixer settings stage and mono; accessibility →
  `ui.subtitles.configure` and `ui.soundCues.setEnabled`.
- `audio_ui_glue.ts`: `game.audio.onCaption` → `ui.subtitles` (respecting `subtitles`/`captions`)
  and sound cues; per-Frame yaw updates for active cues.
- `impact_warnings.ts`: TAE9028 (§12).

### 16.4 Automation (`window.toyart.audio`, dev and e2e builds only)

```ts
interface AudioAutomation {
  state(): AudioState;
  stats(): AudioStats;
  /** Last 64 voice starts: Sound key, bus, volumeDb, pitch, Entity id or null, time. */
  recentPlays(): readonly AudioPlayRecord[];
  play(ref: string, options?: PlayOptions): number;
  /** Offline worklet render of a preset: { hash, length, peak }. */
  renderPreset(name: string, seed: number): Promise<{ hash: string; length: number; peak: number }>;
  /** The §5.3 offline ducking measurement: { quietDb, duckedDb }. */
  measureDucking(): Promise<{ quietDb: number; duckedDb: number }>;
  /** Offline render of a hard-left source with mono on/off: max |L − R|. */
  measureMono(mono: boolean): Promise<number>;
  defineSfx(preset: unknown): void;
}
```

### 16.5 Console commands (`audio_console.ts`)

`audio.play <soundRef>`, `audio.sfx <name> [json patch]` (merges the patch into the preset,
defines it as a Game preset of the same name if it is a Game preset, or as `<name>Tweak` if
shipped, and plays it: the live "tweak a boing preset" demo), `audio.snapshot <name|none>`,
`audio.stats`.

### 16.6 Implementation notes

- Implementation note (D1): the audio Plugin is in every Game, after physics and before render, and runs headless when devices is `"none"`. A Project's `sfxPresets` go in before `GameOptions.audio.sfxPresets`. `game.audio` is the `"audio"` Resource.
- Implementation note (D1): Systems: `engine.audioListener` (preRender, after `render.camera`, before "audio"; browser Games only) sends the §7.2 pose and forwards Quality and Audio Feel changes; `engine.audioCues` (preRender, after "audio"; browser only); `engine.audioImpacts` (postTick, after `physicsWriteback`; headless too). The headless System table therefore gains `engine.audioImpacts`, `audio.sources` and `audio.frame` (`hello_level_test.ts`), and the M04 §4.4 flag table gains the five audio Components as authored, persisted and not visual (`builtin_flags_test.ts`).
- Implementation note (D1): files beyond §16.3: `audio_wiring.ts`, `audio_impact_glue.ts`, `audio_lazy.ts`, `audio_lazy_types.ts`, `offline_measure.ts`, `sample_summary.ts`, `audio_test_kit.ts` and the PERF-05 gate `audio_glue_alloc_test.ts` (Listener pose, impact forwarding, the TAE9028 check and cue yaws; in `test:alloc`). The Audio Feel glue is in `audio_quality_glue.ts`.
- Implementation note (D1): additions to `@toyart/audio`: `AudioRuntimeHandle.voiceYaw(id)`, the `onVoiceStart` runtime option and facade method, and the exported `AudioVoiceStart` type, which the glue needs for cue yaws and `recentPlays()`. `@toyart/engine` re-exports the audio public types and values: the Components, `BUS_NAMES`, `PLAY_BUS_NAMES`, `SURFACES`, `isSoundRef`, `parseSoundRef`, the SFX Preset types and the automation types.
- Implementation note (D1, D2): automation lives at `window.__toyart.audio`. `AudioPlayRecord` is `{ key, bus, volumeDb, pitch, entity: number | null, time }`; `play` accepts Entity ids; `renderPreset` renders at 48 kHz; `measureDucking` and `measureMono` use an `OfflineAudioContext`.
- Implementation note (review fix): while Sound Cue Indicators are on, a `durationS: 0` cue always sends `ui.soundCues.end(id)`, also for an id the router no longer tracks, because the widget may still show it. When 8 cues are tracked, the router evicts a one-shot cue (round-robin), never a loop's cue while a one-shot is tracked, which matches the widget's rule that a loop's indicator is never replaced.
- Implementation note (D1, corrected in review): the `audio.sfx` patch (`mergeSfxPatch`) merges deeply into objects, and arrays of objects (such as `layers`) element by element: `{"layers":[{"pitch":{"startHz":300}}]}` changes only the first layer's start pitch, and layers past the patch's length are kept. Any other array, including number tuples such as `startHz: [200, 260]`, is replaced whole. A one-layer patch therefore cannot remove a preset's other layers; define a full preset with `game.audio.sfx.define` for that. The patch parser accepts single quotes.
- Implementation note (review fix): `renderPreset` returns `{ hash, length, peak, path }` (`RenderPresetResult`), where `path` is `"worklet"` when the offline AudioWorklet rendered the samples and `"main"` on the main-thread fallback. It reads `stats().sfxWorklet` after the render, so a worklet that fails mid-render reports `"main"`.
- Implementation note (review fix): before the runtime exists, `game.audio.sfx.render()` waits for it, but rejects with TAE9801 (audio unavailable) when audio is unavailable from the start (headless, `audio: false`, no Web Audio) or becomes unavailable through `AudioResource.fail()`; calls already waiting reject at `fail()`. Before, they never settled.

---

## 17. Sandbox sound garden, demo, template

### 17.1 Sound garden (`apps/sandbox/content/levels/sound-garden.level.json`)

- Asset ID `level.sound-garden`; `sandboxDocumentLevels.soundGarden` (`?level=soundGarden`).
- A felt lawn and a wooden deck, a third-person Player with an `audioListener`, a tower of 12 toy
  blocks (wood, plastic and felt families) with `impactSound` and colliders with
  `impactThreshold` 1 N, three drop pedestals (felt, wood, plastic toys) for the e2e, an
  `ambienceZone` over the garden (bed `audio.garden-bed`, emitters `sfx.plink` "birds" and
  `sfx.woodClack` "creaks"), a cave of rocks with a `reverbZone` (`cave`), an `audioSource` music
  box (`audio.garden-music`, loop, spatial) and a captioned `audioSource` near the cave
  (`sfx.squeak`, caption key `sandbox.captions.squeak`).
- `deno task assets:generate` writes `content/source/audio/garden-bed.wav` (6 s mono 24 kHz
  16-bit pink-noise wind with a seamless loop) and `garden-music.wav` (8 bars at 96 BPM, mono
  24 kHz, rendered from SFX Presets as a little music-box tune) with sidecars (`import.audio`:
  bus, loop, bpm, beatsPerBar 4); `--check` covers them. Each file stays under 400 KB.
- Keys in the Level: `KeyB` drops the three pedestal toys again; the console demo is §16.5.

### 17.2 Demo and template

- The demo (`apps/demo`) plays `feel.jump`, `feel.land` and `feel.pickup` from its existing
  gameplay hooks through `game.audio.play` (public API only).
- The template Game gets audio by default (no code); `template:smoke` passes with the worklet file
  packed. The template's README mentions `game.audio.play("sfx.plink")`.

### 17.3 Implementation notes

- Implementation note (D2): `garden-music.wav` is 4 bars at 96 BPM (10 s), mono 16 kHz 16-bit, 320 KB: 8 bars at 24 kHz would be about 960 KB, over the 400 KB limit. It is rendered with `renderSfx` from a modal "tine" SFX Preset. The bed matches §17.1 (6 s, 24 kHz, 288 KB). The generator code is in `tools/assets/toys/` (`wav_encode.ts`, `garden_bed.ts`, `garden_music.ts`, `garden_audio.ts`).
- Implementation note (D2): `KeyB` is the sandbox input Action `soundGardenDrop`, handled by the sandbox Plugin `sandboxSoundGarden` (`apps/sandbox/src/levels/sound_garden.ts`). It also adds the Resource `soundGarden` (`requestDrop(heightM)`, `requestTopple()`, `drops`), which the e2e tests use. The pedestal toys carry `name` Components (`drop-felt`, `drop-wood`, `drop-plastic`).
- Implementation note (D2): the camera is rig follow with no look input, so the Listener faces −z; the sound cue e2e places its "behind the Player" sound 6 m along +z. The squeaky toy's `audioSource` has `loop` false and `autoplay` true, so it squeaks once at the Audio Unlock; the caption e2e also plays `sfx.squeak` with the caption option. The impacts e2e preloads the three impact presets so the first hits are not dropped by the late-play window.
- Implementation note (D2): the demo plays its sounds from Systems through `world.resource("audio").play(...)`, the same `AudioApi` object as `game.audio`, because Systems have no Game reference: `systems/toy_sounds.ts` (`feel.jump`, `feel.land`, softer for slow landings) and `collect_gears.ts` (`feel.pickup`). The demo smoke test accepts the one TAE9801 warning a headless Game logs when asked to play.

---

## 18. Errors

| Code    | Package     | Level | Meaning                                                                       |
| ------- | ----------- | ----- | ----------------------------------------------------------------------------- |
| TAE9801 | audio       | warn  | Audio unavailable in this environment (logged once when a Game plays a sound) |
| TAE9802 | audio       | error | Not a Sound Reference (names the three forms)                                 |
| TAE9803 | audio       | warn  | Unknown SFX Preset or feel role                                               |
| TAE9804 | audio       | error | Music track is not an `audio` Asset                                           |
| TAE9805 | audio       | warn  | Decoding failed (Asset ID, browser message)                                   |
| TAE9806 | audio       | error | Unknown Mix Snapshot                                                          |
| TAE9807 | audio       | error | SFX Preset name clashes with a shipped preset                                 |
| TAE9808 | audio       | warn  | AudioWorklet unavailable; SFX render on the main thread                       |
| TAE9809 | audio       | warn  | Invalid audio option (names the field)                                        |
| TAE7950 | procgen     | error | Invalid SFX Preset (path and reason)                                          |
| TAE7111 | assets tool | error | Unreadable or unsupported audio file                                          |
| TAE7112 | assets tool | error | More than two channels                                                        |
| TAE7113 | assets tool | warn  | Alternate encodings differ in duration                                        |
| TAE7114 | assets tool | error | Invalid `import.audio` settings                                               |
| TAE9028 | engine      | warn  | `impactSound` on a collider with `impactThreshold` 0                          |

`docs/errors.md` gains the row "TAE98xx audio (ADR 0095)" and the codes; each catalog follows the
`defineErrors` pattern of its package.

### 18.1 Implementation notes

- Implementation note (Integration): the audio catalog is in `ERROR_CATALOGS`, so it appears in the engine catalog, and `errors_catalog_test.ts` assigns TAE98xx to it. `docs/errors.md` gains the TAE98xx range row and the nine headings. TAE9028 belongs to stream D.
- Implementation note (D1): the TAE9028 factory is `engineErrors.impactSoundWithoutEvents`.

---

## 19. Tests, exit criteria and CI

### 19.1 Exit criteria → tests

| Exit criterion                                                                         | Test                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audio starts only after the first user gesture and suspends when hidden                | `apps/sandbox/e2e/audio.e2e.ts`: an init script counts `AudioContext` constructions; before any input `state() == "locked"` and 0 contexts; after a click `running` and 1; emulated `visibilitychange` hidden → `suspended` and `context.state == "suspended"`; visible → `running`. Unit: `audio_lifecycle_test.ts` with fake window/document                                                                                                     |
| 33rd voice steals the lowest-priority voice; per-sound limits hold                     | `voice_pool_test.ts` (headless): 32 voices of priorities 100–131, a 33rd at 140 steals the 100 voice; a request below every voice is refused; equal priorities steal the oldest; a 5th `sfx.boing` steals the oldest boing with maxPerKey 4; capacity 16 stops the lowest first                                                                                                                                                                    |
| Each toy preset rendered offline with the same params and seed gives identical buffers | `audio.e2e.ts`: for every shipped preset, `renderPreset(name, 7)` twice → equal hashes, and equal to the Deno `hashSamples(renderSfx(...))` of the same seed at 48 kHz (passed in from a Deno-side fixture). Unit: `render_sfx_test.ts`, `shipped_sfx_presets_test.ts`                                                                                                                                                                             |
| Music on `music` ducks 6 dB while a `voice` sound plays (offline RMS)                  | `audio.e2e.ts`: `measureDucking()` → `quietDb − duckedDb` within 6 ± 0.5. Unit: `duck_schedule_test.ts`, `ducking_test.ts` with the fake context's gain timeline                                                                                                                                                                                                                                                                                   |
| Felt, wood and plastic drops play three distinct impacts scaling with force            | `audio.e2e.ts` in the sound garden: drop the three pedestal toys from 1 m and from 3 m; `recentPlays()` has `sfx.feltThump`, `sfx.woodClack`, `sfx.plasticClick` keys, and each 3 m drop is louder than its 1 m drop. Unit: `impact_mapping_test.ts` (monotonic volume, Surface choice, rising edge, cooldown)                                                                                                                                     |
| Captions show subtitles; mono sums channels; direction indicators for spatial sounds   | `audio.e2e.ts`: with `captions` on, playing the captioned squeak shows a `.toy-subtitles` line with the localized text; `measureMono(true) < 1e-6` and `measureMono(false) > 0.1`; with `soundCues` on, a spatial captioned sound behind the Player shows a `.toy-sound-cue` rotated within 20° of 180°. Units: `subtitles_test.ts`, `sound_cues_test.ts` (ui, DOM fakes as other widget tests)                                                    |
| No main-thread allocations per Frame in the sound garden (heap stable over 60 s)       | PERF-05 gate `packages/audio/src/audio_alloc_test.ts` (added to `test:alloc`): spatial update, zone evaluation, ambience timers, impact handling of steady contacts and voice reaping on the fake context allocate nothing. `apps/sandbox/e2e/audio_heap.e2e.ts`: 60 s in the sound garden with the tower toppled and ambience running; used JS heap after forced GC (CDP `HeapProfiler.collectGarbage`) at 10 s and 60 s differ by less than 2 MB |

### 19.2 Other tests

- assets: `audio` type, ID pattern, manifest v2 migration and fixture, `selectFile` in the
  registry (alternate chosen, its hash verified); tools: header readers on small fixtures (WAV
  16/24/float, OGG Vorbis and Opus, MP3 CBR with and without Xing), grouping, TAE7111–7114.
- audio: Sound Reference parsing; loader `selectFile`; mixer gains (settings × feel × game ×
  snapshot) on the fake context; snapshots; mono stage settings; IR determinism; reverb zone
  selection; ambience bed weights and emitter timing (seeded); music sync boundaries and loop
  points (`music_timing_test.ts`); before-unlock behaviour; facade before runtime.
- style: v1 → v2 migration, blending of the new fields, the shipped presets validate.
- engine: settings v1 → v2 migration and fixture; applier changes; listener pose rules; TAE9028;
  automation and console commands; layering table; Components list tests.
- codegen: the worklet bundle is up to date (`codegen:check`).

### 19.3 CI

`audio.e2e.ts` and `audio_heap.e2e.ts` match a new e2e shard prefix `audio` in
`.github/workflows/ci.yml` (≤ 10 minutes; `e2e_shards_test.ts` updated). Headless Chromium runs
with `--autoplay-policy=user-gesture-required` (the default policy, made explicit) so the gesture
test is meaningful; offline renders need no audio device.

### 19.4 Implementation notes

- Implementation note (Integration): `@toyart/audio/testing` (B1) is the only fake context. It gains `audioWorklet.addModule` recording (`addedModules`, `failAddModule`), `FakeAudioWorkletNode` and `FakeOfflineAudioContext`, whose `startRendering` runs the real `ToySynthCore`. B2's tests use it through `src/sources/fake_audio_test_support.ts`, which keeps the recording `AudioRuntimeCore` and the synth environment.
- Implementation note (Integration): `src/runtime/audio_runtime_sources_test.ts` runs Plugin "audio" with `@toyart/audio/runtime` and the real sound sources on the fake context. It covers a fallback SFX render through the delegating Systems, a Reverb Zone chosen from the Listener pose, an impact handed to the Resource, and `game.audio.sfx`. `test:alloc` gains `audio_alloc_test.ts` and `sound_sources_alloc_test.ts`.
- Implementation note (B2): the sound sources' allocation gate found three things that box doubles: a fractional argument to a non-inlined call, an imported constant used in per-Frame arithmetic, and a read of `currentTime` that is never used. The code avoids them with typed-array scratch values, module-private constants and calls only when a value changes.
- Implementation note (D2): the preset hash fixture is `apps/sandbox/e2e/sfx_preset_hashes.json` (seed 7 at 48 kHz, hash and length), written by `sfx_preset_hashes.ts`; a test checks it is current. Shared e2e helpers are `audio_page.ts` (Chromium flags, an `AudioContext` counter and a visibility fake) and the pure `audio_plays.ts`.
- Implementation note (review fix): the fallback renders with the same `renderSfx` as the hash fixture, so equal hashes alone would pass with a worklet that never loads (a 404 on the processor file, a wrong MIME type, a CSP block). The `renderPreset` step of `audio.e2e.ts` therefore also requires `path === "worklet"` for both renders of every preset, and the run fails on any TAE9808 warning in the console (`AudioPage.workletWarnings`).
- Implementation note (Integration): measured on the final merge: `measureDucking` gives −15.70 dB quiet and −21.70 dB ducked; each 3 m drop is about 4 dB louder than its 1 m drop; the 60 s heap check grows the heap by 690 KB.

---

## 20. Streams, ADRs, doc updates, terms

### 20.1 Streams

| Stream | Scope                                                                                                                                                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | `@toyart/procgen/sfx` (§9.1–9.3): types (exported as types from `mod.ts`), validation, DSP, 16 presets, hashes, TAE7950, `deno.json` export, tests                                                                                    |
| B1     | `@toyart/audio` core: `mod.ts`, Components, types, constants, errors, Sound References, lifecycle, facade, Plugin shell, loader, runtime composition, mixer, ducking, snapshots, mono, voices, playback, spatial, music, fake context |
| B2     | `@toyart/audio` sound sources: SFX cache, offline render, worklet processor + codegen bundling step + generated file, synth node, reverb send and IRs, reverb zones, ambience, impact System and mapping, caption cues                |
| C1     | `@toyart/assets` + core `AssetTypeName`: asset type `audio`, manifest v2, alternates, `selectFile`, sidecar `import.audio`; `tools/assets` audio import and header readers; schemas                                                   |
| C2     | `@toyart/style` Audio Feel v2 + migration; engine settings v2 + migration + applier seam; `@toyart/ui` subtitles and sound cues widgets with strings (en, de)                                                                         |
| D      | Integration-dependent: engine wiring (§16), glue, automation, console, layering, bundle check, sandbox Level + generated WAVs + e2e + shard, demo hooks, template, guide `docs/audio.md` and doc updates                              |

- Implementation note (Seed): the main session seeded `packages/procgen/src/sfx/sfx_types.ts` (§9.1 types, exported as types from procgen `mod.ts`), `packages/audio/src/audio_types.ts` and `packages/audio/src/runtime/runtime_types.ts` (this seam, with `MixerNodes`, `ResolvedAudioFeel`, `ImpactBodyInfo`, `SoundSourcesOptions`, `CreateSoundSources` and `AudioRuntimeCore.playRef`), and a stub `packages/audio/src/sources/sound_sources.ts` (`createSoundSources`, replaced by B2). The impact System shell runs in the engine glue (it can name `contactImpact`, `mesh` and `rigidBody`), which passes the events and an `ImpactBodyInfo` to `SoundSources.handleImpacts`; audio never names physics or render Components or events.

Order: A ∥ B1 ∥ B2 ∥ C1 ∥ C2 on disjoint files (B2 writes against the `AudioRuntimeCore` seam
below, B1 implements it), then integration, then D. Deviations are recorded as "Implementation
notes" in the relevant section.

### 20.2 Internal seam between B1 and B2 (`src/runtime/runtime_types.ts`, owned by B1)

```ts
export interface AudioRuntimeCore {
  readonly context: BaseAudioContext;
  readonly mixer: Mixer; // bus(name).input: AudioNode; setZoneLowpass(hz | 0); reverbInput: AudioNode
  readonly log: Logger;
  /** Current time on the audio clock, s. */
  now(): number;
  /** Starts a pool voice from a buffer; the shared path of every sound (§6). */
  playBuffer(buffer: AudioBuffer, request: ResolvedPlay): SoundId;
  /** Starts a reserved-channel loop (ambience bed); returns a handle with setVolumeDb/stop. */
  playBed(buffer: AudioBuffer, volumeDb: number): BedChannel;
  /** Listener pose of this Frame (World Position, forward). */
  readonly listener: ListenerPose;
  /** Resolved Audio Feel (§13). */
  readonly feel: Readonly<AudioFeel>;
  /** Emits a caption cue for a voice (§14.1). */
  emitCaption(cue: CaptionCue): void;
}
export interface ResolvedPlay {
  readonly key: string;
  readonly bus: PlayBusName;
  readonly volumeDb: number;
  readonly playbackRate: number;
  readonly loop: boolean;
  readonly priority: number;
  readonly maxPerKey: number;
  readonly spatial: {
    readonly entity: Entity | null;
    readonly position: Readonly<Vec3> | null;
    readonly refDistance: number;
    readonly maxDistance: number;
    readonly rolloff: number;
  } | null;
  readonly reverbSendDb: number;
  readonly duckMusicDb: number;
  readonly delayS: number;
  readonly fadeInS: number;
  readonly caption: {
    readonly text: string;
    readonly speaker: string | null;
    readonly kind: "speech" | "sound";
  } | null;
  readonly indicate: boolean;
}
/** B2 provides: */
export interface SoundSources {
  /** Buffer for an SFX Preset variant (rendering and caching). */
  sfxBuffer(
    name: string,
    variant: number,
    variation: SfxVariation | undefined,
  ): AudioBuffer | Promise<AudioBuffer>;
  readonly sfx: SfxApi;
  readonly synth: SynthApi;
  /** Per-Frame update of zones and ambience (preRender, after the listener pose). */
  updateZones(world: World): void;
  /** postTick impact handling. */
  handleImpacts(world: World, events: readonly ContactImpactEvent[]): void;
}
```

### 20.3 ADRs

| ADR  | Title                                                                                     |
| ---- | ----------------------------------------------------------------------------------------- |
| 0092 | Audio starts on the first gesture; its runtime loads on demand                            |
| 0093 | Procedural SFX render once per variant through one shared DSP                             |
| 0094 | Sound References name Assets, SFX Presets or feel roles; audio Assets keep encoded bytes  |
| 0095 | One voice pool with priority stealing; ducking and snapshots as scheduled gain automation |

### 20.4 Doc updates and terms

New guide `docs/audio.md` (playing sounds, Sound References, importing audio, buses and ducking,
snapshots, spatial and listener, music, SFX Presets and the console tweak, zones, impacts,
captions and accessibility settings). Updates: `docs/art-style/audio-style.md` (implementation
links; sidecar settings move to `*.asset.json` `import.audio`), `docs/art-style/asset-authoring.md`
(audio sidecar), `docs/art-style/style-system.md` (`AudioFeel` v2), `docs/architecture/overview.md`
(edges), READMEs of audio, procgen, assets, style, ui, engine; `docs/features.md` notes for the 15
IDs; `docs/errors.md`; `CONTEXT.md`; template README. The milestone page, `AGENTS.md` and the root
`README.md` Status are written by the main session.

Terms (`CONTEXT.md`, section "Audio", new):

- **Sound Reference**: the string that names a sound: an `audio.*` Asset ID, `sfx.<preset>` or
  `feel.<role>`.
- **Bus**: a named mixer channel (`master`, `music`, `sfx`, `ui`, `ambience`, `voice`) with volume,
  mute and low-pass.
- **Ducking**: lowering one Bus while sounds play on another (music under speech).
- **Mix Snapshot**: a named partial mix applied with a fade (`pause`, `underwater`).
- **Voice**: one playing sound in the voice pool; **Voice Stealing**: ending a voice early to make
  room for a new one.
- **SFX Preset**: a named parameter set the SFX synth renders (`sfx.boing`); **SFX Variant**: one of
  its cached seeded renders.
- **Audio Feel**: the audio section of a Style Preset (reverb, bus trims, music style, listener,
  SFX roles).
- **Listener**: where the Player hears from.
- **Reverb Zone**, **Ambience Zone** (with its **Ambience Bed** and **Ambience Emitters**).
- **Surface**: the sound family of a body for impacts (`felt`, `wood`, `plastic`, ...).
- **Caption**: the text of an important sound or speech line; **Subtitles**: the on-screen lines
  that show captions; **Sound Cue Indicator**: an arrow that shows where a sound comes from.
- **Audio Unlock**: creating and starting the audio context on the first user gesture.

---

## 21. Deferred

- Media-element streaming for long music tracks (no loop points or bar sync; needs `media-src`
  review), adaptive music layers and the music clock and beat events (M15).
- MIDI loading and the toy instrument bank (M15); the procedural music sequencer (M15).
- Audio occlusion (AUD-14, Later); per-bus volume sliders in the settings screens (UI-15, M16).
- SFX Presets as a Data Document format with editor support; footstep sounds from Animation Events.
- Doppler, cone emitters, per-voice filters.

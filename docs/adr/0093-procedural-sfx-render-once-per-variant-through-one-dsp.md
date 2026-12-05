# 0093. Procedural SFX render once per variant through one shared DSP

- Status: Accepted
- Date: 2026-12-05

## Context

PROC-13 asks for sfxr-style toy presets with per-play variation; AUD-08 asks for an `AudioWorklet`
synthesizer that procedural music (M15) and MIDI (AUD-09) will share. The M14 exit criterion
renders each preset in an `OfflineAudioContext` twice and expects identical buffers. Spatial SFX
need one `PannerNode` per voice, which a single worklet that mixes every voice cannot provide.
Safari's worklet timing is uneven, and the Game server's Content-Security-Policy
(`script-src 'self' 'wasm-unsafe-eval'`) forbids `blob:` and `data:` module URLs.

## Decision

- **One DSP.** The SFX synth is pure TypeScript in `@toyart/procgen/sfx` (`renderSfx`):
  oscillators, pink and white noise, `modal` resonators, `fm`, a `kazoo` formant voice, envelopes,
  slides, vibrato, arpeggios, grains and filters, seeded through core's PRNG, with no `Math.random`
  and no DOM. The same `(preset, seed, sampleRate)` gives the same `Float32Array`.
- **Rendered, then played.** A preset plays from an `AudioBuffer`. The runtime renders
  `SFX_VARIANTS` (4) seeded variants per preset on first use and caches them; each play picks a
  variant and applies pitch and volume jitter through `playbackRate` and gain, so playback is the
  ordinary voice path (pool, panner, bus, reverb send).
- **The worklet renders.** The `toy-synth` `AudioWorkletProcessor` runs the same `renderSfx`.
  Variants render in an `OfflineAudioContext` through it, off the main thread; the preset and seed
  travel in `processorOptions`, so the offline render is deterministic. A live `AudioWorkletNode`
  of the same processor plays synth voices on a bus (`game.audio.synth`, the seam M15 builds on).
  Without `audioWorklet`, or when `addModule` fails, variants render on the main thread with
  `renderSfx`: the same samples, no worklet.
- **The processor ships as a generated, bundled JS file.** `deno task codegen` bundles
  `packages/audio/src/synth/toy_synth_processor.ts` with its DSP imports into
  `packages/audio/worklet/toy-synth-processor.js` (`codegen:check` compares it), loaded through a
  `new URL(…, import.meta.url)` literal, so Vite emits it like the vendored Basis transcoder
  (ADR 0067) and the CSP needs no change.

## Consequences

Positive:

- Determinism is tested headless in Deno (`renderSfx` hashes) and in a browser (offline worklet
  renders), and both paths produce the same samples.
- Every SFX gets voice stealing, spatialization, ducking and reverb with no special case.
- M15's sequencer and AUD-09's instrument bank extend one processor instead of adding a second.

Negative:

- Variation is limited to 4 rendered variants plus pitch and volume jitter; structural variation
  (grain timing, note order) repeats across a long session.
- A generated JS file is committed and must be regenerated after every DSP edit.

## Alternatives considered

- **One worklet voice node per sound.** True per-play variation, but one node per voice is costly
  and every voice still needs a panner after it; offline determinism is no better.
- **`OscillatorNode` graphs per sound.** No modal or formant voices, many nodes per play,
  sample-level differences between browsers.
- **Blob URL for the processor.** Needs `blob:` in `script-src`, a CSP weakening.

/**
 * The DSP-side state of the `toy-synth` AudioWorklet processor (M14 contract §9.5), free of
 * worklet globals so it runs and tests in Deno. `toy_synth_processor.ts` wraps it in an
 * `AudioWorkletProcessor`.
 *
 * - `render` mode renders one preset with `renderSfx` when constructed and streams it out block by
 *   block, then outputs silence.
 * - `live` mode mixes ready samples posted by the main thread, up to {@link SYNTH_LIVE_VOICES}
 *   at once (the oldest is dropped). It never runs the DSP: rendering a preset takes longer than
 *   one 128-frame quantum, so it would glitch every Bus on the render thread.
 *
 * @module
 */

import type { SfxPreset, SfxVariation } from "@toyart/procgen";
// By file, not the `@toyart/procgen/sfx` barrel: the bundle must not carry the shipped presets.
import { renderSfx } from "../../../procgen/src/sfx/render_sfx.ts";

/** Processor name the nodes are created with. */
export const TOY_SYNTH_PROCESSOR_NAME = "toy-synth";

/** Most voices the live synth mixes at once; a new one replaces the oldest (TUNED). */
export const SYNTH_LIVE_VOICES = 16;

/** The `processorOptions` of a render-mode node. */
export interface ToySynthRenderOptions {
  readonly mode: "render";
  readonly preset: SfxPreset;
  readonly seed: number;
  readonly variation?: SfxVariation;
}

/** The `processorOptions` of a live node. */
export interface ToySynthLiveOptions {
  readonly mode: "live";
}

/** Either processor mode. */
export type ToySynthOptions = ToySynthRenderOptions | ToySynthLiveOptions;

/**
 * The port message that starts a live voice: samples the main thread rendered (posted as a
 * transferable), so the render thread only mixes.
 */
export interface ToySynthPlayMessage {
  readonly type: "play";
  /** Mono samples at the context's sample rate. */
  readonly samples: Float32Array;
  /** Linear gain. */
  readonly gain: number;
  /** Frame on the context timeline to start at (a past frame starts at once). */
  readonly atFrame: number;
}

/** One live voice slot. */
interface LiveVoice {
  samples: Float32Array | null;
  position: number;
  gain: number;
  startFrame: number;
  /** Order of arrival, to find the oldest. */
  serial: number;
}

/** The synth state behind one processor instance. */
export class ToySynthCore {
  readonly mode: "render" | "live";
  #rendered: Float32Array | null = null;
  #renderPosition = 0;
  readonly #voices: LiveVoice[] = [];
  #serial = 0;

  /** Renders the preset now in render mode; prepares the voice slots in live mode. */
  constructor(options: ToySynthOptions, sampleRate: number) {
    this.mode = options.mode;
    if (options.mode === "render") {
      this.#rendered = renderSfx(options.preset, {
        seed: options.seed,
        sampleRate,
        variation: options.variation,
      });
    } else {
      for (let i = 0; i < SYNTH_LIVE_VOICES; i++) {
        this.#voices.push({ samples: null, position: 0, gain: 0, startFrame: 0, serial: 0 });
      }
    }
  }

  /** Voices playing in live mode. */
  get activeVoices(): number {
    let count = 0;
    for (const voice of this.#voices) if (voice.samples !== null) count++;
    return count;
  }

  /** Handles a port message (live mode); other messages are ignored. */
  receive(message: unknown): void {
    if (this.mode !== "live") return;
    const play = message as ToySynthPlayMessage;
    if (play === null || typeof play !== "object" || play.type !== "play") return;
    if (!(play.samples instanceof Float32Array) || !Number.isFinite(play.gain)) return;
    const slot = this.#freeOrOldest();
    slot.samples = play.samples;
    slot.position = 0;
    slot.gain = play.gain;
    slot.startFrame = play.atFrame;
    slot.serial = ++this.#serial;
  }

  /**
   * Writes the next block into `output` (mono) starting at `frame` on the context timeline.
   * Returns true while the processor should be kept alive.
   */
  process(output: Float32Array, frame: number): boolean {
    output.fill(0);
    if (this.mode === "render") return this.#streamRendered(output);
    for (const voice of this.#voices) this.#mixVoice(voice, output, frame);
    return true;
  }

  #streamRendered(output: Float32Array): boolean {
    const rendered = this.#rendered;
    if (rendered === null) return false;
    const count = Math.min(output.length, rendered.length - this.#renderPosition);
    for (let i = 0; i < count; i++) output[i] = rendered[this.#renderPosition + i];
    this.#renderPosition += count;
    return this.#renderPosition < rendered.length;
  }

  #mixVoice(voice: LiveVoice, output: Float32Array, frame: number): void {
    const samples = voice.samples;
    if (samples === null) return;
    const offset = Math.max(0, Math.min(output.length, voice.startFrame - frame));
    for (let i = offset; i < output.length && voice.position < samples.length; i++) {
      output[i] += samples[voice.position++] * voice.gain;
    }
    if (voice.position >= samples.length) voice.samples = null;
  }

  #freeOrOldest(): LiveVoice {
    let oldest = this.#voices[0];
    for (const voice of this.#voices) {
      if (voice.samples === null) return voice;
      if (voice.serial < oldest.serial) oldest = voice;
    }
    return oldest;
  }
}

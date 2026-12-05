/**
 * The main-thread SFX render fallback (M14 contract §9.4): `renderSfx` on the main thread, at most
 * one variant per Frame, so no audio task exceeds the 50 ms budget (invariant 8).
 *
 * @module
 */

import type { SfxPreset, SfxVariation } from "@toyart/procgen";
import { renderSfx } from "@toyart/procgen/sfx";

/** One queued render. */
interface RenderJob {
  readonly preset: SfxPreset;
  readonly seed: number;
  readonly variation: SfxVariation | undefined;
  readonly sampleRate: number;
  readonly resolve: (buffer: AudioBuffer) => void;
  readonly reject: (error: unknown) => void;
}

/** Copies mono samples into a new one-channel buffer of `context`. */
export function samplesToBuffer(
  context: BaseAudioContext,
  samples: Float32Array,
  sampleRate: number,
): AudioBuffer {
  const buffer = context.createBuffer(1, Math.max(1, samples.length), sampleRate);
  buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
  return buffer;
}

/** Renders queued SFX Variants on the main thread, one per {@link pump}. */
export class MainThreadRenderer {
  readonly #context: BaseAudioContext;
  readonly #queue: RenderJob[] = [];

  /** Buffers are created on `context`. */
  constructor(context: BaseAudioContext) {
    this.#context = context;
  }

  /** Jobs waiting for a Frame. */
  get pending(): number {
    return this.#queue.length;
  }

  /** Queues a render; it resolves on a later {@link pump}. */
  enqueue(
    preset: SfxPreset,
    seed: number,
    variation: SfxVariation | undefined,
    sampleRate: number,
  ): Promise<AudioBuffer> {
    return new Promise((resolve, reject) => {
      this.#queue.push({ preset, seed, variation, sampleRate, resolve, reject });
    });
  }

  /** Renders the oldest queued job, if any (call once per Frame). */
  pump(): void {
    const job = this.#queue.shift();
    if (job === undefined) return;
    try {
      const samples = renderSfx(job.preset, {
        seed: job.seed,
        sampleRate: job.sampleRate,
        variation: job.variation,
      });
      job.resolve(samplesToBuffer(this.#context, samples, job.sampleRate));
    } catch (error) {
      job.reject(error);
    }
  }

  /** Rejects every queued job (dispose). */
  clear(reason: unknown): void {
    for (const job of this.#queue.splice(0)) job.reject(reason);
  }
}

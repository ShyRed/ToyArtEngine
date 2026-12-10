/**
 * SFX Variant rendering (M14 contract §9.4, ADR 0093): each variant renders in its own
 * `OfflineAudioContext` through the `toy-synth` AudioWorklet (preset and seed in
 * `processorOptions`), off the main thread. Without `audioWorklet`, when `addModule` rejects or
 * with `synthWorklet: false`, variants render on the main thread instead (TAE9808 once).
 *
 * @module
 */

import type { CountedQueue, Logger } from "@toyart/core";
import type { SfxPreset, SfxVariation } from "@toyart/procgen";
import { sfxLength, validateRenderOptions } from "@toyart/procgen/sfx";
import { MainThreadRenderer } from "./main_thread_render.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";
import { TOY_SYNTH_PROCESSOR_NAME, type ToySynthRenderOptions } from "./toy_synth_core.ts";
import { TOY_SYNTH_PROCESSOR_URL } from "./worklet_url.ts";

/** The Web Audio constructors the synth uses; injectable for tests. */
export interface SynthEnvironment {
  /** A one-channel offline context of `length` samples; null when unavailable. */
  readonly createOfflineContext:
    | ((length: number, sampleRate: number) => OfflineAudioContext)
    | null;
  /** `new AudioWorkletNode(context, name, options)`; null when unavailable. */
  readonly createWorkletNode:
    | ((
      context: BaseAudioContext,
      name: string,
      options: AudioWorkletNodeOptions,
    ) => AudioWorkletNode)
    | null;
  /** The processor module URL (default {@link TOY_SYNTH_PROCESSOR_URL}). */
  readonly moduleUrl: string;
}

/** The browser's constructors (null members where the environment lacks them). */
export function defaultSynthEnvironment(): SynthEnvironment {
  const global = globalThis as {
    OfflineAudioContext?: typeof OfflineAudioContext;
    AudioWorkletNode?: typeof AudioWorkletNode;
  };
  const Offline = global.OfflineAudioContext;
  const WorkletNode = global.AudioWorkletNode;
  return {
    createOfflineContext: Offline === undefined
      ? null
      : (length, sampleRate) => new Offline(1, length, sampleRate),
    createWorkletNode: WorkletNode === undefined
      ? null
      : (context, name, options) => new WorkletNode(context, name, options),
    moduleUrl: TOY_SYNTH_PROCESSOR_URL,
  };
}

/** The offline `toy-synth` processor failed in its constructor (a `processorerror`). */
export class ProcessorFailed extends Error {
  /** Names the preset whose render failed. */
  constructor(presetName: string) {
    super(`the toy-synth processor failed while rendering SFX Preset "${presetName}"`);
    this.name = "ProcessorFailed";
  }
}

/** Options of {@link SfxRenderer}. */
export interface SfxRendererOptions {
  /** Buffers of the fallback path are created here (the live context). */
  readonly context: BaseAudioContext;
  readonly log: Logger;
  /** False forces the main-thread render (no warning). */
  readonly useWorklet: boolean;
  readonly environment?: SynthEnvironment;
  /** Since M24 (§3.4): counts every render until it settles (the runtime's `sfx-renders` queue). */
  readonly work?: CountedQueue;
}

/** Renders SFX Variants to `AudioBuffer`s through the offline worklet or the fallback. */
export class SfxRenderer {
  readonly #log: Logger;
  readonly #environment: SynthEnvironment;
  readonly #fallback: MainThreadRenderer;
  #worklet: boolean;
  #warned = false;
  readonly #work: CountedQueue | undefined;

  /** Picks the worklet path when the environment has it. */
  constructor(options: SfxRendererOptions) {
    this.#log = options.log;
    this.#work = options.work;
    this.#environment = options.environment ?? defaultSynthEnvironment();
    this.#fallback = new MainThreadRenderer(options.context);
    this.#worklet = options.useWorklet;
    if (this.#worklet && !this.#hasWorklet()) {
      this.#useFallback("this browser has no OfflineAudioContext with an AudioWorklet");
    }
  }

  /** True while variants render through the offline worklet. */
  get workletActive(): boolean {
    return this.#worklet;
  }

  /** Fallback jobs waiting for a Frame. */
  get pendingFallback(): number {
    return this.#fallback.pending;
  }

  /**
   * Renders one variant; on the fallback path it resolves on a later {@link pump}. Since M24
   * (§3.4) every render counts in `options.work` (the `sfx-renders` Work Queue) until it settles.
   */
  render(
    preset: SfxPreset,
    seed: number,
    variation: SfxVariation | undefined,
    sampleRate: number,
  ): Promise<AudioBuffer> {
    const work = this.#work;
    if (work === undefined) return this.#render(preset, seed, variation, sampleRate);
    work.started();
    return this.#render(preset, seed, variation, sampleRate).finally(() => work.finished());
  }

  #render(
    preset: SfxPreset,
    seed: number,
    variation: SfxVariation | undefined,
    sampleRate: number,
  ): Promise<AudioBuffer> {
    // Validated here so both paths raise TAE7950 alike; an invalid value never builds a context
    // or switches the renderer to the fallback.
    try {
      validateRenderOptions(preset.name, { seed, sampleRate, variation });
    } catch (error) {
      return Promise.reject(error);
    }
    if (!this.#worklet) return this.#fallback.enqueue(preset, seed, variation, sampleRate);
    return this.#renderOffline(preset, seed, variation, sampleRate).catch((error: unknown) => {
      // A processor that failed in its constructor is not a missing worklet: no fallback.
      if (error instanceof ProcessorFailed) throw error;
      if (this.#worklet) this.#useFallback(`addModule or the offline render failed (${error})`);
      return this.#fallback.enqueue(preset, seed, variation, sampleRate);
    });
  }

  /** Renders at most one queued fallback variant (call once per Frame). */
  pump(): void {
    this.#fallback.pump();
  }

  /** Rejects queued fallback renders. */
  dispose(): void {
    this.#fallback.clear(new Error("the audio runtime was disposed"));
  }

  async #renderOffline(
    preset: SfxPreset,
    seed: number,
    variation: SfxVariation | undefined,
    sampleRate: number,
  ): Promise<AudioBuffer> {
    const environment = this.#environment;
    const context = environment.createOfflineContext!(
      Math.max(1, sfxLength(preset, sampleRate, variation)),
      sampleRate,
    );
    // Each context needs its own addModule; the browser caches the module fetch.
    await context.audioWorklet.addModule(environment.moduleUrl);
    const processorOptions: ToySynthRenderOptions = { mode: "render", preset, seed, variation };
    const node = environment.createWorkletNode!(context, TOY_SYNTH_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions,
    });
    // The browser reports a throwing processor constructor only as `processorerror` and renders
    // silence; reject instead, so the cache never keeps a silent variant.
    let failed = false;
    node.onprocessorerror = () => failed = true;
    node.connect(context.destination);
    const buffer = await context.startRendering();
    if (failed) throw new ProcessorFailed(preset.name);
    return buffer;
  }

  #hasWorklet(): boolean {
    return this.#environment.createOfflineContext !== null &&
      this.#environment.createWorkletNode !== null;
  }

  #useFallback(reason: string): void {
    this.#worklet = false;
    if (this.#warned) return;
    this.#warned = true;
    this.#log.warn(audioRuntimeErrors.workletUnavailable({ reason }));
  }
}

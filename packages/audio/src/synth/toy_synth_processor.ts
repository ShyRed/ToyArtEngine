/**
 * The `toy-synth` AudioWorklet processor (M14 contract §9.5, ADR 0093). `deno task codegen`
 * bundles this file and its DSP imports into `packages/audio/worklet/toy-synth-processor.js`,
 * which the runtime loads with `audioWorklet.addModule`. Never import it from main-thread code.
 *
 * @module
 */

import { TOY_SYNTH_PROCESSOR_NAME, ToySynthCore, type ToySynthOptions } from "./toy_synth_core.ts";

// Minimal ambient types of the AudioWorkletGlobalScope (not part of the DOM lib).

/** The base class of every AudioWorklet processor. */
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
/** Registers a processor class under a name. */
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions?: unknown }) => AudioWorkletProcessor,
): void;
/** Sample rate of the context the worklet runs in. */
declare const sampleRate: number;
/** Frame index at the start of the current block. */
declare const currentFrame: number;

/** Renders (offline) or mixes (live) toy SFX through the shared DSP. */
class ToySynthProcessor extends AudioWorkletProcessor {
  readonly #core: ToySynthCore;

  constructor(options: { processorOptions?: unknown }) {
    super(options);
    const processorOptions = (options.processorOptions ?? { mode: "live" }) as ToySynthOptions;
    this.#core = new ToySynthCore(processorOptions, sampleRate);
    if (this.#core.mode === "live") {
      this.port.onmessage = (event: MessageEvent) => this.#core.receive(event.data);
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const channel = outputs[0]?.[0];
    if (channel === undefined) return true;
    const alive = this.#core.process(channel, currentFrame);
    // Copy the mono block to further channels if the node was created with more.
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(channel);
    return alive;
  }
}

registerProcessor(TOY_SYNTH_PROCESSOR_NAME, ToySynthProcessor);

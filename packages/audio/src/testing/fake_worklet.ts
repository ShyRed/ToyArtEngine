/**
 * Worklet fakes for `@toyart/audio/testing`: an `AudioWorkletNode` that keeps its options and
 * posted messages, and an `OfflineAudioContext` whose `startRendering` runs the real toy-synth
 * DSP (`ToySynthCore`) of the worklet node connected to its destination.
 *
 * @module
 */

import { ToySynthCore, type ToySynthOptions } from "../synth/toy_synth_core.ts";
import { FakeAudioContext } from "./fake_audio_context.ts";
import { FakeAudioBuffer, FakeAudioNode, type FakeClock } from "./fake_nodes.ts";

/** `AudioWorkletNode`: keeps its processor name, options and posted messages. */
export class FakeAudioWorkletNode extends FakeAudioNode {
  readonly name: string;
  readonly options: AudioWorkletNodeOptions;
  /** Messages posted to the processor, in order. */
  readonly messages: unknown[] = [];
  /** The transfer list of each posted message, in order. */
  readonly transfers: (readonly Transferable[])[] = [];
  readonly port: { postMessage(message: unknown, transfer?: Transferable[]): void } = {
    postMessage: (message, transfer = []) => {
      this.messages.push(message);
      this.transfers.push(transfer);
    },
  };
  /** Called like the browser does when the processor constructor throws. */
  onprocessorerror: ((event: Event) => void) | null = null;
  constructor(clock: FakeClock, name: string, options: AudioWorkletNodeOptions = {}) {
    super(clock, "worklet");
    this.name = name;
    this.options = options;
  }
}

/** One-channel `OfflineAudioContext` of `length` samples (`startRendering` runs the toy synth). */
export class FakeOfflineAudioContext extends FakeAudioContext {
  readonly length: number;
  constructor(length: number, sampleRate: number) {
    super({ sampleRate });
    this.length = length;
  }

  /**
   * Renders the toy-synth worklet node connected to the destination with `ToySynthCore` in
   * 128-sample blocks; silence without one. Like the browser, a processor constructor that throws
   * fires `processorerror` on the node and the render resolves with silence.
   */
  startRendering(): Promise<FakeAudioBuffer> {
    const buffer = this.createBuffer(1, this.length, this.sampleRate);
    const node = this.nodesOf<FakeAudioWorkletNode>("worklet")
      .find((worklet) => worklet.outputs.has(this.destination));
    if (node === undefined) return Promise.resolve(buffer);
    let core: ToySynthCore;
    try {
      core = new ToySynthCore(node.options.processorOptions as ToySynthOptions, this.sampleRate);
    } catch {
      node.onprocessorerror?.(new Event("processorerror"));
      return Promise.resolve(buffer);
    }
    const out = buffer.getChannelData(0);
    const block = new Float32Array(128);
    for (let frame = 0; frame < this.length; frame += 128) {
      core.process(block, frame);
      out.set(block.subarray(0, Math.min(128, this.length - frame)), frame);
    }
    return Promise.resolve(buffer);
  }
}

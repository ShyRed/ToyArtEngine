/**
 * The master chain after the master volume (M14 contract §5.2, §5.5): the mono stage (A11Y-10)
 * and the limiter, then the destination.
 *
 * @module
 */

import { LIMITER } from "../audio_constants.ts";

/** Mono stage and limiter between the master volume and the destination. */
export class MasterChain {
  /** A gain of 1 that down-mixes to one channel while mono is on. */
  readonly monoStage: GainNode;
  readonly limiter: DynamicsCompressorNode;
  #mono = false;

  /** Builds `monoStage → limiter → destination`; connect the master volume to `monoStage`. */
  constructor(context: BaseAudioContext) {
    this.monoStage = context.createGain();
    this.limiter = context.createDynamicsCompressor();
    this.limiter.threshold.value = LIMITER.thresholdDb;
    this.limiter.knee.value = LIMITER.knee;
    this.limiter.ratio.value = LIMITER.ratio;
    this.limiter.attack.value = LIMITER.attackS;
    this.limiter.release.value = LIMITER.releaseS;
    this.monoStage.connect(this.limiter).connect(context.destination);
    this.mono = false;
  }

  /** True while every Bus sums to mono: `channelCount 1, "explicit"`; off: `"max"`. */
  get mono(): boolean {
    return this.#mono;
  }
  set mono(mono: boolean) {
    this.#mono = mono === true;
    if (this.#mono) {
      this.monoStage.channelCount = 1;
      this.monoStage.channelCountMode = "explicit";
    } else {
      this.monoStage.channelCount = 2;
      this.monoStage.channelCountMode = "max";
    }
  }

  /** Disconnects the chain. */
  disconnect(): void {
    this.monoStage.disconnect();
    this.limiter.disconnect();
  }
}

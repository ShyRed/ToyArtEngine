/**
 * Reserved bed channels (M14 contract §11, §20.2 `playBed`): looping, non-spatial sources on the
 * ambience Bus outside the voice pool. A bed requested before the unlock starts at the unlock.
 *
 * @module
 */

import { dbToGain } from "../mixer/gain_math.ts";
import type { BedChannel } from "./runtime_types.ts";

/** One looping bed: `source → gain → ambience input`. */
export class LoopChannel implements BedChannel {
  readonly #context: BaseAudioContext;
  readonly #buffer: AudioBuffer;
  readonly #gain: GainNode;
  #source: AudioBufferSourceNode | null = null;
  #stopped = false;

  constructor(context: BaseAudioContext, buffer: AudioBuffer, input: AudioNode, volumeDb: number) {
    this.#context = context;
    this.#buffer = buffer;
    this.#gain = context.createGain();
    this.#gain.gain.value = dbToGain(volumeDb);
    this.#gain.connect(input);
  }

  /** True until stopped. */
  get playing(): boolean {
    return !this.#stopped;
  }

  /** Starts the loop (no-op when started or stopped). */
  start(): void {
    if (this.#source !== null || this.#stopped) return;
    const source = this.#context.createBufferSource();
    source.buffer = this.#buffer;
    source.loop = true;
    source.connect(this.#gain);
    source.start(this.#context.currentTime);
    this.#source = source;
  }

  /** Ramps the bed volume (`setTargetAtTime`, time constant rampS / 3). */
  setVolumeDb(volumeDb: number, rampS: number): void {
    if (this.#stopped) return;
    const now = this.#context.currentTime;
    this.#gain.gain.cancelScheduledValues(now);
    this.#gain.gain.setTargetAtTime(dbToGain(volumeDb), now, Math.max(rampS, 0.001) / 3);
  }

  /** Fades out over `fadeS` and stops. */
  stop(fadeS: number): void {
    if (this.#stopped) return;
    this.#stopped = true;
    const now = this.#context.currentTime;
    const fade = Math.max(0, fadeS);
    this.#gain.gain.cancelScheduledValues(now);
    this.#gain.gain.setValueAtTime(this.#gain.gain.value, now);
    this.#gain.gain.linearRampToValueAtTime(0, now + fade);
    const source = this.#source;
    if (source === null) {
      this.#gain.disconnect();
      return;
    }
    source.onended = () => {
      source.disconnect();
      this.#gain.disconnect();
    };
    source.stop(now + fade);
  }
}

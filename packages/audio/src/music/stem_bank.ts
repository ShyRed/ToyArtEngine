/**
 * Decoded stems (AUD-06, M15 contract §5.4): stems are decoded before their score starts
 * (`prepare`). A stem shorter than its Music Section by more than 10 ms logs TAE9812 once and
 * plays from a copy padded with silence, so its loop stays the section's length.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { MusicScore } from "@toyart/procgen";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";

/** A stem may be this much shorter than its section before it is padded, s. */
const STEM_SHORT_TOLERANCE_S = 0.01;

/** Where decoded `audio` Asset buffers come from (the runtime's `SoundResolver` fits). */
export interface StemSource {
  assetBuffer(id: string): AudioBuffer | Promise<AudioBuffer | null> | null;
}

/** Decoded and padded stems by Asset ID. */
export class StemBank {
  readonly #context: BaseAudioContext;
  readonly #source: StemSource;
  readonly #log: Logger;
  readonly #decoded = new Map<string, AudioBuffer>();
  readonly #padded = new Map<string, AudioBuffer>();
  readonly #warned = new Set<string>();

  constructor(context: BaseAudioContext, source: StemSource, log: Logger) {
    this.#context = context;
    this.#source = source;
    this.#log = log;
  }

  /** Decodes every stem of the score; resolves when all are decoded (failures are logged). */
  async prepare(score: MusicScore): Promise<void> {
    const ids = new Set<string>();
    for (const section of score.sections) {
      for (const id of Object.values(section.stems ?? {})) ids.add(id);
    }
    await Promise.all([...ids].map(async (id) => {
      if (this.#decoded.has(id)) return;
      const buffer = await this.#source.assetBuffer(id);
      if (buffer !== null) this.#decoded.set(id, buffer);
    }));
  }

  /** The stem of `section`, at least `sectionS` long (padded on first use); null when not decoded. */
  buffer(id: string, sectionS: number, section: string): AudioBuffer | null {
    const decoded = this.#decoded.get(id);
    if (decoded === undefined) return null;
    if (decoded.duration >= sectionS - STEM_SHORT_TOLERANCE_S) return decoded;
    const padded = this.#padded.get(id);
    if (padded !== undefined && padded.duration >= sectionS - STEM_SHORT_TOLERANCE_S) return padded;
    if (!this.#warned.has(id)) {
      this.#warned.add(id);
      this.#log.warn(audioRuntimeErrors.stemTooShort({
        stem: id,
        section,
        stemS: decoded.duration,
        sectionS,
      }));
    }
    const fresh = this.#pad(decoded, sectionS);
    this.#padded.set(id, fresh);
    return fresh;
  }

  /** A copy of `buffer` with silence up to `seconds`. */
  #pad(buffer: AudioBuffer, seconds: number): AudioBuffer {
    const rate = buffer.sampleRate;
    const length = Math.ceil(seconds * rate);
    const padded = this.#context.createBuffer(buffer.numberOfChannels, length, rate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      padded.copyToChannel(buffer.getChannelData(channel), channel);
    }
    return padded;
  }
}

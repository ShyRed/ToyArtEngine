/**
 * Decoded stems (AUD-06, M15 contract §5.4): stems are decoded before their score starts
 * (`prepare`). A stem shorter than its Music Section by more than 10 ms logs TAE9812 once and
 * plays from a copy padded with silence, so its loop stays the section's length.
 *
 * Retention follows the note bank: stems of the current and the previous score generation (and of
 * the generation being prepared) are kept; `prepare` drops the rest, and a disposed `audio` Asset
 * is forgotten so a reloaded one decodes again.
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

/** One decoded stem. */
interface StemEntry {
  readonly buffer: AudioBuffer;
  /** A copy padded to a section, when the stem is too short. */
  padded: AudioBuffer | null;
  /** The score generation that prepared it last. */
  generation: number;
}

/** Decoded and padded stems by Asset ID. */
export class StemBank {
  readonly #context: BaseAudioContext;
  readonly #source: StemSource;
  readonly #log: Logger;
  readonly #entries = new Map<string, StemEntry>();
  readonly #warned = new Set<string>();
  #current = -1;
  #previous = -1;

  constructor(context: BaseAudioContext, source: StemSource, log: Logger) {
    this.#context = context;
    this.#source = source;
    this.#log = log;
  }

  /** Stems held (tests). */
  get size(): number {
    return this.#entries.size;
  }

  /** Marks the current and the previous score generation; their stems are kept. */
  retain(current: number, previous: number): void {
    this.#current = current;
    this.#previous = previous;
  }

  /**
   * Decodes every stem of the score under `generation`; resolves when all are decoded (failures
   * are logged). Stems of generations neither retained nor being prepared are dropped.
   */
  async prepare(score: MusicScore, generation: number): Promise<void> {
    const ids = new Set<string>();
    for (const section of score.sections) {
      for (const id of Object.values(section.stems ?? {})) ids.add(id);
    }
    for (const [id, entry] of this.#entries) {
      if (ids.has(id)) entry.generation = generation;
      else if (entry.generation !== this.#current && entry.generation !== this.#previous) {
        this.#entries.delete(id);
      }
    }
    await Promise.all([...ids].map(async (id) => {
      if (this.#entries.has(id)) return;
      const buffer = await this.#source.assetBuffer(id);
      if (buffer !== null) this.#entries.set(id, { buffer, padded: null, generation });
    }));
  }

  /** The stem of `section`, at least `sectionS` long (padded on first use); null when not decoded. */
  buffer(id: string, sectionS: number, section: string): AudioBuffer | null {
    const entry = this.#entries.get(id);
    if (entry === undefined) return null;
    const decoded = entry.buffer;
    if (decoded.duration >= sectionS - STEM_SHORT_TOLERANCE_S) return decoded;
    const padded = entry.padded;
    if (padded !== null && padded.duration >= sectionS - STEM_SHORT_TOLERANCE_S) return padded;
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
    entry.padded = fresh;
    return fresh;
  }

  /** Forgets a stem (its `audio` Asset was disposed); the next `prepare` decodes it again. */
  drop(id: string): void {
    this.#entries.delete(id);
    this.#warned.delete(id);
  }

  /** Forgets every stem. */
  dispose(): void {
    this.#entries.clear();
    this.#warned.clear();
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

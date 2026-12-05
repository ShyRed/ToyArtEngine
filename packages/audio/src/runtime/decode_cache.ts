/**
 * The decode cache (M14 contract §4.4, ADR 0094): `decodeAudioData` once per `AudioClip`. While
 * the live context does not run yet, decoding goes through an `OfflineAudioContext` (no gesture
 * needed, ADR 0092); an `AudioBuffer` is not tied to the context that made it.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { AudioClip } from "../assets/audio_clip.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";

/** A decoded buffer, a decode in flight, or null after a failure. */
type Entry = AudioBuffer | Promise<AudioBuffer | null> | null;

/** Decodes each clip once and keeps the buffer until the clip is dropped. */
export class DecodeCache {
  readonly #context: BaseAudioContext;
  readonly #createOffline: ((sampleRate: number) => BaseAudioContext) | null;
  readonly #log: Logger;
  readonly #entries = new Map<AudioClip, Entry>();
  #offline: BaseAudioContext | null = null;
  #decoded = 0;

  /** `createOffline` makes the context that decodes before the live one runs (null = live). */
  constructor(
    context: BaseAudioContext,
    createOffline: ((sampleRate: number) => BaseAudioContext) | null,
    log: Logger,
  ) {
    this.#context = context;
    this.#createOffline = createOffline;
    this.#log = log;
  }

  /** Clips decoded so far (stats). */
  get decoded(): number {
    return this.#decoded;
  }

  /** The decoded buffer when ready, else null (no decode started). */
  peek(clip: AudioClip): AudioBuffer | null {
    const entry = this.#entries.get(clip);
    return entry === undefined || entry === null || entry instanceof Promise ? null : entry;
  }

  /**
   * The clip's buffer: at once when decoded, else a promise (null after a failure, which logs
   * TAE9805 once per clip).
   */
  get(clip: AudioClip): AudioBuffer | Promise<AudioBuffer | null> {
    const entry = this.#entries.get(clip);
    if (entry === null) return Promise.resolve(null);
    if (entry !== undefined) return entry;
    const pending = this.#decode(clip);
    this.#entries.set(clip, pending);
    return pending;
  }

  /** Forgets a clip's buffer (the loader disposed the clip). */
  drop(clip: AudioClip): void {
    const entry = this.#entries.get(clip);
    if (entry !== undefined && entry !== null && !(entry instanceof Promise)) this.#decoded--;
    this.#entries.delete(clip);
  }

  /** Forgets every buffer. */
  clear(): void {
    this.#entries.clear();
    this.#decoded = 0;
  }

  #decoder(): BaseAudioContext {
    const live = this.#context as BaseAudioContext & { state?: string };
    if (live.state === "running" || this.#createOffline === null) return live;
    this.#offline ??= this.#createOffline(live.sampleRate);
    return this.#offline;
  }

  async #decode(clip: AudioClip): Promise<AudioBuffer | null> {
    try {
      // decodeAudioData detaches its argument; the clip keeps its bytes for other decoders.
      const buffer = await this.#decoder().decodeAudioData(clip.bytes.slice(0));
      if (this.#entries.get(clip) === undefined) return buffer; // dropped meanwhile
      this.#entries.set(clip, buffer);
      this.#decoded++;
      return buffer;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#log.warn(audioRuntimeErrors.decodeFailed({ id: clip.id, message }));
      if (this.#entries.has(clip)) this.#entries.set(clip, null);
      return null;
    }
  }
}

/** The default offline decoder factory: `new OfflineAudioContext(1, 1, rate)` when available. */
export function defaultOfflineContext(): ((sampleRate: number) => BaseAudioContext) | null {
  const Offline = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext })
    .OfflineAudioContext;
  if (typeof Offline !== "function") return null;
  return (sampleRate) => new Offline(1, 1, sampleRate);
}

/**
 * MIDI files as Music Scores (AUD-09, M15 contract §8.3, §9.2): `midi.*` Assets load through the
 * Asset registry (value `{ id, bytes }`), are parsed once per Asset (cached) and converted with
 * `midiToScore`; raw bytes are parsed on each call. Parse errors (TAE9811) are logged and play
 * nothing.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { MusicScore } from "@toyart/procgen";
import type { MidiScoreOptions, MidiSong } from "../midi/midi_types.ts";
import type { AudioClipHandle, AudioClipSource } from "../runtime/runtime_handle.ts";
import { audioErrors } from "../audio_errors.ts";
import { logCaught } from "../log_caught.ts";

/** The MIDI parser and converter (the seeded `src/midi` functions; injectable for tests). */
export interface MidiParsers {
  /** `source` names the file in TAE9811; `log` receives the parser's debug notes. */
  parseMidi(
    bytes: Uint8Array,
    options?: { readonly source?: string; readonly log?: Logger },
  ): MidiSong;
  midiToScore(song: MidiSong, options?: MidiScoreOptions): MusicScore;
}

/** Turns `midi` Assets and MIDI bytes into scores. */
export class MidiScores {
  readonly #clips: AudioClipSource | null;
  readonly #log: Logger;
  readonly #parsers: MidiParsers;
  readonly #handles = new Map<string, AudioClipHandle>();
  readonly #songs = new Map<string, MidiSong>();

  constructor(clips: AudioClipSource | null, log: Logger, parsers: MidiParsers) {
    this.#clips = clips;
    this.#log = log;
    this.#parsers = parsers;
  }

  /** The score of a `midi.*` Asset (name `midi:<id>` unless given); null when it cannot load. */
  async fromAsset(id: string, options: MidiScoreOptions = {}): Promise<MusicScore | null> {
    let song = this.#songs.get(id);
    if (song === undefined) {
      const bytes = await this.#bytes(id);
      if (bytes === null) return null;
      const parsed = this.#parse(bytes, id);
      if (parsed === null) return null;
      song = parsed;
      this.#songs.set(id, song);
    }
    return this.#score(song, { ...options, name: options.name ?? `midi:${id}` });
  }

  /**
   * The score of MIDI file bytes; null when they do not parse. Its name defaults to
   * `midi:<hash of the bytes>`, so a different file is a different score.
   */
  fromBytes(bytes: Uint8Array, options: MidiScoreOptions = {}): MusicScore | null {
    const song = this.#parse(bytes, "MIDI bytes");
    if (song === null) return null;
    return this.#score(song, { ...options, name: options.name ?? `midi:${bytesHash(bytes)}` });
  }

  async #bytes(id: string): Promise<Uint8Array | null> {
    if (this.#clips === null) {
      this.#log.error(`No Asset registry is attached; ${id} cannot load.`);
      return null;
    }
    let handle = this.#handles.get(id);
    if (handle === undefined) {
      handle = this.#clips.acquire(id);
      this.#handles.set(id, handle);
    }
    let value: unknown;
    try {
      if (handle.status === "failed" || handle.status === "released") throw handle.error;
      value = handle.status === "ready" ? handle.value : await handle.ready;
    } catch (error) {
      this.#handles.delete(id);
      this.#log.error(`MIDI Asset ${id} could not load: ${error}`);
      return null;
    }
    const bytes = (value as { readonly bytes?: unknown } | undefined)?.bytes;
    if (!(bytes instanceof Uint8Array)) {
      this.#handles.delete(id);
      this.#log.error(audioErrors.notAMidiAsset({ ref: id }));
      return null;
    }
    return bytes;
  }

  #parse(bytes: Uint8Array, source: string): MidiSong | null {
    try {
      return this.#parsers.parseMidi(bytes, { source, log: this.#log });
    } catch (error) {
      logCaught(this.#log, error);
      return null;
    }
  }

  #score(song: MidiSong, options: MidiScoreOptions): MusicScore | null {
    try {
      return this.#parsers.midiToScore(song, options);
    } catch (error) {
      logCaught(this.#log, error);
      return null;
    }
  }
}

/** FNV-1a (32-bit) of `bytes` as 8 hex digits. */
export function bytesHash(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

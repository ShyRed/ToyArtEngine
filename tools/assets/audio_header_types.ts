/**
 * The result and error types the audio header readers share (`audio_headers.ts`, `mp3_header.ts`).
 *
 * @module
 */

import type { AudioMime } from "@toyart/assets";

/** What the importer reads from an audio file's header. */
export interface AudioHeaderInfo {
  readonly mime: AudioMime;
  /** Hz: the rate the file decodes at (Opus: always 48000). */
  readonly sampleRate: number;
  /** As stored; the importer rejects more than two (TAE7112). */
  readonly channels: number;
  /** s. */
  readonly durationS: number;
}

/** A file the readers cannot read; `message` is the reason (TAE7111 names it). */
export class AudioHeaderError extends Error {
  override readonly name = "AudioHeaderError";
}

/** Four ASCII characters at `offset` ("" past the end). */
export function fourCc(bytes: Uint8Array, offset: number): string {
  if (offset + 4 > bytes.length) return "";
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

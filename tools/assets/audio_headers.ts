/**
 * Audio header readers of the importer (AST-05, M14 §4.3): sample rate, channels and duration of
 * WAV (PCM 16/24-bit, float 32), OGG (Vorbis, Opus; duration from the last page's granule position)
 * and MP3 (`mp3_header.ts`). Pure functions over bytes; a file they cannot read throws
 * {@link AudioHeaderError} with the reason, which the importer reports as TAE7111.
 *
 * @module
 */

import type { AudioMime } from "@toyart/assets";
import { AudioHeaderError, type AudioHeaderInfo, fourCc } from "./audio_header_types.ts";
import { readMp3Header } from "./mp3_header.ts";

export { AudioHeaderError, type AudioHeaderInfo } from "./audio_header_types.ts";

/** The MIME type of each audio source extension. */
export const AUDIO_MIME_OF_EXTENSION: Readonly<Record<string, AudioMime>> = {
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

/** A DataView over `bytes`. */
function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** WAV format tags. */
const WAVE_PCM = 1;
const WAVE_FLOAT = 3;
const WAVE_EXTENSIBLE = 0xfffe;

/** Reads a RIFF/WAVE header: `fmt ` (PCM 16/24-bit or float 32) and the `data` chunk size. */
export function readWavHeader(bytes: Uint8Array): AudioHeaderInfo {
  if (fourCc(bytes, 0) !== "RIFF" || fourCc(bytes, 8) !== "WAVE") {
    throw new AudioHeaderError("no RIFF/WAVE header");
  }
  const view = viewOf(bytes);
  let format: { tag: number; channels: number; rate: number; block: number; bits: number } | null =
    null;
  let dataBytes = -1;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = fourCc(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      if (size < 16 || body + 16 > bytes.length) throw new AudioHeaderError("truncated fmt chunk");
      let tag = view.getUint16(body, true);
      if (tag === WAVE_EXTENSIBLE && size >= 40 && body + 26 <= bytes.length) {
        tag = view.getUint16(body + 24, true); // first two bytes of the sub-format GUID
      }
      format = {
        tag,
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        block: view.getUint16(body + 12, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === "data") {
      dataBytes = Math.min(size, bytes.length - body);
      if (format !== null) break;
    }
    offset = body + size + (size % 2);
  }
  if (format === null) throw new AudioHeaderError("no fmt chunk");
  if (dataBytes < 0) throw new AudioHeaderError("no data chunk");
  const pcm = format.tag === WAVE_PCM && (format.bits === 16 || format.bits === 24);
  const float = format.tag === WAVE_FLOAT && format.bits === 32;
  if (!pcm && !float) {
    throw new AudioHeaderError(
      `unsupported WAV encoding (format ${format.tag}, ${format.bits}-bit; use PCM 16/24-bit or float 32)`,
    );
  }
  if (format.channels < 1 || format.rate < 1 || format.block < 1) {
    throw new AudioHeaderError("invalid fmt chunk (channels, sample rate or block size is 0)");
  }
  return {
    mime: "audio/wav",
    sampleRate: format.rate,
    channels: format.channels,
    durationS: Math.floor(dataBytes / format.block) / format.rate,
  };
}

/** One Ogg page header. */
interface OggPage {
  readonly granule: bigint;
  readonly serial: number;
  /** Offset of the page payload. */
  readonly payload: number;
  readonly payloadLength: number;
}

/** The Ogg page at `offset`, or null when no complete page starts there. */
function oggPageAt(bytes: Uint8Array, offset: number): OggPage | null {
  if (fourCc(bytes, offset) !== "OggS" || offset + 27 > bytes.length) return null;
  const view = viewOf(bytes);
  const segments = bytes[offset + 26];
  if (offset + 27 + segments > bytes.length) return null;
  let payloadLength = 0;
  for (let i = 0; i < segments; i++) payloadLength += bytes[offset + 27 + i];
  return {
    granule: view.getBigInt64(offset + 6, true),
    serial: view.getUint32(offset + 14, true),
    payload: offset + 27 + segments,
    payloadLength,
  };
}

/** The identification header of the first Ogg stream: codec rate, channels and Opus pre-skip. */
function oggIdentification(bytes: Uint8Array, page: OggPage) {
  const view = viewOf(bytes);
  const at = page.payload;
  const vorbis = bytes[at] === 1 && String.fromCharCode(...bytes.subarray(at + 1, at + 7)) ===
      "vorbis";
  if (vorbis && page.payloadLength >= 16) {
    return {
      codec: "Vorbis",
      channels: bytes[at + 11],
      rate: view.getUint32(at + 12, true),
      skip: 0,
    };
  }
  const opus = String.fromCharCode(...bytes.subarray(at, at + 8)) === "OpusHead";
  if (opus && page.payloadLength >= 19) {
    // Opus always decodes at 48 kHz; granule positions count 48 kHz samples.
    return {
      codec: "Opus",
      channels: bytes[at + 9],
      rate: 48_000,
      skip: view.getUint16(at + 10, true),
    };
  }
  throw new AudioHeaderError("the OGG stream is neither Vorbis nor Opus");
}

/** Reads an OGG file: the first stream's identification header and its last page's granule position. */
export function readOggHeader(bytes: Uint8Array): AudioHeaderInfo {
  const first = oggPageAt(bytes, 0);
  if (first === null) throw new AudioHeaderError("no OggS capture pattern");
  const id = oggIdentification(bytes, first);
  if (id.channels < 1 || id.rate < 1) {
    throw new AudioHeaderError(`invalid ${id.codec} identification header`);
  }
  let lastGranule = -1n;
  let offset = 0;
  for (let page: OggPage | null = first; page !== null; page = oggPageAt(bytes, offset)) {
    if (page.serial === first.serial && page.granule >= 0n) lastGranule = page.granule;
    offset = page.payload + page.payloadLength;
  }
  const samples = lastGranule - BigInt(id.skip);
  return {
    mime: "audio/ogg",
    sampleRate: id.rate,
    channels: id.channels,
    durationS: samples > 0n ? Number(samples) / id.rate : 0,
  };
}

/**
 * The header of an audio source by its extension (".ogg", ".mp3", ".wav"); throws
 * {@link AudioHeaderError} for an unknown extension or a file it cannot read.
 */
export function readAudioHeader(bytes: Uint8Array, extension: string): AudioHeaderInfo {
  switch (extension.toLowerCase()) {
    case ".wav":
      return readWavHeader(bytes);
    case ".ogg":
      return readOggHeader(bytes);
    case ".mp3":
      return readMp3Header(bytes);
    default:
      throw new AudioHeaderError(`"${extension}" is not an audio extension (.ogg, .mp3, .wav)`);
  }
}

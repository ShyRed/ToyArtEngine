/**
 * Test support (not shipped): tiny audio files built in memory for the header reader and import
 * tests. WAV files carry real samples; OGG and MP3 files carry only valid headers (identification
 * packets, page granules, frame headers) and zero payload, which is all the importer reads.
 *
 * @module
 */

/** Options of {@link wavFile}. */
export interface WavOptions {
  readonly sampleRate?: number;
  readonly channels?: number;
  /** 16 or 24 (PCM) or 32 (float). */
  readonly bits?: 16 | 24 | 32;
  readonly frames?: number;
  /** WAV format tag override (1 PCM, 3 float); for unsupported-format tests. */
  readonly formatTag?: number;
}

/** A RIFF/WAVE file with a `fmt ` chunk, a padded odd `LIST` chunk and a silent `data` chunk. */
export function wavFile(options: WavOptions = {}): Uint8Array {
  const { sampleRate = 48_000, channels = 1, bits = 16, frames = 4800 } = options;
  const formatTag = options.formatTag ?? (bits === 32 ? 3 : 1);
  const block = channels * bits / 8;
  const dataBytes = frames * block;
  const listBytes = 3; // odd size: a pad byte follows
  const total = 12 + 24 + (8 + listBytes + 1) + 8 + dataBytes;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, total - 8, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, formatTag, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * block, true);
  view.setUint16(32, block, true);
  view.setUint16(34, bits, true);
  ascii(36, "LIST");
  view.setUint32(40, listBytes, true);
  ascii(48, "data");
  view.setUint32(52, dataBytes, true);
  return bytes;
}

/** One Ogg page with `payload` (segments of at most 255 bytes) and `granule`. */
function oggPage(payload: Uint8Array, granule: bigint, serial: number, sequence: number) {
  const segments: number[] = [];
  let left = payload.length;
  while (left >= 255) {
    segments.push(255);
    left -= 255;
  }
  segments.push(left);
  const bytes = new Uint8Array(27 + segments.length + payload.length);
  const view = new DataView(bytes.buffer);
  bytes.set([0x4f, 0x67, 0x67, 0x53], 0); // "OggS"
  bytes[5] = sequence === 0 ? 2 : 0; // beginning of stream
  view.setBigInt64(6, granule, true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  bytes[26] = segments.length;
  bytes.set(segments, 27);
  bytes.set(payload, 27 + segments.length);
  return bytes;
}

/** Joins byte arrays. */
function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Options of {@link oggFile}. */
export interface OggOptions {
  readonly codec?: "vorbis" | "opus" | "flac";
  readonly sampleRate?: number;
  readonly channels?: number;
  /** Granule position of the last page (samples; Opus: 48 kHz samples including pre-skip). */
  readonly lastGranule?: bigint;
  /** Opus pre-skip. */
  readonly preSkip?: number;
}

/** An OGG file: identification page, a header page (granule 0), an audio page and the last page. */
export function oggFile(options: OggOptions = {}): Uint8Array {
  const { codec = "vorbis", sampleRate = 44_100, channels = 2, preSkip = 312 } = options;
  const lastGranule = options.lastGranule ?? BigInt(sampleRate);
  let id: Uint8Array;
  if (codec === "opus") {
    id = new Uint8Array(19);
    id.set(new TextEncoder().encode("OpusHead"), 0);
    id[8] = 1;
    id[9] = channels;
    new DataView(id.buffer).setUint16(10, preSkip, true);
    new DataView(id.buffer).setUint32(12, sampleRate, true);
  } else if (codec === "vorbis") {
    id = new Uint8Array(30);
    id[0] = 1;
    id.set(new TextEncoder().encode("vorbis"), 1);
    id[11] = channels;
    new DataView(id.buffer).setUint32(12, sampleRate, true);
  } else {
    id = new TextEncoder().encode("\x7fFLAC.........");
  }
  const serial = 0x1234;
  return concat([
    oggPage(id, 0n, serial, 0),
    oggPage(new Uint8Array(40), 0n, serial, 1),
    oggPage(new Uint8Array(300), lastGranule / 2n, serial, 2),
    oggPage(new Uint8Array(20), -1n, 0x9999, 0), // another stream's page is ignored
    oggPage(new Uint8Array(100), lastGranule, serial, 3),
  ]);
}

/** Options of {@link mp3File}. */
export interface Mp3Options {
  /** kbit/s, a Layer III MPEG-1 rate (default 128). */
  readonly bitrate?: number;
  /** 44100, 48000 or 32000 (MPEG-1). */
  readonly sampleRate?: number;
  readonly mono?: boolean;
  /** Audio frames after the optional Xing frame. */
  readonly frames?: number;
  /** Prepend an ID3v2 tag of this body size. */
  readonly id3Bytes?: number;
  /** Start with a Xing frame naming `xingFrames`. */
  readonly xingFrames?: number;
}

const BITRATE_INDEX: Readonly<Record<number, number>> = {
  32: 1,
  64: 5,
  128: 9,
  192: 11,
  320: 14,
};
const RATE_INDEX: Readonly<Record<number, number>> = { 44100: 0, 48000: 1, 32000: 2 };

/** One MPEG-1 Layer III frame (header, zero body); `xingFrames` makes it a Xing frame. */
function mp3Frame(options: Mp3Options, xingFrames?: number): Uint8Array {
  const { bitrate = 128, sampleRate = 44_100, mono = false } = options;
  const length = Math.floor(144 * bitrate * 1000 / sampleRate);
  const frame = new Uint8Array(length);
  frame[0] = 0xff;
  frame[1] = 0xfb; // MPEG-1, Layer III, no CRC
  frame[2] = (BITRATE_INDEX[bitrate] << 4) | (RATE_INDEX[sampleRate] << 2);
  frame[3] = mono ? 0xc0 : 0x00;
  if (xingFrames !== undefined) {
    const at = 4 + (mono ? 17 : 32);
    frame.set(new TextEncoder().encode("Xing"), at);
    new DataView(frame.buffer).setUint32(at + 4, 1, false); // frames field present
    new DataView(frame.buffer).setUint32(at + 8, xingFrames, false);
  }
  return frame;
}

/** An MP3 file: optional ID3v2 tag, optional Xing frame, `frames` CBR frames. */
export function mp3File(options: Mp3Options = {}): Uint8Array {
  const parts: Uint8Array[] = [];
  if (options.id3Bytes !== undefined) {
    const size = options.id3Bytes;
    const tag = new Uint8Array(10 + size);
    tag.set([0x49, 0x44, 0x33, 4, 0, 0], 0); // "ID3" v2.4
    tag.set([(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f], 6);
    parts.push(tag);
  }
  if (options.xingFrames !== undefined) parts.push(mp3Frame(options, options.xingFrames));
  for (let i = 0; i < (options.frames ?? 10); i++) parts.push(mp3Frame(options));
  return concat(parts);
}

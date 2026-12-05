/**
 * The MP3 header reader of the importer (AST-05, M14 §4.3): skips an ID3v2 tag, finds the first
 * MPEG audio Layer III frame (confirmed by the next frame's sync when the file is long enough) and
 * takes the duration from a Xing/Info or VBRI frame count, else estimates it from the constant bit
 * rate over the audio bytes (an ID3v1 tag at the end excluded).
 *
 * @module
 */

import { AudioHeaderError, type AudioHeaderInfo, fourCc } from "./audio_header_types.ts";

/** Layer III bit rates in kbit/s by index, MPEG-1 and MPEG-2/2.5 (index 0 free, 15 invalid). */
const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/** Sample rates by version bits (0 MPEG-2.5, 2 MPEG-2, 3 MPEG-1) and index. */
const SAMPLE_RATES: Readonly<Record<number, readonly number[]>> = {
  0: [11025, 12000, 8000],
  2: [22050, 24000, 16000],
  3: [44100, 48000, 32000],
};

/** How far after the ID3v2 tag the first frame is searched for. */
const SYNC_SEARCH_BYTES = 64 * 1024;

/** One decoded MPEG audio frame header. */
export interface Mp3FrameHeader {
  /** true for MPEG-1, false for MPEG-2 and 2.5. */
  readonly mpeg1: boolean;
  readonly sampleRate: number;
  /** kbit/s. */
  readonly bitrate: number;
  readonly channels: 1 | 2;
  readonly samplesPerFrame: number;
  /** Bytes, header included. */
  readonly frameLength: number;
}

/** The Layer III frame header at `offset`, or null when none starts there. */
export function mp3FrameAt(bytes: Uint8Array, offset: number): Mp3FrameHeader | null {
  if (offset + 4 > bytes.length) return null;
  const [b0, b1, b2, b3] = bytes.subarray(offset, offset + 4);
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 3;
  const layer = (b1 >> 1) & 3;
  const bitrateIndex = b2 >> 4;
  const rateIndex = (b2 >> 2) & 3;
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15) return null;
  if (rateIndex === 3) return null;
  const mpeg1 = version === 3;
  const sampleRate = SAMPLE_RATES[version][rateIndex];
  const bitrate = (mpeg1 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex];
  const samplesPerFrame = mpeg1 ? 1152 : 576;
  const padding = (b2 >> 1) & 1;
  return {
    mpeg1,
    sampleRate,
    bitrate,
    channels: b3 >> 6 === 3 ? 1 : 2,
    samplesPerFrame,
    frameLength: Math.floor((samplesPerFrame / 8) * bitrate * 1000 / sampleRate) + padding,
  };
}

/** Bytes of an ID3v2 tag at the start (header, body and footer), 0 when there is none. */
export function id3v2Length(bytes: Uint8Array): number {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0;
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) |
    (bytes[9] & 0x7f);
  const footer = (bytes[5] & 0x10) !== 0 ? 10 : 0;
  return 10 + size + footer;
}

/** The first frame after `start` whose successor also syncs (or that ends the file). */
function firstFrame(bytes: Uint8Array, start: number) {
  const end = Math.min(bytes.length, start + SYNC_SEARCH_BYTES);
  for (let offset = start; offset < end; offset++) {
    const frame = mp3FrameAt(bytes, offset);
    if (frame === null) continue;
    const next = offset + frame.frameLength;
    if (next + 4 > bytes.length || mp3FrameAt(bytes, next) !== null) return { offset, frame };
  }
  return null;
}

/** The frame count of a Xing/Info or VBRI frame at `offset`, or null when it is a plain audio frame. */
function vbrFrameCount(bytes: Uint8Array, offset: number, frame: Mp3FrameHeader): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sideInfo = frame.mpeg1 ? (frame.channels === 1 ? 17 : 32) : (frame.channels === 1 ? 9 : 17);
  const xing = offset + 4 + sideInfo;
  const tag = fourCc(bytes, xing);
  if ((tag === "Xing" || tag === "Info") && xing + 12 <= bytes.length) {
    const flags = view.getUint32(xing + 4, false);
    return (flags & 1) !== 0 ? view.getUint32(xing + 8, false) : null;
  }
  const vbri = offset + 4 + 32;
  if (fourCc(bytes, vbri) === "VBRI" && vbri + 18 <= bytes.length) {
    return view.getUint32(vbri + 14, false);
  }
  return null;
}

/** Reads an MP3 file's sample rate, channels and duration. */
export function readMp3Header(bytes: Uint8Array): AudioHeaderInfo {
  const start = id3v2Length(bytes);
  if (start > bytes.length) throw new AudioHeaderError("the ID3v2 tag is longer than the file");
  const found = firstFrame(bytes, start);
  if (found === null) throw new AudioHeaderError("no MPEG audio Layer III frame");
  const { offset, frame } = found;
  const frames = vbrFrameCount(bytes, offset, frame);
  let durationS: number;
  if (frames !== null) {
    durationS = frames * frame.samplesPerFrame / frame.sampleRate;
  } else {
    const id3v1 = bytes.length >= 128 && fourCc(bytes, bytes.length - 128).startsWith("TAG")
      ? 128
      : 0;
    const audioBytes = Math.max(0, bytes.length - offset - id3v1);
    durationS = audioBytes * 8 / (frame.bitrate * 1000);
  }
  return {
    mime: "audio/mpeg",
    sampleRate: frame.sampleRate,
    channels: frame.channels,
    durationS,
  };
}

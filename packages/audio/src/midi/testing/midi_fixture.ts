/**
 * A tiny Standard MIDI File writer for tests (M15 contract §14.1): builds format 0 and 1 files
 * event by event, with or without running status, and lets tests break the header or truncate
 * chunks on purpose. Tests only; the tools-side encoder is `tools/assets/toys/midi_encode.ts`.
 *
 * @module
 */

/** One event of a track: the delta time before it (ticks) and its bytes, status included. */
export interface TimedEvent {
  readonly delta: number;
  readonly event: readonly number[];
}

/** Options of {@link trackBody}. */
export interface TrackBodyOptions {
  /** Omit a channel status byte equal to the previous one (default false). */
  readonly runningStatus?: boolean;
  /** Append `FF 2F 00` (default true). */
  readonly endOfTrack?: boolean;
}

/** Options of {@link midiFile}. */
export interface MidiFileOptions {
  /** Header format field (default 1, or 0 with one track). */
  readonly format?: number;
  /** Ticks per quarter note (default 96); ignored when `division` is set. */
  readonly ppq?: number;
  /** The raw division word (SMPTE tests). */
  readonly division?: number;
  /** Header track count (default `tracks.length`). */
  readonly trackCount?: number;
  /** Track bodies from {@link trackBody}, each wrapped in an `MTrk` chunk. */
  readonly tracks: readonly Uint8Array[];
  /** Chunks inserted before the tracks (unknown chunk tests). */
  readonly extraChunks?: readonly Uint8Array[];
}

/** A variable-length quantity. */
export function vlq(value: number): number[] {
  const bytes = [value & 0x7f];
  let rest = Math.floor(value / 128);
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest = Math.floor(rest / 128);
  }
  return bytes;
}

/** Event byte builders. Channels are 0-based (MIDI channel 10 is 9). */
export const midiEvent = {
  noteOn: (channel: number, key: number, velocity: number): number[] => [
    0x90 | channel,
    key,
    velocity,
  ],
  noteOff: (channel: number, key: number, velocity = 64): number[] => [
    0x80 | channel,
    key,
    velocity,
  ],
  program: (channel: number, program: number): number[] => [0xc0 | channel, program],
  controller: (channel: number, controller: number, value: number): number[] => [
    0xb0 | channel,
    controller,
    value,
  ],
  pitchBend: (channel: number, value: number): number[] => [
    0xe0 | channel,
    value & 0x7f,
    (value >> 7) & 0x7f,
  ],
  aftertouch: (channel: number, value: number): number[] => [0xd0 | channel, value],
  /** `FF 51 03` with the microseconds per quarter of `bpm`. */
  tempo: (bpm: number): number[] => {
    const microseconds = Math.round(60_000_000 / bpm);
    return [0xff, 0x51, 0x03, microseconds >> 16, (microseconds >> 8) & 0xff, microseconds & 0xff];
  },
  /** `FF 58 04`: numerator, denominator as a power of two, 24 clocks, 8 32nds. */
  timeSignature: (numerator: number, denominatorPower: number): number[] => [
    0xff,
    0x58,
    0x04,
    numerator,
    denominatorPower,
    24,
    8,
  ],
  text: (text: string): number[] => [
    0xff,
    0x01,
    ...vlq(text.length),
    ...[...text].map((c) => c.charCodeAt(0)),
  ],
  sysex: (data: readonly number[]): number[] => [0xf0, ...vlq(data.length + 1), ...data, 0xf7],
  endOfTrack: (): number[] => [0xff, 0x2f, 0x00],
};

/** The bytes of one track (an `MTrk` body). */
export function trackBody(
  events: readonly TimedEvent[],
  options: TrackBodyOptions = {},
): Uint8Array {
  const bytes: number[] = [];
  let status = 0;
  for (const { delta, event } of events) {
    bytes.push(...vlq(delta));
    const head = event[0];
    if (head >= 0xf0) status = 0;
    if (options.runningStatus === true && head < 0xf0 && head === status) {
      bytes.push(...event.slice(1));
    } else {
      bytes.push(...event);
    }
    if (head < 0xf0) status = head;
  }
  if (options.endOfTrack !== false) bytes.push(0, ...midiEvent.endOfTrack());
  return new Uint8Array(bytes);
}

/** A chunk: a four-letter id, a 32-bit length and the body. */
export function chunk(id: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, body.length);
  out.set(body, 8);
  return out;
}

/** A whole Standard MIDI File. */
export function midiFile(options: MidiFileOptions): Uint8Array {
  const header = new Uint8Array(6);
  const view = new DataView(header.buffer);
  view.setUint16(0, options.format ?? (options.tracks.length === 1 ? 0 : 1));
  view.setUint16(2, options.trackCount ?? options.tracks.length);
  view.setUint16(4, options.division ?? options.ppq ?? 96);
  const parts = [
    chunk("MThd", header),
    ...(options.extraChunks ?? []),
    ...options.tracks.map((body) => chunk("MTrk", body)),
  ];
  return concatBytes(parts);
}

/** Concatenates byte arrays. */
export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

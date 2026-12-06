/**
 * A minimal Standard MIDI File reader for the tests of `midi_encode.ts`: chunks, delta times,
 * running status, channel and meta events, and notes paired first on, first off. Test support
 * only; the runtime parser is `parseMidi` in `@toyart/audio/runtime`.
 *
 * @module
 */

/** One decoded event with its absolute tick. */
export interface ReadMidiEvent {
  readonly tick: number;
  /** Channel status byte (0x80..0xEF) or 0xFF for meta events. */
  readonly status: number;
  /** Meta type (0xFF events only). */
  readonly metaType?: number;
  /** Data bytes (the meta payload for meta events). */
  readonly data: readonly number[];
}

/** One decoded note. */
export interface ReadMidiNote {
  readonly track: number;
  readonly channel: number;
  readonly tick: number;
  readonly durationTicks: number;
  readonly note: number;
  readonly velocity: number;
}

/** A decoded file. */
export interface ReadMidiFile {
  readonly format: number;
  readonly ppq: number;
  readonly tracks: readonly (readonly ReadMidiEvent[])[];
  /** Status bytes actually present in the file, counted per track (running status omits some). */
  readonly statusBytes: readonly number[];
}

/** Data byte counts of channel messages by high nibble. */
const DATA_LENGTH: Readonly<Record<number, number>> = {
  0x80: 2,
  0x90: 2,
  0xa0: 2,
  0xb0: 2,
  0xc0: 1,
  0xd0: 1,
  0xe0: 2,
};

/** Reads a variable-length quantity at `at.offset`, advancing it. */
function readVariableLength(bytes: Uint8Array, at: { offset: number }): number {
  let value = 0;
  for (let i = 0; i < 4; i++) {
    const byte = bytes[at.offset++];
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return value;
  }
  throw new Error("variable-length quantity longer than four bytes");
}

/** Decodes one `MTrk` body. */
function readTrack(bytes: Uint8Array, statusCount: number[]): ReadMidiEvent[] {
  const events: ReadMidiEvent[] = [];
  const at = { offset: 0 };
  let tick = 0;
  let running = 0;
  while (at.offset < bytes.length) {
    tick += readVariableLength(bytes, at);
    let status = bytes[at.offset];
    if (status >= 0x80) {
      at.offset++;
      statusCount[0]++;
    } else if (running === 0) throw new Error("running status without a status byte");
    else status = running;
    if (status === 0xff) {
      const metaType = bytes[at.offset++];
      const length = readVariableLength(bytes, at);
      events.push({
        tick,
        status,
        metaType,
        data: [...bytes.subarray(at.offset, at.offset + length)],
      });
      at.offset += length;
      running = 0;
      if (metaType === 0x2f) break;
      continue;
    }
    const length = DATA_LENGTH[status & 0xf0];
    if (length === undefined) throw new Error(`unsupported status 0x${status.toString(16)}`);
    events.push({ tick, status, data: [...bytes.subarray(at.offset, at.offset + length)] });
    at.offset += length;
    running = status;
  }
  return events;
}

/** Decodes a whole file (throws on anything malformed). */
export function readMidiFile(bytes: Uint8Array): ReadMidiFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const id = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (id(0) !== "MThd" || view.getUint32(4) !== 6) throw new Error("no MThd header");
  const tracks: ReadMidiEvent[][] = [];
  const statusBytes: number[] = [];
  let offset = 14;
  while (offset < bytes.length) {
    const length = view.getUint32(offset + 4);
    if (id(offset) === "MTrk") {
      const count = [0];
      tracks.push(readTrack(bytes.subarray(offset + 8, offset + 8 + length), count));
      statusBytes.push(count[0]);
    }
    offset += 8 + length;
  }
  if (tracks.length !== view.getUint16(10)) throw new Error("track count mismatch");
  return { format: view.getUint16(8), ppq: view.getUint16(12), tracks, statusBytes };
}

/** The notes of a decoded file; a note on with velocity 0 is a note off; first on, first off. */
export function readMidiNotes(file: ReadMidiFile): ReadMidiNote[] {
  const notes: ReadMidiNote[] = [];
  file.tracks.forEach((events, track) => {
    const open = new Map<number, { tick: number; velocity: number }[]>();
    for (const event of events) {
      const kind = event.status & 0xf0;
      if (kind !== 0x80 && kind !== 0x90) continue;
      const channel = event.status & 0x0f;
      const [note, velocity] = event.data;
      const key = channel * 128 + note;
      if (kind === 0x90 && velocity > 0) {
        open.set(key, [...(open.get(key) ?? []), { tick: event.tick, velocity }]);
        continue;
      }
      const started = open.get(key)?.shift();
      if (started === undefined) throw new Error(`note off without a note on at ${event.tick}`);
      notes.push({
        track,
        channel,
        tick: started.tick,
        durationTicks: event.tick - started.tick,
        note,
        velocity: started.velocity,
      });
    }
  });
  return notes.sort((a, b) => a.tick - b.tick || a.channel - b.channel || a.note - b.note);
}

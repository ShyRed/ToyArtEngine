/**
 * A Standard MIDI File writer for generated content and test fixtures (M15 §8.1, §12.1): format 0
 * or 1, a ticks-per-quarter-note division, tempo and time signature meta events, track names,
 * program changes and notes, with optional running status. Output is deterministic: the same spec
 * always gives the same bytes. Tool code only; the runtime parses with `parseMidi`.
 *
 * @module
 */

/** One note: a note on at `tick` and its note off `durationTicks` later. */
export interface MidiEncodeNote {
  readonly tick: number;
  /** At least 1 tick. */
  readonly durationTicks: number;
  /** MIDI note number 0..127 (on channel 9 the General MIDI percussion key). */
  readonly note: number;
  /** 1..127. */
  readonly velocity: number;
}

/** A program change on the track's channel. */
export interface MidiProgramChange {
  readonly tick: number;
  /** General MIDI program 0..127. */
  readonly program: number;
}

/** One track: a channel and its notes. */
export interface MidiEncodeTrack {
  /** Track name meta event (`FF 03`); none when absent. */
  readonly name?: string;
  /** 0..15 (9 is the General MIDI drum channel). */
  readonly channel: number;
  /** Program change at tick 0; none when absent. */
  readonly program?: number;
  /** Further program changes. */
  readonly programChanges?: readonly MidiProgramChange[];
  readonly notes: readonly MidiEncodeNote[];
}

/** A tempo change (`FF 51`). */
export interface MidiTempoMark {
  readonly tick: number;
  readonly bpm: number;
}

/** A time signature (`FF 58`). */
export interface MidiTimeSignature {
  /** Default 0. */
  readonly tick?: number;
  readonly numerator: number;
  /** A power of two: 1, 2, 4, 8, 16, ... */
  readonly denominator: number;
}

/** What {@link encodeMidi} writes. */
export interface MidiFileSpec {
  /** 0: everything in one track; 1: a conductor track (tempo, time signature) plus one per track. */
  readonly format: 0 | 1;
  /** Ticks per quarter note, 1..32767. */
  readonly ppq: number;
  /** Tempo changes; none written when absent (players assume 120 BPM). */
  readonly tempos?: readonly MidiTempoMark[];
  readonly timeSignatures?: readonly MidiTimeSignature[];
  readonly tracks: readonly MidiEncodeTrack[];
  /** End of track no earlier than this tick (whole bars for loops); default the last event. */
  readonly lengthTicks?: number;
  /** Omit repeated channel status bytes (default true). */
  readonly runningStatus?: boolean;
  /** Write note offs as note on with velocity 0 (default false: `8n` note off, velocity 64). */
  readonly noteOffAsZeroVelocity?: boolean;
}

/** Largest ticks-per-quarter-note division (the top bit of the division word means SMPTE). */
const MAX_PPQ = 0x7fff;
/** Largest value of a variable-length quantity (four bytes of seven bits). */
const MAX_VARIABLE_LENGTH = 0x0fffffff;
/** Microseconds per minute: tempo meta events store microseconds per quarter note. */
const MICROSECONDS_PER_MINUTE = 60_000_000;
/** Largest 24-bit tempo value. */
const MAX_TEMPO_MICROSECONDS = 0xffffff;
/** MIDI clocks per metronome click written in time signatures (one quarter note). */
const CLOCKS_PER_CLICK = 24;
/** Notated 32nd notes per quarter note written in time signatures. */
const THIRTY_SECONDS_PER_QUARTER = 8;
/** Release velocity of `8n` note offs. */
const NOTE_OFF_VELOCITY = 64;

/** Order of events on the same tick: meta first, then programs, note offs, note ons. */
const ORDER_META = 0;
const ORDER_PROGRAM = 1;
const ORDER_NOTE_OFF = 2;
const ORDER_NOTE_ON = 3;

/** One event before serialization. */
interface PendingEvent {
  readonly tick: number;
  readonly order: number;
  /** Channel status byte, or 0 for meta events (which cancel running status). */
  readonly status: number;
  /** For meta events the whole event (`FF type length data`), otherwise the data bytes. */
  readonly data: readonly number[];
}

/** Throws a RangeError unless `value` is an integer in min..max. */
function checkInteger(value: number, min: number, max: number, what: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${what} must be an integer in ${min}..${max}, got ${value}`);
  }
}

/** The bytes of a variable-length quantity (7 bits per byte, high bit = more follows). */
export function encodeVariableLength(value: number): number[] {
  checkInteger(value, 0, MAX_VARIABLE_LENGTH, "a variable-length quantity");
  const bytes = [value & 0x7f];
  for (let rest = value >>> 7; rest > 0; rest >>>= 7) bytes.unshift((rest & 0x7f) | 0x80);
  return bytes;
}

/** Microseconds per quarter note of `bpm`, as a tempo meta event stores it. */
export function bpmToMicrosecondsPerQuarter(bpm: number): number {
  const micros = Math.round(MICROSECONDS_PER_MINUTE / bpm);
  checkInteger(micros, 1, MAX_TEMPO_MICROSECONDS, `the tempo of ${bpm} BPM in microseconds`);
  return micros;
}

/** A meta event `FF type length data`. */
function metaEvent(tick: number, type: number, payload: readonly number[]): PendingEvent {
  return {
    tick,
    order: ORDER_META,
    status: 0,
    data: [0xff, type, ...encodeVariableLength(payload.length), ...payload],
  };
}

/** The conductor events: tempo changes and time signatures. */
function conductorEvents(spec: MidiFileSpec): PendingEvent[] {
  const events: PendingEvent[] = [];
  for (const signature of spec.timeSignatures ?? []) {
    const tick = signature.tick ?? 0;
    const power = Math.log2(signature.denominator);
    checkInteger(signature.numerator, 1, 255, "a time signature numerator");
    checkInteger(power, 0, 7, "the log2 of a time signature denominator");
    events.push(
      metaEvent(tick, 0x58, [
        signature.numerator,
        power,
        CLOCKS_PER_CLICK,
        THIRTY_SECONDS_PER_QUARTER,
      ]),
    );
  }
  for (const tempo of spec.tempos ?? []) {
    const micros = bpmToMicrosecondsPerQuarter(tempo.bpm);
    events.push(metaEvent(tempo.tick, 0x51, [micros >>> 16, (micros >>> 8) & 0xff, micros & 0xff]));
  }
  return events;
}

/** The events of one track: name, program changes and notes. */
function trackEvents(track: MidiEncodeTrack, zeroVelocityOff: boolean): PendingEvent[] {
  const channel = track.channel;
  checkInteger(channel, 0, 15, "a channel");
  const events: PendingEvent[] = [];
  if (track.name !== undefined) {
    events.push(metaEvent(0, 0x03, [...new TextEncoder().encode(track.name)]));
  }
  const programs = [
    ...(track.program === undefined ? [] : [{ tick: 0, program: track.program }]),
    ...(track.programChanges ?? []),
  ];
  for (const { tick, program } of programs) {
    checkInteger(program, 0, 127, "a program");
    events.push({ tick, order: ORDER_PROGRAM, status: 0xc0 | channel, data: [program] });
  }
  for (const note of track.notes) {
    checkInteger(note.note, 0, 127, "a note");
    checkInteger(note.velocity, 1, 127, "a velocity");
    checkInteger(note.durationTicks, 1, MAX_VARIABLE_LENGTH, "a note duration");
    const off = note.tick + note.durationTicks;
    events.push({
      tick: note.tick,
      order: ORDER_NOTE_ON,
      status: 0x90 | channel,
      data: [note.note, note.velocity],
    });
    events.push(
      zeroVelocityOff
        ? { tick: off, order: ORDER_NOTE_OFF, status: 0x90 | channel, data: [note.note, 0] }
        : {
          tick: off,
          order: ORDER_NOTE_OFF,
          status: 0x80 | channel,
          data: [note.note, NOTE_OFF_VELOCITY],
        },
    );
  }
  return events;
}

/** The `MTrk` chunk of `events` (sorted stably by tick and order), ending at `lengthTicks` or later. */
function trackChunk(events: readonly PendingEvent[], spec: MidiFileSpec): number[] {
  const sorted = events.map((event, index) => ({ event, index }))
    .sort((a, b) =>
      a.event.tick - b.event.tick || a.event.order - b.event.order || a.index - b.index
    )
    .map(({ event }) => event);
  const runningStatus = spec.runningStatus ?? true;
  const body: number[] = [];
  let tick = 0;
  let lastStatus = 0;
  for (const event of sorted) {
    checkInteger(event.tick, 0, MAX_VARIABLE_LENGTH, "an event tick");
    body.push(...encodeVariableLength(event.tick - tick));
    tick = event.tick;
    if (event.status === 0) lastStatus = 0;
    else if (!runningStatus || event.status !== lastStatus) {
      body.push(event.status);
      lastStatus = event.status;
    }
    body.push(...event.data);
  }
  const end = Math.max(tick, spec.lengthTicks ?? 0);
  body.push(...encodeVariableLength(end - tick), 0xff, 0x2f, 0x00);
  return [...chunkHeader("MTrk", body.length), ...body];
}

/** A chunk header: four ASCII bytes and a 32-bit big-endian length. */
function chunkHeader(id: string, length: number): number[] {
  return [
    ...[...id].map((character) => character.charCodeAt(0)),
    (length >>> 24) & 0xff,
    (length >>> 16) & 0xff,
    (length >>> 8) & 0xff,
    length & 0xff,
  ];
}

/** Writes a Standard MIDI File (RangeError for values out of range). */
export function encodeMidi(spec: MidiFileSpec): Uint8Array {
  checkInteger(spec.ppq, 1, MAX_PPQ, "the ticks per quarter note");
  const zeroVelocityOff = spec.noteOffAsZeroVelocity ?? false;
  const conductor = conductorEvents(spec);
  const perTrack = spec.tracks.map((track) => trackEvents(track, zeroVelocityOff));
  const chunks = spec.format === 0
    ? [trackChunk([...conductor, ...perTrack.flat()], spec)]
    : [trackChunk(conductor, spec), ...perTrack.map((events) => trackChunk(events, spec))];
  const header = [
    ...chunkHeader("MThd", 6),
    0,
    spec.format,
    chunks.length >>> 8,
    chunks.length & 0xff,
    spec.ppq >>> 8,
    spec.ppq & 0xff,
  ];
  return new Uint8Array([...header, ...chunks.flat()]);
}

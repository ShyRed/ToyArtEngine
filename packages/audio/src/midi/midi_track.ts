/**
 * Reads the events of one `MTrk` chunk (AST-06, M15 contract §8.3) into a {@link MidiEvents}
 * collector shared by every track of a file: notes (note on with velocity 0 is a note off;
 * overlapping notes of one key end first on, first off), program changes, tempos and time
 * signatures. Sysex, other meta events, controllers, pitch bend and aftertouch are skipped.
 * Running status is honoured; sysex and meta events cancel it.
 *
 * @module
 */

import { MIDI_MAX_NOTES } from "../audio_constants.ts";
import type { MidiReader } from "./midi_reader.ts";

/** A finished note before programs are assigned (ticks). */
export interface RawMidiNote {
  readonly tick: number;
  readonly durationTicks: number;
  readonly channel: number;
  readonly note: number;
  readonly velocity: number;
}

/** A program change on a channel. */
export interface MidiProgramChange {
  readonly tick: number;
  readonly channel: number;
  readonly program: number;
}

/** A tempo or time signature event, in file order. */
export interface MidiTimedValue {
  readonly tick: number;
  readonly value: number;
}

/** What the tracks of one file collect. */
export class MidiEvents {
  readonly notes: RawMidiNote[] = [];
  readonly programs: MidiProgramChange[] = [];
  /** BPM values. */
  readonly tempos: MidiTimedValue[] = [];
  /** Beats (quarter notes) per bar of each time signature. */
  readonly timeSignatures: MidiTimedValue[] = [];
  /** Latest end of track, ticks. */
  endTick = 0;
}

/** Microseconds per minute: `bpm = MICROSECONDS_PER_MINUTE / µs per quarter`. */
const MICROSECONDS_PER_MINUTE = 60_000_000;
/** Most beats per bar a Music Score allows (M15 §3.1). */
const MAX_BEATS_PER_BAR = 12;
const META_END_OF_TRACK = 0x2f;
const META_TEMPO = 0x51;
const META_TIME_SIGNATURE = 0x58;

/** A note that is on, waiting for its note off. */
interface OpenNote {
  readonly tick: number;
  readonly velocity: number;
}

/** Reads one track body (the chunk's bytes) into `events`. */
export function readTrack(reader: MidiReader, events: MidiEvents): void {
  /** Channel × 128 + key → notes on, oldest first. */
  const open = new Map<number, OpenNote[]>();
  let tick = 0;
  let status = 0;
  while (reader.remaining > 0) {
    tick += reader.vlq("delta time");
    const eventOffset = reader.offset;
    const first = reader.peek("event");
    if (first >= 0x80) {
      reader.u8("status");
      if (first >= 0xf0) {
        status = 0;
        if (readSystemEvent(reader, first, tick, eventOffset, events)) break;
        continue;
      }
      status = first;
    } else if (status === 0) {
      throw reader.fail("a data byte without a running status", eventOffset);
    }
    readChannelEvent(reader, status, tick, eventOffset, open, events);
  }
  // Notes still on at the end of their track end there.
  for (const [key, notes] of open) {
    for (const note of notes) pushNote(events, note, tick, key, reader, reader.offset);
  }
  events.endTick = Math.max(events.endTick, tick);
}

/** Sysex and meta events; true at the end of the track. */
function readSystemEvent(
  reader: MidiReader,
  status: number,
  tick: number,
  eventOffset: number,
  events: MidiEvents,
): boolean {
  if (status === 0xf0 || status === 0xf7) {
    reader.skip(reader.vlq("sysex length"), "sysex event");
    return false;
  }
  if (status !== 0xff) {
    throw reader.fail(`unexpected status byte 0x${status.toString(16)} in a track`, eventOffset);
  }
  const type = reader.u8("meta event type");
  const length = reader.vlq("meta event length");
  const data = reader.bytes(length, "meta event");
  if (type === META_END_OF_TRACK) return true;
  if (type === META_TEMPO && length >= 3) {
    const microseconds = (data[0] << 16) | (data[1] << 8) | data[2];
    if (microseconds === 0) throw reader.fail("a tempo of 0 µs per quarter note", eventOffset);
    events.tempos.push({ tick, value: MICROSECONDS_PER_MINUTE / microseconds });
  } else if (type === META_TIME_SIGNATURE && length >= 2) {
    events.timeSignatures.push({ tick, value: beatsPerBarOf(data[0], data[1]) });
  }
  return false;
}

/**
 * Beats (quarter notes) per bar of a time signature `numerator / 2^denominatorPower`, rounded and
 * kept within 1..12 (a Music Score's limits): 3/4 → 3, 6/8 → 3, 2/2 → 4.
 */
export function beatsPerBarOf(numerator: number, denominatorPower: number): number {
  const quarters = numerator * 4 / 2 ** Math.min(denominatorPower, 6);
  return Math.min(Math.max(Math.round(quarters), 1), MAX_BEATS_PER_BAR);
}

/** Channel voice messages (0x80–0xEF). */
function readChannelEvent(
  reader: MidiReader,
  status: number,
  tick: number,
  eventOffset: number,
  open: Map<number, OpenNote[]>,
  events: MidiEvents,
): void {
  const kind = status & 0xf0;
  const channel = status & 0x0f;
  const data1 = dataByte(reader, "channel event data");
  if (kind === 0xc0) {
    events.programs.push({ tick, channel, program: data1 });
    return;
  }
  if (kind === 0xd0) return; // channel aftertouch
  const data2 = dataByte(reader, "channel event data");
  if (kind !== 0x80 && kind !== 0x90) return; // key pressure, controllers, pitch bend
  const key = channel * 128 + data1;
  if (kind === 0x90 && data2 > 0) {
    const notes = open.get(key);
    if (notes === undefined) open.set(key, [{ tick, velocity: data2 }]);
    else notes.push({ tick, velocity: data2 });
    return;
  }
  const notes = open.get(key);
  const started = notes?.shift();
  if (started === undefined) return; // a note off without a note on
  if (notes!.length === 0) open.delete(key);
  pushNote(events, started, tick, key, reader, eventOffset);
}

/** A data byte (< 0x80). */
function dataByte(reader: MidiReader, what: string): number {
  const offset = reader.offset;
  const value = reader.u8(what);
  if (value >= 0x80) {
    throw reader.fail(`${what} 0x${value.toString(16)} is not a data byte`, offset);
  }
  return value;
}

function pushNote(
  events: MidiEvents,
  started: OpenNote,
  endTick: number,
  key: number,
  reader: MidiReader,
  offset: number,
): void {
  if (events.notes.length >= MIDI_MAX_NOTES) {
    throw reader.fail(`more than ${MIDI_MAX_NOTES} notes`, offset);
  }
  events.notes.push({
    tick: started.tick,
    durationTicks: endTick - started.tick,
    channel: key >> 7,
    note: key & 0x7f,
    velocity: started.velocity,
  });
}

/**
 * The Standard MIDI File parser (AST-06, M15 contract §8.3): formats 0 and 1 with a PPQ division
 * into a {@link MidiSong}. Pure and lazy (loaded with `@toyart/audio/runtime`); the runtime parses
 * each `midi` Asset once. Format 2, SMPTE division, a truncated chunk or event, more than
 * {@link MIDI_MAX_NOTES} notes, a file over {@link MIDI_MAX_BYTES} or one lasting more than
 * {@link MIDI_MAX_BARS} bars fail with TAE9811 (the reason and the byte offset).
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import { MIDI_MAX_BYTES } from "../audio_constants.ts";
import { MidiReader } from "./midi_reader.ts";
import { MidiEvents, type MidiProgramChange, readTrack } from "./midi_track.ts";
import { MIDI_MAX_BARS, type MidiNote, type MidiSong, type MidiTempo } from "./midi_types.ts";

/** Optional context of {@link parseMidi}. */
export interface ParseMidiOptions {
  /** Named in TAE9811 messages (an Asset ID); default "MIDI file". */
  readonly source?: string;
  /** Receives the debug note about ignored later time signatures. */
  readonly log?: Logger;
}

/** Tempo of a file without a tempo event (the SMF default). */
const DEFAULT_MIDI_BPM = 120;
/** Bar length of a file without a time signature, beats. */
const DEFAULT_BEATS_PER_BAR = 4;
/** Length of the `MThd` body this parser reads (longer headers are allowed and skipped). */
const HEADER_LENGTH = 6;

/** Parses a Standard MIDI File (TAE9811 with the reason and byte offset). */
export function parseMidi(bytes: Uint8Array, options: ParseMidiOptions = {}): MidiSong {
  const reader = new MidiReader(bytes, options.source ?? "MIDI file");
  if (bytes.length > MIDI_MAX_BYTES) {
    throw reader.fail(`the file is ${bytes.length} bytes, more than 1 MiB`, MIDI_MAX_BYTES);
  }
  if (reader.remaining < 4 || reader.chunkId("header id") !== "MThd") {
    throw reader.fail('the file does not start with "MThd" (not a Standard MIDI File)', 0);
  }
  const headerLength = reader.u32("header length");
  if (headerLength < HEADER_LENGTH) {
    throw reader.fail(`the header is ${headerLength} bytes, at least ${HEADER_LENGTH}`, 4);
  }
  const header = reader.sub(headerLength, "header");
  const format = header.u16("format");
  const trackCount = header.u16("track count");
  const division = header.u16("division");
  if (format === 2) throw reader.fail("format 2 (independent patterns) is not supported", 8);
  if (format !== 0 && format !== 1) throw reader.fail(`unknown format ${format}`, 8);
  if (trackCount === 0) throw reader.fail("the file has no tracks", 10);
  if (format === 0 && trackCount !== 1) {
    throw reader.fail(`format 0 holds one track, the header says ${trackCount}`, 10);
  }
  if ((division & 0x8000) !== 0) throw reader.fail("SMPTE time division is not supported", 12);
  if (division === 0) throw reader.fail("a division of 0 ticks per quarter note", 12);

  const events = new MidiEvents();
  let tracks = 0;
  while (tracks < trackCount) {
    if (reader.remaining === 0) {
      throw reader.fail(`the header announces ${trackCount} tracks, the file holds ${tracks}`);
    }
    const id = reader.chunkId("chunk id");
    const length = reader.u32("chunk length");
    const body = reader.sub(length, `chunk "${id}"`);
    if (id !== "MTrk") continue; // unknown chunk types are skipped (SMF rule)
    readTrack(body, events);
    tracks++;
  }
  const song = assembleSong(format, division, events, options.log);
  const bars = Math.ceil(song.lengthTicks / (song.ppq * song.beatsPerBar));
  if (bars > MIDI_MAX_BARS) {
    // Long delta times in a small file would otherwise make a score of billions of bars.
    throw reader.fail(`the file lasts ${bars} bars, more than ${MIDI_MAX_BARS}`, bytes.length);
  }
  return song;
}

/** Sorts and completes what the tracks collected. */
function assembleSong(
  format: 0 | 1,
  ppq: number,
  events: MidiEvents,
  log: Logger | undefined,
): MidiSong {
  const notes = assignPrograms(events);
  notes.sort((a, b) => a.tick - b.tick || a.channel - b.channel || a.note - b.note);
  let lengthTicks = events.endTick;
  for (const note of notes) lengthTicks = Math.max(lengthTicks, note.tick + note.durationTicks);
  const signatures = stableSortByTick(events.timeSignatures);
  if (signatures.length > 1) {
    log?.debug("MIDI time signature changes after the first are ignored", {
      ignored: signatures.length - 1,
    });
  }
  return {
    format,
    ppq,
    tempos: tempoMap(events),
    beatsPerBar: signatures[0]?.value ?? DEFAULT_BEATS_PER_BAR,
    notes,
    lengthTicks,
  };
}

/** Tempos sorted by tick, one per tick (the later event wins), starting at tick 0. */
function tempoMap(events: MidiEvents): MidiTempo[] {
  const tempos: MidiTempo[] = [];
  for (const { tick, value } of stableSortByTick(events.tempos)) {
    if (tempos.length > 0 && tempos[tempos.length - 1].tick === tick) tempos.pop();
    tempos.push({ tick, bpm: value });
  }
  if (tempos.length === 0 || tempos[0].tick > 0) {
    tempos.unshift({ tick: 0, bpm: DEFAULT_MIDI_BPM });
  }
  return tempos;
}

/**
 * Gives each note the program active on its channel at its start: the last program change with
 * a tick ≤ the note's (program 0 before any), across all tracks of the file.
 */
function assignPrograms(events: MidiEvents): MidiNote[] {
  const byChannel: MidiProgramChange[][] = Array.from({ length: 16 }, () => []);
  for (const change of stableSortByTick(events.programs)) byChannel[change.channel].push(change);
  return events.notes.map((note) => ({
    ...note,
    program: programAt(byChannel[note.channel], note.tick),
  }));
}

/** The program of the last change at or before `tick` (binary search), else 0. */
function programAt(changes: readonly MidiProgramChange[], tick: number): number {
  let low = 0;
  let high = changes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (changes[middle].tick <= tick) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? 0 : changes[low - 1].program;
}

/** A copy sorted by tick, keeping file order among equal ticks. */
function stableSortByTick<T extends { readonly tick: number }>(values: readonly T[]): T[] {
  return [...values].sort((a, b) => a.tick - b.tick);
}

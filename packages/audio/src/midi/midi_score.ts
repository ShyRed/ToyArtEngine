/**
 * MIDI Song → Music Score (AUD-09, M15 contract §8.3): one section "main" of whole bars, the
 * tempo map from the file, notes through the General MIDI mapping (channel 10 is the felt drum
 * kit, played by percussion key), every channel in layer `base` unless the options say otherwise.
 *
 * A file longer than a Music Section allows (256 bars or {@link MUSIC_MAX_NOTES_PER_SECTION}
 * notes) continues in sections "main2", "main3", ... chained by `next`, so a long file still
 * plays whole and the score stays valid. A file that cannot fit a valid score (more than
 * {@link MIDI_MAX_BARS} bars or 32 sections, or one bar over the note cap) fails with TAE9811
 * instead of losing notes.
 *
 * @module
 */

import type {
  MusicLayerSpec,
  MusicNote,
  MusicScore,
  MusicSectionSpec,
  MusicTempoChange,
} from "@toyart/procgen";
import { gmProgramInstrument } from "@toyart/procgen/music";
import { MUSIC_MAX_NOTES_PER_SECTION } from "../audio_constants.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";
import {
  MIDI_MAX_BARS,
  MIDI_MAX_SECTION_BARS,
  MIDI_MAX_SECTIONS,
  type MidiNote,
  type MidiScoreOptions,
  type MidiSong,
} from "./midi_types.ts";

/** Channel 10 of the MIDI spec (0-based 9): General MIDI percussion. */
export const MIDI_DRUM_CHANNEL = 9;
/** The Toy Instrument of the percussion channel. */
export const MIDI_DRUM_INSTRUMENT = "feltDrums";
/** Name of the first (usually only) section of a MIDI score. */
export const MIDI_SECTION_NAME = "main";
/** Layer of channels the options do not place. */
export const MIDI_DEFAULT_LAYER = "base";
/** Tempo limits of a Music Score, BPM (M15 §3.1). */
const MIN_SCORE_BPM = 20;
const MAX_SCORE_BPM = 300;
/** Highest MIDI velocity. */
const MAX_VELOCITY = 127;

/** One section "main" of whole bars, tempo map from the file, notes through the GM mapping. */
export function midiToScore(song: MidiSong, options: MidiScoreOptions = {}): MusicScore {
  const beatsPerBar = song.beatsPerBar;
  const barTicks = song.ppq * beatsPerBar;
  let lastTick = 0;
  for (const note of song.notes) lastTick = Math.max(lastTick, note.tick);
  const bars = Math.max(
    Math.ceil(song.lengthTicks / barTicks),
    song.notes.length > 0 ? Math.floor(lastTick / barTicks) + 1 : 1,
    1,
  );
  const source = options.name ?? "MIDI file";
  if (bars > MIDI_MAX_BARS) {
    throw invalid(source, `the file lasts ${bars} bars, more than ${MIDI_MAX_BARS}`);
  }
  const layerOf = (channel: number): string => options.layers?.[channel] ?? MIDI_DEFAULT_LAYER;
  const parts = splitSections(song.notes, bars, barTicks, source);
  if (parts.length > MIDI_MAX_SECTIONS) {
    throw invalid(
      source,
      `the file needs ${parts.length} sections, a score holds at most ${MIDI_MAX_SECTIONS}`,
    );
  }
  const sections = parts.map((part, index, all) =>
    sectionOf(part, index, all.length, song, options, layerOf)
  );
  const [first, ...changes] = song.tempos;
  const tempoChanges: MusicTempoChange[] = changes.map((tempo) => ({
    beat: tempo.tick / song.ppq,
    bpm: clampBpm(tempo.bpm),
  }));
  return {
    name: options.name ?? "midi",
    bpm: clampBpm(first?.bpm ?? 120),
    beatsPerBar,
    ...(tempoChanges.length > 0 ? { tempoChanges } : {}),
    layers: layersOf(song.notes, layerOf),
    sections,
    start: MIDI_SECTION_NAME,
  };
}

/** A run of whole bars and the notes that start in it. */
interface SectionPart {
  readonly startBar: number;
  readonly bars: number;
  readonly startTick: number;
  readonly notes: readonly MidiNote[];
}

/**
 * Splits the bars into sections of at most 256 bars and the note cap each (usually one). A single
 * bar holding more notes than a section allows fails with TAE9811 (sections are whole bars).
 */
function splitSections(
  notes: readonly MidiNote[],
  totalBars: number,
  barTicks: number,
  source: string,
): SectionPart[] {
  const parts: SectionPart[] = [];
  let index = 0;
  let startBar = 0;
  while (startBar < totalBars) {
    const first = index;
    let bar = startBar;
    while (bar < totalBars && bar - startBar < MIDI_MAX_SECTION_BARS) {
      const barEnd = (bar + 1) * barTicks;
      let next = index;
      while (next < notes.length && notes[next].tick < barEnd) next++;
      if (next - first > MUSIC_MAX_NOTES_PER_SECTION) {
        if (bar === startBar) {
          throw invalid(
            source,
            `bar ${bar + 1} holds ${
              next - index
            } notes, a section at most ${MUSIC_MAX_NOTES_PER_SECTION}`,
          );
        }
        break;
      }
      index = next;
      bar++;
    }
    parts.push({
      startBar,
      bars: bar - startBar,
      startTick: startBar * barTicks,
      notes: notes.slice(first, index),
    });
    startBar = bar;
  }
  return parts;
}

/** The TAE9811 error of a file that cannot become a valid score. */
function invalid(source: string, reason: string) {
  return audioRuntimeErrors.invalidMidi({ source, reason, offset: 0 });
}

/** The section name of part `index`: "main", "main2", "main3", ... */
function sectionName(index: number): string {
  return index === 0 ? MIDI_SECTION_NAME : `${MIDI_SECTION_NAME}${index + 1}`;
}

function sectionOf(
  part: SectionPart,
  index: number,
  count: number,
  song: MidiSong,
  options: MidiScoreOptions,
  layerOf: (channel: number) => string,
): MusicSectionSpec {
  const notes: Record<string, MusicNote[]> = {};
  for (const note of part.notes) {
    const layer = layerOf(note.channel);
    (notes[layer] ??= []).push({
      beat: (note.tick - part.startTick) / song.ppq,
      length: Math.max(note.durationTicks, 1) / song.ppq,
      note: note.note,
      velocity: note.velocity / MAX_VELOCITY,
      instrument: instrumentOf(note, options),
    });
  }
  const last = index === count - 1;
  const loop = options.loop ?? true;
  const next = !last ? sectionName(index + 1) : loop ? MIDI_SECTION_NAME : null;
  return {
    name: sectionName(index),
    bars: part.bars,
    ...(next === sectionName(index) ? {} : { next }),
    notes,
  };
}

/** `instruments[channel]`, else the felt drums on channel 10, else the GM program's instrument. */
function instrumentOf(note: MidiNote, options: MidiScoreOptions): string {
  const chosen = options.instruments?.[note.channel];
  if (chosen !== undefined) return chosen;
  if (note.channel === MIDI_DRUM_CHANNEL) return MIDI_DRUM_INSTRUMENT;
  return gmProgramInstrument(note.program);
}

/** The layers the notes use, in channel order (threshold 0, so they play at any intensity). */
function layersOf(
  notes: readonly MidiNote[],
  layerOf: (channel: number) => string,
): MusicLayerSpec[] {
  const used = new Set<number>();
  for (const note of notes) used.add(note.channel);
  const names: string[] = [];
  for (let channel = 0; channel < 16; channel++) {
    if (!used.has(channel)) continue;
    const name = layerOf(channel);
    if (!names.includes(name)) names.push(name);
  }
  if (names.length === 0) names.push(MIDI_DEFAULT_LAYER);
  return names.map((name) => ({ name, threshold: 0 }));
}

function clampBpm(bpm: number): number {
  return Math.min(Math.max(bpm, MIN_SCORE_BPM), MAX_SCORE_BPM);
}

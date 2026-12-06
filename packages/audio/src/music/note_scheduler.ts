/**
 * The lookahead note scheduler (AUD-09, M15 contract §6.4, ADR 0097): each pass starts every note
 * of a score run whose time falls before the window's end (`currentTime + MUSIC_LOOKAHEAD_S`) with
 * `start(when)`, so the render thread plays it even through a main-thread stall. One cursor per
 * section segment and Music Layer walks the notes in order.
 *
 * A note already past when scheduled starts at once and counts as late; one later than
 * {@link MAX_NOTE_LATENESS_S} is dropped and counts as missed.
 *
 * Layer gating: a note plays when its layer is on, or fading out at the note's time. Notes of an
 * off layer are skipped up to the next undecided bar boundary and wait beyond it, so a layer that
 * turns on there schedules its notes from that boundary.
 *
 * @module
 */

import type { MusicNote } from "@toyart/procgen";
import { DEFAULT_NOTE_RELEASE_MS, MUSIC_LOOKAHEAD_S } from "../audio_constants.ts";
import { dbToGain } from "../mixer/gain_math.ts";
import type { NoteLookup, NoteVoice } from "./note_bank.ts";
import { type NoteStart, velocityGain } from "./note_slots.ts";
import type { MusicCounters, MusicNoteRecord } from "./music_stats.ts";
import { NEXT_BOUNDARY, type ScoreRun, type SectionSegment } from "./score_run.ts";

/**
 * A note later than this when scheduled is dropped and counted as missed, s: after a long stall
 * (a pipeline compile, a Level load) the overdue notes would otherwise all start at once.
 */
export const MAX_NOTE_LATENESS_S = MUSIC_LOOKAHEAD_S;

/** Longest held note, s: pitched presets render at most `SFX_MAX_DURATION_MS` (2000 ms). */
const MAX_HELD_NOTE_S = 2;

/** {@link NoteScheduler.window} index: the audio clock now, s. */
export const WINDOW_NOW = 0;
/** {@link NoteScheduler.window} index: notes before this audio time are scheduled, s. */
export const WINDOW_UNTIL = 1;

/** What the scheduler plays notes through. */
export interface NoteSchedulerDeps {
  /** The note bank's lookup (fills `out`). */
  voice(instrument: string, note: number, out: NoteVoice): NoteLookup;
  /** The note slots. */
  start(note: NoteStart): void;
  readonly counters: MusicCounters;
  /** Receives every scheduled note (a reused record). */
  readonly onNote?: (record: MusicNoteRecord) => void;
}

/** A note's fate at a pass: played now. */
const PLAY = 0;
/** Skipped: its layer is off at its time. */
const SKIP = 1;
/** Waits: its layer's state at its time is not decided yet. */
const WAIT = 2;

/** Schedules the notes of score runs within the lookahead window. */
export class NoteScheduler {
  /** `[now, until]`, s: set before {@link scheduleRun} (typed so passes never box numbers). */
  readonly window = new Float64Array(2);
  readonly #deps: NoteSchedulerDeps;
  readonly #voice: NoteVoice = { buffer: null, playbackRate: 1, instrument: null };
  readonly #start: NoteStart;
  readonly #record: MusicNoteRecord = {
    instrument: "",
    note: 0,
    velocity: 0,
    layer: "",
    timeS: 0,
  };

  constructor(deps: NoteSchedulerDeps) {
    this.#deps = deps;
    this.#start = {
      buffer: null as unknown as AudioBuffer,
      playbackRate: 1,
      startS: 0,
      gain: 1,
      holdEndS: NaN,
      releaseS: 0,
      destination: null as unknown as AudioNode,
      group: 0,
    };
  }

  /** Schedules every due note of `run`'s segments before `window[WINDOW_UNTIL]`. */
  scheduleRun(run: ScoreRun): void {
    const segments = run.segments;
    for (let s = 0; s < segments.length; s++) {
      const segment = segments[s];
      const notes = run.sectionOf(segment).notes;
      if (notes === undefined) continue;
      for (let layer = 0; layer < run.layers.length; layer++) {
        const name = run.layers[layer].name;
        const layerNotes = Object.hasOwn(notes, name) ? notes[name] : undefined;
        if (layerNotes !== undefined) this.#scheduleLayer(run, segment, layer, layerNotes);
      }
    }
  }

  #scheduleLayer(
    run: ScoreRun,
    segment: SectionSegment,
    layer: number,
    notes: readonly MusicNote[],
  ): void {
    const until = this.window[WINDOW_UNTIL];
    const endBeat = segment.endBar * run.beatsPerBar;
    while (segment.cursors[layer] < notes.length) {
      const index = segment.cursors[layer];
      const note = notes[index];
      const beat = segment.startBar * run.beatsPerBar + note.beat;
      if (beat >= endBeat) {
        segment.cursors[layer] = notes.length;
        return;
      }
      if (Number.isNaN(segment.nextTimes[layer])) {
        segment.nextTimes[layer] = run.clock.timeOf(beat) + (note.nudgeMs ?? 0) / 1000;
      }
      const time = segment.nextTimes[layer];
      if (time >= until) return;
      const gate = this.#gate(run, layer, time);
      if (gate === WAIT) return;
      if (gate === PLAY) this.#play(run, segment, layer, note, beat, time);
      segment.cursors[layer] = index + 1;
      segment.nextTimes[layer] = NaN;
    }
  }

  /** Plays when the layer is on or fading out at `time`; skips decided-off; waits undecided. */
  #gate(run: ScoreRun, layer: number, time: number): number {
    if (run.plan.states[layer].active || time < run.fadeOutEnds[layer]) return PLAY;
    return time < run.times[NEXT_BOUNDARY] ? SKIP : WAIT;
  }

  #play(
    run: ScoreRun,
    segment: SectionSegment,
    layer: number,
    note: MusicNote,
    beat: number,
    time: number,
  ): void {
    const deps = this.#deps;
    const counters = deps.counters;
    const voice = this.#voice;
    const now = this.window[WINDOW_NOW];
    const overdue = time < now - MAX_NOTE_LATENESS_S;
    if (overdue || deps.voice(note.instrument, note.note, voice) !== "ready") {
      counters.missed++;
      return;
    }
    const instrument = voice.instrument!;
    const start = this.#start;
    start.buffer = voice.buffer!;
    start.playbackRate = voice.playbackRate;
    start.startS = time < now ? now : time;
    start.gain = velocityGain(note.velocity) * dbToGain(instrument.gainDb ?? 0);
    start.holdEndS = NaN;
    start.releaseS = 0;
    if (instrument.kind === "pitched" && instrument.sustain) {
      const lengthS = run.clock.timeOf(beat + note.length) - run.clock.timeOf(beat);
      start.holdEndS = start.startS + Math.min(lengthS, MAX_HELD_NOTE_S);
      start.releaseS = (instrument.releaseMs ?? DEFAULT_NOTE_RELEASE_MS) / 1000;
    }
    start.destination = run.layers[layer].node;
    start.group = segment.id;
    deps.start(start);
    counters.scheduled++;
    if (time < now) counters.late++;
    const onNote = deps.onNote;
    if (onNote !== undefined) {
      const record = this.#record;
      record.instrument = note.instrument;
      record.note = note.note;
      record.velocity = note.velocity;
      record.layer = run.layers[layer].name;
      record.timeS = start.startS;
      onNote(record);
    }
  }
}

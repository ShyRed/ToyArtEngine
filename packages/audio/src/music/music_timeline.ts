/**
 * The music timeline (AUD-07, M15 contract §4, ADR 0099): which Music Clock is heard when. Every
 * score run and every track with a tempo adds an entry from its start; stopping or replacing the
 * music ends an entry. The `musicTime` snapshot, `clock.onBeat` listeners and the engine's
 * `musicBeat` events all read the clock of the entry heard at a time from here.
 *
 * @module
 */

import type { MusicClock } from "./music_clock.ts";
import type { ScoreRun } from "./score_run.ts";

/** Entries ended longer ago than this are dropped, s. */
const ENTRY_KEEP_S = 2;
/** A beat closer than this to the asked time counts as at it, s. */
const SAME_TIME_S = 1e-9;

/** One piece of music on the timeline. */
interface TimelineEntry {
  readonly clock: MusicClock;
  /** First heard, s. */
  readonly startS: number;
  /** The score run (sections, end), or null for a track. */
  readonly run: ScoreRun | null;
  /** End of a track entry, s (score entries end with their run). */
  endS: number;
}

/** One beat as the timeline reports it (a reused record). */
export interface TimelineBeat {
  /** Beat index since the music started. */
  beat: number;
  bar: number;
  beatInBar: number;
  downbeat: boolean;
  /** The Music Section heard at the beat, null for tracks. */
  section: string | null;
  /** Audio time of the beat, s. */
  atS: number;
}

/** Which clock is heard when. */
export class MusicTimeline {
  readonly #entries: TimelineEntry[] = [];
  #version = 0;

  /** Changes whenever an entry is added or ended (beat listeners re-arm on it). */
  get version(): number {
    return this.#version;
  }

  /** Adds a score run, heard from its start. */
  addRun(run: ScoreRun): void {
    this.#add({ clock: run.clock, startS: run.startS, run, endS: Infinity });
  }

  /** Adds a track with a tempo, heard from `startS`. */
  addTrack(clock: MusicClock, startS: number): void {
    this.#add({ clock, startS, run: null, endS: Infinity });
  }

  /** Ends the track entries at `atS` (score runs end through their own fade-out or end). */
  endTracks(atS: number): void {
    for (const entry of this.#entries) {
      if (entry.run === null && entry.endS > atS) {
        entry.endS = Math.max(atS, entry.startS);
        this.#version++;
      }
    }
  }

  /** The clock heard at `timeS`, null when silent or a track without tempo plays. */
  clockAt(timeS: number): MusicClock | null {
    return this.#entryAt(timeS)?.clock ?? null;
  }

  /** The score run heard at `timeS`, else null. */
  runAt(timeS: number): ScoreRun | null {
    return this.#entryAt(timeS)?.run ?? null;
  }

  /** The Music Section heard at `timeS`, null for tracks and silence. */
  sectionAt(timeS: number): string | null {
    return this.#entryAt(timeS)?.run?.sectionAt(timeS) ?? null;
  }

  /**
   * Writes the first beat heard strictly after `afterS` into `out`; false when no music with a
   * tempo is planned after it. A beat belongs to the entry heard at its time.
   */
  nextBeatAfter(afterS: number, out: TimelineBeat): boolean {
    const entries = this.#entries;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const limit = Math.min(
        endOf(entry),
        i + 1 < entries.length ? entries[i + 1].startS : Infinity,
      );
      if (limit <= afterS || limit <= entry.startS) continue;
      const clock = entry.clock;
      let beat = clock.nextBeat(Math.max(afterS, entry.startS));
      if (clock.timeOf(beat) <= afterS + SAME_TIME_S) beat++;
      const atS = clock.timeOf(beat);
      if (atS >= limit) continue;
      const beatsPerBar = clock.beatsPerBar;
      out.beat = beat;
      out.bar = Math.floor(beat / beatsPerBar);
      out.beatInBar = beat - out.bar * beatsPerBar;
      out.downbeat = out.beatInBar === 0;
      out.section = entry.run?.sectionAt(atS) ?? null;
      out.atS = atS;
      return true;
    }
    return false;
  }

  /** Drops entries that ended before `nowS − ENTRY_KEEP_S`. */
  prune(nowS: number): void {
    const entries = this.#entries;
    while (entries.length > 0 && endOf(entries[0]) < nowS - ENTRY_KEEP_S) entries.shift();
  }

  /** The latest entry started by `timeS` when it is still heard then. */
  #entryAt(timeS: number): TimelineEntry | null {
    const entries = this.#entries;
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry.startS <= timeS) return timeS < endOf(entry) ? entry : null;
    }
    return null;
  }

  #add(entry: TimelineEntry): void {
    const entries = this.#entries;
    // Entries stay sorted by start; a later start replaces anything planned after it.
    while (entries.length > 0 && entries[entries.length - 1].startS >= entry.startS) entries.pop();
    entries.push(entry);
    this.#version++;
  }
}

/** When an entry stops being heard. */
function endOf(entry: TimelineEntry): number {
  return entry.run === null ? entry.endS : entry.run.heardUntilS;
}

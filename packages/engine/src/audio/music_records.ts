/**
 * The rings and the beat log behind `__toyart.audio.music` (M15 contract §11.3): the last 128
 * scheduled notes, the last 64 layer changes and section switches, and the `onBeat` log of the
 * beat-timing gate. Loaded with the lazy audio entry (`audio_lazy.ts`): notes and changes only
 * happen once the runtime exists, so the rings are created on the first record.
 *
 * @module
 */

import type { MusicBeatEvent, MusicChangeRecord, MusicNoteRecord } from "@toyart/audio";

/** Notes kept by `recentNotes()`. */
export const RECENT_MUSIC_NOTES = 128;
/** Changes kept by `changes()`. */
export const RECENT_MUSIC_CHANGES = 64;

/** One scheduled note (`recentNotes()`). */
export interface MusicNoteEntry {
  readonly instrument: string;
  readonly note: number;
  readonly velocity: number;
  readonly layer: string;
  /** Audio time the note starts, s. */
  readonly timeS: number;
}

/** One layer change or section switch (`changes()`). */
export interface MusicChangeEntry {
  readonly kind: "layer" | "section";
  readonly name: string;
  readonly on: boolean;
  /** Audio time the change starts, s. */
  readonly atS: number;
  readonly bar: number;
  /** The Music Clock's time of `bar`, s. */
  readonly barTimeS: number;
}

/** One `onBeat` call (`stopBeatLog()`). */
export interface BeatLogEntry {
  readonly beat: number;
  /** Audio time of the beat, s. */
  readonly atS: number;
  /** `performance.now()` when the listener ran, ms. */
  readonly firedPerfMs: number;
  /** `performance.now()` at which the beat is heard, from a fresh output timestamp, ms. */
  readonly expectedPerfMs: number;
}

/** A fixed-size ring of copies, oldest first. */
class Ring<T> {
  readonly #items: (T | undefined)[];
  #next = 0;
  #count = 0;

  constructor(size: number) {
    this.#items = new Array<T | undefined>(size);
  }

  push(item: T): void {
    this.#items[this.#next] = item;
    this.#next = (this.#next + 1) % this.#items.length;
    this.#count = Math.min(this.#count + 1, this.#items.length);
  }

  list(): T[] {
    const size = this.#items.length;
    const first = (this.#next - this.#count + size) % size;
    const list: T[] = [];
    for (let i = 0; i < this.#count; i++) list.push(this.#items[(first + i) % size]!);
    return list;
  }
}

/** The recorded notes and changes of one Game. */
export class MusicRecords {
  readonly #notes = new Ring<MusicNoteEntry>(RECENT_MUSIC_NOTES);
  readonly #changes = new Ring<MusicChangeEntry>(RECENT_MUSIC_CHANGES);

  /** Copies a scheduled note. */
  pushNote(record: MusicNoteRecord): void {
    this.#notes.push({
      instrument: record.instrument,
      note: record.note,
      velocity: record.velocity,
      layer: record.layer,
      timeS: record.timeS,
    });
  }

  /** Copies a layer change or section switch. */
  pushChange(record: MusicChangeRecord): void {
    this.#changes.push({
      kind: record.kind,
      name: record.name,
      on: record.on,
      atS: record.atS,
      bar: record.bar,
      barTimeS: record.barTimeS,
    });
  }

  /** The last {@link RECENT_MUSIC_NOTES} notes, oldest first. */
  notes(): MusicNoteEntry[] {
    return this.#notes.list();
  }

  /** The last {@link RECENT_MUSIC_CHANGES} changes, oldest first. */
  changes(): MusicChangeEntry[] {
    return this.#changes.list();
  }
}

/** What the beat log reads to map an audio time to `performance.now()`. */
export interface BeatLogClock {
  /** `performance.now()`, ms. */
  now(): number;
  /** The `performance.now()` time (ms) at which audio time `atS` is heard. */
  heardPerfMs(atS: number): number;
}

/** Records `onBeat` calls with their fire time and the expected heard time. */
export class BeatLog {
  readonly #clock: BeatLogClock;
  readonly #entries: BeatLogEntry[] = [];

  constructor(clock: BeatLogClock) {
    this.#clock = clock;
  }

  /** The `onBeat` listener. */
  readonly listener = (event: MusicBeatEvent): void => {
    const firedPerfMs = this.#clock.now();
    this.#entries.push({
      beat: event.beat,
      atS: event.atS,
      firedPerfMs,
      expectedPerfMs: this.#clock.heardPerfMs(event.atS),
    });
  };

  /** The calls so far, in order. */
  entries(): BeatLogEntry[] {
    return this.#entries.slice();
  }
}

/** The parts of an `AudioContext` the heard-time mapping reads. */
export interface OutputTimestampSource {
  readonly currentTime: number;
  readonly outputLatency?: number;
  readonly baseLatency?: number;
  getOutputTimestamp?(): AudioTimestamp;
}

/**
 * The beat log's clock over a context: a fresh `getOutputTimestamp()` for every beat when it
 * reports a running output, else `currentTime` minus the output latency (M15 §4.2).
 */
export function outputTimestampClock(
  context: OutputTimestampSource,
  now: () => number = () => performance.now(),
): BeatLogClock {
  return {
    now,
    heardPerfMs(atS) {
      const stamp = context.getOutputTimestamp?.();
      if (
        stamp?.contextTime !== undefined && stamp.performanceTime !== undefined &&
        stamp.performanceTime > 0
      ) {
        return stamp.performanceTime + (atS - stamp.contextTime) * 1000;
      }
      const latency = context.outputLatency ?? context.baseLatency ?? 0;
      const heard = context.currentTime - (Number.isFinite(latency) && latency > 0 ? latency : 0);
      return now() + (atS - heard) * 1000;
    },
  };
}

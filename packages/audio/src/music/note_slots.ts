/**
 * Note slots (AUD-09, M15 contract §6.4, ADR 0097): at most `count` notes sound or wait to start at
 * once, outside the voice pool. Each note plays through its own pooled gain node (velocity and
 * release) into its Music Layer's gain; a note over the limit steals the note that started
 * earliest (a short fade, M14's steal fade).
 *
 * Every note is tracked until it ends, pending ones included, so {@link NoteSlots.cancelFrom} and
 * {@link NoteSlots.stopAll} reach all of them. A stolen note fades on its own gain into its own
 * layer while the new note starts on another gain: a steal never routes one layer's note through
 * another layer's gain.
 *
 * @module
 */

import { STEAL_FADE_S } from "../audio_constants.ts";
import { dbToGain } from "../mixer/gain_math.ts";

/** Velocity 0 is this many dB below velocity 1 (TUNED, one curve for every note). */
const VELOCITY_RANGE_DB = 24;

/** Velocity (0..1) → linear gain: `dbToGain(−24 × (1 − velocity))`. */
export function velocityGain(velocity: number): number {
  const clamped = velocity < 0 ? 0 : velocity > 1 ? 1 : velocity;
  return dbToGain(-VELOCITY_RANGE_DB * (1 - clamped));
}

/** One note to start; the scheduler fills one reused record. */
export interface NoteStart {
  /** The Pitch Zone or drum piece buffer. */
  buffer: AudioBuffer;
  playbackRate: number;
  /** Audio time the note starts, s. */
  startS: number;
  /** Linear gain (velocity, instrument and layer trims). */
  gain: number;
  /** End of a held note (sustain instruments), s; NaN lets the buffer ring out. */
  holdEndS: number;
  /** Release after `holdEndS`, s. */
  releaseS: number;
  /** The Music Layer gain node the note plays into. */
  destination: AudioNode;
  /** Who scheduled it (a score run's section segment), for {@link NoteSlots.cancelFrom}. */
  group: number;
}

/** One tracked note and its pooled gain node. */
interface NoteVoiceRecord {
  readonly gain: GainNode;
  /** The layer gain `gain` is connected to (kept while the record is free). */
  destination: AudioNode | null;
  source: AudioBufferSourceNode | null;
  startS: number;
  endS: number;
  group: number;
  /** False once stolen: it fades out and no longer counts against the limit. */
  counted: boolean;
}

/** The note slot pool. */
export class NoteSlots {
  readonly #context: BaseAudioContext;
  /** Notes sounding or waiting to start, in start order of the calls. */
  readonly #live: NoteVoiceRecord[] = [];
  /** Records whose note ended, ready for reuse. */
  readonly #free: NoteVoiceRecord[] = [];
  #count = 0;
  #stolen = 0;

  /** `count` slots (MUSIC_NOTE_SLOTS, or MUSIC_NOTE_SLOTS_LOW on Quality `low`). */
  constructor(context: BaseAudioContext, count: number) {
    this.#context = context;
    this.setCount(count);
  }

  /** Notes that may sound or wait at once; notes beyond a lowered limit finish and are not replaced. */
  setCount(count: number): void {
    this.#count = Math.max(1, Math.floor(count));
  }

  /** Slots new notes may use. */
  get count(): number {
    return this.#count;
  }

  /** Notes ended early to free a slot. */
  get stolen(): number {
    return this.#stolen;
  }

  /** Notes sounding at audio time `nowS`. */
  sounding(nowS: number): number {
    let sounding = 0;
    const live = this.#live;
    for (let i = 0; i < live.length; i++) {
      const record = live[i];
      if (record.startS <= nowS && nowS < record.endS) sounding++;
    }
    return sounding;
  }

  /** Starts a note: one `AudioBufferSourceNode` through a pooled gain, stealing when full. */
  start(note: NoteStart): void {
    const context = this.#context;
    this.#releaseEnded(context.currentTime);
    if (this.#counted() >= this.#count) this.#stealEarliest(note.startS);
    const record = this.#free.pop() ?? {
      gain: context.createGain(),
      destination: null,
      source: null,
      startS: 0,
      endS: 0,
      group: -1,
      counted: true,
    };
    if (record.destination !== note.destination) {
      // The record is free: its last note has ended, so moving it cuts nothing.
      record.gain.disconnect();
      record.gain.connect(note.destination);
      record.destination = note.destination;
    }
    const gain = record.gain.gain;
    gain.cancelScheduledValues(0);
    const source = context.createBufferSource();
    source.buffer = note.buffer;
    source.playbackRate.value = note.playbackRate;
    source.connect(record.gain);
    gain.setValueAtTime(note.gain, note.startS);
    // start() first: Web Audio throws InvalidStateError for stop() on a source not yet started.
    source.start(note.startS);
    let endS = note.startS + note.buffer.duration / note.playbackRate;
    if (!Number.isNaN(note.holdEndS) && note.holdEndS < endS) {
      gain.setValueAtTime(note.gain, note.holdEndS);
      gain.linearRampToValueAtTime(0, note.holdEndS + note.releaseS);
      endS = Math.min(endS, note.holdEndS + note.releaseS);
      source.stop(endS);
    }
    source.onended = () => this.#release(record, source);
    record.source = source;
    record.startS = note.startS;
    record.endS = endS;
    record.group = note.group;
    record.counted = true;
    this.#live.push(record);
  }

  /**
   * Cancels the notes of `group` that start at or after `fromS` and have not started yet
   * (`stop(0)`: a source stopped before its start never sounds). Returns how many.
   */
  cancelFrom(group: number, fromS: number): number {
    const now = this.#context.currentTime;
    const live = this.#live;
    let cancelled = 0;
    for (let i = live.length - 1; i >= 0; i--) {
      const record = live[i];
      if (record.group !== group || record.startS < fromS || record.startS <= now) continue;
      const source = record.source!;
      source.onended = null;
      source.stop(0);
      this.#release(record, source);
      cancelled++;
    }
    return cancelled;
  }

  /**
   * Stops every note at `atS` (sources not started yet never sound) and returns their gains to the
   * pool; callers pass the current time.
   */
  stopAll(atS: number): void {
    const now = this.#context.currentTime;
    const live = this.#live;
    for (let i = live.length - 1; i >= 0; i--) {
      const record = live[i];
      const source = record.source!;
      source.onended = null;
      source.stop(Math.max(atS, now));
      this.#release(record, source);
    }
  }

  /** Stops every note and disconnects the pooled gains. */
  dispose(): void {
    this.stopAll(0);
    for (const record of this.#free) {
      record.gain.disconnect();
      record.destination = null;
    }
  }

  /** Notes counting against the limit (not stolen). */
  #counted(): number {
    let counted = 0;
    const live = this.#live;
    for (let i = 0; i < live.length; i++) if (live[i].counted) counted++;
    return counted;
  }

  /** Releases notes that ended by `nowS` whose `onended` has not fired yet. */
  #releaseEnded(nowS: number): void {
    const live = this.#live;
    for (let i = live.length - 1; i >= 0; i--) {
      const record = live[i];
      if (record.endS <= nowS) this.#release(record, record.source!);
    }
  }

  /** The counted note that started earliest fades out over the steal fade ending at `atS`. */
  #stealEarliest(atS: number): void {
    let earliest: NoteVoiceRecord | null = null;
    for (const record of this.#live) {
      if (record.counted && (earliest === null || record.startS < earliest.startS)) {
        earliest = record;
      }
    }
    if (earliest === null) return;
    earliest.counted = false;
    if (earliest.endS <= atS) return; // it ends before the new note starts anyway
    const gain = earliest.gain.gain;
    const now = this.#context.currentTime;
    const fadeFrom = Math.max(now, earliest.startS, atS - STEAL_FADE_S);
    const endS = Math.max(atS, now);
    holdFrom(gain, fadeFrom);
    gain.linearRampToValueAtTime(0, Math.max(endS, fadeFrom));
    earliest.source!.stop(endS);
    earliest.endS = endS;
    this.#stolen++;
  }

  /** Forgets a note's source and returns its record to the pool (once). */
  #release(record: NoteVoiceRecord, source: AudioBufferSourceNode): void {
    if (record.source !== source) return;
    source.disconnect();
    record.source = null;
    record.endS = 0;
    const index = this.#live.indexOf(record);
    if (index >= 0) this.#live.splice(index, 1);
    this.#free.push(record);
  }
}

/** Removes automation from `time` on, holding the value there where supported. */
function holdFrom(param: AudioParam, time: number): void {
  if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time);
  else param.cancelScheduledValues(time);
}

/**
 * Note slots (AUD-09, M15 contract §6.4, ADR 0097): a fixed pool of note gain nodes outside the
 * voice pool. Each note takes a free slot or steals the one whose note started earliest (a short
 * fade, M14's steal fade). A slot's gain node carries the note's velocity and release and is
 * connected to its Music Layer's gain while it plays.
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

/** One pooled slot. */
interface NoteSlot {
  readonly gain: GainNode;
  source: AudioBufferSourceNode | null;
  destination: AudioNode | null;
  startS: number;
  endS: number;
  group: number;
}

/** The note slot pool. */
export class NoteSlots {
  readonly #context: BaseAudioContext;
  readonly #slots: NoteSlot[] = [];
  #count = 0;
  #stolen = 0;

  /** `count` slots (MUSIC_NOTE_SLOTS, or MUSIC_NOTE_SLOTS_LOW on Quality `low`). */
  constructor(context: BaseAudioContext, count: number) {
    this.#context = context;
    this.setCount(count);
  }

  /** Slots in use for new notes; slots beyond it finish their notes and are not reused. */
  setCount(count: number): void {
    this.#count = Math.max(1, Math.floor(count));
    while (this.#slots.length < this.#count) {
      this.#slots.push({
        gain: this.#context.createGain(),
        source: null,
        destination: null,
        startS: 0,
        endS: 0,
        group: -1,
      });
    }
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
    const slots = this.#slots;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.source !== null && slot.startS <= nowS && nowS < slot.endS) sounding++;
    }
    return sounding;
  }

  /** Starts a note: one `AudioBufferSourceNode` on a free or stolen slot. */
  start(note: NoteStart): void {
    const context = this.#context;
    const slot = this.#pick(note);
    const gain = slot.gain.gain;
    if (slot.source !== null && slot.endS > note.startS) this.#steal(slot, note.startS);
    else cancelFrom(gain, Math.max(context.currentTime, note.startS));
    if (slot.destination !== note.destination) {
      slot.gain.disconnect();
      slot.gain.connect(note.destination);
      slot.destination = note.destination;
    }
    const source = context.createBufferSource();
    source.buffer = note.buffer;
    source.playbackRate.value = note.playbackRate;
    source.connect(slot.gain);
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
    source.onended = () => {
      source.disconnect();
      if (slot.source === source) slot.source = null;
    };
    slot.source = source;
    slot.startS = note.startS;
    slot.endS = endS;
    slot.group = note.group;
  }

  /**
   * Cancels the notes of `group` that start at or after `fromS` and have not started yet
   * (`stop(0)`: a source stopped before its start never sounds). Returns how many.
   */
  cancelFrom(group: number, fromS: number): number {
    const now = this.#context.currentTime;
    let cancelled = 0;
    for (const slot of this.#slots) {
      const source = slot.source;
      if (source === null || slot.group !== group || slot.startS < fromS || slot.startS <= now) {
        continue;
      }
      source.onended = null;
      source.stop(0);
      source.disconnect();
      cancelFrom(slot.gain.gain, slot.startS);
      slot.source = null;
      slot.endS = 0;
      cancelled++;
    }
    return cancelled;
  }

  /** Stops every note at `atS` (sources not started yet never sound). */
  stopAll(atS: number): void {
    for (const slot of this.#slots) {
      const source = slot.source;
      if (source === null) continue;
      source.onended = null;
      source.stop(Math.max(atS, this.#context.currentTime));
      slot.source = null;
      slot.endS = 0;
    }
  }

  /** Stops every note and disconnects the slots. */
  dispose(): void {
    this.stopAll(0);
    for (const slot of this.#slots) slot.gain.disconnect();
  }

  /**
   * A slot that is free by the note's start and plays into the same layer, else one that is free
   * now, else the busy slot whose note started earliest (stolen).
   */
  #pick(note: NoteStart): NoteSlot {
    const now = this.#context.currentTime;
    let freeNow: NoteSlot | null = null;
    let earliest: NoteSlot | null = null;
    for (let i = 0; i < this.#count; i++) {
      const slot = this.#slots[i];
      if (slot.source === null || slot.endS <= now) {
        if (slot.destination === note.destination) return slot;
        freeNow ??= slot;
        continue;
      }
      if (slot.endS <= note.startS && slot.destination === note.destination) return slot;
      if (earliest === null || slot.startS < earliest.startS) earliest = slot;
    }
    return freeNow ?? earliest!;
  }

  /** Fades the slot's note out over the steal fade ending at `atS`, then stops it there. */
  #steal(slot: NoteSlot, atS: number): void {
    const source = slot.source!;
    const gain = slot.gain.gain;
    const now = this.#context.currentTime;
    const fadeFrom = Math.max(now, atS - STEAL_FADE_S);
    cancelFrom(gain, fadeFrom);
    gain.linearRampToValueAtTime(0, Math.max(atS, fadeFrom));
    source.onended = () => source.disconnect();
    source.stop(Math.max(atS, now));
    slot.source = null;
    this.#stolen++;
  }
}

/** Removes automation from `time` on, holding the value there where supported. */
function cancelFrom(param: AudioParam, time: number): void {
  if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time);
  else param.cancelScheduledValues(time);
}

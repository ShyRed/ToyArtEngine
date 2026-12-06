/**
 * Beat listeners (AUD-07, M15 contract §4.4, ADR 0099): `clock.onBeat` and `clock.onSection` are
 * called from one `setTimeout` aimed `BEAT_TIMER_LEAD_MS` before the moment a beat is heard (the
 * beat's audio time mapped through a fresh output timestamp). A beat more than
 * `BEAT_TIMER_COARSE_LEAD_MS` away is first aimed that far ahead and then re-armed, so the last
 * timeout is short (high resolution on every platform). A timer that fires early by more
 * than 0.5 ms re-arms for the remainder; it never busy-waits. Every beat is delivered once and in
 * order; beats missed during a stall are delivered at once with their `lateMs`.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { MusicBeatEvent, MusicSectionEvent } from "../audio_api.ts";
import { BEAT_TIMER_COARSE_LEAD_MS, BEAT_TIMER_LEAD_MS } from "../audio_constants.ts";
import type { HeardClock } from "./heard_time.ts";
import type { TimelineBeat } from "./music_timeline.ts";

/** A timer that fired this much early still delivers its beat, ms. */
const EARLY_TOLERANCE_MS = 0.5;

/** The timer functions (injectable for tests). */
export interface BeatTimers {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Where beats come from. */
export interface BeatSource {
  /** Writes the first beat heard strictly after `afterS` into `out`; false when none is planned. */
  nextBeatAfter(afterS: number, out: TimelineBeat): boolean;
  /** True while the clock may run (the context runs). */
  readonly running: boolean;
}

/** Mutable versions of the reused event records. */
type MutableBeatEvent = { -readonly [K in keyof MusicBeatEvent]: MusicBeatEvent[K] };
type MutableSectionEvent = { -readonly [K in keyof MusicSectionEvent]: MusicSectionEvent[K] };

/** Delivers heard beats and section changes to listeners. */
export class BeatDispatcher {
  readonly #source: BeatSource;
  readonly #heard: HeardClock;
  readonly #timers: BeatTimers;
  readonly #log: Logger;
  readonly #beatListeners = new Set<(event: MusicBeatEvent) => void>();
  readonly #sectionListeners = new Set<(event: MusicSectionEvent) => void>();
  readonly #next: TimelineBeat = {
    beat: 0,
    bar: 0,
    beatInBar: 0,
    downbeat: false,
    section: null,
    atS: 0,
  };
  readonly #beatEvent: MutableBeatEvent = {
    beat: 0,
    bar: 0,
    beatInBar: 0,
    downbeat: false,
    section: null,
    atS: 0,
    lateMs: 0,
  };
  readonly #sectionEvent: MutableSectionEvent = { section: "", previous: null, bar: 0, atS: 0 };
  #timer: unknown = null;
  /** Audio time of the last delivered beat; NaN while idle (the next arm starts from now). */
  #lastAtS = NaN;
  #lastSection: string | null = null;

  constructor(source: BeatSource, heard: HeardClock, timers: BeatTimers, log: Logger) {
    this.#source = source;
    this.#heard = heard;
    this.#timers = timers;
    this.#log = log;
  }

  /** Adds a beat listener; returns the unsubscribe function. */
  onBeat(listener: (event: MusicBeatEvent) => void): () => void {
    this.#beatListeners.add(listener);
    this.refresh();
    return () => {
      this.#beatListeners.delete(listener);
      this.refresh();
    };
  }

  /** Adds a section listener; returns the unsubscribe function. */
  onSection(listener: (event: MusicSectionEvent) => void): () => void {
    this.#sectionListeners.add(listener);
    this.refresh();
    return () => {
      this.#sectionListeners.delete(listener);
      this.refresh();
    };
  }

  /** True while a timer is armed. */
  get armed(): boolean {
    return this.#timer !== null;
  }

  /**
   * Re-arms for the next beat after a change (music started, switched or stopped, the context
   * started or stopped, listeners changed); clears the timer while nothing should be delivered.
   */
  refresh(): void {
    this.#clear();
    if (!this.#wanted()) {
      this.#lastAtS = NaN;
      return;
    }
    if (Number.isNaN(this.#lastAtS)) {
      const heard = this.#heard.heardTime();
      this.#lastAtS = heard;
      // Listeners added mid-section hear a section event only at the next change.
      this.#lastSection = this.#source.nextBeatAfter(heard - 1e-6, this.#next)
        ? this.#next.section
        : null;
    }
    this.#arm();
  }

  /** Clears the timer and the listeners. */
  dispose(): void {
    this.#clear();
    this.#beatListeners.clear();
    this.#sectionListeners.clear();
  }

  #wanted(): boolean {
    return this.#source.running &&
      (this.#beatListeners.size > 0 || this.#sectionListeners.size > 0);
  }

  #clear(): void {
    if (this.#timer === null) return;
    this.#timers.clearTimeout(this.#timer);
    this.#timer = null;
  }

  /**
   * Arms the timer `BEAT_TIMER_COARSE_LEAD_MS` before the next beat when it is further away, else
   * `BEAT_TIMER_LEAD_MS` before it; inside that lead (a timer that fired early) it aims at the beat
   * itself, so it never spins.
   */
  #arm(): void {
    if (!this.#source.nextBeatAfter(this.#lastAtS, this.#next)) return;
    const heard = this.#heard;
    const remainder = heard.performanceTimeOf(this.#next.atS) - heard.performanceNow();
    const delay = remainder > BEAT_TIMER_COARSE_LEAD_MS + BEAT_TIMER_LEAD_MS
      ? remainder - BEAT_TIMER_COARSE_LEAD_MS
      : remainder > BEAT_TIMER_LEAD_MS
      ? remainder - BEAT_TIMER_LEAD_MS
      : remainder;
    this.#timer = this.#timers.setTimeout(() => this.#fire(), Math.max(0, delay));
  }

  #fire(): void {
    this.#timer = null;
    if (!this.#wanted()) return;
    const heard = this.#heard;
    const next = this.#next;
    // A listener may unsubscribe the last listener or stop the music while beats are delivered.
    while (this.#wanted() && this.#source.nextBeatAfter(this.#lastAtS, next)) {
      const expected = heard.performanceTimeOf(next.atS);
      const now = heard.performanceNow();
      if (expected > now + EARLY_TOLERANCE_MS) break;
      this.#lastAtS = next.atS;
      this.#deliver(next, now - expected);
    }
    if (this.#wanted() && this.#timer === null) this.#arm();
  }

  #deliver(beat: TimelineBeat, lateMs: number): void {
    if (beat.section !== null && beat.section !== this.#lastSection) {
      const event = this.#sectionEvent;
      event.section = beat.section;
      event.previous = this.#lastSection;
      event.bar = beat.bar;
      event.atS = beat.atS;
      for (const listener of this.#sectionListeners) this.#call(listener, event);
    }
    this.#lastSection = beat.section;
    const event = this.#beatEvent;
    event.beat = beat.beat;
    event.bar = beat.bar;
    event.beatInBar = beat.beatInBar;
    event.downbeat = beat.downbeat;
    event.section = beat.section;
    event.atS = beat.atS;
    event.lateMs = lateMs;
    for (const listener of this.#beatListeners) this.#call(listener, event);
  }

  #call<T>(listener: (event: T) => void, event: T): void {
    try {
      listener(event);
    } catch (error) {
      this.#log.error(`A music clock listener threw: ${error}`);
    }
  }
}

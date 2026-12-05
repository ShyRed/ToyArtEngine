/**
 * Ducking in the live graph (M14 contract §5.3, ADR 0095): tracks trigger voice lifetimes per
 * slot and schedules each target Bus's duck gain from {@link duckEvents}. A voice start or an early
 * stop re-schedules; a voice that ends at its known end needs nothing (its release is scheduled).
 *
 * @module
 */

import {
  DEFAULT_DUCK_RULES,
  MIX_RAMP_S,
  PLAY_DUCK_ATTACK_S,
  PLAY_DUCK_RELEASE_S,
  SOUND_ID_SLOTS,
} from "../audio_constants.ts";
import type { DuckRule, PlayBusName } from "../audio_types.ts";
import { duckEvents, type DuckHold, duckHolds, type DuckInterval } from "./duck_schedule.ts";

/** One tracked voice. */
interface DuckVoice {
  active: boolean;
  bus: PlayBusName;
  start: number;
  end: number;
  /** Per-play `duckMusicDb` (0 = none). */
  playDuckDb: number;
}

/** Schedules duck gains from voice lifetimes. */
export class Ducking {
  readonly #duckParam: (bus: PlayBusName) => AudioParam;
  #rules: readonly DuckRule[];
  readonly #voices: DuckVoice[] = Array.from({ length: SOUND_ID_SLOTS }, () => ({
    active: false,
    bus: "sfx" as PlayBusName,
    start: 0,
    end: 0,
    playDuckDb: 0,
  }));

  /** `duckParam` returns a Bus's duck gain param. */
  constructor(duckParam: (bus: PlayBusName) => AudioParam, rules = DEFAULT_DUCK_RULES) {
    this.#duckParam = duckParam;
    this.#rules = rules;
  }

  /** The current rules. */
  get rules(): readonly DuckRule[] {
    return this.#rules;
  }

  /** Replaces the rules and re-schedules every target. */
  setRules(rules: readonly DuckRule[], now: number): void {
    const before = this.#rules;
    this.#rules = rules;
    for (const rule of [...before, ...rules]) this.#reschedule(rule.target, now);
  }

  /** True when a voice on `bus` (or with a per-play duck) affects some duck gain. */
  triggers(bus: PlayBusName, playDuckDb: number): boolean {
    return playDuckDb > 0 || this.#rules.some((rule) => rule.trigger === bus);
  }

  /** A voice started on `slot`: `end` is Infinity for loops. */
  voiceStarted(
    slot: number,
    bus: PlayBusName,
    start: number,
    end: number,
    playDuckDb: number,
    now: number,
  ): void {
    if (!this.triggers(bus, playDuckDb)) return;
    const voice = this.#voices[slot];
    voice.active = true;
    voice.bus = bus;
    voice.start = start;
    voice.end = end;
    voice.playDuckDb = playDuckDb;
    this.#rescheduleFor(voice, now);
  }

  /**
   * The voice on `slot` ended. `early` (stopped, stolen) re-schedules with its end moved to
   * `endS`; a natural end only forgets the voice. Allocation-free when the slot ducks nothing.
   */
  voiceEnded(slot: number, endS: number, early: boolean, now: number): void {
    const voice = this.#voices[slot];
    if (!voice.active) return;
    if (early && endS < voice.end) {
      voice.end = endS;
      this.#rescheduleFor(voice, now);
    }
    voice.active = false;
  }

  #rescheduleFor(voice: DuckVoice, now: number): void {
    for (const rule of this.#rules) {
      if (rule.trigger === voice.bus) this.#reschedule(rule.target, now);
    }
    if (voice.playDuckDb > 0) this.#reschedule("music", now);
  }

  /** The holds acting on `target` now. */
  holdsFor(target: PlayBusName, now: number): DuckHold[] {
    const holds: DuckHold[] = [];
    for (const rule of this.#rules) {
      if (rule.target !== target) continue;
      const intervals: DuckInterval[] = [];
      for (const voice of this.#voices) {
        if (voice.active && voice.bus === rule.trigger && voice.end >= now) intervals.push(voice);
      }
      holds.push(...duckHolds(rule, intervals));
    }
    if (target === "music") {
      for (const voice of this.#voices) {
        if (!voice.active || voice.playDuckDb <= 0 || voice.end < now) continue;
        holds.push({
          amountDb: voice.playDuckDb,
          attackS: PLAY_DUCK_ATTACK_S,
          releaseS: PLAY_DUCK_RELEASE_S,
          start: voice.start,
          end: voice.end,
        });
      }
    }
    return holds;
  }

  #reschedule(target: PlayBusName, now: number): void {
    const param = this.#duckParam(target);
    const events = duckEvents(this.holdsFor(target, now), now);
    if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(now);
    else {
      const held = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(held, now);
    }
    if (events.length === 0) param.setTargetAtTime(1, now, MIX_RAMP_S / 3);
    else if (events[0].time > now) {
      // Nothing holds now, only a later hold: a release under way (its voice ended naturally, so
      // it has no hold any more) continues toward 1 instead of freezing at the held value.
      param.setTargetAtTime(1, now, this.#releaseConstant(target));
    }
    for (const event of events) param.setTargetAtTime(event.gain, event.time, event.timeConstant);
  }

  /** The time constant of the slowest release acting on `target` (MIX_RAMP_S / 3 without one). */
  #releaseConstant(target: PlayBusName): number {
    let releaseS = target === "music" ? PLAY_DUCK_RELEASE_S : 0;
    for (const rule of this.#rules) {
      if (rule.target === target && rule.releaseS > releaseS) releaseS = rule.releaseS;
    }
    return (releaseS > 0 ? releaseS : MIX_RAMP_S) / 3;
  }
}

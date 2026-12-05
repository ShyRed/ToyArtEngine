/**
 * Ducking as a pure schedule (M14 contract §5.3, ADR 0095): from duck rules and the intervals of
 * their trigger voices, the gain events a target Bus's duck gain follows. The mixer applies them
 * with `cancelAndHoldAtTime(now)` and one `setTargetAtTime` per event.
 *
 * @module
 */

import { dbToGain } from "./gain_math.ts";

/** One trigger voice's lifetime, s (`end` is Infinity for loops until stopped). */
export interface DuckInterval {
  readonly start: number;
  readonly end: number;
}

/** A held attenuation: a rule's (or a per-play duck's) merged trigger interval. */
export interface DuckHold {
  /** Positive dB of attenuation while held. */
  readonly amountDb: number;
  readonly attackS: number;
  readonly releaseS: number;
  readonly start: number;
  readonly end: number;
}

/** One scheduled change of the duck gain: `setTargetAtTime(gain, time, timeConstant)`. */
export interface DuckEvent {
  readonly time: number;
  readonly gain: number;
  readonly timeConstant: number;
}

/** The attack/release shape of a rule, without its Buses. */
export interface DuckShape {
  readonly amountDb: number;
  readonly attackS: number;
  readonly releaseS: number;
}

/**
 * Merges a rule's trigger voice intervals into holds: overlapping or touching voices extend one
 * hold to the latest end (a later voice end extends the hold).
 */
export function duckHolds(shape: DuckShape, intervals: readonly DuckInterval[]): DuckHold[] {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const holds: DuckHold[] = [];
  let start = NaN;
  let end = NaN;
  for (const interval of sorted) {
    if (Number.isNaN(start)) {
      start = interval.start;
      end = interval.end;
    } else if (interval.start <= end) {
      end = Math.max(end, interval.end);
    } else {
      holds.push({ ...shape, start, end });
      start = interval.start;
      end = interval.end;
    }
  }
  if (!Number.isNaN(start)) holds.push({ ...shape, start, end });
  return holds;
}

/** Total attenuation (dB) of the holds active at `time` (start ≤ time < end); several multiply. */
export function duckAmountAt(holds: readonly DuckHold[], time: number): number {
  let total = 0;
  for (const hold of holds) if (hold.start <= time && time < hold.end) total += hold.amountDb;
  return total;
}

/**
 * The gain events from `now` on: one event at `now` toward the level of that moment, then one at
 * every later start or end where the total attenuation changes. Attacks use the starting holds'
 * attack, releases the ending holds' release (time constant = time / 3, so a change settles to
 * within 5 % in the rule's time). Holds that ended before `now` only matter through the event at
 * `now` (a voice stopped early releases from `now`).
 */
export function duckEvents(holds: readonly DuckHold[], now: number): DuckEvent[] {
  const events: DuckEvent[] = [];
  const atNow = duckAmountAt(holds, now);
  let nowConstant = Infinity;
  for (const hold of holds) {
    const active = hold.start <= now && now < hold.end;
    const endedHere = hold.end <= now;
    if (active) nowConstant = Math.min(nowConstant, hold.attackS / 3);
    else if (endedHere && atNow === 0) nowConstant = Math.min(nowConstant, hold.releaseS / 3);
  }
  if (nowConstant !== Infinity) {
    events.push({ time: now, gain: dbToGain(-atNow), timeConstant: nowConstant });
  }
  const times = [...new Set(holds.flatMap((hold) => [hold.start, hold.end]))]
    .filter((time) => time > now && Number.isFinite(time))
    .sort((a, b) => a - b);
  let previous = atNow;
  for (const time of times) {
    const amount = duckAmountAt(holds, time);
    if (amount === previous) continue;
    let constant = Infinity;
    for (const hold of holds) {
      if (amount > previous && hold.start === time) constant = Math.min(constant, hold.attackS / 3);
      if (amount < previous && hold.end === time) constant = Math.min(constant, hold.releaseS / 3);
    }
    events.push({
      time,
      gain: dbToGain(-amount),
      timeConstant: constant === Infinity ? 0 : constant,
    });
    previous = amount;
  }
  return events;
}

/**
 * Pure checks of the M15 music e2e test (`music.e2e.ts`, contract §14.1): the beat timing
 * statistic over a beat log (gaps, duplicates, median, 95th percentile and maximum of
 * `firedPerfMs − expectedPerfMs`), the beats a main-thread stall held up (§14.4), and the bar
 * offsets of the layer changes an intensity script caused, so the stems score and a procedural
 * song can be compared. Not a test file.
 *
 * @module
 */

/** One `onBeat` call of the beat log (`__toyart.audio.music.stopBeatLog()`). */
export interface BeatTiming {
  readonly beat: number;
  readonly firedPerfMs: number;
  readonly expectedPerfMs: number;
}

/** What {@link beatTimingStats} reports. */
export interface BeatTimingStats {
  readonly count: number;
  /** Places where the next beat is not the previous one plus 1 (a missing or repeated beat). */
  readonly breaks: readonly { readonly after: number; readonly next: number }[];
  /** Median of fired − expected, ms. */
  readonly medianMs: number;
  /** 95th percentile (nearest rank) of fired − expected, ms. */
  readonly p95Ms: number;
  /** Largest fired − expected, ms. */
  readonly maxMs: number;
  /** Smallest fired − expected (most negative = earliest), ms. */
  readonly minMs: number;
}

/** The value at quantile `q` (0..1) of sorted `values`, nearest rank. */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil(q * sorted.length)));
  return sorted[rank - 1];
}

/** Median of sorted `values` (the mean of the middle two for an even count). */
export function median(sorted: readonly number[]): number {
  if (sorted.length === 0) return Number.NaN;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The beat timing statistic of a beat log. */
export function beatTimingStats(log: readonly BeatTiming[]): BeatTimingStats {
  const breaks: { after: number; next: number }[] = [];
  for (let i = 1; i < log.length; i++) {
    if (log[i].beat !== log[i - 1].beat + 1) {
      breaks.push({ after: log[i - 1].beat, next: log[i].beat });
    }
  }
  const lateness = log.map((entry) => entry.firedPerfMs - entry.expectedPerfMs).sort((a, b) =>
    a - b
  );
  return {
    count: log.length,
    breaks,
    medianMs: median(lateness),
    p95Ms: quantile(lateness, 0.95),
    maxMs: lateness.length === 0 ? Number.NaN : lateness[lateness.length - 1],
    minMs: lateness.length === 0 ? Number.NaN : lateness[0],
  };
}

/**
 * A stretch of `performance.now()` time in which the page ran no task at all, as the stall watch
 * of `music_page.ts` (`logBeats`) records it: `[lastTickMs, nextTickMs]` of two heartbeat ticks
 * further apart than {@link STALL_GAP_MS}.
 */
export type StallWindow = readonly [number, number];

/**
 * TUNED (M15 §14.4): a heartbeat interval longer than this is a stall window, ms. The heartbeat is
 * a `setInterval` of 1 ms, which browsers clamp to 4 ms; 2 ms more is timer jitter.
 */
export const STALL_GAP_MS = 6;

/**
 * TUNED (M15 §14.4): a late beat that fired at most this long after the end of the stall window
 * its expected time fell in was held up by that stall, ms: the beat timer and the heartbeat were
 * both due during the stall and run back to back when it ends.
 */
export const STALL_RELEASE_SLACK_MS = 3;

/**
 * TUNED (M15 §14.4): the largest share of beats that stalls may explain. More means the music box
 * page no longer keeps its main thread mostly idle (M15 §0.1), which the test reports as such.
 */
export const MAX_STALLED_SHARE = 0.25;

/** A beat {@link splitStalledBeats} took out of the statistic, for the test's log. */
export interface StalledBeat {
  readonly beat: number;
  readonly lateMs: number;
  /** Length of the stall window its expected time fell in, ms. */
  readonly stallMs: number;
}

/**
 * Splits a beat log into the beats the statistic judges and the beats a main-thread stall held
 * up. A beat is stalled when it fired late, its expected time lies inside a stall window (the page
 * ran no task then, so no timer could fire) and it fired within {@link STALL_RELEASE_SLACK_MS} of
 * the window's end (it ran as soon as the page did). Such a beat measures what blocked the page,
 * not the dispatcher (M15 §0.1: a busy main thread delays every timer). A beat that fired later
 * than that, or late with no stall around its expected time, is judged.
 */
export function splitStalledBeats(
  log: readonly BeatTiming[],
  stalls: readonly StallWindow[],
): { readonly judged: BeatTiming[]; readonly stalled: StalledBeat[] } {
  const judged: BeatTiming[] = [];
  const stalled: StalledBeat[] = [];
  for (const entry of log) {
    const lateMs = entry.firedPerfMs - entry.expectedPerfMs;
    const window = lateMs <= 0
      ? undefined
      : stalls.find(([start, end]) =>
        start <= entry.expectedPerfMs && entry.expectedPerfMs <= end &&
        entry.firedPerfMs <= end + STALL_RELEASE_SLACK_MS
      );
    if (window === undefined) judged.push(entry);
    else stalled.push({ beat: entry.beat, lateMs, stallMs: window[1] - window[0] });
  }
  return { judged, stalled };
}

/**
 * A stretch of the audio clock in which the page ran no task, as the stall watch of
 * `music_page.ts` records it: the context's `currentTime` (s) at the two heartbeat ticks around a
 * {@link StallWindow}.
 */
export type AudioStallWindow = readonly [number, number];

/**
 * The bars a layer change made in the middle of bar `stepBar` may enter on, earliest first. The
 * engine decides a bar boundary in a scheduler pass (every Frame and every 25 ms) in the
 * `MUSIC_SWITCH_MARGIN_S` before it, and a boundary that passed while the page ran no task keeps
 * the layers as they are (M15 §5.1, `conductor.ts`): the change enters on the next boundary
 * instead. So the change enters on `stepBar + 1`, or one bar later for each following boundary
 * that passed inside an audio stall window, and on no other bar. `barStartS(bar)` is the audio time
 * of the start of `bar`.
 */
export function allowedChangeBars(
  stepBar: number,
  barStartS: (bar: number) => number,
  stalls: readonly AudioStallWindow[],
): number[] {
  const bars = [stepBar + 1];
  for (let bar = stepBar + 1;; bar++) {
    const boundaryS = barStartS(bar);
    const swallowed = stalls.some(([startS, endS]) => startS < boundaryS && boundaryS <= endS);
    if (!swallowed) return bars;
    bars.push(bar + 1);
  }
}

/** One layer change or section switch (`__toyart.audio.music.changes()`). */
export interface ChangeRecord {
  readonly kind: "layer" | "section";
  readonly name: string;
  readonly on: boolean;
  readonly atS: number;
  readonly bar: number;
  readonly barTimeS: number;
}

/** A stable key of a change, to tell the new ones from a snapshot taken earlier. */
export function changeKey(change: ChangeRecord): string {
  return `${change.kind}:${change.name}:${change.on}:${change.bar}:${change.atS.toFixed(6)}`;
}

/** The entries of `after` that were not in `before`. */
export function newChanges(
  before: readonly ChangeRecord[],
  after: readonly ChangeRecord[],
): ChangeRecord[] {
  const seen = new Set(before.map(changeKey));
  return after.filter((change) => !seen.has(changeKey(change)));
}

/**
 * The layer changes of `layers` as "name on|off +offset" lines, the offset counted in bars from
 * `firstBar` (the bar the script's first step was made in), sorted by offset and name.
 */
export function layerChangeOffsets(
  changes: readonly ChangeRecord[],
  layers: readonly string[],
  firstBar: number,
): string[] {
  return changes
    .filter((change) => change.kind === "layer" && layers.includes(change.name))
    .filter((change) => change.bar > firstBar)
    .map((change) => ({ change, offset: change.bar - firstBar }))
    .sort((a, b) => a.offset - b.offset || a.change.name.localeCompare(b.change.name))
    .map(({ change, offset }) => `${change.name} ${change.on ? "on" : "off"} +${offset}`);
}

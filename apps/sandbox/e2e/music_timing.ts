/**
 * Pure checks of the M15 music e2e test (`music.e2e.ts`, contract §14.1): the beat timing
 * statistic over a beat log (gaps, duplicates, median, 95th percentile and maximum of
 * `firedPerfMs − expectedPerfMs`), and the bar offsets of the layer changes an intensity script
 * caused, so the stems score and a procedural song can be compared. Not a test file.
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

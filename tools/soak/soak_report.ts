/**
 * The checks of a soak run (M18 contract §16.3) over its samples, plus the JSON report and the
 * summary table. Pure: `soak.ts` collects the data, this module decides. Any failed check makes
 * the run exit 1 with TAE9720 naming it.
 *
 * | Check        | Pass                                                                          |
 * | ------------ | ----------------------------------------------------------------------------- |
 * | Server tick  | every sample after the warm-up has `tick.p95Ms` ≤ `limits.server.tickMs`      |
 * | Downstream   | mean over bots of received bytes ÷ seconds after the warm-up ≤ 16 KB/s        |
 * | Server memory| live heap at the end ≤ the live heap at 25 % of the run × 1.10 + 16 MB       |
 * | Desync       | every compared pair within 0.1 m                                              |
 * | Connections  | no unexpected disconnect and no refused join                                  |
 * | Browser      | live heap max ≤ the device budget, live heap growth as memory, no console error|
 *
 * A live heap is measured right after a full collection (`POST /api/admin/gc` on the server,
 * CDP `HeapProfiler.collectGarbage` in the browser), so garbage that no full collection reclaimed
 * yet, which dominates a heap read after whatever collection ran last in a 2-minute run, does not
 * count as growth, and does not count against the browser's budget either (ADR 0136): the heap
 * maximum is the peak of the live samples, never of the raw `usedJSHeapSize` readings, which the
 * report keeps only for reading.
 *
 * @module
 */

import { type ToolchainError, toolchainErrors } from "../toolchain/toolchain_errors.ts";
import type { SoakSample } from "./soak_sampler.ts";

/** Bytes in a KB of the downstream budget (the server's `Bandwidth:BytesPerSecond` is 16384). */
export const KB = 1024;
/** Bytes in an MB of the memory checks. */
export const MB = 1024 * 1024;
/** Largest distance between what a bot sent and what another bot saw of it, m (TUNED, §16.3). */
export const DESYNC_TOLERANCE_M = 0.1;
/** The warm-up before checks start, s (§16.3). */
export const SOAK_WARMUP_S = 60;

/** The limits the checks use (from `tools/perf/budgets.json`, `limits.server` and `limits.soak`). */
export interface SoakLimits {
  readonly tickMs: number;
  readonly downstreamKBps: number;
  readonly heapGrowthRatio: number;
  readonly heapGrowthSlackMb: number;
  readonly desyncM: number;
}

/** One desync comparison: what `observer` last saw of `observed` against what `observed` sent. */
export interface DesyncObservation {
  readonly atS: number;
  /** Bot indices. */
  readonly observer: number;
  readonly observed: number;
  /** Distance to the nearest position the observed bot sent around that server time, m; null when the observer has not seen it. */
  readonly distanceM: number | null;
}

/** Connection troubles over the whole run. */
export interface ConnectionCounts {
  /** Connections that dropped while the run was going (resumed or not). */
  readonly unexpectedDisconnects: number;
  /** Bots that resumed after a drop. */
  readonly resumes: number;
  /** Joins the server refused, or bots that never joined. */
  readonly refusedJoins: number;
  /** Corrections the server sent (reported, not checked). */
  readonly corrections: number;
}

/** One periodic heap sample of the browser session (every 10 s). */
export interface BrowserHeapSample {
  readonly atS: number;
  /** `performance.memory.usedJSHeapSize` as read, garbage included (reported, never judged). */
  readonly usedJSHeapSize: number;
  /**
   * `usedJSHeapSize` right after a full collection (CDP `HeapProfiler.collectGarbage`): the live
   * heap the budget check judges; null when the collection failed.
   */
  readonly liveBytes: number | null;
}

/** A heap measured right after a full collection (the live heap). */
export interface LiveHeap {
  /** Seconds since the soak started. */
  readonly atS: number;
  readonly bytes: number;
}

/** What the browser session measured (§16.3, `--browser`). */
export interface BrowserSessionResult {
  readonly device: "desktop" | "mobile";
  /** The device class's heap budget, MB (`limits.memory.desktopHeapMb` / `mobileHeapMb`). */
  readonly heapBudgetMb: number;
  readonly samples: readonly BrowserHeapSample[];
  /** The live JS heap at 25 % of the run and at the end, oldest first. */
  readonly liveHeap: readonly LiveHeap[];
  readonly consoleErrors: readonly string[];
}

/** Everything a soak run collected. */
export interface SoakRunData {
  readonly config: {
    readonly url: string;
    readonly bots: number;
    readonly minutes: number;
    readonly level: string;
    readonly latencyMs: number;
    readonly jitterMs: number;
    readonly lossPercent: number;
    readonly browser: "none" | "desktop" | "mobile";
    readonly seed: number;
  };
  readonly startedAt: string;
  /** Seconds the bots ran. */
  readonly durationS: number;
  readonly warmupS: number;
  readonly samples: readonly SoakSample[];
  /** The server's live heap at 25 % of the run and at the end, oldest first. */
  readonly serverLiveHeap: readonly LiveHeap[];
  readonly samplerErrors: readonly string[];
  readonly desync: readonly DesyncObservation[];
  readonly connections: ConnectionCounts;
  readonly browser: BrowserSessionResult | null;
}

/** One check's verdict. */
export interface SoakCheck {
  readonly name: string;
  readonly passed: boolean;
  /** What was measured, for the table. */
  readonly value: string;
  /** The limit, for the table. */
  readonly limit: string;
  /** Why it failed (empty when it passed). */
  readonly detail: string;
}

/** The report written with `--report` and printed as a table. */
export interface SoakReport extends SoakRunData {
  readonly type: "soakReport";
  readonly limits: SoakLimits;
  readonly checks: readonly SoakCheck[];
  readonly passed: boolean;
}

/** Runs every check of §16.3 over `data`. */
export function evaluateSoak(data: SoakRunData, limits: SoakLimits): SoakReport {
  const checks = [
    tickCheck(data, limits),
    downstreamCheck(data, limits),
    memoryCheck(data, limits),
    desyncCheck(data, limits),
    connectionsCheck(data),
    ...(data.browser === null ? [] : browserChecks(data.browser, limits)),
  ];
  return {
    type: "soakReport",
    ...data,
    limits,
    checks,
    passed: checks.every((check) => check.passed),
  };
}

/** The TAE9720 error of a failed report, or null when every check passed. */
export function soakFailure(report: SoakReport): ToolchainError | null {
  const failed = report.checks.filter((check) => !check.passed);
  if (failed.length === 0) return null;
  return toolchainErrors.soakCheckFailed({
    checks: failed.map((check) => `${check.name}: ${check.detail}`),
  });
}

/** The summary table of a report (plain text, one line per check). */
export function formatSoakSummary(report: SoakReport): string {
  const rows = report.checks.map((check) => [
    check.passed ? "pass" : "FAIL",
    check.name,
    check.value,
    check.limit,
  ]);
  const header = ["", "check", "measured", "limit"];
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column].length))
  );
  const line = (cells: readonly string[]) =>
    cells.map((cell, column) => cell.padEnd(widths[column])).join("  ").trimEnd();
  const { config } = report;
  return [
    `Soak: ${config.bots} bots, ${
      report.durationS.toFixed(0)
    } s on ${config.level} at ${config.url}` +
    ` (latency ${config.latencyMs} ms, jitter ${config.jitterMs} ms, loss ${config.lossPercent} %, seed ${config.seed})`,
    line(header),
    ...rows.map(line),
    report.passed ? "All soak checks passed." : "Soak checks failed (TAE9720).",
  ].join("\n");
}

function afterWarmup(data: SoakRunData): SoakSample[] {
  return data.samples.filter((sample) => sample.atS >= data.warmupS);
}

function tickCheck(data: SoakRunData, limits: SoakLimits): SoakCheck {
  const samples = afterWarmup(data);
  const limit = `p95 ≤ ${limits.tickMs} ms`;
  if (samples.length === 0) {
    return failed("Server tick", "no sample", limit, noSampleAfterWarmup(data));
  }
  const unanswered = samples.filter((sample) => sample.tick === null).length;
  const worst = Math.max(...samples.map((sample) => sample.tick?.p95Ms ?? 0));
  const value = `max p95 ${worst.toFixed(2)} ms over ${samples.length} samples`;
  if (unanswered > 0) {
    return failed(
      "Server tick",
      value,
      limit,
      `${unanswered} samples without an answer from the Room`,
    );
  }
  return worst <= limits.tickMs
    ? passed("Server tick", value, limit)
    : failed("Server tick", value, limit, `tick p95 reached ${worst.toFixed(2)} ms`);
}

function downstreamCheck(data: SoakRunData, limits: SoakLimits): SoakCheck {
  const samples = afterWarmup(data);
  const limit = `≤ ${limits.downstreamKBps} KB/s per bot`;
  if (samples.length < 2) {
    return failed("Downstream", "no window", limit, noSampleAfterWarmup(data, 2));
  }
  const first = samples[0];
  const last = samples[samples.length - 1];
  const seconds = last.atS - first.atS;
  const bots = Math.min(first.botBytes.length, last.botBytes.length);
  if (bots === 0 || seconds <= 0) {
    return failed("Downstream", "no window", limit, "no bot bytes were sampled");
  }
  let sum = 0;
  let max = 0;
  for (let bot = 0; bot < bots; bot++) {
    const rate = (last.botBytes[bot] - first.botBytes[bot]) / seconds;
    sum += rate;
    max = Math.max(max, rate);
  }
  const meanKBps = sum / bots / KB;
  const value = `mean ${meanKBps.toFixed(2)} KB/s (max ${(max / KB).toFixed(2)})`;
  return meanKBps <= limits.downstreamKBps
    ? passed("Downstream", value, limit)
    : failed("Downstream", value, limit, `bots received ${meanKBps.toFixed(2)} KB/s on average`);
}

function memoryCheck(data: SoakRunData, limits: SoakLimits): SoakCheck {
  const limitText = `live end ≤ live 25 % × ${
    1 + limits.heapGrowthRatio
  } + ${limits.heapGrowthSlackMb} MB`;
  const growth = liveGrowthOf(data.serverLiveHeap, limits);
  if (growth === null) {
    return failed(
      "Server memory",
      "no live heap",
      limitText,
      "the live heap was not measured at 25 % of the run and at the end",
    );
  }
  const value = `${mb(growth.reference)} → ${mb(growth.end)} MB live heap`;
  return growth.end <= growth.limit ? passed("Server memory", value, limitText) : failed(
    "Server memory",
    value,
    limitText,
    `the live heap grew to ${mb(growth.end)} MB (limit ${mb(growth.limit)} MB)`,
  );
}

function desyncCheck(data: SoakRunData, limits: SoakLimits): SoakCheck {
  const limit = `≤ ${limits.desyncM} m`;
  const compared = data.desync.filter((entry) => entry.distanceM !== null);
  if (data.config.bots < 2) return passed("Desync", "one bot: nothing to compare", limit);
  if (compared.length === 0) {
    return failed("Desync", "no comparison", limit, "no bot ever saw the bot it was paired with");
  }
  const worst = Math.max(...compared.map((entry) => entry.distanceM!));
  const over = compared.filter((entry) => entry.distanceM! > limits.desyncM);
  const value = `max ${worst.toFixed(3)} m over ${compared.length} pairs`;
  if (over.length === 0) return passed("Desync", value, limit);
  const first = over[0];
  return failed(
    "Desync",
    value,
    limit,
    `${over.length} pairs over the limit, first at ${
      first.atS.toFixed(0)
    } s: bot ${first.observer} saw bot ${first.observed} ${first.distanceM!.toFixed(3)} m off`,
  );
}

function connectionsCheck(data: SoakRunData): SoakCheck {
  const { unexpectedDisconnects, refusedJoins, resumes } = data.connections;
  const value =
    `${unexpectedDisconnects} drops (${resumes} resumed), ${refusedJoins} refused joins`;
  return unexpectedDisconnects === 0 && refusedJoins === 0
    ? passed("Connections", value, "none")
    : failed("Connections", value, "none", value);
}

function browserChecks(
  browser: BrowserSessionResult,
  limits: SoakLimits,
): SoakCheck[] {
  const name = `Browser (${browser.device})`;
  const budget = browser.heapBudgetMb * MB;
  const peak = liveHeapPeak(browser);
  const rawPeak = Math.max(0, ...browser.samples.map((sample) => sample.usedJSHeapSize));
  const value = peak === null ? "no live samples" : `live max ${mb(peak)} MB (raw ${mb(rawPeak)})`;
  const growth = liveGrowthOf(browser.liveHeap, limits);
  const checks: SoakCheck[] = [];
  checks.push(
    peak === null
      ? failed(
        `${name} heap`,
        value,
        `≤ ${browser.heapBudgetMb} MB`,
        "the page reported no heap size after a full collection",
      )
      : peak <= budget
      ? passed(`${name} heap`, value, `≤ ${browser.heapBudgetMb} MB`)
      : failed(
        `${name} heap`,
        value,
        `≤ ${browser.heapBudgetMb} MB`,
        `the live JS heap reached ${mb(peak)} MB after a full collection`,
      ),
  );
  if (growth === null) {
    checks.push(
      failed(
        `${name} heap growth`,
        "no live heap",
        `live end ≤ live 25 % × ${1 + limits.heapGrowthRatio} + ${limits.heapGrowthSlackMb} MB`,
        "the live JS heap was not measured at 25 % of the run and at the end",
      ),
    );
  } else {
    const value = `${mb(growth.reference)} → ${mb(growth.end)} MB live`;
    const limit = `≤ ${mb(growth.limit)} MB`;
    checks.push(
      growth.end <= growth.limit ? passed(`${name} heap growth`, value, limit) : failed(
        `${name} heap growth`,
        value,
        limit,
        `the live JS heap grew to ${mb(growth.end)} MB`,
      ),
    );
  }
  const errors = browser.consoleErrors.length;
  checks.push(
    errors === 0
      ? passed(`${name} console`, "no errors", "none")
      : failed(`${name} console`, `${errors} errors`, "none", `first: ${browser.consoleErrors[0]}`),
  );
  return checks;
}

/**
 * The browser's heap peak for the budget check (ADR 0136): the largest heap measured right after a
 * full collection, over the periodic samples and the growth measurements; null when there is
 * none. The raw `usedJSHeapSize` readings, which hold garbage, never count.
 */
export function liveHeapPeak(browser: BrowserSessionResult): number | null {
  const live = [
    ...browser.samples.map((sample) => sample.liveBytes)
      .filter((bytes): bytes is number => bytes !== null),
    ...browser.liveHeap.map((entry) => entry.bytes),
  ];
  return live.length === 0 ? null : Math.max(...live);
}

/**
 * The memory growth rule of §16.3 on live heaps: the last one (the end) against the first (25 % of
 * the run) × (1 + ratio) + slack. Null with fewer than two measurements.
 */
export function liveGrowthOf(
  live: readonly LiveHeap[],
  limits: Pick<SoakLimits, "heapGrowthRatio" | "heapGrowthSlackMb">,
): { reference: number; end: number; limit: number } | null {
  if (live.length < 2) return null;
  const reference = live[0].bytes;
  const end = live[live.length - 1].bytes;
  const limit = reference * (1 + limits.heapGrowthRatio) + limits.heapGrowthSlackMb * MB;
  return { reference, end, limit };
}

/** When the reference live heap is measured: a quarter of the run, s (§16.3). */
export function liveReferenceAtS(durationS: number): number {
  return durationS * 0.25;
}

/**
 * How long the browser's reference waits past {@link liveReferenceAtS} for its page to be ready
 * (settled: every Work Queue idle, Chunks built as their Streaming Rings want and their generated
 * content applied; `page_readiness.ts`, M24 §3.5), s: half the run, so the reference is taken at
 * three quarters of the run at the latest (M24 §3.5 implementation note (CI), superseding the
 * §16.3 "half the run"). A page still building its rings or applying their meshes gains the memory
 * it will keep; measured then, the steady world would count as growth. A desktop page on a
 * software rasterizer needed more than the old quarter (30 s of a 2-minute run) once it stopped
 * walking.
 */
export function liveReferenceSettleS(durationS: number): number {
  return durationS * 0.5;
}

function noSampleAfterWarmup(data: SoakRunData, needed = 1): string {
  return `fewer than ${needed} samples after the ${data.warmupS} s warm-up (run longer than the warm-up)`;
}

function mb(bytes: number): string {
  return (bytes / MB).toFixed(1);
}

function passed(name: string, value: string, limit: string): SoakCheck {
  return { name, passed: true, value, limit, detail: "" };
}

function failed(name: string, value: string, limit: string, detail: string): SoakCheck {
  return { name, passed: false, value, limit, detail };
}

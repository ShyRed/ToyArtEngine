/**
 * The per-pass part of the frame budget (PERF-17, M24 contract §4.3): the peak of a case's
 * samples with its Render Pass Report, the I3 check that the passes sum to the totals, the
 * breakdown line every case prints, and `frame-budget-passes.json`, which each frame-budget shard
 * writes into its report folder for the milestone page's baseline table. Imports no browser, so
 * its unit test runs under the narrow test permissions. Not a test file.
 *
 * @module
 */

import type { RenderPassReport } from "@toyart/engine";
import {
  formatRenderPasses,
  renderPassEntries,
  renderPassSums,
} from "../../../packages/engine/src/profiling/render_pass_entries.ts";
import { e2eReportDir, e2eShard } from "./report_dir.ts";

/** The file each frame-budget shard writes into its report folder. */
export const FRAME_BUDGET_PASSES_FILE = "frame-budget-passes.json";

/** One sample of `__toyart.renderInfo()`. */
export interface FrameSample {
  readonly drawCalls: number;
  readonly triangles: number;
  readonly passes: RenderPassReport;
}

/** One measured case in `frame-budget-passes.json`. */
export interface FrameBudgetPassRecord {
  /** The Level, or `remotePlayers` for PERF-12. */
  readonly level: string;
  readonly quality: "high" | "low";
  /** The peak sample's totals and breakdown. */
  readonly drawCalls: number;
  readonly triangles: number;
  readonly passes: RenderPassReport;
}

/** The I3 check of one sample: null when the passes sum to the totals, else what differs. */
export function passSumError(sample: FrameSample): string | null {
  const sums = renderPassSums(sample.passes);
  if (sums.drawCalls === sample.drawCalls && sums.triangles === sample.triangles) return null;
  return `the passes sum to ${sums.drawCalls} draw calls and ${sums.triangles} triangles, ` +
    `the Frame drew ${sample.drawCalls} and ${sample.triangles} (I3)`;
}

/**
 * The peak over the samples: the highest draw calls and triangles, and the breakdown of the sample
 * with the most draw calls (the one a draw-call failure is about).
 */
export function peakSample(samples: readonly FrameSample[]): FrameSample {
  if (samples.length === 0) throw new Error("no frame budget samples");
  let peak = samples[0];
  let triangles = 0;
  for (const sample of samples) {
    if (sample.drawCalls > peak.drawCalls) peak = sample;
    triangles = Math.max(triangles, sample.triangles);
  }
  return { drawCalls: peak.drawCalls, triangles, passes: peak.passes };
}

/** `scene 140, shadow[0] 61, …`: every pass with draw calls, largest first. */
export function passBreakdown(passes: RenderPassReport): string {
  return formatRenderPasses(passes);
}

/** The largest pass for a failure message, e.g. `largest pass scene 140`. */
export function largestPass(passes: RenderPassReport): string {
  const [largest] = renderPassEntries(passes);
  return largest === undefined
    ? "no pass drew"
    : `largest pass ${largest.name} ${largest.drawCalls}`;
}

/** Writes the shard's records so far to `<report dir>/frame-budget-passes.json`. */
export async function writeFrameBudgetPasses(
  records: readonly FrameBudgetPassRecord[],
  reportDir: string = e2eReportDir(),
): Promise<void> {
  await Deno.mkdir(reportDir, { recursive: true });
  const file = { shard: e2eShard(), cases: records };
  await Deno.writeTextFile(
    `${reportDir}/${FRAME_BUDGET_PASSES_FILE}`,
    `${JSON.stringify(file, null, 2)}\n`,
  );
}

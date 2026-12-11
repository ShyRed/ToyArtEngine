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

/**
 * The peaks of a case's samples. Each is one whole sample, so its passes sum to its totals (I3);
 * they are often the same sample.
 */
export interface FramePeak {
  /** The sample with the most draw calls (the one a draw-call failure is about). */
  readonly drawCallPeak: FrameSample;
  /** The sample with the most triangles (the one a triangle failure is about). */
  readonly trianglePeak: FrameSample;
}

/** One measured case in `frame-budget-passes.json` (and `frame-budget-<template>.json`). */
export interface FrameBudgetPassRecord {
  /**
   * Since M23: the app the case opened when it is not the sandbox: `demo`, or a Starter
   * Template's short name in `template:smoke`. Absent for sandbox cases.
   */
  readonly app?: string;
  /** The Level, or `remotePlayers` for PERF-12. */
  readonly level: string;
  readonly quality: "high" | "low";
  /** The totals and breakdown of the sample with the most draw calls. */
  readonly drawCalls: number;
  readonly triangles: number;
  readonly passes: RenderPassReport;
  /** The sample with the most triangles, with its own breakdown. */
  readonly trianglePeak: FrameSample;
}

/** The record of a case from its peaks; `app` only for a case outside the sandbox. */
export function frameBudgetPassRecord(
  level: string,
  quality: "high" | "low",
  peak: FramePeak,
  app?: string,
): FrameBudgetPassRecord {
  const record = { level, quality, ...peak.drawCallPeak, trianglePeak: peak.trianglePeak };
  return app === undefined || app === "sandbox" ? record : { app, ...record };
}

/**
 * M23 §5.1: outline hulls never cast shadows. Null when no shadow map of the sample drew an
 * `outline`-tagged object, else which maps did.
 */
export function shadowOutlineError(sample: FrameSample): string | null {
  const found: string[] = [];
  sample.passes.shadowMaps.forEach((map, index) => {
    const outline = map.tagged.outline ?? 0;
    if (outline > 0) found.push(`shadow[${index}] ${outline}`);
  });
  return found.length === 0
    ? null
    : `outline hulls drew into shadow maps (${found.join(", ")}); hulls never cast (M23 §5.1)`;
}

/**
 * M23 §5.2: the far cascade skips small casters, so with two or more cascades the last one draws
 * fewer calls than the first. Null when it does, else the counts.
 */
export function farCascadeError(sample: FrameSample): string | null {
  const maps = sample.passes.shadowMaps;
  if (maps.length < 2) return `${maps.length} shadow maps, expected two cascades`;
  const near = maps[0].drawCalls;
  const far = maps[maps.length - 1].drawCalls;
  if (far < near) return null;
  return `the far cascade drew ${far} calls, the near one ${near}: the far cascade must skip ` +
    "small casters (M23 §5.2)";
}

/** The I3 check of one sample: null when the passes sum to the totals, else what differs. */
export function passSumError(sample: FrameSample): string | null {
  const sums = renderPassSums(sample.passes);
  if (sums.drawCalls === sample.drawCalls && sums.triangles === sample.triangles) return null;
  return `the passes sum to ${sums.drawCalls} draw calls and ${sums.triangles} triangles, ` +
    `the Frame drew ${sample.drawCalls} and ${sample.triangles} (I3)`;
}

/**
 * The peaks over the samples: the sample with the most draw calls and the sample with the most
 * triangles (the first of equal ones), each whole, so a record's triangles match its passes.
 */
export function peakSample(samples: readonly FrameSample[]): FramePeak {
  if (samples.length === 0) throw new Error("no frame budget samples");
  let drawCallPeak = samples[0];
  let trianglePeak = samples[0];
  for (const sample of samples) {
    if (sample.drawCalls > drawCallPeak.drawCalls) drawCallPeak = sample;
    if (sample.triangles > trianglePeak.triangles) trianglePeak = sample;
  }
  return { drawCallPeak, trianglePeak };
}

/** `scene 140, shadow[0] 61, …`: every pass with draw calls, largest first. */
export function passBreakdown(passes: RenderPassReport): string {
  return formatRenderPasses(passes);
}

/**
 * The largest pass for a failure message: by draw calls `largest pass scene 140`, by triangles
 * `largest pass grass 120000 triangles`.
 */
export function largestPass(
  passes: RenderPassReport,
  by: "drawCalls" | "triangles" = "drawCalls",
): string {
  const entries = renderPassEntries(passes);
  if (by === "triangles") entries.sort((a, b) => b.triangles - a.triangles);
  const [largest] = entries;
  if (largest === undefined) return "no pass drew";
  return by === "triangles"
    ? `largest pass ${largest.name} ${largest.triangles} triangles`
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

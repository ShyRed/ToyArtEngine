/**
 * The Long Frame check of `deno task probe:fps` (PERF-18, M23 contract §7.3, §7.4), pure:
 * `fps_probe.ts` collects the engine's Long Frames (`__toyart.perf().longFrames`, polled through the
 * window) and the browser's Long Animation Frames (`loaf_observer.ts`); this file keeps the Long
 * Frames of the window, attributes each one and builds the TAE9734 failure.
 *
 * Attribution (§7.3), in order:
 *
 * 1. `work:<queue>` when the engine cause is `work` (several queues joined by `,`);
 * 2. `system:<name>` when the engine cause is `system` (the Frame's slowest System);
 * 3. `render` when the engine cause is `render`, printed with the largest render pass by draw
 *    calls;
 * 4. `script:<function>`: the longest script of the overlapping Long Animation Frames that is not
 *    a requestAnimationFrame callback (the engine's Frame callback is one);
 * 5. else `gc-or-browser`.
 *
 * @module
 */

import type { LongFrame, LongFrameCause, RenderPassReport } from "@toyart/engine";
import { toolchainErrors } from "../../../tools/toolchain/toolchain_errors.ts";
import { isFrameCallback, type LoafEntry, type LoafScript, topScripts } from "./loaf_observer.ts";

/** A render pass and its draw calls. */
export interface LargestPass {
  readonly name: string;
  readonly drawCalls: number;
}

/** One Long Frame of the window with its attribution (§7.3); JSON in the probe record. */
export interface AttributedLongFrame {
  readonly frame: number;
  readonly startMs: number;
  readonly frameMs: number;
  /** The engine's cause (§7.2). */
  readonly cause: LongFrameCause;
  /** `work:<queue>`, `system:<name>`, `render`, `script:<function>` or `gc-or-browser`. */
  readonly attribution: string;
  readonly simulationMs: number;
  readonly renderCpuMs: number;
  readonly topSystem: { readonly name: string; readonly ms: number } | null;
  readonly work: readonly string[];
  /** The largest render pass by draw calls (the last report the probe read), or null. */
  readonly largestPass: LargestPass | null;
  /** The top three scripts of the overlapping Long Animation Frames, longest first. */
  readonly scripts: readonly LoafScript[];
}

/** The `longFrames` field of a probe record (§7.4). */
export interface LongFrameSummary {
  readonly count: number;
  readonly frames: readonly AttributedLongFrame[];
}

/** The pass with the most draw calls (shadow maps excluded), or null with no report or draws. */
export function largestPass(report: RenderPassReport | null | undefined): LargestPass | null {
  if (report === null || report === undefined) return null;
  let largest: LargestPass | null = null;
  for (const [name, stats] of Object.entries(report.passes)) {
    if (stats.drawCalls > (largest?.drawCalls ?? 0)) largest = { name, drawCalls: stats.drawCalls };
  }
  return largest;
}

/**
 * The Long Frames of the window: started at or after `windowStartMs` and longer than `limitMs`,
 * each Frame once (polls overlap), in Frame order.
 */
export function windowLongFrames(
  frames: readonly LongFrame[],
  windowStartMs: number,
  limitMs: number,
): LongFrame[] {
  const byFrame = new Map<number, LongFrame>();
  for (const frame of frames) {
    if (frame.startMs >= windowStartMs && frame.frameMs > limitMs) byFrame.set(frame.frame, frame);
  }
  return [...byFrame.values()].sort((a, b) => a.frame - b.frame);
}

/** The top three scripts of the Long Animation Frames that overlap the Frame's time span. */
export function overlappingScripts(frame: LongFrame, loafs: readonly LoafEntry[]): LoafScript[] {
  const end = frame.startMs + frame.frameMs;
  const scripts: LoafScript[] = [];
  for (const loaf of loafs) {
    if (loaf.startMs < end && loaf.startMs + loaf.durationMs > frame.startMs) {
      scripts.push(...loaf.scripts);
    }
  }
  return topScripts(scripts);
}

/** The name a script is reported by: its function, else its invoker, else its URL. */
export function scriptName(script: LoafScript): string {
  return script.sourceFunctionName || script.invoker || script.sourceURL || "anonymous";
}

/** The attribution of one Long Frame (§7.3; order in the module doc). */
export function attributionOf(frame: LongFrame, scripts: readonly LoafScript[]): string {
  if (frame.cause === "work" && frame.work.length > 0) return `work:${frame.work.join(",")}`;
  if (frame.cause === "system" && frame.topSystem !== null) return `system:${frame.topSystem.name}`;
  if (frame.cause === "render") return "render";
  const outside = scripts.find((script) => !isFrameCallback(script));
  return outside === undefined ? "gc-or-browser" : `script:${scriptName(outside)}`;
}

/** One Long Frame with its attribution, scripts and the largest pass. */
export function attributeLongFrame(
  frame: LongFrame,
  loafs: readonly LoafEntry[],
  pass: LargestPass | null,
): AttributedLongFrame {
  const scripts = overlappingScripts(frame, loafs);
  return {
    frame: frame.frame,
    startMs: frame.startMs,
    frameMs: frame.frameMs,
    cause: frame.cause,
    attribution: attributionOf(frame, scripts),
    simulationMs: frame.simulationMs,
    renderCpuMs: frame.renderCpuMs,
    topSystem: frame.topSystem,
    work: [...frame.work],
    largestPass: pass,
    scripts,
  };
}

/** Every Long Frame of the window, attributed: the record's `longFrames`. */
export function longFrameSummary(
  frames: readonly LongFrame[],
  loafs: readonly LoafEntry[],
  window: { readonly startMs: number; readonly limitMs: number },
  pass: LargestPass | null,
): LongFrameSummary {
  const long = windowLongFrames(frames, window.startMs, window.limitMs);
  const attributed = long.map((frame) => attributeLongFrame(frame, loafs, pass));
  return { count: attributed.length, frames: attributed };
}

const ms = (value: number) => `${value.toFixed(1)} ms`;

/** One line of the TAE9734 list: the Frame, its duration, attribution and the engine's numbers. */
export function formatLongFrame(frame: AttributedLongFrame): string {
  const details = [
    `simulation ${ms(frame.simulationMs)}`,
    `render CPU ${ms(frame.renderCpuMs)}`,
  ];
  if (frame.topSystem !== null) {
    details.push(`slowest System ${frame.topSystem.name} ${ms(frame.topSystem.ms)}`);
  }
  if (frame.attribution === "render" && frame.largestPass !== null) {
    details.push(`largest pass ${frame.largestPass.name} (${frame.largestPass.drawCalls} draws)`);
  }
  if (frame.scripts.length > 0) {
    const scripts = frame.scripts.map((script) =>
      `${scriptName(script)}${script.sourceURL ? ` @ ${script.sourceURL}` : ""} ` +
      `[${script.invoker}] ${ms(script.durationMs)}`
    );
    details.push(`scripts: ${scripts.join(", ")}`);
  }
  return `frame ${frame.frame} at ${ms(frame.startMs)}: ${ms(frame.frameMs)}, ` +
    `${frame.attribution} (${details.join("; ")})`;
}

/** The TAE9734 message for the window's Long Frames, or null when there is none. */
export function longFrameFailure(app: string, summary: LongFrameSummary): string | null {
  if (summary.count === 0) return null;
  return toolchainErrors.longFrameAfterWarmUp({
    app,
    frames: summary.frames.map(formatLongFrame),
  }).message;
}

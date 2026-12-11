/**
 * The Long Frame check of `probe:fps` (PERF-18, M23 contract §7.4) on stubbed data: only Frames of
 * the window over the limit count, each once across overlapping polls; no Long Frame passes; any
 * Long Frame fails with TAE9734 listing each one with its attribution.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import type { LongFrame } from "@toyart/engine";
import { DEFAULT_PERF_LIMITS } from "../../../tools/perf/budgets.ts";
import {
  formatLongFrame,
  longFrameFailure,
  longFrameSummary,
  windowLongFrames,
} from "./long_frames.ts";

function longFrame(frame: number, startMs: number, frameMs: number): LongFrame {
  return {
    frame,
    startMs,
    frameMs,
    simulationMs: 2,
    renderCpuMs: 3,
    topSystem: { name: "render.draw", ms: 2.5 },
    work: [],
    cause: "outside",
  };
}

const LIMIT = DEFAULT_PERF_LIMITS.frame.longFrameMs;

Deno.test("only Frames that start in the window and are over the limit count, each once", () => {
  const firstPoll = [longFrame(3, 900, 120), longFrame(8, 1_100, 70), longFrame(9, 1_200, LIMIT)];
  const secondPoll = [longFrame(8, 1_100, 70), longFrame(20, 2_000, 51)];
  const frames = windowLongFrames([...secondPoll, ...firstPoll], 1_000, LIMIT);
  assertEquals(frames.map((frame) => frame.frame), [8, 20]);
});

Deno.test("a window without Long Frames passes", () => {
  const summary = longFrameSummary(
    [longFrame(3, 900, 120)],
    [],
    { startMs: 1_000, limitMs: LIMIT },
    null,
  );
  assertEquals(summary, { count: 0, frames: [] });
  assertEquals(longFrameFailure("reference-diorama", summary), null);
});

Deno.test("any Long Frame after warm-up fails with TAE9734 listing each one", () => {
  const summary = longFrameSummary(
    [
      longFrame(8, 1_100, 70),
      { ...longFrame(12, 1_500, 90), cause: "work", work: ["texture-bakes"] },
    ],
    [],
    { startMs: 1_000, limitMs: LIMIT },
    { name: "scene", drawCalls: 140 },
  );
  assertEquals(summary.count, 2);
  const message = longFrameFailure("reference-diorama-mobile", summary)!;
  assert(message.startsWith("TAE9734 Long Frame after warm-up: reference-diorama-mobile: 2"));
  assertStringIncludes(message, "frame 8 at 1100.0 ms: 70.0 ms, gc-or-browser");
  assertStringIncludes(message, "frame 12 at 1500.0 ms: 90.0 ms, work:texture-bakes");
  assertStringIncludes(message, "Docs: docs/errors.md#tae9734");
});

Deno.test("a Long Frame line names the engine numbers, the largest pass for render, and scripts", () => {
  const [frame] = longFrameSummary(
    [{ ...longFrame(5, 1_000, 64), cause: "render", renderCpuMs: 40 }],
    [{
      startMs: 1_000,
      durationMs: 64,
      scripts: [{
        startMs: 1_001,
        durationMs: 45,
        sourceURL: "https://localhost/a.js",
        sourceFunctionName: "frame",
        invoker: "FrameRequestCallback",
        invokerType: "user-callback",
      }],
    }],
    { startMs: 0, limitMs: LIMIT },
    { name: "scene", drawCalls: 140 },
  ).frames;
  assertEquals(
    formatLongFrame(frame),
    "frame 5 at 1000.0 ms: 64.0 ms, render (simulation 2.0 ms; render CPU 40.0 ms; " +
      "slowest System render.draw 2.5 ms; largest pass scene (140 draws); " +
      "scripts: frame @ https://localhost/a.js [FrameRequestCallback] 45.0 ms)",
  );
});

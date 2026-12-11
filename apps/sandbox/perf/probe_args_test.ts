/**
 * `deno task probe:fps` arguments and pass rules of M18 (§4.4): `--url` with the added query
 * defaults, `--mobile`, `--bots` only with `--url`, `--seconds`, unknown flags; the desktop rule
 * with the simulation and render CPU limits and the mobile 30 fps rule.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { DEFAULT_PERF_LIMITS } from "../../../tools/perf/budgets.ts";
import { caseQuery, parseProbeArgs, probeUrl } from "./probe_args.ts";
import { PROBE_CASES } from "./probe_cases.ts";
import {
  perfColumns,
  probeFailures,
  type ProbePerfColumns,
  recordFailures,
} from "./probe_verdict.ts";

Deno.test("parseProbeArgs: defaults, --case, --url, --mobile, --bots, --seconds", () => {
  assertEquals(parseProbeArgs([]), {
    cases: [PROBE_CASES[0]],
    url: undefined,
    mobile: false,
    ultra: false,
    bots: 0,
    seconds: 10,
    popScreens: false,
  });
  assertEquals(parseProbeArgs(["--case", "all", "--mobile", "--seconds=20"]).cases, [
    ...PROBE_CASES,
  ]);
  const remote = parseProbeArgs(["--url", "http://localhost:5080/", "--bots", "63"]);
  assertEquals(remote.cases, [], "--url probes the Game, not the sandbox cases");
  assertEquals(remote.url, "http://localhost:5080/");
  assertEquals(remote.bots, 63);
  assertEquals(parseProbeArgs(["--seconds", "30"]).seconds, 30);
});

Deno.test("--mobile measures 60 s by default; --seconds still overrides (M23 §7.4)", () => {
  assertEquals(parseProbeArgs(["--mobile"]).seconds, 60);
  assertEquals(parseProbeArgs(["--mobile", "--seconds", "15"]).seconds, 15);
  assertEquals(parseProbeArgs(["--ultra"]).seconds, 10);
});

Deno.test("parseProbeArgs rejects bots without --url, bad numbers and unknown flags", () => {
  assertThrows(() => parseProbeArgs(["--bots", "4"]), Error, "--bots needs --url");
  assertThrows(() => parseProbeArgs(["--url", "x", "--bots", "-1"]), Error, "whole number");
  assertThrows(() => parseProbeArgs(["--seconds", "0"]), Error, "at least 1");
  assertThrows(() => parseProbeArgs(["--seconds"]), Error, "needs a value");
  assertThrows(() => parseProbeArgs(["--fast"]), Error, "Unknown argument --fast");
  assertThrows(() => parseProbeArgs(["--url", "not a url"]), TypeError);
});

Deno.test("probeUrl adds automation, quality and profile unless present", () => {
  assertEquals(
    probeUrl("http://localhost:5080/", false),
    "http://localhost:5080/?automation=1&quality=high&profile=1",
  );
  assertEquals(
    probeUrl("http://localhost:5080/?quality=medium&level=yard", true),
    "http://localhost:5080/?quality=medium&level=yard&automation=1&profile=1",
  );
  assertEquals(
    probeUrl("http://localhost:5080/", true),
    "http://localhost:5080/?automation=1&quality=low&profile=1",
  );
  assertEquals(caseQuery("level=a&quality=high", true), "level=a&quality=low&profile=1");
  assertEquals(caseQuery("level=a&profile=marks", false), "level=a&profile=marks");
});

function record(meanFps: number, p95Ms: number, sim: number, render: number) {
  const simulationMs = { mean: sim, p95: sim * 1.5, max: sim * 2 };
  const columns: ProbePerfColumns = perfColumns({
    report: {
      simulationMs,
      renderCpuMs: { mean: render, p95: render * 1.5 },
      gpuMs: null,
    },
    stats: { drawCalls: 120, triangles: 90_000 },
    dynamicScale: 1,
    quality: "high",
  });
  return { meanFps, p95Ms, ...columns };
}

Deno.test("probeFailures: desktop needs fps and the CPU limits; mobile needs 29 fps and 36 ms", () => {
  const limits = DEFAULT_PERF_LIMITS.frame.desktopHigh;
  assertEquals(probeFailures(record(60, 17, 2, 5), false, limits), []);
  assertEquals(record(60, 17, 2, 5).simulationMs, { mean: 2, p95: 3 }, "only mean and p95");
  assertEquals(probeFailures(record(60, 17, 4.5, 6.5), false, limits).length, 2);
  assertEquals(probeFailures(record(50, 17, 1, 1), false, limits).length, 1);
  assertEquals(probeFailures(record(29.5, 35, 9, 9), true, limits), [], "mobile: fps only");
  assertEquals(probeFailures(record(28, 30, 1, 1), true, limits).length, 1);
  assertEquals(probeFailures(record(30, 40, 1, 1), true, limits).length, 1);
});

Deno.test("M21 §18.3: --ultra measures at ultra, records with no pass mark, not with --mobile", () => {
  assertEquals(parseProbeArgs(["--ultra"]).ultra, true);
  assertThrows(() => parseProbeArgs(["--ultra", "--mobile"]), Error, "exclude each other");
  assertEquals(caseQuery("level=a&quality=high", false, true), "level=a&quality=ultra&profile=1");
  assertEquals(
    probeUrl("http://localhost:5080/", false, true),
    "http://localhost:5080/?automation=1&quality=ultra&profile=1",
  );
  const slow = record(20, 60, 9, 9);
  const limits = DEFAULT_PERF_LIMITS.frame.desktopHigh;
  assertEquals(recordFailures(slow, { mobile: false, ultra: true }, limits), []);
  assertEquals(
    recordFailures(slow, { mobile: false, ultra: false }, limits),
    probeFailures(slow, false, limits),
  );
});

Deno.test("M23 §7.4: a Long Frame failure joins the record's failures, except with --ultra", () => {
  const limits = DEFAULT_PERF_LIMITS.frame.desktopHigh;
  const good = record(60, 17, 2, 5);
  const longFrame = "TAE9734 Long Frame after warm-up: fps: 1 Long Frame(s) after warm-up";
  assertEquals(recordFailures(good, { mobile: true, ultra: false }, limits, longFrame), [
    longFrame,
  ]);
  assertEquals(recordFailures(good, { mobile: false, ultra: false }, limits, null), []);
  assertEquals(recordFailures(good, { mobile: false, ultra: true }, limits, longFrame), []);
});

Deno.test("--pop-screens asks the probe to close the open Screens before measuring", () => {
  assertEquals(parseProbeArgs(["--url", "http://localhost:5174/"]).popScreens, false);
  assertEquals(
    parseProbeArgs(["--url", "http://localhost:5174/", "--pop-screens"]).popScreens,
    true,
  );
});

/**
 * The QA-04 runner's browser-free rules (M03 contract §13.3, §13.4, invariant U12): the browser
 * setup check, the backend key, budgets per case and when a missing baseline is required.
 *
 * @module
 */

import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { solidImage } from "../../../tools/visual/rgba_image.ts";
import { readVisualManifest } from "../../../tools/visual/visual_manifest.ts";
import { SWIFTSHADER_FLAGS } from "./browser_flags.ts";
import {
  backendKey,
  baselineRequired,
  browserSetupProblems,
  budgetProblems,
  type CaseCapture,
  gatingFailures,
  installedPlaywrightVersion,
  parseVisualShard,
  shardCases,
  visualCompareMode,
} from "./visual_runner.ts";
import type { VisualCaseReport } from "../../../tools/visual/visual_report.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

function capture(programs: number, drawCalls: number): CaseCapture {
  return {
    actual: solidImage(2, 2, [0, 0, 0]),
    repeatable: true,
    programs,
    drawCalls,
    probes: [],
    badCodes: [],
  };
}

Deno.test("the committed setup passes the browser check; a changed flag or version does not", async () => {
  assertEquals(
    browserSetupProblems(manifest, SWIFTSHADER_FLAGS, await installedPlaywrightVersion()),
    [],
  );
  const flags = browserSetupProblems(manifest, [...SWIFTSHADER_FLAGS, "--extra"], "1.63.0");
  assertStringIncludes(flags.join(), "flags");
  assertStringIncludes(
    browserSetupProblems(manifest, SWIFTSHADER_FLAGS, "1.64.0").join(),
    "1.64.0",
  );
});

Deno.test("the backend key is backend-adapter-os", () => {
  assertEquals(backendKey("webgl2", "swiftshader", "linux"), "webgl2-swiftshader-linux");
});

Deno.test("program budgets apply per quality, draw-call budgets on diorama-low and diorama-high", () => {
  const byId = (id: string) => manifest.cases.find((item) => item.id === id)!;
  assertEquals(budgetProblems(manifest, byId("diorama-high"), capture(128, 300)), []);
  assertEquals(budgetProblems(manifest, byId("diorama-high"), capture(129, 301)), [
    "programs 129 > budget 128",
    "draw calls 301 > budget 300",
  ]);
  assertEquals(budgetProblems(manifest, byId("diorama-low"), capture(64, 121)), [
    "draw calls 121 > budget 120",
  ]);
  assertEquals(budgetProblems(manifest, byId("diorama-medium"), capture(128, 999)), []);
  assertEquals(budgetProblems(manifest, byId("storybook-low"), capture(81, 999)), [
    "programs 81 > budget 80",
  ]);
});

Deno.test("the program budget caps the reference Levels; Look Targets answer to TAE2023", () => {
  const byId = (id: string) => manifest.cases.find((item) => item.id === id)!;
  assertEquals(budgetProblems(manifest, byId("look-desert-medium"), capture(157, 103)), []);
  assertEquals(budgetProblems(manifest, byId("storybook-medium"), capture(129, 195)), [
    "programs 129 > budget 128",
  ]);
});

Deno.test("a missing baseline is required only for a manifest key listed in TOYART_VISUAL_REQUIRE", () => {
  const previous = Deno.env.get("TOYART_VISUAL_REQUIRE");
  try {
    Deno.env.delete("TOYART_VISUAL_REQUIRE");
    assertEquals(baselineRequired(manifest, "webgl2-swiftshader-linux"), false);
    Deno.env.set("TOYART_VISUAL_REQUIRE", "webgl2-swiftshader-linux");
    assertEquals(baselineRequired(manifest, "webgl2-swiftshader-linux"), true);
    assertEquals(baselineRequired(manifest, "webgpu-gpu-windows"), false);
  } finally {
    if (previous === undefined) Deno.env.delete("TOYART_VISUAL_REQUIRE");
    else Deno.env.set("TOYART_VISUAL_REQUIRE", previous);
  }
});

Deno.test("TOYART_VISUAL_SHARD parses index/count and rejects anything else", () => {
  assertEquals(parseVisualShard(undefined), null);
  assertEquals(parseVisualShard(""), null);
  assertEquals(parseVisualShard("2/3"), { index: 2, count: 3 });
  assertEquals(parseVisualShard(" 1 / 1 "), { index: 1, count: 1 });
  for (const bad of ["0/3", "4/3", "3", "a/b", "1/0", "-1/2"]) {
    assertThrows(() => parseVisualShard(bad), Error, "TOYART_VISUAL_SHARD");
  }
});

Deno.test("the shards of one count partition the cases, round robin in manifest order", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  assertEquals(shardCases(ids, null), ids);
  const parts = [1, 2, 3].map((index) => shardCases(ids, { index, count: 3 }));
  assertEquals(parts, [["a", "d", "g"], ["b", "e"], ["c", "f"]]);
  assertEquals(parts.flat().sort(), ids);
});

Deno.test("M24 §7.4: TOYART_VISUAL_COMPARE=report records failing cases and fails none", () => {
  assertEquals(visualCompareMode(undefined), "fail");
  assertEquals(visualCompareMode(""), "fail");
  assertEquals(visualCompareMode("fail"), "fail");
  assertEquals(visualCompareMode(" report "), "report");
  assertThrows(() => visualCompareMode("warn"), Error, "TOYART_VISUAL_COMPARE");
  const entry = (id: string, status: VisualCaseReport["status"]): VisualCaseReport => ({
    id,
    expect: "match",
    status,
    exact: null,
    diffFraction: 0.2,
    maxTileFraction: null,
    worstTile: null,
    meanDeltaE: null,
    maxDeltaE: null,
    failure: status === "fail" ? "comparison failed (diffFraction)" : null,
    programs: 0,
    drawCalls: 0,
    probes: [],
  });
  const cases = [entry("a", "pass"), entry("b", "fail")];
  assertEquals(gatingFailures(cases, "fail").map((item) => item.id), ["b"]);
  const log = console.log;
  const lines: string[] = [];
  console.log = (line: string) => lines.push(line);
  try {
    assertEquals(gatingFailures(cases, "report"), []);
  } finally {
    console.log = log;
  }
  assertEquals(lines.length, 1);
  assertStringIncludes(lines[0], "b: comparison failed (diffFraction)");
});

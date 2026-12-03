/**
 * `openWorldProblems`: the template's Open World smoke passes with nine settled Chunks and reports
 * each problem (inactive, too few Chunks, a Recenter, failed Chunks, console errors).
 *
 * @module
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { type OpenWorldObservation, openWorldProblems } from "./template_smoke_open_world.ts";

const SETTLED: OpenWorldObservation = {
  active: true,
  simulateChunks: 9,
  renderChunks: 40,
  recenters: 0,
  failedChunks: [],
  consoleErrors: [],
};

Deno.test("openWorldProblems: a settled Open World passes", () => {
  assertEquals(openWorldProblems(SETTLED), []);
  assertEquals(openWorldProblems({ ...SETTLED, simulateChunks: 4, renderChunks: 5 }), []);
});

Deno.test("openWorldProblems: reports every problem", () => {
  const problems = openWorldProblems({
    active: false,
    simulateChunks: 1,
    renderChunks: 2,
    recenters: 1,
    failedChunks: ["1,0 refused"],
    consoleErrors: ["boom"],
  });
  assertEquals(problems.length, 5);
  assertStringIncludes(problems[0], "not in an Open World Room");
  assertStringIncludes(problems[1], "3 simulate and render Chunks");
  assertStringIncludes(problems[2], "Recenter");
  assertStringIncludes(problems[3], "1,0 refused");
  assertStringIncludes(problems[4], "boom");
});

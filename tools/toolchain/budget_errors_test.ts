/**
 * The M23 budget errors never tell a developer to raise a limit (M23 I1: no limit is raised), and
 * the starter frame budget error names the measure it breached (M23 §3.2 note).
 *
 * @module
 */

import { assert, assertStringIncludes } from "@std/assert";
import { toolchainErrors } from "./toolchain_errors.ts";

/** True when a fix text suggests raising a limit instead of forbidding it. */
function suggestsRaisingTheLimit(message: string): boolean {
  const fix = message.split("\n").find((line) => line.startsWith("Fix: ")) ?? "";
  return /raise the limit/.test(fix) && !/never raise the limit/.test(fix);
}

Deno.test("TAE9733 and TAE9735 forbid raising the limit (M23 I1)", () => {
  const starter = toolchainErrors.starterOverFrameBudget({
    template: "toyart-openworld",
    testCase: "level.meadow@high",
    drawCalls: 2_171_912,
    limit: 1_500_000,
    largestPass: "grass",
    largestPassDraws: 10,
    measure: "triangles",
  });
  const load = toolchainErrors.loadProbeOverBudget({
    app: "lookGlade",
    measure: "cold firstPlayableMs",
    value: 6723,
    limit: 5000,
    unit: " ms",
  });
  for (const error of [starter, load]) {
    assertStringIncludes(error.message, "never raise the limit (M23 I1)");
    assert(!suggestsRaisingTheLimit(error.message), error.message);
  }
});

Deno.test("TAE9733 names triangles when the triangle limit was breached", () => {
  const error = toolchainErrors.starterOverFrameBudget({
    template: "toyart-openworld",
    testCase: "level.meadow@high",
    drawCalls: 2_171_912,
    limit: 1_500_000,
    largestPass: "grass",
    largestPassDraws: 10,
    measure: "triangles",
  });
  assertStringIncludes(error.message, "2171912 triangles, the limit is 1500000");
  assertStringIncludes(error.message, "draw calls or triangles of the largest pass");
});

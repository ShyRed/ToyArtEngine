/**
 * `streamingProbeFailures`: the probe:streaming pass rule (2 ms activation, 8 ms generation).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { streamingProbeFailures, type StreamingProbeStats } from "./streaming_criteria.ts";

const GOOD: StreamingProbeStats = {
  activation: { maxMs: 1.9, p95Ms: 0.8, overBudgetFrames: 0 },
  generation: { jobs: 600, maxMs: 7.5 },
};

Deno.test("streamingProbeFailures: within both budgets passes, at the limits too", () => {
  assertEquals(streamingProbeFailures(GOOD), []);
  assertEquals(
    streamingProbeFailures({
      activation: { ...GOOD.activation, maxMs: 2 },
      generation: { jobs: 1, maxMs: 8 },
    }),
    [],
  );
});

Deno.test("streamingProbeFailures: names every exceeded budget", () => {
  assertEquals(
    streamingProbeFailures({
      activation: { maxMs: 2.5, p95Ms: 1, overBudgetFrames: 3 },
      generation: { jobs: 0, maxMs: 9 },
    }),
    [
      "activation.maxMs 2.5 > 2 ms",
      "generation.maxMs 9 > 8 ms",
      "3 Frame(s) started a unit over budget",
      "no Chunk was generated during the flight",
    ],
  );
});

/**
 * `streamingProbeFailures`: the probe:streaming pass rule (2 ms activation, 8 ms generation), and
 * `streamingCiFailures`: the looser gate of `streaming.e2e.ts`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  streamingCiFailures,
  type StreamingCiStats,
  streamingProbeFailures,
  type StreamingProbeStats,
} from "./streaming_criteria.ts";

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

const CI_GOOD: StreamingCiStats = {
  activation: { p95Ms: 0.9, overBudgetFrames: 0 },
  generation: { jobs: 40, p95Ms: 12, warmMaxMs: 50 },
};

Deno.test("streamingCiFailures: within the CI headroom passes, at the limits too", () => {
  assertEquals(streamingCiFailures(CI_GOOD), []);
  assertEquals(
    streamingCiFailures({
      activation: { p95Ms: 3, overBudgetFrames: 0 },
      generation: { jobs: 1, p95Ms: 64, warmMaxMs: 256 },
    }),
    [],
  );
});

Deno.test("streamingCiFailures: a flight that generated nothing fails, not passes vacuously", () => {
  assertEquals(
    streamingCiFailures({ ...CI_GOOD, generation: { jobs: 0, p95Ms: 0, warmMaxMs: 0 } }),
    ["no Chunk was generated during the flight"],
  );
});

Deno.test("streamingCiFailures: names every exceeded gate", () => {
  assertEquals(
    streamingCiFailures({
      activation: { p95Ms: 3.5, overBudgetFrames: 1 },
      generation: { jobs: 30, p95Ms: 65, warmMaxMs: 300 },
    }),
    [
      "activation.p95Ms 3.5 > 3 ms",
      "1 Frame(s) started a unit over budget",
      "generation.p95Ms 65 > 64 ms",
      "generation.warmMaxMs 300 > 256 ms",
    ],
  );
});

Deno.test("streamingCiFailures: a missing generation timing fails", () => {
  const unwired = { jobs: 12, p95Ms: Number.NaN, warmMaxMs: Number.NaN };
  assertEquals(streamingCiFailures({ ...CI_GOOD, generation: unwired }), [
    "generation.p95Ms NaN > 64 ms",
    "generation.warmMaxMs NaN > 256 ms",
  ]);
});

import { assertEquals, assertStringIncludes } from "@std/assert";
import {
  describeLoadRun,
  generationWorkMs,
  type LoadRun,
  loadVerdict,
  type ProbedLoadReport,
} from "./load_verdict.ts";

const LIMITS = { firstPlayableMs: 5_000, warmCacheRatio: 0.5 };

function run(
  firstPlayableMs: number,
  totalMs: number,
  warmUpMs: number,
  deferredMs: number,
  extra: Partial<ProbedLoadReport> = {},
): LoadRun {
  return {
    firstPlayableMs,
    deferredMs,
    report: {
      level: "lookGlade",
      cache: "cold",
      meshesMs: 0,
      bakesMs: 0,
      figuresMs: 0,
      impostorsMs: 0,
      warmUpMs,
      totalMs,
      cacheHits: 0,
      cacheMisses: 0,
      firstPlayableMs,
      ...extra,
    },
  };
}

Deno.test("generation work is the total without the warm-up, plus the deferred bakes", () => {
  assertEquals(generationWorkMs(run(4_000, 3_000, 1_000, 500)), 2_500);
  assertEquals(generationWorkMs(run(100, 50, 80, 0)), 0, "never negative");
});

Deno.test("a cold load within the limit and a warm load at half the cold generation pass", () => {
  const cold = run(5_000, 3_000, 1_000, 500); // generation 2,500 ms
  const warm = run(2_000, 2_250, 1_000, 0); // generation 1,250 ms = 0.5 × cold
  assertEquals(loadVerdict("lookGlade", cold, warm, LIMITS), []);
});

Deno.test("a cold first playable over limits.load.firstPlayableMs fails with TAE9735", () => {
  const cold = run(5_001.4, 3_000, 1_000, 0);
  const warm = run(2_000, 1_500, 1_000, 0);
  const failures = loadVerdict("lookGlade", cold, warm, LIMITS);
  assertEquals(failures.map((failure) => failure.code), ["TAE9735"]);
  assertStringIncludes(failures[0].message, "lookGlade: cold first playable Frame is 5001 ms");
  assertStringIncludes(failures[0].message, "the limit is 5000 ms");
});

Deno.test("a warm generation over warmCacheRatio × cold fails with TAE9735", () => {
  const cold = run(4_000, 2_000, 1_000, 0); // generation 1,000 ms: limit 500 ms
  const warm = run(2_000, 1_400, 1_000, 101); // generation 501 ms
  const failures = loadVerdict("level.meadow", cold, warm, LIMITS);
  assertEquals(failures.map((failure) => failure.code), ["TAE9735"]);
  assertStringIncludes(failures[0].message, "warm generation (0.5 × cold 1000 ms) is 501 ms");
  assertStringIncludes(failures[0].message, "the limit is 500 ms");
});

Deno.test("both breaches are listed", () => {
  const failures = loadVerdict("demo", run(9_000, 2_000, 0, 0), run(9_000, 2_000, 0, 0), LIMITS);
  assertEquals(failures.length, 2);
});

Deno.test("the log line shows the M23 warm-up split when the report has it", () => {
  const plain = describeLoadRun("cold", run(4_000, 3_000, 1_000, 0));
  assertEquals(plain.includes("compile"), false);
  const split = describeLoadRun(
    "cold",
    run(4_000, 3_000, 1_000, 0, { compileMs: 600, hiddenFramesMs: 300, presentMs: 100 }),
  );
  assertStringIncludes(split, "warm-up 1000 (compile 600, hidden Frames 300, present 100)");
});

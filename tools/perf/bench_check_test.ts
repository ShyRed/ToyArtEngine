/**
 * `bench:check` and `bench:accept` (M18 §15.1, ADR 0117): Calibrated Ratios against the calibration
 * bench of the same run, the confirmation rerun (a bench fails only when the rerun is over too),
 * the absolute PERF-04 server limits, TAE9719 for benches without a baseline, the artifact, and
 * the median of several artifacts.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { DEFAULT_PERF_LIMITS, type PerfBudgets, readBudgets } from "./budgets.ts";
import {
  type BenchMeans,
  calibratedRatios,
  failedDenoBenches,
  parseDenoBench,
  parseServerBench,
  SERVER_CALIBRATION_ID,
  TS_CALIBRATION_ID,
} from "./bench_results.ts";
import {
  benchArtifact,
  isBenchFile,
  judgeBenchmarks,
  overAbsoluteLimit,
  parseBenchCheckArgs,
  splitByFilter,
} from "./bench_check.ts";
import { acceptedBenchmarks, artifactRatios, median, runBenchAccept } from "./bench_accept.ts";

const ROOT = new URL("file:///repo/");
const WORLD = "packages/core/src/ecs/query_bench.ts#world.query";

function budgets(benchmarks: Record<string, number>): PerfBudgets {
  return {
    type: "perfBudgets",
    formatVersion: 1,
    regression: 0.1,
    limits: DEFAULT_PERF_LIMITS,
    bundles: {},
    benchmarks,
  };
}

function means(entries: Record<string, number>): BenchMeans {
  return new Map(Object.entries(entries));
}

Deno.test("parseDenoBench: ids are repo path # name, means in ms, printed text before the JSON skipped", () => {
  const report = {
    version: 1,
    benches: [
      {
        origin: "file:///repo/tools/perf/calibration_bench.ts",
        name: "calibration",
        results: [{ ok: { avg: 5_000_000 } }],
      },
      {
        origin: "file:///repo/packages/core/src/ecs/query_bench.ts",
        name: "world.query",
        results: [{ ok: { avg: 250_000 } }],
      },
      { origin: "file:///repo/a_bench.ts", name: "broken", results: [{ failed: "x" }] },
    ],
  };
  const parsed = parseDenoBench(`[ui] a log line\n${JSON.stringify(report)}`, ROOT);
  assertEquals([...parsed], [[TS_CALIBRATION_ID, 5], [WORLD, 0.25]]);
});

Deno.test("parseServerBench: array or record shapes, units converted to ms, ids under server/", () => {
  const fromArray = parseServerBench(JSON.stringify({
    benches: [
      { id: "server/calibration", meanMs: 4 },
      { name: "room.snapshot.encode64", mean: 250, unit: "us" },
    ],
  }));
  assertEquals([...fromArray], [[SERVER_CALIBRATION_ID, 4], [
    "server/room.snapshot.encode64",
    0.25,
  ]]);
  const fromRecord = parseServerBench(JSON.stringify({
    benchmarks: { "server/calibration": 2, "server/critical.chunk": { meanUs: 9000 } },
  }));
  assertEquals([...fromRecord], [[SERVER_CALIBRATION_ID, 2], ["server/critical.chunk", 9]]);
  // The shape ToyArtEngine.Server.Bench writes with --json.
  const fromBenchProject = parseServerBench(JSON.stringify([
    { id: "server/calibration", meanMs: 3.5 },
    { id: "server/room.openWorld.tick64", meanMs: 0.7 },
  ]));
  assertEquals([...fromBenchProject], [[SERVER_CALIBRATION_ID, 3.5], [
    "server/room.openWorld.tick64",
    0.7,
  ]]);
});

Deno.test("calibratedRatios divides by the calibration of the same kind and skips the calibrations", () => {
  const ratios = calibratedRatios(means({
    [TS_CALIBRATION_ID]: 5,
    [WORLD]: 0.5,
    [SERVER_CALIBRATION_ID]: 4,
    "server/room.openWorld.tick64": 2,
  }));
  assertEquals([...ratios], [[WORLD, 0.1], ["server/room.openWorld.tick64", 0.5]]);
  assertEquals(calibratedRatios(means({ [WORLD]: 1 })).size, 0, "no calibration: no ratio");
});

Deno.test("judgeBenchmarks: a slower runner moves the calibration too, so nothing fails", async () => {
  let reruns = 0;
  const result = await judgeBenchmarks(
    { means: means({ [TS_CALIBRATION_ID]: 10, [WORLD]: 1 }) },
    budgets({ [WORLD]: 0.1 }),
    () => {
      reruns++;
      return Promise.resolve(new Map());
    },
  );
  assertEquals(result.problems, []);
  assertEquals(reruns, 0);
});

Deno.test("judgeBenchmarks: over the limit fails only when the confirmation rerun is over too", async () => {
  const run = { means: means({ [TS_CALIBRATION_ID]: 5, [WORLD]: 0.6 }) }; // ratio 0.12 > 0.11
  const rerunIds: string[] = [];
  const cleared = await judgeBenchmarks(run, budgets({ [WORLD]: 0.1 }), (id) => {
    rerunIds.push(id);
    return Promise.resolve(means({ [TS_CALIBRATION_ID]: 5, [WORLD]: 0.52 })); // 0.104
  });
  assertEquals(rerunIds, [WORLD]);
  assertEquals(cleared.problems, []);
  assertEquals(cleared.cleared, [WORLD]);
  const confirmed = await judgeBenchmarks(
    run,
    budgets({ [WORLD]: 0.1 }),
    () => Promise.resolve(means({ [TS_CALIBRATION_ID]: 5, [WORLD]: 0.58 })),
  );
  assertEquals(confirmed.problems.length, 1);
  assert(confirmed.problems[0].startsWith(`${WORLD}: Calibrated Ratio 0.120 and 0.116`));
  const atLimit = await judgeBenchmarks(
    { means: means({ [TS_CALIBRATION_ID]: 5, [WORLD]: 0.55 }) }, // exactly 0.11
    budgets({ [WORLD]: 0.1 }),
    () => Promise.reject(new Error("no rerun at the limit")),
  );
  assertEquals(atLimit.problems, []);
});

Deno.test("judgeBenchmarks: absolute server limits fail with a confirming rerun, whatever the baseline", async () => {
  const run = {
    means: means({
      [TS_CALIBRATION_ID]: 5,
      [SERVER_CALIBRATION_ID]: 5,
      "server/room.openWorld.tick64": 12,
      "server/critical.chunk": 25,
    }),
  };
  assertEquals(overAbsoluteLimit(run.means, DEFAULT_PERF_LIMITS.server).map(([id]) => id), [
    "server/room.openWorld.tick64",
    "server/critical.chunk",
  ]);
  const result = await judgeBenchmarks(
    run,
    budgets({}),
    (id) => Promise.resolve(means({ [id]: id === "server/critical.chunk" ? 30 : 9 })),
  );
  assertEquals(result.problems.length, 1);
  assert(result.problems[0].includes("server/critical.chunk: mean 25.00 ms and 30.00 ms"));
  assertEquals(result.cleared, ["server/room.openWorld.tick64"]);
});

Deno.test("judgeBenchmarks: benches without a baseline are listed (TAE9719) and pass", async () => {
  const result = await judgeBenchmarks(
    { means: means({ [TS_CALIBRATION_ID]: 5, [WORLD]: 50, "apps/x_bench.ts#y": 1 }) },
    budgets({}),
    () => Promise.reject(new Error("unexpected rerun")),
  );
  assertEquals(result.problems, []);
  assertEquals(result.missing, ["apps/x_bench.ts#y", WORLD]);
});

Deno.test("failedDenoBenches lists the benches that threw (deno bench exits 1 but still reports)", () => {
  const report = {
    version: 1,
    benches: [
      { origin: "file:///repo/a_bench.ts", name: "fine", results: [{ ok: { avg: 1 } }] },
      { origin: "file:///repo/a_bench.ts", name: "broken", results: [{ failed: "boom" }] },
    ],
  };
  assertEquals(failedDenoBenches(JSON.stringify(report), ROOT), ["a_bench.ts#broken"]);
});

Deno.test("judgeBenchmarks: a bench that threw fails (TAE9717) even without a baseline", async () => {
  const result = await judgeBenchmarks(
    { means: means({ [TS_CALIBRATION_ID]: 5 }), failed: ["apps/x_bench.ts#y"] },
    budgets({}),
    () => Promise.reject(new Error("unexpected rerun")),
  );
  assertEquals(result.problems.length, 1);
  assert(result.problems[0].startsWith("apps/x_bench.ts#y: the bench threw"));
});

Deno.test("judgeBenchmarks: a baseline whose bench did not run (renamed or deleted) fails", async () => {
  const run = { means: means({ [TS_CALIBRATION_ID]: 5, [WORLD]: 0.5 }) };
  const gone = "packages/ui/src/old_bench.ts#renamed";
  const result = await judgeBenchmarks(
    run,
    budgets({ [WORLD]: 0.1, [gone]: 0.2, "server/critical.chunk": 1 }),
    () => Promise.reject(new Error("unexpected rerun")),
  );
  assertEquals(result.absent, [gone, "server/critical.chunk"]);
  assertEquals(result.problems.length, 2);
  // bench:check leaves out what it did not mean to run (no dotnet, outside --filter).
  const expectedOnly = await judgeBenchmarks(
    { ...run, expected: (id) => !id.startsWith("server/") && id.includes("query") },
    budgets({ [WORLD]: 0.1, [gone]: 0.2, "server/critical.chunk": 1 }),
    () => Promise.reject(new Error("unexpected rerun")),
  );
  assertEquals(expectedOnly.absent, []);
  assertEquals(expectedOnly.problems, []);
});

Deno.test("--filter: files whose path contains it run whole, the others by bench name", () => {
  const files = [
    "packages/core/src/ecs/query_bench.ts",
    "packages/ui/src/anchors/anchors_bench.ts",
    "packages/ui/src/bindings/flush_bench.ts",
  ];
  assertEquals(splitByFilter(files, "packages/ui/"), {
    wholeFiles: files.slice(1),
    namedFiles: files.slice(0, 1),
  });
  assertEquals(splitByFilter(files, "world.query").wholeFiles, []);
  assert(isBenchFile("query_bench.ts"));
  assert(isBenchFile("bench.ts"));
  assert(isBenchFile("x.bench.tsx"));
  assert(!isBenchFile("workbench.ts"));
  assert(!isBenchFile("query_bench_test.ts"));
});

Deno.test("benchArtifact rounds ratios and keeps the raw means", () => {
  const run = { means: means({ [TS_CALIBRATION_ID]: 3, [WORLD]: 1 }) };
  const artifact = benchArtifact(run, calibratedRatios(run.means));
  assertEquals(artifact.benchmarks, { [WORLD]: 0.3333 });
  assertEquals(artifact.raw.means, { [WORLD]: 1, [TS_CALIBRATION_ID]: 3 });
});

Deno.test("parseBenchCheckArgs reads --artifact and --filter and rejects the rest", () => {
  assertEquals(parseBenchCheckArgs([]), {});
  assertEquals(parseBenchCheckArgs(["--artifact", "a.json", "--filter=world"]), {
    artifact: "a.json",
    filter: "world",
  });
  assertThrows(() => parseBenchCheckArgs(["--nope"]), Error, "unknown argument");
  assertThrows(() => parseBenchCheckArgs(["--filter"]), Error, "needs a value");
});

Deno.test("bench:accept takes the median per id of several artifacts", () => {
  assertEquals(median([3, 1, 2]), 2);
  assertEquals(median([4, 1, 2, 3]), 2.5);
  assertEquals(
    acceptedBenchmarks([{ b: 1, a: 0.5 }, { b: 3 }, { b: 2, a: 0.7 }]),
    { a: 0.6, b: 2 },
  );
  assertThrows(() => artifactRatios({ ratios: {} }, "x.json"), Error, "not a bench:check artifact");
  assertThrows(() => artifactRatios({ benchmarks: { a: "1" } }, "x.json"), Error, "benchmarks.a");
});

Deno.test("bench:accept writes the canonical budget file with the new baselines", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const budgetsPath = `${dir}/budgets.json`;
    await Deno.copyFile(new URL("./budgets.json", import.meta.url), budgetsPath);
    await Deno.writeTextFile(`${dir}/a.json`, JSON.stringify({ benchmarks: { [WORLD]: 0.1 } }));
    await Deno.writeTextFile(`${dir}/b.json`, JSON.stringify({ benchmarks: { [WORLD]: 0.3 } }));
    assertEquals(await runBenchAccept([`${dir}/a.json`, `${dir}/b.json`], budgetsPath), 0);
    assertEquals((await readBudgets(budgetsPath)).benchmarks, { [WORLD]: 0.2 });
    assertEquals(await runBenchAccept([], budgetsPath), 1);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

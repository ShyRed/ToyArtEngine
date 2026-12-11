import { assert, assertEquals, assertRejects } from "@std/assert";
import { LONG_FRAME_MS } from "@toyart/core";
import { QUALITY_LEVELS, qualitySettings } from "@toyart/render";
import { ToolchainError } from "../toolchain/toolchain_errors.ts";
import {
  budgetProblems,
  BUDGETS_PATH,
  DEFAULT_PERF_LIMITS,
  formatBudgets,
  MESH_DETAIL_BENCH_ID,
  type PerfBudgets,
  readBudgets,
} from "./budgets.ts";

const VALID: PerfBudgets = {
  type: "perfBudgets",
  formatVersion: 1,
  regression: 0.1,
  limits: DEFAULT_PERF_LIMITS,
  bundles: { sandbox: { eager: 400_000, core: 900_000, total: 1_400_000 } },
  benchmarks: { "core/world.query": 1.25 },
};

Deno.test("the committed budget file is canonical and carries the contract's limits", async () => {
  const budgets = await readBudgets();
  assertEquals(budgets.limits, DEFAULT_PERF_LIMITS);
  assertEquals(budgets.regression, 0.1);
  assertEquals(await Deno.readTextFile(BUDGETS_PATH), formatBudgets(budgets));
});

Deno.test("budgetProblems accepts a valid file and lists every invalid field", () => {
  assertEquals(budgetProblems(VALID), []);
  const broken = structuredClone(VALID) as unknown as Record<string, unknown>;
  broken.formatVersion = 2;
  broken.regression = 3;
  const limits = broken.limits as { frame: { mobileLow: Record<string, unknown> } };
  limits.frame.mobileLow.fps = -1;
  delete limits.frame.mobileLow.drawCalls;
  (broken.bundles as Record<string, unknown>).demo = { eager: 1, core: 2 };
  (broken.benchmarks as Record<string, unknown>).bad = "fast";
  assertEquals(budgetProblems(broken), [
    "formatVersion: must be 1",
    "regression: must be a number in 0..1",
    "limits.frame.mobileLow.fps: must be a non-negative number",
    "limits.frame.mobileLow.drawCalls: missing",
    "bundles.demo.total: missing",
    "benchmarks.bad: must be a non-negative number",
  ]);
});

Deno.test("readBudgets throws TAE9722 for an invalid or unreadable file", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const path = `${dir}/budgets.json`;
    await Deno.writeTextFile(path, JSON.stringify({ ...VALID, type: "other" }));
    const invalid = await assertRejects(() => readBudgets(path), ToolchainError);
    assertEquals(invalid.code, "TAE9722");
    assert(invalid.message.includes(`type: must be "perfBudgets"`));
    await Deno.writeTextFile(path, "{ not json");
    assertEquals((await assertRejects(() => readBudgets(path), ToolchainError)).code, "TAE9722");
    const missing = await assertRejects(() => readBudgets(`${dir}/none.json`), ToolchainError);
    assertEquals(missing.code, "TAE9722");
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("the pipeline and grass blade limits equal the Quality table (M21 §18.2)", () => {
  for (const level of QUALITY_LEVELS) {
    const settings = qualitySettings(level);
    assertEquals(DEFAULT_PERF_LIMITS.pipelines[level], settings.pipelineBudget, level);
    assertEquals(DEFAULT_PERF_LIMITS.grassBlades[level], settings.grassBlades, level);
  }
});

Deno.test("the Long Frame limit equals the engine's LONG_FRAME_MS (M23 §7.1)", () => {
  assertEquals(DEFAULT_PERF_LIMITS.frame.longFrameMs, LONG_FRAME_MS);
});

Deno.test("limits.benchmarks: absolute TS bench limits by bench id (M23 §9.1)", async () => {
  assertEquals(DEFAULT_PERF_LIMITS.benchmarks.absoluteMs[MESH_DETAIL_BENCH_ID], 4);
  const bench = await Deno.readTextFile(
    new URL("../../packages/procgen/src/mesh/mesh_detail_bench.ts", import.meta.url),
  );
  const name = MESH_DETAIL_BENCH_ID.slice(MESH_DETAIL_BENCH_ID.indexOf("#") + 1);
  assert(bench.includes(`Deno.bench("${name}"`), "the bench id names an existing bench");
  const broken = structuredClone(VALID) as unknown as {
    limits: { benchmarks: { absoluteMs: Record<string, unknown> } };
  };
  broken.limits.benchmarks.absoluteMs["a.ts#slow"] = "fast";
  assertEquals(budgetProblems(broken), [
    "limits.benchmarks.absoluteMs.a.ts#slow: must be a non-negative number",
  ]);
});

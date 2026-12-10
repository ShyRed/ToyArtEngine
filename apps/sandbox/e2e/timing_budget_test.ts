import { assertEquals, assertThrows } from "@std/assert";
import { checkTimingBudget, TIMING_REPORT_FILE, timingMode } from "./timing_budget.ts";

/** Runs `body` with the variables set (undefined deletes one), then restores their old values. */
async function withEnv(
  values: Record<string, string | undefined>,
  body: () => void | Promise<void>,
): Promise<void> {
  const previous = Object.fromEntries(
    Object.keys(values).map((name) => [name, Deno.env.get(name)]),
  );
  const apply = (entries: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(entries)) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  };
  try {
    apply(values);
    await body();
  } finally {
    apply(previous);
  }
}

/** The lines of `timing.jsonl` in `dir`, parsed. */
function reportLines(dir: string): unknown[] {
  return Deno.readTextFileSync(`${dir}/${TIMING_REPORT_FILE}`).trimEnd().split("\n").map((line) =>
    JSON.parse(line)
  );
}

Deno.test("ADR 0136 TOYART_E2E_TIMING: unset, empty or report reports; enforce enforces; else throws", () => {
  assertEquals(timingMode(undefined), "report");
  assertEquals(timingMode(""), "report");
  assertEquals(timingMode("report"), "report");
  assertEquals(timingMode("enforce"), "enforce");
  for (const bad of ["Report", "warn", "1", "off"]) {
    assertThrows(() => timingMode(bad), Error, "TOYART_E2E_TIMING");
  }
});

Deno.test("timingMode reads TOYART_E2E_TIMING by default", async () => {
  await withEnv({ TOYART_E2E_TIMING: "enforce" }, () => assertEquals(timingMode(), "enforce"));
  await withEnv({ TOYART_E2E_TIMING: undefined }, () => assertEquals(timingMode(), "report"));
});

Deno.test("enforce mode throws over the limit, naming the budget, and passes at the limit", async () => {
  const reportDir = await Deno.makeTempDir();
  const options = { mode: "enforce", reportDir, shard: "perf-e2e" } as const;
  try {
    const budget = { name: "first playable Frame", measuredMs: 5_200, limitMs: 5_000 };
    assertThrows(
      () => checkTimingBudget({ ...budget, detail: "adapter swiftshader" }, options),
      Error,
      "first playable Frame: 5200 ms > 5000 ms (adapter swiftshader)",
    );
    checkTimingBudget({ ...budget, measuredMs: 5_000 }, options);
    assertThrows(
      () => checkTimingBudget({ ...budget, measuredMs: Number.NaN }, options),
      Error,
      "first playable Frame",
    );
    // M24 §9: the nightly Timing History reads every enforced budget from timing.jsonl.
    assertEquals(
      reportLines(reportDir).map((line) => (line as { measuredMs: number }).measuredMs),
      [5_200, 5_000, null],
    );
  } finally {
    await Deno.remove(reportDir, { recursive: true });
  }
});

Deno.test("report mode appends one JSON line per budget and never throws", async () => {
  const dir = await Deno.makeTempDir();
  const reportDir = `${dir}/nested/report`;
  const warn = console.warn;
  const warnings: string[] = [];
  console.warn = (message: string) => warnings.push(message);
  try {
    await withEnv(
      { TOYART_E2E_TIMING: "report", TOYART_E2E_REPORT_DIR: reportDir, TOYART_E2E_SHARD: "music" },
      () => {
        checkTimingBudget({ name: "beat median", measuredMs: 7, limitMs: 2, detail: "60 s" });
        checkTimingBudget({ name: "beat p95", measuredMs: 3, limitMs: 5 });
      },
    );
    await withEnv({ TOYART_E2E_SHARD: undefined }, () => {
      checkTimingBudget(
        { name: "hot reload", measuredMs: 900, limitMs: 1_000 },
        { mode: "report", reportDir },
      );
    });
    assertEquals(reportLines(reportDir), [
      {
        name: "beat median",
        measuredMs: 7,
        limitMs: 2,
        over: true,
        detail: "60 s",
        shard: "music",
      },
      { name: "beat p95", measuredMs: 3, limitMs: 5, over: false, detail: null, shard: "music" },
      {
        name: "hot reload",
        measuredMs: 900,
        limitMs: 1_000,
        over: false,
        detail: null,
        shard: null,
      },
    ]);
    assertEquals(warnings.length, 1, "only the budget over its limit warns");
    assertEquals(warnings[0].includes("beat median: 7 ms > 2 ms"), true, warnings[0]);
  } finally {
    console.warn = warn;
    await Deno.remove(dir, { recursive: true });
  }
});

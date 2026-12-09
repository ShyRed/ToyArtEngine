/**
 * Memory budget warnings (PERF-02; M18 contract §4.1): TAE9050 once per kind when the JS heap or
 * the texture bytes exceed the budget of the device class (mobile with a coarse pointer); no heap
 * warning where the browser does not report the heap.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs, getLogger, type LogRecord } from "@toyart/core";
import { createMemoryBudgetWatch, MEMORY_BUDGETS_MB } from "./memory_budget.ts";

const MIB = 1024 * 1024;

function watch(state: { coarse: boolean; heap: number | null; texture: number }) {
  const warnings: unknown[] = [];
  const checker = createMemoryBudgetWatch({
    coarsePointer: () => state.coarse,
    heapBytes: () => state.heap,
    textureBytes: () => state.texture,
  }, { warn: (message) => void warnings.push(message) });
  return { checker, warnings };
}

Deno.test("desktop budgets: heap 512 MB and texture 1024 MB, each warned once", () => {
  const state = { coarse: false, heap: 400 * MIB as number | null, texture: 900 * MIB };
  const { checker, warnings } = watch(state);
  checker.check();
  assertEquals(warnings.length, 0);
  state.heap = 600 * MIB;
  checker.check();
  checker.check();
  state.texture = 1100 * MIB;
  checker.check();
  assertEquals(warnings.map((warning) => (warning as { code: string }).code), [
    "TAE9050",
    "TAE9050",
  ]);
  const messages = warnings.map((warning) => (warning as Error).message);
  assertEquals(messages[0].includes("heap memory is 600 MB"), true, messages[0]);
  assertEquals(messages[1].includes("texture memory is 1100 MB"), true, messages[1]);
});

Deno.test("mobile budgets apply with a coarse pointer; an unknown heap is not checked", () => {
  const { checker, warnings } = watch({ coarse: true, heap: null, texture: 300 * MIB });
  checker.check();
  assertEquals(warnings.length, 1);
  const message = (warnings[0] as Error).message;
  assertEquals(message.includes("mobile budget of 256 MB"), true, message);
  assertEquals(MEMORY_BUDGETS_MB.mobile, { heap: 512, texture: 256 });
});

Deno.test("TAE9050 reaches the engine log as a warning", () => {
  const logs = captureLogs();
  try {
    const checker = createMemoryBudgetWatch({
      coarsePointer: () => false,
      heapBytes: () => 513 * MIB,
      textureBytes: () => 0,
    }, getLogger("engine"));
    checker.check();
    const records = logs.records.filter((record: LogRecord) => record.code === "TAE9050");
    assertEquals(records.map((record) => record.level), ["warn"]);
  } finally {
    logs.dispose();
  }
});

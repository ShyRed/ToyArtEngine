/**
 * Tests of the shared allocation gate itself. They need `gc()`, so they run under
 * `deno task test:alloc` and are ignored under plain `deno test`.
 *
 * @module
 */

import { assert, assertRejects } from "@std/assert";
import { assertNoAllocation, canMeasureAllocation } from "./allocation_gate.ts";

/** Keeps allocated objects reachable from outside the iteration, so V8 cannot drop them. */
const sink: { value: unknown; count: number } = { value: undefined, count: 0 };

/** Ignore every test here when gc() is not exposed (plain `deno test`). */
function gateTest(name: string, fn: () => Promise<void>): void {
  Deno.test({ name, ignore: !canMeasureAllocation, fn });
}

gateTest("code that does not allocate passes", async () => {
  const result = await assertNoAllocation({
    label: "counter",
    warmUp: 1_000,
    iteration: () => {
      sink.count++;
    },
  });
  assert(result.allocatedBytes < 8 * 1024, `allocated ${result.allocatedBytes}`);
});

gateTest("code that allocates on every run fails, with the bytes in the message", async () => {
  await assertRejects(
    () =>
      assertNoAllocation({
        label: "fresh object per run",
        warmUp: 1_000,
        iteration: () => {
          sink.value = { count: sink.count++ };
        },
      }),
    Error,
    "fresh object per run: allocated",
  );
});

gateTest("one 12 KB allocation per 1,000 runs fails (one window decides)", async () => {
  let runs = 0;
  await assertRejects(
    () =>
      assertNoAllocation({
        label: "one burst",
        warmUp: 200,
        iteration: () => {
          runs++;
          // Once per 1,000 runs, so a window measured again after a retry still contains one.
          if (runs % 1_000 === 700) sink.value = new Array(1_536).fill(runs);
        },
      }),
    Error,
    "one burst: allocated",
  );
  sink.value = undefined;
});

gateTest("retained growth fails the gate even when the window is under its limit", async () => {
  const retained: number[][] = [];
  let runs = 0;
  await assertRejects(
    () =>
      assertNoAllocation({
        label: "leak",
        warmUp: 200,
        allocationLimitBytes: 1024 * 1024,
        iteration: () => {
          runs++;
          // A 128 KB array kept forever, once per 1,000 runs (so a window measured again after a
          // retry still contains one): the raised window limit lets the window pass, so only the
          // retained check can catch it.
          if (runs % 1_000 === 700) retained.push(new Array(16_384).fill(1));
        },
      }),
    Error,
    "leak: the heap grew by",
  );
  sink.value = retained;
});

gateTest("invalid options throw a RangeError before anything runs", async () => {
  let runs = 0;
  const iteration = () => {
    runs++;
  };
  await assertRejects(
    () => assertNoAllocation({ label: "short", warmUp: 199, iteration }),
    RangeError,
    "at least 200",
  );
  await assertRejects(
    () => assertNoAllocation({ label: "no runs", warmUp: 200, iterations: 0, iteration }),
    RangeError,
  );
  await assertRejects(
    () => assertNoAllocation({ label: "no attempts", warmUp: 200, attempts: 0, iteration }),
    RangeError,
  );
  assert(runs === 0, "nothing ran");
});

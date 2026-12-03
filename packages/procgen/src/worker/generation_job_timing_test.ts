/**
 * Per-job generation time of the Generation Pool (M13 §8.6, `jobMs`): inline jobs are timed with
 * the pool's clock, worker jobs report their own worker time; failures count, cancelled jobs and
 * `resetJobMs` do not keep anything.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { TEST_GENERATORS } from "../recipes/test_recipes.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import type { GenerationJob } from "./generation_job.ts";
import { createGenerationPool } from "./generation_pool.ts";

const generators = createGeneratorRegistry([...SHIPPED_GENERATORS, ...TEST_GENERATORS]);
const WORKER_IDS = generators.list().map((entry) => `${entry.name}@${entry.version}`);

function slowJob(spins: number, seed = 1): GenerationJob {
  return { kind: "generator", generator: "testSlow", seed, params: { spins } };
}

Deno.test("inline jobs are timed with the pool's clock: last, max and count", async () => {
  let clock = 0;
  const steps = [5, 12, 3];
  let call = 0;
  const pool = createGenerationPool({
    size: 0,
    generators,
    // Each job reads the clock twice: start, then start + the job's step.
    now: () => (call++ % 2 === 0 ? clock : (clock += steps[(call - 2) / 2])),
  });
  assertEquals({ ...pool.jobMs }, { last: 0, max: 0, jobs: 0 });
  for (const seed of [1, 2, 3]) await pool.run(slowJob(1, seed));
  assertEquals({ ...pool.jobMs }, { last: 3, max: 12, jobs: 3 });
  pool.resetJobMs();
  assertEquals({ ...pool.jobMs }, { last: 0, max: 0, jobs: 0 });
  pool.dispose();
});

Deno.test("a failed inline job is timed; a cancelled one is not", async () => {
  const pool = createGenerationPool({ size: 0, generators, now: () => 0 });
  await assertRejects(() =>
    pool.run({ kind: "generator", generator: "testFail", seed: 1, params: {} })
  );
  assertEquals(pool.jobMs.jobs, 1);
  const controller = new AbortController();
  const cancelled = pool.run(slowJob(1), { signal: controller.signal });
  controller.abort();
  await assertRejects(() => cancelled);
  await pool.whenIdle();
  assertEquals(pool.jobMs.jobs, 1);
  pool.dispose();
});

Deno.test("onTimed reports each job's time; the first job of a Generator is cold", async () => {
  const pool = createGenerationPool({ size: 0, generators, now: () => 0 });
  const seen: [string, boolean][] = [];
  const timed = (name: string) => ({
    onTimed: (_ms: number, warm: boolean) => seen.push([name, warm]),
  });
  await pool.run(slowJob(1, 1), timed("slow 1"));
  await pool.run(slowJob(1, 2), timed("slow 2"));
  await pool.run({ kind: "generator", generator: "testFail", seed: 1, params: {} }, timed("fail"))
    .catch(() => {});
  const controller = new AbortController();
  const cancelled = pool.run(slowJob(1, 3), { ...timed("cancelled"), signal: controller.signal });
  controller.abort();
  await assertRejects(() => cancelled);
  await pool.whenIdle();
  assertEquals(seen, [["slow 1", false], ["slow 2", true], ["fail", false]]);
  pool.dispose();
});

Deno.test("worker jobs report the worker's own time", async () => {
  const pool = createGenerationPool({
    size: 1,
    generators,
    createWorker: () =>
      new Worker(new URL("./test_worker.ts", import.meta.url), { type: "module" }),
    workerGenerators: WORKER_IDS,
    now: () => 1e9, // a main-thread clock that would give 0: the worker's ms is used
  });
  await pool.run(slowJob(200_000));
  await pool.run(slowJob(10, 2));
  assertEquals(pool.jobMs.jobs, 2);
  assert(pool.jobMs.max > 0, `max ${pool.jobMs.max}`);
  assert(pool.jobMs.max >= pool.jobMs.last);
  pool.dispose();
});

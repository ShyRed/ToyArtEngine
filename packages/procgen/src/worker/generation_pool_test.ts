/**
 * The Generation Pool with real Deno module workers (M11 contract §7, §16): inline and worker
 * results are identical, priorities, cancellation by signal and group, transfer, errors, the
 * inline fallback and dispose.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { createRecipeLibrary } from "../recipes/recipe_library.ts";
import { runRecipe } from "../recipes/run_recipe.ts";
import { singleRecipe, stepRecipe, TEST_GENERATORS } from "../recipes/test_recipes.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import type { GenerationJob, GenerationResult } from "./generation_job.ts";
import { createGenerationPool, defaultGenerationPoolSize } from "./generation_pool.ts";
import { generationPoolQueue } from "../procgen_plugin.ts";

const generators = createGeneratorRegistry([...SHIPPED_GENERATORS, ...TEST_GENERATORS]);
const library = createRecipeLibrary([
  singleRecipe("block.tall", "testBlock", { params: { height: [3, 5] } }),
  stepRecipe("village.test", [{
    id: "trees",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { minDistance: 4 },
    input: { points: null, avoid: [] },
    place: [{ recipe: "block.tall", weight: 1, variants: 3, variation: {} }],
  }]),
]);
const WORKER_IDS = generators.list().map((entry) => `${entry.name}@${entry.version}`);

let workersCreated = 0;
function createTestWorker(): Worker {
  workersCreated++;
  return new Worker(new URL("./test_worker.ts", import.meta.url), { type: "module" });
}

function workerPool(size = 1, workerGenerators: readonly string[] = WORKER_IDS) {
  return createGenerationPool({
    size,
    generators,
    createWorker: createTestWorker,
    workerGenerators,
  });
}

function recipeJob(seed: number): GenerationJob {
  return {
    kind: "recipe",
    recipe: "village.test",
    seed,
    overrides: {},
    input: { size: { x: 20, y: 20 }, avoid: [] },
    recipes: library.closure("village.test"),
  };
}

function slowJob(spins: number, seed = 1): GenerationJob {
  return { kind: "generator", generator: "testSlow", seed, params: { spins } };
}

Deno.test("worker and inline results of a recipe job are identical to runRecipe", async () => {
  const inline = createGenerationPool({ size: 0, generators });
  const workers = workerPool(2);
  try {
    const expected = runRecipe({ library, generators }, "village.test", {
      seed: 8,
      input: { size: { x: 20, y: 20 }, avoid: [] },
    });
    const fromInline = await inline.run(recipeJob(8));
    const fromWorker = await workers.run(recipeJob(8));
    assertEquals(fromInline, { kind: "recipe", output: expected });
    assertEquals(fromWorker, fromInline);
    const output = (fromWorker as Extract<GenerationResult, { kind: "recipe" }>).output;
    assert(output.batches[0].transforms instanceof Float32Array, "typed arrays arrive as such");
  } finally {
    inline.dispose();
    workers.dispose();
  }
});

Deno.test("workers start lazily; the default size follows hardwareConcurrency", async () => {
  const before = workersCreated;
  const pool = workerPool(2);
  try {
    assertEquals(workersCreated, before);
    assertEquals(pool.size, 2);
    await Promise.all([pool.run(slowJob(10)), pool.run(slowJob(10)), pool.run(slowJob(10))]);
    assertEquals(workersCreated - before, 2);
    assertEquals(pool.pending, 0);
  } finally {
    pool.dispose();
  }
  const size = defaultGenerationPoolSize();
  assert(size >= 1 && size <= 4);
});

Deno.test("higher priority first, FIFO within a priority", async () => {
  const pool = createGenerationPool({ size: 0, generators });
  const order: number[] = [];
  const run = (seed: number, priority: number) =>
    pool.run(slowJob(1, seed), { priority }).then(() => order.push(seed));
  await Promise.all([run(1, 0), run(2, 0), run(3, 5), run(4, 5), run(5, -1)]);
  // Job 1 starts at once (inline runs one at a time); the rest follow by priority.
  assertEquals(order, [1, 3, 4, 2, 5]);
  pool.dispose();
});

Deno.test("completed counts settled jobs; the generation-pool queue reads the pool (M24 §3.4)", async () => {
  const pool = createGenerationPool({ size: 0, generators });
  const handle = { get: () => pool, started: true };
  const queue = generationPoolQueue(handle);
  assertEquals(queue.name, "generation-pool");
  const controller = new AbortController();
  const jobs = [pool.run(slowJob(1, 1)), pool.run(slowJob(1, 2), { signal: controller.signal })];
  assertEquals([queue.pending(), queue.completed()], [2, 0]);
  controller.abort();
  await Promise.allSettled(jobs);
  await queue.whenIdle();
  assertEquals([queue.pending(), queue.completed(), pool.completed], [0, 2, 2]);
  const notStarted = generationPoolQueue({
    get: () => {
      throw new Error("reading the queue must not start the pool");
    },
    started: false,
  });
  assertEquals([notStarted.pending(), notStarted.completed()], [0, 0]);
  await notStarted.whenIdle();
  pool.dispose();
});

Deno.test("an AbortSignal cancels a queued job; an aborted signal rejects at once", async () => {
  const pool = workerPool(1);
  try {
    const busy = pool.run(slowJob(2e7));
    const controller = new AbortController();
    const queued = pool.run(slowJob(1), { signal: controller.signal });
    assertEquals(pool.pending, 2);
    controller.abort();
    await assertRejects(() => queued, DOMException, "cancelled");
    await assertRejects(() => pool.run(slowJob(1), { signal: AbortSignal.abort() }), DOMException);
    await busy;
    await pool.whenIdle();
    assertEquals(pool.pending, 0);
  } finally {
    pool.dispose();
  }
});

Deno.test("cancelGroup drops a running job's result; the worker keeps serving", async () => {
  const before = workersCreated;
  const pool = workerPool(1);
  try {
    const running = pool.run(slowJob(2e7), { group: "entity:7" });
    const queued = pool.run(slowJob(5), { group: "entity:7" });
    const other = pool.run(slowJob(5, 99), { group: "entity:8" });
    pool.cancelGroup("entity:7");
    await assertRejects(() => running, DOMException);
    await assertRejects(() => queued, DOMException);
    const result = await other;
    assertEquals((result as { output: { seed: number } }).output.seed, 99);
    await pool.whenIdle();
    assertEquals(workersCreated - before, 1);
  } finally {
    pool.dispose();
  }
});

Deno.test("a Generator error in a worker rejects with TAE7911 carrying the cause", async () => {
  const pool = workerPool(1);
  try {
    const error = await assertRejects(() =>
      pool.run({ kind: "generator", generator: "testFail", seed: 3, params: {} })
    );
    assert(isToyArtError(error, "TAE7911"));
    assert(error.message.includes("boom") && error.message.includes("generator testFail"));
    const unknown = await assertRejects(() =>
      pool.run({ kind: "generator", generator: "testBlock", seed: 3, params: { size: 99 } })
    );
    assert(isToyArtError(unknown, "TAE7911"));
    assert(unknown.message.includes("TAE7902"), unknown.message);
  } finally {
    pool.dispose();
  }
});

Deno.test("jobs needing a Generator the worker lacks run inline", async () => {
  const before = workersCreated;
  const pool = workerPool(1, ["decorScatter@1"]);
  const logs = captureLogs();
  try {
    const job: GenerationJob = { kind: "generator", generator: "testSlow", seed: 4, params: {} };
    const result = await pool.run(job);
    assertEquals((result as { output: { seed: number } }).output.seed, 4);
    await pool.run(job);
    assertEquals(workersCreated, before);
    const warnings = logs.records.filter((record) => record.level === "warn");
    assertEquals(warnings.length, 1, "the warning is logged once per pool");
    assert(warnings[0].message.includes("TAE7911"), warnings[0].message);
  } finally {
    logs.dispose();
    pool.dispose();
  }
});

Deno.test("dispose rejects pending jobs with AbortError; later run() fails with TAE7911", async () => {
  const pool = workerPool(1);
  const running = pool.run(slowJob(2e7));
  const queued = pool.run(slowJob(1));
  pool.dispose();
  await assertRejects(() => running, DOMException);
  await assertRejects(() => queued, DOMException);
  const error = await assertRejects(() => pool.run(slowJob(1)));
  assert(isToyArtError(error, "TAE7911"));
  await pool.whenIdle();
  const inline = createGenerationPool({ size: 0, generators });
  const pending = inline.run(slowJob(1));
  inline.dispose();
  await assertRejects(() => pending, DOMException);
});

Deno.test("a job that is not structured-cloneable rejects with TAE7911; the slot stays usable", async () => {
  const pool = workerPool(1);
  try {
    const uncloneable: GenerationJob = {
      kind: "generator",
      generator: "testSlow",
      seed: 2,
      params: {},
      input: () => 1,
    };
    const error = await assertRejects(() => pool.run(uncloneable));
    assert(isToyArtError(error, "TAE7911"), String(error));
    assert(error.message.includes("structured-cloneable"), error.message);
    assertEquals(pool.pending, 0);
    await pool.whenIdle();
    const next = await pool.run(slowJob(1, 5));
    assertEquals((next as { output: { seed: number } }).output.seed, 5);
    assertEquals(pool.pending, 0);
  } finally {
    pool.dispose();
  }
});

Deno.test("a worker that crashes is replaced; its job rejects with TAE7911", async () => {
  let created = 0;
  const pool = createGenerationPool({
    size: 1,
    generators,
    createWorker: () => {
      created++;
      return new Worker(new URL("./test_broken_worker.ts", import.meta.url), { type: "module" });
    },
    workerGenerators: WORKER_IDS,
  });
  try {
    const first = await assertRejects(() => pool.run(slowJob(1)));
    assert(isToyArtError(first, "TAE7911"), String(first));
    assertEquals(pool.pending, 0);
    const second = await assertRejects(() => pool.run(slowJob(1)));
    assert(isToyArtError(second, "TAE7911"), String(second));
    assertEquals(created, 2, "a replacement worker serves the next job");
    await pool.whenIdle();
    assertEquals(pool.pending, 0);
  } finally {
    pool.dispose();
  }
});

/** A scripted stand-in for a module worker: the test answers and crashes it by hand. */
class ScriptedWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly posted: { id: number; job: GenerationJob }[] = [];
  readonly transfers: Transferable[][] = [];
  terminated = false;
  postMessage(message: { id: number; job: GenerationJob }, transfer: Transferable[] = []): void {
    this.posted.push(message);
    this.transfers.push(transfer);
  }
  terminate(): void {
    this.terminated = true;
  }
  answer(index: number): void {
    const { id, job } = this.posted[index];
    const result = { kind: "generator", output: { seed: (job as { seed: number }).seed } };
    this.onmessage!(new MessageEvent("message", { data: { id, result } }));
  }
  crash(message: string): void {
    this.onerror!(new ErrorEvent("error", { message, cancelable: true }));
  }
}

Deno.test("a crashed worker's late result and second error event change nothing", async () => {
  const workers: ScriptedWorker[] = [];
  const pool = createGenerationPool({
    size: 1,
    generators,
    createWorker: () => {
      const worker = new ScriptedWorker();
      workers.push(worker);
      return worker as unknown as Worker;
    },
    workerGenerators: WORKER_IDS,
  });
  const crashed = pool.run(slowJob(1, 1));
  workers[0].crash("boom");
  const error = await assertRejects(() => crashed);
  assert(isToyArtError(error, "TAE7911") && error.message.includes("boom"), String(error));
  workers[0].answer(0); // a result the crashed worker had already posted
  assertEquals(pool.pending, 0, "the job is not finished twice");

  const next = pool.run(slowJob(1, 2));
  assertEquals(workers.length, 2, "a replacement worker takes the next job");
  workers[0].crash("again"); // a second error event of the worker already replaced
  workers[1].answer(0);
  assertEquals(((await next) as { output: { seed: number } }).output.seed, 2);
  await pool.whenIdle();
  assertEquals(pool.pending, 0);
  pool.dispose();
  assert(workers[1].terminated, "the healthy replacement is still in the pool and disposed");
});

Deno.test("transfer: true moves the job's buffers to the worker; the default copies", async () => {
  const workers: ScriptedWorker[] = [];
  const pool = createGenerationPool({
    size: 1,
    generators,
    createWorker: () => {
      const worker = new ScriptedWorker();
      workers.push(worker);
      return worker as unknown as Worker;
    },
    workerGenerators: WORKER_IDS,
  });
  const heights = new Float32Array(4);
  const job = (seed: number): GenerationJob => ({
    kind: "generator",
    generator: "testSlow",
    seed,
    params: { spins: 1 },
    input: { heights },
  });
  const copied = pool.run(job(1));
  workers[0].answer(0);
  await copied;
  assertEquals(workers[0].transfers[0], []);
  const moved = pool.run(job(2), { transfer: true });
  workers[0].answer(1);
  await moved;
  assertEquals(workers[0].transfers[1], [heights.buffer]);
  pool.dispose();
});

Deno.test("TAE7916: the pool size is an integer in 0..4", () => {
  for (const size of [-1, 1.5, Number.NaN, 5, Infinity]) {
    let thrown: unknown;
    try {
      createGenerationPool({ size, generators });
    } catch (error) {
      thrown = error;
    }
    assert(isToyArtError(thrown, "TAE7916"), `size ${size}: ${thrown}`);
    assert(thrown.message.includes(String(size)), thrown.message);
  }
  for (const size of [0, 1, 4]) createGenerationPool({ size, generators }).dispose();
});

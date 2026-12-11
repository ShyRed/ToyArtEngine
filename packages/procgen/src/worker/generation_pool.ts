/**
 * The Generation Pool (PROC-04, PERF-07; M11 contract §7, ADR 0079): module Web Workers started
 * lazily, a priority FIFO queue, cancellation by AbortSignal or group, and an inline fallback for
 * size 0 and for jobs whose Generators the worker entry lacks. Since M21 (§11.3, PERF-14) a run
 * with `cache: true` asks the pool's Generation Cache first (`job_cache.ts`): a hit answers the
 * job without a worker, and a result computed for such a run is stored.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import type { GenerationCache } from "../cache/generation_cache.ts";
import type { GeneratorRegistry } from "../generator_registry.ts";
import { procgenErrors } from "../procgen_errors.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import { createDefaultGenerationWorker } from "./default_worker_factory.ts";
import type { GenerationJob, GenerationResult } from "./generation_job.ts";
import type { GenerationResponse } from "./generation_worker.ts";
import { describeJob, runGenerationJob, seedOfJob } from "./inline_runner.ts";
import {
  checkGenerationPoolSize,
  generationPoolSize,
  MAX_GENERATION_WORKERS,
} from "./generation_pool_size.ts";
import { generatorsOfJob } from "./job_generators.ts";
import { decodeJobResult, encodeJobResult, jobCacheKey } from "./job_cache.ts";
import { collectTransferables } from "./transferables.ts";

export { MAX_GENERATION_WORKERS };

/** Options of {@link createGenerationPool}. */
export interface GenerationPoolOptions {
  /**
   * Workers, an integer in 0..4 (anything else: TAE7916). Default
   * {@link defaultGenerationPoolSize}; 0 = run inline (tests, headless).
   */
  readonly size?: number;
  /** Creates one worker. Default: the engine's default worker entry (shipped Generators). */
  readonly createWorker?: () => Worker;
  /**
   * Generators the worker entry has (by name@version); jobs needing others run inline. Default:
   * the shipped Generators with the default worker, every registered Generator with `createWorker`.
   */
  readonly workerGenerators?: readonly string[];
  /** For inline runs and to resolve recipe jobs. */
  readonly generators: GeneratorRegistry;
  /**
   * Clock of inline job timing and of worker replies without their own `ms`, in ms. Default
   * `performance.now`.
   */
  readonly now?: () => number;
  /**
   * Since M21 (§11.3): where runs with `cache: true` look their results up and store them
   * (namespace `job`); the session Generation Cache, whose `enabled` false skips the lookup.
   * Without it nothing is cached.
   */
  readonly cache?: GenerationCache & { readonly enabled?: boolean };
}

/** Per-job generation time of a pool (M13 §8.6): worker time, or inline time. */
export interface GenerationJobTiming {
  /** Milliseconds of the last finished job (0 before the first). */
  readonly last: number;
  /** Largest job time since start (or the last {@link GenerationPool.resetJobMs}). */
  readonly max: number;
  /** Jobs timed (finished in a worker or inline, failed ones included; cancelled ones not). */
  readonly jobs: number;
}

/** Options of one {@link GenerationPool.run}. */
export interface GenerationRunOptions {
  readonly signal?: AbortSignal;
  /** Cancelled together by cancelGroup ("entity:<uid>", later a Chunk). */
  readonly group?: string;
  /** Higher runs first; FIFO within a priority. Default 0. */
  readonly priority?: number;
  /**
   * Moves the job's typed-array buffers to the worker instead of copying them (M12 §12.4): the
   * caller's arrays are detached afterwards, so pass only arrays made for this job. Default false.
   */
  readonly transfer?: boolean;
  /**
   * Called once with the job's worker time (or inline time) in ms when it finishes, failed jobs
   * included, cancelled ones not (M13 §8.6). `warm` is false for the first job of its Recipe or
   * Generator (`merge` for merges) on its worker (or inline): that one pays the JIT and the lazily
   * built tables, so `warmMaxMs` leaves it out.
   */
  readonly onTimed?: (ms: number, warm: boolean) => void;
  /**
   * Since M21 (§11.3): answer the job from the pool's Generation Cache when it holds the result,
   * and store the result otherwise. Only jobs whose Generators all ship with the engine are cached
   * (`job_cache.ts`). A cached answer runs no job: it is not timed and `onTimed` is not called.
   * Default false. The lookup counts as pending.
   */
  readonly cache?: boolean;
}

/** The pool of generation workers. */
export interface GenerationPool {
  /**
   * Queues a job (FIFO within priority; higher priority first, default 0). Rejects with an
   * AbortError DOMException when the signal aborts or the group is cancelled before the result is
   * delivered; a worker error rejects with TAE7911 carrying the Generator, seed and cause.
   */
  run(job: GenerationJob, options?: GenerationRunOptions): Promise<GenerationResult>;
  /** Cancels every queued or running job of the group; workers are never terminated for it. */
  cancelGroup(group: string): void;
  /** Jobs queued plus running (and cache lookups in flight). */
  readonly pending: number;
  /**
   * Since M24 (§3.4): jobs settled since the pool was created (answered, failed or cancelled), the
   * `generation-pool` Work Queue's `completed()`. Never decreases.
   */
  readonly completed: number;
  readonly size: number;
  /** Resolves when nothing is pending. */
  whenIdle(): Promise<void>;
  /** Per-job worker time of the jobs run so far (M13 §8.6); a live view. */
  readonly jobMs: Readonly<GenerationJobTiming>;
  /** Restarts {@link jobMs} (`max` and `jobs` back to 0). */
  resetJobMs(): void;
  /** Terminates the workers; pending jobs reject with AbortError; later run() fails TAE7911. */
  dispose(): void;
}

interface Entry {
  readonly id: number;
  readonly job: GenerationJob;
  readonly priority: number;
  readonly group: string | undefined;
  readonly inline: boolean;
  readonly transfer: boolean;
  readonly onTimed: ((ms: number, warm: boolean) => void) | undefined;
  readonly resolve: (result: GenerationResult) => void;
  readonly reject: (error: unknown) => void;
  settled: boolean;
  detach: () => void;
  /** The Generation Cache key its result is stored under, or null (not cached). */
  cacheKey: string | null;
}

interface Slot {
  readonly worker: Worker;
  running: Entry | null;
  /** When the running job was posted (main-thread clock), for replies without `ms`. */
  startedAt: number;
  /** Job keys ({@link timingKeyOf}) this worker has run: a later job of the same key is warm. */
  readonly ran: Set<string>;
}

/** The key whose first job on a worker is cold: the Recipe, the Generator, or `merge`. */
function timingKeyOf(job: GenerationJob): string {
  if (job.kind === "recipe") return `recipe:${job.recipe}`;
  if (job.kind === "generator") return `generator:${job.generator}`;
  return "merge";
}

const log = getLogger("procgen");

/**
 * The default worker count without a Capability Report (headless use): `generationPoolSize` of
 * `navigator.hardwareConcurrency` with no device memory (M23 §9.2). Browser Games get theirs from
 * the Capability Report through the engine.
 */
export function defaultGenerationPoolSize(): number {
  const cores = (globalThis.navigator as { hardwareConcurrency?: number } | undefined)
    ?.hardwareConcurrency ?? 0;
  return generationPoolSize({ hardwareConcurrency: cores, deviceMemoryGb: null });
}

function abortError(): DOMException {
  return new DOMException("The generation job was cancelled.", "AbortError");
}

/** A pool; workers start on the first job that needs one. A size outside 0..4: TAE7916. */
export function createGenerationPool(options: GenerationPoolOptions): GenerationPool {
  checkGenerationPoolSize(options.size, "createGenerationPool({ size })");
  const size = options.size ?? defaultGenerationPoolSize();
  const createWorker = options.createWorker ?? createDefaultGenerationWorker;
  const workerGenerators = new Set(
    options.workerGenerators ??
      (options.createWorker === undefined
        ? SHIPPED_GENERATORS.map((generator) => generator.id)
        : options.generators.list().map((entry) => `${entry.name}@${entry.version}`)),
  );
  const queue: Entry[] = [];
  /** Entries whose Generation Cache lookup runs (not queued yet). */
  const lookingUp = new Set<Entry>();
  const cache = options.cache;
  const cacheable = new Set(SHIPPED_GENERATORS.map((generator) => generator.id));
  const slots: Slot[] = [];
  const idleWaiters: (() => void)[] = [];
  let nextId = 1;
  let running = 0;
  let completed = 0;
  let inlineEntry: Entry | null = null;
  let inlineTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let warnedInline = false;
  const now = options.now ?? (() => performance.now());
  const timing = { last: 0, max: 0, jobs: 0 };

  /** Job keys run inline (the inline runner counts as one worker for warmth). */
  const inlineRan = new Set<string>();

  function record(entry: Entry, ran: Set<string>, ms: number): void {
    const value = Number.isFinite(ms) && ms > 0 ? ms : 0;
    timing.last = value;
    if (value > timing.max) timing.max = value;
    timing.jobs++;
    const key = timingKeyOf(entry.job);
    const warm = ran.has(key);
    ran.add(key);
    entry.onTimed?.(value, warm);
  }

  const pendingCount = () => queue.length + running + lookingUp.size;

  function settle(entry: Entry): boolean {
    if (entry.settled) return false;
    entry.settled = true;
    completed++;
    entry.detach();
    return true;
  }

  function notifyIdle(): void {
    if (pendingCount() > 0) return;
    for (const waiter of idleWaiters.splice(0)) waiter();
  }

  function cancel(entry: Entry): void {
    const index = queue.indexOf(entry);
    if (index >= 0) queue.splice(index, 1);
    lookingUp.delete(entry); // its lookup ends unanswered
    if (settle(entry)) entry.reject(abortError());
    notifyIdle();
  }

  function needsInline(job: GenerationJob): boolean {
    if (size === 0) return true;
    const missing = generatorsOfJob(job, options.generators).filter((id) =>
      !workerGenerators.has(id)
    );
    if (missing.length === 0) return false;
    if (!warnedInline) {
      warnedInline = true;
      const error = procgenErrors.generationFailed({
        job: describeJob(job),
        seed: seedOfJob(job),
        reason: `the worker entry lacks ${missing.join(", ")}; such jobs run inline ` +
          "(pass createGame({ generationWorker }) with serveGenerationWorker({ generators }))",
      });
      log.warn(error);
    }
    return true;
  }

  function finish(entry: Entry, outcome: { result?: GenerationResult; error?: unknown }): void {
    running--;
    if (outcome.result !== undefined && entry.cacheKey !== null) {
      store(entry.cacheKey, outcome.result);
    }
    if (settle(entry)) {
      if (outcome.error === undefined) entry.resolve(outcome.result!);
      else entry.reject(outcome.error);
    }
    pump();
    notifyIdle();
  }

  function failure(entry: Entry, code: string, message: string, cause?: unknown) {
    return procgenErrors.generationFailed({
      job: describeJob(entry.job),
      seed: seedOfJob(entry.job),
      reason: code === "" ? message : `${code}: ${message}`,
      ...(cause === undefined ? {} : { cause }),
    } as never);
  }

  /** Stores a computed result (encoded now, before its consumer may change it). */
  function store(key: string, result: GenerationResult): void {
    const bytes = encodeJobResult(result);
    if (bytes !== null) cache?.put("job", key, bytes).catch(() => {});
  }

  function enqueue(entry: Entry): void {
    let at = queue.length;
    while (at > 0 && queue[at - 1].priority < entry.priority) at--;
    queue.splice(at, 0, entry);
    pump();
  }

  /** Answers `entry` from the Generation Cache, or queues it (remembering its key to store). */
  async function lookUp(entry: Entry): Promise<void> {
    let key: string | null = null;
    try {
      key = await jobCacheKey(entry.job, options.generators, cacheable);
      const bytes = key === null ? null : await cache!.get("job", key);
      const result = bytes === null ? null : decodeJobResult(bytes, entry.job);
      if (result !== null) {
        lookingUp.delete(entry);
        if (settle(entry)) entry.resolve(result);
        notifyIdle();
        return;
      }
    } catch {
      // No Web Crypto (an insecure context) or a failing store: the job just runs.
    }
    lookingUp.delete(entry);
    if (entry.settled || disposed) {
      notifyIdle();
      return;
    }
    entry.cacheKey = key;
    enqueue(entry);
  }

  function startInline(entry: Entry): void {
    inlineEntry = entry;
    running++;
    inlineTimer = setTimeout(() => {
      inlineEntry = null;
      inlineTimer = undefined;
      if (entry.settled) {
        running--;
        pump();
        notifyIdle();
        return;
      }
      const start = now();
      try {
        const result = runGenerationJob(entry.job, options.generators);
        record(entry, inlineRan, now() - start);
        finish(entry, { result });
      } catch (error) {
        record(entry, inlineRan, now() - start);
        const code = (error as { code?: string }).code ?? "";
        finish(entry, { error: failure(entry, code, (error as Error).message ?? "", error) });
      }
    }, 0);
  }

  function workerSlot(): Slot | null {
    const idle = slots.find((slot) => slot.running === null);
    if (idle !== undefined) return idle;
    if (slots.length >= size) return null;
    const slot: Slot = { worker: createWorker(), running: null, startedAt: 0, ran: new Set() };
    slot.worker.onmessage = (event: MessageEvent<GenerationResponse>) => {
      const entry = slot.running;
      if (entry === null || entry.id !== event.data.id) return;
      slot.running = null;
      const data = event.data;
      record(entry, slot.ran, typeof data.ms === "number" ? data.ms : now() - slot.startedAt);
      if ("result" in data) finish(entry, { result: data.result });
      else finish(entry, { error: failure(entry, data.error.code, data.error.message) });
    };
    slot.worker.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      // Crashed: terminate and forget the worker (pump starts a replacement on demand). Clearing
      // `running` keeps a result the worker had already posted from settling the job twice.
      const entry = slot.running;
      slot.running = null;
      const index = slots.indexOf(slot);
      if (index < 0) return; // a later error event of a worker already replaced
      slots.splice(index, 1);
      slot.worker.terminate();
      if (entry !== null) {
        finish(entry, { error: failure(entry, "", event.message || "the worker failed") });
      } else {
        pump();
      }
    };
    slots.push(slot);
    return slot;
  }

  function pump(): void {
    if (disposed) return;
    for (let i = 0; i < queue.length;) {
      const entry = queue[i];
      if (entry.inline) {
        if (inlineEntry !== null) {
          i++;
          continue;
        }
        queue.splice(i, 1);
        startInline(entry);
        continue;
      }
      const slot = workerSlot();
      if (slot === null) {
        i++;
        continue;
      }
      queue.splice(i, 1);
      slot.running = entry;
      slot.startedAt = now();
      running++;
      try {
        const transfer = entry.transfer ? collectTransferables(entry.job) : [];
        slot.worker.postMessage({ id: entry.id, job: entry.job }, transfer);
      } catch (error) {
        // Settled here rather than through finish(), so pump does not recurse while it iterates.
        slot.running = null;
        running--;
        if (settle(entry)) {
          entry.reject(failure(
            entry,
            "",
            `the job is not structured-cloneable: ${(error as Error).message}`,
            error,
          ));
        }
        notifyIdle();
      }
    }
  }

  return {
    run(job, runOptions = {}) {
      if (disposed) {
        return Promise.reject(procgenErrors.generationFailed({
          job: describeJob(job),
          seed: seedOfJob(job),
          reason: "the Generation Pool is disposed",
        }));
      }
      const signal = runOptions.signal;
      if (signal?.aborted) return Promise.reject(abortError());
      return new Promise<GenerationResult>((resolve, reject) => {
        const entry: Entry = {
          id: nextId++,
          job,
          priority: runOptions.priority ?? 0,
          group: runOptions.group,
          inline: needsInline(job),
          transfer: runOptions.transfer ?? false,
          onTimed: runOptions.onTimed,
          resolve,
          reject,
          settled: false,
          detach: () => {},
          cacheKey: null,
        };
        if (signal !== undefined) {
          const onAbort = () => cancel(entry);
          signal.addEventListener("abort", onAbort, { once: true });
          entry.detach = () => signal.removeEventListener("abort", onAbort);
        }
        if (runOptions.cache === true && cache !== undefined && cache.enabled !== false) {
          lookingUp.add(entry);
          void lookUp(entry);
        } else {
          enqueue(entry);
        }
      });
    },
    cancelGroup(group) {
      const affected = [...queue, ...lookingUp, inlineEntry, ...slots.map((slot) => slot.running)]
        .filter((entry): entry is Entry => entry !== null && entry.group === group);
      for (const entry of affected) cancel(entry);
    },
    get pending() {
      return pendingCount();
    },
    get completed() {
      return completed;
    },
    size,
    jobMs: timing,
    resetJobMs() {
      timing.last = 0;
      timing.max = 0;
      timing.jobs = 0;
    },
    whenIdle() {
      if (pendingCount() === 0) return Promise.resolve();
      return new Promise<void>((resolve) => idleWaiters.push(resolve));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const slot of slots) slot.worker.terminate();
      clearTimeout(inlineTimer);
      const entries = [
        ...queue,
        ...lookingUp,
        inlineEntry,
        ...slots.map((slot) => slot.running),
      ];
      lookingUp.clear();
      inlineEntry = null;
      slots.length = 0;
      queue.length = 0;
      running = 0;
      for (const entry of entries) {
        if (entry !== null && settle(entry)) entry.reject(abortError());
      }
      for (const waiter of idleWaiters.splice(0)) waiter();
    },
  };
}

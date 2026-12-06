/**
 * The PERF-05 allocation gate procedure (§14.3), shared by every `*_alloc_test.ts`.
 *
 * The gate measures the JS object heap only. `Deno.memoryUsage().heapUsed` also counts V8's
 * compiler output (machine code and its metadata in the code and trusted spaces), and V8 tiers hot
 * functions up (Maglev, then TurboFan) at moments that depend on the platform: on Linux CI a late
 * tier-up added ~24 KB to a window that measured ~3 KB of objects. Summing the object spaces from
 * `node:v8`'s `getHeapSpaceStatistics()` leaves compiler output out, so warm-ups need no hand-tuning
 * per platform.
 *
 * V8 also compiles in the background, so on a busy machine (a 2-core CI runner) the warm-up can end
 * while hot functions still wait for their optimized code. The window then runs them in a lower
 * tier that boxes doubles and measures up to hundreds of KB that the optimized code never
 * allocates. So a window over the limit is not the verdict yet: the gate pauses
 * {@linkcode RECOMPILE_PAUSE_MS} (the compiler thread finishes), warms up again (V8 installs the
 * finished code) and measures a new window, up to `attempts` windows in all. Code fails only when
 * every conclusive window is over the limit: real allocation in the steady state lands in every
 * window, a late tier-up does not. Reproduced on `input_alloc_test.ts` with
 * `--v8-flags=--concurrent-recompilation-delay=50` (or `100`): a single window failed every run
 * (the CI flake, 8.7 to 376 KB), this procedure passed every run. Turning background compilation
 * off (`--no-concurrent-recompilation`) is no fix: other gates then fail on every run.
 *
 * Before each window the heap is settled: `gc()`, one turn of the event loop, `gc()` again. Without
 * the turn, V8 finishes pending heap work inside the first window, and `heapUsed` jumps by hundreds
 * of KB in either direction. Even settled, an object space can shrink during a window (old-space
 * accounting catching up), which would hide real allocation in the sum; so each object space is
 * compared on its own, and a window in which any of them shrank proves nothing: it is measured
 * again (up to `attempts` times) and never counts as a pass. The bytes a heap snapshot itself
 * allocates (about 4 KB) are measured right before the window, as the smallest of a few
 * back-to-back pairs, and subtracted. A window that ends more than {@linkcode CALIBRATION_NOISE_BYTES}
 * below zero was disturbed by something other than the code under test and is measured again too.
 *
 * Needs `--v8-flags=--expose-gc,--min-semi-space-size=64`: `gc()` must exist, and a 64 MB young
 * generation keeps a scavenge out of a measured window. `deno task test:alloc` adds
 * `--no-concurrent-recompilation`: V8 then optimizes a hot function synchronously, so the warm-up
 * reliably ends in fully optimized code. With background compilation a slow machine (CI) can still
 * run mid-tier code in the measured windows, and that code boxes fractional numbers passed as call
 * arguments, which fails gates by chance. It also adds `--no-concurrent-sweeping`: a background
 * sweeper can still be freeing old-space pages after `gc()` returns, and until it finishes those
 * pages count as used, so the retained-growth check read up to 240 KB of garbage as growth (the
 * M15 music gates failed 2 runs in 10 that way, and 0 in 10 with the flag).
 *
 * @module
 */

import { getHeapSpaceStatistics } from "node:v8";

/** Options for {@linkcode assertNoAllocation}. */
export interface AllocationGateOptions {
  /** Names the scenario in failure messages, for example `"step(1) with 1,000 tweens"`. */
  readonly label: string;
  /** One run of the code under test, for example `() => simulation.step(1)`. */
  readonly iteration: () => void;
  /**
   * Runs before the first measurement, so the code under test reaches its steady state (caches
   * filled, buffers grown). At least the §14.3 minimum of 200.
   */
  readonly warmUp: number;
  /** Runs in the measured window. Default 1,000 (§14.3). */
  readonly iterations?: number;
  /** The window passes when the object heap grew by less than this many bytes. Default 8 KiB. */
  readonly allocationLimitBytes?: number;
  /**
   * After the window and a settle, the object heap may exceed the window's baseline by less than
   * this many bytes: the "no heap growth" exit criterion. Default 64 KiB (§14.3).
   */
  readonly retainedLimitBytes?: number;
  /**
   * Windows measured at most: another one, after `warmUp` more runs, when a window is inconclusive
   * (came out negative) or over the limit. Default 3.
   */
  readonly attempts?: number;
}

/** What {@linkcode assertNoAllocation} measured, for logging or extra assertions. */
export interface AllocationGateResult {
  /** Object-heap growth over the deciding window, in bytes. */
  readonly allocatedBytes: number;
  /** Object-heap growth after the settle, relative to the window's baseline (may be negative). */
  readonly retainedBytes: number;
  /**
   * Net growth of windows that were measured again because something other than the code under
   * test disturbed them (`NaN` when the snapshot cost could not be calibrated). Usually empty.
   */
  readonly inconclusiveWindows: readonly number[];
  /**
   * Growth of earlier windows that were over the limit before a later window passed (code still
   * tiering up when they ran). Usually empty.
   */
  readonly overLimitWindows: readonly number[];
}

/** `gc` exists only with `--expose-gc`. */
const exposedGc = (globalThis as { gc?: () => void }).gc;

/** True when `gc()` is exposed; gate tests use `ignore: !canMeasureAllocation`. */
export const canMeasureAllocation: boolean = typeof exposedGc === "function";

/** The §14.3 minimum warm-up. */
const MIN_WARM_UP = 200;

/** Pause before measuring a window again, for background compilation (see the module doc). */
const RECOMPILE_PAUSE_MS = 500;

/** Back-to-back snapshot pairs measured to find what one snapshot allocates (the minimum wins). */
const CALIBRATION_PAIRS = 3;

/**
 * How far below zero a window may end and still count: the snapshot cost varies by a few hundred
 * bytes between calls. A window further below zero lost bytes to something else (inconclusive).
 */
const CALIBRATION_NOISE_BYTES = 2 * 1024;

/**
 * Run the §14.3 allocation gate: warm up, settle the heap, run one window of `iterations` runs and
 * require the object heap to grow by less than `allocationLimitBytes`; then settle again and
 * require retained growth below `retainedLimitBytes`.
 *
 * @throws {RangeError} When `warmUp` is below 200, or `iterations` or `attempts` below 1.
 * @throws {Error} When `gc()` is not exposed, when every conclusive window allocated at least the
 *   limit, when the heap grew by `retainedLimitBytes` or more after the passing window, or when
 *   every attempt was inconclusive.
 *
 * @example
 * ```ts
 * Deno.test({
 *   name: "step(1) does not allocate",
 *   ignore: !canMeasureAllocation,
 *   async fn() {
 *     const simulation = createSimulation({ plugins: [myPlugin] });
 *     await assertNoAllocation({
 *       label: "step(1)",
 *       warmUp: 1_000,
 *       iteration: () => simulation.step(1),
 *     });
 *     simulation.dispose();
 *   },
 * });
 * ```
 */
export async function assertNoAllocation(
  options: AllocationGateOptions,
): Promise<AllocationGateResult> {
  const collect = exposedGc;
  if (collect === undefined) {
    throw new Error(
      "assertNoAllocation needs gc(): run it with --v8-flags=--expose-gc,--min-semi-space-size=64 " +
        "(deno task test:alloc).",
    );
  }
  const {
    label,
    iteration,
    warmUp,
    iterations = 1_000,
    allocationLimitBytes = 8 * 1024,
    retainedLimitBytes = 64 * 1024,
    attempts = 3,
  } = options;
  if (!(warmUp >= MIN_WARM_UP)) {
    throw new RangeError(`${label}: warmUp is ${warmUp}; §14.3 asks for at least ${MIN_WARM_UP}.`);
  }
  if (!(iterations >= 1)) {
    throw new RangeError(`${label}: iterations is ${iterations}; use 1 or more.`);
  }
  if (!(attempts >= 1)) throw new RangeError(`${label}: attempts is ${attempts}; use 1 or more.`);

  for (let i = 0; i < warmUp; i++) iteration();

  const inconclusiveWindows: number[] = [];
  const overLimitWindows: number[] = [];
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) {
      // Before measuring again: wall-clock time for background compilation to finish, then a
      // warm-up, during which V8 installs the finished code.
      await new Promise((resolve) => setTimeout(resolve, RECOMPILE_PAUSE_MS));
      for (let i = 0; i < warmUp; i++) iteration();
    }
    await settleHeap(collect);
    // What one snapshot allocates: the baseline snapshot's own objects land inside the window.
    const snapshotBytes = measureSnapshotBytes();
    if (snapshotBytes === undefined) {
      inconclusiveWindows.push(Number.NaN);
      continue;
    }
    const baseline = objectSpaceSnapshot();
    for (let i = 0; i < iterations; i++) iteration();
    const end = objectSpaceSnapshot();
    const allocatedBytes = sum(end) - sum(baseline) - snapshotBytes;
    if (anySpaceShrank(baseline, end) || allocatedBytes < -CALIBRATION_NOISE_BYTES) {
      inconclusiveWindows.push(allocatedBytes);
      continue;
    }
    if (allocatedBytes >= allocationLimitBytes) {
      overLimitWindows.push(allocatedBytes);
      continue;
    }
    await settleHeap(collect);
    const retainedBytes = sum(objectSpaceSnapshot()) - sum(baseline);
    if (retainedBytes >= retainedLimitBytes) {
      throw new Error(
        `${label}: the heap grew by ${retainedBytes} bytes after gc() ` +
          `(limit ${retainedLimitBytes}).`,
      );
    }
    return { allocatedBytes, retainedBytes, inconclusiveWindows, overLimitWindows };
  }
  if (overLimitWindows.length > 0) {
    const windows = overLimitWindows.join(", ");
    throw new Error(
      `${label}: allocated ${windows} bytes of JS objects in ${iterations} runs (every ` +
        `conclusive window; limit ${allocationLimitBytes}; compiler output is not counted).`,
    );
  }
  throw new Error(
    `${label}: every window was inconclusive (a heap space shrank during it; net growth ` +
      `${inconclusiveWindows.join(", ")} bytes), so nothing was measured. Run it again; if it ` +
      `repeats, raise warmUp.`,
  );
}

/** `gc()`, one event-loop turn so V8 finishes pending heap work, then `gc()` again. */
async function settleHeap(collect: () => void): Promise<void> {
  collect();
  await new Promise((resolve) => setTimeout(resolve, 0));
  collect();
}

/**
 * Used bytes of each space that holds JS objects (not code, trusted or read-only), in the fixed
 * order `getHeapSpaceStatistics()` reports them.
 */
function objectSpaceSnapshot(): number[] {
  const used: number[] = [];
  for (const space of getHeapSpaceStatistics()) {
    if (!isCompilerOrReadOnlySpace(space.space_name)) used.push(space.space_used_size);
  }
  return used;
}

/**
 * Bytes one {@linkcode objectSpaceSnapshot} call allocates: the smallest growth over
 * {@linkcode CALIBRATION_PAIRS} back-to-back pairs (other heap activity only ever adds), or
 * undefined when a space shrank in every pair.
 */
function measureSnapshotBytes(): number | undefined {
  let smallest: number | undefined;
  for (let pair = 0; pair < CALIBRATION_PAIRS; pair++) {
    const before = objectSpaceSnapshot();
    const after = objectSpaceSnapshot();
    if (anySpaceShrank(before, after)) continue;
    const bytes = sum(after) - sum(before);
    if (smallest === undefined || bytes < smallest) smallest = bytes;
  }
  return smallest;
}

/** Total bytes of a snapshot. */
function sum(snapshot: readonly number[]): number {
  let bytes = 0;
  for (const used of snapshot) bytes += used;
  return bytes;
}

/** True when any space uses fewer bytes in `after` than in `before`. */
function anySpaceShrank(before: readonly number[], after: readonly number[]): boolean {
  for (let i = 0; i < before.length; i++) {
    if (after[i] < before[i]) return true;
  }
  return false;
}

/** Code, trusted and read-only spaces hold compiler output and builtins, not the program's objects. */
function isCompilerOrReadOnlySpace(name: string): boolean {
  return name.includes("code") || name.includes("trusted") || name.startsWith("read_only");
}

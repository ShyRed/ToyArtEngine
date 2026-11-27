/**
 * The PERF-05 allocation gate procedure (§14.3), shared by every `*_alloc_test.ts`.
 *
 * The gate measures the JS object heap only. `Deno.memoryUsage().heapUsed` also counts V8's
 * compiler output (machine code and its metadata in the code and trusted spaces), and V8 tiers hot
 * functions up (Maglev, then TurboFan) at moments that depend on the platform: on Linux CI a late
 * tier-up added ~24 KB to a window that measured ~3 KB of objects. Summing the object spaces from
 * `node:v8`'s `getHeapSpaceStatistics()` leaves compiler output out, so one measured window decides,
 * as §14.3 specifies, without hand-tuning warm-ups per platform.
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
 * Needs `--v8-flags=--expose-gc,--min-semi-space-size=64` (the `deno task test:alloc` flags): `gc()`
 * must exist, and a 64 MB young generation keeps a scavenge out of a measured window.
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
  /** How often to measure again when a window comes out negative (inconclusive). Default 3. */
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
}

/** `gc` exists only with `--expose-gc`. */
const exposedGc = (globalThis as { gc?: () => void }).gc;

/** True when `gc()` is exposed; gate tests use `ignore: !canMeasureAllocation`. */
export const canMeasureAllocation: boolean = typeof exposedGc === "function";

/** The §14.3 minimum warm-up. */
const MIN_WARM_UP = 200;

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
 * @throws {Error} When `gc()` is not exposed, when the window allocated at least the limit, when
 *   the heap grew by `retainedLimitBytes` or more, or when every attempt was inconclusive.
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
  for (let attempt = 0; attempt < attempts; attempt++) {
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
      throw new Error(
        `${label}: allocated ${allocatedBytes} bytes of JS objects in ${iterations} runs ` +
          `(limit ${allocationLimitBytes}; compiler output is not counted).`,
      );
    }
    await settleHeap(collect);
    const retainedBytes = sum(objectSpaceSnapshot()) - sum(baseline);
    if (retainedBytes >= retainedLimitBytes) {
      throw new Error(
        `${label}: the heap grew by ${retainedBytes} bytes after gc() ` +
          `(limit ${retainedLimitBytes}).`,
      );
    }
    return { allocatedBytes, retainedBytes, inconclusiveWindows };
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

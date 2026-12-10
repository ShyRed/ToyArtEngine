/**
 * Fake time for realtime tests: a monotonic `now`, a wall clock and the `RealtimeTimers` of
 * `createRealtimeClient`, moved only by `advance`. The fake Room server reads the same clock.
 *
 * Fake WebSockets deliver through microtasks; `settle()` and `advance()` let them run, so a test
 * reads like `await clock.advance(1000)` and then checks the state.
 *
 * Tests only; import it by relative path.
 *
 * @module
 */

import type { RealtimeTimers } from "../realtime/realtime_types.ts";
import { markNetTesting } from "./net_testing_marker.ts";

/** The wall clock of a new fake clock at monotonic 0 (a fixed Unix ms). */
export const FAKE_WALL_START_MS = 1_800_000_000_000;

/** A fake clock with its timers. */
export interface FakeRealtimeClock {
  /** Monotonic ms (starts at 0). */
  now(): number;
  /** Unix ms: `FAKE_WALL_START_MS + now() + wallSkewMs`. */
  wallClock(): number;
  /** Shifts only the wall clock (a client whose clock is off). */
  wallSkewMs: number;
  readonly timers: RealtimeTimers;
  /** Number of pending timers. */
  readonly pendingTimers: number;
  /** Delays of the pending timers, in the order they fire. */
  pendingDelays(): number[];
  /** Fires every timer due within `ms`, in order, letting microtasks run after each. */
  advance(ms: number): Promise<void>;
  /** Advances to the next pending timer and fires it; false when there is none. */
  next(): Promise<boolean>;
}

/**
 * Lets every pending microtask (and the fake sockets' deliveries, which are microtasks) run: a
 * macrotask starts only after the microtask queue is empty.
 */
export async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** {@link settle} under another name (the clock's default turn). */
const settleMacrotask = settle;

interface FakeTimer {
  readonly id: number;
  readonly due: number;
  readonly callback: () => void;
}

/** Options of {@link createFakeRealtimeClock}. */
export interface FakeRealtimeClockOptions {
  /**
   * How `advance()` and `next()` let pending work run; default {@link settle} (one `setTimeout(0)`
   * macrotask). `createTestRoom` passes a faster turn (a `setTimeout(0)` can take 15 ms on
   * Windows).
   */
  readonly settle?: () => Promise<void>;
}

/** Creates a fake clock at monotonic 0. */
export function createFakeRealtimeClock(options: FakeRealtimeClockOptions = {}): FakeRealtimeClock {
  const settle = options.settle ?? settleMacrotask;
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, FakeTimer>();

  const ordered = () => [...timers.values()].sort((a, b) => a.due - b.due || a.id - b.id);

  const fire = async (timer: FakeTimer) => {
    timers.delete(timer.id);
    now = Math.max(now, timer.due);
    timer.callback();
    await settle();
  };

  const clock: FakeRealtimeClock = {
    now: () => now,
    wallClock: () => FAKE_WALL_START_MS + now + clock.wallSkewMs,
    wallSkewMs: 0,
    timers: {
      setTimeout(callback, ms) {
        const id = nextId++;
        timers.set(id, { id, due: now + Math.max(0, ms), callback });
        return id;
      },
      clearTimeout(handle) {
        timers.delete(handle);
      },
    },
    get pendingTimers() {
      return timers.size;
    },
    pendingDelays: () => ordered().map((timer) => timer.due - now),
    async advance(ms) {
      const target = now + ms;
      await settle();
      for (;;) {
        const [first] = ordered();
        if (first === undefined || first.due > target) break;
        await fire(first);
      }
      now = target;
      await settle();
    },
    async next() {
      await settle();
      const [first] = ordered();
      if (first === undefined) return false;
      await fire(first);
      return true;
    },
  };
  return markNetTesting(clock);
}

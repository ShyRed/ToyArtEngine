/**
 * The live preview's throttle (M12 §14): at most one call per {@link CRITICAL_PREVIEW_INTERVAL_MS}
 * while a slider is dragged. The first value goes out at once; values that arrive within the
 * interval are folded into one trailing call with the latest of them (the server debounces 300 ms
 * on top).
 *
 * @module
 */

/** Shortest time between two preview calls (TUNED, M12 §14). */
export const CRITICAL_PREVIEW_INTERVAL_MS = 100;

/** The clock and timers the throttle uses (tests pass a manual clock). */
export interface ThrottleTimers {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** A throttled sender. */
export interface Throttle<T> {
  /** Sends `value` now, or with the trailing call when one was sent within the interval. */
  push(value: T): void;
  /** Drops a pending trailing call. */
  dispose(): void;
}

/** The browser clock and timers. */
export const BROWSER_TIMERS: ThrottleTimers = {
  now: () => performance.now(),
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as number),
};

/** A throttle calling `send` at most once per `intervalMs`. */
export function createThrottle<T>(
  send: (value: T) => void,
  timers: ThrottleTimers = BROWSER_TIMERS,
  intervalMs: number = CRITICAL_PREVIEW_INTERVAL_MS,
): Throttle<T> {
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let timer: unknown = null;
  let pending: { readonly value: T } | null = null;
  const fire = () => {
    timer = null;
    if (pending === null) return;
    const { value } = pending;
    pending = null;
    lastSentAt = timers.now();
    send(value);
  };
  return {
    push(value) {
      pending = { value };
      if (timer !== null) return;
      const wait = lastSentAt + intervalMs - timers.now();
      if (wait <= 0) fire();
      else timer = timers.setTimeout(fire, wait);
    },
    dispose() {
      if (timer !== null) timers.clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}

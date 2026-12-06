/**
 * Fake timers for music tests (M15 contract §4.4, §6.4): `setTimeout`/`setInterval` on the fake
 * context's performance clock ({@link FakeAudioContext.performanceNow}). Running them moves the
 * context clock to each timer's firing time, so beat timers and the scheduler interval see the
 * audio clock they would see in a browser. A blocked main thread (`blockedUntilMs`) delays every
 * due timer to its end.
 *
 * @module
 */

import { FAKE_PERFORMANCE_ORIGIN_MS, type FakeAudioContext } from "./fake_audio_context.ts";

/** One pending timer. */
interface PendingTimer {
  atMs: number;
  readonly callback: () => void;
  /** Repeat interval, ms (setInterval), else 0. */
  readonly everyMs: number;
}

/** The timer functions the music runtime takes (structurally `MusicTimers`). */
export interface FakeTimers {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
  setInterval(callback: () => void, everyMs: number): unknown;
  clearInterval(handle: unknown): void;
  /** Pending timers (tests may inspect or clear them). */
  readonly pending: Map<number, PendingTimer>;
  /** Due timers fire no earlier than this performance time, ms (a stalled main thread). */
  blockedUntilMs: number;
  /** Fires due timers in time order until the performance clock reaches `untilMs`. */
  runUntil(untilMs: number): void;
  /** {@link runUntil} the performance time at which the context clock reads `audioS`. */
  runUntilAudioTime(audioS: number): void;
}

/** Creates fake timers driven by `context`'s clock. */
export function createFakeTimers(context: FakeAudioContext): FakeTimers {
  let handles = 0;
  const pending = new Map<number, PendingTimer>();
  const add = (callback: () => void, delayMs: number, everyMs: number) => {
    pending.set(++handles, {
      atMs: context.performanceNow() + Math.max(0, delayMs),
      callback,
      everyMs,
    });
    return handles;
  };
  const remove = (handle: unknown) => void pending.delete(handle as number);
  const timers: FakeTimers = {
    setTimeout: (callback, delayMs) => add(callback, delayMs, 0),
    clearTimeout: remove,
    setInterval: (callback, everyMs) => add(callback, everyMs, Math.max(1, everyMs)),
    clearInterval: remove,
    pending,
    blockedUntilMs: 0,
    runUntil(untilMs: number) {
      for (;;) {
        let handle = -1;
        let next: PendingTimer | null = null;
        for (const [id, timer] of pending) {
          if (next === null || timer.atMs < next.atMs) {
            handle = id;
            next = timer;
          }
        }
        if (next === null) break;
        const fireMs = Math.max(next.atMs, timers.blockedUntilMs, context.performanceNow());
        if (fireMs > untilMs) break;
        if (next.everyMs > 0) next.atMs = fireMs + next.everyMs;
        else pending.delete(handle);
        context.setTime((fireMs - FAKE_PERFORMANCE_ORIGIN_MS) / 1000);
        next.callback();
      }
      if (context.performanceNow() < untilMs) {
        context.setTime((untilMs - FAKE_PERFORMANCE_ORIGIN_MS) / 1000);
      }
    },
    runUntilAudioTime(audioS: number) {
      timers.runUntil(FAKE_PERFORMANCE_ORIGIN_MS + audioS * 1000);
    },
  };
  return timers;
}

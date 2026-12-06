/**
 * The timers of the music runtime (M15 contract §4.4, §6.4): beat timers and the scheduler
 * interval. Injectable, so tests drive them with `createFakeTimers` from `@toyart/audio/testing`.
 *
 * @module
 */

import type { BeatTimers } from "./beat_dispatcher.ts";

/** Beat timers plus the scheduler interval. */
export interface MusicTimers extends BeatTimers {
  setInterval(callback: () => void, everyMs: number): unknown;
  clearInterval(handle: unknown): void;
}

/** A timeout armed from a fresh task: the message hop, then the timer. */
interface UnnestedTimeout {
  timer: ReturnType<typeof setTimeout> | null;
  cancelled: boolean;
}

/** The channel whose messages arm {@link unnestedTimeout}s, created on first use. */
let armChannel: MessageChannel | null = null;
const pendingArms: (() => void)[] = [];

/**
 * `setTimeout(callback, delayMs)` armed from a message task instead of the calling task. Browsers
 * clamp a timeout created inside a timer callback chain more than five deep to at least 4 ms
 * (the HTML timer nesting level); the beat dispatcher re-arms from its own timer for every beat,
 * so plain timers would deliver every beat about 4 ms late. A message task has nesting level 0.
 */
export function unnestedTimeout(callback: () => void, delayMs: number): UnnestedTimeout {
  const handle: UnnestedTimeout = { timer: null, cancelled: false };
  if (armChannel === null) {
    armChannel = new MessageChannel();
    armChannel.port1.onmessage = () => pendingArms.shift()?.();
  }
  pendingArms.push(() => {
    if (!handle.cancelled) handle.timer = setTimeout(callback, delayMs);
  });
  armChannel.port2.postMessage(null);
  return handle;
}

/** Cancels an {@link unnestedTimeout}, before or after its timer was armed. */
export function clearUnnestedTimeout(handle: unknown): void {
  const timeout = handle as UnnestedTimeout;
  timeout.cancelled = true;
  if (timeout.timer !== null) clearTimeout(timeout.timer);
}

/** The global timers; beat timeouts are armed unnested ({@link unnestedTimeout}). */
export const GLOBAL_MUSIC_TIMERS: MusicTimers = {
  setTimeout: unnestedTimeout,
  clearTimeout: clearUnnestedTimeout,
  setInterval: (callback, everyMs) => setInterval(callback, everyMs),
  clearInterval: (handle) => clearInterval(handle as number),
};

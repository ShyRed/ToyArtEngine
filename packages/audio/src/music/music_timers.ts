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

/** The global timers. */
export const GLOBAL_MUSIC_TIMERS: MusicTimers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle as number),
  setInterval: (callback, everyMs) => setInterval(callback, everyMs),
  clearInterval: (handle) => clearInterval(handle as number),
};

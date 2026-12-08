/**
 * The Flash Limiter (A11Y-09; M18 contract §13.7, ADR 0123): `renderer.flash()` asks it before a
 * Screen Flash shows. Onsets are counted in a sliding 1 s window of real time; a request that
 * would be the 4th onset in that window is refused. A request while a flash is still visible
 * extends that flash instead of starting a new onset (the overlay holds its current brightness,
 * `flash_overlay.ts`), so a held stream of flash calls never adds onsets.
 *
 * Pure and small: the eager `RendererFacade` owns one. The window keeps only the last
 * {@link FLASH_LIMIT_PER_SECOND} onset times (a ring), so a request allocates nothing.
 *
 * @module
 */

import { FLASH_LIMIT_PER_SECOND } from "../../flash.ts";

/** The window the onsets are counted in (ms). */
export const FLASH_WINDOW_MS = 1000;

/** What the limiter decided for one request. */
export type FlashDecision = "onset" | "extend" | "refused";

/** The Flash Limiter of one Renderer (see the module doc). */
export class FlashLimiter {
  /** The last onset times (ms), a ring of FLASH_LIMIT_PER_SECOND entries. */
  readonly #onsets = new Float64Array(FLASH_LIMIT_PER_SECOND).fill(-Infinity);
  #next = 0;
  #visibleUntilMs = -Infinity;

  /**
   * One `renderer.flash` request at `nowMs` (real time) showing for `durationMs`: an onset, an
   * extension of the flash still visible, or refused (the 4th onset within 1 s).
   */
  request(nowMs: number, durationMs: number): FlashDecision {
    if (nowMs < this.#visibleUntilMs) {
      this.#visibleUntilMs = Math.max(this.#visibleUntilMs, nowMs + durationMs);
      return "extend";
    }
    if (this.onsetsWithin(nowMs) >= FLASH_LIMIT_PER_SECOND) return "refused";
    this.#onsets[this.#next] = nowMs;
    this.#next = (this.#next + 1) % FLASH_LIMIT_PER_SECOND;
    this.#visibleUntilMs = nowMs + durationMs;
    return "onset";
  }

  /** Onsets in the 1 s window ending at `nowMs`. */
  onsetsWithin(nowMs: number): number {
    let count = 0;
    for (let index = 0; index < FLASH_LIMIT_PER_SECOND; index++) {
      if (nowMs - this.#onsets[index] < FLASH_WINDOW_MS) count++;
    }
    return count;
  }
}

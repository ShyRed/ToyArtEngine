/**
 * The render clock (QA-21; M21 contract §16): `renderer.time`. Every Frame the backend hands it the
 * interpolated Tick time (`(tick − 1 + alpha) · fixedDelta`); `nowS` follows it unless the clock is
 * frozen, and the backend writes `nowS` into the shared `toyart_tickTime` uniform and the
 * integrated phases (`tick_phases.ts`), so every shader time input reads this one clock.
 *
 * The Renderer facade owns the clock (it outlives a backend, M18 §9), so `freeze` before start and
 * across a device loss recovery holds. Allocation-free.
 *
 * @module
 */

import type { RenderTime } from "../render_time.ts";

/** The render clock (see the module doc). */
export class RenderClock implements RenderTime {
  #nowS = 0;
  #frozen = false;
  #frozenAtS = 0;

  get nowS(): number {
    return this.#nowS;
  }

  get frozen(): boolean {
    return this.#frozen;
  }

  freeze(atS: number): void {
    const seconds = Number.isFinite(atS) && atS > 0 ? atS : 0;
    this.#frozen = true;
    this.#frozenAtS = seconds;
    this.#nowS = seconds;
  }

  unfreeze(): void {
    this.#frozen = false;
  }

  /**
   * Once per Frame (and per capture): the interpolated Tick time in seconds. Returns `nowS`, the
   * frozen time while frozen.
   */
  advance(tickTimeS: number): number {
    if (!this.#frozen) this.#nowS = tickTimeS;
    else this.#nowS = this.#frozenAtS;
    return this.#nowS;
  }
}

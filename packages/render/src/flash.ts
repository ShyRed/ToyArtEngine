/**
 * Screen Flashes (A11Y-09; M18 contract §13.7, ADR 0123): `renderer.flash()` is the one way to
 * flash the whole screen, and the Flash Limiter allows at most {@link FLASH_LIMIT_PER_SECOND}
 * onsets in any second. A Luminance Guard in every post graph damps other full-screen brightness
 * onsets beyond that rate.
 *
 * @module
 */

import type { ColorRef } from "@toyart/core";

/** Options of `renderer.flash()`. */
export interface ScreenFlashOptions {
  /** A palette slot or "#rrggbb" (core `ColorRef`). Default white. */
  readonly color?: ColorRef;
  /** 0..1, default 0.6 (× `accessibility.flashIntensityScale`). */
  readonly intensity?: number;
  /** Seconds, default 0.15, 0.05..1. */
  readonly durationS?: number;
}

/** Most full-screen flash onsets in any 1 s window (A11Y-09). */
export const FLASH_LIMIT_PER_SECOND = 3;

/** `renderer.flashStats`: what the Flash Limiter and the Luminance Guard counted. */
export interface FlashStats {
  /** `renderer.flash` calls. */
  readonly requested: number;
  /** Calls refused by the limiter. */
  readonly suppressed: number;
  /** Luminance onsets the guard measured (its input). */
  readonly guardOnsets: number;
  /** Onsets the guard damped. */
  readonly guardDamped: number;
  /** Highest onsets per second measured after the guard. */
  readonly outputOnsetsMaxPerSecond: number;
}

/**
 * The Screen Flash overlay state (A11Y-09; M18 contract §13.7): what `renderer.flash()` shows. A
 * flash rises at once to its peak, holds it for the first third of its duration and fades out
 * linearly over the rest. Extending a visible flash holds it at the brightness it has now (never
 * brighter), so an extension is not a new luminance onset.
 *
 * The post graph mixes the flash colour into every Quality Preset's output with the uniforms
 * `flashColor` and `flashAlpha` (`flash_frame.ts` writes them each Frame): no overlay element, no
 * rebuild (I1). Pure and small: the eager `RendererFacade` owns the state.
 *
 * @module
 */

import type { ColorRef } from "@toyart/core";

/** Default flash intensity (0..1). */
export const FLASH_DEFAULT_INTENSITY = 0.6;
/** Default flash duration (s). */
export const FLASH_DEFAULT_DURATION_S = 0.15;
/** Shortest and longest flash duration (s). */
export const FLASH_MIN_DURATION_S = 0.05;
export const FLASH_MAX_DURATION_S = 1;
/** The part of a flash's duration it holds its peak before fading. */
export const FLASH_HOLD_FRACTION = 1 / 3;
/** Default flash colour (core `ColorRef`). */
export const FLASH_DEFAULT_COLOR: ColorRef = "#FFFFFF";

/** The flash currently shown (mutated in place). */
export interface ScreenFlashState {
  /** Peak alpha (intensity × the accessibility scale), 0..1. */
  peak: number;
  /** Real time (ms) until which the peak holds. */
  holdUntilMs: number;
  /** Real time (ms) at which the flash has faded out. */
  endMs: number;
  color: ColorRef;
  /** Bumped by every start or extension (the backend re-resolves the colour on a change). */
  revision: number;
}

/** A state with no flash showing. */
export function createScreenFlashState(): ScreenFlashState {
  return {
    peak: 0,
    holdUntilMs: -Infinity,
    endMs: -Infinity,
    color: FLASH_DEFAULT_COLOR,
    revision: 0,
  };
}

/**
 * Writes the overlay alpha at `clock.nowMs` into `out.value` (0 when no flash shows). Per-Frame
 * form: times and the alpha travel in objects, never as double arguments (PERF-05).
 */
export function writeFlashAlpha(
  state: Readonly<ScreenFlashState>,
  clock: Readonly<{ nowMs: number }>,
  out: { value: number },
): void {
  const nowMs = clock.nowMs;
  if (!(nowMs < state.endMs)) {
    out.value = 0;
  } else if (nowMs <= state.holdUntilMs) {
    out.value = state.peak;
  } else {
    const fade = state.endMs - state.holdUntilMs;
    out.value = fade > 0 ? (state.peak * (state.endMs - nowMs)) / fade : 0;
  }
}

/** The overlay alpha at `nowMs` (0 when no flash shows); for occasional calls and tests. */
export function flashAlphaAt(state: Readonly<ScreenFlashState>, nowMs: number): number {
  const out = { value: 0 };
  writeFlashAlpha(state, { nowMs }, out);
  return out.value;
}

/** Starts a new flash (an onset granted by the Flash Limiter). */
export function startFlash(
  state: ScreenFlashState,
  nowMs: number,
  durationMs: number,
  peak: number,
  color: ColorRef,
): void {
  state.peak = peak;
  state.holdUntilMs = nowMs + durationMs * FLASH_HOLD_FRACTION;
  state.endMs = nowMs + durationMs;
  state.color = color;
  state.revision++;
}

/**
 * Extends the visible flash to `nowMs + durationMs`, holding the brightness it has now (or the
 * requested peak when that is lower) for the hold part: never a rise, so never a new onset.
 */
export function extendFlash(
  state: ScreenFlashState,
  nowMs: number,
  durationMs: number,
  peak: number,
  color: ColorRef,
): void {
  const current = flashAlphaAt(state, nowMs);
  state.peak = Math.min(current, peak);
  state.holdUntilMs = Math.max(state.holdUntilMs, nowMs + durationMs * FLASH_HOLD_FRACTION);
  state.endMs = Math.max(state.endMs, nowMs + durationMs);
  state.color = color;
  state.revision++;
}

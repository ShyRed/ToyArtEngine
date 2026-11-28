/**
 * Validation and defaults of style transition and fade options (M03 contract §4.4, TAE4009).
 *
 * @module
 */

import { didYouMean, EASE_NAMES, type EaseName, isEaseName } from "@toyart/core";
import { styleErrors } from "../style_errors.ts";
import type { StyleTransitionOptions } from "../style_state.ts";

/** Default ease of transitions and fades (§4.4). */
export const DEFAULT_STYLE_EASE: EaseName = "easeInOutSine";

/** Default transition length in seconds (§4.4). */
export const DEFAULT_TRANSITION_S = 2;

/** TAE4009 unless the transition options are valid (durationS >= 0 and finite, a core EaseName). */
export function checkTransitionOptions(options: StyleTransitionOptions | undefined): void {
  const durationS = options?.durationS ?? DEFAULT_TRANSITION_S;
  if (typeof durationS !== "number" || !Number.isFinite(durationS) || durationS < 0) {
    throw styleErrors.invalidStyleTransition({
      detail: `durationS ${String(durationS)}`,
      candidates: [],
    });
  }
  const ease = options?.ease ?? DEFAULT_STYLE_EASE;
  if (!isEaseName(ease)) {
    throw styleErrors.invalidStyleTransition({
      detail: `unknown ease "${String(ease)}"`,
      candidates: didYouMean(String(ease), EASE_NAMES),
    });
  }
}

/** TAE4009 unless `weight` is a number in 0..1. */
export function checkLayerWeight(weight: number): void {
  if (typeof weight !== "number" || !(weight >= 0 && weight <= 1)) {
    throw styleErrors.invalidStyleTransition({
      detail: `weight ${String(weight)}`,
      candidates: [],
    });
  }
}

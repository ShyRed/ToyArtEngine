/**
 * Easing curves (ANI-01). Moved unchanged to `@toyart/core` in M03 (contract §2.1) so style
 * transitions can use them; this file re-exports the same bindings so existing imports keep working.
 *
 * @module
 */

export type { EaseName } from "@toyart/core";
export { curveIO, ease, EASE_NAMES, easeCurveIO, isEaseName } from "@toyart/core";

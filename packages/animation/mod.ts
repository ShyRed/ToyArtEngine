/**
 * @toyart/animation: everything that moves things over time with a toy-like feel.
 *
 * - Tweens on any numeric Component field, stored as plain data in the `tweens` Component.
 * - Easing curves, sequences, yoyo and repeat; completion as the `tweenFinished` event.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §6.
 *
 * @module
 */

export type { EaseName } from "./src/easing.ts";
export { ease, EASE_NAMES } from "./src/easing.ts";
export type { NumericPath } from "./src/numeric_path.ts";
export type { TweenData } from "./src/tweens_component.ts";
export { Tweens } from "./src/tweens_component.ts";
export type { TweenOptions, TweenTarget } from "./src/tween.ts";
export { cancelTweens, tween, tweenSequence } from "./src/tween.ts";
export { TweenFinished } from "./src/tween_finished_event.ts";
export { animationPlugin } from "./src/animation_plugin.ts";
/** The animation error catalog (TAE5xxx), for sibling engine packages and tools. */
export { animationErrors } from "./src/animation_errors.ts";
export { animationInfo } from "./src/package_info.ts";

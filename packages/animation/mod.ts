/**
 * @toyart/animation: everything that moves things over time with a toy-like feel.
 *
 * - Tweens on any numeric Component field, stored as plain data in the `tweens` Component.
 * - Easing curves (defined in `@toyart/core`, re-exported here), sequences, yoyo and repeat;
 *   completion as the `tweenFinished` event.
 * - The Animation Feel Profile's Components (squash, lean, jiggle, idle motion, follow-through, toy
 *   locomotion, cutout motion) evaluated in `postTick` into the visual `feelPose`.
 *
 * The binding API contracts are docs/architecture/m01-runtime-api.md §6 and
 * docs/architecture/m03-runtime-api.md §10.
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
export { FeelPose } from "./src/feel/feel_pose_component.ts";
export { Squash } from "./src/feel/squash_component.ts";
export { Lean } from "./src/feel/lean_component.ts";
export { Jiggle } from "./src/feel/jiggle_component.ts";
export { IdleMotion } from "./src/feel/idle_motion_component.ts";
export { FollowThrough } from "./src/feel/follow_through_component.ts";
export { ToyLocomotion } from "./src/feel/toy_locomotion_component.ts";
export { CutoutMotion } from "./src/feel/cutout_motion_component.ts";
export { FEEL_COMPONENT_NAMES } from "./src/feel/feel_components.ts";
export type { CutoutAction, SquashKind } from "./src/feel/feel_triggers.ts";
export { playCutout, squash } from "./src/feel/feel_triggers.ts";
export { animationPlugin } from "./src/animation_plugin.ts";
/** The animation error catalog (TAE5xxx), for sibling engine packages and tools. */
export { animationErrors } from "./src/animation_errors.ts";
export { animationInfo } from "./src/package_info.ts";

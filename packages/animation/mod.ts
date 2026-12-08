/**
 * @toyart/animation: everything that moves things over time with a toy-like feel.
 *
 * - Tweens on any numeric Component field, stored as plain data in the `tweens` Component.
 * - Easing curves (defined in `@toyart/core`, re-exported here), sequences, yoyo and repeat;
 *   completion as the `tweenFinished` event.
 * - The Animation Feel Profile's Components (squash, lean, jiggle, idle motion, follow-through, toy
 *   locomotion, cutout motion) evaluated in `postTick` into the visual `feelPose`.
 * - Skeletal animation (M04): the authored `animator`, the derived `animatorPose`, Animation
 *   Graph documents (blend spaces, transitions, clip events, blink) and the `animationEvent` event.
 *
 * The binding API contracts are docs/architecture/m01-runtime-api.md §6,
 * docs/architecture/m03-runtime-api.md §10 and docs/architecture/m04-runtime-api.md §13.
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
export { Animator } from "./src/animator/animator_component.ts";
export { AnimatorPose } from "./src/animator/animator_pose_component.ts";
export { AnimationEvent } from "./src/animator/animation_event.ts";
export type {
  AnimationGraphDocument,
  Blend1dPoint,
  Blend2dPoint,
  GraphBlink,
  GraphEvent,
  GraphLayer,
  GraphParam,
  GraphState,
  GraphTransition,
} from "./src/animator/animation_graph_document.ts";
export { animationGraphFormat } from "./src/animator/animation_graph_format.ts";
export { animationGraphJsonSchema } from "./src/animator/animation_graph_schema.ts";
export { blend1dWeights, blend2dWeights, blendPointRate } from "./src/animator/blend_spaces.ts";
export {
  fireAnimatorTrigger,
  resetAnimator,
  setAnimatorParam,
} from "./src/animator/animator_api.ts";
export type { CompiledGraph } from "./src/animator/seams.ts";
export { animationPlugin } from "./src/animation_plugin.ts";
// M21 §15.3, §15.4 (ANI-16): the Toy Figure clip set, retargeting, graph id and face Component.
export type {
  RetargetedClip,
  RetargetedTrack,
  ToyClipData,
  ToyClipTrack,
  ToyFigureClipName,
} from "./src/figures/toy_figure_clips.ts";
export { retargetClip, TOY_FIGURE_CLIPS } from "./src/figures/toy_figure_clips.ts";
export { TOY_FIGURE_GRAPH_ID } from "./src/figures/toy_figure_graph.ts";
export {
  FACE_BLINK_CLOSED_S,
  FACE_BLINK_INTERVAL_S,
  FACE_HOLD_S,
  FACE_TALK_HZ,
  faceExpressionSystem,
  loadFaceExpressionSystem,
  TOY_FIGURE_FACE_EXPRESSIONS,
  ToyFigureFace,
  type ToyFigureFaceExpression,
} from "./src/figures/face_expression.ts";
export { TOY_FIGURE_MESH_ID, TOY_FIGURE_RIG_BONES } from "./src/figures/toy_figure_rig.ts";
export {
  TOY_FIGURE_GRAPH,
  type ToyFigureMeshMeta,
  toyFigureMeshMeta,
} from "./src/figures/toy_figure_graph_document.ts";
export { registerBuiltInAnimation, reserveBuiltInAnimation } from "./src/animator/graph_library.ts";
/** The animation error catalog (TAE5xxx), for sibling engine packages and tools. */
export { animationErrors } from "./src/animation_errors.ts";
export { animationInfo } from "./src/package_info.ts";

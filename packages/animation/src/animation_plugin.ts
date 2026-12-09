/**
 * Plugin "animation": Components `tweens`, the feel Components, `animator` and `animatorPose` (all
 * visual), events `tweenFinished` and `animationEvent`, Systems `animation.tweens`,
 * `animation.animator`, `animation.feel` and `animation.faceExpression` (M21 §15.4) (M03 contract §10.4, M04 §13), the hooks that keep a
 * `feelPose` on every Entity with a feel Component (§10.2) and an `animatorPose` on every Entity
 * with an `animator` (M04 §13.1), the Resource `animationGraphs` (compiled graphs) and the
 * `animationGraph` document format (registered on the `assets` Resource when the Game has one).
 *
 * @module
 */

import { definePlugin, type Plugin, type World } from "@toyart/core";
import { AnimationEvent } from "./animator/animation_event.ts";
import { animationGraphFormat } from "./animator/animation_graph_format.ts";
import { Animator } from "./animator/animator_component.ts";
import { AnimatorPose, installAnimatorHooks } from "./animator/animator_pose_component.ts";
import { animatorSystem } from "./animator/animator_system.ts";
import { AnimationGraphsResource, graphLibraryOf } from "./animator/graph_library.ts";
import { FEEL_COMPONENTS } from "./feel/feel_components.ts";
import {
  faceExpressionSystem,
  installFaceHooks,
  ToyFigureFace,
} from "./figures/face_expression.ts";
import { installFeelPoseHooks } from "./feel/feel_pose_hooks.ts";
import { feelSystem } from "./feel/feel_system.ts";
import { TweenFinished } from "./tween_finished_event.ts";
import { tweenSystem } from "./tween_system.ts";
import { Tweens } from "./tweens_component.ts";

/** Registers the animationGraph format when the Game has the assets Plugin (tests may not). */
function registerGraphFormat(world: World): void {
  if (!world.registry.resources().some((resource) => resource.name === "assets")) return;
  world.resource("assets").formats.register(animationGraphFormat);
}

/** Plugin "animation" (engine registers it in every Game). */
export const animationPlugin: Plugin = definePlugin({
  name: "animation",
  doc:
    "Tweens on numeric Component fields, the toy feel (squash, lean, idle, locomotion) and skeletal animation (animator, Animation Graphs).",
  components: [Tweens, ...FEEL_COMPONENTS, Animator, AnimatorPose, ToyFigureFace],
  events: [TweenFinished, AnimationEvent],
  resources: [AnimationGraphsResource],
  systems: {
    tweens: tweenSystem,
    animator: animatorSystem,
    feel: feelSystem,
    faceExpression: faceExpressionSystem,
  },
  setup: (world) => {
    registerGraphFormat(world);
    const removeFeelHooks = installFeelPoseHooks(world);
    const removeAnimatorHooks = installAnimatorHooks(world);
    const removeFaceHooks = installFaceHooks(world);
    return () => {
      removeFaceHooks();
      removeAnimatorHooks();
      removeFeelHooks();
      graphLibraryOf(world).dispose();
    };
  },
});

/**
 * Plugin "animation": Components `tweens` and the feel Components (all visual), event
 * `tweenFinished`, Systems `animation.tweens` and `animation.feel` (M03 contract §10.4), and the
 * hooks that keep a `feelPose` on every Entity with a feel Component (§10.2).
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { FEEL_COMPONENTS } from "./feel/feel_components.ts";
import { installFeelPoseHooks } from "./feel/feel_pose_hooks.ts";
import { feelSystem } from "./feel/feel_system.ts";
import { TweenFinished } from "./tween_finished_event.ts";
import { tweenSystem } from "./tween_system.ts";
import { Tweens } from "./tweens_component.ts";

/** Plugin "animation" (engine registers it in every Game). */
export const animationPlugin: Plugin = definePlugin({
  name: "animation",
  doc: "Tweens on numeric Component fields and the toy feel (squash, lean, idle, locomotion).",
  components: [Tweens, ...FEEL_COMPONENTS],
  events: [TweenFinished],
  systems: { tweens: tweenSystem, feel: feelSystem },
  setup: (world) => installFeelPoseHooks(world),
});

/**
 * Plugin "animation": Component `tweens`, event `tweenFinished`, System `animation.tweens`.
 *
 * @module
 */

import { definePlugin, type Plugin } from "@toyart/core";
import { TweenFinished } from "./tween_finished_event.ts";
import { tweenSystem } from "./tween_system.ts";
import { Tweens } from "./tweens_component.ts";

/** Plugin "animation" (engine registers it in every Game). */
export const animationPlugin: Plugin = definePlugin({
  name: "animation",
  doc: "Tweens on numeric Component fields.",
  components: [Tweens],
  events: [TweenFinished],
  systems: { tweens: tweenSystem },
});

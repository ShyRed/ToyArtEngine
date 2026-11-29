/**
 * The `platformPath` Component (PHY-13; M02 contract §6.1): drives a `kinematicPosition` body
 * along waypoints and/or spins it, evaluated in `physics.sync` before the step so riders and the
 * platform never disagree. Tween `progress` (with `speed: 0`) to drive it from animation.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Drives a kinematicPosition body along waypoints and/or spins it. */
export const PlatformPath = defineComponent("platformPath", {
  doc:
    "Drives a kinematicPosition body along waypoints and/or spins it. Evaluated in tick before the physics step, so riders and the platform never disagree.",
  fields: {
    points: field.list(field.vec3({ unit: "m" }), {
      maxLength: 16,
      doc: "World Positions. Fewer than 2: no translation (spin only).",
    }),
    speed: field.number({
      default: 2,
      min: 0,
      unit: "m/s",
      doc: "Along the path. 0: progress is driven by tweens or code.",
    }),
    mode: field.enum(["pingPong", "loop", "once"]),
    ease: field.enum(["easeInOutSine", "linear"], {
      doc: "Per segment; easeInOutSine follows the block-kit rule.",
    }),
    pauseSeconds: field.number({
      default: 0.5,
      min: 0,
      unit: "s",
      doc: "Wait at each waypoint (storybook.md: pause 0.5 s at ends).",
    }),
    progress: field.number({
      default: 0,
      min: 0,
      runtime: true,
      doc:
        "State: segment index + fraction: 0 .. points.length - 1 (pingPong, once) or 0 .. points.length (loop, where segment points.length - 1 runs from the last point back to the first). Tweenable.",
    }),
    direction: field.integer({
      default: 1,
      min: -1,
      max: 1,
      runtime: true,
      doc: "Runtime: +1 forward, -1 backward (pingPong).",
    }),
    pauseEndTick: field.tick({ doc: "Runtime: Tick the waypoint pause ends; -1 = not pausing." }),
    spinDegPerS: field.vec3({
      unit: "deg/s",
      doc: "Continuous rotation about the body origin, World axes.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    platformPath: ComponentData<typeof PlatformPath>;
  }
}

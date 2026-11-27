/**
 * @toyart/animation: Everything that moves things over time with a toy-like feel.
 *
 * Responsibilities:
 * - Tweens and easing curves.
 * - Squash & stretch, wobble, bob and other procedural secondary motion.
 * - Skeletal animation playback state (clips, blending) stored as component data.
 * - Apply the "animation feel" settings from `@toyart/style`.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const animationInfo: PackageInfo = {
  name: "@toyart/animation",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/style"],
};

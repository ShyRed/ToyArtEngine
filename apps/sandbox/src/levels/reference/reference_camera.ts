/**
 * The fixed cameras of the reference Levels (M03 contract §13.1): no follow target, so the rig aims
 * at the camera Entity's own position. The shipped presets share their camera numbers (§11.3), so
 * Diorama, Storybook and every blend frame the reference Levels identically.
 *
 * @module
 */

import type { SpawnData, Vec3 } from "@toyart/engine";

/** The three-quarter camera of `referenceDiorama`, aimed at `aim` (just behind its lineup). */
export function threeQuarterReferenceCamera(aim: Readonly<Vec3>): SpawnData {
  return {
    name: { value: "camera" },
    transform: { position: { ...aim } },
    camera: { rig: "threeQuarter", follow: null },
  };
}

/** The side-scroller camera of `referenceStorybook`, fixed at x = `aim.x`. */
export function sideScrollerReferenceCamera(aim: Readonly<Vec3>): SpawnData {
  return {
    name: { value: "camera" },
    transform: { position: { ...aim } },
    camera: { rig: "sideScroller", follow: null },
  };
}

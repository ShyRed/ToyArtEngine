/**
 * The feel Components as a group (M03 contract §10.2).
 *
 * @module
 */

import type { ComponentDefinition, ComponentName } from "@toyart/core";
import { CutoutMotion } from "./cutout_motion_component.ts";
import { FeelPose } from "./feel_pose_component.ts";
import { FollowThrough } from "./follow_through_component.ts";
import { IdleMotion } from "./idle_motion_component.ts";
import { Jiggle } from "./jiggle_component.ts";
import { Lean } from "./lean_component.ts";
import { Squash } from "./squash_component.ts";
import { ToyLocomotion } from "./toy_locomotion_component.ts";

/** The feel Components plus feelPose, for determinism tests: hashWorld(world, { components: FEEL_COMPONENT_NAMES }). */
export const FEEL_COMPONENT_NAMES: readonly ComponentName[] = [
  "feelPose",
  "squash",
  "lean",
  "jiggle",
  "idleMotion",
  "followThrough",
  "toyLocomotion",
  "cutoutMotion",
];

/** The feel Component definitions, in FEEL_COMPONENT_NAMES order (the animation Plugin registers them). */
export const FEEL_COMPONENTS: readonly ComponentDefinition[] = [
  FeelPose,
  Squash,
  Lean,
  Jiggle,
  IdleMotion,
  FollowThrough,
  ToyLocomotion,
  CutoutMotion,
];

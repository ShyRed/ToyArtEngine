/**
 * The sandbox's Levels by name (M02 contract §11.1, M03 contract §13.1–§13.2): `main.ts` looks up
 * `?level=` here, the level Actions switch between them, and replays find a recording's start Level
 * by `meta.level`.
 *
 * Each key equals its Level's `name`.
 *
 * @module
 */

import type { LevelDefinition } from "@toyart/engine";
import { helloLevel } from "../hello_level.ts";
import { platformerCourse } from "./platformer_course.ts";
import { platformerStorybook } from "./platformer_storybook.ts";
import { referenceDiorama } from "./reference/reference_diorama.ts";
import { referenceStorybook } from "./reference/reference_storybook.ts";
import { thirdpersonPark } from "./thirdperson_park.ts";
import { topdownYard } from "./topdown_yard.ts";

/** Every sandbox Level, keyed by its name. */
export const sandboxLevels: Readonly<Record<string, LevelDefinition>> = {
  hello: helloLevel,
  platformerCourse: platformerCourse(),
  topdownYard: topdownYard(),
  thirdpersonPark: thirdpersonPark(),
  referenceDiorama: referenceDiorama(),
  referenceStorybook: referenceStorybook(),
  platformerStorybook: platformerStorybook(),
};

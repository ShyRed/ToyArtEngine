/**
 * Level "platformerStorybook" (M03 contract §13.2): exactly `platformerCourse`'s content plus the
 * parallax Paper Cutout backdrop behind it, in the Storybook look. `platformerCourse` itself stays
 * unchanged, so the M02 Input Recordings, which load it, keep their Entity ids and State Hashes.
 *
 * Sandbox Action `levelPlatformerStorybook` (Digit7) and `?level=platformerStorybook` load it.
 *
 * @module
 */

import { defineLevel, type LevelDefinition } from "@toyart/engine";
import { parallaxBackdrop } from "./parallax_backdrop.ts";
import { COURSE, platformerCourse } from "./platformer_course.ts";

/** Level "platformerStorybook" (sideScroller, style storybook): the course plus the backdrop. */
export function platformerStorybook(): LevelDefinition {
  const course = platformerCourse();
  return defineLevel({
    ...course,
    name: "platformerStorybook",
    doc: "The platformer course with a parallax Paper Cutout backdrop, in the Storybook look.",
    style: "storybook",
    entities: [
      ...(course.entities ?? []),
      ...parallaxBackdrop({ fromX: -20, toX: COURSE.endX + 20 }),
    ],
  });
}

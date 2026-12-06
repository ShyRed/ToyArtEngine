/**
 * The readable input scripts the sandbox recordings are made from (M02 contract §11.2), one per
 * physics Level. `deno task recordings` (`make_recordings.ts`) plays each one headless while
 * recording, and the Level tests play them to check that the Player reaches the goal. Since M20 the
 * co-op yard script adds a second Local Player.
 *
 * @module
 */

import type { InputScript } from "./run_input_script.ts";
import { coopYardScript } from "./coop_yard_script.ts";
import { platformerCourseScript } from "./platformer_course_script.ts";
import { thirdpersonParkScript } from "./thirdperson_park_script.ts";
import { topdownYardScript } from "./topdown_yard_script.ts";

export { coopYardScript, platformerCourseScript, thirdpersonParkScript, topdownYardScript };

/** Every recording script, in file order. */
export const inputScripts: readonly InputScript[] = [
  platformerCourseScript,
  topdownYardScript,
  thirdpersonParkScript,
  coopYardScript,
];

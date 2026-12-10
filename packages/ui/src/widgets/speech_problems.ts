/**
 * The checks of `ui.speech` options (TAE9405, M05 contract §7.3), apart from the bubbles so the
 * eager facade (`lazy_speech.ts`) checks a call before the bubble code loads.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import type { SpeechOptions } from "./speech.ts";

/** Problems of speech options. */
export function speechProblems(options: SpeechOptions): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if ((options.text === undefined) === (options.key === undefined)) {
    problems.push({ path: "text", message: "exactly one of text and key" });
  }
  const speed = options.charactersPerSecond;
  if (speed !== undefined && !(Number.isFinite(speed) && speed >= 0)) {
    problems.push({ path: "charactersPerSecond", message: "0 or more characters per second" });
  }
  const hold = options.holdSeconds;
  if (hold !== undefined && hold !== null && !(Number.isFinite(hold) && hold >= 0)) {
    problems.push({ path: "holdSeconds", message: "0 or more seconds, or null" });
  }
  return problems;
}

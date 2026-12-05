/**
 * Audio Feel rules a field schema cannot express (STY-11, M14 contract §13), reported as TAE4001
 * problems by `validateStylePreset`: every `audio.sfx.roles` entry is a Sound Reference of an SFX
 * Preset (`sfx.*`) or an audio Asset (`audio.*`), never another `feel.*` role. Reads defensively:
 * bad shapes are the schema layer's problem.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { SFX_ROLE_SOUND } from "./sfx_roles.ts";

/** Appends the Audio Feel rule problems of `preset` to `problems`. */
export function audioFeelRuleProblems(
  preset: Record<string, unknown>,
  problems: ValidationProblem[],
): void {
  const audio = preset.audio;
  if (!isRecord(audio) || !isRecord(audio.sfx) || !isRecord(audio.sfx.roles)) return;
  for (const [role, sound] of Object.entries(audio.sfx.roles)) {
    if (typeof sound !== "string" || SFX_ROLE_SOUND.test(sound)) continue;
    problems.push({
      path: `audio.sfx.roles.${role}`,
      message: 'A role names an SFX Preset ("sfx.boing") or an audio Asset ("audio.jingle").',
      expected: "sfx.<preset> | audio.<name>",
      received: JSON.stringify(sound),
    });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

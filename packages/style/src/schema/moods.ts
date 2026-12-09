/**
 * Schema of one Lighting Mood (M21 contract §4.1, STY-14): deep-optional copies of the
 * light-related sections only. `moods` is a record without fixed keys, so the Style Vector layout
 * skips it (the Moods are expanded before blending, §4.2) and it never adds channels.
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { deepOptionalFields } from "./deep_optional.ts";
import { lightingFields } from "./lighting.ts";
import { postFields } from "./post.ts";
import { shaftFields } from "./shafts.ts";
import { fogFields, skyFields } from "./sky_fog_parallax.ts";

function lightHex(doc: string) {
  return field.optional(field.hex({ doc }));
}

/** Fields of LightingMood. */
export const lightingMoodFields = {
  doc: field.optional(field.string({ maxLength: 200, doc: "What the Mood looks like." })),
  lighting: field.optional(
    field.object(deepOptionalFields(lightingFields), { doc: "Light rig overrides." }),
  ),
  sky: field.optional(field.object(deepOptionalFields(skyFields), { doc: "Sky overrides." })),
  fog: field.optional(
    field.object(deepOptionalFields(fogFields), { doc: "Fog and haze overrides." }),
  ),
  shafts: field.optional(
    field.object(deepOptionalFields(shaftFields), { doc: "Light shaft overrides." }),
  ),
  post: field.optional(field.object({
    grade: field.optional(
      field.object(deepOptionalFields(postFields.grade.fields), { doc: "Color grade overrides." }),
    ),
    bloom: field.optional(
      field.object(deepOptionalFields(postFields.bloom.fields), { doc: "Bloom overrides." }),
    ),
  }, { doc: "Post overrides: grade and bloom only." })),
  palette: field.optional(field.object({
    sky: lightHex("Sky color."),
    horizon: lightHex("Horizon color."),
    bounce: lightHex("Bounce color."),
    shadowTint: lightHex("Shadow tint."),
    aoTint: lightHex("Ambient occlusion tint."),
  }, { doc: "The light palette colors only (no slots)." })),
} satisfies Fields;

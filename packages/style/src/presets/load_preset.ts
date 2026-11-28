/**
 * Turns an imported `*.style.json` asset into a shipped Style Preset (M03 contract §3.3): strips the
 * `$schema` key, validates (TAE4001 at import when invalid) and deep-freezes.
 *
 * @module
 */

import { deepFreeze } from "../deep_freeze.ts";
import type { StylePreset } from "../style_preset.ts";
import { validateStylePreset } from "../validate_style_preset.ts";

/** A validated, deeply frozen Style Preset from parsed preset JSON (the `$schema` key removed). */
export function loadPresetJson(json: Readonly<Record<string, unknown>>): Readonly<StylePreset> {
  const { $schema: _schema, ...data } = json;
  return deepFreeze(validateStylePreset(data));
}

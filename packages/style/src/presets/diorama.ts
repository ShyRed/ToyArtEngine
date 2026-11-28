/**
 * The Diorama Style Preset: the top-down toy-world look (docs/art-style/diorama.md, STY-02).
 *
 * The source of truth is `packages/style/presets/diorama.style.json` (M03 contract §3.3, §3.4); this
 * module validates it at import and freezes it.
 *
 * @module
 */

import json from "../../presets/diorama.style.json" with { type: "json" };
import type { StylePreset } from "../style_preset.ts";
import { loadPresetJson } from "./load_preset.ts";

/**
 * Complete Diorama preset (diorama.md first, principles.md second, TUNED values last).
 *
 * Deeply frozen: copy it (or use `resolveStyle`) to derive a variant.
 */
export const dioramaPreset: Readonly<StylePreset> = loadPresetJson(json);

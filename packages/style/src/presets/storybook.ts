/**
 * The Storybook Style Preset: the side-scrolling picture-book look (docs/art-style/storybook.md,
 * STY-03).
 *
 * The source of truth is `packages/style/presets/storybook.style.json` (M03 contract §3.5); this
 * module validates it at import and freezes it. Its palette is the registered palette
 * `"storybook/meadow"`.
 *
 * @module
 */

import json from "../../presets/storybook.style.json" with { type: "json" };
import type { StylePreset } from "../style_preset.ts";
import { loadPresetJson } from "./load_preset.ts";

/**
 * Complete Storybook preset (storybook.md first, principles.md second, TUNED values last).
 *
 * Deeply frozen: copy it (or use `resolveStyle`) to derive a variant.
 */
export const storybookPreset: Readonly<StylePreset> = loadPresetJson(json);

/**
 * @toyart/style: The one shared "toy art" style system and its two presets, "diorama" (top-down toy
 * world) and "storybook" (side-scrolling platformer).
 *
 * Responsibilities:
 * - Plain-data style definitions: lighting, material palette, outline and rim, post effects,
 *   animation feel, audio feel.
 * - The `diorama` and `storybook` presets plus helpers to mix and tweak presets per game or per
 *   level.
 * - Validation of style data so the editor can expose every knob with a range.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const styleInfo: PackageInfo = {
  name: "@toyart/style",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};

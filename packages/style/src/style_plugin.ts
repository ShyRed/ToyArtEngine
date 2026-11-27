/**
 * Plugin "style": registers the `style` Resource from a base preset and overrides.
 *
 * @module
 */

import { definePlugin, defineResource, type Plugin } from "@toyart/core";
import { resolveStyle } from "./resolve_style.ts";
import type { StyleOverride, StylePreset, StylePresetId } from "./style_preset.ts";
import { createStyleState } from "./style_state.ts";

/**
 * Plugin "style" with Resource `style` (engine registers it first among the engine Plugins).
 *
 * The style is resolved and validated right here, so a bad preset or override throws (TAE4001,
 * TAE4003, TAE4004) from `createGame` instead of later. Every World gets its own `StyleState`.
 */
export function createStylePlugin(
  options: {
    readonly style: StylePresetId | StylePreset;
    readonly overrides?: readonly StyleOverride[];
  },
): Plugin {
  const resolved = resolveStyle(options.style, options.overrides);
  const styleResource = defineResource("style", {
    doc: "The resolved Style Preset every package reads; `set` replaces it and bumps `version`.",
    // Each World resolves its own copy, so no state is shared between Games.
    create: () => createStyleState(structuredClone(resolved)),
  });
  return definePlugin({
    name: "style",
    doc: "The toy art style: resolves the Style Preset and provides the `style` Resource.",
    resources: [styleResource],
  });
}

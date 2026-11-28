/**
 * Plugin "style" (M03 contract §4.9): the `style` Resource, the Style Zone, anchor and per-Entity
 * override Components, the `styleTransitionFinished` event and the Systems `style.evaluate`
 * (postTick) and `style.debugDraw` (preRender). Registered in headless and browser Games alike.
 *
 * @module
 */

import { definePlugin, defineResource, type Plugin } from "@toyart/core";
import { StyleOverrideComponent } from "./style_override_component.ts";
import { StyleTransitionFinished } from "./style_events.ts";
import type { StyleOverride, StylePalette, StylePreset } from "./style_preset.ts";
import { createStyleRegistry, type StyleRegistry } from "./style_registry.ts";
import type { StyleSpec } from "./style_spec.ts";
import { createStyleState } from "./style_state.ts";
import { styleDebugDrawSystem, styleEvaluateSystem } from "./style_systems.ts";
import { StyleAnchor, StyleZone } from "./zones/style_zone.ts";

/** Options of {@link createStylePlugin}. */
export interface StylePluginOptions {
  /** Default "diorama". */
  readonly style?: StyleSpec;
  /** M01: applied after the spec's own overrides. */
  readonly overrides?: readonly StyleOverride[];
  /** Extra Style Presets usable in blends by id. */
  readonly presets?: readonly StylePreset[];
  /** Extra named palettes. */
  readonly palettes?: Readonly<Record<string, StylePalette>>;
  /** Named layers (Style Zones and push by id). */
  readonly layers?: Readonly<Record<string, StyleOverride>>;
}

/** A registry with the shipped entries plus the Plugin options' presets, palettes and layers. */
function registryFor(options: StylePluginOptions): StyleRegistry {
  const registry = createStyleRegistry();
  for (const preset of options.presets ?? []) registry.registerPreset(preset);
  for (const [id, palette] of Object.entries(options.palettes ?? {})) {
    registry.registerPalette(id, palette);
  }
  for (const [id, layer] of Object.entries(options.layers ?? {})) registry.registerLayer(id, layer);
  return registry;
}

/**
 * Plugin "style" with Resource `style` (engine registers it first among the engine Plugins).
 *
 * The style is resolved and validated right here, so a bad spec, preset or override throws
 * (TAE4001, TAE4003, TAE4005, TAE4006, TAE4012, TAE4013) from `createGame` instead of later.
 * Every World gets its own `StyleState` and registry.
 */
export function createStylePlugin(options: StylePluginOptions = {}): Plugin {
  const spec = options.style ?? "diorama";
  const overrides = options.overrides ?? [];
  // Validate eagerly (throws from createGame), then build per World.
  createStyleState(spec, overrides, registryFor(options));
  const styleResource = defineResource("style", {
    doc:
      "The resolved style: Style Preset, Style Vector and Palette Vector; set, transition and push change it.",
    create: () => createStyleState(spec, overrides, registryFor(options)),
  });
  return definePlugin({
    name: "style",
    doc:
      "The toy art style: resolves Style Presets, blends, layers and zones into the `style` Resource.",
    components: [StyleZone, StyleAnchor, StyleOverrideComponent],
    events: [StyleTransitionFinished],
    resources: [styleResource],
    systems: { evaluate: styleEvaluateSystem, debugDraw: styleDebugDrawSystem },
  });
}

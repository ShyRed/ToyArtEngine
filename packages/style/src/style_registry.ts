/**
 * The style registry (M03 contract §4.7): Style Presets usable in blends, named palettes and named
 * Style Layers (Style Zones and `push` by id). Each World has its own registry.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { deepEqual } from "./deep_equal.ts";
import { dioramaPreset } from "./presets/diorama.ts";
import { SHIPPED_PALETTES } from "./presets/palettes.ts";
import { storybookPreset } from "./presets/storybook.ts";
import { styleErrors } from "./style_errors.ts";
import type { StyleOverride, StylePalette, StylePreset } from "./style_preset.ts";
import { validateStylePalette, validateStylePreset } from "./validate_style_preset.ts";

/** Presets, palettes and named layers known to one World. */
export interface StyleRegistry {
  /** The registered Style Preset `id` (frozen); TAE4003 with did-you-mean when unknown. */
  preset(id: string): Readonly<StylePreset>;
  /** Registers a Style Preset under its `id`: validated (TAE4001); TAE4013 for a taken id with a different value. */
  registerPreset(preset: StylePreset): void;
  /** The registered named palette `id` (frozen); TAE4006 when unknown. */
  palette(id: string): Readonly<StylePalette>;
  /** Registers a named palette: validated as a palette (TAE4001); TAE4013 for a taken id with a different value. */
  registerPalette(id: string, palette: StylePalette): void;
  /** The registered named Style Layer `id` (a frozen override); TAE4007 when unknown. */
  layer(id: string): Readonly<StyleOverride>;
  /**
   * Registers a named Style Layer (an override used by Style Zones and `push` by id); TAE4013 for
   * a taken id with a different value.
   */
  registerLayer(id: string, layer: StyleOverride): void;
}

/** The built-in accessibility layer (M03 §11.7), registered in every registry. */
export const REDUCE_MOTION_LAYER: Readonly<StyleOverride> = Object.freeze({
  animation: { motionScale: 0.5 },
  camera: { shakeScale: 0, rollDeg: 0 },
});

/** A registry with the shipped presets, palettes and the "reduceMotion" layer. */
export function createStyleRegistry(): StyleRegistry {
  const presets = new Map<string, Readonly<StylePreset>>([
    ["diorama", dioramaPreset],
    ["storybook", storybookPreset],
  ]);
  const palettes = new Map<string, Readonly<StylePalette>>(Object.entries(SHIPPED_PALETTES));
  const layers = new Map<string, Readonly<StyleOverride>>([["reduceMotion", REDUCE_MOTION_LAYER]]);
  const shipped = new Set<string>([...presets.keys(), ...palettes.keys(), ...layers.keys()]);

  function claim<T>(kind: string, map: Map<string, T>, id: string, value: T): boolean {
    const existing = map.get(id);
    if (existing === undefined) return true;
    if (!shipped.has(id) && deepEqual(existing, value)) return false;
    throw styleErrors.duplicateStyleRegistration({ kind, id });
  }

  function registerLayer(id: string, layer: StyleOverride): void {
    const mood = layer?.mood;
    // M21 §4.2: a layer's Mood must exist in some registered preset (TAE4016).
    if (
      typeof mood === "string" && ![...presets.values()].some((p) => Object.hasOwn(p.moods, mood))
    ) {
      const known = [...new Set([...presets.values()].flatMap((p) => Object.keys(p.moods)))];
      throw styleErrors.unknownLightingMood({
        mood,
        site: `Style Layer "${id}"`,
        candidates: didYouMean(mood, known),
      });
    }
    if (claim("Style Layer", layers, id, layer)) layers.set(id, structuredClone(layer));
  }

  return {
    preset(id) {
      const preset = presets.get(id);
      if (preset !== undefined) return preset;
      throw styleErrors.unknownStylePreset({
        id: String(id),
        candidates: didYouMean(String(id), [...presets.keys()]),
      });
    },
    registerPreset(preset) {
      const valid = validateStylePreset(preset);
      if (claim("Style Preset", presets, valid.id, valid)) {
        presets.set(valid.id, structuredClone(valid));
      }
    },
    palette(id) {
      const palette = palettes.get(id);
      if (palette !== undefined) return palette;
      throw styleErrors.unknownPalette({
        id: String(id),
        candidates: didYouMean(String(id), [...palettes.keys()]),
      });
    },
    registerPalette(id, palette) {
      validateStylePalette(id, palette);
      if (claim("palette", palettes, id, palette)) palettes.set(id, structuredClone(palette));
    },
    layer(id) {
      const layer = layers.get(id);
      if (layer !== undefined) return layer;
      throw styleErrors.unknownStyleLayer({
        id: String(id),
        reason: "unknown",
        candidates: didYouMean(String(id), [...layers.keys()]),
      });
    },
    registerLayer,
  };
}

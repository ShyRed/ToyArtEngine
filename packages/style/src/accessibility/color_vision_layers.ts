/**
 * Colour Vision Layers (A11Y-02; M18 contract §13.2, ADR 0121): one Style Layer
 * `colorVision.<mode>` per Colour Vision Mode. Each overrides only the Signal Slots (the palette
 * slots of `signal_slots.ts` and the UI status and emphasis colours) with one fixed set chosen to
 * stay apart when the mode is simulated; the rest of the palette, and so the art style, is
 * unchanged. Both shipped presets and every shipped palette share each set (TUNED; the colour
 * vision check of `checkStylePreset` proves them against each palette's ground slots, TAE4014).
 *
 * The labels on the overridden `primary` and `secondary` fills are set too (`on-primary`,
 * `on-secondary`), so button text keeps its contrast; the theme picks the labels of the status
 * colours itself.
 *
 * The data loads with the settings applier when the Player picks a mode, which registers the
 * layers in the World's style registry ({@link registerColorVisionLayers}) before pushing one.
 *
 * @module
 */

import type { StyleRegistry } from "../style_registry.ts";
import type { StyleOverride } from "../style_preset.ts";
import type { ColorVisionMode } from "./color_vision_mode.ts";

/** A Colour Vision Mode other than "off". */
export type ActiveColorVisionMode = Exclude<ColorVisionMode, "off">;

/** The Style Layer id of a mode: `colorVision.<mode>`. */
export type ColorVisionLayerId = `colorVision.${ActiveColorVisionMode}`;

/** Priority of the colour vision layers: the accessibility band, like "reduceMotion". */
export const COLOR_VISION_LAYER_PRIORITY = 1000;

/** The Style Layer id of `mode`. */
export function colorVisionLayerId(mode: ActiveColorVisionMode): ColorVisionLayerId {
  return `colorVision.${mode}`;
}

/** Labels on the overridden primary and secondary fills (dark ink: every fill below is light). */
const FILL_LABEL = "#2B2457";

/** The colour vision layers by mode (TUNED hexes, shared by both presets). */
export const COLOR_VISION_LAYERS: Readonly<Record<ActiveColorVisionMode, StyleOverride>> = {
  protanopia: {
    palette: {
      slots: {
        "hero-primary": "#0F7BB4",
        "hero-accent": "#F2A593",
        "collectible": "#F0E442",
        "hazard": "#4E1A5C",
        "hazard-stripe": "#D5A8FC",
      },
    },
    ui: {
      colors: {
        success: "#48B893",
        warning: "#F0E442",
        danger: "#C04900",
        primary: "#E69F01",
        "on-primary": FILL_LABEL,
        secondary: "#56B4E9",
        "on-secondary": FILL_LABEL,
      },
    },
  },
  deuteranopia: {
    palette: {
      slots: {
        "hero-primary": "#0075E4",
        "hero-accent": "#FBB702",
        "collectible": "#FDEF59",
        "hazard": "#4E1A5C",
        "hazard-stripe": "#93C9FF",
      },
    },
    ui: {
      colors: {
        success: "#36BA89",
        warning: "#F0E442",
        danger: "#C24702",
        primary: "#E69F02",
        "on-primary": FILL_LABEL,
        secondary: "#55B4E9",
        "on-secondary": FILL_LABEL,
      },
    },
  },
  tritanopia: {
    palette: {
      slots: {
        "hero-primary": "#0087C9",
        "hero-accent": "#C6B539",
        "collectible": "#BCE454",
        "hazard": "#4E1A5C",
        "hazard-stripe": "#B7FEFE",
      },
    },
    ui: {
      colors: {
        success: "#3FB98E",
        warning: "#F0E442",
        danger: "#C14803",
        primary: "#E69F09",
        "on-primary": FILL_LABEL,
        secondary: "#A5ADE3",
        "on-secondary": FILL_LABEL,
      },
    },
  },
};

/**
 * Registers the three `colorVision.<mode>` layers in `registry` (idempotent: an equal layer that is
 * already registered is kept; a different one under the same id is TAE4013).
 */
export function registerColorVisionLayers(registry: StyleRegistry): void {
  for (const [mode, layer] of Object.entries(COLOR_VISION_LAYERS)) {
    registry.registerLayer(colorVisionLayerId(mode as ActiveColorVisionMode), layer);
  }
}

/**
 * Outline and rim sections of a Style Preset (M01 contract §4, M03 §3.1).
 *
 * @module
 */

import type { StyleColor } from "../style_color.ts";

/** An `outline.targets` member. */
export type OutlineTarget =
  | "characters"
  | "interactive"
  | "collectibles"
  | "hazards"
  | "environment";

/** Inverted-hull outline settings. */
export interface OutlineStyle {
  enabled: boolean;
  targets: OutlineTarget[];
  /** At 1080p reference height. */
  widthPx: number;
  opacity: number;
  /** L multiplier, e.g. 0.45. */
  darken: number;
  /** C multiplier, e.g. 1.1. */
  chroma: number;
  /** Hue the outline is pulled toward, e.g. 280. */
  hueDeg: number;
  /** Opacity used for Entities with readability.role "player" (Diorama 0.8, diorama.md). */
  playerOpacity: number;
  /**
   * Fraction 0..1 of the shortest hue path from the base hue toward hueDeg (0.5 in both presets).
   * 1 = principles.md §7's literal "hue -> 280°", which draws vivid violet rings on gold and green.
   */
  huePull: number;
}

/** Fresnel rim light. */
export interface RimStyle {
  power: number;
  intensity: number;
  /** Widened from Hex (Diorama "rim" slot #EAF4FF, Storybook "rim" slot). */
  color: StyleColor;
  /** smoothstep(mask[0], mask[1], keyN·L). Diorama [-0.2, 0.4], Storybook [-0.3, 0.3]. */
  mask: [number, number];
  /**
   * Rim multiplier for readability role "environment" (principles.md §7: optional on environment;
   * rim's job is separating characters). Diorama 0.3, Storybook 0.25.
   */
  environmentScale: number;
}

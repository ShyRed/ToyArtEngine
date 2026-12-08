/**
 * Shafts section of a Style Preset (M21 contract §4.1, REN-34): light shafts drawn as screen-space
 * god rays on `high`/`ultra` and as Shaft Cards on `low`/`medium`.
 *
 * @module
 */

import type { StyleColor } from "../style_color.ts";

/** Light shafts and their drifting motes. */
export interface ShaftStyle {
  /** 0–2; 0 disables shafts (god rays weighted to 0; Shaft Cards fade out). */
  strength: number;
  /** Shaft tint (StyleColor); shipped default "#FFF2D0". */
  color: StyleColor;
  /** God rays: sample decay per step, 0.90–0.99. */
  decay: number;
  /** God rays: blur length as a fraction of the screen, 0.1–1. */
  length: number;
  /** Drifting motes per shaft (cards) or per 10 m² of lit air (god rays), 0–1; reduced motion stills them. */
  motes: number;
}

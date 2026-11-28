/**
 * Style Colors (M03 contract §3.1): colors in style data outside `palette` that follow palette
 * swaps (rim, grade lift and gain, vignette, sky, fog).
 *
 * @module
 */

import { type ColorRef, didYouMean, type Hex } from "@toyart/core";
import { styleErrors } from "./style_errors.ts";
import type { StylePalette } from "./style_preset.ts";

/** Palette fields a StyleColor may name besides Palette Slots. */
export type PaletteKey = "ink" | "shadowTint" | "aoTint" | "sky" | "horizon" | "bounce";

/** Every PaletteKey, in StylePalette field order. */
export const PALETTE_KEYS: readonly PaletteKey[] = [
  "ink",
  "shadowTint",
  "aoTint",
  "sky",
  "horizon",
  "bounce",
];

/**
 * A color in style data outside `palette` that follows palette swaps: a hex ("#EAF4FF"), a
 * palette key ("horizon") or a Palette Slot id ("rim"). Same runtime type as core's ColorRef
 * (a string; schema field kind `field.color`), widened to accept palette keys.
 */
export type StyleColor = ColorRef;

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * Pure. Resolution order: `#RRGGBB` as is; a PaletteKey -> `palette[key]`; else
 * `palette.slots[color]`; else throws TAE4002 (render catches, logs once per id, draws #FF00FF).
 */
export function resolveStyleColor(palette: Readonly<StylePalette>, color: StyleColor): Hex {
  if (HEX.test(color)) return color as Hex;
  if ((PALETTE_KEYS as readonly string[]).includes(color)) return palette[color as PaletteKey];
  if (Object.hasOwn(palette.slots, color)) return palette.slots[color];
  throw styleErrors.unknownPaletteSlot({
    slot: color,
    preset: "(palette)",
    candidates: didYouMean(color, [...PALETTE_KEYS, ...Object.keys(palette.slots)]),
  });
}

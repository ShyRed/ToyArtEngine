/**
 * Palette lookups (STY-01): slot ids to hex colors.
 *
 * @module
 */

import { type ColorRef, didYouMean, type Hex } from "@toyart/core";
import { styleErrors } from "./style_errors.ts";
import type { StylePreset } from "./style_preset.ts";

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * Palette slot id -> Hex; a Hex passes through. Unknown slots throw TAE4002 with did-you-mean.
 *
 * A `#RRGGBB` value is returned unchanged (same casing). Anything else is looked up in
 * `style.palette.slots`; renderers catch TAE4002, log it as a warning and draw magenta.
 */
export function resolveColor(style: Readonly<StylePreset>, color: ColorRef): Hex {
  if (HEX.test(color)) return color as Hex;
  const slots = style.palette.slots;
  if (Object.hasOwn(slots, color)) return slots[color];
  throw styleErrors.unknownPaletteSlot({
    slot: color,
    preset: style.id,
    candidates: didYouMean(color, Object.keys(slots)),
  });
}

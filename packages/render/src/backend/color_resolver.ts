/**
 * Palette color resolution for render: an unknown palette slot logs TAE4002 as a warning (once per
 * slot) and renders magenta instead of throwing (§7.4).
 *
 * @module
 */

import { type ColorRef, getLogger, type Hex, isToyArtError } from "@toyart/core";
import { resolveColor, type StylePreset } from "@toyart/style";

/** What an unknown palette slot renders as. */
export const MISSING_COLOR: Hex = "#FF00FF";

/** Resolves `ColorRef`s against the active Style Preset, never throwing for unknown slots. */
export class ColorResolver {
  readonly #warned = new Set<string>();
  readonly #log = getLogger("render");

  /** The Hex for a palette slot id or Hex; magenta (with one warning per slot) when unknown. */
  resolve(style: Readonly<StylePreset>, color: ColorRef): Hex {
    try {
      return resolveColor(style, color);
    } catch (error) {
      if (!isToyArtError(error, "TAE4002")) throw error;
      if (!this.#warned.has(color)) {
        this.#warned.add(color);
        this.#log.warn(error);
      }
      return MISSING_COLOR;
    }
  }
}

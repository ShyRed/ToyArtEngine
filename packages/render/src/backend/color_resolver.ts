/**
 * Palette color resolution for render: an unknown Palette Slot logs TAE4002 as a warning (once per
 * slot) and renders magenta instead of throwing (§7.4).
 *
 * Since M03 materials, lights and particles resolve a `ColorRef` against the Frame's interpolated
 * Palette Vector through a {@link ColorSource}: a hex is parsed once, a slot's index is looked up
 * once per `layoutVersion` (CPU only), and each Frame copies three floats, allocation-free. The
 * preset-based {@link ColorResolver.resolve} stays for one-off uses (debug draw).
 *
 * @module
 */

import { type ColorRef, getLogger, type Hex, isToyArtError, type ToyArtError } from "@toyart/core";
import {
  hexToOklab,
  type PaletteVectorView,
  resolveColor,
  styleErrors,
  type StylePreset,
  type StyleState,
} from "@toyart/style";
import { type LinearColorTarget, oklabToLinearColor } from "./color_math.ts";

/** What an unknown Palette Slot renders as. */
export const MISSING_COLOR: Hex = "#FF00FF";

const HEX = /^#[0-9A-Fa-f]{6}$/;

export type { LinearColorTarget } from "./color_math.ts";

/** A resolved color reference: a constant hex, or a Palette Vector slot index. */
export interface ColorSource {
  readonly ref: ColorRef;
  /** OKLab of the hex (or of magenta for a missing slot); null for a Palette Slot. */
  readonly constant: Float64Array | null;
  /** Slot index in the Palette Vector, valid for `layoutVersion`; -1 when missing. */
  index: number;
  layoutVersion: number;
}

/** Resolves `ColorRef`s, never throwing for unknown slots. */
export class ColorResolver {
  readonly #warned = new Set<string>();
  readonly #log = getLogger("render");

  /** The Hex for a Palette Slot id or Hex; magenta (with one warning per slot) when unknown. */
  resolve(style: Readonly<StylePreset>, color: ColorRef): Hex {
    try {
      return resolveColor(style, color);
    } catch (error) {
      if (!isToyArtError(error, "TAE4002")) throw error;
      this.#warnOnce(color, error);
      return MISSING_COLOR;
    }
  }

  /** A color source for a reference (hex parsed now; slot index resolved on first write). */
  source(ref: ColorRef): ColorSource {
    const constant = HEX.test(ref) ? hexToOklab(ref) : null;
    return { ref, constant, index: -1, layoutVersion: -1 };
  }

  /**
   * Writes the linear sRGB of a source from the Frame's interpolated Palette Vector into `out`.
   * A slot missing from the palette renders magenta and warns TAE4002 once per slot.
   */
  writeLinear(
    source: ColorSource,
    style: StyleState,
    framePalette: Readonly<Float64Array>,
    out: LinearColorTarget,
  ): void {
    let lab: Readonly<Float64Array> = source.constant ?? MISSING_LAB;
    let offset = 0;
    if (source.constant === null) {
      if (source.layoutVersion !== style.layoutVersion) {
        source.index = this.#indexOf(source.ref, style.paletteVector);
        source.layoutVersion = style.layoutVersion;
      }
      if (source.index >= 0 && source.index * 3 + 2 < framePalette.length) {
        lab = framePalette;
        offset = source.index * 3;
      }
    }
    oklabToLinearColor(lab, offset, out);
  }

  #indexOf(slot: string, palette: PaletteVectorView): number {
    const index = palette.indexOf(slot);
    if (index < 0) {
      this.#warnOnce(
        slot,
        styleErrors.unknownPaletteSlot({ slot, preset: "(active style)", candidates: [] }),
      );
    }
    return index;
  }

  #warnOnce(slot: string, error: ToyArtError): void {
    if (this.#warned.has(slot)) return;
    this.#warned.add(slot);
    this.#log.warn(error);
  }
}

const MISSING_LAB: Float64Array = hexToOklab(MISSING_COLOR);

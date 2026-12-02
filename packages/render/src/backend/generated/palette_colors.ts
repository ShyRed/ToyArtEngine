/**
 * Vertex colors of generated meshes (M11 contract §11.2, ADR 0078): a `MeshData` carries Palette
 * Slot indices and a shade per vertex, never colors. Render resolves the slots against the Frame's
 * interpolated Palette Vector and writes `color = OKLab(slot) with L × shade`, as linear sRGB.
 *
 * - {@link PaletteSlotTable}: the OKLab of one slot table, refreshed from the Palette Vector; it
 *   reports whether any slot moved, so a palette change (preset change, blend, zone) recolors the
 *   live geometries and never regenerates them. Unknown slots render the M03 fallback (magenta)
 *   and warn TAE4002 once per slot, through the shared {@link ColorResolver}.
 * - {@link writeVertexColors}: one slice of a geometry's color attribute (the apply queue slices
 *   colors by `GENERATION_APPLY_VERTICES`).
 *
 * Three-free.
 *
 * @module
 */

import type { StyleState } from "@toyart/style";
import { type ColorResolver, type ColorSource } from "../color_resolver.ts";
import { type LinearColorTarget, linearColorToOklab, oklabToLinearColor } from "../color_math.ts";

/** Smallest OKLab change of a slot that counts as a palette change (recolor). */
export const PALETTE_CHANGE_EPSILON = 1e-4;

/** The OKLab colors of one slot table (see the module doc). */
export class PaletteSlotTable {
  /** The slot names, in table order. */
  readonly slots: readonly string[];
  /** OKLab triples per slot, as last refreshed. */
  readonly labs: Float64Array;
  readonly #sources: readonly ColorSource[];
  readonly #colors: ColorResolver;
  readonly #linear: LinearColorTarget = { r: 0, g: 0, b: 0 };
  readonly #lab = new Float64Array(3);
  #refreshed = false;

  constructor(slots: readonly string[], colors: ColorResolver) {
    this.slots = slots;
    this.labs = new Float64Array(slots.length * 3);
    this.#colors = colors;
    this.#sources = slots.map((slot) => colors.source(slot));
  }

  /** Re-reads every slot from the Frame's Palette Vector; true when any slot changed. */
  refresh(style: StyleState, framePalette: Readonly<Float64Array>): boolean {
    let changed = !this.#refreshed;
    this.#refreshed = true;
    const labs = this.labs;
    for (let slot = 0; slot < this.#sources.length; slot++) {
      this.#colors.writeLinear(this.#sources[slot], style, framePalette, this.#linear);
      linearColorToOklab(this.#linear, this.#lab);
      for (let channel = 0; channel < 3; channel++) {
        const offset = slot * 3 + channel;
        if (Math.abs(labs[offset] - this.#lab[channel]) > PALETTE_CHANGE_EPSILON) changed = true;
        labs[offset] = this.#lab[channel];
      }
    }
    return changed;
  }
}

const scratchLab = new Float64Array(3);
const scratchLinear: LinearColorTarget = { r: 0, g: 0, b: 0 };

/**
 * Writes linear-sRGB vertex colors for vertices `[start, end)` into `out` (3 floats per vertex):
 * the OKLab of the vertex's slot from `labs`, lightness multiplied by its shade.
 */
export function writeVertexColors(
  slotIndices: Readonly<Uint8Array>,
  shade: Readonly<Float32Array>,
  labs: Readonly<Float64Array>,
  out: Float32Array,
  start: number,
  end: number,
): void {
  for (let vertex = start; vertex < end; vertex++) {
    const slot = slotIndices[vertex] * 3;
    scratchLab[0] = labs[slot] * shade[vertex];
    scratchLab[1] = labs[slot + 1];
    scratchLab[2] = labs[slot + 2];
    oklabToLinearColor(scratchLab, 0, scratchLinear);
    const offset = vertex * 3;
    out[offset] = scratchLinear.r;
    out[offset + 1] = scratchLinear.g;
    out[offset + 2] = scratchLinear.b;
  }
}

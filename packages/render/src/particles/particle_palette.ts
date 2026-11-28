/**
 * Particle colors at spawn (REN-15, M03 contract §9.3): Palette Slot → linear sRGB through the
 * current Palette Vector. Allocation-free while the style is unchanged.
 *
 * The slot of each particle comes from `particleColorSlot` (preset slots, missing ones from
 * `vfx.palette`). `vfx.palette` is a discrete field, so it is read from `style.preset` only when a
 * slot is actually missing, and cached per `style.version`. A slot no contributor defines resolves to
 * `MISSING_COLOR` (magenta), as everywhere else.
 *
 * @module
 */

import { hexToOklab, MISSING_COLOR, oklabToLinearSrgb, type StyleState } from "@toyart/style";
import { particleColorSlot } from "./particle_colors.ts";
import { PARTICLE_PRESETS, type ParticlePresetName } from "./particle_presets.ts";

const MISSING_OKLAB = hexToOklab(MISSING_COLOR);

/** Resolves particle colors against one World's style (see the module doc). */
export class ParticlePalette {
  #style: StyleState | null = null;
  #vfxPalette: readonly string[] = [];
  #vfxPaletteVersion = -1;
  readonly #hasSlot = (slot: string): boolean =>
    this.#style !== null && this.#style.paletteVector.indexOf(slot) >= 0;

  /**
   * Writes the linear sRGB color of particle `index` of a burst of `preset` into
   * `out[offset..offset+2]`.
   */
  colorOf(
    style: StyleState,
    preset: ParticlePresetName,
    index: number,
    out: Float32Array | number[],
    offset = 0,
  ): void {
    this.#style = style;
    const definition = PARTICLE_PRESETS[preset];
    const palette = style.paletteVector;
    let slot = particleColorSlot(definition, index, this.#hasSlot, NO_PALETTE);
    if (palette.indexOf(slot) < 0) {
      slot = particleColorSlot(definition, index, this.#hasSlot, this.#vfxPaletteOf(style));
    }
    const slotIndex = palette.indexOf(slot);
    if (slotIndex < 0) {
      oklabToLinearSrgb(MISSING_OKLAB[0], MISSING_OKLAB[1], MISSING_OKLAB[2], out, offset);
      return;
    }
    const values = palette.values;
    const base = slotIndex * 3;
    oklabToLinearSrgb(values[base], values[base + 1], values[base + 2], out, offset);
  }

  /** `vfx.palette` of the current style (materialized only when a slot is missing). */
  #vfxPaletteOf(style: StyleState): readonly string[] {
    if (style.version !== this.#vfxPaletteVersion) {
      this.#vfxPaletteVersion = style.version;
      this.#vfxPalette = style.preset.vfx.palette;
    }
    return this.#vfxPalette;
  }
}

const NO_PALETTE: readonly string[] = [];

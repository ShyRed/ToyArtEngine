/**
 * Which Palette Slot colors each particle of a burst (REN-15, M03 contract §9.3). Pure.
 *
 * A preset lists its Palette Slots (`collectBurst`: collectible, cream); particle `i` takes slot
 * `i mod n`. A slot the current palette lacks (the Storybook-only `flower-*` slots under Diorama, for
 * example) falls back to `vfx.palette`, cycled by the particle index; an empty preset list uses
 * `vfx.palette` directly.
 *
 * @module
 */

import type { ParticlePreset } from "./particle_presets.ts";

/** The Palette Slot of particle `index` of a burst of `preset`. */
export function particleColorSlot(
  preset: Readonly<ParticlePreset>,
  index: number,
  hasSlot: (slot: string) => boolean,
  vfxPalette: readonly string[],
): string {
  const colors = preset.colors;
  if (colors.length > 0) {
    const slot = colors[index % colors.length];
    if (hasSlot(slot) || vfxPalette.length === 0) return slot;
  }
  if (vfxPalette.length === 0) return colors.length > 0 ? colors[index % colors.length] : "cream";
  return vfxPalette[index % vfxPalette.length];
}

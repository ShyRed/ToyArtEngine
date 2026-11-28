/**
 * Materials of the procedural toys (M04 §11.6, §11.4): named `<family>_<part>`, tagged with
 * `extras.toyart.family` and `extras.toyart.color` (a Palette Slot id), base color from the
 * Diorama palette so viewers outside the engine show the intended colors.
 *
 * @module
 */

import type { Document, Material } from "@gltf-transform/core";
import { dioramaPreset } from "@toyart/style";

/** A toy material: glTF name, material family id and Palette Slot id. */
export interface ToyMaterialSpec {
  /** "<family>_<part>", e.g. "vinyl_body". */
  readonly name: string;
  /** A material family id (camelCase, e.g. "paintedMetal"). */
  readonly family: string;
  /** A Palette Slot id (e.g. "hero-primary"). */
  readonly color: string;
}

/** The hex color (#rrggbb) of a Diorama Palette Slot (throws for unknown slots). */
export function paletteHex(slot: string): string {
  const slots = dioramaPreset.palette.slots as Readonly<Record<string, string>>;
  if (!Object.hasOwn(slots, slot)) throw new Error(`Unknown Palette Slot "${slot}".`);
  return slots[slot];
}

/** sRGB channel (0..1) to linear. */
function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

/** The linear RGBA base color factor of a Palette Slot (glTF stores linear factors). */
export function paletteLinearRgba(slot: string): [number, number, number, number] {
  const hex = paletteHex(slot);
  const channel = (offset: number) =>
    srgbToLinear(parseInt(hex.slice(offset, offset + 2), 16) / 255);
  return [channel(1), channel(3), channel(5), 1];
}

/** Metallic factor of painted metal (asset-authoring: at most 0.3). */
const PAINTED_METAL_METALLIC = 0.2;

/** Creates the glTF material of `spec`. */
export function createToyMaterial(document: Document, spec: ToyMaterialSpec): Material {
  return document.createMaterial(spec.name)
    .setBaseColorFactor(paletteLinearRgba(spec.color))
    .setMetallicFactor(spec.family === "paintedMetal" ? PAINTED_METAL_METALLIC : 0)
    .setRoughnessFactor(spec.family === "felt" || spec.family === "wood" ? 0.9 : 0.5)
    .setExtras({ toyart: { family: spec.family, color: spec.color } });
}

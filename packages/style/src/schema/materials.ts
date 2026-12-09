/**
 * Schema of one Material Family entry of the `materials` section (STY-01, STY-08).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { STYLE_BAKE_RECIPES } from "../style_preset_sections/materials.ts";
import { ratio, seconds } from "./field_helpers.ts";

/** Fields of MaterialFamilyStyle. */
export const materialFamilyFields = {
  roughness: ratio("PBR roughness (a per-material uniform)."),
  metalness: ratio("PBR metalness (0 unless painted metal; at most 0.3)."),
  sheen: field.optional(field.object({
    amount: ratio("Sheen amount."),
    roughness: ratio("Sheen roughness."),
    lighten: ratio("How much lighter than the base color the sheen is (OKLab L fraction)."),
  }, { doc: "Velvety grazing-angle glow." })),
  clearcoat: field.optional(field.object({
    amount: ratio("Clearcoat amount."),
    roughness: ratio("Clearcoat roughness."),
  }, { doc: "Glossy top layer." })),
  transmission: field.optional(ratio("Transmission (gel water; unused in M03).")),
  wrap: field.optional(ratio("Overrides shading.wrap for this family.", 0.5)),
  microDetail: field.optional(field.object({
    recipe: field.string({
      maxLength: 64,
      doc: 'Detail recipe: FAMILY_DETAIL_RECIPE of the family or "none".',
    }),
    scale: field.number({ min: 0, max: 10, unit: "m", doc: "Feature size in world meters." }),
    strength: ratio("Detail strength; 1 = the documented amplitude."),
  }, { doc: "Procedural micro detail (PROC-12)." })),
  emissive: field.optional(field.object({
    intensity: field.number({ min: 0, max: 20, doc: "Emissive intensity (added to lit color)." }),
    pulsePeriodS: seconds("Pulse period; 0 = steady.", 60),
    pulseAmount: ratio("Pulse amount; 0 = steady."),
  }, { doc: "Emissive term, written to the bloom (emissive) channel." })),
  specularWeight: ratio("Toon/soft specular weight."),
  glazePooling: ratio("Glaze pooling in creases and toward the bottom."),
  bake: field.object({
    recipe: field.enum([...STYLE_BAKE_RECIPES, "none"], {
      default: "none",
      doc: 'Default Bake Recipe of the family, or "none".',
    }),
    strength: ratio("Albedo modulation strength of the bake; 0 = colour unchanged."),
    normalStrength: ratio("Normal perturbation strength of the bake."),
    tileM: field.number({
      default: 1,
      min: 0.05,
      max: 16,
      unit: "m",
      doc: "Metres per texture tile.",
    }),
  }, { doc: "Default Texture Bake of the family (M21, the pattern scale)." }),
  wear: field.optional(ratio("Edge-wear band strength from the mesh detail (M21); absent = 0.")),
} satisfies Fields;

/**
 * Schema of the `lighting` section (STY-01; M03 adds `blobShadow`).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { intensity, ratio } from "./field_helpers.ts";

/** Fields of LightingStyle. */
export const lightingFields = {
  key: field.object({
    color: field.hex({ doc: "Key light color." }),
    intensity: intensity("Key light intensity."),
    elevationDeg: field.number({
      min: 0,
      max: 90,
      unit: "deg",
      doc: "Angle of the direction toward the light above the horizon.",
    }),
    azimuthDeg: field.number({
      min: -180,
      max: 180,
      unit: "deg",
      doc: "From the camera's backward direction, positive toward the camera's left.",
    }),
    space: field.optional(
      field.enum(["camera", "world"], {
        doc: '"camera" (default) keeps the angle relative to the camera yaw; "world" locks it.',
      }),
    ),
  }, { doc: "Directional key light (sun or lamp); casts shadows." }),
  hemisphere: field.object({
    sky: field.hex({ doc: "Sky color." }),
    ground: field.hex({ doc: "Ground (bounce) color." }),
    intensity: intensity("Hemisphere fill intensity."),
  }, { doc: "Hemisphere fill light." }),
  ambient: field.object({
    color: field.hex({ doc: "Ambient floor color." }),
    intensity: intensity("Ambient floor intensity."),
  }, { doc: "Ambient floor so no surface goes below the minimum brightness." }),
  back: field.optional(field.object({
    color: field.hex({ doc: "Back light color." }),
    intensity: intensity("Back light intensity."),
    elevationDeg: field.number({ min: 0, max: 90, unit: "deg", doc: "Elevation." }),
    azimuthDeg: field.number({ min: -180, max: 180, unit: "deg", doc: "Azimuth." }),
  }, { doc: "Optional back light." })),
  shadows: field.object({
    enabled: field.boolean({ doc: "Shadows on or off (a weight on shadow.intensity)." }),
    strength: ratio("Shadow strength; the tint hue comes from palette.shadowTint."),
    minBrightness: ratio("Brightness floor in shadowed and unlit areas."),
    softnessTexels: field.number({
      min: 0,
      max: 16,
      unit: "px",
      doc: "PCF penumbra radius (light.shadow.radius).",
    }),
    aoStrength: ratio("Ambient occlusion tint strength; the hue comes from palette.aoTint."),
  }, { doc: "Shadow settings." }),
  blobShadow: field.object({
    opacity: ratio("Disc opacity at the center."),
    radiusScale: field.number({
      min: 0,
      max: 4,
      unit: "ratio",
      doc: "Disc radius as a multiple of the footprint width (larger of X and Z extents).",
    }),
  }, { doc: "Contact blob shadows under characters and props; never switched off by quality." }),
  environment: field.object({
    intensity: ratio("Diffuse weight of the SH probe on every Material Family.", 2),
    reflection: ratio("Weight of the glossy environment-map reflection.", 2),
  }, { doc: "Environment light (M21); 0/0 is the M03 look." }),
} satisfies Fields;

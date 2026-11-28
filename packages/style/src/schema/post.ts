/**
 * Schema of the `post` section (STY-01; M03 widens colors to StyleColor and adds temperature and
 * the stage DoF foreground start).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { ratio } from "./field_helpers.ts";

/** Fields of PostStyle. */
export const postFields = {
  ao: field.object({
    enabled: field.boolean({ doc: "Screen-space AO on or off (a weight)." }),
    radius: field.number({ min: 0, max: 5, unit: "m", doc: "AO radius." }),
    intensity: ratio("AO intensity (GTAO occlusion scale).", 2),
  }, { doc: "Ambient occlusion (GTAO)." }),
  bloom: field.object({
    enabled: field.boolean({ doc: "Bloom on or off (a weight)." }),
    threshold: field.number({ min: 0, max: 10, doc: "Threshold on the emissive channel." }),
    strength: ratio("Bloom strength.", 2),
    radius: ratio("Bloom radius."),
  }, { doc: "Bloom on emissives (the emissive MRT channel)." }),
  dof: field.variant("mode", {
    off: {},
    tiltShift: {
      focus: field.enum(["screen", "depth"], { doc: "Screen-space or depth-aware blur." }),
      center: ratio("Focus center, fraction of screen height."),
      band: ratio("Sharp band half-height, fraction of screen height.", 0.5),
      falloff: ratio("Band edge to max blur, fraction of screen height."),
      maxBlurPx: field.number({ min: 0, max: 32, unit: "px", doc: "Max blur radius at 1080p." }),
      highlightBoost: field.number({
        default: 1,
        min: 1,
        max: 2,
        doc: "Brightens blurred highlights.",
      }),
    },
    stage: {
      startDepth: field.number({ min: 0, max: 500, unit: "m", doc: "Background blur start." }),
      fullDepth: field.number({ min: 0, max: 500, unit: "m", doc: "Background blur maximum." }),
      maxBlurPx: field.number({ min: 0, max: 32, unit: "px", doc: "Max background blur." }),
      foregroundBlurPx: field.number({ min: 0, max: 32, unit: "px", doc: "Foreground blur." }),
      foregroundStart: field.number({
        min: 0,
        max: 500,
        unit: "m",
        doc: "Meters in front of z = 0 where foreground blur starts.",
      }),
    },
  }, { default: "off", doc: "Depth of field: off, Diorama tilt-shift or Storybook stage." }),
  grade: field.object({
    saturation: ratio("Saturation multiplier (OKLab chroma).", 2),
    contrast: ratio("Contrast multiplier around mid-grey L 0.6.", 2),
    lift: field.color({ default: "horizon", doc: "Shadow lift color (StyleColor)." }),
    liftAmount: ratio("Shadow lift amount."),
    gain: field.color({ default: "#FFFFFF", doc: "Highlight gain color (StyleColor)." }),
    gainAmount: ratio("Highlight gain amount."),
    temperature: field.number({ min: -1, max: 1, doc: "White balance; +0.04 = 4 % warm." }),
  }, { doc: "Color grade." }),
  vignette: field.object({
    intensity: ratio("Vignette intensity."),
    smoothness: ratio("Vignette smoothness."),
    color: field.color({ default: "ink", doc: "Vignette color (StyleColor; ink, never black)." }),
  }, { doc: "Vignette." }),
  grain: ratio("Film grain amount; 0 = off."),
} satisfies Fields;

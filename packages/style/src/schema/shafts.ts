/**
 * Schema of the `shafts` section (M21 contract §4.1, REN-34).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { ratio } from "./field_helpers.ts";

/** Fields of ShaftStyle. */
export const shaftFields = {
  strength: ratio("Shaft strength; 0 = no shafts.", 2),
  color: field.color({ default: "#FFF2D0", doc: "Shaft tint (StyleColor)." }),
  decay: field.number({
    default: 0.95,
    min: 0.9,
    max: 0.99,
    doc: "God-ray sample decay per step.",
  }),
  length: field.number({
    default: 0.5,
    min: 0.1,
    max: 1,
    unit: "ratio",
    doc: "God-ray blur length as a fraction of the screen.",
  }),
  motes: ratio("Drifting motes per shaft or per 10 m² of lit air."),
} satisfies Fields;

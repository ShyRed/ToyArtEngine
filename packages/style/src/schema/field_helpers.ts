/**
 * Small field builders shared by the Style Preset schema sections (internal).
 *
 * @module
 */

import { field } from "@toyart/core";

/** A 0..max fraction (default max 1). */
export function ratio(doc: string, max = 1) {
  return field.number({ min: 0, max, unit: "ratio", doc });
}

/** A light or effect intensity (physically based light units, 0..20). */
export function intensity(doc: string) {
  return field.number({ min: 0, max: 20, doc });
}

/** A duration in seconds, 0..max (default 10). */
export function seconds(doc: string, max = 10) {
  return field.number({ min: 0, max, unit: "s", doc });
}

/** A damped spring (stiffness, damping, mass). */
export function spring(doc: string) {
  return field.object({
    stiffness: field.number({ min: 0, max: 10_000, doc: "Spring stiffness (force per meter)." }),
    damping: field.number({ min: 0, max: 1_000, doc: "Damping (force per m/s)." }),
    mass: field.number({ default: 1, min: 0.001, max: 1_000, unit: "kg", doc: "Mass." }),
  }, { doc });
}

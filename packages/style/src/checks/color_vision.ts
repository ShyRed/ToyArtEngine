/**
 * Color-vision simulation for checklist item 6 (M03 contract §3.7) and the Colour Vision Modes
 * (M18 contract §13.2): Machado, Oliveira and Fernandes (2009), "A Physiologically-based Model for
 * Simulation of Color Vision Deficiency", at severity 1.0, applied in linear sRGB and clamped to
 * the gamut. Each matrix row sums to 1, so white and grays are unchanged. M18 adds tritanopia.
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import { linearToSrgb, srgbToLinear } from "../vector/oklab.ts";

/** The colour vision deficiencies the simulation knows (the Colour Vision Modes other than "off"). */
export type SimulatedColorVision = "protanopia" | "deuteranopia" | "tritanopia";

/** Row-major 3x3 matrices (linear RGB in -> linear RGB out). */
export const COLOR_VISION_MATRICES: Readonly<Record<SimulatedColorVision, readonly number[]>> = {
  protanopia: [
    0.152286,
    1.052583,
    -0.204868,
    0.114503,
    0.786281,
    0.099216,
    -0.003882,
    -0.048116,
    1.051998,
  ],
  deuteranopia: [
    0.367322,
    0.860646,
    -0.227968,
    0.280085,
    0.672501,
    0.047413,
    -0.01182,
    0.04294,
    0.968881,
  ],
  tritanopia: [
    1.255528,
    -0.076749,
    -0.178779,
    -0.078411,
    0.930809,
    0.147602,
    0.004733,
    0.691367,
    0.3039,
  ],
};

/** Machado et al. 2009 simulation at severity 1 in linear sRGB, clamped; returns a hex (pure). */
export function simulateColorVision(hex: Hex, kind: SimulatedColorVision): Hex {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = srgbToLinear(((value >> 16) & 0xff) / 255);
  const g = srgbToLinear(((value >> 8) & 0xff) / 255);
  const b = srgbToLinear((value & 0xff) / 255);
  const m = COLOR_VISION_MATRICES[kind];
  let text = "#";
  for (let row = 0; row < 3; row++) {
    const linear = m[row * 3] * r + m[row * 3 + 1] * g + m[row * 3 + 2] * b;
    const encoded = linearToSrgb(Math.min(1, Math.max(0, linear)));
    const byte = Math.round(Math.min(1, Math.max(0, encoded)) * 255);
    text += byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return text as Hex;
}

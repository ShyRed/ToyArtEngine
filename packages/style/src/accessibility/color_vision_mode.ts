/**
 * Colour Vision Modes (A11Y-02; M18 contract §3, §13.2, ADR 0121): the Local Settings value
 * `accessibility.colorVision`. Each mode other than "off" pushes the Style Layer
 * `colorVision.<mode>`, which overrides only the Signal Slots.
 *
 * @module
 */

/** A Colour Vision Mode: "off" or the colour vision deficiency the signal colours are set for. */
export type ColorVisionMode = "off" | "protanopia" | "deuteranopia" | "tritanopia";

/** Every {@link ColorVisionMode}, "off" first. */
export const COLOR_VISION_MODES: readonly ColorVisionMode[] = /* @__PURE__ */ Object.freeze([
  "off",
  "protanopia",
  "deuteranopia",
  "tritanopia",
]);

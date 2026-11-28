/**
 * Shading section of a Style Preset (M01 contract §4, M03 §3.1).
 *
 * @module
 */

/** Diffuse model: soft wrap or toon bands. */
export interface ShadingStyle {
  /** The renderer turns this into the weight toonMix (soft = 0, toon = 1). */
  mode: "soft" | "toon";
  /** Half-Lambert wrap, 0–0.5. */
  wrap: number;
  /** Toon only. */
  bands?: { thresholds: number[]; values: number[]; softness: number };
  specular?: { threshold: number; softness: number; intensity: number };
  /** OKLab L offsets. */
  gradient: { top: number; bottom: number; hueShiftDeg: number };
  /** Painted edge highlight on convex edges, OKLab L (principles.md §6: +0.04). */
  edgeHighlight: number;
}

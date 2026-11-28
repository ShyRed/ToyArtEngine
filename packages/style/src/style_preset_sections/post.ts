/**
 * Post section of a Style Preset (M01 contract §4, M03 §3.1).
 *
 * @module
 */

import type { StyleColor } from "../style_color.ts";

/** Post effects. */
export interface PostStyle {
  ao: { enabled: boolean; radius: number; intensity: number };
  /** threshold applies to the emissive MRT channel (M03 §8.1), not to the lit color. */
  bloom: { enabled: boolean; threshold: number; strength: number; radius: number };
  dof:
    | { mode: "off" }
    | {
      /** Diorama, see diorama.md "Tilt-shift and post FX". */
      mode: "tiltShift";
      focus: "screen" | "depth";
      /** Focus center, fraction of screen height. */
      center: number;
      /** Sharp band half-height, fraction of screen height. */
      band: number;
      /** Fraction of screen height. */
      falloff: number;
      /** At 1080p. */
      maxBlurPx: number;
      highlightBoost: number;
    }
    | {
      /** Storybook: sharp gameplay plane, blurred foreground and background. */
      mode: "stage";
      /** Meters behind z = 0 where background blur starts. */
      startDepth: number;
      /** Meters behind z = 0 where it reaches maxBlurPx. */
      fullDepth: number;
      maxBlurPx: number;
      foregroundBlurPx: number;
      /** Meters in front of z = 0 where foreground blur starts (storybook.md L0: +3 m). */
      foregroundStart: number;
    };
  grade: {
    saturation: number;
    contrast: number;
    lift: StyleColor;
    liftAmount: number;
    gain: StyleColor;
    gainAmount: number;
    /** White balance, -1..1; +0.04 = "+4 % warm" (diorama.md). rgb *= w / luminance(w), w = (1+t, 1, 1-t). */
    temperature: number;
  };
  /** color = ink, never black. */
  vignette: { intensity: number; smoothness: number; color: StyleColor };
  /** 0 = off. */
  grain: number;
}

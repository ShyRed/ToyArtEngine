/**
 * Lighting section of a Style Preset (M01 contract §4, M03 §3.1).
 *
 * @module
 */

import type { Hex } from "@toyart/core";

/** Key, hemisphere, ambient and optional back light, plus shadow settings. */
export interface LightingStyle {
  /**
   * elevationDeg: angle of the direction toward the light above the horizon.
   * azimuthDeg: from the camera's backward direction, positive toward the camera's left (principles.md §4).
   * space: "camera" (default) keeps the angle relative to the camera yaw; "world" locks it to world axes.
   */
  key: {
    color: Hex;
    intensity: number;
    elevationDeg: number;
    azimuthDeg: number;
    space?: "camera" | "world";
  };
  hemisphere: { sky: Hex; ground: Hex; intensity: number };
  ambient: { color: Hex; intensity: number };
  back?: { color: Hex; intensity: number; elevationDeg: number; azimuthDeg: number };
  shadows: {
    /** Shadow maps on or off (a weight: style fades shadow.intensity, never toggles castShadow). */
    enabled: boolean;
    /** shadowStrength, 0.30–0.65 (tint hue comes from palette.shadowTint). */
    strength: number;
    /** 0.45–0.70. */
    minBrightness: number;
    /** PCF light.shadow.radius. */
    softnessTexels: number;
    /** 0.30–0.80 (tint hue comes from palette.aoTint); the AO tint strength of the AO stage. */
    aoStrength: number;
  };
  /** Contact blob shadows under characters and props (REN-11); never switched off by quality. */
  blobShadow: BlobShadowStyle;
  /** Environment light: SH probe diffuse and environment-map reflection (M21 §4.1, REN-33). */
  environment: EnvironmentLightStyle;
}

/** Weights of the environment light (M21 contract §4.1, §5). 0/0 = the M03 look. */
export interface EnvironmentLightStyle {
  /** Diffuse weight of the SH probe on every Material Family, 0–2. */
  intensity: number;
  /** Weight of the glossy reflection of the environment map, 0–2 (per family × specularWeight). */
  reflection: number;
}

/** Blob shadow look (M03 §7.4). */
export interface BlobShadowStyle {
  /** Disc opacity at the center, 0..1. Diorama 0.35, Storybook 0.40. */
  opacity: number;
  /**
   * Disc radius as a multiple of the footprint width, the larger of the X and Z extents
   * (principles.md §4 "radius 0.6x footprint"; §7.4). 0.6.
   */
  radiusScale: number;
}

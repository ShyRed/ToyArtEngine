/**
 * Sky, fog and Parallax Layer sections of a Style Preset (M03 contract §3.1; REN-21, REN-22).
 *
 * @module
 */

import type { StyleColor } from "../style_color.ts";

/** Sky gradient, sun disc and procedural clouds (REN-21). */
export interface SkyStyle {
  /** Gradient colors (blended in OKLab). */
  zenith: StyleColor;
  horizon: StyleColor;
  ground: StyleColor;
  /**
   * false: gradient by world view direction (Diorama); true: by screen height, top = zenith,
   * bottom = horizon (Storybook L6 backdrop). Blends as a weight.
   */
  screenSpace: boolean;
  /**
   * Sun disc in its own direction, camera-relative like the key light (azimuth from the camera's
   * backward direction, so 180 = straight ahead of the camera; elevation above the horizon).
   */
  sun: {
    enabled: boolean;
    color: StyleColor;
    sizeDeg: number;
    intensity: number;
    azimuthDeg: number;
    elevationDeg: number;
  };
  /** Procedural noise clouds in the sky gradient (cutout clouds are Paper Cutouts, not this). */
  clouds: { coverage: number; scale: number; speed: number; color: StyleColor };
}

/** Distance and height fog (REN-22). */
export interface FogStyle {
  /** Fog color (both presets: "horizon"). */
  color: StyleColor;
  /** View distance where range fog starts / reaches maxOpacity, meters. */
  near: number;
  far: number;
  /** 0 = no fog at all (both factors scaled by it). */
  maxOpacity: number;
  /** Height fog: density per meter below baseHeight, falloff per meter above it. 0 = off. */
  heightDensity: number;
  heightFalloff: number;
  baseHeight: number;
  /** 0–1: how far height and distance haze reach into the sky (M21 §4.1); 0 = the M03 sky. */
  skyAmount: number;
}

/** One Parallax Layer's atmospheric look (storybook.md "Parallax layers"). */
export interface ParallaxLayerStyle {
  /** OKLab mix toward palette.horizon, 0..1. */
  tint: number;
  /** OKLab L offset added after tinting. */
  lightness: number;
  /** Contrast around the layer's mean lightness, 1 = unchanged. */
  contrast: number;
}

/** L0 (foreground) .. L5 (clouds); L6 (sky backdrop) is `sky`. */
export interface ParallaxStyle {
  l0: ParallaxLayerStyle;
  l1: ParallaxLayerStyle;
  l2: ParallaxLayerStyle;
  l3: ParallaxLayerStyle;
  l4: ParallaxLayerStyle;
  l5: ParallaxLayerStyle;
}

/**
 * Test fixture: the Style Preset sections render reads (palette, lighting, shading, materials, rim,
 * camera), with the Diorama values from the M01 contract §4 table. Render's headless tests use it
 * so they do not depend on the full preset in `@toyart/style`.
 *
 * @module
 */

import type { StylePreset } from "@toyart/style";

/** The M01 family subset render reads (the M03 fields come from the full preset when needed). */
const families: Record<string, { roughness: number; metalness: number; wrap?: number }> = {
  vinyl: { roughness: 0.4, metalness: 0, wrap: 0.25 },
  glossyPlastic: { roughness: 0.25, metalness: 0, wrap: 0.1 },
  clay: { roughness: 0.82, metalness: 0, wrap: 0.4 },
  felt: { roughness: 0.95, metalness: 0, wrap: 0.35 },
  wood: { roughness: 0.5, metalness: 0, wrap: 0.1 },
  ceramic: { roughness: 0.22, metalness: 0, wrap: 0.05 },
  fabric: { roughness: 0.9, metalness: 0, wrap: 0.3 },
  paper: { roughness: 0.9, metalness: 0, wrap: 0.2 },
  gelWater: { roughness: 0.08, metalness: 0 },
  collectible: { roughness: 0.15, metalness: 0.1, wrap: 0.05 },
  emissive: { roughness: 0.5, metalness: 0 },
};

/** A fresh copy of the fixture, so a test may change it. */
export function dioramaStyleFixture(): StylePreset {
  const sections = {
    id: "diorama",
    version: 1 as const,
    palette: {
      slots: { cream: "#FFF4E0", coral: "#FF7B6B", "felt-grass": "#76C255" },
      ink: "#3B3552",
      shadowTint: "#5A5B9E",
      aoTint: "#6B5A8E",
      sky: "#CFE4FF",
      horizon: "#DCEAF8",
      bounce: "#E9D3B4",
    },
    lighting: {
      key: {
        color: "#FFF0D9",
        intensity: 2.2,
        elevationDeg: 55,
        azimuthDeg: 35,
        space: "camera" as const,
      },
      hemisphere: { sky: "#CFE4FF", ground: "#E9D3B4", intensity: 1.0 },
      ambient: { color: "#F2E8FF", intensity: 0.15 },
      shadows: {
        enabled: true,
        strength: 0.45,
        minBrightness: 0.58,
        softnessTexels: 3,
        aoStrength: 0.65,
      },
    },
    shading: {
      mode: "soft" as const,
      wrap: 0.3,
      specular: { threshold: 0.92, softness: 0.04, intensity: 0.25 },
      gradient: { top: 0.06, bottom: -0.1, hueShiftDeg: 8 },
    },
    materials: structuredClone(families),
    rim: { power: 3.0, intensity: 0.35, color: "#EAF4FF" },
    camera: {
      projection: "perspective" as const,
      pitchDeg: 52,
      yawDeg: 0,
      rollDeg: 0,
      fovDeg: 22,
      distance: 28,
      lookAhead: 1.2,
      follow: { stiffness: 120, damping: 20, mass: 1 },
      near: 1,
      far: 120,
      deadZone: { width: 1.0, depth: 0.6 },
      targetHeight: 0.5,
    },
  };
  // The sections render never reads (outline, post, animation, ...) are left out on purpose.
  return sections as unknown as StylePreset;
}

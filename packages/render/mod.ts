/**
 * @toyart/render: Turns ECS component data into pixels with the three.js WebGPURenderer (automatic
 * WebGL2 fallback).
 *
 * Responsibilities:
 * - Renderer setup, resize handling and quality presets (`low` for mobile up to `high`).
 * - Cameras: free 3D, three-quarter top-down and side-scroller rigs.
 * - TSL node materials for the toon look, outlines and rim light, post effects, all driven by
 *   `@toyart/style` data.
 * - Render sync systems that derive `Object3D`s from components every frame.
 * - Floating-origin rendering: objects are placed relative to the current origin (float32-safe),
 *   shifted in one step on recenter.
 * - Paper-craft cutout renderable (flat card with edge thickness and outline).
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const renderInfo: PackageInfo = {
  name: "@toyart/render",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/style"],
};

/**
 * @toyart/assets: Loading, registering and hot-reloading imported and authored assets.
 *
 * Responsibilities:
 * - Asset registry with stable asset ids and reference counting.
 * - Loaders: glTF/GLB (skinned + animations, Meshopt and Draco), PNG/JPG/WebP/KTX2 (Basis),
 *   OGG/MP3/WAV, MIDI.
 * - JSON assets written by the editor: levels, prefabs, procedural recipes.
 * - Import pipeline (validation, metadata) and hot reload in dev builds.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const assetsInfo: PackageInfo = {
  name: "@toyart/assets",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};

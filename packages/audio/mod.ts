/**
 * @toyart/audio: Web Audio playback: mixer, spatial sound, music and MIDI.
 *
 * Responsibilities:
 * - Mixer with buses (master, music, sfx, ambient, ui) and per-bus volume.
 * - Spatial audio for entities, relative to the listener and the floating origin.
 * - Music playback with adaptive layers and crossfades.
 * - MIDI playback through the procedural synth from `@toyart/procgen`.
 * - Apply the "audio feel" settings from `@toyart/style`.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const audioInfo: PackageInfo = {
  name: "@toyart/audio",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/style", "@toyart/procgen"],
};

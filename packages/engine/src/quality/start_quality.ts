/**
 * The start Quality of `quality: "auto"` (PERF-08; M18 contract §8.3, ADR 0119), picked from the
 * Capability Report: `low` with a coarse pointer or at most {@link LOW_MEMORY_GB} of device memory;
 * `medium` when the renderer uses WebGL2 on a fine pointer; else `high`. `?quality=` and a stored
 * setting win as before (the callers apply them).
 *
 * createGame picks before the renderer exists with the backend it predicts
 * ({@link predictBackend}); start() picks again with the backend the renderer actually got and
 * corrects the level when nothing else chose it. Since M21 (§3.3) the pick is always one of
 * `AUTO_QUALITY_LEVELS`: never `ultra`, which only the Player chooses.
 *
 * Internal module.
 *
 * @module
 */

import { QUALITY_LEVELS, type QualityLevel, type RendererPreference } from "@toyart/render";
import type { PlatformCapabilities } from "../platform/platform_service.ts";

/** Device memory at or below this starts on `low`, GB (navigator.deviceMemory buckets). */
export const LOW_MEMORY_GB = 4;

/** What the pick reads of the Capability Report. */
export type StartQualityInput = Pick<
  PlatformCapabilities,
  "coarsePointer" | "deviceMemoryGb" | "backend"
>;

/** The start level for these capabilities. */
export function pickStartQuality(capabilities: StartQualityInput): QualityLevel {
  const memory = capabilities.deviceMemoryGb;
  if (capabilities.coarsePointer || (memory !== null && memory <= LOW_MEMORY_GB)) return "low";
  if (capabilities.backend === "webgl2") return "medium";
  return "high";
}

/**
 * The backend a renderer with this preference is assumed to use before it starts: WebGL2 when
 * forced, else WebGPU (a fallback to WebGL2 is corrected by {@link correctedStartQuality}).
 */
export function predictBackend(preference: RendererPreference): "webgpu" | "webgl2" {
  return preference === "webgl2" ? "webgl2" : "webgpu";
}

/**
 * The level start() switches to once the Capability Report is complete, or null to keep `current`:
 * only while `quality: "auto"` still rules (`autoQuality` on) and the level is still the one
 * createGame picked (`predicted`), never upward.
 */
export function correctedStartQuality(
  capabilities: StartQualityInput,
  current: QualityLevel,
  predicted: QualityLevel,
  autoQuality: boolean,
): QualityLevel | null {
  if (!autoQuality || current !== predicted) return null;
  const picked = pickStartQuality(capabilities);
  return QUALITY_LEVELS.indexOf(picked) < QUALITY_LEVELS.indexOf(current) ? picked : null;
}

/**
 * The seam to render's generated content (M11 contract §11.7, §12.1): render's browser Plugin registers the
 * Resource `generatedContent` (`{ whenIdle(); stats() }`, stats = `RenderStats.generated`). A Game
 * without it (headless, no render Plugin) simply has no generated content to wait for.
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { GeneratedContentApi, GeneratedContentStats } from "@toyart/render";

export type { GeneratedContentStats };

/** The Resource `generatedContent` as the engine uses it. */
export type GeneratedContentSource = GeneratedContentApi;

/** Name of render's Resource. */
export const GENERATED_CONTENT_RESOURCE = "generatedContent";

/** All counters 0: a Game without generated content. */
export const NO_GENERATED_CONTENT: GeneratedContentStats = /* @__PURE__ */ Object.freeze({
  batches: 0,
  instances: 0,
  visibleInstances: 0,
  staticBatches: 0,
  pendingJobs: 0,
  appliedJobs: 0,
});

/** Render's `generatedContent` Resource, or null when the Game has none (headless). */
export function generatedContentOf(world: World): GeneratedContentSource | null {
  const registered = world.registry.resources().some((resource) =>
    resource.name === GENERATED_CONTENT_RESOURCE
  );
  return registered ? world.resource(GENERATED_CONTENT_RESOURCE) : null;
}

/** Render's counters, or {@link NO_GENERATED_CONTENT}. */
export function generatedContentStats(world: World): GeneratedContentStats {
  return generatedContentOf(world)?.stats() ?? NO_GENERATED_CONTENT;
}

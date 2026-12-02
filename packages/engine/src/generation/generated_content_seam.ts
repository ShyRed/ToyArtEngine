/**
 * The seam to render's generated content (M11 contract §11.7, §12.1): render registers a Resource
 * `generatedContent` (`{ whenIdle(); stats() }`, stats = `RenderStats.generated`) when it draws
 * generated content. The engine reads it structurally by name, so it never imports render
 * internals, and a Game without it (no render backend) simply has no generated content to wait for.
 *
 * Internal module.
 *
 * @module
 */

import type { World } from "@toyart/core";

/** `RenderStats.generated`: render's counters of generated content (M11 §11.7). */
export interface GeneratedContentStats {
  /** Instanced batches (one per mesh key and part per owning Entity). */
  readonly batches: number;
  /** Instances in those batches. */
  readonly instances: number;
  /** Instances drawn after the Quality Preset's decor density. */
  readonly visibleInstances: number;
  /** Static Batches (one per Chunk and Material Family). */
  readonly staticBatches: number;
  /** Jobs render submitted that have not been applied yet. */
  readonly pendingJobs: number;
  /** Results applied since start. */
  readonly appliedJobs: number;
}

/** The Resource `generatedContent` as the engine uses it. */
export interface GeneratedContentSource {
  /** Resolves when no job is pending and no result waits to be applied. */
  whenIdle(): Promise<void>;
  /** The current counters. */
  stats(): GeneratedContentStats;
}

/** Name of render's Resource. */
export const GENERATED_CONTENT_RESOURCE = "generatedContent";

/** All counters 0: a Game without generated content. */
export const NO_GENERATED_CONTENT: GeneratedContentStats = Object.freeze({
  batches: 0,
  instances: 0,
  visibleInstances: 0,
  staticBatches: 0,
  pendingJobs: 0,
  appliedJobs: 0,
});

/** Render's `generatedContent` Resource, or null when the Game has none. */
export function generatedContentOf(world: World): GeneratedContentSource | null {
  const registered = world.registry.resources().some((resource) =>
    resource.name === GENERATED_CONTENT_RESOURCE
  );
  if (!registered) return null;
  // Looked up by name: the Resource type belongs to render, which the engine reads structurally.
  const read = world.resource as unknown as (this: World, name: string) => unknown;
  return read.call(world, GENERATED_CONTENT_RESOURCE) as GeneratedContentSource;
}

/** Render's counters, or {@link NO_GENERATED_CONTENT}. */
export function generatedContentStats(world: World): GeneratedContentStats {
  return generatedContentOf(world)?.stats() ?? NO_GENERATED_CONTENT;
}

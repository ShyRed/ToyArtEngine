/**
 * The Generation Pool size rule (M11 contract §7): an integer in 0..MAX_GENERATION_WORKERS, and
 * the default size from the Capability Report (M23 §9.2). A separate module so the Plugin and the
 * engine can check and pick `generationWorkers` at startup without loading the pool.
 *
 * @module
 */

import { startupErrors } from "../startup_errors.ts";

/** Most workers a pool starts. */
export const MAX_GENERATION_WORKERS = 4;

/**
 * Throws TAE7916 naming `site` unless `size` is undefined (the default) or an integer in
 * 0..{@link MAX_GENERATION_WORKERS}.
 */
export function checkGenerationPoolSize(size: number | undefined, site: string): void {
  if (size === undefined) return;
  if (Number.isInteger(size) && size >= 0 && size <= MAX_GENERATION_WORKERS) return;
  throw startupErrors.invalidGenerationPoolSize({
    site,
    size: String(size),
    max: MAX_GENERATION_WORKERS,
  });
}

/** What {@link generationPoolSize} reads of the Capability Report (`game.platform.capabilities`). */
export interface GenerationPoolCapabilities {
  /** Logical cores (`navigator.hardwareConcurrency`); 0 or missing counts as 2. */
  readonly hardwareConcurrency: number;
  /** `navigator.deviceMemory` in GB, or null where the browser does not report it. */
  readonly deviceMemoryGb: number | null;
}

/** The core count assumed when the browser reports none. */
const UNKNOWN_CORES = 2;
/** From this many cores the pool leaves two cores to the page (main thread and compositor). */
const LEAVE_TWO_CORES_FROM = 6;
/** Device memory (GB) at or below which the pool runs at most two workers. */
const LOW_MEMORY_GB = 4;
/** Device memory (GB) at or below which the pool runs one worker. */
const VERY_LOW_MEMORY_GB = 2;

/**
 * Worker count from the Capability Report (M23 §9.2). Pure. `cores − 1` up to 5 cores, `cores − 2`
 * from 6, clamped to 1..{@link MAX_GENERATION_WORKERS}; then at most 2 with ≤ 4 GB of device
 * memory and 1 with ≤ 2 GB. A missing core count counts as 2.
 */
export function generationPoolSize(capabilities: GenerationPoolCapabilities): number {
  const reported = capabilities.hardwareConcurrency;
  const cores = Number.isFinite(reported) && reported >= 1 ? Math.floor(reported) : UNKNOWN_CORES;
  const spare = cores < LEAVE_TWO_CORES_FROM ? cores - 1 : cores - 2;
  let size = Math.min(MAX_GENERATION_WORKERS, Math.max(1, spare));
  const memory = capabilities.deviceMemoryGb;
  if (memory !== null && memory <= VERY_LOW_MEMORY_GB) size = Math.min(size, 1);
  else if (memory !== null && memory <= LOW_MEMORY_GB) size = Math.min(size, 2);
  return size;
}

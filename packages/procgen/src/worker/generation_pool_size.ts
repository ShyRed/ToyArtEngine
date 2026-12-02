/**
 * The Generation Pool size rule (M11 contract §7): an integer in 0..MAX_GENERATION_WORKERS. A
 * separate module so the Plugin can check `generationWorkers` at startup without loading the pool.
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

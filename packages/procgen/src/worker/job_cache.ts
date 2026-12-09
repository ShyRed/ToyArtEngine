/**
 * Generation Pool results in the Generation Cache (M21 contract §11.3, namespace `job`; PERF-14):
 * a job's key is the sha-256 of its bytes (`value_codec.ts`) plus the ids of the Generators it
 * runs, so a warm load answers its jobs from the cache without starting a worker.
 *
 * Only jobs whose Generators all ship with the engine are cached (merges run engine code only):
 * their code changes only with the engine version, which every Generation Cache key carries. A
 * Game Generator's code is in no key, so its jobs always run.
 *
 * @module
 */

import type { GeneratorRegistry } from "../generator_registry.ts";
import { decodeCacheValue, encodeCacheValue } from "../cache/value_codec.ts";
import type { GenerationJob, GenerationResult } from "./generation_job.ts";
import { generatorsOfJob } from "./job_generators.ts";

/**
 * The cache key of `job`, or null when it is not cached: it runs a Generator outside
 * `cacheable` (`name@version` ids), or the codec cannot represent it.
 */
export async function jobCacheKey(
  job: GenerationJob,
  generators: GeneratorRegistry,
  cacheable: ReadonlySet<string>,
): Promise<string | null> {
  const ids = generatorsOfJob(job, generators);
  if (ids.some((id) => !cacheable.has(id))) return null;
  const bytes = encodeCacheValue(job);
  if (bytes === null) return null;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let hex = "";
  for (const byte of digest) hex += byte.toString(16).padStart(2, "0");
  return `${job.kind}|${ids.join(",")}|${hex}`;
}

/** The bytes of a job's result, or null when the codec cannot represent it. */
export function encodeJobResult(result: GenerationResult): Uint8Array | null {
  return encodeCacheValue(result);
}

/** The cached result of `job`, or null when `bytes` hold no result of its kind. */
export function decodeJobResult(bytes: Uint8Array, job: GenerationJob): GenerationResult | null {
  const value = decodeCacheValue(bytes) as { readonly kind?: unknown } | null;
  if (value === null || typeof value !== "object" || value.kind !== job.kind) return null;
  return value as GenerationResult;
}

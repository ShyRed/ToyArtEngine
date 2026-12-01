/**
 * TAE8107 errors with a field path. Low-level readers throw with an empty path; generated code
 * prepends one segment per level as the error unwinds, so the success path never builds strings.
 *
 * @module
 */

import { isToyArtError, type ToyArtError } from "@toyart/core";
import { realtimeErrors } from "../realtime/realtime_errors.ts";

/** A TAE8107 error at `path` (may be empty) and byte `offset` (null for JSON). */
export function invalidMessage(path: string, offset: number | null, reason: string): ToyArtError {
  return realtimeErrors.invalidMessage({ path, offset, reason });
}

/**
 * Re-throws `error` with `segment` prepended to its path: a field name (`"transform"`) or an array
 * index (`3` → `[3]`). Errors other than TAE8107 pass through unchanged.
 */
export function withPathSegment(error: unknown, segment: string | number): unknown {
  if (segment === "" || !isToyArtError(error, "TAE8107")) return error;
  const details = error.details as { path?: unknown; offset?: unknown; reason?: unknown };
  const inner = typeof details.path === "string" ? details.path : "";
  const head = typeof segment === "number" ? `[${segment}]` : segment;
  const path = inner === "" ? head : inner.startsWith("[") ? head + inner : `${head}.${inner}`;
  return invalidMessage(
    path,
    typeof details.offset === "number" ? details.offset : null,
    typeof details.reason === "string" ? details.reason : error.what,
  );
}

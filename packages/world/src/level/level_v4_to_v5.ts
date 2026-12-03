/**
 * The Level 4 -> 5 migration (M13 §4): format v5 adds `settings.openWorld` (an Open World setting or
 * null). v4 had no such key, so only the version changes (the migration runner writes the new
 * `formatVersion`).
 *
 * @module
 */

import type { DocumentMigration } from "@toyart/assets";

/** Level format v5: `settings.openWorld` may make the Level an Open World; the body is unchanged. */
export const levelV4ToV5: DocumentMigration = {
  from: 4,
  doc: "Level settings.openWorld may make the Level an Open World { rings, bounds, seaLevel }",
  migrate(body: Record<string, unknown>): Record<string, unknown> {
    return { ...body };
  },
};

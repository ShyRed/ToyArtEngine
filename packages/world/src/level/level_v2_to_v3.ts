/**
 * The Level 2 -> 3 migration (M08 §13.1): format v3 adds the optional settings `bounds`,
 * `killPlaneY`, `cameraRig`, `music` and `spawnPoint`. No field is required, so only the version
 * changes (the migration runner writes the new `formatVersion`).
 *
 * @module
 */

import type { DocumentMigration } from "@toyart/assets";

/** Level format v3: new optional settings; the body is unchanged. */
export const levelV2ToV3: DocumentMigration = {
  from: 2,
  doc: "Level settings gain bounds, killPlaneY, cameraRig, music and spawnPoint (all optional)",
  migrate(body: Record<string, unknown>): Record<string, unknown> {
    return { ...body };
  },
};

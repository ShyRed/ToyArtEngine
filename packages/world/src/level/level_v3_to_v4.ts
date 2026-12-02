/**
 * The Level 3 -> 4 migration (M12 §5.1): format v4 gives `settings.recipe` its meaning (a
 * {@link LevelRecipeSetting} or null). v3 allowed only an absent or null recipe, which stays as it
 * is, so only the version changes (the migration runner writes the new `formatVersion`).
 *
 * @module
 */

import type { DocumentMigration } from "@toyart/assets";

/** Level format v4: `settings.recipe` may hold a Level Recipe; the body is unchanged. */
export const levelV3ToV4: DocumentMigration = {
  from: 3,
  doc: "Level settings.recipe may hold a Level Recipe { name, seed, overrides } (null stays null)",
  migrate(body: Record<string, unknown>): Record<string, unknown> {
    return { ...body };
  },
};

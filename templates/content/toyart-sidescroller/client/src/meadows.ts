/**
 * The three meadow Levels in play order and their names in the String Table. Each Level's portal
 * leads to the next one (`content/levels/meadow-N.level.json`, `levelPortal.level`), and the last
 * one leads back to the first.
 *
 * @module
 */

/** The Level Asset IDs in play order. */
export const MEADOW_LEVELS = ["level.meadow-1", "level.meadow-2", "level.meadow-3"] as const;

/** The item id of a coin (a row of `content/tables/items.table.json`). */
export const COIN_ITEM = "coin";

/**
 * The String Table key of a Level's name: `level.meadow-2` (or the Room's Level key `meadow-2`)
 * → `levels.meadow2`.
 */
export function levelTitleKey(level: string): string {
  const name = level.replace(/^level\./, "").replace(/[^A-Za-z0-9]/g, "");
  return `levels.${name}`;
}

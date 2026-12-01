/**
 * The loader behind `game.tables.get` (M10 contract §13.3): loads one `dataTable` Asset, checks every
 * row with the descriptor and keys the rows; any problem is TAE8118 listing them all. Loaded
 * dynamically by `game_tables.ts` on the first `get`.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import { isToyArtError, type ValidationProblem } from "@toyart/core";
import { type DataTableDescriptor, realtimeErrors } from "@toyart/net";
import type { TableDocument } from "./table_format.ts";

/** Loads, checks and keys one table. */
export async function loadTable(
  assets: AssetRegistry,
  table: DataTableDescriptor<unknown>,
): Promise<ReadonlyMap<string, unknown>> {
  const fail = (reason: string, problems: ValidationProblem[] = []) =>
    realtimeErrors.dataTableInvalid(
      { table: table.name, assetId: table.assetId, reason },
      problems,
    );
  await assets.ready;
  if (!assets.has(table.assetId)) throw fail("the Asset Manifest has no such Asset");
  let document: Readonly<TableDocument>;
  try {
    document = await assets.document<TableDocument>(table.assetId);
  } catch (error) {
    const reason = isToyArtError(error) ? `${error.code}: ${error.what}` : String(error);
    throw fail(`the document did not load (${reason})`);
  }
  return rowsByKey(table, document, fail);
}

/** The checked rows of `document` by key; throws `fail(...)` listing every problem. */
export function rowsByKey<Row>(
  table: DataTableDescriptor<Row>,
  document: Readonly<TableDocument>,
  fail: (reason: string, problems: ValidationProblem[]) => Error,
): ReadonlyMap<string, Row> {
  const problems: ValidationProblem[] = [];
  const rows = new Map<string, Row>();
  document.rows.forEach((value, index) => {
    const path = `rows[${index}]`;
    const row = table.parseRow(value, path, problems);
    if (row === null) return;
    const key = (row as Record<string, unknown>)[table.key];
    if (typeof key !== "string") {
      problems.push({ path: `${path}.${table.key}`, message: "the key field must be a string" });
    } else if (rows.has(key)) {
      problems.push({ path: `${path}.${table.key}`, message: `duplicate key "${key}"` });
    } else {
      rows.set(key, row);
    }
  });
  if (problems.length > 0) {
    throw fail(`${problems.length} row problem${problems.length === 1 ? "" : "s"}`, problems);
  }
  return rows;
}

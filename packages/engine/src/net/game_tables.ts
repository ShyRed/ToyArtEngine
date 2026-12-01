/**
 * `game.tables` (M10 contract §13.3): loads a `dataTable` Asset through the Asset registry, checks
 * every row against the Game protocol's row struct (`DataTableDescriptor.parseRow`) and keys the
 * rows by the descriptor's key field. Results are cached per Asset ID and refreshed when the Asset
 * changes (hot reload). Any problem (the Asset is missing or fails to load, a row fails its
 * struct, a key repeats) rejects with TAE8118 listing every problem. Works offline: tables never
 * depend on the connection.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import { isToyArtError, type ValidationProblem } from "@toyart/core";
import { type DataTableDescriptor, realtimeErrors } from "@toyart/net";
import type { GameTables } from "./game_actions.ts";
import type { TableDocument } from "./table_format.ts";

/** `game.tables` over `assets`. */
export function createGameTables(assets: AssetRegistry): GameTables {
  const cache = new Map<string, Promise<ReadonlyMap<string, unknown>>>();
  assets.onChange((change) => void cache.delete(change.id));
  return {
    get<Row>(table: DataTableDescriptor<Row>): Promise<ReadonlyMap<string, Row>> {
      let rows = cache.get(table.assetId);
      if (rows === undefined) {
        rows = loadTable(assets, table as DataTableDescriptor<unknown>);
        cache.set(table.assetId, rows);
        rows.catch(() => cache.delete(table.assetId)); // a failure is retried on the next get
      }
      return rows as Promise<ReadonlyMap<string, Row>>;
    },
  };
}

/** Loads, checks and keys one table. */
async function loadTable(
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

/**
 * `game.tables` (M10 contract §13.3): loads a `dataTable` Asset through the Asset registry, checks
 * every row against the Game protocol's row struct (`DataTableDescriptor.parseRow`) and keys the
 * rows by the descriptor's key field. Results are cached per Asset ID and refreshed when the Asset
 * changes (hot reload). Any problem (the Asset is missing or fails to load, a row fails its
 * struct, a key repeats) rejects with TAE8118 listing every problem. Works offline: tables never
 * depend on the connection. The loader (`game_table_rows.ts`) loads on the first `get`, so it stays
 * out of the eager chunk of a production build.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import type { DataTableDescriptor } from "@toyart/net";
import type { GameTables } from "./game_actions.ts";

/** `game.tables` over `assets`. */
export function createGameTables(assets: AssetRegistry): GameTables {
  const cache = new Map<string, Promise<ReadonlyMap<string, unknown>>>();
  assets.onChange((change) => void cache.delete(change.id));
  return {
    get<Row>(table: DataTableDescriptor<Row>): Promise<ReadonlyMap<string, Row>> {
      let rows = cache.get(table.assetId);
      if (rows === undefined) {
        rows = import("./game_table_rows.ts").then(({ loadTable }) =>
          loadTable(assets, table as DataTableDescriptor<unknown>)
        );
        cache.set(table.assetId, rows);
        rows.catch(() => cache.delete(table.assetId)); // a failure is retried on the next get
      }
      return rows as Promise<ReadonlyMap<string, Row>>;
    },
  };
}

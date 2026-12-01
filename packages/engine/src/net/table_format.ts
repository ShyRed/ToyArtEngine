/**
 * Data tables as Data Documents (AST-17, M10 contract §4.1, §13.3): `table` v1 documents
 * (`content/tables/<kebab-name>.table.json`, Asset ID `table.<kebab-name>`, asset type
 * `dataTable`). The engine Plugin registers the format, so `deno task assets:import` lists every
 * table in the Asset Manifest and `game.tables.get` loads it through the Asset registry.
 *
 * The format checks the envelope, the table name and that `rows` is a list of JSON objects; the
 * row fields are checked against the Game protocol's row struct when a Game reads the table
 * (`DataTableDescriptor.parseRow`), because the format does not know the Game's structs.
 *
 * ```json
 * { "type": "table", "formatVersion": 1, "id": "table.items", "table": "items",
 *   "rows": [{ "id": "marble", "maxStack": 99, "nameKey": "items.marble" }] }
 * ```
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field } from "@toyart/core";

/** A data table document. */
export interface TableDocument {
  readonly type: "table";
  readonly formatVersion: 1;
  readonly id: string;
  readonly doc?: string;
  /** The table's camelCase name in the Game protocol (`dataTable("items", …)`). */
  readonly table: string;
  /** The rows: JSON objects whose fields the row struct defines. */
  readonly rows: readonly Readonly<Record<string, unknown>>[];
}

/** Most rows per table (TUNED). */
export const MAX_TABLE_ROWS = 10_000;

const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/;
const ENVELOPE_KEYS = new Set(["$schema", "type", "formatVersion", "id", "formerIds", "rows"]);

/** type "table", formatVersion 1, assetType "dataTable", fileSuffix ".table.json"; registered by the engine Plugin. */
export const tableFormat: DocumentFormat<TableDocument> = defineDocumentFormat<TableDocument>({
  type: "table",
  formatVersion: 1,
  doc: "A data table: typed rows the client and the Game server both read (AST-17).",
  assetType: "dataTable",
  fileSuffix: ".table.json",
  fields: {
    doc: field.optional(field.string({ maxLength: 2000, doc: "What the table holds." })),
    table: field.string({ maxLength: 64, doc: "The table's camelCase name in the Game protocol." }),
  },
  migrations: [],
  validate(body, _ctx, problems) {
    const record = body as unknown as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (ENVELOPE_KEYS.has(key) || Object.hasOwn(tableFormat.fields, key)) continue;
      problems.push({ path: key, message: `TAE7201: unknown key "${key}"` });
    }
    if (typeof record.table === "string" && !CAMEL_CASE.test(record.table)) {
      problems.push({ path: "table", message: "table names are camelCase" });
    }
    const rows = record.rows;
    if (!Array.isArray(rows)) {
      problems.push({ path: "rows", message: "expected a list of row objects" });
      return;
    }
    if (rows.length > MAX_TABLE_ROWS) {
      problems.push({ path: "rows", message: `at most ${MAX_TABLE_ROWS} rows per table` });
    }
    rows.forEach((row, index) => {
      if (typeof row !== "object" || row === null || Array.isArray(row)) {
        problems.push({ path: `rows[${index}]`, message: "expected an object" });
      }
    });
  },
});

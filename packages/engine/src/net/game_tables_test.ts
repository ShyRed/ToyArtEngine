/**
 * `game.tables` (M10 contract §13.3) and the `table` document format: a headless Game loads a
 * `dataTable` Asset through the Asset registry, checks rows with the descriptor, keys them and
 * caches per Asset; problems reject with TAE8118 listing them.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { assetTypeOf, isAssetId, loadDocument } from "@toyart/assets";
import { isToyArtError, type ValidationProblem } from "@toyart/core";
import { type DataTableDescriptor, defineDataTable } from "@toyart/net";
import { createGame } from "../create_game.ts";
import { memoryContent } from "../testing/memory_content.ts";
import { tableFormat } from "./table_format.ts";

interface ItemDef {
  id: string;
  maxStack: number;
}

/** A hand-written row check like the generated one: `id` string, `maxStack` 1..999. */
const items: DataTableDescriptor<ItemDef> = defineDataTable<ItemDef>(
  "items",
  "table.items",
  "id",
  (value: unknown, path: string, problems: ValidationProblem[]) => {
    const row = value as Partial<ItemDef>;
    if (typeof row.id !== "string") {
      problems.push({ path: `${path}.id`, message: "expected a string" });
      return null;
    }
    if (typeof row.maxStack !== "number" || row.maxStack < 1 || row.maxStack > 999) {
      problems.push({ path: `${path}.maxStack`, message: "expected an integer 1..999" });
      return null;
    }
    return { id: row.id, maxStack: row.maxStack };
  },
);

function tableDocument(rows: readonly Record<string, unknown>[]) {
  return { type: "table", formatVersion: 1, id: "table.items", table: "items", rows };
}

Deno.test("table.* Asset IDs are dataTable Assets of the table format", () => {
  assert(isAssetId("table.items"));
  assertEquals(assetTypeOf("table.items"), "dataTable");
  assertEquals(tableFormat.fileSuffix, ".table.json");
  const loaded = loadDocument(tableFormat, tableDocument([{ id: "marble", maxStack: 99 }]), {
    registry: null,
  });
  assertEquals(loaded.rows.length, 1);
  const error = ((): unknown => {
    try {
      loadDocument(tableFormat, { ...tableDocument([]), rows: [1], extra: true }, {
        registry: null,
      });
      return null;
    } catch (caught) {
      return caught;
    }
  })();
  assert(isToyArtError(error), "rows must be objects and unknown keys are refused");
});

Deno.test("game.tables.get loads, keys and caches a table; bad rows reject with TAE8118", async () => {
  const good = await memoryContent([tableDocument([
    { id: "marble", maxStack: 99 },
    { id: "key", maxStack: 1 },
  ])]);
  const game = createGame({ headless: true, assets: good.assets });
  try {
    await game.start();
    const rows = await game.tables.get(items);
    assertEquals([...rows.keys()], ["marble", "key"]);
    assertEquals(rows.get("marble")?.maxStack, 99);
    assertEquals(await game.tables.get(items), rows, "cached per Asset");
    assertEquals(good.fetched.filter((file) => file.includes("items")).length, 1);
  } finally {
    game.stop();
  }

  const bad = await memoryContent([tableDocument([
    { id: "marble", maxStack: 0 },
    { id: "key", maxStack: 1 },
    { id: "key", maxStack: 2 },
  ])]);
  const badGame = createGame({ headless: true, assets: bad.assets });
  try {
    await badGame.start();
    const error = await assertRejects(() => badGame.tables.get(items));
    assert(isToyArtError(error, "TAE8118"), String(error));
    const text = String((error as Error).message) + JSON.stringify(error);
    assert(text.includes("rows[0].maxStack"), text);
    assert(text.includes("duplicate key"), text);
    const missing = await assertRejects(() =>
      badGame.tables.get({ ...items, assetId: "table.missing" })
    );
    assert(isToyArtError(missing, "TAE8118"));
  } finally {
    badGame.stop();
  }
});

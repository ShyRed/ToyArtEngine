/**
 * Level Asset lifetime (AST-10, M04 §6.5 step 9): a Level holds a lease on its document and every
 * transitive dependency while it is current; the next Level's lease is acquired before the previous
 * one is released, so shared Assets never drop to zero references; reloading the same Level leaks
 * no lease; a code Level releases the document Level's lease.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { assetRegistrySeams } from "@toyart/assets";
import { defineLevel, type HeadlessGame } from "@toyart/engine";
import { levelGame, yardLevel } from "./level_test_support.ts";

/** Reference counts by Asset ID (0 for Assets without a live handle). */
function refs(game: HeadlessGame): Record<string, number> {
  const out: Record<string, number> = {};
  for (const info of assetRegistrySeams(game.assets).assets()) out[info.id] = info.refs;
  return out;
}

const shelf = yardLevel({
  id: "level.shelf",
  name: "shelf",
  componentVersions: { transform: 1 },
  entities: [{ id: "crate-a", $prefab: "prefab.toy-crate" }, {
    id: "gear",
    $prefab: "prefab.gear",
  }],
});

Deno.test("leases follow the current Level; shared Assets never drop to zero; reloads leak nothing", async () => {
  const { game } = await levelGame([yardLevel(), shelf]);
  try {
    await game.loadLevel("level.yard");
    const yard = refs(game);
    assertEquals(yard["level.yard"], 1);
    assertEquals(yard["prefab.toy-crate"], 1);
    assertEquals(yard["prefab.crate-stack"], 1);
    assertEquals(yard["prefab.gear"], 0);

    let sharedDroppedToZero = false;
    const watch = setInterval(() => {
      if (refs(game)["prefab.toy-crate"] === 0) sharedDroppedToZero = true;
    }, 0);
    await game.loadLevel("level.shelf");
    clearInterval(watch);
    const after = refs(game);
    assertEquals(sharedDroppedToZero, false);
    assertEquals(after["prefab.toy-crate"], 1);
    assertEquals(after["prefab.gear"], 1);
    assertEquals(after["prefab.crate-stack"], 0, "the previous Level's lease is released");
    assertEquals(after["level.yard"], 0);

    await game.loadLevel("level.shelf");
    assertEquals(refs(game), after, "reloading leaks no lease");

    await game.loadLevel(defineLevel({ name: "empty" }));
    const code = refs(game);
    assertEquals(code["level.shelf"], 0);
    assertEquals(code["prefab.toy-crate"], 0);
  } finally {
    game.stop();
  }
});

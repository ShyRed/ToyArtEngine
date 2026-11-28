/**
 * Data rules of the demo's Level documents (`content/levels/*.level.json`, M04 §14.7) that the
 * importer cannot know: 11 gears with Stable IDs unique across the demo (progress remembers gears by
 * them), every portal leads to a demo Level, and the Player of each Level stands on its Spawn Point
 * and respawns there.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityDocument, LevelDocument } from "@toyart/engine";
import { DEMO_GEAR_COUNT } from "./progress.ts";

const levelsDir = new URL("../content/levels/", import.meta.url);

/** Every Level document of the demo, parsed. */
async function demoLevelDocuments(): Promise<LevelDocument[]> {
  const documents: LevelDocument[] = [];
  for await (const entry of Deno.readDir(levelsDir)) {
    if (!entry.name.endsWith(".level.json")) continue;
    documents.push(JSON.parse(await Deno.readTextFile(new URL(entry.name, levelsDir))));
  }
  return documents.sort((a, b) => a.id < b.id ? -1 : 1);
}

/** The entry with `id` in `level`. */
function entry(level: LevelDocument, id: string): EntityDocument {
  const found = level.entities.find((candidate) => candidate.id === id);
  assert(found !== undefined, `${level.id} has an entry "${id}"`);
  return found;
}

Deno.test("demo Levels: 11 gears with Stable IDs unique across the demo", async () => {
  const gearIds = (await demoLevelDocuments()).flatMap((level) =>
    level.entities.filter((candidate) => candidate.$prefab?.startsWith("prefab.gear") === true)
      .map((gear) => gear.id)
  );
  assertEquals(gearIds.length, DEMO_GEAR_COUNT);
  assertEquals(new Set(gearIds).size, gearIds.length);
});

Deno.test("demo Levels: every levelPortal leads to a demo Level", async () => {
  const levels = await demoLevelDocuments();
  assertEquals(levels.map((level) => level.id), ["level.shelf-one", "level.tabletop"]);
  const targets = levels.flatMap((level) =>
    level.entities.flatMap((candidate) => candidate.levelPortal?.level ?? [])
  );
  assertEquals(targets.sort(), ["level.shelf-one", "level.tabletop"]);
});

Deno.test("demo Levels: the Player starts on the Spawn Point and respawns there", async () => {
  for (const level of await demoLevelDocuments()) {
    const spawn = entry(level, "spawn-default");
    const player = entry(level, "player");
    assertEquals(player.$prefab, "prefab.windup-player");
    assertEquals(spawn.spawnPoint, { name: "default" });
    assertEquals(player.transform?.position, spawn.transform?.position);
    assertEquals(player.fallRespawn?.point, spawn.transform?.position);
    assertEquals(spawn.transform?.position?.y, 0.5, "the capsule center, 0.5 m above the floor");
  }
});

/**
 * Loading Level documents (WLD-01, WLD-02, M04 §6.5): by Asset ID and as a document value, Prefab
 * instances expanded in place with Stable IDs and `prefabInstance`, references resolved, the Level
 * Script and Spawn Point placement run, Level-wide settings applied, and failures (unknown Level,
 * unknown script, broken reference) reject `ready` while the current Level stays.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { captureLogs, isToyArtError, type LevelDocument } from "@toyart/engine";
import { levelGame, yardLevel } from "./level_test_support.ts";

Deno.test("loadLevel by Asset ID expands Prefabs in place with Stable IDs and resolves references", async () => {
  const { game } = await levelGame([yardLevel()]);
  try {
    const logs = captureLogs();
    await game.loadLevel("level.yard");
    logs.dispose();
    const world = game.world;
    const level = world.resource("level");
    assertEquals([level.current, level.currentId, level.phase], ["yard", "level.yard", "idle"]);
    const uids = world.entities.map((entity) => entity.uid?.value);
    assertEquals(uids.slice(0, 6), [
      "floor",
      "player",
      "camera",
      "crate-1",
      "crate-1/lid",
      "stack",
    ]);
    assertEquals(world.size, 3 + 2 + 7 + 1);
    const ids = world.resource("stableIds");
    const lid = world.get(ids.get("crate-1/lid")!)!;
    assertEquals(lid.mesh!.color, "collectible");
    assertEquals(lid.parent!.entity, ids.get("crate-1"));
    assertEquals(lid.prefabInstance, {
      prefab: "prefab.toy-crate",
      path: "lid",
      unresolved: false,
    });
    assertEquals(world.get(ids.get("camera")!)!.camera!.follow, ids.get("player"));
    assertEquals(world.get(ids.get("crate-1")!)!.transform!.position, { x: 2, y: 0, z: -1 });
    assertEquals(world.resource("perspective").current, "full3d");
    assertEquals(level.document?.id, "level.yard");
    assertEquals(logs.records.filter((r) => r.level === "error").length, 0);
  } finally {
    game.stop();
  }
});

Deno.test("a Level document value loads too; its Spawn Point places atSpawnPoint Entities", async () => {
  const { game } = await levelGame([]);
  try {
    await game.loadLevel(yardLevel() as unknown as LevelDocument, { spawnPoint: "door" });
    const ids = game.world.resource("stableIds");
    const player = game.world.get(ids.get("player")!)!;
    assertEquals(player.transform!.position, { x: 5, y: 0.5, z: 5 });
    assertEquals(game.world.get(ids.get("floor")!)!.transform!.position, { x: 0, y: 0, z: 0 });
  } finally {
    game.stop();
  }
});

Deno.test("the Level Script runs after spawning with the request's Spawn Point", async () => {
  const seen: string[] = [];
  const { game } = await levelGame([yardLevel({ script: "yardScript" })], {
    levelScripts: {
      yardScript: (world: { size: number }, ctx: { spawnPoint: string }) => {
        seen.push(`${world.size}:${ctx.spawnPoint}`);
      },
    },
  });
  try {
    await game.loadLevel("level.yard", { spawnPoint: "door" });
    assertEquals(seen, ["13:door"]);
  } finally {
    game.stop();
  }
});

Deno.test("failures reject ready and keep the current Level: unknown Level, script, reference", async () => {
  const broken = yardLevel({
    id: "level.broken",
    name: "broken",
    entities: [{ id: "camera", camera: { follow: "nobody" } }],
    componentVersions: { camera: 1 },
  });
  const unscripted = yardLevel({ id: "level.unscripted", name: "unscripted", script: "missing" });
  const { game } = await levelGame([yardLevel(), broken, unscripted]);
  try {
    await game.loadLevel("level.yard");
    const logs = captureLogs();
    const unknown = await assertRejects(() => game.loadLevel("level.yrad"));
    assert(isToyArtError(unknown, "TAE7302"));
    assert((unknown as Error).message.includes("level.yard"));
    const reference = await assertRejects(() => game.loadLevel("level.broken"));
    assert(isToyArtError(reference, "TAE7206"), String(reference));
    const script = await assertRejects(() => game.loadLevel("level.unscripted"));
    assert(isToyArtError(script, "TAE7303"));
    logs.dispose();
    const level = game.world.resource("level");
    assertEquals([level.current, level.phase, level.pending], ["yard", "idle", null]);
    assertEquals(game.world.resource("time").holds, []);
    assert(game.world.resource("stableIds").get("crate-1") !== undefined);
  } finally {
    game.stop();
  }
});

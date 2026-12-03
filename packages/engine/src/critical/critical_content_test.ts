/**
 * `engine.criticalContent` and `engine.criticalHold` in a headless Game (M12 contract §13):
 * runtime Entities per revision (no `uid`, rebuilt per revision, gone on Level switch), Levels
 * without a Level Recipe untouched (invariant 8), the Level Recipe checks TAE7918 / TAE7919,
 * cosmetic overrides applied in place without collider changes (invariant 6), layout Kit Grids
 * skipped by `engine.kitColliders` (§13.3), hold and lift (§13.4) and offline TAE9021 (§13.6).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { teleport } from "@toyart/physics";
import { defineLevel } from "@toyart/world";
import { KIT_GRID_COLLIDER_NAME } from "@toyart/procgen";
import type { HeadlessGame } from "../../mod.ts";
import { criticalColliders } from "../automation_critical.ts";
import { CRITICAL_ENTITY_PREFIX } from "./critical_build.ts";
import {
  criticalTestGame,
  testChunk,
  testSetting,
  testTerrain,
  useSetting,
} from "./critical_test_kit.ts";

function criticalEntities(game: HeadlessGame) {
  return game.world.entities.filter((e) => e.name?.value.startsWith(CRITICAL_ENTITY_PREFIX));
}

function namesOf(game: HeadlessGame): string[] {
  return criticalEntities(game).map((e) => e.name!.value.slice(CRITICAL_ENTITY_PREFIX.length))
    .sort();
}

Deno.test("Critical Data becomes runtime Entities, rebuilt per revision and gone on Level switch", async () => {
  const { game, store } = await criticalTestGame();
  try {
    useSetting(game, testSetting());
    store.set(testChunk(1));
    game.step(1);
    assertEquals(namesOf(game), [
      "kitGrid",
      "kitGrid",
      "levelRecipe",
      "object",
      "object",
      "terrain",
      "wall",
    ]);
    for (const entity of criticalEntities(game)) assertEquals(entity.uid, undefined, "never saved");
    const recipe = criticalEntities(game).find((e) => e.recipe?.recipe === "yard.critical-test")!;
    assertEquals(recipe.transform!.position, { x: 32, y: 0, z: 32 });
    assertEquals(recipe.criticalInput, {
      chunkX: 0,
      chunkZ: 0,
      revision: 1,
      lod: 0,
      detail: "full",
    });
    assertEquals(recipe.recipe!.avoid, "none");
    assertEquals(game.critical.stats().revision, 1);
    assertEquals(game.critical.stats().objects, 2, "the spawn point gets no Entity");
    assertEquals(game.critical.stats().colliders, 4, "terrain, tree, chest, one wall run");
    assertEquals(game.critical.spawnPoints(), [{ position: { x: 10, y: 0, z: 10 }, yaw: 0 }]);
    assertEquals(game.critical.heightAt(5, 5), 0);
    assertEquals(game.critical.heightAt(-1, 5), undefined, "outside the Level's Chunk");

    const before = criticalEntities(game);
    store.set(testChunk(2, { terrain: testTerrain(1) }));
    game.step(1);
    const after = criticalEntities(game);
    assertEquals(after.length, before.length);
    assert(after.every((e) => !before.includes(e)), "every Entity is rebuilt");
    assertEquals(game.critical.heightAt(5, 5), 1);

    useSetting(game, undefined);
    await game.loadLevel(defineLevel({ name: "plain", entities: [] }));
    game.step(1);
    assertEquals(criticalEntities(game).length, 0);
    assertEquals(game.critical.current(), undefined);
  } finally {
    game.stop();
  }
});

Deno.test("a Level without a Level Recipe gets no Entity, no hold and is ready at once", async () => {
  const { game, store } = await criticalTestGame();
  try {
    store.set(testChunk(1)); // data of another Level's Recipe must not be dressed
    game.step(5);
    assertEquals(criticalEntities(game).length, 0);
    assertEquals(game.critical.stats().held, 0);
    await game.critical.whenReady();
  } finally {
    game.stop();
  }
});

Deno.test("layout Kit Grids carry criticalInput and get no Kit Grid colliders", async () => {
  const { game, store } = await criticalTestGame();
  try {
    useSetting(game, testSetting());
    store.set(testChunk(1));
    game.step(1);
    game.step(1);
    const grids = criticalEntities(game).filter((e) => e.kitGrid !== undefined);
    assertEquals(grids.length, 2);
    for (const grid of grids) assertEquals(grid.criticalInput?.revision, 1);
    const kitColliders = game.world.entities.filter((e) =>
      e.name?.value === KIT_GRID_COLLIDER_NAME
    );
    assertEquals(kitColliders.length, 0);
  } finally {
    game.stop();
  }
});

Deno.test("invariant 6: wallKit, cosmetic overrides and visual Recipes never change colliders", async () => {
  const { game, store } = await criticalTestGame();
  try {
    useSetting(game, testSetting());
    store.set(testChunk(1));
    game.step(1);
    const colliders = criticalColliders(game.world);
    assertEquals(colliders.map((c) => c.kind), ["box", "box", "capsule", "heightfield"]);

    store.set(testChunk(2, { wallKit: "kit.stone-wall", treeRecipe: "tree.cone-fir" }));
    game.step(1);
    assertEquals(criticalColliders(game.world), colliders, "new wallKit and tree Recipe");

    const recipeEntity = criticalEntities(game).find((e) => e.criticalInput && e.recipe)!;
    useSetting(game, testSetting({ "grass.density": 0.5 }));
    game.step(1);
    assertEquals(criticalColliders(game.world), colliders, "a cosmetic override");
    assert(game.world.get(recipeEntity.id) === recipeEntity, "applied in place, no rebuild");
    assertEquals(recipeEntity.recipe!.overrides, {
      "grass.density": { kind: "number", value: 0.5 },
    });
  } finally {
    game.stop();
  }
});

Deno.test("Level Recipe checks: unknown Recipe TAE7918, unknown override TAE7919", async () => {
  const { game, store } = await criticalTestGame();
  const logs = captureLogs();
  try {
    store.set(testChunk(1));
    useSetting(game, { name: "yard.missing", seed: 1, overrides: {} });
    game.step(1);
    assertEquals(criticalEntities(game).length, 0, "nothing dressed");
    useSetting(game, testSetting({ "nope.x": 1, "grass.noSuchParam": 2, "terrain.amplitude": 3 }));
    game.step(1);
    const codes = logs.records.map((r) => r.code).filter((c) => c !== undefined);
    assertEquals(codes.filter((c) => c === "TAE7918").length, 1);
    assertEquals(codes.filter((c) => c === "TAE7919").length, 2, "critical params are unchecked");
    const recipe = criticalEntities(game).find((e) => e.criticalInput && e.recipe)!;
    assertEquals(
      recipe.recipe!.overrides,
      {},
      "ignored and critical overrides stay off the Entity",
    );
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("characters are held until the colliders exist, then whenReady resolves", async () => {
  const { game, store } = await criticalTestGame();
  try {
    const character = game.world.spawn({
      transform: { position: { x: 10, y: 5, z: 10 } },
      characterController: {},
    });
    useSetting(game, testSetting());
    let ready = false;
    game.step(1); // the frame phases see the setting and start holding
    game.step(1); // the first held Tick records the position
    void game.critical.whenReady().then(() => ready = true);
    const heldY = character.transform.position.y;
    game.step(30);
    assertEquals(character.transform.position.y, heldY, "held against gravity");
    assertEquals(game.critical.stats().held, 1);
    assertEquals(ready, false);
    store.set(testChunk(1));
    game.step(1); // builds the Entities in its frame phases
    game.step(1); // their bodies exist: released
    await Promise.resolve();
    assertEquals(ready, true);
    assertEquals(game.critical.stats().held, 0);
  } finally {
    game.stop();
  }
});

Deno.test("a held character follows a teleport (the server's spawn) and is held there", async () => {
  const { game } = await criticalTestGame();
  try {
    const character = game.world.spawn({
      transform: { position: { x: 32, y: 6, z: 32 } },
      characterController: {},
    });
    useSetting(game, testSetting());
    game.step(2); // holding, the Level position recorded
    teleport(game.world, character.id, { x: 12, y: 1.5, z: 20 }); // RoomJoined.spawn's correction
    game.step(1); // the hold adopts the spawn (after this Tick's few millimetres of gravity)
    const adopted = { ...character.transform.position };
    game.step(30);
    const { x, y, z } = character.transform.position;
    assertEquals({ x, z }, { x: 12, z: 20 }, "held at the spawn, not back at the Level's");
    assert(Math.abs(adopted.y - 1.5) < 0.05, `adopted y ${adopted.y}`);
    assertEquals(y, adopted.y, "held against gravity at the spawn");
    assertEquals(game.critical.stats().held, 1);
  } finally {
    game.stop();
  }
});

Deno.test("the hold ends after 10 s with TAE9022, and on CriticalUnavailable with TAE9021", async () => {
  const { game, store } = await criticalTestGame();
  const logs = captureLogs();
  try {
    useSetting(game, testSetting());
    game.step(1);
    game.step(60 * 10 + 1);
    assert(logs.records.some((r) => r.code === "TAE9022"));
    await game.critical.whenReady();

    useSetting(game, null);
    game.step(1);
    useSetting(game, testSetting());
    game.step(1);
    assertEquals(game.critical.stats().held, 0);
    store.fail({ x: 0, z: 0 }, "TAE8944", "bad Recipe");
    game.step(1);
    assert(logs.records.some((r) => r.code === "TAE9021" && r.message.includes("TAE8944")));
    await game.critical.whenReady();
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("after a regeneration, characters below the new terrain are lifted onto it", async () => {
  const { game, store } = await criticalTestGame();
  try {
    useSetting(game, testSetting());
    store.set(testChunk(1));
    game.step(2);
    const character = game.world.spawn({
      transform: { position: { x: 10, y: 0.5, z: 10 } },
      characterController: { height: 1 },
    });
    store.set(testChunk(2, { terrain: testTerrain(3) }));
    game.step(1);
    game.step(1);
    const feet = character.transform.position.y - 0.5;
    assert(feet >= 3, `feet at ${feet}`);
  } finally {
    game.stop();
  }
});

Deno.test("a character held below the terrain stands on it when the hold ends", async () => {
  const { game, store } = await criticalTestGame();
  try {
    const character = game.world.spawn({
      transform: { position: { x: 10, y: 2.05, z: 10 } }, // the server's spawn: ground + 0.05 m
      characterController: { height: 1 },
    });
    useSetting(game, testSetting());
    game.step(2);
    store.set(testChunk(1, { terrain: testTerrain(2) }));
    game.step(1);
    game.step(1);
    await game.critical.whenReady();
    const feet = character.transform.position.y - 0.5;
    assert(Math.abs(feet - 2.05) < 0.02, `feet at ${feet}`);
  } finally {
    game.stop();
  }
});

Deno.test("offline, a Level Recipe with critical steps logs TAE9021 once and dresses nothing", async () => {
  const { game } = await criticalTestGame("offline");
  const logs = captureLogs();
  try {
    useSetting(game, testSetting());
    game.step(3);
    assertEquals(logs.records.filter((r) => r.code === "TAE9021").length, 1);
    assertEquals(criticalEntities(game).length, 0);
    assertEquals(game.critical.stats().held, 0);
    await game.critical.whenReady();
    const error = await game.critical.preview(testSetting()).catch((e: unknown) => e);
    assertEquals((error as { code?: string }).code, "TAE9023");
  } finally {
    logs.dispose();
    game.stop();
  }
});

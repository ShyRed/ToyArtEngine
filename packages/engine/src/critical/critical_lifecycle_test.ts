/**
 * `engine.criticalContent` across Level loads, Rooms and Recipes (M12 contract §13.1, §13.6): a hot
 * reload is not a Level load, the editor's working setting belongs to its Level, leaving a Room
 * removes its Entities, the Critical Data's Recipe names the Level Recipe Entity, the Level Recipe
 * checks log once per setting, and whenReady() resolves without Ticks.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { defineLevel } from "@toyart/world";
import type { HeadlessGame } from "../../mod.ts";
import { CRITICAL_ENTITY_PREFIX } from "./critical_build.ts";
import { type CriticalConnectivity, useCriticalConnectivity } from "./critical_runtime.ts";
import {
  criticalTestGame,
  TEST_RECIPE,
  testChunk,
  testSetting,
  useSetting,
} from "./critical_test_kit.ts";

function criticalEntities(game: HeadlessGame) {
  return game.world.entities.filter((e) => e.name?.value.startsWith(CRITICAL_ENTITY_PREFIX));
}

function recipeEntity(game: HeadlessGame) {
  return criticalEntities(game).find((e) => e.recipe !== undefined && e.criticalInput);
}

/** Makes `control.document` answer `document` without a Level load (what a hot reload does). */
function hotReplaceDocument(game: HeadlessGame, document: unknown): void {
  Object.defineProperty(game.world.resource("level"), "document", {
    configurable: true,
    get: () => document,
  });
}

function documentWith(setting: unknown) {
  return { id: "level.critical-test", chunk: { x: 0, z: 0 }, settings: { recipe: setting } };
}

Deno.test("a hot reload of the Level is not a Level load: nothing respawns, no new TAE9021", async () => {
  const { game, store } = await criticalTestGame();
  try {
    hotReplaceDocument(game, documentWith(testSetting()));
    store.set(testChunk(1));
    game.step(1); // builds the Entities in its frame phases
    game.step(1); // their bodies exist: ready
    const before = criticalEntities(game);
    assert(before.length > 0);
    await game.critical.whenReady();
    hotReplaceDocument(game, documentWith(testSetting())); // an equal, new document
    game.step(2);
    const after = criticalEntities(game);
    assertEquals(after.length, before.length);
    assert(after.every((entity) => before.includes(entity)), "no Entity was rebuilt");
    assertEquals(game.critical.stats().held, 0);
  } finally {
    game.stop();
  }

  const offline = await criticalTestGame("offline");
  const logs = captureLogs();
  try {
    hotReplaceDocument(offline.game, documentWith(testSetting()));
    offline.game.step(2);
    hotReplaceDocument(offline.game, documentWith(testSetting()));
    offline.game.step(2);
    assertEquals(logs.records.filter((r) => r.code === "TAE9021").length, 1, "once per Level load");
    await offline.game.critical.whenReady();
  } finally {
    logs.dispose();
    offline.game.stop();
  }
});

Deno.test("the working setting belongs to its Level: another Level dresses its own", async () => {
  const { game } = await criticalTestGame();
  const logs = captureLogs();
  try {
    useSetting(game, testSetting()); // the editor's unsaved setting of the current Level
    game.step(1);
    assertEquals(game.critical.stats().held, 0, "nothing to hold yet: no character");
    await game.loadLevel(defineLevel({ name: "other", entities: [] })); // a Test Run's request
    game.step(1);
    let ready = false;
    void game.critical.whenReady().then(() => ready = true);
    await Promise.resolve();
    assert(ready, "the other Level has no Level Recipe: ready at once");
    game.step(60 * 11);
    assertEquals(logs.records.filter((r) => r.code === "TAE9022").length, 0);
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("leaving the Room removes its Entities; another Room's revision 1 is rebuilt", async () => {
  let connectivity: CriticalConnectivity = "inRoom";
  const { game, store } = await criticalTestGame();
  useCriticalConnectivity(game.world, () => connectivity);
  const logs = captureLogs();
  try {
    useSetting(game, testSetting());
    store.set(testChunk(1));
    game.step(2);
    const first = criticalEntities(game);
    assert(first.length > 0);

    store.clear();
    connectivity = "offline";
    game.step(1);
    assertEquals(criticalEntities(game).length, 0, "the old Room's Entities are gone");
    assertEquals(game.critical.stats().revision, 0);
    assertEquals(logs.records.filter((r) => r.code === "TAE9021").length, 1);

    connectivity = "inRoom";
    store.set(testChunk(1)); // another Room: its first revision is 1 as well
    game.step(1);
    const second = criticalEntities(game);
    assertEquals(second.length, first.length);
    assert(second.every((entity) => !first.includes(entity)), "rebuilt from the new data");
    assertEquals(game.critical.stats().revision, 1);
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("joining another Room drops the old Room's Entities before its data arrives", async () => {
  const { game, store } = await criticalTestGame();
  try {
    useSetting(game, testSetting());
    store.set(testChunk(3));
    game.step(1);
    assert(criticalEntities(game).length > 0);
    store.clear(); // RoomJoined of another Room
    game.step(1);
    assertEquals(criticalEntities(game).length, 0);
  } finally {
    game.stop();
  }
});

Deno.test("the data's Recipe names the Level Recipe Entity; an unknown one is TAE7918 once", async () => {
  const { game, store } = await criticalTestGame();
  const logs = captureLogs();
  try {
    // Another member previews the test Recipe: this client's document still names another one.
    await game.loadLevel(defineLevel({ name: "level.critical-test", entities: [] }));
    useSetting(game, { name: "tree.round-oak", seed: 3, overrides: {} });
    store.set(testChunk(1)); // the data of TEST_RECIPE
    game.step(1);
    assertEquals(recipeEntity(game)?.recipe?.recipe, TEST_RECIPE);
    assertEquals(game.critical.stats().colliders, 4);

    store.set({ ...testChunk(2), recipe: "yard.not-here" });
    game.step(1);
    store.set({ ...testChunk(3), recipe: "yard.not-here" });
    game.step(1);
    assertEquals(recipeEntity(game), undefined, "no Recipe to run");
    assertEquals(game.critical.stats().colliders, 4, "colliders come from the data");
    const unknown = logs.records.filter((r) =>
      r.code === "TAE7918" && r.message.includes("yard.not-here")
    );
    assertEquals(unknown.length, 1);
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("a Level without its own Level Recipe builds colliders from the Room's data of it", async () => {
  const { game, store } = await criticalTestGame();
  try {
    await game.loadLevel(defineLevel({ name: "level.critical-test", entities: [] }));
    store.set(testChunk(1)); // another member previews a Level Recipe for this Level
    game.step(1);
    assertEquals(game.critical.stats().colliders, 4);
    assertEquals(recipeEntity(game)?.recipe?.recipe, TEST_RECIPE);
    assertEquals(game.critical.current()?.revision, 1);
    assertEquals(game.critical.stats().held, 0, "no hold without a local Level Recipe");
  } finally {
    game.stop();
  }
});

Deno.test("TAE7919 is logged once per setting, not again per Critical Data revision", async () => {
  const { game, store } = await criticalTestGame();
  const logs = captureLogs();
  try {
    useSetting(game, testSetting({ "nope.x": 1 }));
    store.set(testChunk(1));
    game.step(1);
    store.set(testChunk(2));
    game.step(1);
    useSetting(game, testSetting({ "nope.x": 1 })); // an equal setting object (a hot reload)
    game.step(1);
    assertEquals(logs.records.filter((r) => r.code === "TAE7919").length, 1);
  } finally {
    logs.dispose();
    game.stop();
  }
});

Deno.test("whenReady() resolves while the Game is paused once the Entities are built", async () => {
  const { game, store } = await criticalTestGame();
  try {
    game.time.pause();
    useSetting(game, testSetting());
    game.step(1);
    let ready = false;
    void game.critical.whenReady().then(() => ready = true);
    store.set(testChunk(1));
    game.step(1);
    await Promise.resolve();
    assert(ready, "no Tick has to run: no character can move while paused");
  } finally {
    game.stop();
  }
});

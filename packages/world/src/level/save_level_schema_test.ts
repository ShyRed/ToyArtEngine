/**
 * Saving a Level follows the field schema (M04 §6.8, D4): a pinned variant whose case changed saves
 * whole and loads again; a record key the live data dropped saves as null when the record's values
 * are optional, and throws TAE7311 otherwise (a record patch merges key by key, so the key would
 * come back on load).
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { defineComponent, definePlugin, field } from "@toyart/core";
import {
  captureLogs,
  createGame,
  type Entity,
  type LevelDocument,
  type World,
} from "@toyart/engine";
import { memoryAssets, prefabFixtures } from "../test_support.ts";
import { yardLevel } from "./level_test_support.ts";
import { levelDocumentFromWorld } from "./save_level.ts";

/** A test Component with a record of numbers and a record of optional numbers. */
const Scores = defineComponent("saveTestScores", {
  doc: "Test Component: named scores.",
  fields: {
    scores: field.record(field.number()),
    marks: field.record(field.optional(field.number())),
  },
});

/** The test Component's data (registered at runtime only, so not in ComponentTypes). */
interface ScoresData {
  readonly scores: Record<string, number>;
  readonly marks: Record<string, number | undefined>;
}

/** `saveTestScores` of a live Entity. */
function scoresOf(entity: Entity): ScoresData {
  return (entity as unknown as { saveTestScores: ScoresData }).saveTestScores;
}

/** Replaces `saveTestScores` on a live Entity. */
function setScores(world: World, entity: Entity, data: ScoresData): void {
  world.add(entity, "saveTestScores" as never, data as never);
}

/** A Prefab whose root has both records filled. */
const SCORED_PREFAB = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.scored",
  componentVersions: { saveTestScores: 1, transform: 1 },
  entities: [{
    id: "root",
    transform: {},
    saveTestScores: { scores: { a: 1, b: 2 }, marks: { a: 1, b: 2 } },
  }],
};

/** A started Game over the fixture Prefabs, `prefab.scored` and `levels`, with `level` loaded. */
async function loaded(level: Record<string, unknown>, extra: Record<string, unknown>[] = []) {
  const documents = [...(await prefabFixtures()), SCORED_PREFAB, ...extra, canonicalized(level)];
  const game = createGame({
    headless: true,
    assets: await memoryAssets(documents),
    plugins: [definePlugin({ name: "saveTestScores", components: [Scores] })],
  });
  await game.start();
  const logs = captureLogs();
  await game.loadLevel(String(level.id));
  logs.dispose();
  return game;
}

/** The canonical JSON value of a document. */
function canonicalized(document: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(formatDocument(document as unknown as LevelDocument));
}

/** The save of the loaded World, as a canonical JSON value. */
function save(world: World): LevelDocument {
  const base = world.resource("level").document!;
  return JSON.parse(formatDocument(levelDocumentFromWorld(world, { base })));
}

/** The live Entity with a Stable ID. */
function entity(world: World, uid: string) {
  return world.get(world.resource("stableIds").get(uid)!)!;
}

Deno.test("a pinned collider shape that changes case saves whole and loads to the same shape", async () => {
  const box = { kind: "box", size: { x: 1, y: 1, z: 1 } };
  const level = yardLevel({
    componentVersions: { collider: 1, transform: 1 },
    entities: [
      { id: "crate-1", $prefab: "prefab.toy-crate", collider: { shape: box } },
      { id: "block", transform: {}, collider: { shape: box } },
    ],
  });
  const game = await loaded(level);
  let saved: LevelDocument;
  try {
    for (const uid of ["crate-1", "block"]) {
      const live = entity(game.world, uid);
      game.world.add(live, "collider", { ...live.collider!, shape: { kind: "sphere", radius: 3 } });
    }
    saved = save(game.world);
    const entries = saved.entities as unknown as Record<string, Record<string, unknown>>[];
    for (const entry of entries) {
      assertEquals(entry.collider.shape, { kind: "sphere", radius: 3 });
    }
  } finally {
    game.stop();
  }
  const again = await loaded(saved as unknown as Record<string, unknown>);
  try {
    for (const uid of ["crate-1", "block"]) {
      assertEquals(entity(again.world, uid).collider!.shape, { kind: "sphere", radius: 3 });
    }
  } finally {
    again.stop();
  }
});

Deno.test("a record key dropped from an optional-valued record saves as null and stays dropped", async () => {
  const level = yardLevel({
    componentVersions: { transform: 1 },
    entities: [{ id: "scored", $prefab: "prefab.scored" }],
  });
  const game = await loaded(level);
  let saved: LevelDocument;
  try {
    const live = entity(game.world, "scored");
    setScores(game.world, live, { ...scoresOf(live), marks: { a: 1 } });
    saved = save(game.world);
    const entry = saved.entities[0] as unknown as Record<string, Record<string, unknown>>;
    assertEquals(entry.saveTestScores, { marks: { a: 1, b: null } });
  } finally {
    game.stop();
  }
  const again = await loaded(saved as unknown as Record<string, unknown>);
  try {
    assertEquals(scoresOf(entity(again.world, "scored")).marks, { a: 1 });
  } finally {
    again.stop();
  }
});

Deno.test("a record key dropped from a record of required values throws TAE7311 on save", async () => {
  const level = yardLevel({
    componentVersions: { transform: 1 },
    entities: [{ id: "scored", $prefab: "prefab.scored" }],
  });
  const game = await loaded(level);
  try {
    const live = entity(game.world, "scored");
    setScores(game.world, live, { ...scoresOf(live), scores: { a: 1 } });
    const error = assertThrows(() => save(game.world)) as Error & { code?: string };
    assertEquals(error.code, "TAE7311");
    assertEquals(error.message.includes("saveTestScores.scores.b"), true);
  } finally {
    game.stop();
  }
});

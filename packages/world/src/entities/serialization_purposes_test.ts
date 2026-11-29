/**
 * Serialization purposes (WLD-04, WLD-15, D1, D7, M04 §5.2, §5.3): `authored` writes authored
 * Components, non-runtime fields, compact, `-0` as 0; `save` keeps `persist: true` Components,
 * every field, skips `persistence.save: false` Entities and lists `-0` paths; `dump` keeps
 * everything. References: Stable IDs, "~<n>" inside the written set, null + `droppedRefs` otherwise.
 * A dump's JSON and MessagePack encodings decode to deep-equal values.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { decodeDocumentBinary, encodeDocumentBinary, formatDocument } from "@toyart/assets";
import { createGame, isToyArtError, ToyArtError } from "@toyart/engine";
import { serializeEntities } from "./serialize_entities.ts";
import { dumpWorld } from "./world_dump.ts";

/** A started headless Game with a small World covering every rule. */
async function purposeGame() {
  const game = createGame({ headless: true });
  await game.start();
  const world = game.world;
  const target = world.spawn({ uid: { value: "target" }, transform: {} });
  const anonymous = world.spawn({ transform: { position: { x: -0, y: 1, z: 2 } } });
  const dead = world.spawn({ transform: {} });
  const hero = world.spawn({
    uid: { value: "hero" },
    transform: { position: { x: 1, y: -0, z: 0 } },
    camera: { follow: anonymous.id, zoom: 1.5 },
    squash: { amount: 1.5, lastY: 3 },
    characterState: { grounded: true },
    feelPose: {},
    persistence: { replicate: false },
  });
  const ghost = world.spawn({
    uid: { value: "ghost" },
    transform: {},
    persistence: { save: false },
  });
  world.spawn({ uid: { value: "orphan" }, camera: { follow: dead.id } });
  world.despawn(dead);
  hero.squash.lastY = 3; // runtime state written by animation.feel
  return { game, world, ids: { target, anonymous, hero, ghost } };
}

Deno.test("authored: authored Components, no runtime fields, compact, -0 written as 0", async () => {
  const { game } = await purposeGame();
  try {
    const result = serializeEntities(game.world, { purpose: "authored" });
    const hero = result.entities.find((entry) => entry.id === "hero")!;
    assertEquals(hero.transform, { position: { x: 1, y: 0, z: 0 } });
    assert(!Object.is((hero.transform!.position as { y: number }).y, -0));
    assertEquals(hero.squash, { amount: 1.5 }, "runtime lastY is not authored");
    assertEquals(hero.characterState, undefined);
    assertEquals(hero.feelPose, undefined);
    assertEquals((hero as Record<string, unknown>).uid, undefined, "uid is written as id");
    assertEquals(hero.persistence, { replicate: false });
    assertEquals(result.negativeZero, []);
    assertEquals(Object.keys(result.componentVersions).includes("feelPose"), false);
  } finally {
    game.stop();
  }
});

Deno.test("save: persist Components, all fields, skips save:false Entities, lists -0 paths", async () => {
  const { game, ids } = await purposeGame();
  try {
    const result = serializeEntities(game.world, { purpose: "save" });
    assertEquals(result.entities.some((entry) => entry.id === "ghost"), false);
    const heroIndex = result.entities.findIndex((entry) => entry.id === "hero");
    const hero = result.entities[heroIndex];
    assertEquals((hero.squash as Record<string, unknown>).lastY, 3);
    assert(hero.characterState !== undefined, "characterState persists");
    assertEquals(hero.feelPose, undefined, "feelPose is derived (persist: false)");
    assert(result.negativeZero.includes(`entities[${heroIndex}].transform.position.y`));
    const anonymousIndex = result.entities.findIndex((entry) =>
      entry.id === `~${ids.anonymous.id}`
    );
    assert(result.negativeZero.includes(`entities[${anonymousIndex}].transform.position.x`));
    assertEquals(hero.camera!.follow, `~${ids.anonymous.id}`);
  } finally {
    game.stop();
  }
});

Deno.test("dump: every Component; references to dead or unselected uid-less targets are dropped", async () => {
  const { game, ids } = await purposeGame();
  try {
    const all = serializeEntities(game.world, { purpose: "dump" });
    const hero = all.entities.find((entry) => entry.id === "hero")!;
    assert(hero.feelPose !== undefined);
    const orphanIndex = all.entities.findIndex((entry) => entry.id === "orphan");
    assertEquals(all.entities[orphanIndex].camera!.follow, null);
    assertEquals(all.droppedRefs, [`entities[${orphanIndex}].camera.follow`]);
    const selected = serializeEntities(game.world, { purpose: "dump", select: [ids.hero.id] });
    assertEquals(selected.entities.length, 1);
    assertEquals(selected.entities[0].camera!.follow, null);
    assertEquals(selected.droppedRefs, ["entities[0].camera.follow"]);
  } finally {
    game.stop();
  }
});

Deno.test("non-finite numbers: dump spells them as strings, save throws TAE7208", async () => {
  const { game, ids } = await purposeGame();
  try {
    ids.target.transform.position.x = Number.NaN; // a bug the dump must capture
    ids.target.transform.position.y = Number.POSITIVE_INFINITY;
    const dump = dumpWorld(game.world);
    const index = dump.entities.findIndex((entry) => entry.id === "target");
    assertEquals(
      dump.entities[index].transform!.position,
      { x: "NaN", y: "Infinity", z: 0 } as never,
    );
    assertEquals(dump.nonFinite, [
      `entities[${index}].transform.position.x`,
      `entities[${index}].transform.position.y`,
    ]);
    const error = assertThrows(() => dumpWorld(game.world, { purpose: "save" }), ToyArtError);
    assert(isToyArtError(error, "TAE7208"));
  } finally {
    game.stop();
  }
});

Deno.test("a dump's JSON and MessagePack encodings decode to deep-equal values (D1)", async () => {
  const { game } = await purposeGame();
  try {
    const dump = dumpWorld(game.world);
    assertEquals(
      decodeDocumentBinary(encodeDocumentBinary(dump)),
      JSON.parse(formatDocument(dump)),
    );
  } finally {
    game.stop();
  }
});

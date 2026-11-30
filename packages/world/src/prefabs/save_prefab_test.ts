/**
 * Saving Prefabs from the World (M08 §11): a new Prefab from plain Entities (root position
 * dropped, references made local, valid document), the byte-identical round trip of an unchanged
 * Prefab, an edit merged onto its base, and Prefab Variants as patches plus `$add` entries.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { formatDocument, loadDocument } from "@toyart/assets";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { createGame } from "@toyart/engine";
import { memoryAssets, prefabFixtures } from "../test_support.ts";
import type { PrefabDocument } from "./prefab_document.ts";
import { prefabFormat } from "./prefab_format.ts";
import { prefabDocumentFromWorld } from "./save_prefab.ts";
import { spawnPrefab } from "./spawn_prefab.ts";

const fixtures = await prefabFixtures();
const fixture = (id: string) =>
  fixtures.find((document) => document.id === id) as unknown as PrefabDocument;

async function prefabGame() {
  const game = createGame({ headless: true, assets: await memoryAssets(fixtures) });
  await game.start();
  await game.assets.preload(fixtures.map((document) => String(document.id)));
  return game;
}

/** The document as the loader sees it (migrated, validated), formatted canonically. */
function canonical(game: Awaited<ReturnType<typeof prefabGame>>, document: PrefabDocument) {
  return formatDocument(loadDocument(prefabFormat, document, { registry: game.world.registry }));
}

Deno.test("a new Prefab from plain Entities: root at the origin, local references", async () => {
  const game = await prefabGame();
  try {
    const world = game.world;
    const toy = world.spawn({
      uid: { value: "toy" },
      transform: { position: { x: 3, y: 1, z: 0 }, scale: { x: 2, y: 2, z: 2 } },
      mesh: { shape: "sphere" },
    });
    world.spawn({
      uid: { value: "toy-hat" },
      transform: {},
      parent: { entity: toy.id, position: { x: 0, y: 1, z: 0 } },
      camera: { follow: toy.id },
    });
    world.spawn({ uid: { value: "elsewhere" }, transform: {} });
    const document = prefabDocumentFromWorld(world, "toy", { base: null, name: "Toy Thing" });
    assertEquals(document.id, "prefab.toy-thing");
    const [root, hat] = document.entities as unknown as Record<string, Record<string, unknown>>[];
    assertEquals(root.id as unknown, "root");
    assertEquals(root.transform, { scale: { x: 2, y: 2, z: 2 } });
    assertEquals(hat.id as unknown, "toy-hat");
    assertEquals(hat.parent.entity, "root");
    assertEquals(hat.camera.follow, "root");
    assertEquals(hat.transform, {});
    assertEquals(document.entities.length, 2);
    loadDocument(prefabFormat, document, { registry: world.registry });
  } finally {
    game.stop();
  }
});

Deno.test("an unchanged Prefab saves back byte for byte; an edit keeps the base's keys", async () => {
  const game = await prefabGame();
  try {
    const world = game.world;
    const crate = fixture("prefab.toy-crate");
    spawnPrefab(world, "prefab.toy-crate", { id: "editing" });
    world.flush();
    const saved = prefabDocumentFromWorld(world, "editing", { base: crate });
    assertEquals(canonical(game, saved), canonical(game, crate));

    const lid = world.get(world.resource("stableIds").get("editing/lid")!)!;
    lid.mesh!.color = "ink";
    const edited = prefabDocumentFromWorld(world, "editing", { base: crate });
    const lidEntry = edited.entities[1] as unknown as Record<string, Record<string, unknown>>;
    assertEquals(lidEntry.mesh.color, "ink");
    assertEquals(lidEntry.mesh.family, "felt");
  } finally {
    game.stop();
  }
});

Deno.test("a variant saves patches and $add entries; a missing base entity is TAE7406", async () => {
  const game = await prefabGame();
  try {
    const world = game.world;
    const variant = fixture("prefab.toy-crate-red");
    spawnPrefab(world, "prefab.toy-crate-red", { id: "red" });
    world.flush();
    const saved = prefabDocumentFromWorld(world, "red", { base: variant });
    assertEquals(canonical(game, saved), canonical(game, variant));

    const lid = world.get(world.resource("stableIds").get("red/lid")!)!;
    lid.mesh!.color = "ink";
    const edited = prefabDocumentFromWorld(world, "red", { base: variant });
    const byId = new Map(edited.entities.map((entry) => [entry.id, entry]));
    assertEquals(byId.get("lid"), { id: "lid", mesh: { color: "ink" } } as never);
    assert(byId.get("gear")?.$add === true);

    world.despawn(lid);
    world.flush();
    const error = assertThrows(
      () => prefabDocumentFromWorld(world, "red", { base: variant }),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE7406"));
  } finally {
    game.stop();
  }
});

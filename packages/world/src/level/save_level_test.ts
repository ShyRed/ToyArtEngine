/**
 * Saving a Level (WLD-01 "save", D4, M04 §6.8): load -> save -> formatDocument reproduces the
 * canonical file; an edit saves exactly its diff; editor-only, despawned and missing-Prefab entries
 * and pinned instance patches survive byte for byte; `removeMissing` retires ids.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { captureLogs, type LevelDocument, type World } from "@toyart/engine";
import { prefabFixtures } from "../test_support.ts";
import { levelGame, yardLevel } from "./level_test_support.ts";
import { levelDocumentFromWorld } from "./save_level.ts";

/** Canonical text of a document value. */
function canonical(document: unknown): string {
  return formatDocument(document as LevelDocument);
}

/** Loads `level` (canonicalized first) and returns the Game plus the save of the loaded World. */
async function loadAndSave(level: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const text = canonical(level);
  const { game } = await levelGame([JSON.parse(text)], options);
  const logs = captureLogs();
  await game.loadLevel(String(level.id));
  logs.dispose();
  const base = game.world.resource("level").document!;
  const save = (removeMissing = false) =>
    canonical(levelDocumentFromWorld(game.world, { base, removeMissing }));
  return { game, text, save };
}

/** The live Entity with a Stable ID. */
function entity(world: World, uid: string) {
  return world.get(world.resource("stableIds").get(uid)!)!;
}

Deno.test("load -> save reproduces the canonical file when nothing changed", async () => {
  const { game, text, save } = await loadAndSave(yardLevel());
  try {
    assertEquals(save(), text);
  } finally {
    game.stop();
  }
});

Deno.test("moving a crate and recoloring an instance child saves exactly those patches", async () => {
  const { game, save } = await loadAndSave(yardLevel());
  try {
    const world = game.world;
    world.add(entity(world, "crate-1"), "transform", { position: { x: 4, y: 0, z: -1 } });
    world.add(entity(world, "stack/middle/lid"), "mesh", {
      ...entity(world, "stack/middle/lid").mesh!,
      color: "ink",
    });
    const saved = JSON.parse(save()) as LevelDocument;
    const crate = saved.entities.find((entry) => entry.id === "crate-1")!;
    assertEquals(crate.transform, { position: { x: 4, y: 0, z: -1 } });
    assertEquals(crate.$overrides, { lid: { mesh: { color: "collectible" } } });
    const stack = saved.entities.find((entry) => entry.id === "stack")!;
    assertEquals(stack.$overrides, { "middle/lid": { mesh: { color: "ink" } } });
    assertEquals(Object.keys(stack).sort(), ["$overrides", "$prefab", "id", "transform"]);
  } finally {
    game.stop();
  }
});

Deno.test("editor-only and script-despawned entries survive verbatim; removeMissing retires the despawned", async () => {
  const level = yardLevel({
    script: "dropFloor",
    componentVersions: { ...yardLevel().componentVersions as object, persistence: 1 },
    entities: [
      ...(yardLevel().entities as unknown[]),
      {
        id: "editor-note",
        transform: { position: { x: 0, y: 4, z: 0 } },
        persistence: { editorOnly: true },
      },
    ],
  });
  const { game, text, save } = await loadAndSave(level, {
    levelScripts: {
      dropFloor: (world: World) => {
        world.despawn(world.get(world.resource("stableIds").get("floor")!)!);
      },
    },
  });
  try {
    assertEquals(game.world.resource("stableIds").get("editor-note"), undefined);
    assertEquals(save(), text);
    const removed = JSON.parse(save(true)) as LevelDocument;
    // An editorOnly entry is absent because a runtime load skips it, not because it was deleted.
    assertEquals(removed.retiredIds, ["floor"]);
    assert(!removed.entities.some((entry) => entry.id === "floor"));
    assert(removed.entities.some((entry) => entry.id === "editor-note"));
  } finally {
    game.stop();
  }
});

Deno.test("a pin equal to the Prefab's value stays a pin, and wins after the Prefab changes", async () => {
  const pinned = yardLevel({
    entities: [{ id: "crate-1", $prefab: "prefab.toy-crate", mesh: { color: "light-wood" } }],
    componentVersions: { mesh: 1 },
  });
  const first = await loadAndSave(pinned);
  try {
    assertEquals(first.save(), first.text);
  } finally {
    first.game.stop();
  }
  // The Prefab's root color changes; the pinned instance keeps its color and its pin.
  const crates = (await prefabFixtures()).map((document) => {
    if (document.id !== "prefab.toy-crate") return document;
    const entities = (document.entities as { id: string; mesh?: Record<string, unknown> }[]).map(
      (entry) => entry.id === "root" ? { ...entry, mesh: { ...entry.mesh, color: "sky" } } : entry,
    );
    return { ...document, entities };
  });
  const { createGame } = await import("@toyart/engine");
  const { memoryAssets } = await import("../test_support.ts");
  const game = createGame({
    headless: true,
    assets: await memoryAssets([...crates, JSON.parse(first.text)]),
  });
  await game.start();
  try {
    await game.loadLevel("level.yard");
    assertEquals(entity(game.world, "crate-1").mesh!.color, "light-wood");
    assertEquals(
      canonical(
        levelDocumentFromWorld(game.world, { base: game.world.resource("level").document! }),
      ),
      first.text,
    );
  } finally {
    game.stop();
  }
});

Deno.test("an instance of a missing Prefab is saved back unchanged", async () => {
  const level = yardLevel({
    entities: [
      {
        id: "ghost",
        $prefab: "prefab.not-there",
        transform: { position: { x: 1, y: 0, z: 0 } },
        $overrides: { lid: { mesh: { color: "ink" } } },
      },
    ],
    componentVersions: { mesh: 1, transform: 1 },
  });
  const { game, text, save } = await loadAndSave(level);
  try {
    assertEquals(entity(game.world, "ghost").prefabInstance!.unresolved, true);
    assertEquals(save(), text);
  } finally {
    game.stop();
  }
});

Deno.test("live Entities with a new uid are appended; uid-less spawns are not written", async () => {
  const { game, save } = await loadAndSave(yardLevel());
  try {
    game.world.spawn({ uid: { value: "added" }, transform: { position: { x: 0, y: 1, z: 0 } } });
    game.world.spawn({ transform: {} });
    const saved = JSON.parse(save()) as LevelDocument;
    assertEquals(saved.entities.at(-1), {
      id: "added",
      transform: { position: { x: 0, y: 1, z: 0 } },
    });
    assertEquals(saved.entities.length, (yardLevel().entities as unknown[]).length + 1);
  } finally {
    game.stop();
  }
});

/** The yard with an editorOnly note and an instance whose lid child is editorOnly. */
function yardWithEditorOnly() {
  return yardLevel({
    componentVersions: { ...yardLevel().componentVersions as object, persistence: 1 },
    entities: [
      ...(yardLevel().entities as Record<string, unknown>[]).filter((entry) =>
        entry.id !== "crate-1"
      ),
      {
        id: "crate-1",
        $prefab: "prefab.toy-crate",
        transform: { position: { x: 2, y: 0, z: -1 } },
        $overrides: { lid: { mesh: { color: "collectible" }, persistence: { editorOnly: true } } },
      },
      {
        id: "editor-note",
        transform: { position: { x: 0, y: 4, z: 0 } },
        persistence: { editorOnly: true },
      },
    ],
  });
}

Deno.test("removeMissing keeps editorOnly entries and the overrides of editorOnly instance children", async () => {
  const { game, text, save } = await loadAndSave(yardWithEditorOnly());
  try {
    assertEquals(game.world.resource("stableIds").get("crate-1/lid"), undefined);
    assertEquals(save(true), text);
  } finally {
    game.stop();
  }
});

Deno.test("a request with spawnEditorOnly spawns editorOnly entries and instance children", async () => {
  const { game, text } = await loadAndSave(yardWithEditorOnly());
  try {
    const control = game.world.resource("level");
    const base = control.document!;
    control.request(base, { script: false, spawnEditorOnly: true });
    const stableIds = game.world.resource("stableIds");
    assert(stableIds.get("editor-note") !== undefined);
    assert(stableIds.get("crate-1/lid") !== undefined);
    assertEquals(
      canonical(levelDocumentFromWorld(game.world, { base, removeMissing: true })),
      text,
    );
  } finally {
    game.stop();
  }
});

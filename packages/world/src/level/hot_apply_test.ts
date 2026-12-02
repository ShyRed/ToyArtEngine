/**
 * Hot apply (AST-09, WLD-14, M04 §6.9): the diff by Stable ID, remove + add of changed Components
 * only, `atSpawnPoint` Entities keep their runtime transform, uid-less Entities are never touched,
 * and the end-to-end path (a changed document in the registry -> re-resolve -> apply at the next
 * Tick boundary, `lastHotReload` recorded; a broken edit logs TAE7307 and keeps the Level).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, type World } from "@toyart/engine";
import { manifestFor, prefabFixtures } from "../test_support.ts";
import type { ResolvedLevel } from "../seams.ts";
import { applyLevelDiff, diffResolvedLevels } from "./hot_apply.ts";
import { levelGame, yardLevel } from "./level_test_support.ts";

/** A copy of the yard Level with its entries edited by `edit`. */
function editedYard(edit: (entities: Record<string, unknown>[]) => Record<string, unknown>[]) {
  const level = yardLevel();
  return {
    ...level,
    componentVersions: { ...level.componentVersions as Record<string, number>, light: 1 },
    entities: edit(structuredClone(level.entities as Record<string, unknown>[])),
  };
}

/** The live Entity with a Stable ID. */
function entity(world: World, uid: string) {
  const id = world.resource("stableIds").get(uid);
  return id === undefined ? undefined : world.get(id);
}

/** Steps one Tick per event-loop turn until `promise` settles (the apply waits for a Tick boundary). */
async function stepUntil<T>(game: { step(ticks: number): void }, promise: Promise<T>): Promise<T> {
  let settled = false;
  promise.then(() => settled = true, () => settled = true);
  for (let i = 0; i < 100 && !settled; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    if (!settled) game.step(1);
  }
  return await promise;
}

/** The current resolved Level (internal seam of LevelControl). */
function resolvedOf(world: World): ResolvedLevel {
  return (world.resource("level") as unknown as { resolvedLevel: ResolvedLevel }).resolvedLevel;
}

Deno.test("diffResolvedLevels lists spawned, despawned and changed Components by Stable ID", async () => {
  const { game } = await levelGame([yardLevel()]);
  try {
    await game.loadLevel("level.yard");
    const before = resolvedOf(game.world);
    await game.loadLevel(editedYard((entities) => {
      entities[0].mesh = { shape: "box", size: { x: 10, y: 0.2, z: 10 }, color: "ink" };
      entities.splice(2, 1); // camera
      entities.push({ id: "new-light", transform: {}, light: {} });
      (entities[2].$overrides as Record<string, unknown>).lid = { mesh: { color: "hazard" } };
      return entities;
    }) as never);
    const after = resolvedOf(game.world);
    const diff = diffResolvedLevels(before, after);
    assertEquals(diff.spawn, ["new-light"]);
    assertEquals(diff.despawn, ["camera"]);
    assertEquals(diff.change, { floor: ["mesh"], "crate-1/lid": ["mesh"] });
    assertEquals(diff.settingsChanged, false);
  } finally {
    game.stop();
  }
});

Deno.test("applyLevelDiff replaces only changed Components and keeps atSpawnPoint transforms", async () => {
  const { game } = await levelGame([yardLevel()]);
  try {
    await game.loadLevel("level.yard");
    const world = game.world;
    const before = resolvedOf(world);
    // Runtime state the hot apply must keep:
    world.add(entity(world, "floor")!, "transform", { position: { x: 0, y: -1, z: 0 } });
    world.add(entity(world, "player")!, "transform", { position: { x: 9, y: 0.5, z: 9 } });
    const loose = world.spawn({ transform: {}, mesh: { color: "sky" } });
    const edited = editedYard((entities) => {
      entities[0].mesh = { shape: "box", color: "ink" };
      entities[1].transform = { position: { x: -4, y: 0.5, z: 0 } };
      entities[1].mesh = { shape: "capsule" };
      return entities;
    });
    const { game: other } = await levelGame([edited]);
    await other.loadLevel("level.yard");
    const after = resolvedOf(other.world);
    other.stop();
    const diff = diffResolvedLevels(before, after);
    assertEquals(diff.change, { floor: ["mesh"], player: ["mesh", "transform"] });
    applyLevelDiff(world, after, diff);
    assertEquals(entity(world, "floor")!.mesh!.color, "ink");
    assertEquals(
      entity(world, "floor")!.transform!.position,
      { x: 0, y: -1, z: 0 },
      "untouched Component",
    );
    assertEquals(
      entity(world, "player")!.transform!.position,
      { x: 9, y: 0.5, z: 9 },
      "atSpawnPoint keeps transform",
    );
    assertEquals(entity(world, "player")!.mesh!.shape, "capsule");
    assertEquals(world.get(loose.id)!.mesh!.color, "sky", "uid-less Entities are never touched");
  } finally {
    game.stop();
  }
});

Deno.test("a changed Level document is re-resolved and applied at the next Tick boundary", async () => {
  const { game, content } = await levelGame([yardLevel()]);
  try {
    await game.loadLevel("level.yard");
    const level = game.world.resource("level") as unknown as {
      applyContentChange(change: { assetId: string; receivedAt?: number }): Promise<boolean>;
      lastHotReload: { assetId: string; changed: number; spawned: number; tick: number } | null;
    };
    const moved = editedYard((entities) => {
      entities[3].transform = { position: { x: 5, y: 0, z: -1 } };
      return entities;
    });
    const changed = new Promise<void>((resolve) => {
      const off = game.assets.onChange((change) => {
        if (change.id === "level.yard") {
          off();
          resolve();
        }
      });
    });
    const serial = (level as unknown as { loadSerial: number }).loadSerial;
    const documentBefore = game.world.resource("level").document;
    game.assets.setManifest(await manifestFor(content, [...(await prefabFixtures()), moved]));
    await changed;
    const applied = level.applyContentChange({ assetId: "level.yard", receivedAt: Date.now() });
    assertEquals(await stepUntil(game, applied), true);
    assert(game.world.resource("level").document !== documentBefore, "the document is replaced");
    assertEquals(
      (level as unknown as { loadSerial: number }).loadSerial,
      serial,
      "a hot reload is not a Level load (M12 §13.1)",
    );
    assertEquals(entity(game.world, "crate-1")!.transform!.position.x, 5);
    assertEquals(entity(game.world, "crate-1/lid")!.transform!.position.x, 5, "children follow");
    assertEquals(level.lastHotReload?.assetId, "level.yard");
    assertEquals(level.lastHotReload?.changed, 1);
    assertEquals(level.lastHotReload?.tick, game.world.resource("time").tick);
    assertEquals(await level.applyContentChange({ assetId: "mesh.unrelated" }), false);

    // A broken edit logs TAE7307 and keeps the running Level.
    const broken = editedYard((entities) => [...entities, { id: "Bad Id", transform: {} }]);
    const logs = captureLogs();
    game.assets.setManifest(await manifestFor(content, [...(await prefabFixtures()), broken]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assertEquals(await stepUntil(game, level.applyContentChange({ assetId: "level.yard" })), false);
    logs.dispose();
    assert(logs.records.some((record) => record.code === "TAE7307"));
    assertEquals(entity(game.world, "crate-1")!.transform!.position.x, 5);
  } finally {
    game.stop();
  }
});

Deno.test("a changed transform on a physics Entity is replaced in place (no TAE6103)", async () => {
  const withBlock = (x: number) =>
    yardLevel({
      componentVersions: {
        atSpawnPoint: 1,
        camera: 1,
        collider: 1,
        mesh: 1,
        spawnPoint: 1,
        transform: 1,
      },
      entities: [
        ...(yardLevel().entities as Record<string, unknown>[]),
        {
          id: "block",
          transform: { position: { x, y: 2, z: 0 } },
          collider: { shape: { kind: "box" } },
        },
      ],
    });
  const { game } = await levelGame([withBlock(0)]);
  try {
    await game.loadLevel("level.yard");
    game.step(1);
    const world = game.world;
    const before = resolvedOf(world);
    const { game: other } = await levelGame([withBlock(6)]);
    await other.loadLevel("level.yard");
    const after = resolvedOf(other.world);
    other.stop();
    const diff = diffResolvedLevels(before, after);
    assertEquals(diff.change, { block: ["transform"] });
    const block = entity(world, "block")!;
    const logs = captureLogs();
    applyLevelDiff(world, after, diff);
    game.step(1);
    logs.dispose();
    assertEquals(
      logs.records.filter((record) => record.code === "TAE6103").map((record) => record.code),
      [],
      "the collider never sees its Entity without a transform",
    );
    assertEquals(entity(world, "block"), block, "same Entity");
    assertEquals(block.transform!.position.x, 6);
  } finally {
    game.stop();
  }
});

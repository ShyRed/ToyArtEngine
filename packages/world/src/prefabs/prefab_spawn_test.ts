/**
 * Exit criterion 3 (WLD-03, M04 §7.3): a nested Prefab with an instance override and a Prefab
 * Variant spawn correctly by name: Stable IDs, override colors, parents and World Positions after
 * one Tick; inside a phase the spawn is deferred; unknown and unloaded Prefabs are TAE7401/TAE7402.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import {
  createGame,
  definePlugin,
  defineSystem,
  type Entity,
  isToyArtError,
  ToyArtError,
} from "@toyart/engine";
import { memoryAssets, prefabFixtures } from "../test_support.ts";
import { spawnPrefab } from "./spawn_prefab.ts";

const PREFABS = ["prefab.toy-crate", "prefab.toy-crate-red", "prefab.gear", "prefab.crate-stack"];

/** A started headless Game whose registry holds the fixture Prefabs (all preloaded). */
async function prefabGame(preload = true) {
  const game = createGame({ headless: true, assets: await memoryAssets(await prefabFixtures()) });
  await game.start();
  if (preload) await game.assets.preload(PREFABS);
  return game;
}

/** The live Entity with a Stable ID. */
function byUid(
  world: {
    resource(name: "stableIds"): { get(uid: string): number | undefined };
    get(id: number): Entity | undefined;
  },
  uid: string,
): Entity {
  const id = world.resource("stableIds").get(uid);
  assert(id !== undefined, `no Entity "${uid}"`);
  return world.get(id)!;
}

Deno.test("crate-stack spawns 7 Entities with nested Stable IDs and the nested override color", async () => {
  const game = await prefabGame();
  try {
    const world = game.world;
    const root = spawnPrefab(world, "prefab.crate-stack", { id: "stack" });
    assertEquals(world.size, 7);
    const uids = world.entities.map((entity) => entity.uid?.value).sort();
    assertEquals(uids, [
      "stack",
      "stack/bottom",
      "stack/bottom/lid",
      "stack/middle",
      "stack/middle/lid",
      "stack/top",
      "stack/top/lid",
    ]);
    assertEquals(byUid(world, "stack").id, root);
    assertEquals(byUid(world, "stack/top/lid").mesh!.color, "collectible");
    assertEquals(byUid(world, "stack/middle/lid").mesh!.color, "tomato");
    assertEquals(byUid(world, "stack/bottom/lid").mesh!.color, "tomato");
    assertEquals(byUid(world, "stack/middle").parent!.entity, byUid(world, "stack/bottom").id);
    assertEquals(byUid(world, "stack/top/lid").parent!.entity, byUid(world, "stack/top").id);
    assertEquals(byUid(world, "stack/top/lid").prefabInstance, {
      prefab: "prefab.crate-stack",
      path: "top/lid",
      unresolved: false,
    });
  } finally {
    game.stop();
  }
});

Deno.test("the variant spawns root, lid override and the added nested gear with World Positions", async () => {
  const game = await prefabGame();
  try {
    const world = game.world;
    spawnPrefab(world, "prefab.toy-crate-red", {
      id: "red",
      at: { x: 2, z: -1 },
      overrides: { lid: { mesh: { color: "ink" } } },
    });
    game.step(1);
    const root = byUid(world, "red");
    assertEquals(root.mesh!.color, "hazard");
    assertEquals(root.mesh!.family, "paintedMetal");
    assertEquals(root.mesh!.shape, "roundedBox", "base data stays under the variant patch");
    assertEquals(root.collider !== undefined && root.rigidBody?.kind, "fixed");
    const lid = byUid(world, "red/lid");
    assertEquals(lid.mesh!.color, "ink");
    assertEquals(lid.mesh!.family, "felt");
    const gear = byUid(world, "red/gear");
    const axle = byUid(world, "red/gear/axle");
    assertEquals(gear.parent!.entity, lid.id);
    assertEquals(axle.parent!.entity, gear.id);
    assertEquals(gear.idleMotion!.spin, true);
    assertEquals(gear.prefabInstance!.prefab, "prefab.toy-crate-red");
    const p = (entity: Entity) => entity.transform!.position;
    assertEquals(p(root), { x: 2, y: 0, z: -1 });
    assertAlmostEquals(p(lid).y, 0.33, 1e-9);
    assertAlmostEquals(p(gear).y, 0.53, 1e-9);
    assertAlmostEquals(p(gear).x, 2, 1e-9);
    assertAlmostEquals(p(axle).z, -1, 1e-9);
  } finally {
    game.stop();
  }
});

Deno.test("without an id no uid is assigned; patch and rotation apply to the root", async () => {
  const game = await prefabGame();
  try {
    const world = game.world;
    const root = world.get(spawnPrefab(world, "prefab.gear", {
      patch: { mesh: { color: "hazard" } },
      rotation: { x: 0, y: 1, z: 0, w: 0 },
    }))!;
    assertEquals(world.entities.every((entity) => entity.uid === undefined), true);
    assertEquals(root.mesh!.color, "hazard");
    assertEquals(root.transform!.rotation, { x: 0, y: 1, z: 0, w: 0 });
    assertEquals(world.size, 2);
  } finally {
    game.stop();
  }
});

Deno.test("spawnPrefab inside a System is deferred until the phase-end flush", async () => {
  let spawned = -1;
  let sizeInside = -1;
  const game = createGame({
    headless: true,
    assets: await memoryAssets(await prefabFixtures()),
    plugins: [definePlugin({
      name: "spawner",
      systems: {
        drop: defineSystem({
          run(world) {
            if (spawned !== -1) return;
            spawned = spawnPrefab(world, "prefab.gear", { id: "dropped", at: { y: 2 } });
            sizeInside = world.size;
          },
        }),
      },
    })],
  });
  await game.start();
  await game.assets.preload(["prefab.gear"]);
  try {
    game.step(1);
    assertEquals(sizeInside, 0);
    assertEquals(game.world.size, 2);
    assertEquals(game.world.resource("stableIds").get("dropped"), spawned);
  } finally {
    game.stop();
  }
});

Deno.test("unknown Prefabs are TAE7401 with did-you-mean; known but unloaded ones TAE7402", async () => {
  const game = await prefabGame(false);
  try {
    const unknown = assertThrows(() => spawnPrefab(game.world, "prefab.gaer"), ToyArtError);
    assert(isToyArtError(unknown, "TAE7401"));
    assert(unknown.message.includes("prefab.gear"));
    const unloaded = assertThrows(() => spawnPrefab(game.world, "prefab.gear"), ToyArtError);
    assert(isToyArtError(unloaded, "TAE7402"));
    await game.assets.preload(["prefab.gear"]);
    const lidless = assertThrows(
      () => spawnPrefab(game.world, "prefab.gear", { overrides: { axel: {} } }),
      ToyArtError,
    );
    assert(isToyArtError(lidless, "TAE7407"));
    assert(lidless.message.includes("axle"));
  } finally {
    game.stop();
  }
});

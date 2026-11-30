/**
 * Prefab overrides for the editor (M08 §11): `instanceOverrides` reads an instance's patch against
 * its Prefab; `applyOverridesToPrefab` writes it into the Prefab document, and an instance of the
 * applied Prefab then needs no overrides.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { prefabFixtures } from "../test_support.ts";
import { levelGame, yardLevel } from "../level/level_test_support.ts";
import type { PrefabDocument } from "./prefab_document.ts";
import { applyOverridesToPrefab, instanceOverrides } from "./prefab_overrides.ts";

const crate = (await prefabFixtures()).find((document) =>
  document.id === "prefab.toy-crate"
) as unknown as PrefabDocument;

Deno.test("instanceOverrides lists the authored and the live changes of an instance", async () => {
  const { game } = await levelGame([yardLevel()]);
  try {
    await game.loadLevel("level.yard");
    const world = game.world;
    assertEquals(instanceOverrides(world, "crate-1"), {
      id: "crate-1",
      $prefab: "prefab.toy-crate",
      transform: { position: { x: 2, y: 0, z: -1 } },
      $overrides: { lid: { mesh: { color: "collectible" } } },
    });
    const root = world.get(world.resource("stableIds").get("crate-1")!)!;
    world.remove(root, "rigidBody");
    const overrides = instanceOverrides(world, "crate-1") as unknown as Record<string, unknown>;
    assertEquals(overrides.rigidBody, null);
  } finally {
    game.stop();
  }
});

Deno.test("applyOverridesToPrefab merges root and child patches; nulls remove Components", () => {
  const applied = applyOverridesToPrefab(crate, {
    id: "crate-1",
    $prefab: "prefab.toy-crate",
    rigidBody: null,
    mesh: { color: "hazard" },
    $overrides: { lid: { mesh: { color: "collectible" }, name: { value: "Lid" } } },
  } as never);
  const [root, lid] = applied.entities as unknown as Record<string, Record<string, unknown>>[];
  assertEquals(root.rigidBody, undefined);
  assertEquals(root.mesh.color, "hazard");
  assertEquals(root.mesh.family, "wood");
  assertEquals(lid.mesh.color, "collectible");
  assertEquals(lid.name, { value: "Lid" });
  assertEquals(applied.componentVersions.name, 1);
  // The input is unchanged.
  assertEquals((crate.entities[0] as Record<string, unknown>).rigidBody, { kind: "fixed" });
});

Deno.test("a variant gains patch entries; nested paths go into $overrides; nulls stay", () => {
  const variant = {
    type: "prefab",
    formatVersion: 1,
    id: "prefab.variant",
    base: "prefab.toy-crate",
    componentVersions: { mesh: 1 },
    entities: [{ id: "gear", $prefab: "prefab.gear", $add: true, parent: { entity: "lid" } }],
  } as unknown as PrefabDocument;
  const applied = applyOverridesToPrefab(variant, {
    id: "x",
    $prefab: "prefab.variant",
    rigidBody: null,
    $overrides: { lid: { mesh: { color: "ink" } }, "gear/arm": { mesh: { color: null } } },
  } as never);
  const byId = new Map(
    applied.entities.map((entry) => [entry.id, entry as Record<string, unknown>]),
  );
  assertEquals(byId.get("root"), { id: "root", rigidBody: null });
  assertEquals(byId.get("lid"), { id: "lid", mesh: { color: "ink" } });
  assertEquals(byId.get("gear")!.$overrides, { arm: { mesh: { color: null } } });
});

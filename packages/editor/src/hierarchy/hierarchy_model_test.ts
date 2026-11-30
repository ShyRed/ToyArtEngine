/**
 * The hierarchy model (M08 §9): roots in working-document order with new ones appended, children
 * under their parent, Prefab instances folded, uid-less Entities greyed at the end, search by
 * name, Stable ID and `c:component`, the virtualised range, and Duplicate's new Stable IDs and
 * offset.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { headlessGame } from "../editor_test_support.ts";
import { MOVE_SNAP_M } from "../gizmos/snapping.ts";
import { planDuplicate } from "./duplicate.ts";
import { HIERARCHY_ROW_PX, hierarchyRows, visibleRange } from "./hierarchy_model.ts";

Deno.test("rows follow the working order, nest children and fold instances", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    const b = world.spawn({ uid: { value: "b" }, transform: {}, name: { value: "Bee" } });
    world.spawn({ uid: { value: "a" }, transform: {} });
    world.spawn({ uid: { value: "kid" }, transform: {}, parent: { entity: b.id } });
    const crate = world.spawn({
      uid: { value: "crate" },
      transform: {},
      prefabInstance: { prefab: "prefab.toy-crate", path: "" },
    });
    world.spawn({
      uid: { value: "crate/lid" },
      transform: {},
      parent: { entity: crate.id },
      prefabInstance: { prefab: "prefab.toy-crate", path: "lid" },
    });
    world.spawn({ uid: { value: "new" }, transform: {} });
    world.spawn({ transform: {} });
    const rows = hierarchyRows(world, { order: ["crate", "a", "b"] });
    assertEquals(rows.map((row) => [row.uid, row.depth]), [
      ["crate", 0],
      ["a", 0],
      ["b", 0],
      ["kid", 1],
      ["new", 0],
      [null, 0],
    ]);
    assertEquals(rows[0].instance && !rows[0].expanded, true);
    assertEquals(rows[2].label, "Bee");
    const open = hierarchyRows(world, { order: ["crate"], expanded: new Set(["crate"]) });
    assertEquals(open[1].uid, "crate/lid");
    assertEquals(open[1].readOnlyName, true);
    const found = hierarchyRows(world, { order: [], search: "c:prefabInst" });
    assertEquals(found.filter((row) => row.match).map((row) => row.uid), ["crate", "crate/lid"]);
    assertEquals(hierarchyRows(world, { order: [], search: "bee" }).map((row) => row.uid), ["b"]);
  } finally {
    game.stop();
  }
});

Deno.test("visibleRange covers the viewport plus one row", () => {
  assertEquals(visibleRange(0, HIERARCHY_ROW_PX * 10, 10_000), { start: 0, end: 11 });
  assertEquals(visibleRange(HIERARCHY_ROW_PX * 100, HIERARCHY_ROW_PX * 10, 10_000), {
    start: 99,
    end: 111,
  });
  assertEquals(visibleRange(0, 1000, 3), { start: 0, end: 3 });
});

Deno.test("duplicate allocates new Stable IDs, keeps references inside the copy and offsets roots", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    const tree = world.spawn({
      uid: { value: "tree-1" },
      transform: { position: { x: 1, y: 0, z: 0 } },
    });
    world.spawn({ uid: { value: "leaf" }, transform: {}, parent: { entity: tree.id } });
    const plan = planDuplicate(world, ["tree-1"], "topDown", new Set(["tree-2"]));
    assertEquals(plan.roots, ["tree-3"]);
    const ids = plan.entries.map((entry) => entry.id);
    assertEquals(ids, ["tree-3", "leaf-1"]);
    const root = plan.entries[0] as { transform: { position: { x: number } } };
    assertEquals(root.transform.position.x, 1 + MOVE_SNAP_M);
    assertEquals((plan.entries[1] as { parent: { entity: string } }).parent.entity, "tree-3");
  } finally {
    game.stop();
  }
});

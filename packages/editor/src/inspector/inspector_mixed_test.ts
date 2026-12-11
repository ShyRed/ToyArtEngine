/**
 * Several Entities in the inspector (M22 §9): only shared Components show, differing values are
 * mixed, and one edit writes every Entity in one undo step labelled "… on <n> Entities".
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { defineComponent, definePlugin, field, type World } from "@toyart/core";
import { headlessGame } from "../editor_test_support.ts";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { eulerDegToQuat, quatToEulerDeg } from "./field_input.ts";
import {
  addComponentCommand,
  isMixed,
  sameValue,
  sharedComponents,
  valuesAt,
  withItem,
  withoutItem,
  writeEachFieldCommand,
  writeFieldCommand,
  writeQuatAxisCommand,
} from "./mixed_values.ts";

Deno.test("values that differ are mixed; equal structured values are not", () => {
  const datas = [
    { position: { x: 1, y: 2, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
    { position: { x: 3, y: 2, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
  ];
  assert(isMixed(datas, "position"));
  assert(isMixed(datas, "position.x"));
  assert(!isMixed(datas, "position.y"));
  assert(!isMixed(datas, "scale"));
  assertEquals(valuesAt(datas, "position.x"), [1, 3]);
  assert(sameValue([1, { a: 2 }], [1, { a: 2 }]));
  assert(!sameValue([1], { 0: 1 }));
  assert(sameValue(Number.NaN, Number.NaN));
});

Deno.test("only Components every inspected Entity has are shown", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "a" }, transform: {}, hidden: {} } as never);
    world.spawn({ uid: { value: "b" }, transform: {} });
    const records = ["a", "b"].map((uid) =>
      entityByUid(world, uid) as unknown as Record<string, unknown>
    );
    const names = sharedComponents(world.registry.components(), records).map((c) => c.name);
    assert(names.includes("transform"));
    assert(!names.includes("hidden"));
    assertEquals(sharedComponents(world.registry.components(), []), []);
  } finally {
    game.stop();
  }
});

Deno.test("an edit of a mixed field writes every Entity in one undo step", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    for (const [uid, x] of [["a", 1], ["b", 2], ["c", 3]] as const) {
      world.spawn({ uid: { value: uid }, transform: { position: { x, y: 0, z: 0 } } } as never);
    }
    const stack = createCommandStack(world);
    const xs = () => ["a", "b", "c"].map((uid) => entityByUid(world, uid)!.transform!.position.x);
    const command = writeFieldCommand(["a", "b", "c"], "transform", "position.x", 7);
    assertEquals(command.label, "Set transform.position.x on 3 Entities");
    stack.run(command);
    assertEquals(xs(), [7, 7, 7]);
    assertEquals(stack.history().length, 1);
    stack.undo();
    assertEquals(xs(), [1, 2, 3]);
    assertEquals(
      writeFieldCommand(["a"], "transform", "position.x", 1).label,
      "Set transform.position.x",
    );
  } finally {
    game.stop();
  }
});

/** A Component with a list, for list edits on several Entities. */
const Tags = defineComponent("editorTags", {
  doc: "Test Component with a list.",
  fields: {
    values: field.list(field.number(), { maxLength: 8 }),
    brightness: field.number({ default: 1 }),
  },
});
const TAGS_PLUGIN = definePlugin({ name: "editorTagsTest", components: [Tags] });

/** The Component data of `uid` (a record of field values). */
function dataOf(world: World, uid: string, component: string): Record<string, unknown> {
  return (entityByUid(world, uid) as unknown as Record<string, Record<string, unknown>>)[
    component
  ];
}

Deno.test("Add Component on a mixed selection keeps the data of Entities that have it", async () => {
  const game = await headlessGame([TAGS_PLUGIN]);
  try {
    const world = game.world;
    world.spawn({ uid: { value: "a" }, editorTags: { values: [4], brightness: 7 } } as never);
    world.spawn({ uid: { value: "b" } } as never);
    world.spawn({ uid: { value: "c" } } as never);
    const stack = createCommandStack(world);
    const uids = ["a", "b", "c"];
    const records = () =>
      uids.map((uid) => entityByUid(world, uid) as unknown as Record<string, unknown>);
    const command = addComponentCommand(uids, records(), "editorTags")!;
    assertEquals(command.label, "Add editorTags to 2 Entities");
    stack.run(command);
    assertEquals(dataOf(world, "a", "editorTags"), { values: [4], brightness: 7 });
    assertEquals(dataOf(world, "b", "editorTags"), { values: [], brightness: 1 });
    assertEquals(dataOf(world, "c", "editorTags"), { values: [], brightness: 1 });
    stack.undo();
    assertEquals(dataOf(world, "a", "editorTags"), { values: [4], brightness: 7 });
    assertEquals(dataOf(world, "b", "editorTags"), undefined);
    const [withTags] = records();
    assertEquals(addComponentCommand(["a", "a"], [withTags, withTags], "editorTags"), null);
    assertEquals(
      addComponentCommand(["a", "b"], records().slice(0, 2), "editorTags")?.label,
      "Add editorTags",
    );
  } finally {
    game.stop();
  }
});

Deno.test("a rotation axis edit on several Entities keeps each one's other axes", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    const rotations = { a: { x: 10, y: 20, z: 30 }, b: { x: -40, y: 50, z: 60 } };
    for (const [uid, euler] of Object.entries(rotations)) {
      world.spawn({ uid: { value: uid }, transform: { rotation: eulerDegToQuat(euler) } } as never);
    }
    const stack = createCommandStack(world);
    const datas = () => ["a", "b"].map((uid) => dataOf(world, uid, "transform"));
    const command = writeQuatAxisCommand(["a", "b"], datas(), "transform", "rotation", "y", 5);
    assertEquals(command.label, "Set transform.rotation on 2 Entities");
    stack.run(command);
    const eulers = datas().map((data) =>
      quatToEulerDeg(data.rotation as { x: number; y: number; z: number; w: number })
    );
    for (const [index, expected] of [{ x: 10, y: 5, z: 30 }, { x: -40, y: 5, z: 60 }].entries()) {
      assertAlmostEquals(eulers[index].x, expected.x, 1e-6);
      assertAlmostEquals(eulers[index].y, expected.y, 1e-6);
      assertAlmostEquals(eulers[index].z, expected.z, 1e-6);
    }
    assertEquals(stack.history().length, 1);
  } finally {
    game.stop();
  }
});

Deno.test("adding a list item on several Entities appends to each one's own list", async () => {
  const game = await headlessGame([TAGS_PLUGIN]);
  try {
    const world = game.world;
    world.spawn({ uid: { value: "a" }, editorTags: { values: [1, 2] } } as never);
    world.spawn({ uid: { value: "b" }, editorTags: { values: [9] } } as never);
    const stack = createCommandStack(world);
    const datas = () => ["a", "b"].map((uid) => dataOf(world, uid, "editorTags"));
    assert(isMixed(datas(), "values"), "the lists differ: removal is disabled");
    stack.run(
      writeEachFieldCommand(
        ["a", "b"],
        datas(),
        "editorTags",
        "values",
        (list) => withItem(list, 0),
      ),
    );
    assertEquals(datas().map((data) => data.values), [[1, 2, 0], [9, 0]]);
    stack.undo();
    assertEquals(datas().map((data) => data.values), [[1, 2], [9]]);
    // Equal lists remove the same item from each.
    world.spawn({ uid: { value: "c" }, editorTags: { values: [3, 4] } } as never);
    world.spawn({ uid: { value: "d" }, editorTags: { values: [3, 4] } } as never);
    const same = () => ["c", "d"].map((uid) => dataOf(world, uid, "editorTags"));
    stack.run(
      writeEachFieldCommand(
        ["c", "d"],
        same(),
        "editorTags",
        "values",
        (list) => withoutItem(list, 0),
      ),
    );
    assertEquals(same().map((data) => data.values), [[4], [4]]);
  } finally {
    game.stop();
  }
});

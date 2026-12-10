/**
 * Several Entities in the inspector (M22 §9): only shared Components show, differing values are
 * mixed, and one edit writes every Entity in one undo step labelled "… on <n> Entities".
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { headlessGame } from "../editor_test_support.ts";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import {
  isMixed,
  sameValue,
  sharedComponents,
  valuesAt,
  writeFieldCommand,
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

/**
 * The History panel's jump (M22 §11): `jumpTo` undoes or redoes to a position in one call, the
 * redo branch stays until a new command, the labels follow, and the rows mark current and redo.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { headlessGame } from "../editor_test_support.ts";
import { createCommandStack } from "../commands/command_stack.ts";
import { entityByUid } from "../commands/entity_values.ts";
import { setFieldCommand } from "../commands/field_commands.ts";
import { historyRows } from "./history_rows.ts";

Deno.test("jumpTo moves back and forth through the history and keeps the redo branch", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "crate" }, transform: {} });
    const stack = createCommandStack(world);
    const x = () => entityByUid(world, "crate")!.transform!.position.x;
    for (const value of [1, 2, 3, 4]) {
      stack.run(setFieldCommand("crate", "transform", "position.x", value));
    }
    assertEquals(stack.position.value, 4);
    assertEquals(stack.entries.value.length, 4);
    stack.jumpTo(1);
    assertEquals(x(), 1);
    assertEquals(stack.position.value, 1);
    assertEquals(stack.entries.value.length, 4);
    assertEquals(stack.undoLabel.value, "Set transform.position.x");
    assert(stack.redoLabel.value !== null);
    stack.jumpTo(3);
    assertEquals(x(), 3);
    stack.jumpTo(0);
    assertEquals(x(), 0);
    assertEquals(stack.undoLabel.value, null);
    stack.jumpTo(99);
    assertEquals(x(), 4);
    assertEquals(stack.position.value, 4);
    assertEquals(stack.redoLabel.value, null);
    stack.jumpTo(2);
    stack.run(setFieldCommand("crate", "transform", "position.y", 5));
    assertEquals(stack.entries.value.length, 3);
    assertEquals(stack.position.value, 3);
  } finally {
    game.stop();
  }
});

Deno.test("history rows open with the Level, mark the current row and dim the redo branch", () => {
  const entries = [
    { label: "Move Entity", position: 1 },
    { label: "Rename Entity to Crate", position: 2 },
    { label: "Delete Entity", position: 3 },
  ];
  const rows = historyRows(entries, 2, "meadow");
  assertEquals(rows.map((row) => row.label), [
    "Opened meadow",
    "Move Entity",
    "Rename Entity to Crate",
    "Delete Entity",
  ]);
  assertEquals(rows.map((row) => row.current), [false, false, true, false]);
  assertEquals(rows.map((row) => row.redo), [false, false, false, true]);
  assertEquals(historyRows([], 0, null)[0], {
    label: "Opened Level",
    position: 0,
    current: true,
    redo: false,
  });
});

/**
 * The command stack (M08 §5): undo/redo, redo cleared by a new command, gestures as one step
 * (cancel restores), field writes merged inside a gesture, `sinceSave` across saves and undos, and
 * a throwing command reported as TAE9605 with the history unchanged.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { headlessGame } from "../editor_test_support.ts";
import { createCommandStack } from "./command_stack.ts";
import { setFieldCommand } from "./field_commands.ts";
import type { EditorCommand } from "./command.ts";
import { entityByUid } from "./entity_values.ts";

Deno.test("run, undo and redo; a new command clears redo", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "crate" }, transform: {} });
    const stack = createCommandStack(world);
    stack.run(setFieldCommand("crate", "transform", "position.x", 2));
    stack.run(setFieldCommand("crate", "transform", "position.y", 3));
    const crate = () => entityByUid(world, "crate")!;
    assertEquals(stack.history().length, 2);
    assert(stack.undo());
    assertEquals(crate().transform!.position.y, 0);
    assert(stack.canRedo.value);
    assert(stack.redo());
    assertEquals(crate().transform!.position.y, 3);
    stack.undo();
    stack.run(setFieldCommand("crate", "transform", "position.z", 1));
    assertEquals(stack.canRedo.value, false);
    assertEquals(stack.redo(), false);
  } finally {
    game.stop();
  }
});

Deno.test("a gesture is one step; field writes merge; cancel restores", async () => {
  const game = await headlessGame();
  try {
    const world = game.world;
    world.spawn({ uid: { value: "crate" }, transform: {} });
    const stack = createCommandStack(world);
    const gesture = stack.beginGesture("Move crate");
    for (let i = 1; i <= 30; i++) stack.run(setFieldCommand("crate", "transform", "position.x", i));
    gesture.end();
    assertEquals(stack.history(), ["Move crate"]);
    stack.undo();
    assertEquals(entityByUid(world, "crate")!.transform!.position.x, 0);
    stack.redo();
    assertEquals(entityByUid(world, "crate")!.transform!.position.x, 30);

    const cancelled = stack.beginGesture("Move again");
    stack.run(setFieldCommand("crate", "transform", "position.x", 99));
    cancelled.cancel();
    assertEquals(entityByUid(world, "crate")!.transform!.position.x, 30);
    assertEquals(stack.history().length, 1);
  } finally {
    game.stop();
  }
});

Deno.test("sinceSave counts steps away from the saved state", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "crate" }, transform: {} });
    const stack = createCommandStack(game.world);
    stack.run(setFieldCommand("crate", "transform", "position.x", 1));
    assertEquals(stack.sinceSave.value, 1);
    stack.markSaved();
    assertEquals(stack.sinceSave.value, 0);
    stack.undo();
    assertEquals(stack.sinceSave.value, 1);
    stack.redo();
    assertEquals(stack.sinceSave.value, 0);
    stack.undo();
    stack.run(setFieldCommand("crate", "transform", "position.x", 5));
    assert(stack.sinceSave.value > 0, "the saved state is no longer reachable");
    stack.undo();
    assert(stack.sinceSave.value > 0);
  } finally {
    game.stop();
  }
});

Deno.test("stash sets the history aside; its restore brings back undo, redo and the saved point", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "crate" }, transform: {} });
    const stack = createCommandStack(game.world);
    stack.run(setFieldCommand("crate", "transform", "position.x", 1));
    stack.markSaved();
    stack.run(setFieldCommand("crate", "transform", "position.x", 2));
    stack.run(setFieldCommand("crate", "transform", "position.x", 3));
    stack.undo();
    const restore = stack.stash();
    assertEquals([stack.history(), stack.sinceSave.value, stack.canRedo.value], [[], 0, false]);
    stack.run(setFieldCommand("crate", "transform", "position.y", 4));
    assertEquals(stack.sinceSave.value, 1);
    restore();
    assertEquals(stack.history().length, 2);
    assertEquals([stack.sinceSave.value, stack.canRedo.value], [1, true]);
    stack.undo();
    assertEquals(game.world.entities[0].transform!.position.x, 1);
    assertEquals(stack.sinceSave.value, 0);
  } finally {
    game.stop();
  }
});

Deno.test("a throwing command fails with TAE9605 and leaves the history unchanged", async () => {
  const game = await headlessGame();
  try {
    const stack = createCommandStack(game.world);
    const broken: EditorCommand = {
      label: "Broken",
      do() {
        throw new Error("boom");
      },
      undo() {},
    };
    const error = assertThrows(() => stack.run(broken));
    assert(isToyArtError(error) && error.code === "TAE9605");
    assertEquals(stack.history(), []);
    const invalid = assertThrows(() =>
      stack.run(setFieldCommand("missing", "transform", "position.x", 1))
    );
    assert(isToyArtError(invalid) && invalid.code === "TAE9605");
  } finally {
    game.stop();
  }
});

Deno.test("invalid field values are rejected before the World changes", async () => {
  const game = await headlessGame();
  try {
    game.world.spawn({ uid: { value: "crate" }, transform: {}, name: { value: "Crate" } });
    const stack = createCommandStack(game.world);
    assertThrows(() => stack.run(setFieldCommand("crate", "name", "value", "x".repeat(65))));
    assertEquals(entityByUid(game.world, "crate")!.name!.value, "Crate");
    assertThrows(() => stack.run(setFieldCommand("crate", "transform", "nope", 1)));
  } finally {
    game.stop();
  }
});

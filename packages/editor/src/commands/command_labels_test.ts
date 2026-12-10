/**
 * Command labels (M22 §11): every built-in command factory produces a human label ("Move 3
 * Entities", "Rename Entity to Crate"), never an empty or identifier-like one.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EditorCommand } from "./command.ts";
import { commandLabels, entityCount, isIdentifierLike } from "./command_labels.ts";
import { reorderCommand, setLevelSettingsCommand } from "./document_commands.ts";
import {
  despawnEntitiesCommand,
  renameCommand,
  reparentCommand,
  spawnEntitiesCommand,
} from "./entity_commands.ts";
import { setComponentCommand, setFieldCommand } from "./field_commands.ts";

/** One command from each built-in factory (labels are fixed when the command is made). */
function everyFactory(): EditorCommand[] {
  return [
    spawnEntitiesCommand([{ id: "a" }, { id: "b" }] as never),
    despawnEntitiesCommand(["a"]),
    renameCommand("a", "Crate"),
    reparentCommand("a", "b"),
    reparentCommand("a", null),
    reorderCommand("a", 0),
    setLevelSettingsCommand({}),
    setFieldCommand("a", "transform", "position", [1, 2, 3]),
    setComponentCommand("a", "transform", {}),
    setComponentCommand("a", "transform", undefined),
  ];
}

Deno.test("every built-in factory produces a human label", () => {
  for (const command of everyFactory()) {
    assert(!isIdentifierLike(command.label), `identifier-like label: "${command.label}"`);
  }
  assertEquals(everyFactory().map((command) => command.label), [
    "Spawn 2 Entities",
    "Delete Entity",
    "Rename Entity to Crate",
    "Parent Entity",
    "Unparent Entity",
    "Reorder Entity",
    "Change Level Settings",
    "Set transform.position",
    "Set transform",
    "Remove transform",
  ]);
});

Deno.test("every label helper produces words, singular and plural", () => {
  assertEquals(entityCount(1), "Entity");
  assertEquals(entityCount(3), "3 Entities");
  assertEquals(commandLabels.transform("move", 3), "Move 3 Entities");
  assertEquals(commandLabels.transform("rotate", 1), "Rotate Entity");
  assertEquals(
    commandLabels.setField("transform", "position", 4),
    "Set transform.position on 4 Entities",
  );
  const helpers = [
    commandLabels.transform("scale", 2),
    commandLabels.duplicate(2),
    commandLabels.resetField("light", "intensity"),
    commandLabels.addComponent("light"),
    commandLabels.placeAsset("crate"),
    commandLabels.addKitGrid(),
    commandLabels.paintKitPieces(),
    commandLabels.addGrassField(),
    commandLabels.paintGrass(true),
    commandLabels.paintGrass(false),
  ];
  assertEquals(helpers.filter(isIdentifierLike), []);
});

Deno.test("identifier-like labels are recognised", () => {
  for (
    const bad of ["", "  ", "setField", "spawnEntitiesCommand", "Set undefined", "[object Object]"]
  ) {
    assert(isIdentifierLike(bad), bad);
  }
  for (const good of ["Move Entity", "Set transform.position", "Paint Grass"]) {
    assert(!isIdentifierLike(good), good);
  }
});

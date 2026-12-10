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
import { paintGrassCommand } from "../grass_brush/grass_commands.ts";
import {
  addComponentCommand,
  writeFieldCommand,
  writeQuatAxisCommand,
} from "../inspector/mixed_values.ts";
import { setKitCellsCommand } from "../kit_brush/kit_commands.ts";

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

/** Each formatter with sample arguments; the test fails when a new formatter is not listed. */
const FORMATTER_SAMPLES: { readonly [K in keyof typeof commandLabels]: () => string } = {
  transform: () => commandLabels.transform("move", 3),
  spawn: () => commandLabels.spawn(1),
  duplicate: () => commandLabels.duplicate(2),
  despawn: () => commandLabels.despawn(4),
  rename: () => commandLabels.rename("Crate"),
  reparent: () => commandLabels.reparent(true),
  reorder: () => commandLabels.reorder(),
  levelSettings: () => commandLabels.levelSettings(),
  setField: () => commandLabels.setField("transform", "position", 2),
  resetField: () => commandLabels.resetField("light", "intensity"),
  setComponent: () => commandLabels.setComponent("light"),
  removeComponent: () => commandLabels.removeComponent("light"),
  addComponent: () => commandLabels.addComponent("light"),
  placeAsset: () => commandLabels.placeAsset("tree.round-oak"),
  addKitGrid: () => commandLabels.addKitGrid(),
  paintKitPieces: () => commandLabels.paintKitPieces(),
  addGrassField: () => commandLabels.addGrassField(),
  paintGrass: () => commandLabels.paintGrass(true),
  revertPrefab: () => commandLabels.revertPrefab("lamp-red"),
  createPrefab: () => commandLabels.createPrefab("big-crate"),
  groupSelection: () => commandLabels.groupSelection(2),
  mergeLevel: () => commandLabels.mergeLevel("yard"),
  resizeCollider: () => commandLabels.resizeCollider(),
  changeStyle: () => commandLabels.changeStyle(),
  levelRecipeOverride: () => commandLabels.levelRecipeOverride("terrain.height"),
  recipeOverride: () => commandLabels.recipeOverride("decor.density"),
};

Deno.test("every formatter in commandLabels produces words", () => {
  assertEquals(
    Object.keys(FORMATTER_SAMPLES).sort(),
    Object.keys(commandLabels).sort(),
    "every formatter has a sample",
  );
  const labels = Object.values(FORMATTER_SAMPLES).map((sample) => sample());
  assertEquals(labels.filter(isIdentifierLike), []);
  assertEquals(FORMATTER_SAMPLES.revertPrefab(), "Revert lamp-red Overrides");
  assertEquals(FORMATTER_SAMPLES.groupSelection(), "Group 2 Entities");
});

Deno.test("brush, multi-Entity and Add Component commands are labelled by the formatters", () => {
  const commands = [
    writeFieldCommand(["a", "b"], "transform", "position.x", 1),
    writeQuatAxisCommand(["a", "b"], [{}, {}], "transform", "rotation", "y", 5),
    addComponentCommand(["a", "b"], [{}, {}], "light")!,
    addComponentCommand(["a", "b"], [{ light: {} }, {}], "light")!,
    setKitCellsCommand("grid", [], []),
    paintGrassCommand("field", [{ x: 0, z: 0, radius: 1, strength: 1 }]),
    paintGrassCommand("field", [{ x: 0, z: 0, radius: 1, strength: -1 }]),
  ];
  assertEquals(commands.map((command) => command.label), [
    "Set transform.position.x on 2 Entities",
    "Set transform.rotation on 2 Entities",
    "Add light to 2 Entities",
    "Add light",
    "Paint Kit Pieces",
    "Paint Grass",
    "Erase Grass",
  ]);
  assertEquals(commands.map((command) => command.label).filter(isIdentifierLike), []);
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

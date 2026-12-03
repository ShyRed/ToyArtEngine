/**
 * The M11 editor additions are built in (M11 §13): the Kit brush tool (shortcut B), the "Kit
 * Pieces" panel, the `recipe.overrides` field editor and "Bake Recipe to GLB"; extensions cannot
 * reuse their names (TAE9604).
 */

import { assertEquals, assertThrows } from "@std/assert";
import { h } from "preact";
import { defineEditorExtension } from "./extensions/define_extension.ts";
import { buildExtensionRegistry } from "./extensions/extension_registry.ts";
import { headlessGame, testHost } from "./editor_test_support.ts";
import { createEditorSession } from "./session/editor_session.ts";
import { sessionInternals } from "./session/editor_state.ts";
import {
  PROCGEN_COMMANDS,
  PROCGEN_FIELD_EDITORS,
  PROCGEN_PANELS,
  PROCGEN_TOOLS,
} from "./procgen_contributions.ts";

Deno.test("a session lists the Kit brush, Kit Pieces, the overrides editor and the bake command", async () => {
  const game = await headlessGame();
  try {
    const { extensions } = sessionInternals(createEditorSession(testHost(game)));
    // The M13 Terrain brush follows the Kit brush (open_world_contributions.ts).
    assertEquals(extensions.tools.map((tool) => [tool.name, tool.shortcut]), [
      ["kitBrush", "KeyB"],
      ["terrainBrush", "KeyT"],
    ]);
    assertEquals(extensions.panels.some((panel) => panel.name === "kitPieces"), true);
    assertEquals(extensions.fieldEditors.get("recipe.overrides")?.name, "recipeOverrides");
    assertEquals(
      extensions.commands.find((command) => command.id === "editor.bakeRecipe")?.title,
      "Bake Recipe to GLB",
    );
  } finally {
    game.stop();
  }
});

Deno.test("extensions cannot reuse the built-in tool, panel or field editor target", () => {
  const builtIns = {
    panels: PROCGEN_PANELS,
    commands: PROCGEN_COMMANDS,
    tools: PROCGEN_TOOLS,
    fieldEditors: PROCGEN_FIELD_EDITORS,
  };
  const clashes = [
    defineEditorExtension({ name: "a", tools: [{ name: "kitBrush", title: "Mine" }] }),
    defineEditorExtension({
      name: "b",
      panels: [{ name: "kitPieces", title: "Mine", dock: "left", render: () => h("p", null) }],
    }),
    defineEditorExtension({
      name: "c",
      fieldEditors: [{ name: "mine", appliesTo: "recipe.overrides", render: () => h("p", null) }],
    }),
  ];
  for (const extension of clashes) {
    const error = assertThrows(() => buildExtensionRegistry(builtIns, [extension]));
    assertEquals((error as { code?: string }).code, "TAE9604");
  }
});

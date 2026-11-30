/**
 * Editor Extensions (M08 §10.2): `defineEditorExtension` marks the kind; the registry merges
 * built-ins and extensions and throws TAE9604 for duplicate names and reserved panel names.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { h } from "preact";
import { defineEditorExtension, type EditorPanel } from "./define_extension.ts";
import { buildExtensionRegistry } from "./extension_registry.ts";

const panel = (name: string): EditorPanel => ({
  name,
  title: name,
  dock: "left",
  render: () => h("div", null),
});

Deno.test("defineEditorExtension sets the kind; the registry collects everything", () => {
  const extension = defineEditorExtension({
    name: "myGame",
    panels: [panel("waves")],
    tools: [{ name: "paint", title: "Paint", shortcut: "KeyB" }],
    commands: [{ id: "myGame.spawnWave", title: "Spawn wave", run: () => {} }],
    fieldEditors: [{ name: "curve", appliesTo: "kind:color", render: () => h("span", null) }],
  });
  assertEquals(extension.kind, "editorExtension");
  const registry = buildExtensionRegistry(
    {
      panels: [panel("hierarchy")],
      commands: [{ id: "editor.undo", title: "Undo", run: () => {} }],
    },
    [extension],
  );
  assertEquals(registry.panels.map((p) => p.name), ["hierarchy", "waves"]);
  assertEquals(registry.commands.map((c) => c.id), ["editor.undo", "myGame.spawnWave"]);
  assertEquals(registry.fieldEditors.get("kind:color")?.name, "curve");
  assertEquals(registry.tools[0].name, "paint");
});

Deno.test("duplicate names and reserved panel names throw TAE9604", () => {
  const builtIns = { panels: [], commands: [] };
  const cases = [
    [defineEditorExtension({ name: "a" }), defineEditorExtension({ name: "a" })],
    [defineEditorExtension({ name: "a", panels: [panel("inspector")] })],
    [defineEditorExtension({ name: "a", panels: [panel("x"), panel("x")] })],
    [
      defineEditorExtension({ name: "a", tools: [{ name: "t", title: "T" }] }),
      defineEditorExtension({ name: "b", tools: [{ name: "t", title: "T" }] }),
    ],
  ];
  for (const extensions of cases) {
    const error = assertThrows(() => buildExtensionRegistry(builtIns, extensions));
    assert(isToyArtError(error) && error.code === "TAE9604");
  }
});

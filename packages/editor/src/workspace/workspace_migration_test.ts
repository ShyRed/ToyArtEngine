/**
 * Workspace State migrations (M22 §7.1): the v1 fixture reads as is, the M08 layout key becomes
 * the `level` layout once and is deleted, and Extension layouts are checked (TAE9616).
 *
 * @module
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { defineEditorExtension } from "../extensions/define_extension.ts";
import { BUILT_IN_WORKSPACE_LAYOUTS, layoutFromShorthand } from "./built_in_layouts.ts";
import { extensionWorkspaceLayouts } from "./extension_layouts.ts";
import { findPanel } from "./workspace_layout.ts";
import { LEGACY_LAYOUT_STORAGE_KEY, migrateWorkspaceState } from "./workspace_migrations.ts";
import {
  memoryWorkspaceStorage,
  readWorkspaceState,
  workspaceStorageKey,
} from "./workspace_store.ts";

const fixture = (name: string) => Deno.readTextFile(new URL(`./testdata/${name}`, import.meta.url));

Deno.test("the v1 fixture reads without changes", async () => {
  const text = await fixture("workspace_state_v1.json");
  const storage = memoryWorkspaceStorage();
  storage.setItem(workspaceStorageKey("yard"), text);
  const read = readWorkspaceState(storage, "yard");
  assertEquals(read.state, JSON.parse(text));
  assertEquals(read.writable, true);
  assertEquals(migrateWorkspaceState(JSON.parse(text)).kind, "migrated");
});

Deno.test("the M08 layout becomes the level layout once and its key is deleted", async () => {
  const storage = memoryWorkspaceStorage();
  storage.setItem(LEGACY_LAYOUT_STORAGE_KEY, await fixture("m08_layout.json"));
  const read = readWorkspaceState(storage, "yard");
  const level = read.state.layouts.level;
  assertEquals(level.docks.left, { ...level.docks.left, size: 300, collapsed: true });
  assertEquals(level.docks.right.size, 900, "sizes clamp");
  assertEquals(level.docks.bottom.collapsed, false);
  assertEquals(level.hidden, ["layers"]);
  assertEquals(findPanel(level, "layers"), null);
  assertEquals(findPanel(level, "levels")?.side, "left");
  assertEquals(storage.getItem(LEGACY_LAYOUT_STORAGE_KEY), null);
  assertEquals(readWorkspaceState(storage, "yard").state, read.state);
});

Deno.test("an unreadable M08 layout gives the defaults and is deleted", () => {
  const storage = memoryWorkspaceStorage();
  storage.setItem(LEGACY_LAYOUT_STORAGE_KEY, "{broken");
  const read = readWorkspaceState(storage, "yard");
  assertEquals(read.state.layouts, {});
  assertEquals(storage.getItem(LEGACY_LAYOUT_STORAGE_KEY), null);
});

Deno.test("Extension layouts: valid ones are added, clashes and invalid ones skip with TAE9616", () => {
  const errors: string[] = [];
  const mine = layoutFromShorthand("animation", "Animation", {
    left: { size: 200, groups: [["hierarchy"]] },
    right: { size: 300, groups: [["inspector"]] },
    bottom: { size: 200, groups: [] },
  });
  const layouts = extensionWorkspaceLayouts([
    defineEditorExtension({
      name: "myGame",
      workspaceLayouts: [mine, { ...mine, name: "level" }, { ...mine, name: "Bad Name" }],
    }),
    defineEditorExtension({ name: "other", workspaceLayouts: [{ ...mine, title: "Again" }] }),
  ], { error: (message: unknown) => void errors.push(String(message)) });
  assertEquals(layouts, [mine]);
  assertEquals(errors.length, 3);
  for (const error of errors) assertStringIncludes(error, "TAE9616");
  assertStringIncludes(errors[2], "other");
  assertEquals(BUILT_IN_WORKSPACE_LAYOUTS.length, 3);
});

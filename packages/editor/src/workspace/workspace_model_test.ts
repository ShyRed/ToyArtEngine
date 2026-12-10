/**
 * The workspace model (M22 §7.1): built-ins are valid, resolving skips panels a session lacks,
 * drops emptied groups, places unnamed panels by their home dock and leaves closed panels out.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { BUILT_IN_WORKSPACE_LAYOUTS, layoutFromShorthand } from "./built_in_layouts.ts";
import { layoutPanels } from "./workspace_layout.ts";
import { type PanelSlot, resolveLayout } from "./workspace_model.ts";
import { workspaceLayoutProblem } from "./workspace_validate.ts";

const PANELS: readonly PanelSlot[] = [
  { name: "hierarchy", dock: "left" },
  { name: "levels", dock: "left" },
  { name: "inspector", dock: "right" },
  { name: "history", dock: "right" },
  { name: "assets", dock: "bottom" },
  { name: "kitPieces", dock: "left" },
];

Deno.test("the built-in layouts are level, terrain and debug, each valid", () => {
  assertEquals(BUILT_IN_WORKSPACE_LAYOUTS.map((layout) => layout.name), [
    "level",
    "terrain",
    "debug",
  ]);
  for (const layout of BUILT_IN_WORKSPACE_LAYOUTS) {
    assertEquals(workspaceLayoutProblem(layout), null, layout.name);
  }
});

Deno.test("resolving skips missing panels, drops empty groups and places the rest", () => {
  const level = BUILT_IN_WORKSPACE_LAYOUTS[0];
  const resolved = resolveLayout(level, PANELS);
  assertEquals(resolved.docks.left.groups.map((group) => group.panels), [[
    "hierarchy",
    "levels",
    "kitPieces",
  ]]);
  // Style and Physics are missing, History keeps its own group.
  assertEquals(resolved.docks.right.groups.map((group) => group.panels), [["inspector"], [
    "history",
  ]]);
  assertEquals(resolved.docks.bottom.groups.map((group) => group.panels), [["assets"]]);
  for (const side of ["left", "right", "bottom"] as const) {
    const total = resolved.docks[side].groups.reduce((sum, group) => sum + group.share, 0);
    assert(Math.abs(total - 1) < 1e-9, side);
  }
  assertEquals(workspaceLayoutProblem(resolved), null);
});

Deno.test("a group whose panels are all unknown is dropped; a dock without groups gets one", () => {
  const layout = layoutFromShorthand("mine", "Mine", {
    left: { size: 200, groups: [["gone", "lost"]] },
    right: { size: 300, groups: [] },
    bottom: { size: 200, groups: [["assets"]] },
  });
  const resolved = resolveLayout(layout, PANELS);
  assertEquals(resolved.docks.left.groups.length, 1);
  assertEquals(resolved.docks.left.groups[0].panels, ["hierarchy", "levels", "kitPieces"]);
  assertEquals(resolved.docks.right.groups.map((group) => group.panels), [[
    "inspector",
    "history",
  ]]);
  assertEquals(new Set(layoutPanels(resolved)).size, PANELS.length);
});

Deno.test("closed panels are not placed again", () => {
  const layout = { ...BUILT_IN_WORKSPACE_LAYOUTS[0], hidden: ["kitPieces", "levels"] };
  const panels = layoutPanels(resolveLayout(layout, PANELS));
  assert(!panels.includes("kitPieces"));
  assert(panels.includes("levels"), "a hidden name the groups still hold stays");
});

Deno.test("validation names the first problem with its path", () => {
  const level = BUILT_IN_WORKSPACE_LAYOUTS[0];
  const broken = {
    ...level,
    docks: {
      ...level.docks,
      right: {
        ...level.docks.right,
        groups: [{ ...level.docks.right.groups[0], active: "elsewhere" }],
      },
    },
  };
  assertEquals(workspaceLayoutProblem(broken), {
    path: "docks.right.groups[0].active",
    problem: "not one of the group's panels",
  });
  assertEquals(workspaceLayoutProblem({ ...level, name: "Not Camel" })?.path, "name");
});

/**
 * The workspace model (M22 §7.1): built-ins are valid, resolving skips panels a session lacks,
 * drops emptied groups, places unnamed panels by their home dock and leaves closed panels out.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { BUILT_IN_WORKSPACE_LAYOUTS, layoutFromShorthand } from "./built_in_layouts.ts";
import { BUILT_IN_PANEL_NAMES } from "../extensions/extension_registry.ts";
import { findPanel, layoutPanels, MAX_DOCK_PX, MIN_DOCK_PX } from "./workspace_layout.ts";
import { applyWorkspaceAction, type PanelSlot, resolveLayout } from "./workspace_model.ts";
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

/** Every built-in panel with its home dock (checked against `BUILT_IN_PANEL_NAMES`). */
const BUILT_IN_SLOTS: readonly PanelSlot[] = [
  { name: "hierarchy", dock: "left" },
  { name: "levels", dock: "left" },
  { name: "layers", dock: "left" },
  { name: "kitPieces", dock: "left" },
  { name: "terrain", dock: "left" },
  { name: "inspector", dock: "right" },
  { name: "style", dock: "right" },
  { name: "physics", dock: "right" },
  { name: "levelSettings", dock: "right" },
  { name: "history", dock: "right" },
  { name: "devTools", dock: "right" },
  { name: "network", dock: "right" },
  { name: "profiler", dock: "right" },
  { name: "assets", dock: "bottom" },
  { name: "problems", dock: "bottom" },
  { name: "worldMap", dock: "bottom" },
  { name: "console", dock: "bottom" },
];

type DockGroups = Record<"left" | "right" | "bottom", string[][]>;

/** The resolved groups of a built-in layout, per dock. */
function resolvedGroups(name: string): DockGroups {
  const layout = BUILT_IN_WORKSPACE_LAYOUTS.find((candidate) => candidate.name === name)!;
  const resolved = resolveLayout(layout, BUILT_IN_SLOTS);
  const groups = (side: "left" | "right" | "bottom") =>
    resolved.docks[side].groups.map((group) => [...group.panels]);
  return { left: groups("left"), right: groups("right"), bottom: groups("bottom") };
}

Deno.test("the debug and terrain layouts resolve to their documented groups only", () => {
  assertEquals(
    new Set(BUILT_IN_SLOTS.map((slot) => slot.name)),
    new Set(BUILT_IN_PANEL_NAMES),
    "the test's panel set is every built-in panel",
  );
  assertEquals(resolvedGroups("debug"), {
    left: [],
    right: [["devTools", "network"], ["profiler"]],
    bottom: [["console", "problems"]],
  });
  assertEquals(resolvedGroups("terrain"), {
    left: [["hierarchy"]],
    right: [["terrain"], ["inspector"]],
    bottom: [["assets"], ["worldMap"]],
  });
  // `level` names the M08 panels; the others join their home docks.
  assertEquals(resolvedGroups("level").right[0], ["inspector", "style", "physics"]);
});

Deno.test("a panel the debug layout hides comes back when it is shown", () => {
  const debug = BUILT_IN_WORKSPACE_LAYOUTS.find((layout) => layout.name === "debug")!;
  const shown = applyWorkspaceAction(resolveLayout(debug, BUILT_IN_SLOTS), {
    type: "show",
    panel: "inspector",
    dock: "right",
  });
  assertEquals(findPanel(resolveLayout(shown, BUILT_IN_SLOTS), "inspector")?.side, "right");
});

Deno.test("dock sizes are clamped on resolve and raised to the shown panels' minSize", () => {
  const level = BUILT_IN_WORKSPACE_LAYOUTS[0];
  const withSizes = (left: number, right: number, bottom: number) => ({
    ...level,
    docks: {
      left: { ...level.docks.left, size: left },
      right: { ...level.docks.right, size: right },
      bottom: { ...level.docks.bottom, size: bottom },
    },
  });
  const plain = resolveLayout(withSizes(5000, 20, 150), PANELS);
  assertEquals(plain.docks.left.size, MAX_DOCK_PX);
  assertEquals(plain.docks.right.size, MIN_DOCK_PX);
  assertEquals(plain.docks.bottom.size, 150);
  const minSize = (name: string) =>
    PANELS.map((panel) => panel.name === name ? { ...panel, minSize: 300 } : panel);
  assertEquals(resolveLayout(withSizes(200, 140, 150), minSize("inspector")).docks.right.size, 300);
  // A panel behind another tab does not hold the dock open.
  assertEquals(resolveLayout(withSizes(130, 200, 150), minSize("levels")).docks.left.size, 130);
  // Dragging below it stores the drag; the resolved dock still shows the panel's minSize.
  const resized = applyWorkspaceAction(resolveLayout(level, minSize("inspector")), {
    type: "resizeDock",
    side: "right",
    size: 140,
  });
  assertEquals(resized.docks.right.size, 140);
  assertEquals(resolveLayout(resized, minSize("inspector")).docks.right.size, 300);
});

/**
 * The drag reducer (M22 §7.2): tab drops join a strip at an index, split a group in half, land in
 * an empty or collapsed dock; keyboard moves and closes give the same results; resizes clamp; a
 * panel dragged into another dock survives a store round trip.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { BUILT_IN_WORKSPACE_LAYOUTS } from "./built_in_layouts.ts";
import { createWorkspaceController } from "./workspace_controller.ts";
import { findPanel, type WorkspaceLayout } from "./workspace_layout.ts";
import { applyWorkspaceAction, type PanelSlot, resolveLayout } from "./workspace_model.ts";
import { memoryWorkspaceStorage } from "./workspace_store.ts";
import { workspaceLayoutProblem } from "./workspace_validate.ts";

const PANELS: readonly PanelSlot[] = [
  { name: "hierarchy", dock: "left" },
  { name: "levels", dock: "left" },
  { name: "layers", dock: "left" },
  { name: "inspector", dock: "right" },
  { name: "style", dock: "right" },
  { name: "history", dock: "right" },
  { name: "assets", dock: "bottom" },
  { name: "problems", dock: "bottom" },
];

function level(): WorkspaceLayout {
  return resolveLayout(BUILT_IN_WORKSPACE_LAYOUTS[0], PANELS);
}

const groupOf = (layout: WorkspaceLayout, panel: string) => findPanel(layout, panel)!.group;

Deno.test("a tab dropped on another strip joins it at the index and becomes active", () => {
  const start = level();
  const target = groupOf(start, "inspector");
  const next = applyWorkspaceAction(start, {
    type: "drop",
    panel: "levels",
    target: { kind: "tabs", groupId: target.id, index: 1 },
  });
  assertEquals(groupOf(next, "inspector").panels, ["inspector", "levels", "style"]);
  assertEquals(groupOf(next, "inspector").active, "levels");
  assertEquals(groupOf(next, "hierarchy").panels, ["hierarchy", "layers"]);
  assertEquals(workspaceLayoutProblem(next), null);
});

Deno.test("reordering within a strip accounts for the tab's old place", () => {
  const start = level();
  const id = groupOf(start, "hierarchy").id;
  const next = applyWorkspaceAction(start, {
    type: "drop",
    panel: "hierarchy",
    target: { kind: "tabs", groupId: id, index: 3 },
  });
  assertEquals(groupOf(next, "hierarchy").panels, ["levels", "layers", "hierarchy"]);
});

Deno.test("a split takes half the target group's share", () => {
  const start = level();
  const assets = groupOf(start, "assets");
  const next = applyWorkspaceAction(start, {
    type: "drop",
    panel: "history",
    target: { kind: "split", groupId: assets.id, position: "after" },
  });
  const groups = next.docks.bottom.groups;
  assertEquals(groups.map((group) => group.panels), [["assets", "problems"], ["history"]]);
  assertEquals(groups.map((group) => group.share), [0.5, 0.5]);
  // History's old group emptied and was removed; Inspector's group fills the right dock.
  assertEquals(next.docks.right.groups.map((group) => group.share), [1]);
  assertEquals(workspaceLayoutProblem(next), null);
});

Deno.test("splitting a one-tab group off itself changes nothing", () => {
  const start = level();
  const history = groupOf(start, "history");
  const next = applyWorkspaceAction(start, {
    type: "drop",
    panel: "history",
    target: { kind: "split", groupId: history.id, position: "before" },
  });
  assertEquals(next, start);
});

Deno.test("a drop on a collapsed dock expands it; Move to dock is the same drop", () => {
  const start = level();
  assert(start.docks.bottom.collapsed);
  const dropped = applyWorkspaceAction(start, {
    type: "drop",
    panel: "inspector",
    target: { kind: "dock", side: "bottom" },
  });
  assertEquals(dropped.docks.bottom.collapsed, false);
  assertEquals(findPanel(dropped, "inspector")?.side, "bottom");
});

Deno.test("close hides a panel; show brings it back into its dock, active", () => {
  const closed = applyWorkspaceAction(level(), { type: "close", panel: "style" });
  assertEquals(findPanel(closed, "style"), null);
  assertEquals(closed.hidden, ["style"]);
  assertEquals(findPanel(resolveLayout(closed, PANELS), "style"), null);
  const shown = applyWorkspaceAction(closed, { type: "show", panel: "style", dock: "right" });
  assertEquals(shown.hidden, []);
  assertEquals(groupOf(shown, "style").active, "style");
});

Deno.test("dock and group resizes clamp", () => {
  const start = level();
  const wide = applyWorkspaceAction(start, { type: "resizeDock", side: "left", size: 4000 });
  assertEquals(wide.docks.left.size, 900);
  const narrow = applyWorkspaceAction(start, { type: "resizeDock", side: "left", size: 10 });
  assertEquals(narrow.docks.left.size, 120);
  const moved = applyWorkspaceAction(start, {
    type: "resizeGroups",
    side: "right",
    index: 0,
    deltaPx: 10_000,
    lengthPx: 800,
  });
  assertEquals(
    moved.docks.right.groups.map((group) => Math.round(group.share * 1000) / 1000),
    [0.9, 0.1],
  );
});

Deno.test("a panel dragged into another dock survives a store round trip", () => {
  const storage = memoryWorkspaceStorage();
  const first = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  const bottom = findPanel(first.layout.value, "assets")!.group.id;
  first.dispatch({
    type: "drop",
    panel: "hierarchy",
    target: { kind: "tabs", groupId: bottom, index: 0 },
  });
  first.dispatch({ type: "activate", panel: "problems" });
  first.dispose();
  const second = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  assertEquals(findPanel(second.layout.value, "hierarchy")?.side, "bottom");
  assertEquals(findPanel(second.layout.value, "problems")?.group.active, "problems");
  assertEquals(second.layout.value, first.layout.value);
});

/**
 * The Workspace State store (M22 §7.1, §7.2): canonical storage per Project, TAE9615 and the
 * defaults for a broken state, a newer state left untouched, each layout restoring its own
 * arrangement, reset restoring the definition, theme and inspector state, throttled writes.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { BUILT_IN_WORKSPACE_LAYOUTS } from "./built_in_layouts.ts";
import { createWorkspaceController, type WorkspaceScheduler } from "./workspace_controller.ts";
import { findPanel, MAX_DOCK_PX } from "./workspace_layout.ts";
import { type PanelSlot, resolveLayout } from "./workspace_model.ts";
import { defaultWorkspaceState, MAX_ASSET_TILE_PX } from "./workspace_state.ts";
import {
  memoryWorkspaceStorage,
  readWorkspaceState,
  workspaceStorageKey,
} from "./workspace_store.ts";

const PANELS: readonly PanelSlot[] = [
  { name: "hierarchy", dock: "left" },
  { name: "inspector", dock: "right" },
  { name: "terrain", dock: "right" },
  { name: "assets", dock: "bottom" },
  { name: "worldMap", dock: "bottom" },
  { name: "console", dock: "bottom" },
  { name: "devTools", dock: "right" },
];

function warnings(): { list: string[]; warn(message: unknown): void } {
  const list: string[] = [];
  return { list, warn: (message) => void list.push(String(message)) };
}

Deno.test("the key is per Project and the stored text is canonical", () => {
  const storage = memoryWorkspaceStorage();
  const workspace = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  workspace.setTheme("light");
  const text = storage.items.get("toyart.yard.editor.workspace")!;
  assertEquals(text, formatDocument(JSON.parse(text)));
  assertEquals(workspaceStorageKey(null), "toyart.default.editor.workspace");
});

Deno.test("a broken stored state logs TAE9615 and falls back to the defaults", () => {
  for (
    const text of [
      "{not json",
      JSON.stringify({ ...defaultWorkspaceState(), theme: "neon" }),
      JSON.stringify({ ...defaultWorkspaceState(), formatVersion: 0 }),
    ]
  ) {
    const storage = memoryWorkspaceStorage();
    storage.setItem(workspaceStorageKey("yard"), text);
    const log = warnings();
    const read = readWorkspaceState(storage, "yard", log);
    assertEquals(read.state, defaultWorkspaceState());
    assertEquals(log.list.length, 1);
    assertStringIncludes(log.list[0], "TAE9615");
  }
});

Deno.test("a stored dock size or tile size out of range is clamped on read", () => {
  const level = BUILT_IN_WORKSPACE_LAYOUTS[0];
  const stored = {
    ...defaultWorkspaceState(),
    layouts: {
      level: { ...level, docks: { ...level.docks, right: { ...level.docks.right, size: 5000 } } },
    },
    assets: { view: "grid", tile: 999 },
  };
  const storage = memoryWorkspaceStorage();
  storage.setItem(workspaceStorageKey("yard"), JSON.stringify(stored));
  const log = warnings();
  const workspace = createWorkspaceController({ storage, project: "yard", panels: PANELS, log });
  assertEquals(log.list, []);
  assertEquals(workspace.state.value.assets.tile, MAX_ASSET_TILE_PX);
  assertEquals(workspace.layout.value.docks.right.size, MAX_DOCK_PX);
});

Deno.test("a newer state is left untouched; the session keeps changes in memory", () => {
  const storage = memoryWorkspaceStorage();
  const newer = JSON.stringify({ ...defaultWorkspaceState(), formatVersion: 9 });
  storage.setItem(workspaceStorageKey("yard"), newer);
  const workspace = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  workspace.setTheme("light");
  assertEquals(workspace.state.value.theme, "light");
  assertEquals(storage.items.get(workspaceStorageKey("yard")), newer);
});

Deno.test("each layout restores its own arrangement after a reload", () => {
  const storage = memoryWorkspaceStorage();
  const first = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  first.dispatch({ type: "resizeDock", side: "left", size: 333 });
  first.activateLayout("terrain");
  first.dispatch({ type: "close", panel: "worldMap" });
  first.activateLayout("debug");
  first.dispose();
  const second = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  assertEquals(second.state.value.active, "debug");
  second.activateLayout("level");
  assertEquals(second.layout.value.docks.left.size, 333);
  second.activateLayout("terrain");
  assertEquals(findPanel(second.layout.value, "worldMap"), null);
});

Deno.test("reset restores the active layout's definition and keeps the others", () => {
  const storage = memoryWorkspaceStorage();
  const workspace = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  workspace.dispatch({ type: "resizeDock", side: "left", size: 500 });
  workspace.activateLayout("terrain");
  workspace.dispatch({ type: "resizeDock", side: "right", size: 600 });
  workspace.reset();
  const terrain = BUILT_IN_WORKSPACE_LAYOUTS[1];
  assertEquals(workspace.layout.value, resolveLayout(terrain, PANELS));
  workspace.activateLayout("level");
  assertEquals(workspace.layout.value.docks.left.size, 500);
});

Deno.test("theme, collapsed sections and the asset view are stored", () => {
  const storage = memoryWorkspaceStorage();
  const first = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  first.toggleTheme("dark");
  first.setSectionCollapsed("transform", true);
  first.setSectionCollapsed("mesh", true);
  first.setSectionCollapsed("transform", false);
  first.setAssetsView({ view: "list", tile: 999 });
  const second = createWorkspaceController({ storage, project: "yard", panels: PANELS });
  assertEquals(second.state.value.theme, "light");
  assertEquals(second.state.value.collapsedSections, ["mesh"]);
  assertEquals(second.state.value.assets, { view: "list", tile: 160 });
  second.setTheme("system");
  second.toggleTheme("light");
  assertEquals(second.state.value.theme, "dark");
});

Deno.test("writes are throttled to one per interval and flushed on demand", () => {
  const storage = memoryWorkspaceStorage();
  let time = 0;
  const timers: { run: () => void; at: number }[] = [];
  const schedule: WorkspaceScheduler = (run, ms) => {
    const timer = { run, at: time + ms };
    timers.push(timer);
    return () => void timers.splice(timers.indexOf(timer), 1);
  };
  const workspace = createWorkspaceController({
    storage,
    project: "yard",
    panels: PANELS,
    schedule,
    now: () => time,
  });
  const key = workspaceStorageKey("yard");
  workspace.dispatch({ type: "resizeDock", side: "left", size: 200 });
  workspace.dispatch({ type: "resizeDock", side: "left", size: 210 });
  assertEquals(timers.length, 1, "one pending write for a burst of changes");
  time = 250;
  timers[0].run();
  assert(storage.items.get(key)!.includes('"size": 210'));
  workspace.dispatch({ type: "resizeDock", side: "left", size: 220 });
  assertEquals(timers.at(-1)?.at, 500);
  workspace.flush(); // the shell's pagehide
  assert(storage.items.get(key)!.includes('"size": 220'));
  assertEquals(timers.length, 0);
});

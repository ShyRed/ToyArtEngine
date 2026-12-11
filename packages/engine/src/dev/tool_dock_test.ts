/**
 * The Tool Dock (M22 §12.3): its state transitions and stored form, and the dock itself on the
 * fake document: hidden while empty, a tab strip with the open panels, the shown panel mounted in
 * the body, `data-toyart-studio` from the Workspace State, persistence under
 * `toyart.<project>.tooldock`, the resize edge (pointer and arrow keys), suspension in Edit Mode
 * and a panel taken by another host.
 */

import { assert, assertEquals } from "@std/assert";
import { FakeUiDocument, type FakeUiElement } from "../../../ui/src/testing/fake_dom.ts";
import { createToolDock, type ToolDockStorage } from "./tool_dock.ts";
import { TOOL_DOCK_CSS } from "./tool_dock_css.ts";
import {
  closeToolDockPanel,
  EMPTY_TOOL_DOCK,
  readToolDockState,
  studioVariantOf,
  toggleToolDockPanel,
  TOOL_DOCK_DEFAULT_WIDTH,
  TOOL_DOCK_MAX_WIDTH,
  TOOL_DOCK_MIN_WIDTH,
  toolDockStorageKey,
  workspaceStorageKey,
  writeToolDockState,
} from "./tool_dock_state.ts";
import { createToolPanelSet, TOOL_PANEL_NAMES } from "./tool_panel.ts";

Deno.test("hotkeys show a panel, or close it when it is the shown tab", () => {
  let state = toggleToolDockPanel(EMPTY_TOOL_DOCK, "console");
  assertEquals([state.open, state.active], [["console"], "console"]);
  state = toggleToolDockPanel(state, "devTools");
  assertEquals([state.open, state.active], [["devTools", "console"], "devTools"], "tab order");
  state = toggleToolDockPanel(state, "console");
  assertEquals(state.active, "console", "an open, hidden tab is shown first");
  state = toggleToolDockPanel(state, "console");
  assertEquals([state.open, state.active], [["devTools"], "devTools"]);
  assertEquals(closeToolDockPanel(state, "devTools"), { ...state, open: [], active: null });
  assertEquals(closeToolDockPanel(state, "network"), state, "closing a closed panel is a no-op");
});

Deno.test("the stored Tool Dock reads back; anything unreadable is the empty dock", () => {
  const state = {
    open: ["devTools", "profiler"] as const,
    active: "profiler" as const,
    width: 420,
  };
  assertEquals(readToolDockState(writeToolDockState(state)), state);
  assertEquals(readToolDockState(null), EMPTY_TOOL_DOCK);
  assertEquals(readToolDockState("{oops"), EMPTY_TOOL_DOCK);
  assertEquals(readToolDockState("42"), EMPTY_TOOL_DOCK);
  assertEquals(
    readToolDockState('{"open":["console","bogus"],"active":"bogus","width":99999}'),
    { open: ["console"], active: "console", width: TOOL_DOCK_MAX_WIDTH },
  );
  assertEquals(readToolDockState('{"open":[],"width":1}').width, TOOL_DOCK_MIN_WIDTH);
  assertEquals(toolDockStorageKey("sandbox"), "toyart.sandbox.tooldock");
  assertEquals(workspaceStorageKey("sandbox"), "toyart.sandbox.editor.workspace");
});

Deno.test("the Studio variant follows the editor's Workspace State theme, dark without one", () => {
  assertEquals(studioVariantOf(null, true), "dark");
  assertEquals(studioVariantOf('{"theme":"light"}', false), "light");
  assertEquals(studioVariantOf('{"theme":"dark"}', true), "dark");
  assertEquals(studioVariantOf('{"theme":"system"}', true), "light");
  assertEquals(studioVariantOf('{"theme":"system"}', false), "dark");
  assertEquals(studioVariantOf("not json", true), "dark");
});

/** A dock on the fake document with recording panels and storage. */
function setup(initial = EMPTY_TOOL_DOCK, variant: "dark" | "light" = "dark") {
  const document = new FakeUiDocument();
  const layer = document.createElement("div");
  layer.setAttribute("data-toy-layer", "dev");
  document.body.append(layer);
  const renders: string[] = [];
  const panels = createToolPanelSet(TOOL_PANEL_NAMES.map((name) => ({
    name,
    title: () => `T:${name}`,
    icon: "bug",
    hotkey: name === "console" ? "Backquote" : "F2",
    render(element: HTMLElement) {
      const content = document.createElement("p");
      content.setAttribute("data-content", name);
      (element as unknown as FakeUiElement).append(content);
      renders.push(name);
      return () => content.remove();
    },
  })));
  const stored = new Map<string, string>();
  const storage: ToolDockStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => void stored.set(key, value),
  };
  const dock = createToolDock({
    layer: layer as unknown as HTMLElement,
    panels,
    initial,
    storage,
    storageKey: "toyart.test.tooldock",
    variant: () => variant,
    t: (key, args) => args === undefined ? key : `${key} ${JSON.stringify(args)}`,
    css: TOOL_DOCK_CSS,
  });
  const root = dock.element as unknown as FakeUiElement;
  const content = () => root.querySelector("[data-content]")?.getAttribute("data-content") ?? null;
  return { document, layer, dock, root, panels, stored, renders, content };
}

Deno.test("the Tool Dock shows the open panels as tabs and mounts the shown one", () => {
  const { layer, dock, root, stored, content } = setup();
  assertEquals(layer.querySelectorAll("[data-toyart-tool-dock]").length, 1);
  assertEquals(root.hasAttribute("hidden"), true, "hidden while empty");
  assertEquals(content(), null);

  dock.toggle("console");
  assertEquals(root.hasAttribute("hidden"), false);
  assertEquals(root.getAttribute("data-toyart-studio"), "dark");
  assertEquals(content(), "console");
  assert(dock.isShown("console"));
  assertEquals(JSON.parse(stored.get("toyart.test.tooldock")!).open, ["console"]);

  dock.toggle("devTools");
  const tabs = root.querySelectorAll('[role="tab"]');
  assertEquals(tabs.map((tab) => tab.getAttribute("data-toyart-tool-tab")), [
    "devTools",
    "console",
  ]);
  assertEquals(tabs.map((tab) => tab.getAttribute("aria-selected")), ["true", "false"]);
  assertEquals(content(), "devTools", "only the shown panel is mounted");

  root.querySelector('[data-toyart-tool-tab="console"]')!.click();
  assertEquals(content(), "console");
  const close = root.querySelector('[data-toyart-tool-close="console"]')!;
  assertEquals(close.getAttribute("aria-label"), 'engine.dev.closePanel {"panel":"T:console"}');
  assert(close.getAttribute("aria-describedby") !== null, "the close button has a tooltip");
  close.click();
  assertEquals([dock.state.open, content()], [["devTools"], "devTools"]);

  dock.dispose();
  assertEquals(layer.querySelectorAll("[data-toyart-tool-dock]").length, 0);
});

Deno.test("switching and closing tabs from the keyboard keeps the focus in the tab strip", () => {
  const { document, dock, root } = setup({
    open: ["devTools", "console"],
    active: "devTools",
    width: 360,
  });
  const consoleTab = root.querySelector('[data-toyart-tool-tab="console"]')!;
  consoleTab.focus();
  consoleTab.click(); // Enter or Space on a focused tab
  assertEquals(dock.state.active, "console");
  assertEquals(document.activeElement, consoleTab, "the same tab button keeps the focus");
  assertEquals(consoleTab.getAttribute("aria-selected"), "true");
  assertEquals(
    root.querySelector('[data-toyart-tool-tab="devTools"]')!.getAttribute("aria-selected"),
    "false",
  );

  root.querySelector('[data-toyart-tool-tab="devTools"]')!.focus();
  dock.show("network"); // a hotkey opens a tab: the strip is built again
  assertEquals(
    document.activeElement?.getAttribute("data-toyart-tool-tab"),
    "devTools",
    "the focus returns to the same tab in the rebuilt strip",
  );

  const close = root.querySelector('[data-toyart-tool-close="network"]')!;
  close.focus();
  close.click();
  assertEquals(dock.state.open, ["devTools", "console"]);
  assertEquals(
    document.activeElement?.getAttribute("data-toyart-tool-tab"),
    dock.state.active,
    "closing the focused tab moves the focus to the shown tab",
  );
  dock.dispose();
});

Deno.test("a resize drag changes only the width, not the tabs", () => {
  const { dock, root } = setup({ open: ["console"], active: "console", width: 360 });
  const tab = root.querySelector('[data-toyart-tool-tab="console"]')!;
  const edge = root.querySelector('[role="separator"]')!;
  edge.dispatch("pointerdown", { clientX: 1000, pointerId: 1 });
  edge.dispatch("pointermove", { clientX: 950 });
  edge.dispatch("pointerup", {});
  assertEquals(dock.state.width, 410);
  assertEquals(root.style.getPropertyValue("--tae-tool-dock-width"), "410px");
  assertEquals(edge.getAttribute("aria-valuenow"), "410");
  assertEquals(root.querySelector('[data-toyart-tool-tab="console"]'), tab, "the same tab button");
  dock.dispose();
});

Deno.test("tooltips show the hotkey's label, not its binding", () => {
  const { dock, root } = setup({ open: ["console"], active: "console", width: 360 });
  const tab = root.querySelector('[data-toyart-tool-tab="console"]')!;
  assertEquals(tab.getAttribute("title"), "T:console (`)");
  dock.dispose();
});

Deno.test("the Tool Dock restores a stored state with its width and Studio variant", () => {
  const { dock, root, content } = setup(
    { open: ["profiler"], active: "profiler", width: 500 },
    "light",
  );
  assertEquals(root.hasAttribute("hidden"), false);
  assertEquals(root.getAttribute("data-toyart-studio"), "light");
  assertEquals(root.style.getPropertyValue("--tae-tool-dock-width"), "500px");
  assertEquals(content(), "profiler");
  dock.dispose();
});

Deno.test("the resize edge changes the width with the pointer and the arrow keys", () => {
  const { dock, root, stored } = setup({ open: ["console"], active: "console", width: 360 });
  const edge = root.querySelector('[role="separator"]')!;
  edge.dispatch("keydown", { key: "ArrowLeft" });
  assertEquals(dock.state.width, 368);
  edge.dispatch("keydown", { key: "ArrowRight", shiftKey: true });
  assertEquals(dock.state.width, 336);
  assertEquals(JSON.parse(stored.get("toyart.test.tooldock")!).width, 336);
  assertEquals(edge.getAttribute("aria-valuenow"), "336");

  edge.dispatch("pointerdown", { clientX: 1000, pointerId: 1 });
  edge.dispatch("pointermove", { clientX: 900 });
  assertEquals(dock.state.width, 436, "dragging left widens the dock");
  assertEquals(JSON.parse(stored.get("toyart.test.tooldock")!).width, 336, "persisted on release");
  edge.dispatch("pointerup", {});
  assertEquals(JSON.parse(stored.get("toyart.test.tooldock")!).width, 436);
  edge.dispatch("pointermove", { clientX: 0 });
  assertEquals(dock.state.width, 436, "no drag after release");
  dock.dispose();
});

Deno.test("Edit Mode suspends the dock; a panel taken by another host leaves it", () => {
  const { document, dock, root, panels, content, renders } = setup();
  dock.show("network");
  dock.suspend(true);
  assertEquals([root.hasAttribute("hidden"), content()], [true, null]);
  assertEquals(dock.isShown("network"), false);
  assertEquals(dock.state.open, ["network"], "the open panels are kept");
  dock.suspend(false);
  assertEquals([root.hasAttribute("hidden"), content()], [false, "network"]);

  const editorDock = document.createElement("div");
  const mount = panels.get("network").mount(editorDock as unknown as HTMLElement);
  assertEquals(content(), null, "the editor took the panel");
  assertEquals(editorDock.querySelector("[data-content]")?.getAttribute("data-content"), "network");
  mount.dispose();
  dock.show("console");
  dock.show("network");
  assertEquals(content(), "network", "showing it again mounts it here");
  assertEquals(renders, ["network", "network", "network", "console", "network"]);
  dock.dispose();
});

Deno.test("the dock CSS gives pointer events to the dock only and uses no literal colour", () => {
  assert(TOOL_DOCK_CSS.includes("pointer-events: auto"));
  assertEquals(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/i.test(TOOL_DOCK_CSS), false);
  assertEquals(TOOL_DOCK_DEFAULT_WIDTH, 360);
});

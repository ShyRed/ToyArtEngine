/**
 * The engine tool panels with their Tool Dock (M22 §12) on the fake document, with the profiler
 * (plain DOM; the Preact panels need a browser and are covered by the e2e specs): the profiler tab
 * and `game.debug.overlay` follow each other; Edit Mode suspends the dock while the editor mounts
 * the panels through `toolPanels`; a stored Tool Dock is restored; dispose removes the dock.
 */

import { assert, assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { createTestUi } from "../../../../ui/src/testing/ui_test_kit.ts";
import type { FakeUiDocument, FakeUiElement } from "../../../../ui/src/testing/fake_dom.ts";
import type { BrowserGame } from "../../game.ts";
import { createDebugOverlay, type OverlaySource } from "../debug_overlay.ts";
import type { DevPanelsHost } from "../dev_panels_host.ts";
import { mountDevPanels } from "./mount_dev_panels.tsx";

setLogLevel("physics", "error"); // un-started test Games warn TAE6001 on every Tick

/** A profiler source with just enough for the rows. */
const source = {
  world: { size: 1 },
  time: { tick: 0, droppedTicks: 0 },
  renderer: {
    backend: "webgpu",
    quality: "high",
    autoQuality: false,
    qualitySwitching: false,
    stats: {
      fps: 60,
      frameMs: 16.7,
      drawCalls: 1,
      triangles: 1,
      programs: 1,
      passes: { passes: {}, shadowMaps: [] },
    },
  },
} as unknown as OverlaySource;

/** A test Game with the editor's mode, a dev layer and a profiler switch. */
function setup(stored: Record<string, string> = {}) {
  const { game, ui, document } = createTestUi();
  const listeners = new Set<(mode: "play" | "edit") => void>();
  const editor = {
    mode: "play" as "play" | "edit",
    onChange(listener: (mode: "play" | "edit") => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const setMode = (mode: "play" | "edit") => {
    editor.mode = mode;
    for (const listener of listeners) listener(mode);
  };
  const fake = document as FakeUiDocument;
  const layer = fake.createElement("div");
  fake.body.append(layer);
  const overlay = createDebugOverlay(null, source, { visible: false, bindDebugKeys: false });
  const storage = new Map(Object.entries(stored));
  const host: DevPanelsHost = {
    game: { ui, input: game.input, editor } as unknown as BrowserGame,
    devLayer: layer,
    exitPointerLock: () => {},
    stylePresets: ["diorama"],
    overlay,
    project: "test",
    storage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => void storage.set(key, value),
    },
    prefersLight: () => false,
  };
  const dock = () => layer.querySelector("[data-toyart-tool-dock]") as FakeUiElement | null;
  const profiler = () => layer.querySelector('[data-toyart-dev-panel="profiler"]');
  return { game, fake, layer, overlay, host, setMode, storage, dock, profiler };
}

Deno.test("the profiler tab and game.debug.overlay follow each other", () => {
  const { game, overlay, host, dock, profiler, storage } = setup();
  try {
    const panels = mountDevPanels(host);
    assertEquals(dock()!.hasAttribute("hidden"), true, "an empty dock is hidden");
    overlay.visible = true; // game.debug.overlay = true
    assert(profiler() !== null, "the profiler shows in the Tool Dock");
    assertEquals(dock()!.hasAttribute("hidden"), false);
    assertEquals(JSON.parse(storage.get("toyart.test.tooldock")!).open, ["profiler"]);
    panels.toggle("profiler"); // F3
    assertEquals([overlay.visible, profiler()], [false, null]);
    panels.toggle("profiler");
    assertEquals(overlay.visible, true);
    assertEquals(
      panels.toolPanels.map((panel) => [panel.name, panel.icon, panel.hotkey]),
      [["devTools", "bug", "F2"], ["profiler", "gauge", "F3"], ["network", "network", "Shift+F2"], [
        "console",
        "terminal",
        "Backquote",
      ]],
    );
    panels.dispose();
    assertEquals(dock(), null);
  } finally {
    game.stop();
  }
});

Deno.test("Edit Mode hands the panels to the editor; leaving it brings them back", () => {
  const { game, fake, overlay, host, setMode, dock, profiler, layer } = setup({
    "toyart.test.tooldock": '{"open":["profiler"],"active":"profiler","width":400}',
  });
  try {
    const panels = mountDevPanels(host);
    assert(profiler() !== null, "a stored Tool Dock is restored");
    assertEquals(overlay.visible, true, "the switch follows the restored profiler tab");

    setMode("edit");
    assertEquals([dock()!.hasAttribute("hidden"), profiler()], [true, null]);
    const editorGroup = fake.createElement("div");
    fake.body.append(editorGroup);
    const mount = panels.toolPanels[1].mount(editorGroup as unknown as HTMLElement);
    assert(editorGroup.querySelector('[data-toyart-dev-panel="profiler"]') !== null);
    assertEquals(layer.querySelector('[data-toyart-dev-panel="profiler"]'), null);

    mount.dispose(); // the editor closes its session
    setMode("play"); // a Test Run
    assert(profiler() !== null, "back in the Tool Dock");
    assertEquals(editorGroup.querySelector('[data-toyart-dev-panel="profiler"]'), null);
    panels.dispose();
  } finally {
    game.stop();
  }
});

Deno.test("the console takes focus in the Tool Dock, not when an editor dock mounts it", () => {
  const { game, fake, host, setMode } = setup();
  try {
    const panels = mountDevPanels(host);
    panels.toggle("console"); // Backquote
    const input = () => fake.activeElement as FakeUiElement | null;
    assertEquals(input()?.tagName.toLowerCase(), "input", "the Tool Dock focuses the console");
    assert(input()!.closest("[data-toyart-tool-panel]") !== null);

    setMode("edit");
    const outside = fake.createElement("button");
    fake.body.append(outside);
    outside.focus();
    const editorGroup = fake.createElement("div");
    fake.body.append(editorGroup);
    const console = panels.toolPanels.find((panel) => panel.name === "console")!;
    const mount = console.mount(editorGroup as unknown as HTMLElement);
    assert(editorGroup.querySelector("input") !== null, "the console is in the editor dock");
    assertEquals(fake.activeElement, outside, "a layout switch leaves the focus where it was");
    mount.dispose();
    panels.dispose();
  } finally {
    game.stop();
  }
});

Deno.test("mounting the Tool Dock loads the Studio fonts through ui.fonts (M22 §4.4)", () => {
  const { game, host } = setup();
  try {
    const loaded: string[][] = [];
    const fonts = host.game.ui.fonts as { load(roles: readonly string[]): Promise<void> };
    fonts.load = (roles) => {
      loaded.push([...roles]);
      return Promise.resolve();
    };
    const panels = mountDevPanels(host);
    assertEquals(loaded, [["ui", "mono"]]);
    panels.dispose();
  } finally {
    game.stop();
  }
});

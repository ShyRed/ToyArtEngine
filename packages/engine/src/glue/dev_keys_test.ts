/**
 * The dev hotkeys (M05 §15.2, M22 §12.3) on fakes, behind the literal gate (true under Deno):
 * Backquote, F2, Shift+F2 and F3 load the panels once and toggle the console, Dev Tools, Network
 * and the profiler in the Tool Dock; in Edit Mode they are left to the editor (no toggle, no
 * preventDefault); turning the profiler switch on or a stored Tool Dock loads the panels; the
 * Editor Host gets the panels through `toolPanels()`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import type { KeyCode } from "@toyart/input";
import type { UiElement } from "@toyart/ui";
import { createTestUi } from "../../../ui/src/testing/ui_test_kit.ts";
import { type FakeUiDocument, FakeUiElement } from "../../../ui/src/testing/fake_dom.ts";
import type { BrowserGame, HeadlessGame } from "../game.ts";
import type { DebugOverlay } from "../dev/debug_overlay.ts";
import type { DevPanels, DevPanelsHost, DevPanelsModule } from "../dev/dev_panels_host.ts";
import type { HostToolPanel } from "../dev/tool_panel.ts";
import { devHotkeyPanel, type DevKeyTarget, installDevKeys } from "./dev_keys.ts";

setLogLevel("physics", "error"); // un-started test Games warn TAE6001 on every Tick

/** A `window` stand-in with keydown listeners. */
class FakeKeyboard implements DevKeyTarget {
  readonly listeners = new Set<(event: Event) => void>();
  addEventListener(_type: string, listener: (event: Event) => void): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: string, listener: (event: Event) => void): void {
    this.listeners.delete(listener);
  }
  press(code: string, init: Record<string, unknown> = {}): { defaultPrevented: boolean } {
    const event = {
      type: "keydown",
      code,
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      ...init,
    };
    for (const listener of [...this.listeners]) listener(event as never);
    return event;
  }
}

/** Who reserves `control`, or null. */
function reservedBy(game: HeadlessGame, control: KeyCode): string | null {
  return game.input.bindings.conflicts("jump", control).find((c) => c.kind === "reserved")
    ?.reservedBy ?? null;
}

/** A profiler switch stand-in whose `visible` setter tells its listeners. */
function fakeOverlay(): Pick<DebugOverlay, "visible" | "onVisibleChange"> {
  const listeners = new Set<(visible: boolean) => void>();
  let visible = false;
  return {
    get visible() {
      return visible;
    },
    set visible(value: boolean) {
      visible = value;
      for (const listener of listeners) listener(value);
    },
    onVisibleChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const fakePanel = { name: "console" } as HostToolPanel;

/** A dev panels module stand-in that records mounts and toggles. */
function fakePanelsModule(calls: string[]): DevPanelsModule {
  return {
    mountDevPanels(host) {
      calls.push(`mount ${host.stylePresets.join(",")}`);
      const panels: DevPanels = {
        consoleOpen: false,
        toolsOpen: false,
        toolPanels: [fakePanel],
        toggle: (name) => void calls.push(name),
        toggleConsole: () => void calls.push("console"),
        toggleTools: () => void calls.push("devTools"),
        dispose: () => void calls.push("dispose"),
      };
      return panels;
    },
  };
}

/** Installs the dev keys on a fresh test Game; `editing` and the switch are the test's. */
function install(options: { editing?: () => boolean; restore?: boolean } = {}) {
  const { game, ui } = createTestUi();
  const keyboard = new FakeKeyboard();
  const calls: string[] = [];
  const overlay = fakeOverlay();
  let loads = 0;
  const host = (): DevPanelsHost => ({
    game: game as unknown as BrowserGame,
    devLayer: new FakeUiElement(ui.document as FakeUiDocument, "div", null) as UiElement,
    exitPointerLock: () => {},
    stylePresets: ["diorama", "storybook"],
    overlay: overlay as DebugOverlay,
    project: "test",
    storage: null,
    prefersLight: () => false,
  });
  const keys = installDevKeys(game.world, {
    keyboard,
    host,
    editing: options.editing ?? (() => false),
    overlay,
    restore: () => options.restore === true,
    load: () => {
      loads += 1;
      return Promise.resolve(fakePanelsModule(calls));
    },
  });
  return { game, keyboard, calls, keys, overlay, loads: () => loads };
}

/** Lets the load promise and its continuations run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

Deno.test("dev hotkeys: Backquote, F2, Shift+F2 and F3; modifiers and other keys name nothing", () => {
  assertEquals(devHotkeyPanel({ code: "Backquote" }), "console");
  assertEquals(devHotkeyPanel({ code: "F2" }), "devTools");
  assertEquals(devHotkeyPanel({ code: "F2", shiftKey: true }), "network");
  assertEquals(devHotkeyPanel({ code: "F3" }), "profiler");
  assertEquals(devHotkeyPanel({ code: "F2", ctrlKey: true }), null);
  assertEquals(devHotkeyPanel({ code: "F4" }), null);
  assertEquals(devHotkeyPanel({ code: "KeyA" }), null);
});

Deno.test("dev keys reserve Backquote and F2, load the panels once and toggle each panel", async () => {
  const { game, keyboard, calls, keys, loads } = install();
  try {
    assertEquals(reservedBy(game, "Backquote"), "devConsole");
    assertEquals(reservedBy(game, "F2"), "devTools");
    assertEquals(keyboard.press("KeyA").defaultPrevented, false);
    assertEquals(keyboard.press("Backquote").defaultPrevented, true);
    keyboard.press("F2");
    keyboard.press("F2", { repeat: true }); // auto-repeat toggles nothing
    keyboard.press("F2", { shiftKey: true });
    keyboard.press("F3");
    await settle();
    assertEquals(loads(), 1);
    assertEquals(calls, ["mount diorama,storybook", "console", "devTools", "network", "profiler"]);
    assert(keys.panels !== null);
    keys.dispose();
    assertEquals(calls.at(-1), "dispose");
    assertEquals([reservedBy(game, "Backquote"), reservedBy(game, "F2")], [null, null]);
    assertEquals(keyboard.listeners.size, 0);
  } finally {
    game.stop();
  }
});

Deno.test("in Edit Mode the dev keys are the editor's: no toggle, no preventDefault", async () => {
  let editing = true;
  const { game, keyboard, calls, keys, loads } = install({ editing: () => editing });
  try {
    for (const code of ["Backquote", "F2", "F3"]) {
      assertEquals(keyboard.press(code).defaultPrevented, false, code);
    }
    await settle();
    assertEquals([loads(), calls], [0, []]);
    editing = false; // a Test Run or the editor closed
    keyboard.press("F3");
    await settle();
    assertEquals(calls, ["mount diorama,storybook", "profiler"]);
    keys.dispose();
  } finally {
    game.stop();
  }
});

Deno.test("the profiler switch, a stored Tool Dock and the Editor Host load the panels", async () => {
  const switched = install();
  try {
    await settle();
    assertEquals(switched.loads(), 0, "nothing loads before a key or a switch");
    switched.overlay.visible = true; // game.debug.overlay = true
    await settle();
    assertEquals(switched.calls, ["mount diorama,storybook"]);
    switched.keys.dispose();
  } finally {
    switched.game.stop();
  }

  const restored = install({ restore: true });
  try {
    await settle();
    assertEquals(restored.loads(), 1, "a stored Tool Dock is restored at start");
    assertEquals(await restored.keys.toolPanels(), [fakePanel]);
    assertEquals(restored.loads(), 1, "the Editor Host reuses the loaded panels");
    restored.keys.dispose();
  } finally {
    restored.game.stop();
  }
});

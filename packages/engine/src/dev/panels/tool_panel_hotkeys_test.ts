/**
 * The tool panel hotkeys (M22 §12.3) are shortcut bindings the editor can match: Edit Mode binds
 * `panel.hotkey` raw as a command binding and a palette shortcut, so a display label such as "`"
 * would never match a key.
 *
 * @module
 */

import { assertEquals, assertNotEquals } from "@std/assert";
import { matchesShortcut, shortcutLabel } from "@toyart/input";
import { parseShortcut } from "../../../../input/src/bindings/shortcut.ts";
import { TOOL_PANEL_HOTKEYS } from "./tool_panel_definitions.tsx";

const KEYS = {
  devTools: { code: "F2", shiftKey: false, label: "F2" },
  profiler: { code: "F3", shiftKey: false, label: "F3" },
  network: { code: "F2", shiftKey: true, label: "Shift+F2" },
  console: { code: "Backquote", shiftKey: false, label: "`" },
} as const;

Deno.test("every tool panel hotkey parses and matches its key", () => {
  for (const [name, binding] of Object.entries(TOOL_PANEL_HOTKEYS)) {
    assertNotEquals(parseShortcut(binding), null, `${name}: ${binding}`);
    const key = KEYS[name as keyof typeof KEYS];
    const event = {
      code: key.code,
      shiftKey: key.shiftKey,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    };
    assertEquals(matchesShortcut(event, binding), true, `${name} matches ${key.code}`);
    assertEquals(shortcutLabel(binding), key.label, `${name} label`);
  }
});

/**
 * Editor keyboard input (M08 §16.2) on fake targets: a key the editor runs a command for stops
 * propagating, so the engine's dev keys on `window` (F2 toggles the dev tools) never see it.
 */

import { signal } from "@preact/signals";
import { assertEquals } from "@std/assert";
import type { SessionInternals } from "../session/editor_state.ts";
import { installKeyboardInput } from "./keyboard_input.ts";

/** Just enough of the session for the key listener. */
function fakeInternals(ran: string[]): SessionInternals {
  return {
    session: { mode: signal("edit") },
    ui: {
      paletteOpen: signal(false),
      dialog: signal(null),
      extensionTool: signal<string | null>(null),
    },
    camera: { key: () => false },
    host: {
      input: {
        bindings: {
          of: () => {
            throw new Error("not declared");
          },
        },
      },
    },
    extensions: { tools: [] },
    commands: () => [],
    runCommand: (id: string) => {
      ran.push(id);
      return Promise.resolve();
    },
  } as unknown as SessionInternals;
}

/** A keydown on `document` that bubbles to `window` unless a listener stops it. */
function pressKey(document: EventTarget, window: EventTarget, code: string): void {
  const event = new Event("keydown", { bubbles: true, cancelable: true });
  Object.assign(event, { code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false });
  // Dispatch clears the stop flag when it ends, so the call itself is recorded.
  let stopped = false;
  const stopPropagation = event.stopPropagation.bind(event);
  event.stopPropagation = () => {
    stopped = true;
    stopPropagation();
  };
  document.dispatchEvent(event);
  if (!stopped) window.dispatchEvent(Object.assign(new Event("keydown"), { code }));
}

Deno.test("F2 in Edit Mode renames and does not reach the dev keys on window", () => {
  const ran: string[] = [];
  const document = new EventTarget();
  const window = new EventTarget();
  let devToolsToggles = 0;
  window.addEventListener("keydown", (event) => {
    if ((event as KeyboardEvent).code === "F2") devToolsToggles++;
  });
  const root = { contains: () => false } as unknown as HTMLElement;
  const stop = installKeyboardInput(fakeInternals(ran), document, root, () => false);
  pressKey(document, window, "F2");
  assertEquals(ran, ["editor.rename"]);
  assertEquals(devToolsToggles, 0);
  pressKey(document, window, "Backquote");
  assertEquals(ran, ["editor.rename"], "keys the editor does not bind still reach the dev keys");
  stop();
  pressKey(document, window, "F2");
  assertEquals(devToolsToggles, 1, "without the editor F2 toggles the dev tools");
});

Deno.test("the active tool's onKeyDown takes keys before the shortcuts (Kit brush R)", () => {
  const ran: string[] = [];
  const taken: string[] = [];
  const internals = fakeInternals(ran);
  const tool = {
    name: "brush",
    title: "Brush",
    onKeyDown: (event: { code: string }) => {
      taken.push(event.code);
      return event.code === "KeyR";
    },
  };
  Object.assign(internals.extensions, { tools: [tool] });
  internals.ui.extensionTool.value = "brush";
  const document = new EventTarget();
  const window = new EventTarget();
  const root = { contains: () => false } as unknown as HTMLElement;
  const stop = installKeyboardInput(internals, document, root, () => false);
  pressKey(document, window, "KeyR");
  assertEquals([ran, taken], [[], ["KeyR"]], "R rotates the brush instead of picking Scale");
  pressKey(document, window, "KeyW");
  assertEquals(ran, ["editor.toolMove"], "keys the tool declines still run shortcuts");
  internals.ui.extensionTool.value = null;
  pressKey(document, window, "KeyR");
  assertEquals(ran, ["editor.toolMove", "editor.toolScale"]);
  stop();
});

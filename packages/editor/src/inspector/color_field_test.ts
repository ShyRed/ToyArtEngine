/**
 * The Palette Slot popover's keys (M22 §9): Esc closes it without also reaching the editor's
 * document key listener, whose Esc deselects the Entity and empties the inspector.
 *
 * @module
 */

import { signal } from "@preact/signals";
import { assertEquals } from "@std/assert";
import type { SessionInternals } from "../session/editor_state.ts";
import { installKeyboardInput } from "../shell/keyboard_input.ts";
import { slotListKeyDown } from "./color_field.tsx";

/** Just enough of the session for the editor's key listener. */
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

/**
 * Esc pressed on a slot option: `handle` runs as the list's listener, then the event bubbles to
 * `document` unless the listener stopped it.
 */
function pressEscapeOnOption(document: EventTarget, handle: (event: KeyboardEvent) => void): void {
  const event = new Event("keydown", { bubbles: true, cancelable: true }) as KeyboardEvent;
  const option = { tagName: "LI", isContentEditable: false } as unknown as HTMLElement;
  Object.defineProperty(event, "target", { value: option });
  Object.assign(event, {
    key: "Escape",
    code: "Escape",
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  });
  let stopped = false;
  const stop = event.stopPropagation.bind(event);
  event.stopPropagation = () => {
    stopped = true;
    stop();
  };
  handle(event);
  if (!stopped) document.dispatchEvent(event);
}

Deno.test("Esc in the Palette Slot list closes it and keeps the selection", () => {
  const ran: string[] = [];
  const document = new EventTarget();
  const root = { contains: () => true } as unknown as HTMLElement;
  const stop = installKeyboardInput(fakeInternals(ran), document, root, () => false);
  try {
    let closed = 0;
    pressEscapeOnOption(document, (event) => slotListKeyDown(event, [], () => closed++));
    assertEquals(closed, 1);
    assertEquals(ran, [], "the editor's Esc (deselect) did not run");
    // Without the popover's listener the same key deselects: the listener is what keeps it.
    pressEscapeOnOption(document, () => {});
    assertEquals(ran, ["editor.deselect"]);
  } finally {
    stop();
  }
});

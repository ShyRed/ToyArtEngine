/**
 * `IconButton` tooltips (M22 §8.3, WCAG 1.4.13): Esc dismisses an open tooltip without moving
 * focus and takes the key; with none open Esc reaches the editor's own handling.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { dismissTooltipOnEscape } from "./icon_button.tsx";

/** A key event that records whether it was stopped or prevented. */
function key(name: string) {
  const seen = { prevented: false, stopped: false };
  return {
    seen,
    event: {
      key: name,
      preventDefault: () => void (seen.prevented = true),
      stopPropagation: () => void (seen.stopped = true),
    },
  };
}

Deno.test("Esc closes an open tooltip and takes the key", () => {
  let dismissed = 0;
  const { event, seen } = key("Escape");
  dismissTooltipOnEscape(event, true, () => dismissed++);
  assertEquals(dismissed, 1);
  assertEquals(seen, { prevented: true, stopped: true });
});

Deno.test("Esc with no tooltip open cancels a pending one and still reaches the editor", () => {
  let dismissed = 0;
  const { event, seen } = key("Escape");
  dismissTooltipOnEscape(event, false, () => dismissed++);
  assertEquals(dismissed, 1);
  assertEquals(seen, { prevented: false, stopped: false });
});

Deno.test("other keys leave the tooltip alone", () => {
  let dismissed = 0;
  const { event, seen } = key("Enter");
  dismissTooltipOnEscape(event, true, () => dismissed++);
  assertEquals(dismissed, 0);
  assertEquals(seen, { prevented: false, stopped: false });
});

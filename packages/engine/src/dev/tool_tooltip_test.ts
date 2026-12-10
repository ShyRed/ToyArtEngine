/**
 * The tooltip of an icon-only tool control (M22 §8.3): label and binding, linked by
 * `aria-describedby`, shown at once on focus and after 500 ms of hover, hidden on blur, pointer
 * leave and Escape.
 */

import { assertEquals } from "@std/assert";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import { attachTooltip, TOOLTIP_HOVER_DELAY_MS, tooltipText } from "./tool_tooltip.ts";

Deno.test("tooltip text names the binding when there is one", () => {
  assertEquals(tooltipText("Close Console", "`"), "Close Console (`)");
  assertEquals(tooltipText("Close"), "Close");
  assertEquals(tooltipText("Close", ""), "Close");
});

Deno.test("the tooltip shows on focus at once and on hover after the delay", () => {
  const document = new FakeUiDocument();
  const wrapper = document.createElement("div");
  const button = document.createElement("button");
  wrapper.append(button);
  const pending: { callback: () => void; ms: number }[] = [];
  const timers = {
    setTimeout: (callback: () => void, ms: number) => pending.push({ callback, ms }),
    clearTimeout: (id: number) => void pending.splice(id - 1, 1, { callback: () => {}, ms: -1 }),
  };
  const tooltip = attachTooltip(
    button as unknown as HTMLButtonElement,
    wrapper as unknown as HTMLElement,
    "Close (F2)",
    timers,
  ) as unknown as { getAttribute(name: string): string | null; hasAttribute(n: string): boolean };
  assertEquals(button.getAttribute("aria-describedby"), tooltip.getAttribute("id"));
  assertEquals(tooltip.getAttribute("role"), "tooltip");
  assertEquals(tooltip.hasAttribute("hidden"), true);

  button.dispatch("focus");
  assertEquals(tooltip.hasAttribute("hidden"), false, "keyboard focus shows it at once");
  button.dispatch("keydown", { key: "Escape" });
  assertEquals(tooltip.hasAttribute("hidden"), true);

  button.dispatch("pointerenter");
  assertEquals(tooltip.hasAttribute("hidden"), true);
  assertEquals(pending.at(-1)?.ms, TOOLTIP_HOVER_DELAY_MS);
  pending.at(-1)!.callback();
  assertEquals(tooltip.hasAttribute("hidden"), false, "shown after the hover delay");
  button.dispatch("pointerleave");
  assertEquals(tooltip.hasAttribute("hidden"), true);
});

/**
 * The Touch Controls style sheet (M18 contract §12.5): the classes and per-control variables,
 * positions inside the safe area, theme colours, the Text Scale on labels, the reduced-motion
 * rule, and `mountTouchCss` adding one `<style data-toyart-touch>` to the Overlay root.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { mountTouchCss, touchCssLoaded } from "./mount_touch_css.ts";
import { TOUCH_CSS } from "./touch_css.ts";

Deno.test("TOUCH_CSS: the §12.5 classes and theme colours; geometry stays the runtime's", () => {
  for (
    const name of [
      ".toy-touch ",
      ".toy-touch-stick",
      ".toy-touch-knob",
      ".toy-touch-button",
      ".toy-touch-zone",
    ]
  ) {
    assert(TOUCH_CSS.includes(name), name);
  }
  for (
    const variable of [
      "--toy-color-panel",
      "--toy-color-primary",
      "--toy-color-on-primary",
      "--toy-border-width",
      "--toy-text-scale",
    ]
  ) {
    assert(TOUCH_CSS.includes(`var(${variable}`), variable);
  }
  assert(TOUCH_CSS.includes("touch-action: none"));
  assert(TOUCH_CSS.includes('[data-toy-reduce-motion="true"] .toy-touch-button[data-toy-active'));
  // The runtime writes position, size and the knob offset inline (a CSS translate would add to it).
  for (const property of ["left:", "top:", "translate:", "width:", "height:", "opacity:"]) {
    assert(!TOUCH_CSS.includes(` ${property}`), property);
  }
  // A shown menu button replaces the M05 touch pause button, and its corner's slot starts below it.
  const menu = '.toy-touch-button[data-toy-binding="Touch.Menu"]:not([data-toy-unbound])';
  assert(TOUCH_CSS.includes(`[data-toy-device="touch"]:has(${menu}) .toy-pause-button`));
  assert(TOUCH_CSS.includes(`:has(${menu}[data-toy-corner="top-right"]) .toy-slots`));
  assert(TOUCH_CSS.includes("var(--toy-touch-menu-bottom, 0px)"));
  for (const line of TOUCH_CSS.split("\n").filter((text) => text.trim().length > 0)) {
    assert(line.startsWith("[data-toyart-overlay]") || !line.includes("{"), line);
  }
});

Deno.test("mountTouchCss adds one style element to the Overlay root and removes it", async () => {
  const { game, ui, document } = createTestUi();
  try {
    await game.start();
    const count = () => document!.querySelectorAll("style[data-toyart-touch]").length;
    const remove = mountTouchCss(ui);
    mountTouchCss(ui); // a second mount adds nothing
    assertEquals(count(), 1);
    const style = document!.querySelectorAll("style[data-toyart-touch]")[0];
    await touchCssLoaded();
    await Promise.resolve();
    assertEquals(style.textContent, TOUCH_CSS, "the rules arrive once the module loaded");
    remove();
    assertEquals(count(), 0);
  } finally {
    game.stop();
  }
});

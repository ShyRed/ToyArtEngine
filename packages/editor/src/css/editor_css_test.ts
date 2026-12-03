/**
 * E8 (M08 §1, §19): every editor CSS selector starts with `[data-toyart-editor]`, and no text is
 * smaller than 12 px.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { EDITOR_CSS, editorCssSelectors } from "./editor_css.ts";

Deno.test("every selector is scoped to [data-toyart-editor]", () => {
  const selectors = editorCssSelectors();
  assert(selectors.length > 20);
  assertEquals(selectors.filter((selector) => !selector.startsWith("[data-toyart-editor]")), []);
});

Deno.test("a collapsed dock shrinks to its tab strip and leaves the viewport free", () => {
  // Left and right docks stretch from the toolbar to the bottom edge; collapsed, only the header
  // row stays, so the strip of panel tabs no longer covers a full-height column of the canvas.
  assert(
    EDITOR_CSS.includes('[data-toyart-editor] .tae-dock[data-collapsed="true"] { bottom: auto; }'),
  );
});

Deno.test("font sizes are at least 12 px", () => {
  const sizes = [...EDITOR_CSS.matchAll(/font(?:-size)?:[^;]*?(\d+)px/g)].map((match) =>
    Number(match[1])
  );
  assert(sizes.length > 0);
  assertEquals(sizes.filter((size) => size < 12), []);
});

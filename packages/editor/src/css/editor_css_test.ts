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

Deno.test("comments are not selectors", () => {
  const css = "/* a, b */\n[data-toyart-editor] .x { color: inherit; }\n/* c\nd */\n";
  assertEquals(editorCssSelectors(css), ["[data-toyart-editor] .x"]);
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

Deno.test("the editor CSS reads Design Tokens only: no literal colour, no --editor-* variable", () => {
  const literal = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(/g;
  assertEquals(EDITOR_CSS.match(literal) ?? [], []);
  assertEquals(EDITOR_CSS.match(/--editor-[a-z-]+/g) ?? [], []);
  const named = /:\s*(?:[^;{}]*\s)?(black|white|red|green|blue|gray|grey|orange|yellow)\b/g;
  assertEquals([...EDITOR_CSS.matchAll(named)].map((match) => match[1]), []);
});

Deno.test("live status cells keep their width, so the cells after them do not move", () => {
  // "9 fps" and "60 fps" moved "Saved" and the jobs cell sideways (the QA-23 editor captures).
  assert(EDITOR_CSS.includes('.tae-status-bar [data-status="fps"] { min-width: 7ch;'));
  assert(EDITOR_CSS.includes('.tae-status-bar [data-status="connection"] { min-width:'));
});

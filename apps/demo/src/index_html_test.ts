/**
 * The demo page (M05 contract §4.4, §16.7): `viewport-fit=cover` so the engine's safe-area insets
 * apply on phones, a language on `<html>`, the static start-up splash that `main.ts` removes, and no
 * HUD markup of its own (the HUD lives in the engine's Overlay Slots).
 *
 * @module
 */

import { assert, assertStringIncludes } from "@std/assert";

const html = await Deno.readTextFile(new URL("../index.html", import.meta.url));

Deno.test("index.html: viewport-fit=cover and a page language", () => {
  assertStringIncludes(
    html,
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
  );
  assertStringIncludes(html, '<html lang="en">');
});

Deno.test("index.html: a static splash outside the game container, no HUD markup", () => {
  assertStringIncludes(html, '<div id="game"></div>');
  assertStringIncludes(html, '<div id="splash"');
  for (const old of ['id="hud"', 'id="gear-counter"', 'id="quality-menu"', "<select"]) {
    assert(!html.includes(old), `no ${old}`);
  }
});

Deno.test("main.ts removes the splash once start() settled", async () => {
  const main = await Deno.readTextFile(new URL("../main.ts", import.meta.url));
  assertStringIncludes(main, '} finally {\n  document.querySelector("#splash")?.remove();');
});

/** The declarations of every `#game ...` rule in the page's style sheet, keyed by selector. */
function gameRules(): Map<string, string> {
  const rules = new Map<string, string>();
  for (const match of html.matchAll(/(#game[^{}]*)\{([^{}]*)\}/g)) {
    rules.set(match[1].trim(), match[2]);
  }
  return rules;
}

Deno.test("index.html: every demo text size follows the Text Scale (A11Y-03)", () => {
  let fontSizes = 0;
  for (const [selector, body] of gameRules()) {
    for (const size of body.matchAll(/font-size:\s*([^;]+);/g)) {
      fontSizes++;
      assert(
        size[1].includes("var(--toy-text-"),
        `${selector} sets font-size ${size[1]} without the Text Scale`,
      );
    }
  }
  assert(fontSizes >= 2, "the demo title and the thanks banner title set a font-size");
});

Deno.test("index.html: the play-hint portrait frame grows with the Text Scale", () => {
  const portrait = gameRules().get("#game .demo-dialog__portrait");
  assert(portrait !== undefined, "a portrait rule");
  for (const side of ["width", "height"]) {
    const value = portrait.match(new RegExp(`(?:^|\\s)${side}:\\s*([^;]+);`))?.[1] ?? "";
    assertStringIncludes(value, "var(--toy-text-scale", `${side} follows the Text Scale`);
  }
});

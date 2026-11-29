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

/**
 * UI-16 (M05 contract §16.6, §19.2 exit 6): the sandbox page lets the Overlay reach under notches
 * and home indicators (`viewport-fit=cover`), so the safe-area insets `env(safe-area-inset-*)` are
 * real on phones and the Overlay pads by them, and it declares its language.
 *
 * @module
 */

import { assert, assertMatch } from "@std/assert";

const html = await Deno.readTextFile(new URL("../index.html", import.meta.url));

Deno.test("index.html has a viewport meta with viewport-fit=cover", () => {
  const meta = html.match(/<meta\s+name="viewport"\s+content="([^"]*)"/);
  assert(meta !== null, "a viewport meta tag");
  const parts = meta[1].split(",").map((part) => part.trim());
  assert(parts.includes("viewport-fit=cover"), meta[1]);
  assert(parts.includes("width=device-width"), meta[1]);
});

Deno.test("index.html declares its language", () => {
  assertMatch(html, /<html lang="en">/);
});

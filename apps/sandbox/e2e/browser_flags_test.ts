/**
 * Every e2e test launches Chromium with the same pinned flags (M03 contract §16.3, U12): the demo
 * keeps its own copy (it imports nothing from the sandbox), which must equal `SWIFTSHADER_FLAGS`.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { DEMO_SWIFTSHADER_FLAGS } from "../../demo/e2e/browser_flags.ts";
import { e2eRenderer, PINNED_SWIFTSHADER_FLAGS } from "./browser_flags.ts";

Deno.test("the demo e2e launches Chromium with the sandbox's pinned SwiftShader flags", () => {
  assertEquals(DEMO_SWIFTSHADER_FLAGS, PINNED_SWIFTSHADER_FLAGS);
});

Deno.test("TOYART_E2E_RENDERER names swiftshader by default and nothing else (ADR 0133)", () => {
  assertEquals(e2eRenderer(undefined), "swiftshader");
  assertEquals(e2eRenderer(" "), "swiftshader");
  assertThrows(() => e2eRenderer("llvmpipe"), Error, "is not one of swiftshader");
});
